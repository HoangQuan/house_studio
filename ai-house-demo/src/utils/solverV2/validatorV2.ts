import { deriveHouseMetricsV2 } from './derive';
import {
  areaM2,
  estimatePairwiseOverlapM2,
  isPolygonInsidePolygonMm,
  isSimplePolygonMm,
} from './geometryMm';
import {
  FloorPlanModel,
  RoomProgram,
  ValidationIssueV2,
  ValidationReportV2,
} from './types';

export const VALIDATOR_V2_VERSION = '2.1.0-real-openings';

/**
 * INDEPENDENT HARD VALIDATOR V2 (Section 6 & Section 9.1).
 * Recomputes geometry, containment, pairwise overlap, area conservation (<= 0.5%),
 * room completeness, forbidden features, circulation, furniture containment, caps, and cost sum
 * purely from `FloorPlanModel` — NEVER trusts solver-reported labels or scores.
 */
export function validateFloorPlanV2(
  model: FloorPlanModel,
  program: RoomProgram
): ValidationReportV2 {
  const errors: ValidationIssueV2[] = [];
  const warnings: ValidationIssueV2[] = [];

  const pushErr = (code: string, message: string, floor?: number, cellId?: string) =>
    errors.push({ code, severity: 'error', floor, cellId, message });
  const pushWarn = (code: string, message: string, floor?: number, cellId?: string) =>
    warnings.push({ code, severity: 'warning', floor, cellId, message });

  // 0. Model explicitly flagged infeasible
  if (model.infeasibleReason) {
    pushErr('INFEASIBLE_INPUT', model.infeasibleReason);
  }

  // 1. Lot polygon & buildable envelope validity
  if (!isSimplePolygonMm(model.lot.lotPolygon)) {
    pushErr('INVALID_LOT_POLYGON', 'Đa giác đất không hợp lệ (tự cắt hoặc diện tích bằng 0).');
  }
  const lotArea = areaM2(model.lot.lotPolygon);
  const envArea = areaM2(model.buildableEnvelope);
  if (lotArea < 16) {
    pushErr('LOT_TOO_SMALL', `Diện tích đất quá nhỏ (${lotArea} m², tối thiểu 16 m²).`);
  }
  if (!isSimplePolygonMm(model.buildableEnvelope) || envArea <= 0) {
    pushErr('EMPTY_BUILDABLE_ENVELOPE', 'Vùng xây dựng sau lùi ranh bị rỗng hoặc không hợp lệ.');
  } else if (envArea > lotArea + 0.15) {
    pushErr('ENVELOPE_EXCEEDS_LOT', `Vùng xây dựng (${envArea} m²) lớn hơn diện tích đất (${lotArea} m²).`);
  }

  // 2. Per-floor geometric invariants: containment, zero pairwise overlap, conservation <= 0.5%, floor <= buildable
  const floorNums = Array.from(new Set(model.cells.map((c) => c.floor))).sort((a, b) => a - b);
  if (floorNums.length === 0) {
    pushErr('NO_FLOOR_CELLS', 'Mô hình không có ô phân hoạch nào.');
  }

  const derived = deriveHouseMetricsV2(model);

  for (const fl of floorNums) {
    const flCells = model.cells.filter((c) => c.floor === fl);
    const flSummary = derived.floors.find((f) => f.floor === fl);

    // 2a. Containment of every cell strictly inside lotPolygon (and buildableEnvelope for non-yard cells)
    for (const c of flCells) {
      const container = c.kind === 'yard' ? model.lot.lotPolygon : model.buildableEnvelope;
      if (!isPolygonInsidePolygonMm(c.polygon, container, 45)) {
        pushErr(
          'CELL_OUT_OF_BOUNDS',
          `Tầng ${fl}: Ô "${c.label}" (${c.id}) đang vượt ra ngoài ranh giới cho phép.`,
          fl,
          c.id
        );
      }
      if (c.kind === 'cabinet' && c.maxDepthMm && c.maxDepthMm > 620) {
        pushErr(
          'CABINET_TOO_DEEP',
          `Tầng ${fl}: Tủ "${c.label}" sâu ${(c.maxDepthMm / 1000).toFixed(2)}m (> 0,6m chuẩn tủ nông).`,
          fl,
          c.id
        );
      }
    }

    // 2b. Pairwise non-overlap check
    for (let i = 0; i < flCells.length; i++) {
      for (let j = i + 1; j < flCells.length; j++) {
        const ov = estimatePairwiseOverlapM2(flCells[i].polygon, flCells[j].polygon);
        if (ov > 0.08) {
          pushErr(
            'CELL_OVERLAP',
            `Tầng ${fl}: Ô "${flCells[i].label}" và "${flCells[j].label}" chồng lấn ${ov} m².`,
            fl,
            flCells[i].id
          );
        }
      }
    }

    // 2c. Area conservation: |sum(cells) - shellArea| <= 0.5% AND enclosed <= buildableArea
    if (flSummary) {
      if (flSummary.partitionDriftPct > 0.5 && Math.abs(flSummary.sumCellsAreaM2 - flSummary.shellAreaM2) > 0.25) {
        pushErr(
          'PARTITION_AREA_DRIFT',
          `Tầng ${fl}: Tổng diện tích các ô (${flSummary.sumCellsAreaM2} m²) lệch vỏ phân hoạch (${flSummary.shellAreaM2} m²) là ${flSummary.partitionDriftPct}% (> 0,5%).`,
          fl
        );
      }
      if (flSummary.enclosedFloorAreaM2 > envArea + 0.15) {
        pushErr(
          'FLOOR_EXCEEDS_BUILDABLE',
          `Tầng ${fl}: Diện tích sàn kín (${flSummary.enclosedFloorAreaM2} m²) lớn hơn vùng xây dựng (${envArea} m²).`,
          fl
        );
      }

      // 2d. Hard caps on cabinet & storage unless user explicitly asked for storage room
      const cabCap = Math.min(2.5, flSummary.enclosedFloorAreaM2 * 0.05);
      if (flSummary.cabinetAreaM2 > cabCap + 0.15) {
        pushErr(
          'CABINET_CAP_EXCEEDED',
          `Tầng ${fl}: Tổng tủ nông (${flSummary.cabinetAreaM2} m²) vượt trần ${cabCap.toFixed(2)} m² (min 2,5m² hoặc 5% sàn).`,
          fl
        );
      }
      const userAskedStorage = program.requiredRooms.some((r) => r.type === 'storage');
      const storageCap = Math.min(6.0, flSummary.enclosedFloorAreaM2 * 0.14);
      if (!userAskedStorage && flSummary.storageAreaM2 > storageCap + 0.25) {
        pushErr(
          'STORAGE_CAP_EXCEEDED',
          `Tầng ${fl}: Tổng kho (${flSummary.storageAreaM2} m²) vượt trần ${storageCap.toFixed(2)} m² (min 6m² hoặc 14% sàn).`,
          fl
        );
      }
      if (flSummary.enclosedFloorAreaM2 > 0 && flSummary.wallAreaM2 / flSummary.enclosedFloorAreaM2 > 0.16) {
        pushWarn(
          'HIGH_WALL_RATIO',
          `Tầng ${fl}: Tỉ lệ tường (${((flSummary.wallAreaM2 / flSummary.enclosedFloorAreaM2) * 100).toFixed(1)}%) vượt 16%.`,
          fl
        );
      }
    }

    // 2e. REAL GEOMETRIC CIRCULATION BFS built 100% from `model.openings` (NEVER trusts solver `accessCellIds`!)
    const flOpenings = model.openings.filter(
      (op) => op.floor === fl && (op.type === 'door' || op.type === 'open-passage')
    );
    const adj = new Map<string, string[]>();
    for (const op of flOpenings) {
      if (op.toCellId === 'outside') continue;
      if (!adj.has(op.fromCellId)) adj.set(op.fromCellId, []);
      if (!adj.has(op.toCellId)) adj.set(op.toCellId, []);
      adj.get(op.fromCellId)!.push(op.toCellId);
      adj.get(op.toCellId)!.push(op.fromCellId);
    }

    const cellsById = new Map(flCells.map((c) => [c.id, c]));
    const roots = flCells.filter(
      (c) => c.kind === 'corridor' || c.kind === 'stair' || (fl === 1 && c.roomType === 'living')
    );
    const visited = new Set<string>(roots.map((r) => r.id));
    const queue = [...roots];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      // Private rooms (bedroom, wc) cannot act as transit corridors to other rooms!
      const isPrivateTransitBlocker = cur.roomType === 'bedroom' || cur.kind === 'wc';
      if (isPrivateTransitBlocker) continue;
      for (const nxtId of adj.get(cur.id) || []) {
        if (!visited.has(nxtId) && cellsById.has(nxtId)) {
          visited.add(nxtId);
          queue.push(cellsById.get(nxtId)!);
        }
      }
    }
    for (const c of flCells) {
      if ((c.kind === 'room' || c.kind === 'wc') && !visited.has(c.id)) {
        pushErr(
          'UNREACHABLE_ROOM',
          `Tầng ${fl}: Phòng "${c.label}" không có cửa mở thật trên tường chung (bị cô lập hoặc phải đi xuyên phòng ngủ/WC).`,
          fl,
          c.id
        );
      }
    }

    // 2f. Real Natural Daylight Check on primary living/bedroom spaces (window on exterior or adjacent open zone)
    const flWindows = new Set(
      model.openings.filter((op) => op.floor === fl && op.type === 'window').map((op) => op.fromCellId)
    );
    for (const c of flCells) {
      if (c.kind === 'room' && (c.roomType === 'living' || c.roomType === 'bedroom') && !flWindows.has(c.id)) {
        pushWarn(
          'NO_DAYLIGHT_WINDOW',
          `Tầng ${fl}: Phòng "${c.label}" chưa có cửa sổ trực tiếp ra ngoài hoặc giếng trời.`,
          fl,
          c.id
        );
      }
    }
  }

  // 3. Required rooms completeness (blocks saving if Kitchen, Living, Bedrooms, WC, or Worship is deleted/dropped!)
  const countRequired = (type: string) => program.requiredRooms.filter((r) => r.type === type).length;
  const countActual = (type: string) =>
    model.cells.filter((c) => (type === 'wc' ? c.kind === 'wc' : c.kind === 'room' && c.roomType === type)).length;

  for (const criticalType of ['living', 'kitchen', 'bedroom', 'wc', 'worship'] as const) {
    const req = countRequired(criticalType);
    if (req <= 0) continue;
    const act = countActual(criticalType);
    if (act < req) {
      const viName =
        criticalType === 'living'
          ? 'Phòng khách'
          : criticalType === 'kitchen'
          ? 'Bếp & Phòng ăn'
          : criticalType === 'bedroom'
          ? 'Phòng ngủ'
          : criticalType === 'wc'
          ? 'Nhà vệ sinh (WC)'
          : 'Phòng thờ';
      pushErr(
        'MISSING_REQUIRED_ROOM',
        `Thiếu phòng bắt buộc: yêu cầu ${req} ${viName}, mô hình hiện chỉ có ${act}.`
      );
    }
  }

  // 4. Forbidden features check ("không gara", "không tum", etc.)
  for (const forb of program.forbiddenFeatures) {
    if (model.activeFeatures.includes(forb)) {
      pushErr(
        'FORBIDDEN_FEATURE_PRESENT',
        `Vi phạm yêu cầu phủ định: người dùng cấm "${forb}" nhưng thiết kế vẫn có.`
      );
    }
  }

  // 5. Furniture strictly inside its parent room cell polygon
  const allCellsById = new Map(model.cells.map((c) => [c.id, c]));
  for (const furn of model.furniture) {
    const parentCell = allCellsById.get(furn.cellId);
    if (!parentCell) {
      pushErr('ORPHAN_FURNITURE', `Nội thất "${furn.label}" không gắn với phòng hợp lệ.`, furn.floor);
    } else if (!isPolygonInsidePolygonMm(furn.footprint, parentCell.polygon, 30)) {
      pushErr(
        'FURNITURE_OUT_OF_ROOM',
        `Tầng ${furn.floor}: Nội thất "${furn.label}" đang thò ra ngoài phòng "${parentCell.label}".`,
        furn.floor,
        parentCell.id
      );
    }
  }

  // 6. Cost derivation drift <= 0.5%
  if (derived.costSumDriftPct > 0.5) {
    pushErr(
      'COST_DRIFT',
      `Tổng bảng kê dự toán lệch tổng tiền ${derived.costSumDriftPct}% (> 0,5%).`
    );
  }

  // 7. Non-blocking warnings (dead area > 5% / > 10%, legacy model version)
  if (derived.deadAreaRatio.pct > 10) {
    pushWarn(
      'HIGH_DEAD_AREA',
      `Diện tích chết ${derived.deadAreaRatio.pct}% (${derived.deadAreaRatio.numeratorM2}/${derived.deadAreaRatio.denominatorM2} m²) vượt 10% — chưa đạt chuẩn tối ưu.`
    );
  } else if (derived.deadAreaRatio.pct > 5) {
    pushWarn(
      'MODERATE_DEAD_AREA',
      `Diện tích chết ${derived.deadAreaRatio.pct}% (${derived.deadAreaRatio.numeratorM2}/${derived.deadAreaRatio.denominatorM2} m²) vượt ngưỡng lý tưởng 5%.`
    );
  }
  if (model.modelVersion < 2) {
    pushWarn('LEGACY_MODEL', 'Thiết kế cũ (modelVersion < 2) — cần kiểm tra lại phân hoạch diện tích trước khi lưu.');
  }

  return {
    valid: errors.length === 0,
    canSave: errors.length === 0,
    validatorVersion: VALIDATOR_V2_VERSION,
    errors,
    warnings,
  };
}
