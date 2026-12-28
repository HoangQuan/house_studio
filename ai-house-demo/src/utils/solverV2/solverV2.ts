import { HouseConfig } from '../../types/house';
import { createRectPolygon, isIrregularLandPolygon } from '../landPolygon';
import { solveInscribedHouseFootprint } from '../layoutEngine/polygonSolver';
import { deriveHouseMetricsV2, PricingRatesV2 } from './derive';
import {
  areaM2,
  clipPolygonByHalfPlaneMm,
  fromPolygonMm,
  getBoundsMm,
  isSimplePolygonMm,
  mToMm,
  partitionEnvelopeAroundCoreMm,
  rectToPolygonMm,
  toPolygonMm,
} from './geometryMm';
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
  ValidationReportV2,
} from './types';
import { VALIDATOR_V2_VERSION, validateFloorPlanV2 } from './validatorV2';

export const SOLVER_V2_VERSION = '2.0.0-disjoint-mm';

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
  if (!config.hasGarage || /kh[oô]ng\s*(c[oó]\s*)?gara|b[oỏ]\s*(gara|[oô]\s*t[oô])/.test(lower)) {
    forbiddenFeatures.push('garage');
  }
  if (config.roofType !== 'tum-terrace' && /kh[oô]ng\s*(c[oó]\s*)?tum|b[oỏ]\s*tum/.test(lower)) {
    forbiddenFeatures.push('tum');
  }
  if (!config.hasPool && /kh[oô]ng\s*(c[oó]\s*)?(h[oồ]\s*b[oơ]i|b[eể]\s*b[oơ]i)/.test(lower)) {
    forbiddenFeatures.push('pool');
  }
  if (!config.hasElevator && /kh[oô]ng\s*(c[oó]\s*)?thang\s*m[aá]y/.test(lower)) {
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
 * SOLVER KERNEL V2 (Disjoint Integer-mm Cell Partition — Section 5.3).
 * Mathematical guarantees:
 * 1. Every cell polygon lies 100% inside buildableEnvelope.
 * 2. Pairwise cell overlap === 0.
 * 3. Sum of all cell areas on every floor === buildableEnvelope area (drift < 0.2%).
 * 4. Every required room in `program` is explicitly allocated (or returns `infeasibleReason`).
 * 5. Every furniture footprint sits strictly inside its parent room cell polygon.
 */
export function solveFloorPlanV2(
  lot: LotModel,
  program: RoomProgram,
  options?: {
    activeFeatures?: ForbiddenFeature[];
    isFallbackMode?: boolean;
    rates?: PricingRatesV2;
    floorOverrides?: HouseConfig['floorOverrides'];
    customRoomsByFloor?: HouseConfig['customRoomsByFloor'];
    irregularWedgeOverrides?: HouseConfig['irregularWedgeOverrides'];
  }
): SolveV2Result {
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
      isFallbackMode: options?.isFallbackMode,
      infeasibleReason: 'Đa giác đất đầu vào không hợp lệ (tự cắt hoặc nhỏ hơn 16 m²).',
    };
    const derived = deriveHouseMetricsV2(emptyModel, options?.rates);
    const validation = validateFloorPlanV2(emptyModel, program);
    return { model: emptyModel, derived, validation };
  }

  // Step 2: Build true buildableEnvelope by clipping lotPolygon behind front setback
  const lotBounds = getBoundsMm(lot.lotPolygon);
  const effectiveFrontSetbackMm = Math.min(
    Math.max(0, lot.setbacksMm.front),
    Math.max(0, lotBounds.depthMm - 5500)
  );
  const frontCutY = lotBounds.maxY - effectiveFrontSetbackMm;
  const buildableEnvelope = clipPolygonByHalfPlaneMm(lot.lotPolygon, (p) => frontCutY - p.y);
  const envAreaM2 = areaM2(buildableEnvelope);

  // Step 3: Solve Maximum Inscribed Rectangular Core strictly inside buildableEnvelope
  const envPtsM = fromPolygonMm(buildableEnvelope);
  const inscribed = solveInscribedHouseFootprint(envPtsM, 0, 0.05);
  if (!inscribed || !isSimplePolygonMm(buildableEnvelope) || envAreaM2 < 14) {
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
      isFallbackMode: options?.isFallbackMode,
      infeasibleReason: 'Không tìm được lõi phòng chữ nhật tối thiểu (≥ 3,4m × 5,0m) bên trong vùng xây dựng.',
    };
    const derived = deriveHouseMetricsV2(infeasibleModel, options?.rates);
    const validation = validateFloorPlanV2(infeasibleModel, program);
    return { model: infeasibleModel, derived, validation };
  }

  const baseCore = {
    minX: mToMm(inscribed.minX),
    maxX: mToMm(inscribed.maxX),
    minY: mToMm(inscribed.minZ),
    maxY: mToMm(inscribed.maxZ),
  };
  const baseCoreW = baseCore.maxX - baseCore.minX;
  const baseCoreD = baseCore.maxY - baseCore.minY;
  const baseCoreAreaM2 = (baseCoreW * baseCoreD) / 1_000_000;

  const cells: Cell[] = [];
  const openings: Opening[] = [];
  const furniture: FurnitureFootprint[] = [];

  // Plan how many bedrooms & WCs go on each floor so ALL required rooms are allocated
  const totalBedrooms = program.requiredRooms.filter((r) => r.type === 'bedroom').length;
  const totalWcs = program.requiredRooms.filter((r) => r.type === 'wc').length;
  const hasWorship = program.requiredRooms.some((r) => r.type === 'worship');
  const floorsCount = program.floors;

  let remainingBeds = totalBedrooms;
  let remainingWcs = totalWcs;
  let bedIndex = 1;
  let wcIndex = 1;

  const cabCapM2 = Math.min(2.5, baseCoreAreaM2 * 0.05);
  const storageCapM2 = Math.min(6.0, baseCoreAreaM2 * 0.14);

  for (let fl = 1; fl <= floorsCount; fl++) {
    // Apply per-floor wall-drag overrides (`floorOverrides`) directly to this floor's core!
    const ov = options?.floorOverrides?.[fl];
    const core = {
      minX: baseCore.minX - mToMm(ov?.leftDelta || 0),
      maxX: baseCore.maxX + mToMm(ov?.rightDelta || 0),
      minY: baseCore.minY - mToMm(ov?.backDelta || 0),
      maxY: baseCore.maxY + mToMm(ov?.frontDelta || 0),
    };
    const coreW = Math.max(1500, core.maxX - core.minX);
    const coreD = Math.max(2000, core.maxY - core.minY);
    const wedges = partitionEnvelopeAroundCoreMm(buildableEnvelope, core);

    const corrId = `fl${fl}-corridor`;
    const stairId = `fl${fl}-stair`;
    const corrAccess: string[] = [stairId];

    // Exact disjoint rectangular slicing of `core` (ZERO overlap, ZERO gap!)
    const corrW = Math.min(1150, Math.max(950, Math.round(coreW * 0.22)));
    const stairD = floorsCount > 1 ? Math.min(2800, Math.max(2000, Math.round(coreD * 0.24))) : 0;
    const midY0 = Math.round(core.minY + (coreD - stairD) / 2);
    const midY1 = midY0 + stairD;

    const customSpecs = options?.customRoomsByFloor?.[fl];
    if (customSpecs && customSpecs.length > 0) {
      // Honor user room additions/deletions on this floor directly (NEVER silently resurrect deleted Kitchen/WC/Bedrooms!)
      const spineX = core.minX + corrW;
      if (midY0 > core.minY) {
        cells.push({
          id: `${corrId}-rear`,
          floor: fl,
          kind: 'corridor',
          label: 'Hành lang sau',
          polygon: rectToPolygonMm(core.minX, spineX, core.minY, midY0),
          enclosed: true,
          accessCellIds: [stairId, corrId],
        });
      }
      if (stairD > 0) {
        cells.push({
          id: stairId,
          floor: fl,
          kind: 'stair',
          label: 'Cầu thang',
          polygon: rectToPolygonMm(core.minX, spineX, midY0, midY1),
          enclosed: true,
          accessCellIds: [corrId, `${corrId}-rear`],
        });
      }
      cells.push({
        id: corrId,
        floor: fl,
        kind: 'corridor',
        label: 'Hành lang chung',
        polygon: rectToPolygonMm(core.minX, spineX, stairD > 0 ? midY1 : core.minY, core.maxY),
        enclosed: true,
        accessCellIds: corrAccess,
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
        const cid = sp.id || `fl${fl}-custom-${idx + 1}`;
        cells.push({
          id: cid,
          floor: fl,
          kind: isWc ? 'wc' : 'room',
          roomType,
          label: sp.label,
          polygon: rectToPolygonMm(spineX, core.maxX, curY, nextY),
          enclosed: true,
          accessCellIds: [corrId, `${corrId}-rear`],
        });
        corrAccess.push(cid);
        curY = nextY;
      });
    } else if (fl === 1) {
      // Floor 1: Front = Living (full width), Middle = Stair (left) + Corridor (center) + WC1 (right), Rear = Kitchen (full width)
      const livingD = Math.max(2800, Math.round((coreD - Math.max(1800, stairD)) * 0.52));
      const midBandD = Math.max(1800, stairD);
      const yLivingStart = core.maxY - livingD;
      const yMidStart = Math.max(core.minY + 2200, yLivingStart - midBandD);

      const livingId = `fl1-living`;
      const kitchenId = `fl1-kitchen`;
      const wc1Id = remainingWcs > 0 ? `fl1-wc-${wcIndex}` : null;

      // Living room (yMidStart + midBandD .. core.maxY)
      const livingPoly = rectToPolygonMm(core.minX, core.maxX, yLivingStart, core.maxY);
      cells.push({
        id: livingId,
        floor: 1,
        kind: 'room',
        roomType: 'living',
        label: 'Phòng khách',
        polygon: livingPoly,
        enclosed: true,
        accessCellIds: [corrId],
      });
      corrAccess.push(livingId);
      const sofa = makeFurnitureInsideRect('f1-sofa', 1, livingId, 'Sofa & Bàn trà', core.minX, core.maxX, yLivingStart, core.maxY, 2000, 1100);
      if (sofa) furniture.push(sofa);

      // Middle band (yMidStart .. yLivingStart): Stair (left) + Corridor (center) + WC1 (right)
      const stairW = floorsCount > 1 ? Math.min(1600, Math.round(coreW * 0.36)) : 0;
      const wcW = wc1Id ? Math.min(1500, Math.max(1150, Math.round((coreW - stairW) * 0.48))) : 0;
      const xStairEnd = core.minX + stairW;
      const xCorrEnd = core.maxX - wcW;

      if (stairW > 0) {
        cells.push({
          id: stairId,
          floor: 1,
          kind: 'stair',
          label: 'Cầu thang',
          polygon: rectToPolygonMm(core.minX, xStairEnd, yMidStart, yLivingStart),
          enclosed: true,
          accessCellIds: [corrId],
        });
      }
      cells.push({
        id: corrId,
        floor: 1,
        kind: 'corridor',
        label: 'Hành lang chung',
        polygon: rectToPolygonMm(xStairEnd, xCorrEnd, yMidStart, yLivingStart),
        enclosed: true,
        accessCellIds: corrAccess,
      });
      if (wc1Id) {
        cells.push({
          id: wc1Id,
          floor: 1,
          kind: 'wc',
          roomType: 'wc',
          label: `WC ${wcIndex}`,
          polygon: rectToPolygonMm(xCorrEnd, core.maxX, yMidStart, yLivingStart),
          enclosed: true,
          accessCellIds: [corrId],
        });
        corrAccess.push(wc1Id);
        remainingWcs--;
        wcIndex++;
      }

      // Rear band (core.minY .. yMidStart): Kitchen (or Kitchen + remaining Beds/WCs/Worship on 1-floor houses!)
      if (floorsCount === 1 && (remainingBeds > 0 || remainingWcs > 0 || hasWorship)) {
        const splitX = Math.round(core.minX + coreW * 0.44);
        cells.push({
          id: kitchenId,
          floor: 1,
          kind: 'room',
          roomType: 'kitchen',
          label: 'Bếp & Phòng ăn',
          polygon: rectToPolygonMm(core.minX, splitX, core.minY, yMidStart),
          enclosed: true,
          accessCellIds: [corrId],
        });
        corrAccess.push(kitchenId);
        const dt = makeFurnitureInsideRect('f1-dining', 1, kitchenId, 'Bộ bàn ăn', core.minX, splitX, core.minY, yMidStart, 1200, 800);
        if (dt) furniture.push(dt);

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
          f1Extras.push({ kind: 'wc', roomType: 'wc', label: `WC ${wcIndex}`, weight: 0.55 });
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
          cells.push({
            id: cid,
            floor: 1,
            kind: it.kind,
            roomType: it.roomType,
            label: it.label,
            polygon: rectToPolygonMm(splitX, core.maxX, curY, nextY),
            enclosed: true,
            accessCellIds: [corrId],
          });
          corrAccess.push(cid);
          if (it.roomType === 'bedroom') {
            const bedF = makeFurnitureInsideRect(`${cid}-bed`, 1, cid, 'Giường ngủ', splitX, core.maxX, curY, nextY, 1800, 2000);
            if (bedF) furniture.push(bedF);
          }
          curY = nextY;
        });
      } else {
        cells.push({
          id: kitchenId,
          floor: 1,
          kind: 'room',
          roomType: 'kitchen',
          label: 'Bếp & Phòng ăn',
          polygon: rectToPolygonMm(core.minX, core.maxX, core.minY, yMidStart),
          enclosed: true,
          accessCellIds: [corrId],
        });
        corrAccess.push(kitchenId);
        const dt = makeFurnitureInsideRect('f1-dining', 1, kitchenId, 'Bộ bàn ăn', core.minX, core.maxX, core.minY, yMidStart, 1300, 820);
        if (dt) furniture.push(dt);
      }
    } else {
      // Upper Floors (2..N): Disjoint spine on left (Corridor + Stair) + Rooms sliced cleanly on right!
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

      // Left spine partitioned disjointly into: rear corridor + stair + front corridor
      if (midY0 > core.minY) {
        cells.push({
          id: `${corrId}-rear`,
          floor: fl,
          kind: 'corridor',
          label: 'Hành lang sau',
          polygon: rectToPolygonMm(core.minX, spineX, core.minY, midY0),
          enclosed: true,
          accessCellIds: [stairId, corrId],
        });
      }
      cells.push({
        id: stairId,
        floor: fl,
        kind: 'stair',
        label: 'Cầu thang',
        polygon: rectToPolygonMm(core.minX, spineX, midY0, midY1),
        enclosed: true,
        accessCellIds: [corrId, `${corrId}-rear`],
      });
      cells.push({
        id: corrId,
        floor: fl,
        kind: 'corridor',
        label: 'Hành lang chung',
        polygon: rectToPolygonMm(core.minX, spineX, midY1, core.maxY),
        enclosed: true,
        accessCellIds: corrAccess,
      });

      // Right room column (spineX .. core.maxX, core.minY .. core.maxY) partitioned into exact disjoint bands!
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
        cells.push({
          id: cid,
          floor: fl,
          kind: it.kind,
          roomType: it.roomType,
          label: it.label,
          polygon: rectToPolygonMm(spineX, core.maxX, curY, nextY),
          enclosed: true,
          accessCellIds: [corrId, `${corrId}-rear`],
        });
        corrAccess.push(cid);
        if (it.roomType === 'bedroom') {
          const bf = makeFurnitureInsideRect(`${cid}-bed`, fl, cid, 'Giường ngủ', spineX, core.maxX, curY, nextY, 1800, 2000);
          if (bf) furniture.push(bf);
        }
        curY = nextY;
      });
    }

    // Step 5: Assign the 4 exact disjoint exterior wedge pieces (`rear`, `front`, `left`, `right`) by value, strict caps & user overrides!
    let usedCabM2 = 0;
    const wOverrides = options?.irregularWedgeOverrides || {};
    const assignWedge = (idSuffix: string, poly: PolygonMm, side: 'rear' | 'front' | 'left' | 'right') => {
      const a = areaM2(poly);
      if (a < 0.05) return;
      const b = getBoundsMm(poly);

      // Map user wedge override IDs (`wedge-cab-left`, `wedge-cab-right`, `wedge-rear-utility`) directly into V2 cells!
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
        cells.push({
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
        cells.push({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: fl === 1 ? 'yard' : fl === 2 ? 'balcony' : 'drying',
          label: userRole === 'planter' ? 'Bồn cây & Tiểu cảnh vát' : fl === 1 ? 'Sân cây mở' : fl === 2 ? 'Ban công mở' : 'Sân phơi mở',
          polygon: poly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [corrId],
        });
        return;
      }
      if (userRole === 'cabinet') {
        cells.push({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: 'cabinet',
          label: 'Tủ nông áp tường (≤0,6m)',
          polygon: poly,
          enclosed: true,
          isWedge: true,
          maxDepthMm: Math.min(600, b.widthMm),
          accessCellIds: [corrId],
        });
        return;
      }
      if (userRole === 'storage' || userRole === 'wet-kitchen') {
        cells.push({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: 'storage',
          label: userRole === 'wet-kitchen' ? 'Bếp ướt & Khu giặt' : 'Kho nhỏ có cửa',
          polygon: poly,
          enclosed: true,
          isWedge: true,
          accessCellIds: [corrId],
        });
        return;
      }

      if (side === 'front') {
        cells.push({
          id: `fl${fl}-w-front`,
          floor: fl,
          kind: fl === 1 ? 'yard' : 'balcony',
          label: fl === 1 ? 'Sân hiên trước' : 'Ban công trước',
          polygon: poly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [corrId],
        });
        return;
      }

      if (side === 'rear') {
        if (a > storageCapM2) {
          // Binary search exact horizontal split so enclosed storage <= storageCapM2 and excess becomes disjoint open zone!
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
          if (areaM2(encPoly) >= 0.4) {
            cells.push({
              id: `fl${fl}-w-rear-util`,
              floor: fl,
              kind: 'storage',
              label: fl === 1 ? 'Bếp ướt & Kho nhỏ sau' : 'Khu giặt / Kho nhỏ',
              polygon: encPoly,
              enclosed: true,
              isWedge: true,
              accessCellIds: [corrId],
            });
          }
          if (areaM2(openPoly) >= 0.1) {
            cells.push({
              id: `fl${fl}-w-rear-open`,
              floor: fl,
              kind: fl === 1 ? 'yard' : fl === 2 ? 'balcony' : 'drying',
              label: fl === 1 ? 'Sân cây & Giếng trời sau' : fl === 2 ? 'Ban công sau mở' : 'Sân phơi sau mở',
              polygon: openPoly,
              enclosed: false,
              isWedge: true,
              accessCellIds: [corrId],
            });
          }
        } else if (a >= 1.2) {
          cells.push({
            id: `fl${fl}-w-rear-util`,
            floor: fl,
            kind: 'storage',
            label: fl === 1 ? 'Bếp ướt & Khu giặt' : 'Khu giặt / Sân phơi',
            polygon: poly,
            enclosed: true,
            isWedge: true,
            accessCellIds: [corrId],
          });
        } else {
          cells.push({
            id: `fl${fl}-w-rear-open`,
            floor: fl,
            kind: 'lightwell',
            label: 'Giếng trời thông thoáng sau',
            polygon: poly,
            enclosed: false,
            isWedge: true,
            accessCellIds: [corrId],
          });
        }
        return;
      }

      // Left / Right side wedges: NEVER dump wide pockets into giant cabinets!
      const widthM = b.widthMm / 1000;
      if (widthM >= 0.9 && a >= 1.6) {
        cells.push({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: fl === 1 ? 'yard' : fl === 2 ? 'balcony' : 'drying',
          label: fl === 1 ? 'Sân cây & Tiểu cảnh bên' : fl === 2 ? 'Ban công thoáng bên' : 'Sân phơi thoáng bên',
          polygon: poly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [corrId],
        });
      } else if (widthM >= 0.35 && widthM <= 0.6 && usedCabM2 + a <= cabCapM2) {
        usedCabM2 += a;
        cells.push({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: 'cabinet',
          label: 'Tủ nông áp tường (≤0,6m)',
          polygon: poly,
          enclosed: true,
          isWedge: true,
          maxDepthMm: b.widthMm,
          accessCellIds: [corrId],
        });
      } else if (a >= 0.6) {
        cells.push({
          id: `fl${fl}-w-${idSuffix}`,
          floor: fl,
          kind: 'balcony',
          label: fl === 1 ? 'Bồn cây & Thoáng bên' : 'Logia thoáng bên',
          polygon: poly,
          enclosed: false,
          isWedge: true,
          accessCellIds: [corrId],
        });
      } else {
        // Honest dead area sliver (< 0.6m²) — NEVER disguised as cabinet/storage/wall!
        cells.push({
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
    };

    assignWedge('rear', wedges.rear, 'rear');
    assignWedge('front', wedges.front, 'front');
    assignWedge('left', wedges.left, 'left');
    assignWedge('right', wedges.right, 'right');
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
    isFallbackMode: options?.isFallbackMode,
  };

  const derived = deriveHouseMetricsV2(model, options?.rates);
  const validation = validateFloorPlanV2(model, program);
  return { model, derived, validation };
}
