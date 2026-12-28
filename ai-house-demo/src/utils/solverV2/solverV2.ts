import { HouseConfig } from '../../types/house';
import { createRectPolygon, isIrregularLandPolygon } from '../landPolygon';
import { deriveHouseMetricsV2, PricingRatesV2 } from './derive';
import {
  areaM2,
  clipPolygonByHalfPlaneMm,
  ensurePositiveWindingMm,
  getBoundsMm,
  horizontalSpanAtYMm,
  isSimplePolygonMm,
  mToMm,
  polygonCentroidMm,
  rectToPolygonMm,
  toPolygonMm,
} from './geometryMm';
import {
  buildRealOpeningsForFloor,
  classifyPlotMorphology,
  solveBestRectInBandMm,
} from './morphology';
import {
  Cell,
  DerivedHouseMetrics,
  FloorPlanModel,
  ForbiddenFeature,
  FurnitureFootprint,
  LotModel,
  Opening,
  PointMm,
  PolygonMm,
  RequiredRoomSpec,
  RoomProgram,
  StrategyId,
  ValidationReportV2,
} from './types';
import { VALIDATOR_V2_VERSION, validateFloorPlanV2 } from './validatorV2';

export const SOLVER_V2_VERSION = '2.3.0-direct-polygon-skewed-wing';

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
      targetAreaM2: 20,
      maxAreaM2: 50,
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
      targetAreaM2: 18,
      maxAreaM2: 45,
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
      targetAreaM2: i === 1 ? 16 : 13,
      maxAreaM2: 36,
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

/**
 * Slices `poly` horizontally to band [y0, y1] (exact edge-to-edge touching exterior slanted walls — ZERO double walls!).
 */
function clipBandY(poly: PolygonMm, y0: number, y1: number): PolygonMm {
  return clipPolygonByHalfPlaneMm(
    clipPolygonByHalfPlaneMm(poly, (p) => p.y - y0),
    (p) => y1 - p.y
  );
}

/**
 * Slices `poly` vertically to [x0, x1].
 */
function clipBandX(poly: PolygonMm, x0: number, x1: number): PolygonMm {
  return clipPolygonByHalfPlaneMm(
    clipPolygonByHalfPlaneMm(poly, (p) => p.x - x0),
    (p) => x1 - p.x
  );
}

/**
 * Carves a sharp rear acute tip (< 62°, e.g., 55° rear corner) off `envelope` cleanly using a SINGLE diagonal cut,
 * returning `{ usableShell, acuteOpenPoly, angleDeg }`.
 * GUARANTEES: area(usableShell) + area(acuteOpenPoly) === area(envelope) and overlap === 0!
 */
function carveAcuteRearTipMm(
  envelope: PolygonMm,
  legScale = 1.0
): { usableShell: PolygonMm; acuteOpenPoly: PolygonMm | null; angleDeg: number } {
  const pos = ensurePositiveWindingMm(envelope);
  const b = getBoundsMm(pos);
  const midY = (b.minY + b.maxY) / 2;
  const n = pos.length;

  let bestIdx = -1;
  let bestDeg = 180;
  for (let i = 0; i < n; i++) {
    const prev = pos[(i - 1 + n) % n];
    const cur = pos[i];
    const next = pos[(i + 1) % n];
    if (cur.y > midY) continue;
    const v1x = prev.x - cur.x;
    const v1y = prev.y - cur.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 1200 || l2 < 1200) continue;
    // Convex corner check in positive winding
    const cross = (cur.x - prev.x) * (next.y - cur.y) - (cur.y - prev.y) * (next.x - cur.x);
    if (cross <= 0) continue;
    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
    const deg = Math.round((Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI);
    if (deg < 66 && deg < bestDeg) {
      bestDeg = deg;
      bestIdx = i;
    }
  }

  if (bestIdx < 0) {
    return { usableShell: pos, acuteOpenPoly: null, angleDeg: 90 };
  }

  const prev = pos[(bestIdx - 1 + n) % n];
  const apex = pos[bestIdx];
  const next = pos[(bestIdx + 1) % n];
  const v1x = prev.x - apex.x;
  const v1y = prev.y - apex.y;
  const v2x = next.x - apex.x;
  const v2y = next.y - apex.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  const leg1 = Math.min(l1 * 0.32 * legScale, 2800 * legScale);
  const leg2 = Math.min(l2 * 0.32 * legScale, 2800 * legScale);

  const p1: PointMm = { x: Math.round(apex.x + (v1x / l1) * leg1), y: Math.round(apex.y + (v1y / l1) * leg1) };
  const p2: PointMm = { x: Math.round(apex.x + (v2x / l2) * leg2), y: Math.round(apex.y + (v2y / l2) * leg2) };

  // Line (p1 -> p2): keep apex side for acuteOpenPoly, opposite side for usableShell!
  const nx = -(p2.y - p1.y);
  const ny = p2.x - p1.x;
  const apexSign = (apex.x - p1.x) * nx + (apex.y - p1.y) * ny;
  const openSign = apexSign >= 0 ? 1 : -1;

  const acuteOpenPoly = clipPolygonByHalfPlaneMm(pos, (p) => openSign * ((p.x - p1.x) * nx + (p.y - p1.y) * ny));
  const usableShell = clipPolygonByHalfPlaneMm(pos, (p) => -openSign * ((p.x - p1.x) * nx + (p.y - p1.y) * ny));

  if (areaM2(acuteOpenPoly) < 0.8 || areaM2(usableShell) < 16) {
    return { usableShell: pos, acuteOpenPoly: null, angleDeg: bestDeg };
  }

  return { usableShell, acuteOpenPoly, angleDeg: bestDeg };
}

/**
 * Places a furniture footprint strictly inside the largest inscribed rectangle of a polygonal room!
 */
function makeFurnitureInsidePoly(
  id: string,
  floor: number,
  cellId: string,
  label: string,
  poly: PolygonMm,
  wMm: number,
  dMm: number
): FurnitureFootprint | null {
  const b = getBoundsMm(poly);
  const inner = solveBestRectInBandMm(poly, b.minY + 120, b.maxY - 120, 900, 900, 120);
  if (!inner) return null;
  const availW = inner.maxX - inner.minX - 200;
  const availD = inner.maxY - inner.minY - 200;
  if (availW < 600 || availD < 600) return null;
  const fw = Math.min(wMm, availW);
  const fd = Math.min(dMm, availD);
  const cx = Math.round((inner.minX + inner.maxX) / 2);
  const cy = Math.round((inner.minY + inner.maxY) / 2);
  const fp = rectToPolygonMm(cx - fw / 2, cx + fw / 2, cy - fd / 2, cy + fd / 2);
  return { id, floor, cellId, label, footprint: fp, clearance: fp };
}

export interface SolveV2Result {
  model: FloorPlanModel;
  derived: DerivedHouseMetrics;
  validation: ValidationReportV2;
}

/**
 * SOLVER KERNEL V2.2 — DIRECT-POLYGON SINGLE-WALL ARCHITECTURE!
 *
 * ZERO DOUBLE WALLS! ZERO BOX-INSIDE-A-BOX! ZERO FAKE CABINET STUFFING!
 * - Strategy A ('max-usable'): Single outer wall flush with plot boundary; rooms slice edge-to-edge
 *   straight to the outer walls so Living, Kitchen & Master Bedrooms expand into the full real width;
 *   only sharp acute tip (< 66°) is carved by a single glass/sliding wall into an open garden/skylight/drying corner!
 * - Strategy B ('daylight-open'): Deeper front courtyard (+1.0m) + larger open acute skylight/garden
 *   + central stairwell lightwell for maximum 2-side cross-ventilation & greenery!
 * - Strategy C ('economical-box'): Builds ONLY ONE clean 0° rectangular outer wall (NO outer slanted wall!),
 *   leaving all irregular lot space outside as natural outdoor garden — genuine 15–25% cost savings & zero double walls!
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

  // Step 2: Build true `buildableEnvelope` behind front setback
  const lotBounds = getBoundsMm(lot.lotPolygon);
  const strategyExtraFrontMm = strategy === 'daylight-open' ? 1000 : 0;
  const effectiveFrontSetbackMm = Math.min(
    Math.max(0, lot.setbacksMm.front + strategyExtraFrontMm),
    Math.max(0, lotBounds.depthMm - 5500)
  );
  const frontCutY = lotBounds.maxY - effectiveFrontSetbackMm;
  const rawEnvelope = clipPolygonByHalfPlaneMm(lot.lotPolygon, (p) => frontCutY - p.y);
  const analysis = classifyPlotMorphology(rawEnvelope);

  // For 'economical-box': the house shell ITSELF is ONLY the single clean 0° inscribed rectangle (NO outer slanted wall!)
  let buildableEnvelope = rawEnvelope;
  let topologyTag = 'Xây 1 lớp tường bám ranh (phòng mở tràn ra biên)';

  if (strategy === 'economical-box') {
    const rb = getBoundsMm(rawEnvelope);
    const econRect = solveBestRectInBandMm(rawEnvelope, rb.minY + 100, rb.maxY, 3200, 4800, 60);
    if (econRect) {
      buildableEnvelope = rectToPolygonMm(econRect.minX, econRect.maxX, econRect.minY, econRect.maxY);
      topologyTag = `Nhà vuông 1 lớp tường ${( (econRect.maxX - econRect.minX) / 1000 ).toFixed(1)}×${( (econRect.maxY - econRect.minY) / 1000 ).toFixed(1)}m (phần đất méo làm sân ngoài trời)`;
    }
  } else if (strategy === 'daylight-open') {
    topologyTag = '1 lớp tường bám ranh + Sân đệm & Giếng trời góc nhọn mở rộng';
  } else {
    topologyTag =
      analysis.morphology === 'l-shape'
        ? '1 lớp tường chữ L — phòng chính ăn trọn cánh L'
        : analysis.morphology === 'wider-back'
        ? '1 lớp tường bám ranh nở hậu — Khách/Bếp/Master bung hết bề ngang'
        : analysis.morphology === 'narrower-back'
        ? '1 lớp tường bám ranh thóp hậu — ưu tiên mặt tiền rộng cho phòng chính'
        : '1 lớp tường bám ranh — tối đa diện tích phòng chính (0 tường kép)';
  }

  const envAreaM2 = areaM2(buildableEnvelope);
  const envBounds = getBoundsMm(buildableEnvelope);
  if (!isSimplePolygonMm(buildableEnvelope) || envAreaM2 < 16 || envBounds.depthMm < 4800 || envBounds.widthMm < 3200) {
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
      topologyTag,
      isFallbackMode: options?.isFallbackMode,
      infeasibleReason: 'Vùng xây dựng quá hẹp (< 3,2m × 4,8m hoặc < 16m²) — không thể bố trí phòng ở đạt chuẩn.',
    };
    const derived = deriveHouseMetricsV2(infeasibleModel, options?.rates);
    const validation = validateFloorPlanV2(infeasibleModel, program);
    return { model: infeasibleModel, derived, validation };
  }

  // Step 3: Carve ONLY sharp acute rear corner (< 66°) into an open Skylight / Garden / Drying zone (single diagonal wall!)
  const { usableShell, acuteOpenPoly, angleDeg: acuteAngleDeg } =
    strategy === 'economical-box'
      ? { usableShell: buildableEnvelope, acuteOpenPoly: null, angleDeg: 90 }
      : carveAcuteRearTipMm(buildableEnvelope, strategy === 'daylight-open' ? 1.35 : 1.0);

  const uBounds = getBoundsMm(usableShell);
  const uDepth = uBounds.maxY - uBounds.minY;

  // Check if user dragged walls via floorOverrides (if dragged outside buildableEnvelope, we intentionally shift to let Validator catch it!)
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

  const pushCell = (c: Cell) => {
    if (c.polygon.length < 3 || areaM2(c.polygon) < 0.04) return;
    const b = getBoundsMm(c.polygon);
    const innerRect = solveBestRectInBandMm(c.polygon, b.minY + 40, b.maxY - 40, 600, 600, 40);
    cells.push({
      ...c,
      usableRectMm: innerRect
        ? { widthMm: innerRect.maxX - innerRect.minX, depthMm: innerRect.maxY - innerRect.minY }
        : { widthMm: b.widthMm, depthMm: b.depthMm },
    });
  };

  for (let fl = 1; fl <= floorsCount; fl++) {
    const flStartIdx = cells.length;
    const ov = options?.floorOverrides?.[fl];
    const hasWallDrag =
      ov &&
      (Math.abs(ov.leftDelta || 0) > 0.05 ||
        Math.abs(ov.rightDelta || 0) > 0.05 ||
        Math.abs(ov.frontDelta || 0) > 0.05 ||
        Math.abs(ov.backDelta || 0) > 0.05);

    // Apply user wall-drag shift cleanly onto usableShell if dragged (lets Validator V2 catch out-of-bounds drags!)
    // Note: inward-only front pullback on top floor (e.g. frontDelta < 0 for terrace) is kept as an open terrace cell so area stays conserved!
    const isInwardTopTerrace =
      fl > 1 &&
      ov &&
      (ov.frontDelta || 0) < -0.05 &&
      Math.abs(ov.leftDelta || 0) <= 0.05 &&
      Math.abs(ov.rightDelta || 0) <= 0.05 &&
      Math.abs(ov.backDelta || 0) <= 0.05;

    let flShell: PolygonMm = usableShell;
    if (isInwardTopTerrace) {
      const cutY = uBounds.maxY + mToMm(ov!.frontDelta || 0);
      const innerCut = clipPolygonByHalfPlaneMm(usableShell, (p) => cutY - p.y);
      const terracePoly = clipPolygonByHalfPlaneMm(usableShell, (p) => p.y - cutY);
      if (areaM2(innerCut) >= 14 && areaM2(terracePoly) >= 1.0) {
        flShell = innerCut;
        pushCell({
          id: `fl${fl}-front-terrace`,
          floor: fl,
          kind: 'balcony',
          label: `Sân thượng trước T${fl}`,
          polygon: terracePoly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [],
        });
      }
    } else if (hasWallDrag) {
      flShell = usableShell.map((p) => {
        const isLeft = p.x < (uBounds.minX + uBounds.maxX) / 2;
        const isFront = p.y > (uBounds.minY + uBounds.maxY) / 2;
        return {
          x: p.x + (isLeft ? -mToMm(ov!.leftDelta || 0) : mToMm(ov!.rightDelta || 0)),
          y: p.y + (isFront ? mToMm(ov!.frontDelta || 0) : -mToMm(ov!.backDelta || 0)),
        };
      });
    }

    const fb = getBoundsMm(flShell);
    const fDepth = fb.maxY - fb.minY;

    // 1. Add Acute Corner Open Zone (if carved & not hidden by user)
    if (acuteOpenPoly && areaM2(acuteOpenPoly) >= 0.4) {
      const ovRear = options?.irregularWedgeOverrides?.['wedge-rear-utility'];
      if (ovRear === 'hidden') {
        pushCell({
          id: `fl${fl}-acute-dead`,
          floor: fl,
          kind: 'unassigned',
          label: `Góc nhọn ${acuteAngleDeg}° (để trống)`,
          polygon: acuteOpenPoly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [],
        });
      } else {
        pushCell({
          id: `fl${fl}-acute-open`,
          floor: fl,
          kind: fl === 1 ? 'yard' : fl === 2 ? 'balcony' : 'drying',
          label:
            fl === 1
              ? `Sân cây & Giếng trời góc ${acuteAngleDeg}°`
              : fl === 2
              ? `Ban công & Giếng trời góc ${acuteAngleDeg}°`
              : `Sân phơi & Giếng trời góc ${acuteAngleDeg}°`,
          polygon: acuteOpenPoly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [],
        });
      }
    }

    // 2. Determine continuous vertical circulation spine X aligned across all floors!
    const midY = Math.round((fb.minY + fb.maxY) / 2);
    const midSpan = horizontalSpanAtYMm(flShell, midY) || [fb.minX, fb.maxX];
    const frontSpan = horizontalSpanAtYMm(flShell, fb.maxY - Math.min(1200, fDepth * 0.15)) || midSpan;
    const rearSpan = horizontalSpanAtYMm(flShell, fb.minY + Math.min(1800, fDepth * 0.25)) || midSpan;
    const commonMinX = Math.max(frontSpan[0], midSpan[0], rearSpan[0]);
    const commonMaxX = Math.min(frontSpan[1], midSpan[1], rearSpan[1]);
    const commonW = Math.max(2400, commonMaxX - commonMinX);

    const customSpecs = options?.customRoomsByFloor?.[fl];
    if (customSpecs && customSpecs.length > 0) {
      // User explicitly edited/deleted rooms on this floor -> partition flShell directly!
      const spineX = commonMinX + Math.min(1300, Math.round(commonW * 0.28));
      const leftStrip = clipPolygonByHalfPlaneMm(flShell, (p) => spineX - p.x);
      const rightRoomsPoly = clipPolygonByHalfPlaneMm(flShell, (p) => p.x - spineX);
      const stairD = floorsCount > 1 ? Math.min(2800, Math.round(fDepth * 0.24)) : 0;
      const sY0 = Math.round(fb.minY + (fDepth - stairD) / 2);
      const sY1 = sY0 + stairD;

      if (stairD > 0) {
        pushCell({ id: `fl${fl}-corr-rear`, floor: fl, kind: 'corridor', label: 'Hành lang sau', polygon: clipBandY(leftStrip, fb.minY, sY0), enclosed: true, accessCellIds: [] });
        pushCell({ id: `fl${fl}-stair`, floor: fl, kind: 'stair', label: 'Cầu thang', polygon: clipBandY(leftStrip, sY0, sY1), enclosed: true, accessCellIds: [] });
        pushCell({ id: `fl${fl}-corr-front`, floor: fl, kind: 'corridor', label: 'Hành lang chung', polygon: clipBandY(leftStrip, sY1, fb.maxY), enclosed: true, accessCellIds: [] });
      } else {
        pushCell({ id: `fl${fl}-corridor`, floor: fl, kind: 'corridor', label: 'Hành lang chung', polygon: leftStrip, enclosed: true, accessCellIds: [] });
      }

      const totWt = customSpecs.reduce((s, r) => s + Math.max(0.4, r.weight || 1), 0);
      let cy = fb.minY;
      customSpecs.forEach((sp, idx) => {
        const ny = idx === customSpecs.length - 1 ? fb.maxY : Math.round(cy + (fDepth * Math.max(0.4, sp.weight || 1)) / totWt);
        const rPoly = clipBandY(rightRoomsPoly, cy, ny);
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
          polygon: rPoly,
          enclosed: true,
          accessCellIds: [],
        });
        cy = ny;
      });
    } else if (fl === 1) {
      // ==================== FLOOR 1: DIRECT FULL-WIDTH POLYGON BANDS (0 DOUBLE WALLS!) ====================
      // Front band -> Living Room touching BOTH left & right outer walls!
      // Mid band -> Stair (flush left wall) + Central Corridor + WC1 (flush right wall)!
      // Rear band -> Kitchen & Dining touching BOTH left & right outer walls (or Kitchen + Wing Room on wide/L-lots)!
      const midBandD = floorsCount > 1 ? Math.min(2800, Math.max(2000, Math.round(fDepth * 0.23))) : Math.min(2000, Math.round(fDepth * 0.18));
      const livingD = Math.max(2800, Math.round((fDepth - midBandD) * 0.46));
      const yLivingStart = fb.maxY - livingD;
      const yMidStart = Math.max(fb.minY + 2400, yLivingStart - midBandD);

      // 1a. Living Room (full-width edge-to-edge polygon!)
      const livingPoly = clipBandY(flShell, yLivingStart, fb.maxY);
      const livingId = `fl1-living`;
      pushCell({
        id: livingId,
        floor: 1,
        kind: 'room',
        roomType: 'living',
        label: 'Phòng khách',
        polygon: livingPoly,
        enclosed: true,
        accessCellIds: [],
      });
      const sofa = makeFurnitureInsidePoly('f1-sofa', 1, livingId, 'Sofa & Bàn trà', livingPoly, 2100, 1100);
      if (sofa) furniture.push(sofa);

      // 1b. Middle Band (full-width edge-to-edge polygon — keeps Stair, Corridor & WC compact; turns wide slanted left wing into a real functional space!)
      const midBandPoly = clipBandY(flShell, yMidStart, yLivingStart);
      const midB = getBoundsMm(midBandPoly);
      const midW = midB.maxX - midB.minX;
      const wc1Id = remainingWcs > 0 ? `fl1-wc-${wcIndex}` : null;
      const leftWingExtraMm = commonMinX - midB.minX;
      const hasWideLeftWingF1 = leftWingExtraMm >= 1600;
      const stairStartX = hasWideLeftWingF1 ? commonMinX : midB.minX;
      const usableMidW = midB.maxX - stairStartX;
      const stairW = floorsCount > 1 ? Math.min(2000, Math.max(1450, Math.round(usableMidW * 0.36))) : 0;
      const wcW = wc1Id ? Math.min(1800, Math.max(1250, Math.round(usableMidW * 0.30))) : 0;
      const xStairSplit = stairStartX + stairW;
      const xWcSplit = midB.maxX - wcW;

      if (hasWideLeftWingF1) {
        const leftMidWingPoly = clipPolygonByHalfPlaneMm(midBandPoly, (p) => stairStartX - p.x);
        if (strategy === 'daylight-open') {
          pushCell({
            id: `fl1-left-garden`,
            floor: 1,
            kind: 'yard',
            label: 'Sân vườn tiểu cảnh bên',
            polygon: leftMidWingPoly,
            enclosed: false,
            isWedge: true,
            accessCellIds: [],
          });
        } else {
          pushCell({
            id: `fl1-left-study`,
            floor: 1,
            kind: 'room',
            roomType: 'other',
            label: 'Góc làm việc / Thư giãn',
            polygon: leftMidWingPoly,
            enclosed: true,
            accessCellIds: [],
          });
        }
      }

      if (stairW > 0) {
        pushCell({
          id: `fl1-stair`,
          floor: 1,
          kind: 'stair',
          label: 'Cầu thang',
          polygon: clipBandX(midBandPoly, stairStartX, xStairSplit),
          enclosed: true,
          accessCellIds: [],
        });
      }
      const corrMidPoly = clipBandX(midBandPoly, stairW > 0 ? xStairSplit : stairStartX, wc1Id ? xWcSplit : midB.maxX);
      pushCell({
        id: `fl1-corridor`,
        floor: 1,
        kind: 'corridor',
        label: 'Hành lang chung',
        polygon: corrMidPoly,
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
          polygon: clipPolygonByHalfPlaneMm(midBandPoly, (p) => p.x - xWcSplit),
          enclosed: true,
          accessCellIds: [],
        });
        remainingWcs--;
        wcIndex++;
      }

      // 1c. Rear Band (full-width edge-to-edge polygon — expands naturally with wider rear / L-wing!)
      const rearBandPoly = clipBandY(flShell, fb.minY, yMidStart);
      const rearB = getBoundsMm(rearBandPoly);
      const rearW = rearB.maxX - rearB.minX;
      const rearH = yMidStart - fb.minY;

      if (floorsCount === 1 && (remainingBeds > 0 || remainingWcs > 0 || hasWorship)) {
        // 1-Floor house: central vertical 1050mm corridor between Kitchen (left) & Bedrooms/WC/Worship (right)
        const corrCenter = Math.round((commonMinX + commonMaxX) / 2);
        const cx0 = corrCenter - 525;
        const cx1 = corrCenter + 525;
        const kitPoly = clipPolygonByHalfPlaneMm(rearBandPoly, (p) => cx0 - p.x);
        const rCorrPoly = clipBandX(rearBandPoly, cx0, cx1);
        const rRightPoly = clipPolygonByHalfPlaneMm(rearBandPoly, (p) => p.x - cx1);

        pushCell({ id: `fl1-kitchen`, floor: 1, kind: 'room', roomType: 'kitchen', label: 'Bếp & Phòng ăn', polygon: kitPoly, enclosed: true, accessCellIds: [] });
        const dt = makeFurnitureInsidePoly('f1-dining', 1, 'fl1-kitchen', 'Bộ bàn ăn', kitPoly, 1300, 820);
        if (dt) furniture.push(dt);
        pushCell({ id: `fl1-corridor-rear`, floor: 1, kind: 'corridor', label: 'Hành lang phòng ngủ', polygon: rCorrPoly, enclosed: true, accessCellIds: [] });

        const f1Extras: Array<{ kind: 'room' | 'wc'; roomType: 'bedroom' | 'wc' | 'worship'; label: string; wt: number }> = [];
        while (remainingBeds > 0) {
          f1Extras.push({ kind: 'room', roomType: 'bedroom', label: bedIndex === 1 ? 'Phòng ngủ Master' : `Phòng ngủ ${bedIndex}`, wt: bedIndex === 1 ? 1.3 : 1.0 });
          bedIndex++;
          remainingBeds--;
        }
        while (remainingWcs > 0) {
          f1Extras.push({ kind: 'wc', roomType: 'wc', label: `WC ${wcIndex}`, wt: 0.75 });
          wcIndex++;
          remainingWcs--;
        }
        if (hasWorship) {
          f1Extras.push({ kind: 'room', roomType: 'worship', label: 'Phòng thờ', wt: 0.8 });
        }
        const totWt = f1Extras.reduce((s, it) => s + it.wt, 0);
        let cy = fb.minY;
        f1Extras.forEach((it, idx) => {
          const ny = idx === f1Extras.length - 1 ? yMidStart : Math.round(cy + (rearH * it.wt) / totWt);
          const ep = clipBandY(rRightPoly, cy, ny);
          const cid = `fl1-extra-${it.roomType}-${idx + 1}`;
          pushCell({ id: cid, floor: 1, kind: it.kind, roomType: it.roomType, label: it.label, polygon: ep, enclosed: true, accessCellIds: [] });
          if (it.roomType === 'bedroom') {
            const bf = makeFurnitureInsidePoly(`${cid}-bed`, 1, cid, 'Giường ngủ', ep, 1800, 2000);
            if (bf) furniture.push(bf);
          }
          cy = ny;
        });
      } else if (rearW >= 6600 && rearH >= 3400) {
        // Wide rear / L-wing (width >= 6.6m): horizontal 1100mm corridor at top of rear band -> Kitchen (left) + Dining/Wing Room or Daylight Courtyard (right)!
        const yWingTop = yMidStart - 1100;
        const wingCorrPoly = clipBandY(rearBandPoly, yWingTop, yMidStart);
        const wingLowerPoly = clipBandY(rearBandPoly, fb.minY, yWingTop);
        const xWingSplit = Math.round(rearB.minX + rearW * 0.52);

        pushCell({ id: `fl1-corridor-wing`, floor: 1, kind: 'corridor', label: 'Hành lang nhánh sau', polygon: wingCorrPoly, enclosed: true, accessCellIds: [] });
        const kitPoly = clipPolygonByHalfPlaneMm(wingLowerPoly, (p) => xWingSplit - p.x);
        const rightWingPoly = clipPolygonByHalfPlaneMm(wingLowerPoly, (p) => p.x - xWingSplit);
        pushCell({ id: `fl1-kitchen`, floor: 1, kind: 'room', roomType: 'kitchen', label: 'Bếp & Phòng ăn', polygon: kitPoly, enclosed: true, accessCellIds: [] });
        const dt = makeFurnitureInsidePoly('f1-dining', 1, 'fl1-kitchen', 'Bộ bàn ăn', kitPoly, 1400, 850);
        if (dt) furniture.push(dt);

        if (strategy === 'daylight-open') {
          pushCell({ id: `fl1-wing-garden`, floor: 1, kind: 'yard', label: 'Sân vườn & Giếng trời cánh mở rộng', polygon: rightWingPoly, enclosed: false, isWedge: true, accessCellIds: [] });
        } else {
          const useBed = remainingBeds >= 3;
          const wid = useBed ? `fl1-bed-${bedIndex}` : `fl1-family-wing`;
          pushCell({
            id: wid,
            floor: 1,
            kind: 'room',
            roomType: useBed ? 'bedroom' : 'other',
            label: useBed ? `Phòng ngủ ${bedIndex} (T1)` : 'Phòng sinh hoạt / Bếp phụ',
            polygon: rightWingPoly,
            enclosed: true,
            accessCellIds: [],
          });
          if (useBed) {
            const bf = makeFurnitureInsidePoly(`${wid}-bed`, 1, wid, 'Giường ngủ', rightWingPoly, 1600, 2000);
            if (bf) furniture.push(bf);
            bedIndex++;
            remainingBeds--;
          }
        }
      } else {
        // Standard & Nở hậu rear band: Full-width spacious Kitchen & Dining touching both slanted exterior walls!
        pushCell({
          id: `fl1-kitchen`,
          floor: 1,
          kind: 'room',
          roomType: 'kitchen',
          label: 'Bếp & Phòng ăn',
          polygon: rearBandPoly,
          enclosed: true,
          accessCellIds: [],
        });
        const dt = makeFurnitureInsidePoly('f1-dining', 1, 'fl1-kitchen', 'Bộ bàn ăn', rearBandPoly, 1450, 860);
        if (dt) furniture.push(dt);
      }
    } else {
      // ==================== UPPER FLOORS (2..N): SINGLE-WALL POLYGONAL ROOMS TOUCHING OUTER BOUNDARY! ====================
      // Smart Skewed-Wing Support:
      // - Keep Corridor/Staircase compact (~1.2–1.5m wide) anchored on the straight circulation spine [spineLeftX, spineRightX].
      // - If the slanted left wall opens out wide (>= 1.8m to the left of spineLeftX), turn that ENTIRE left wing into a
      //   real Bedroom / Master / Study / Side Balcony instead of dumping 15m² into a giant corridor!
      // - Keep WC compact (<= 2.4m depth, ~3.5–5.5m²), NEVER blowing up to 15m²!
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

      const corrW = Math.min(1350, Math.max(1100, Math.round(commonW * 0.26)));
      const leftSkewOverhangMm = commonMinX - fb.minX;
      const hasSkewedLeftWing = leftSkewOverhangMm >= 1800;

      const spineLeftX = hasSkewedLeftWing ? commonMinX : fb.minX;
      const spineRightX = commonMinX + corrW;

      const spineZone = hasSkewedLeftWing
        ? clipBandX(flShell, spineLeftX, spineRightX)
        : clipPolygonByHalfPlaneMm(flShell, (p) => spineRightX - p.x);
      const rightZone = clipPolygonByHalfPlaneMm(flShell, (p) => p.x - spineRightX);
      const leftWingZone = hasSkewedLeftWing
        ? clipPolygonByHalfPlaneMm(flShell, (p) => spineLeftX - p.x)
        : [];

      const stairD = Math.min(2800, Math.max(2000, Math.round(fDepth * 0.23)));
      const sY0 = Math.round(fb.minY + (fDepth - stairD) / 2);
      const sY1 = sY0 + stairD;

      const rearCorrPoly = clipBandY(spineZone, fb.minY, sY0);
      const stairPoly = clipBandY(spineZone, sY0, sY1);
      const frontCorrPoly = clipBandY(spineZone, sY1, fb.maxY);

      if (areaM2(rearCorrPoly) >= 0.3) {
        pushCell({ id: `fl${fl}-corr-rear`, floor: fl, kind: 'corridor', label: 'Hành lang sau', polygon: rearCorrPoly, enclosed: true, accessCellIds: [] });
      }
      pushCell({ id: `fl${fl}-stair`, floor: fl, kind: 'stair', label: 'Cầu thang', polygon: stairPoly, enclosed: true, accessCellIds: [] });
      if (areaM2(frontCorrPoly) >= 0.3) {
        pushCell({ id: `fl${fl}-corr-front`, floor: fl, kind: 'corridor', label: 'Hành lang chung', polygon: frontCorrPoly, enclosed: true, accessCellIds: [] });
      }

      // Build functional items for this floor
      let bedsLeftHere = bedsForFloor;
      let worshipLeftHere = worshipHere;

      // Utilize wide slanted left wing (`leftWingZone`) directly as a real functional room or open side balcony!
      if (hasSkewedLeftWing && areaM2(leftWingZone) >= 4.0) {
        if (strategy === 'daylight-open' && fl === floorsCount) {
          pushCell({
            id: `fl${fl}-left-balcony`,
            floor: fl,
            kind: 'balcony',
            label: 'Sân vườn & Ban công cánh trái',
            polygon: leftWingZone,
            enclosed: false,
            isWedge: true,
            accessCellIds: [],
          });
        } else if (bedsLeftHere >= 2) {
          const cid = `fl${fl}-left-bed-${bedIndex}`;
          pushCell({
            id: cid,
            floor: fl,
            kind: 'room',
            roomType: 'bedroom',
            label: bedIndex === 1 ? 'Phòng ngủ Master' : `Phòng ngủ ${bedIndex}`,
            polygon: leftWingZone,
            enclosed: true,
            accessCellIds: [],
          });
          const bf = makeFurnitureInsidePoly(`${cid}-bed`, fl, cid, 'Giường ngủ', leftWingZone, 1800, 2000);
          if (bf) furniture.push(bf);
          bedIndex++;
          remainingBeds--;
          bedsLeftHere--;
        } else if (worshipLeftHere) {
          pushCell({
            id: `fl${fl}-left-worship`,
            floor: fl,
            kind: 'room',
            roomType: 'worship',
            label: 'Phòng thờ',
            polygon: leftWingZone,
            enclosed: true,
            accessCellIds: [],
          });
          worshipLeftHere = false;
        } else {
          pushCell({
            id: `fl${fl}-left-lounge`,
            floor: fl,
            kind: 'room',
            roomType: 'other',
            label: fl === floorsCount ? 'Phòng sinh hoạt / Làm việc' : 'Phòng đọc sách & Thay đồ',
            polygon: leftWingZone,
            enclosed: true,
            accessCellIds: [],
          });
        }
      } else if (hasSkewedLeftWing && areaM2(leftWingZone) >= 0.4) {
        pushCell({
          id: `fl${fl}-left-balcony`,
          floor: fl,
          kind: 'balcony',
          label: 'Ban công hông trái',
          polygon: leftWingZone,
          enclosed: false,
          isWedge: true,
          accessCellIds: [],
        });
      }

      // Build ordered room stack in `rightZone` (touching front, right & rear exterior walls!):
      // Keep WC strictly compact (max depth <= 2300mm) so WC stays 3.0–5.5m² and Bedrooms/Master get the generous area!
      const items: Array<{ kind: 'room' | 'wc'; roomType: 'bedroom' | 'wc' | 'worship' | 'other'; label: string; wt: number; maxDepthMm?: number }> = [];
      for (let b = 0; b < bedsLeftHere; b++) {
        items.push({
          kind: 'room',
          roomType: 'bedroom',
          label: bedIndex === 1 ? 'Phòng ngủ Master' : `Phòng ngủ ${bedIndex}`,
          wt: bedIndex === 1 ? 1.55 : 1.25,
        });
        bedIndex++;
        remainingBeds--;
      }
      for (let w = 0; w < wcsForFloor; w++) {
        items.push({ kind: 'wc', roomType: 'wc', label: `WC ${wcIndex}`, wt: 0.48, maxDepthMm: 2250 });
        wcIndex++;
        remainingWcs--;
      }
      if (worshipLeftHere) {
        items.push({ kind: 'room', roomType: 'worship', label: 'Phòng thờ', wt: 1.0 });
      }
      if (items.length === 0) {
        items.push({ kind: 'room', roomType: 'other', label: 'Phòng sinh hoạt chung', wt: 1.0 });
      } else if (items.filter((i) => i.kind !== 'wc').length === 1 && fDepth >= 8500) {
        // When only 1 bedroom + 1 WC sit on a deep floor, add a dedicated Study/Family room or Terrace so Bedroom isn't 35m² & WC isn't oversized!
        items.push({
          kind: 'room',
          roomType: 'other',
          label: fl === floorsCount ? 'Phòng sinh hoạt / Sân phơi' : 'Phòng làm việc / Thay đồ',
          wt: 0.85,
        });
      }

      const rearWEst = rearSpan[1] - rearSpan[0];
      const frontWEst = frontSpan[1] - frontSpan[0];
      const wcs = items.filter((i) => i.kind === 'wc');
      const nonWcs = items.filter((i) => i.kind !== 'wc');
      if (frontWEst > rearWEst) nonWcs.reverse();
      const ordered: typeof items = [];
      if (nonWcs.length >= 2 && wcs.length >= 1) {
        ordered.push(nonWcs[0], ...wcs, ...nonWcs.slice(1));
      } else {
        ordered.push(...nonWcs, ...wcs);
      }

      // Compute exact heights honoring WC maxDepthMm cap (2.25m) and distributing remaining depth proportionally to rooms!
      const fixedWcDepth = ordered.reduce((acc, it) => acc + (it.maxDepthMm ? Math.min(it.maxDepthMm, Math.round(fDepth * 0.22)) : 0), 0);
      const roomAvailDepth = Math.max(2000, fDepth - fixedWcDepth);
      const roomTotWt = ordered.reduce((acc, it) => acc + (it.maxDepthMm ? 0 : it.wt), 0) || 1;

      let cy = fb.minY;
      ordered.forEach((it, idx) => {
        const bandD = it.maxDepthMm
          ? Math.min(it.maxDepthMm, Math.round(fDepth * 0.22))
          : Math.round((roomAvailDepth * it.wt) / roomTotWt);
        const ny = idx === ordered.length - 1 ? fb.maxY : Math.min(fb.maxY - 600, cy + bandD);
        const rPoly = clipBandY(rightZone, cy, ny);
        const rB = getBoundsMm(rPoly);
        const rSpanW = rB.maxX - rB.minX;
        if (it.kind === 'wc' && rSpanW >= 3400) {
          // Keep WC compact (~4.0–4.8m²) adjacent to corridor plumbing shaft; use exterior half as Skylight / Laundry / Drying balcony!
          const wcSplitX = rB.minX + 2050;
          const wcPoly = clipPolygonByHalfPlaneMm(rPoly, (p) => wcSplitX - p.x);
          const extAuxPoly = clipPolygonByHalfPlaneMm(rPoly, (p) => p.x - wcSplitX);
          const cid = `fl${fl}-wc-${idx + 1}`;
          pushCell({
            id: cid,
            floor: fl,
            kind: 'wc',
            roomType: 'wc',
            label: it.label,
            polygon: wcPoly,
            enclosed: true,
            accessCellIds: [],
          });
          pushCell({
            id: `fl${fl}-wc-aux-${idx + 1}`,
            floor: fl,
            kind: strategy === 'daylight-open' ? 'lightwell' : fl === floorsCount ? 'drying' : 'balcony',
            label:
              strategy === 'daylight-open'
                ? 'Giếng trời & Thông gió WC'
                : fl === floorsCount
                ? 'Khu giặt phơi thoáng'
                : 'Logia / Thông gió bên',
            polygon: extAuxPoly,
            enclosed: false,
            isWedge: true,
            accessCellIds: [],
          });
        } else {
          const cid = `fl${fl}-${it.roomType}-${idx + 1}`;
          pushCell({
            id: cid,
            floor: fl,
            kind: it.kind,
            roomType: it.roomType,
            label: it.label,
            polygon: rPoly,
            enclosed: true,
            accessCellIds: [],
          });
          if (it.roomType === 'bedroom') {
            const bf = makeFurnitureInsidePoly(`${cid}-bed`, fl, cid, 'Giường ngủ', rPoly, 1800, 2000);
            if (bf) furniture.push(bf);
          }
        }
        cy = ny;
      });
    }

    // Step 4: Generate REAL geometric Doors & Daylight Windows from actual shared/exterior walls!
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
    axisAngleDeg: 0,
    topologyTag,
    isFallbackMode: options?.isFallbackMode,
  };

  const derived = deriveHouseMetricsV2(model, options?.rates);
  const validation = validateFloorPlanV2(model, program);
  return { model, derived, validation };
}
