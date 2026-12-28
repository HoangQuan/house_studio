import { HouseConfig } from '../../types/house';
import { createRectPolygon, isIrregularLandPolygon } from '../landPolygon';
import { deriveHouseMetricsV2, PricingRatesV2 } from './derive';
import {
  areaM2,
  clipPolygonByHalfPlaneMm,
  getBoundsMm,
  isSimplePolygonMm,
  mToMm,
  partitionEnvelopeAroundCoreMm,
  partitionEnvelopeAroundSteppedCoreMm,
  rectToPolygonMm,
  rotatePolygonMm,
  toPolygonMm,
} from './geometryMm';
import {
  buildRealOpeningsForFloor,
  classifyPlotMorphology,
  CoreRectMm,
  solveSmartCoreForMorphology,
} from './morphology';
import {
  Cell,
  DerivedHouseMetrics,
  FloorPlanModel,
  ForbiddenFeature,
  FurnitureFootprint,
  LotModel,
  Opening,
  PolygonMm,
  RequiredRoomSpec,
  RoomProgram,
  StrategyId,
  ValidationReportV2,
} from './types';
import { VALIDATOR_V2_VERSION, validateFloorPlanV2 } from './validatorV2';

export const SOLVER_V2_VERSION = '2.1.0-multiblock-openings-mm';

export function configToLotModel(config: HouseConfig): LotModel {
  const rawPts =
    config.landPolygon && config.landPolygon.length >= 3
      ? config.landPolygon
      : createRectPolygon(config.landWidth, config.landDepth);
  const lotPolygon = toPolygonMm(rawPts);
  return {
    version: 2,
    lotPolygon,
    frontEdgeIndex: 2,
    setbacksMm: {
      front: mToMm(Math.max(0, config.frontSetback)),
      rear: 0,
      left: 0,
      right: 0,
    },
    source: isIrregularLandPolygon(rawPts) ? 'drawn' : 'manual-dimensions',
    confirmedByUser: true,
  };
}

export function configToRoomProgram(config: HouseConfig, promptText = ''): RoomProgram {
  const lower = promptText.toLowerCase();
  const forbiddenFeatures: ForbiddenFeature[] = [];
  if (!config.hasGarage || /kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(gara|garage|[oô]\s*t[oô])|b[oỏ]\s*(gara|[oô]\s*t[oô])/.test(lower)) {
    forbiddenFeatures.push('garage');
  }
  if (config.roofType !== 'tum-terrace' && /kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(t[aầ]ng\s*)?tum|b[oỏ]\s*tum/.test(lower)) {
    forbiddenFeatures.push('tum');
  }
  if (!config.hasPool && /kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(h[oồ]\s*b[oơ]i|b[eể]\s*b[oơ]i)|b[oỏ]\s*(h[oồ]\s*b[oơ]i|b[eể]\s*b[oơ]i)/.test(lower)) {
    forbiddenFeatures.push('pool');
  }
  if (!config.hasElevator && /kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?thang\s*m[aá]y/.test(lower)) {
    forbiddenFeatures.push('elevator');
  }

  const requiredRooms: RequiredRoomSpec[] = [
    {
      id: 'req-living',
      type: 'living',
      label: 'Phòng khách',
      floor: 1,
      minAreaM2: 10,
      targetAreaM2: 18,
      maxAreaM2: 45,
      minWidthM: 3.0,
      needsWindow: true,
      adjacency: ['outside', 'corridor'],
      forbiddenAdjacency: ['wc'],
    },
    {
      id: 'req-kitchen',
      type: 'kitchen',
      label: 'Bếp & Phòng ăn',
      floor: 1,
      minAreaM2: 8,
      targetAreaM2: 15,
      maxAreaM2: 35,
      minWidthM: 2.4,
      needsWindow: true,
      adjacency: ['corridor', 'living'],
      forbiddenAdjacency: [],
    },
  ];

  const bedCount = Math.max(0, Math.min(8, Math.round(config.bedrooms)));
  for (let i = 1; i <= bedCount; i++) {
    requiredRooms.push({
      id: `req-bed-${i}`,
      type: 'bedroom',
      label: i === 1 ? 'Phòng ngủ Master' : `Phòng ngủ ${i}`,
      minAreaM2: 9,
      targetAreaM2: i === 1 ? 15 : 12,
      maxAreaM2: 32,
      minWidthM: 2.4,
      needsWindow: true,
      adjacency: ['corridor'],
      forbiddenAdjacency: [],
    });
  }

  const wcCount = Math.max(1, Math.min(config.floors + 2, Math.round(config.bathrooms)));
  for (let i = 1; i <= wcCount; i++) {
    requiredRooms.push({
      id: `req-wc-${i}`,
      type: 'wc',
      label: `WC ${i}`,
      minAreaM2: 2.0,
      targetAreaM2: 3.5,
      maxAreaM2: 8,
      minWidthM: 1.1,
      needsWindow: false,
      adjacency: ['corridor'],
      forbiddenAdjacency: [],
    });
  }

  const wantsWorship =
    Boolean((config as { hasAltar?: boolean }).hasAltar) ||
    Object.values(config.customRoomsByFloor || {}).some((rooms) => rooms.some((r) => r.type === 'altar')) ||
    /ph[oò]ng\s*th[oờ]/.test(lower);
  if (wantsWorship) {
    requiredRooms.push({
      id: 'req-worship',
      type: 'worship',
      label: 'Phòng thờ',
      floor: config.floors,
      minAreaM2: 5,
      targetAreaM2: 10,
      maxAreaM2: 20,
      minWidthM: 2.0,
      needsWindow: true,
      adjacency: ['corridor'],
      forbiddenAdjacency: ['wc'],
    });
  }

  return {
    floors: Math.max(1, Math.min(6, Math.round(config.floors))),
    requiredRooms,
    forbiddenFeatures,
    preferences: {},
  };
}

function makeFurnitureInsideRect(
  id: string,
  floor: number,
  cellId: string,
  label: string,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  wMm: number,
  dMm: number
): FurnitureFootprint | null {
  const availW = maxX - minX - 300;
  const availD = maxY - minY - 300;
  if (availW < 600 || availD < 600) return null;
  const fw = Math.min(wMm, availW);
  const fd = Math.min(dMm, availD);
  const cx = Math.round((minX + maxX) / 2);
  const cy = Math.round((minY + maxY) / 2);
  const fp = rectToPolygonMm(cx - fw / 2, cx + fw / 2, cy - fd / 2, cy + fd / 2);
  return { id, floor, cellId, label, footprint: fp, clearance: fp };
}

export interface SolveV2Result {
  model: FloorPlanModel;
  derived: DerivedHouseMetrics;
  validation: ValidationReportV2;
}

/**
 * SOLVER KERNEL V2.1 (Multi-Block / Stepped-Trapezoid / L-Wings / Multi-Axis + Real Shared-Wall Openings).
 *
 * Key upgrades over V2.0:
 * 1. Classifies real plot morphology (wider-back, narrower-back, l-shape, skewed, rectangular).
 * 2. Builds Stepped 2-Band Cores (expands rear rooms on nở hậu, front rooms on thóp hậu),
 *    2-Wing L-Block Cores (uses full L-wing for real rooms!), and Rotated Multi-Axis Cores (skewed lots).
 * 3. Supports 3 genuinely different Pareto topologies ('max-usable', 'daylight-open', 'economical-box').
 * 4. Generates REAL geometric doors & daylight windows on shared walls (`buildRealOpeningsForFloor`).
 * 5. Reports honest `unassigned` dead area for unusable narrow slivers (< 0.55m) — no fake 0% dead area!
 */
export function solveFloorPlanV2(
  lot: LotModel,
  program: RoomProgram,
  options?: {
    strategy?: StrategyId;
    activeFeatures?: ForbiddenFeature[];
    isFallbackMode?: boolean;
    rates?: PricingRatesV2;
    floorOverrides?: HouseConfig['floorOverrides'];
    customRoomsByFloor?: HouseConfig['customRoomsByFloor'];
    irregularWedgeOverrides?: HouseConfig['irregularWedgeOverrides'];
  }
): SolveV2Result {
  const strategy: StrategyId = options?.strategy || 'max-usable';
  const activeFeatures: ForbiddenFeature[] = (options?.activeFeatures || []).filter(
    (f) => !program.forbiddenFeatures.includes(f)
  );

  // Step 1: Validate lot polygon
  if (!isSimplePolygonMm(lot.lotPolygon) || areaM2(lot.lotPolygon) < 16) {
    const emptyModel: FloorPlanModel = {
      version: 2,
      modelVersion: 2,
      solverVersion: SOLVER_V2_VERSION,
      validatorVersion: VALIDATOR_V2_VERSION,
      lot,
      buildableEnvelope: [],
      cells: [],
      openings: [],
      furniture: [],
      activeFeatures,
      strategy,
      isFallbackMode: options?.isFallbackMode,
      infeasibleReason: 'Đa giác đất đầu vào không hợp lệ (tự cắt hoặc nhỏ hơn 16 m²).',
    };
    const derived = deriveHouseMetricsV2(emptyModel, options?.rates);
    const validation = validateFloorPlanV2(emptyModel, program);
    return { model: emptyModel, derived, validation };
  }

  // Step 2: Build true buildableEnvelope behind front setback (extra +800mm open front setback for 'daylight-open'!)
  const lotBounds = getBoundsMm(lot.lotPolygon);
  const strategyExtraFrontMm = strategy === 'daylight-open' ? 800 : 0;
  const effectiveFrontSetbackMm = Math.min(
    Math.max(0, lot.setbacksMm.front + strategyExtraFrontMm),
    Math.max(0, lotBounds.depthMm - 5500)
  );
  const frontCutY = lotBounds.maxY - effectiveFrontSetbackMm;
  const buildableEnvelope = clipPolygonByHalfPlaneMm(lot.lotPolygon, (p) => frontCutY - p.y);
  const envAreaM2 = areaM2(buildableEnvelope);

  // Step 3: Classify morphology & solve multi-block / multi-axis smart core!
  const analysis = classifyPlotMorphology(buildableEnvelope);
  const coreSol =
    isSimplePolygonMm(buildableEnvelope) && envAreaM2 >= 14
      ? solveSmartCoreForMorphology(buildableEnvelope, analysis, strategy)
      : null;

  if (!coreSol) {
    const infeasibleModel: FloorPlanModel = {
      version: 2,
      modelVersion: 2,
      solverVersion: SOLVER_V2_VERSION,
      validatorVersion: VALIDATOR_V2_VERSION,
      lot,
      buildableEnvelope,
      cells: [],
      openings: [],
      furniture: [],
      activeFeatures,
      morphology: analysis.morphology,
      strategy,
      isFallbackMode: options?.isFallbackMode,
      infeasibleReason: 'Không tìm được lõi phòng chữ nhật tối thiểu (≥ 3,2m × 4,8m) bên trong vùng xây dựng.',
    };
    const derived = deriveHouseMetricsV2(infeasibleModel, options?.rates);
    const validation = validateFloorPlanV2(infeasibleModel, program);
    return { model: infeasibleModel, derived, validation };
  }

  // Work in the axis-aligned working frame (rotated by -axisAngleRad), then transform all cells back to world mm!
  const axisAngleRad = coreSol.axisAngleRad;
  const pivotMm = coreSol.pivotMm;
  const workEnv =
    Math.abs(axisAngleRad) > 1e-4
      ? rotatePolygonMm(buildableEnvelope, -axisAngleRad, pivotMm)
      : buildableEnvelope;

  const toWorldPoly = (poly: PolygonMm): PolygonMm =>
    Math.abs(axisAngleRad) > 1e-4 ? rotatePolygonMm(poly, axisAngleRad, pivotMm) : poly;

  const cells: Cell[] = [];
  const openings: Opening[] = [];
  const furniture: FurnitureFootprint[] = [];

  const totalBedrooms = program.requiredRooms.filter((r) => r.type === 'bedroom').length;
  const totalWcs = program.requiredRooms.filter((r) => r.type === 'wc').length;
  const hasWorship = program.requiredRooms.some((r) => r.type === 'worship');
  const floorsCount = program.floors;

  let remainingBeds = totalBedrooms;
  let remainingWcs = totalWcs;
  let bedIndex = 1;
  let wcIndex = 1;

  const cabCapM2 = Math.min(2.5, coreSol.totalCoreAreaM2 * 0.05);
  const storageCapM2 = Math.min(6.0, coreSol.totalCoreAreaM2 * 0.14);

  const pushCell = (c: Cell) => {
    if (c.polygon.length < 3 || areaM2(c.polygon) < 0.04) return;
    const b = getBoundsMm(c.polygon);
    cells.push({
      ...c,
      polygon: toWorldPoly(c.polygon),
      usableRectMm: c.usableRectMm || { widthMm: b.widthMm, depthMm: b.depthMm },
    });
  };

  const pushFurn = (f: FurnitureFootprint | null) => {
    if (!f) return;
    furniture.push({
      ...f,
      footprint: toWorldPoly(f.footprint),
      clearance: toWorldPoly(f.clearance),
    });
  };

  // Helper to assign any exterior disjoint wedge piece honestly by geometry, value & user overrides
  const assignWedgePiece = (
    fl: number,
    idSuffix: string,
    poly: PolygonMm,
    side: 'rear' | 'front' | 'left' | 'right',
    usedCabRef: { val: number },
    wOverrides: Record<string, string | undefined>
  ) => {
    const a = areaM2(poly);
    if (a < 0.05) return;
    const b = getBoundsMm(poly);
    const widthM = b.widthMm / 1000;
    const depthM = b.depthMm / 1000;
    const minDimM = Math.min(widthM, depthM);

    const overrideKey =
      side === 'left'
        ? 'wedge-cab-left'
        : side === 'right'
        ? 'wedge-cab-right'
        : side === 'rear'
        ? 'wedge-rear-utility'
        : '';
    const userRole = overrideKey ? wOverrides[overrideKey] : undefined;

    if (userRole === 'hidden') {
      pushCell({
        id: `fl${fl}-w-${idSuffix}`,
        floor: fl,
        kind: 'unassigned',
        label: 'Vùng nêm đã xóa (diện tích chết)',
        polygon: poly,
        enclosed: false,
        isWedge: true,
        accessCellIds: [],
      });
      return;
    }
    if (userRole === 'planter' || userRole === 'open-balcony') {
      pushCell({
        id: `fl${fl}-w-${idSuffix}`,
        floor: fl,
        kind: fl === 1 ? 'yard' : fl === 2 ? 'balcony' : 'drying',
        label: userRole === 'planter' ? 'Bồn cây & Tiểu cảnh vát' : fl === 1 ? 'Sân cây mở' : fl === 2 ? 'Ban công mở' : 'Sân phơi mở',
        polygon: poly,
        enclosed: false,
        isWedge: true,
        accessCellIds: [],
      });
      return;
    }
    if (userRole === 'cabinet') {
      pushCell({
        id: `fl${fl}-w-${idSuffix}`,
        floor: fl,
        kind: 'cabinet',
        label: 'Tủ nông áp tường (≤0,6m)',
        polygon: poly,
        enclosed: true,
        isWedge: true,
        maxDepthMm: Math.min(600, b.widthMm),
        accessCellIds: [],
      });
      return;
    }
    if (userRole === 'storage' || userRole === 'wet-kitchen') {
      pushCell({
        id: `fl${fl}-w-${idSuffix}`,
        floor: fl,
        kind: 'storage',
        label: userRole === 'wet-kitchen' ? 'Bếp ướt & Khu giặt' : 'Kho nhỏ có cửa',
        polygon: poly,
        enclosed: true,
        isWedge: true,
        accessCellIds: [],
      });
      return;
    }

    if (side === 'front') {
      pushCell({
        id: `fl${fl}-w-${idSuffix}`,
        floor: fl,
        kind: fl === 1 ? 'yard' : 'balcony',
        label: fl === 1 ? 'Sân hiên trước' : 'Ban công trước',
        polygon: poly,
        enclosed: false,
        isWedge: true,
        accessCellIds: [],
      });
      return;
    }

    if (side === 'rear') {
      // Sharp rear apex (< 60°) or 'daylight-open' / 'economical-box' -> prioritize open garden/balcony/drying/lightwell!
      if (strategy === 'daylight-open' || strategy === 'economical-box' || (analysis.sharpRearApex && a < 4.0)) {
        pushCell({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: fl === 1 ? 'yard' : fl === 2 ? 'balcony' : 'drying',
          label:
            fl === 1
              ? 'Sân cây & Giếng trời sau'
              : fl === 2
              ? 'Ban công thoáng sau'
              : 'Sân phơi & Giếng trời sau',
          polygon: poly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [],
        });
        return;
      }
      if (a > storageCapM2) {
        let lo = b.minY;
        let hi = b.maxY;
        for (let it = 0; it < 10; it++) {
          const mid = Math.round((lo + hi) / 2);
          const enc = clipPolygonByHalfPlaneMm(poly, (p) => p.y - mid);
          if (areaM2(enc) > storageCapM2 * 0.94) lo = mid;
          else hi = mid;
        }
        const encPoly = clipPolygonByHalfPlaneMm(poly, (p) => p.y - hi);
        const openPoly = clipPolygonByHalfPlaneMm(poly, (p) => hi - p.y);
        if (areaM2(encPoly) >= 0.8) {
          pushCell({
            id: `fl${fl}-w-${idSuffix}-util`,
            floor: fl,
            kind: 'storage',
            label: fl === 1 ? 'Bếp ướt & Kho nhỏ sau' : 'Khu giặt / Kho nhỏ',
            polygon: encPoly,
            enclosed: true,
            isWedge: true,
            accessCellIds: [],
          });
        }
        if (areaM2(openPoly) >= 0.1) {
          pushCell({
            id: `fl${fl}-w-${idSuffix}-open`,
            floor: fl,
            kind: fl === 1 ? 'yard' : fl === 2 ? 'balcony' : 'drying',
            label: fl === 1 ? 'Sân cây góc nhọn sau' : fl === 2 ? 'Ban công góc nhọn sau' : 'Sân phơi góc nhọn sau',
            polygon: openPoly,
            enclosed: false,
            isWedge: true,
            accessCellIds: [],
          });
        }
      } else if (a >= 1.5 && minDimM >= 0.85) {
        pushCell({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: 'storage',
          label: fl === 1 ? 'Bếp ướt & Khu giặt' : 'Khu giặt / Kho nhỏ',
          polygon: poly,
          enclosed: true,
          isWedge: true,
          accessCellIds: [],
        });
      } else if (minDimM >= 0.55 && a >= 0.9) {
        pushCell({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: 'lightwell',
          label: 'Giếng trời thông thoáng sau',
          polygon: poly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [],
        });
      } else {
        // Honest dead area sliver!
        pushCell({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: 'unassigned',
          label: 'Khe góc nhọn không sử dụng',
          polygon: poly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [],
        });
      }
      return;
    }

    // Left / Right side wedges: HONEST classification (no disguising 25cm slivers as "balcony" to fake 0% dead area!)
    if (widthM >= 0.85 && a >= 1.4) {
      pushCell({
        id: `fl${fl}-w-${idSuffix}`,
        floor: fl,
        kind: fl === 1 ? 'yard' : fl === 2 ? 'balcony' : 'drying',
        label: fl === 1 ? 'Sân cây & Tiểu cảnh bên' : fl === 2 ? 'Ban công thoáng bên' : 'Sân phơi thoáng bên',
        polygon: poly,
        enclosed: false,
        isWedge: true,
        accessCellIds: [],
      });
    } else if (
      strategy === 'max-usable' &&
      widthM >= 0.38 &&
      widthM <= 0.6 &&
      a >= 0.5 &&
      usedCabRef.val + a <= cabCapM2
    ) {
      usedCabRef.val += a;
      pushCell({
        id: `fl${fl}-w-${idSuffix}`,
        floor: fl,
        kind: 'cabinet',
        label: 'Tủ nông áp tường (≤0,6m)',
        polygon: poly,
        enclosed: true,
        isWedge: true,
        maxDepthMm: b.widthMm,
        accessCellIds: [],
      });
    } else {
      // Narrow sliver (< 0.85m and not a valid capped cabinet): declare HONESTLY as unassigned dead area!
      pushCell({
        id: `fl${fl}-w-${idSuffix}`,
        floor: fl,
        kind: 'unassigned',
        label: 'Dải biên hẹp (diện tích chết)',
        polygon: poly,
        enclosed: false,
        isWedge: true,
        accessCellIds: [],
      });
    }
  };

  for (let fl = 1; fl <= floorsCount; fl++) {
    const flStartIdx = cells.length;
    const ov = options?.floorOverrides?.[fl];
    const applyOv = (r: CoreRectMm): CoreRectMm => ({
      minX: r.minX - mToMm(ov?.leftDelta || 0),
      maxX: r.maxX + mToMm(ov?.rightDelta || 0),
      minY: r.minY - mToMm(ov?.backDelta || 0),
      maxY: r.maxY + mToMm(ov?.frontDelta || 0),
    });

    const frontBand = applyOv(coreSol.frontBand);
    const rearBand = coreSol.rearBand ? applyOv(coreSol.rearBand) : undefined;
    const hasStepped2Band = Boolean(rearBand && !options?.customRoomsByFloor?.[fl]?.length);

    const usedCabRef = { val: 0 };
    const wOverrides = options?.irregularWedgeOverrides || {};

    if (hasStepped2Band && rearBand) {
      // ==================== STEPPED 2-BAND OR 2-WING L-BLOCK PARTITION ====================
      const ySeam = frontBand.minY; // === rearBand.maxY
      const fW = frontBand.maxX - frontBand.minX;
      const fD = frontBand.maxY - frontBand.minY;
      const rW = rearBand.maxX - rearBand.minX;
      const rD = rearBand.maxY - rearBand.minY;

      // Shared X-overlap corridor spine connecting frontBand <-> rearBand cleanly!
      const ovMinX = Math.max(frontBand.minX, rearBand.minX);
      const ovMaxX = Math.min(frontBand.maxX, rearBand.maxX);
      const corrW = Math.min(1150, Math.max(950, Math.round((ovMaxX - ovMinX) * 0.28)));
      // Place service spine on the left of the overlap so widest rooms sit cleanly on the right/rear wing!
      const spineX0 = ovMinX;
      const spineX1 = ovMinX + corrW;

      if (fl === 1) {
        // FLOOR 1 STEPPED / L-WING:
        // Front Band -> Spacious Living Room (front) + Entry Hall/Stair/WC tucked neatly at seam
        const livingD = Math.max(2600, Math.round(fD * 0.62));
        const yLivingStart = frontBand.maxY - livingD;
        const livingId = `fl1-living`;
        pushCell({
          id: livingId,
          floor: 1,
          kind: 'room',
          roomType: 'living',
          label: 'Phòng khách',
          polygon: rectToPolygonMm(frontBand.minX, frontBand.maxX, yLivingStart, frontBand.maxY),
          enclosed: true,
          accessCellIds: [],
        });
        pushFurn(makeFurnitureInsideRect('f1-sofa', 1, livingId, 'Sofa & Bàn trà', frontBand.minX, frontBand.maxX, yLivingStart, frontBand.maxY, 2000, 1100));

        // Transition service band at rear of frontBand (ySeam .. yLivingStart): Stair + Corridor + WC1 (or Daylight Skylight!)
        const stairW = floorsCount > 1 ? Math.min(1550, Math.round(fW * 0.34)) : 0;
        const wc1Id = remainingWcs > 0 ? `fl1-wc-${wcIndex}` : null;
        const wcW = wc1Id ? Math.min(1500, Math.max(1150, Math.round((fW - stairW) * 0.45))) : 0;
        const xStairEnd = frontBand.minX + stairW;
        const xCorrEnd = frontBand.maxX - wcW;

        if (stairW > 0) {
          pushCell({
            id: `fl1-stair`,
            floor: 1,
            kind: 'stair',
            label: 'Cầu thang',
            polygon: rectToPolygonMm(frontBand.minX, xStairEnd, ySeam, yLivingStart),
            enclosed: true,
            accessCellIds: [],
          });
        }
        pushCell({
          id: `fl1-corridor`,
          floor: 1,
          kind: 'corridor',
          label: 'Sảnh thang & Hành lang',
          polygon: rectToPolygonMm(xStairEnd, xCorrEnd, ySeam, yLivingStart),
          enclosed: true,
          accessCellIds: [],
        });
        if (wc1Id) {
          pushCell({
            id: wc1Id,
            floor: 1,
            kind: 'wc',
            roomType: 'wc',
            label: `WC ${wcIndex}`,
            polygon: rectToPolygonMm(xCorrEnd, frontBand.maxX, ySeam, yLivingStart),
            enclosed: true,
            accessCellIds: [],
          });
          remainingWcs--;
          wcIndex++;
        }

        // REAR WIDE BAND (full wider-back / L-wing width!):
        // On 'daylight-open', carve a real central skylight shaft on the outer corner; otherwise full Kitchen + Wing Room
        // with a dedicated 1050mm entry corridor along the seam so BOTH Kitchen & Wing Room have REAL geometric doors!
        const extraWingRoom = rW >= 6200 || (floorsCount === 1 && (remainingBeds > 0 || hasWorship));
        if (extraWingRoom) {
          const wingCorrH = 1050;
          const yWingRoomsTop = ySeam - wingCorrH;
          pushCell({
            id: `fl1-corridor-wing`,
            floor: 1,
            kind: 'corridor',
            label: 'Hành lang nhánh mở rộng',
            polygon: rectToPolygonMm(rearBand.minX, rearBand.maxX, yWingRoomsTop, ySeam),
            enclosed: true,
            accessCellIds: [],
          });

          const splitX = Math.round(rearBand.minX + rW * 0.54);
          const kitchenId = `fl1-kitchen`;
          pushCell({
            id: kitchenId,
            floor: 1,
            kind: 'room',
            roomType: 'kitchen',
            label: 'Bếp & Phòng ăn mở rộng',
            polygon: rectToPolygonMm(rearBand.minX, splitX, rearBand.minY, yWingRoomsTop),
            enclosed: true,
            accessCellIds: [],
          });
          pushFurn(makeFurnitureInsideRect('f1-dining', 1, kitchenId, 'Bộ bàn ăn', rearBand.minX, splitX, rearBand.minY, yWingRoomsTop, 1400, 850));

          if (floorsCount === 1 && remainingBeds > 0) {
            const bid = `fl1-bed-${bedIndex}`;
            pushCell({
              id: bid,
              floor: 1,
              kind: 'room',
              roomType: 'bedroom',
              label: 'Phòng ngủ Master (cánh mở rộng)',
              polygon: rectToPolygonMm(splitX, rearBand.maxX, rearBand.minY, yWingRoomsTop),
              enclosed: true,
              accessCellIds: [],
            });
            pushFurn(makeFurnitureInsideRect(`${bid}-bed`, 1, bid, 'Giường Master', splitX, rearBand.maxX, rearBand.minY, yWingRoomsTop, 1800, 2000));
            bedIndex++;
            remainingBeds--;
          } else if (strategy === 'daylight-open') {
            pushCell({
              id: `fl1-lightwell-wing`,
              floor: 1,
              kind: 'lightwell',
              label: 'Sân trong & Giếng trời cánh mở rộng',
              polygon: rectToPolygonMm(splitX, rearBand.maxX, rearBand.minY, yWingRoomsTop),
              enclosed: false,
              isWedge: true,
              accessCellIds: [],
            });
          } else {
            const useAsBed = remainingBeds >= 3;
            const wingId = useAsBed ? `fl1-bed-${bedIndex}` : `fl1-family-wing`;
            pushCell({
              id: wingId,
              floor: 1,
              kind: 'room',
              roomType: useAsBed ? 'bedroom' : 'other',
              label: useAsBed ? `Phòng ngủ ${bedIndex} (T1 cánh rộng)` : 'Phòng sinh hoạt / Ăn (cánh L)',
              polygon: rectToPolygonMm(splitX, rearBand.maxX, rearBand.minY, yWingRoomsTop),
              enclosed: true,
              accessCellIds: [],
            });
            if (useAsBed) {
              pushFurn(makeFurnitureInsideRect(`${wingId}-bed`, 1, wingId, 'Giường ngủ', splitX, rearBand.maxX, rearBand.minY, yWingRoomsTop, 1600, 2000));
              bedIndex++;
              remainingBeds--;
            }
          }
        } else {
          const kitchenId = `fl1-kitchen`;
          pushCell({
            id: kitchenId,
            floor: 1,
            kind: 'room',
            roomType: 'kitchen',
            label: 'Bếp & Phòng ăn mở rộng',
            polygon: rectToPolygonMm(rearBand.minX, rearBand.maxX, rearBand.minY, ySeam),
            enclosed: true,
            accessCellIds: [],
          });
          pushFurn(makeFurnitureInsideRect('f1-dining', 1, kitchenId, 'Bộ bàn ăn', rearBand.minX, rearBand.maxX, rearBand.minY, ySeam, 1400, 850));
        }
      } else {
        // UPPER FLOORS (2..N) STEPPED / L-WING:
        // Master Bedroom claims the WIDER band! Corridor spine connects Front <-> Rear through exact overlap!
        const floorsLeft = floorsCount - fl + 1;
        const bedsForFloor =
          fl === floorsCount
            ? remainingBeds
            : Math.min(remainingBeds, Math.max(1, Math.ceil(remainingBeds / floorsLeft)));
        const wcsForFloor =
          fl === floorsCount
            ? remainingWcs
            : Math.min(remainingWcs, Math.max(1, Math.ceil(remainingWcs / floorsLeft)));
        const worshipHere = hasWorship && fl === floorsCount;

        // Allocate front band rooms & rear band rooms
        const frontItems: Array<{ kind: 'room' | 'wc'; roomType: 'bedroom' | 'wc' | 'worship' | 'other'; label: string; wt: number }> = [];
        const rearItems: Array<{ kind: 'room' | 'wc'; roomType: 'bedroom' | 'wc' | 'worship' | 'other'; label: string; wt: number }> = [];

        const rearIsWider = rW >= fW;
        let bRem = bedsForFloor;
        let wRem = wcsForFloor;

        // Place Master Bedroom in the WIDER band first!
        if (bRem > 0) {
          const masterSpec = {
            kind: 'room' as const,
            roomType: 'bedroom' as const,
            label: bedIndex === 1 ? 'Phòng ngủ Master' : `Phòng ngủ ${bedIndex}`,
            wt: 1.4,
          };
          if (rearIsWider) rearItems.push(masterSpec);
          else frontItems.push(masterSpec);
          bedIndex++;
          remainingBeds--;
          bRem--;
        }
        // Distribute remaining bedrooms across the other band
        while (bRem > 0) {
          const spec = {
            kind: 'room' as const,
            roomType: 'bedroom' as const,
            label: `Phòng ngủ ${bedIndex}`,
            wt: 1.1,
          };
          if (frontItems.length <= rearItems.length) frontItems.push(spec);
          else rearItems.push(spec);
          bedIndex++;
          remainingBeds--;
          bRem--;
        }
        if (worshipHere) {
          frontItems.push({ kind: 'room', roomType: 'worship', label: 'Phòng thờ', wt: 0.9 });
        }
        while (wRem > 0) {
          const wcSpec = { kind: 'wc' as const, roomType: 'wc' as const, label: `WC ${wcIndex}`, wt: 0.55 };
          if (rearItems.length <= frontItems.length) rearItems.push(wcSpec);
          else frontItems.push(wcSpec);
          wcIndex++;
          remainingWcs--;
          wRem--;
        }
        if (frontItems.length === 0) {
          frontItems.push({ kind: 'room', roomType: 'other', label: 'Phòng sinh hoạt chung', wt: 1.0 });
        }
        if (rearItems.length === 0) {
          rearItems.push({ kind: 'room', roomType: 'other', label: 'Phòng làm việc / Đọc sách', wt: 1.0 });
        }

        // Front band partition: preserve EVERY mm left of spineX0 so partition conservation === 0.00%!
        const fLeftExtra = spineX0 - frontBand.minX;
        if (fLeftExtra >= 450) {
          pushCell({
            id: `fl${fl}-front-left-ext`,
            floor: fl,
            kind: 'balcony',
            label: 'Logia thoáng trước',
            polygon: rectToPolygonMm(frontBand.minX, spineX0, ySeam, frontBand.maxY),
            enclosed: false,
            isWedge: true,
            accessCellIds: [],
          });
        } else if (fLeftExtra >= 20) {
          pushCell({
            id: `fl${fl}-front-left-gap`,
            floor: fl,
            kind: 'unassigned',
            label: 'Khe giật cấp mặt tiền',
            polygon: rectToPolygonMm(frontBand.minX, spineX0, ySeam, frontBand.maxY),
            enclosed: false,
            isWedge: true,
            accessCellIds: [],
          });
        }
        const stairH = Math.min(2400, Math.round(fD * 0.52));
        const yStairEnd = ySeam + stairH;
        pushCell({
          id: `fl${fl}-stair`,
          floor: fl,
          kind: 'stair',
          label: 'Cầu thang',
          polygon: rectToPolygonMm(spineX0, spineX1, ySeam, yStairEnd),
          enclosed: true,
          accessCellIds: [],
        });
        pushCell({
          id: `fl${fl}-corridor-front`,
          floor: fl,
          kind: 'corridor',
          label: 'Hành lang trước',
          polygon: rectToPolygonMm(spineX0, spineX1, yStairEnd, frontBand.maxY),
          enclosed: true,
          accessCellIds: [],
        });

        // Slice frontBand right of spineX1 horizontally into frontItems
        const fTotWt = frontItems.reduce((s, it) => s + it.wt, 0);
        let fy = ySeam;
        frontItems.forEach((it, idx) => {
          const ny = idx === frontItems.length - 1 ? frontBand.maxY : Math.round(fy + (fD * it.wt) / fTotWt);
          const cid = `fl${fl}-f-${it.roomType}-${idx + 1}`;
          pushCell({
            id: cid,
            floor: fl,
            kind: it.kind,
            roomType: it.roomType,
            label: it.label,
            polygon: rectToPolygonMm(spineX1, frontBand.maxX, fy, ny),
            enclosed: true,
            accessCellIds: [],
          });
          if (it.roomType === 'bedroom') {
            pushFurn(makeFurnitureInsideRect(`${cid}-bed`, fl, cid, 'Giường ngủ', spineX1, frontBand.maxX, fy, ny, 1800, 2000));
          }
          fy = ny;
        });

        // Rear band partition: corridor connects from ySeam down into rearBand, and rooms sit on BOTH left & right of spine if wide!
        const rCorrY0 = rearBand.minY;
        pushCell({
          id: `fl${fl}-corridor-rear`,
          floor: fl,
          kind: 'corridor',
          label: 'Hành lang sau',
          polygon: rectToPolygonMm(spineX0, spineX1, rCorrY0, ySeam),
          enclosed: true,
          accessCellIds: [],
        });

        const rLeftW = spineX0 - rearBand.minX;
        let rightRearItems = rearItems;
        if (rLeftW >= 2200 && rearItems.length >= 2) {
          // Place one rear item cleanly in the left rear extension!
          const leftIt = rearItems[rearItems.length - 1];
          rightRearItems = rearItems.slice(0, rearItems.length - 1);
          const lcid = `fl${fl}-rl-${leftIt.roomType}`;
          pushCell({
            id: lcid,
            floor: fl,
            kind: leftIt.kind,
            roomType: leftIt.roomType,
            label: leftIt.label,
            polygon: rectToPolygonMm(rearBand.minX, spineX0, rearBand.minY, ySeam),
            enclosed: true,
            accessCellIds: [],
          });
          if (leftIt.roomType === 'bedroom') {
            pushFurn(makeFurnitureInsideRect(`${lcid}-bed`, fl, lcid, 'Giường ngủ', rearBand.minX, spineX0, rearBand.minY, ySeam, 1600, 2000));
          }
        } else if (rLeftW >= 450) {
          pushCell({
            id: `fl${fl}-rear-left-light`,
            floor: fl,
            kind: strategy === 'daylight-open' ? 'lightwell' : 'balcony',
            label: strategy === 'daylight-open' ? 'Giếng trời cạnh thang' : 'Ban công bên sau',
            polygon: rectToPolygonMm(rearBand.minX, spineX0, rearBand.minY, ySeam),
            enclosed: false,
            isWedge: true,
            accessCellIds: [],
          });
        } else if (rLeftW >= 20) {
          pushCell({
            id: `fl${fl}-rear-left-gap`,
            floor: fl,
            kind: 'unassigned',
            label: 'Khe giật cấp hậu',
            polygon: rectToPolygonMm(rearBand.minX, spineX0, rearBand.minY, ySeam),
            enclosed: false,
            isWedge: true,
            accessCellIds: [],
          });
        }

        const rTotWt = rightRearItems.reduce((s, it) => s + it.wt, 0);
        let ry = rearBand.minY;
        rightRearItems.forEach((it, idx) => {
          const ny = idx === rightRearItems.length - 1 ? ySeam : Math.round(ry + (rD * it.wt) / rTotWt);
          const cid = `fl${fl}-r-${it.roomType}-${idx + 1}`;
          pushCell({
            id: cid,
            floor: fl,
            kind: it.kind,
            roomType: it.roomType,
            label: it.label,
            polygon: rectToPolygonMm(spineX1, rearBand.maxX, ry, ny),
            enclosed: true,
            accessCellIds: [],
          });
          if (it.roomType === 'bedroom') {
            pushFurn(makeFurnitureInsideRect(`${cid}-bed`, fl, cid, 'Giường ngủ', spineX1, rearBand.maxX, ry, ny, 1800, 2000));
          }
          ry = ny;
        });
      }

      // Partition all 6 exact disjoint exterior pieces around the Stepped / L-Wing Core!
      const sWedges = partitionEnvelopeAroundSteppedCoreMm(workEnv, frontBand, rearBand);
      assignWedgePiece(fl, 'rear', sWedges.rear, 'rear', usedCabRef, wOverrides);
      assignWedgePiece(fl, 'front', sWedges.front, 'front', usedCabRef, wOverrides);
      assignWedgePiece(fl, 'front-left', sWedges.frontLeft, 'left', usedCabRef, wOverrides);
      assignWedgePiece(fl, 'front-right', sWedges.frontRight, 'right', usedCabRef, wOverrides);
      assignWedgePiece(fl, 'rear-left', sWedges.rearLeft, 'left', usedCabRef, wOverrides);
      assignWedgePiece(fl, 'rear-right', sWedges.rearRight, 'right', usedCabRef, wOverrides);
    } else {
      // ==================== SINGLE CORE (RECTANGULAR / ROTATED AXIS / ECONOMICAL / CUSTOM EDIT) ====================
      const core = frontBand;
      const coreW = Math.max(1500, core.maxX - core.minX);
      const coreD = Math.max(2000, core.maxY - core.minY);
      const corrId = `fl${fl}-corridor`;
      const stairId = `fl${fl}-stair`;
      const corrW = Math.min(1150, Math.max(950, Math.round(coreW * 0.22)));
      const stairD = floorsCount > 1 ? Math.min(2800, Math.max(2000, Math.round(coreD * 0.24))) : 0;
      const midY0 = Math.round(core.minY + (coreD - stairD) / 2);
      const midY1 = midY0 + stairD;

      const customSpecs = options?.customRoomsByFloor?.[fl];
      if (customSpecs && customSpecs.length > 0) {
        const spineX = core.minX + corrW;
        if (midY0 > core.minY) {
          pushCell({
            id: `${corrId}-rear`,
            floor: fl,
            kind: 'corridor',
            label: 'Hành lang sau',
            polygon: rectToPolygonMm(core.minX, spineX, core.minY, midY0),
            enclosed: true,
            accessCellIds: [],
          });
        }
        if (stairD > 0) {
          pushCell({
            id: stairId,
            floor: fl,
            kind: 'stair',
            label: 'Cầu thang',
            polygon: rectToPolygonMm(core.minX, spineX, midY0, midY1),
            enclosed: true,
            accessCellIds: [],
          });
        }
        pushCell({
          id: corrId,
          floor: fl,
          kind: 'corridor',
          label: 'Hành lang chung',
          polygon: rectToPolygonMm(core.minX, spineX, stairD > 0 ? midY1 : core.minY, core.maxY),
          enclosed: true,
          accessCellIds: [],
        });

        const totalWt = customSpecs.reduce((s, r) => s + Math.max(0.4, r.weight || 1), 0);
        let curY = core.minY;
        customSpecs.forEach((sp, idx) => {
          const nextY =
            idx === customSpecs.length - 1
              ? core.maxY
              : Math.round(curY + (coreD * Math.max(0.4, sp.weight || 1)) / totalWt);
          const isWc = sp.type === 'bathroom';
          const roomType: Cell['roomType'] =
            sp.type === 'living'
              ? 'living'
              : sp.type === 'kitchen'
              ? 'kitchen'
              : sp.type === 'bedroom'
              ? 'bedroom'
              : sp.type === 'bathroom'
              ? 'wc'
              : sp.type === 'altar'
              ? 'worship'
              : 'other';
          pushCell({
            id: sp.id || `fl${fl}-custom-${idx + 1}`,
            floor: fl,
            kind: isWc ? 'wc' : 'room',
            roomType,
            label: sp.label,
            polygon: rectToPolygonMm(spineX, core.maxX, curY, nextY),
            enclosed: true,
            accessCellIds: [],
          });
          curY = nextY;
        });
      } else if (fl === 1) {
        const livingD = Math.max(2800, Math.round((coreD - Math.max(1800, stairD)) * 0.52));
        const midBandD = Math.max(1800, stairD);
        const yLivingStart = core.maxY - livingD;
        const yMidStart = Math.max(core.minY + 2200, yLivingStart - midBandD);

        const livingId = `fl1-living`;
        const kitchenId = `fl1-kitchen`;
        const wc1Id = remainingWcs > 0 ? `fl1-wc-${wcIndex}` : null;

        pushCell({
          id: livingId,
          floor: 1,
          kind: 'room',
          roomType: 'living',
          label: 'Phòng khách',
          polygon: rectToPolygonMm(core.minX, core.maxX, yLivingStart, core.maxY),
          enclosed: true,
          accessCellIds: [],
        });
        pushFurn(makeFurnitureInsideRect('f1-sofa', 1, livingId, 'Sofa & Bàn trà', core.minX, core.maxX, yLivingStart, core.maxY, 2000, 1100));

        const stairW = floorsCount > 1 ? Math.min(1600, Math.round(coreW * 0.36)) : 0;
        const wcW = wc1Id ? Math.min(1500, Math.max(1150, Math.round((coreW - stairW) * 0.48))) : 0;
        const xStairEnd = core.minX + stairW;
        const xCorrEnd = core.maxX - wcW;

        if (stairW > 0) {
          pushCell({
            id: stairId,
            floor: 1,
            kind: 'stair',
            label: 'Cầu thang',
            polygon: rectToPolygonMm(core.minX, xStairEnd, yMidStart, yLivingStart),
            enclosed: true,
            accessCellIds: [],
          });
        }
        pushCell({
          id: corrId,
          floor: 1,
          kind: 'corridor',
          label: 'Hành lang chung',
          polygon: rectToPolygonMm(xStairEnd, xCorrEnd, yMidStart, yLivingStart),
          enclosed: true,
          accessCellIds: [],
        });
        if (wc1Id) {
          pushCell({
            id: wc1Id,
            floor: 1,
            kind: 'wc',
            roomType: 'wc',
            label: `WC ${wcIndex}`,
            polygon: rectToPolygonMm(xCorrEnd, core.maxX, yMidStart, yLivingStart),
            enclosed: true,
            accessCellIds: [],
          });
          remainingWcs--;
          wcIndex++;
        }

        if (floorsCount === 1 && (remainingBeds > 0 || remainingWcs > 0 || hasWorship)) {
          // 1-Floor House: central vertical 1000mm hallway spine between Kitchen (left) & Bedrooms/WC/Worship (right)
          // so EVERY room has a REAL geometric doorway directly onto the corridor!
          const rearCorrW = 1000;
          const xKitEnd = Math.round(core.minX + (coreW - rearCorrW) * 0.44);
          const xRearCorrEnd = xKitEnd + rearCorrW;

          pushCell({
            id: kitchenId,
            floor: 1,
            kind: 'room',
            roomType: 'kitchen',
            label: 'Bếp & Phòng ăn',
            polygon: rectToPolygonMm(core.minX, xKitEnd, core.minY, yMidStart),
            enclosed: true,
            accessCellIds: [],
          });
          pushFurn(makeFurnitureInsideRect('f1-dining', 1, kitchenId, 'Bộ bàn ăn', core.minX, xKitEnd, core.minY, yMidStart, 1200, 800));

          pushCell({
            id: `fl1-corridor-rear`,
            floor: 1,
            kind: 'corridor',
            label: 'Hành lang phòng ngủ',
            polygon: rectToPolygonMm(xKitEnd, xRearCorrEnd, core.minY, yMidStart),
            enclosed: true,
            accessCellIds: [],
          });

          const f1Extras: Array<{ kind: 'room' | 'wc'; roomType: 'bedroom' | 'wc' | 'worship'; label: string; weight: number }> = [];
          while (remainingBeds > 0) {
            f1Extras.push({
              kind: 'room',
              roomType: 'bedroom',
              label: bedIndex === 1 ? 'Phòng ngủ Master' : `Phòng ngủ ${bedIndex}`,
              weight: bedIndex === 1 ? 1.3 : 1.0,
            });
            bedIndex++;
            remainingBeds--;
          }
          while (remainingWcs > 0) {
            f1Extras.push({ kind: 'wc', roomType: 'wc', label: `WC ${wcIndex}`, weight: 0.72 });
            wcIndex++;
            remainingWcs--;
          }
          if (hasWorship) {
            f1Extras.push({ kind: 'room', roomType: 'worship', label: 'Phòng thờ', weight: 0.75 });
          }
          const totalWt = f1Extras.reduce((s, it) => s + it.weight, 0);
          let curY = core.minY;
          const rearH = yMidStart - core.minY;
          f1Extras.forEach((it, idx) => {
            const nextY = idx === f1Extras.length - 1 ? yMidStart : Math.round(curY + (rearH * it.weight) / totalWt);
            const cid = `fl1-extra-${it.roomType}-${idx + 1}`;
            pushCell({
              id: cid,
              floor: 1,
              kind: it.kind,
              roomType: it.roomType,
              label: it.label,
              polygon: rectToPolygonMm(xRearCorrEnd, core.maxX, curY, nextY),
              enclosed: true,
              accessCellIds: [],
            });
            if (it.roomType === 'bedroom') {
              pushFurn(makeFurnitureInsideRect(`${cid}-bed`, 1, cid, 'Giường ngủ', xRearCorrEnd, core.maxX, curY, nextY, 1800, 2000));
            }
            curY = nextY;
          });
        } else {
          pushCell({
            id: kitchenId,
            floor: 1,
            kind: 'room',
            roomType: 'kitchen',
            label: 'Bếp & Phòng ăn',
            polygon: rectToPolygonMm(core.minX, core.maxX, core.minY, yMidStart),
            enclosed: true,
            accessCellIds: [],
          });
          pushFurn(makeFurnitureInsideRect('f1-dining', 1, kitchenId, 'Bộ bàn ăn', core.minX, core.maxX, core.minY, yMidStart, 1300, 820));
        }
      } else {
        const spineX = core.minX + corrW;
        const floorsLeft = floorsCount - fl + 1;
        const bedsForFloor =
          fl === floorsCount
            ? remainingBeds
            : Math.min(remainingBeds, Math.max(1, Math.ceil(remainingBeds / floorsLeft)));
        const wcsForFloor =
          fl === floorsCount
            ? remainingWcs
            : Math.min(remainingWcs, Math.max(1, Math.ceil(remainingWcs / floorsLeft)));
        const worshipHere = hasWorship && fl === floorsCount;

        if (midY0 > core.minY) {
          pushCell({
            id: `${corrId}-rear`,
            floor: fl,
            kind: 'corridor',
            label: 'Hành lang sau',
            polygon: rectToPolygonMm(core.minX, spineX, core.minY, midY0),
            enclosed: true,
            accessCellIds: [],
          });
        }
        pushCell({
          id: stairId,
          floor: fl,
          kind: 'stair',
          label: 'Cầu thang',
          polygon: rectToPolygonMm(core.minX, spineX, midY0, midY1),
          enclosed: true,
          accessCellIds: [],
        });
        pushCell({
          id: corrId,
          floor: fl,
          kind: 'corridor',
          label: 'Hành lang chung',
          polygon: rectToPolygonMm(core.minX, spineX, midY1, core.maxY),
          enclosed: true,
          accessCellIds: [],
        });

        const items: Array<{ kind: 'room' | 'wc'; roomType: 'bedroom' | 'wc' | 'worship' | 'other'; label: string; weight: number }> = [];
        for (let b = 0; b < bedsForFloor; b++) {
          items.push({
            kind: 'room',
            roomType: 'bedroom',
            label: bedIndex === 1 ? 'Phòng ngủ Master' : `Phòng ngủ ${bedIndex}`,
            weight: bedIndex === 1 ? 1.35 : 1.1,
          });
          bedIndex++;
          remainingBeds--;
        }
        for (let w = 0; w < wcsForFloor; w++) {
          items.push({ kind: 'wc', roomType: 'wc', label: `WC ${wcIndex}`, weight: 0.55 });
          wcIndex++;
          remainingWcs--;
        }
        if (worshipHere) {
          items.push({ kind: 'room', roomType: 'worship', label: 'Phòng thờ', weight: 0.9 });
        }
        if (items.length === 0) {
          items.push({ kind: 'room', roomType: 'other', label: 'Phòng sinh hoạt chung', weight: 1.0 });
        }

        const totalWt = items.reduce((s, it) => s + it.weight, 0);
        let curY = core.minY;
        items.forEach((it, idx) => {
          const nextY = idx === items.length - 1 ? core.maxY : Math.round(curY + (coreD * it.weight) / totalWt);
          const cid = `fl${fl}-${it.roomType}-${idx + 1}`;
          pushCell({
            id: cid,
            floor: fl,
            kind: it.kind,
            roomType: it.roomType,
            label: it.label,
            polygon: rectToPolygonMm(spineX, core.maxX, curY, nextY),
            enclosed: true,
            accessCellIds: [],
          });
          if (it.roomType === 'bedroom') {
            pushFurn(makeFurnitureInsideRect(`${cid}-bed`, fl, cid, 'Giường ngủ', spineX, core.maxX, curY, nextY, 1800, 2000));
          }
          curY = nextY;
        });
      }

      const wedges = partitionEnvelopeAroundCoreMm(workEnv, core);
      assignWedgePiece(fl, 'rear', wedges.rear, 'rear', usedCabRef, wOverrides);
      assignWedgePiece(fl, 'front', wedges.front, 'front', usedCabRef, wOverrides);
      assignWedgePiece(fl, 'left', wedges.left, 'left', usedCabRef, wOverrides);
      assignWedgePiece(fl, 'right', wedges.right, 'right', usedCabRef, wOverrides);
    }

    // Step 6: Extract REAL geometric Doors & Daylight Windows from actual shared walls of this floor!
    const flCells = cells.slice(flStartIdx);
    const flOpenings = buildRealOpeningsForFloor(fl, flCells, buildableEnvelope);
    openings.push(...flOpenings);
  }

  const model: FloorPlanModel = {
    version: 2,
    modelVersion: 2,
    solverVersion: SOLVER_V2_VERSION,
    validatorVersion: VALIDATOR_V2_VERSION,
    lot,
    buildableEnvelope,
    cells,
    openings,
    furniture,
    activeFeatures,
    morphology: analysis.morphology,
    strategy,
    axisAngleDeg: Math.round((axisAngleRad * 180) / Math.PI),
    topologyTag: coreSol.topologyTag,
    isFallbackMode: options?.isFallbackMode,
  };

  const derived = deriveHouseMetricsV2(model, options?.rates);
  const validation = validateFloorPlanV2(model, program);
  return { model, derived, validation };
}
