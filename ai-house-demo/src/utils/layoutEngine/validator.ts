import { FloorLayout } from '../../types/house';
import { isRectInsidePolygon } from './polygonSolver';
import {
  EngineDesign,
  EngineDoor,
  EngineFloor,
  EngineRoom,
  EngineRoomKind,
  ValidationIssue,
  ValidationReport,
} from './types';

const PRIVATE_KINDS = new Set<EngineRoomKind>(['bedroom', 'wc']);
const HABITABLE_KINDS = new Set<EngineRoomKind>([
  'living',
  'kitchen',
  'dining',
  'bedroom',
  'family',
  'study',
  'altar',
]);
const NON_TRAVERSABLE_UPPER = new Set<EngineRoomKind>(['lightwell', 'elevator', 'void', 'courtyard']);
const OPEN_VOID_KINDS = new Set<EngineRoomKind>(['lightwell', 'void', 'courtyard']);

const EPS = 0.03;

interface SharedSegment {
  axis: 'x' | 'y'; // 'x' = horizontal wall (y fixed, x varies), 'y' = vertical wall (x fixed, y varies)
  coord: number;
  start: number;
  end: number;
  length: number;
}

/**
 * Computes the exact shared wall segment between two rooms (or a room and an outer boundary).
 * Returns null if they do not share a collinear boundary edge.
 */
function getSharedBoundary(
  a: EngineRoom,
  b: EngineRoom | 'OUTSIDE' | 'REAR' | 'BALCONY',
  houseD: number
): SharedSegment | null {
  if (b === 'OUTSIDE' || b === 'BALCONY') {
    if (Math.abs(a.y) <= EPS) {
      return { axis: 'x', coord: 0, start: a.x, end: a.x + a.w, length: a.w };
    }
    return null;
  }
  if (b === 'REAR') {
    if (Math.abs(a.y + a.d - houseD) <= EPS) {
      return { axis: 'x', coord: houseD, start: a.x, end: a.x + a.w, length: a.w };
    }
    return null;
  }

  // Vertical shared wall (a.x + a.w == b.x OR b.x + b.w == a.x)
  if (Math.abs(a.x + a.w - b.x) <= EPS || Math.abs(b.x + b.w - a.x) <= EPS) {
    const start = Math.max(a.y, b.y);
    const end = Math.min(a.y + a.d, b.y + b.d);
    if (end - start > EPS) {
      const coord = Math.abs(a.x + a.w - b.x) <= EPS ? a.x + a.w : a.x;
      return { axis: 'y', coord, start, end, length: end - start };
    }
  }

  // Horizontal shared wall (a.y + a.d == b.y OR b.y + b.d == a.y)
  if (Math.abs(a.y + a.d - b.y) <= EPS || Math.abs(b.y + b.d - a.y) <= EPS) {
    const start = Math.max(a.x, b.x);
    const end = Math.min(a.x + a.w, b.x + b.w);
    if (end - start > EPS) {
      const coord = Math.abs(a.y + a.d - b.y) <= EPS ? a.y + a.d : a.y;
      return { axis: 'x', coord, start, end, length: end - start };
    }
  }

  return null;
}

function validateDoorOnSharedWall(
  door: EngineDoor,
  roomsByName: Map<string, EngineRoom>,
  houseD: number,
  floorNum: number
): ValidationIssue | null {
  const isSpecial = (s: string) => s === 'OUTSIDE' || s === 'REAR' || s === 'BALCONY';
  const roomA = roomsByName.get(door.a);
  const roomB = roomsByName.get(door.b);

  let seg: SharedSegment | null = null;
  if (roomA && roomB) {
    seg = getSharedBoundary(roomA, roomB, houseD);
  } else if (roomA && isSpecial(door.b)) {
    seg = getSharedBoundary(roomA, door.b as 'OUTSIDE' | 'REAR' | 'BALCONY', houseD);
  } else if (roomB && isSpecial(door.a)) {
    seg = getSharedBoundary(roomB, door.a as 'OUTSIDE' | 'REAR' | 'BALCONY', houseD);
  } else {
    return {
      floor: floorNum,
      code: 'DOOR_UNKNOWN_ROOM',
      severity: 'error',
      message: `Tầng ${floorNum}: cửa ${door.a}–${door.b} tham chiếu phòng không tồn tại`,
    };
  }

  if (!seg) {
    return {
      floor: floorNum,
      code: 'DOOR_NO_SHARED_WALL',
      severity: 'error',
      message: `Tầng ${floorNum}: cửa ${door.a}–${door.b} không nằm trên tường chung của hai không gian`,
    };
  }

  // Minimum clear wall segment >= door.width (with small tolerance)
  const requiredClearance = Math.max(0.7, door.width);
  if (seg.length + EPS < requiredClearance) {
    return {
      floor: floorNum,
      code: 'DOOR_WALL_TOO_SHORT',
      severity: 'error',
      message: `Tầng ${floorNum}: đoạn tường chung ${door.a}–${door.b} chỉ dài ${seg.length.toFixed(2)}m < chiều rộng cửa ${requiredClearance.toFixed(2)}m`,
    };
  }

  // Verify center coordinate lies on the wall line AND both door edges stay within [seg.start, seg.end]
  const wallCoord = seg.axis === 'x' ? door.y : door.x;
  const alongCoord = seg.axis === 'x' ? door.x : door.y;
  if (Math.abs(wallCoord - seg.coord) > 0.08) {
    return {
      floor: floorNum,
      code: 'DOOR_OFF_WALL',
      severity: 'error',
      message: `Tầng ${floorNum}: tâm cửa ${door.a}–${door.b} bị lệch khỏi mặt tường chung`,
    };
  }

  const halfW = door.width / 2;
  if (alongCoord - halfW < seg.start - 0.06 || alongCoord + halfW > seg.end + 0.06) {
    return {
      floor: floorNum,
      code: 'DOOR_CLIPS_CORNER',
      severity: 'error',
      message: `Tầng ${floorNum}: cánh cửa ${door.a}–${door.b} (${door.width.toFixed(2)}m) vượt mép đoạn tường chung [${seg.start.toFixed(2)}..${seg.end.toFixed(2)}]`,
    };
  }

  return null;
}

/**
 * Full architectural validator for EngineDesign.
 * Enforces all v2 rules + our 4 critical 3D fixes:
 *  1. Shared-wall clearance >= door width (both door jambs inside shared wall)
 *  2. Stairwell must exist & vertically stack on EVERY floor for >= 2-story houses
 *  3. No walking across open lightwells on upper floors; no walking through private rooms
 *  4. Room areas, proportions, ventilation, bed clearance, pool/car non-overlap
 */
export function validateEngineDesign(design: EngineDesign): ValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  // 1. Lot depth consistency (tolerance accounts for wall thickness if outer vs inner)
  const totalDepth = design.frontYard + design.houseD + design.rearYard;
  if (Math.abs(totalDepth - design.lotD) > 0.45) {
    errors.push({
      code: 'LOT_DEPTH_MISMATCH',
      severity: 'error',
      message: `Chiều sâu đất không khớp: sân trước (${design.frontYard.toFixed(1)}m) + nhà (${design.houseD.toFixed(1)}m) + sân sau (${design.rearYard.toFixed(1)}m) ≠ ${design.lotD.toFixed(1)}m`,
    });
  }

  const totalFloors = design.floors.length;
  const stairPositions: Array<{ floor: number; x: number; y: number }> = [];
  const elevatorPositions: Array<{ floor: number; x: number; y: number; w: number; d: number }> = [];

  for (const floor of design.floors) {
    const fi = floor.floor;
    const roomsByName = new Map<string, EngineRoom>();
    for (const r of floor.rooms) roomsByName.set(r.name, r);

    const footprint = design.houseW * design.houseD;
    const sumArea = floor.rooms.reduce((acc, r) => acc + r.w * r.d, 0);
    if (Math.abs(sumArea - footprint) > 0.2) {
      errors.push({
        floor: fi,
        code: 'FOOTPRINT_GAP',
        severity: 'error',
        message: `Tầng ${fi}: tổng diện tích phòng (${sumArea.toFixed(1)}m²) không khớp sàn (${footprint.toFixed(1)}m²)`,
      });
    }

    // Bounds & zero overlap
    for (let i = 0; i < floor.rooms.length; i++) {
      const a = floor.rooms[i];
      if (
        a.x < -EPS ||
        a.y < -EPS ||
        a.x + a.w > design.houseW + EPS ||
        a.y + a.d > design.houseD + EPS
      ) {
        errors.push({
          floor: fi,
          code: 'ROOM_OUT_OF_BOUNDS',
          severity: 'error',
          message: `Tầng ${fi}: ${a.name} vượt khỏi khung sàn`,
        });
      }
      for (let j = i + 1; j < floor.rooms.length; j++) {
        const b = floor.rooms[j];
        const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
        const oy = Math.max(0, Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y));
        if (ox * oy > 0.03) {
          errors.push({
            floor: fi,
            code: 'ROOM_OVERLAP',
            severity: 'error',
            message: `Tầng ${fi}: ${a.name} chồng lấn lên ${b.name} (${(ox * oy).toFixed(2)}m²)`,
          });
        }
      }
    }

    // Shared-wall & door clearance validation (Fix #1)
    for (const door of floor.doors) {
      const issue = validateDoorOnSharedWall(door, roomsByName, design.houseD, fi);
      if (issue) errors.push(issue);
    }

    // BFS reachability graph
    const adj = new Map<string, Set<string>>();
    for (const r of floor.rooms) adj.set(r.name, new Set());
    adj.set('OUTSIDE', new Set());
    adj.set('REAR', new Set());
    adj.set('BALCONY', new Set());

    for (const door of floor.doors) {
      if (adj.has(door.a) && adj.has(door.b)) {
        adj.get(door.a)!.add(door.b);
        adj.get(door.b)!.add(door.a);
      }
    }

    const entries =
      fi === 1
        ? ['OUTSIDE']
        : floor.rooms.filter((r) => r.kind === 'stair').map((r) => r.name);

    const seen = new Set<string>(entries);
    const queue = [...entries];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const curRoom = roomsByName.get(cur);
      for (const nxt of adj.get(cur) || []) {
        if (seen.has(nxt)) continue;
        const nxtRoom = roomsByName.get(nxt);
        // Never traverse through private rooms (ONLY explicitly labeled private balcony 'riêng' or ensuite 'Master/riêng' WC may connect to a bedroom!)
        const isExplicitPrivateTerrace =
          nxtRoom?.kind === 'terrace' && nxtRoom.name.toLowerCase().includes('riêng');
        const isExplicitEnsuiteWc =
          nxtRoom?.kind === 'wc' &&
          (nxtRoom.name.toLowerCase().includes('master') || nxtRoom.name.toLowerCase().includes('riêng'));
        if (
          curRoom &&
          PRIVATE_KINDS.has(curRoom.kind) &&
          !entries.includes(cur) &&
          !(isExplicitPrivateTerrace || isExplicitEnsuiteWc)
        ) {
          continue;
        }
        // Never traverse through open lightwell or elevator shaft to reach another room (Fix #3)
        if (curRoom && NON_TRAVERSABLE_UPPER.has(curRoom.kind) && !entries.includes(cur)) {
          continue;
        }
        seen.add(nxt);
        queue.push(nxt);
      }
    }

    for (const room of floor.rooms) {
      // Open voids (lightwell, mezzanine void, L-courtyard) don't need a walk-in interior door
      if (!OPEN_VOID_KINDS.has(room.kind) && !seen.has(room.name)) {
        errors.push({
          floor: fi,
          code: 'ROOM_UNREACHABLE',
          severity: 'error',
          message: `Tầng ${fi}: ${room.name} không có lối vào hợp lệ từ giao thông chung`,
        });
      }

      const area = room.w * room.d;
      const minSide = Math.min(room.w, room.d);
      const maxSide = Math.max(room.w, room.d);

      if (room.kind === 'bedroom') {
        if (area > 32) {
          errors.push({
            floor: fi,
            code: 'BEDROOM_TOO_LARGE',
            severity: 'error',
            message: `Tầng ${fi}: ${room.name} (${area.toFixed(1)}m²) vượt trần 32m²`,
          });
        }
        if (minSide < 2.2) {
          errors.push({
            floor: fi,
            code: 'BEDROOM_TOO_NARROW',
            severity: 'error',
            message: `Tầng ${fi}: ${room.name} cạnh ngắn ${minSide.toFixed(1)}m < 2,2m`,
          });
        } else if (minSide < 2.6) {
          warnings.push({
            floor: fi,
            code: 'BEDROOM_COMPACT',
            severity: 'warning',
            message: `Tầng ${fi}: ${room.name} cạnh ngắn ${minSide.toFixed(1)}m hơi gọn (khuyến nghị ≥ 2,6m)`,
          });
        }
      }

      if (room.kind === 'wc') {
        if (area < 2.1 || area > 7.2) {
          errors.push({
            floor: fi,
            code: 'WC_AREA_OUT_OF_RANGE',
            severity: 'error',
            message: `Tầng ${fi}: ${room.name} (${area.toFixed(1)}m²) ngoài chuẩn 2,1–7,2m²`,
          });
        }
        if (maxSide / Math.max(0.1, minSide) > 2.75) {
          errors.push({
            floor: fi,
            code: 'WC_TOO_SKINNY',
            severity: 'error',
            message: `Tầng ${fi}: ${room.name} dạng ống (${room.w.toFixed(1)}×${room.d.toFixed(1)}m)`,
          });
        }
      }

      if (room.kind === 'corridor' && minSide < 0.95) {
        errors.push({
          floor: fi,
          code: 'CORRIDOR_TOO_NARROW',
          severity: 'error',
          message: `Tầng ${fi}: ${room.name} quá hẹp (${minSide.toFixed(2)}m < 0,95m)`,
        });
      }

      if (room.kind === 'corridor' && minSide > 1.55) {
        errors.push({
          floor: fi,
          code: 'CORRIDOR_TOO_WIDE',
          severity: 'error',
          message: `Tầng ${fi}: hành lang rộng ${minSide.toFixed(1)}m > 1,55m gây lãng phí`,
        });
      }

      if (room.kind === 'living' && area / Math.max(1, footprint) > 0.42) {
        warnings.push({
          floor: fi,
          code: 'LIVING_LARGE_SHARE',
          severity: 'warning',
          message: `Tầng ${fi}: phòng khách chiếm ${Math.round((area / footprint) * 100)}% sàn`,
        });
      }

      if (room.kind === 'stair') {
        stairPositions.push({ floor: fi, x: Math.round(room.x * 10) / 10, y: Math.round(room.y * 10) / 10 });
      }
      if (room.kind === 'elevator') {
        elevatorPositions.push({
          floor: fi,
          x: Math.round(room.x * 10) / 10,
          y: Math.round(room.y * 10) / 10,
          w: room.w,
          d: room.d,
        });
      }
    }

    // Windows & ventilation
    const winRooms = new Set(
      floor.windows.filter((w) => w.width > 0 || w.vent).map((w) => w.room)
    );
    for (const room of floor.rooms) {
      if (HABITABLE_KINDS.has(room.kind) && !winRooms.has(room.name)) {
        errors.push({
          floor: fi,
          code: 'MISSING_WINDOW',
          severity: 'error',
          message: `Tầng ${fi}: ${room.name} chưa có cửa sổ / nguồn lấy sáng`,
        });
      }
      if (room.kind === 'wc' && !winRooms.has(room.name)) {
        errors.push({
          floor: fi,
          code: 'MISSING_WC_VENT',
          severity: 'error',
          message: `Tầng ${fi}: ${room.name} chưa có ô thoáng / thông gió`,
        });
      }
    }

    // Bedroom floor must have WC
    if (
      floor.rooms.some((r) => r.kind === 'bedroom') &&
      !floor.rooms.some((r) => r.kind === 'wc')
    ) {
      errors.push({
        floor: fi,
        code: 'BEDROOM_FLOOR_NO_WC',
        severity: 'error',
        message: `Tầng ${fi}: có phòng ngủ nhưng thiếu WC cùng tầng`,
      });
    }

    // Bed clearance vs door swing
    for (const bed of floor.beds) {
      for (const door of floor.doors) {
        if (door.a === bed.room || door.b === bed.room) {
          const cx = Math.min(Math.max(door.x, bed.x), bed.x + bed.w);
          const cy = Math.min(Math.max(door.y, bed.y), bed.y + bed.d);
          const dist = Math.hypot(door.x - cx, door.y - cy);
          if (dist < 0.78) {
            errors.push({
              floor: fi,
              code: 'BED_BLOCKS_DOOR',
              severity: 'error',
              message: `Tầng ${fi}: giường trong ${bed.room} cách cửa chỉ ${dist.toFixed(2)}m (< 0,78m)`,
            });
          }
        }
      }
    }
  }

  // Fix #2: Stairwell MUST exist & vertically align on EVERY floor for >= 2-story buildings
  if (totalFloors >= 2) {
    if (stairPositions.length !== totalFloors) {
      errors.push({
        code: 'STAIR_MISSING_ON_FLOOR',
        severity: 'error',
        message: `Nhà ${totalFloors} tầng nhưng chỉ có ${stairPositions.length} tầng có ô cầu thang (thiếu thông tầng)`,
      });
    } else {
      const ref = stairPositions[0];
      const misaligned = stairPositions.some(
        (s) => Math.abs(s.x - ref.x) > 0.25 || Math.abs(s.y - ref.y) > 0.25
      );
      if (misaligned) {
        errors.push({
          code: 'STAIR_MISALIGNED',
          severity: 'error',
          message: 'Cầu thang không chồng đúng vị trí giữa các tầng',
        });
      }
    }
  }

  // Elevator shaft stacking
  if (elevatorPositions.length > 0) {
    if (elevatorPositions.length !== totalFloors) {
      errors.push({
        code: 'ELEVATOR_MISSING_ON_FLOOR',
        severity: 'error',
        message: 'Giếng thang máy phải thông suốt tất cả các tầng',
      });
    } else {
      const ref = elevatorPositions[0];
      if (ref.w < 1.15 || ref.d < 1.15) {
        errors.push({
          code: 'ELEVATOR_TOO_SMALL',
          severity: 'error',
          message: `Giếng thang máy (${ref.w.toFixed(1)}×${ref.d.toFixed(1)}m) nhỏ hơn chuẩn 1,2×1,2m`,
        });
      }
      if (
        elevatorPositions.some(
          (e) => Math.abs(e.x - ref.x) > 0.2 || Math.abs(e.y - ref.y) > 0.2
        )
      ) {
        errors.push({
          code: 'ELEVATOR_MISALIGNED',
          severity: 'error',
          message: 'Giếng thang máy không chồng vị trí giữa các tầng',
        });
      }
    }
  }

  // Pool & car zone check
  if (design.pool) {
    if (design.pool.w < 2.2 || design.pool.d < 4.5) {
      warnings.push({
        code: 'POOL_COMPACT',
        severity: 'warning',
        message: `Hồ bơi (${design.pool.w.toFixed(1)}×${design.pool.d.toFixed(1)}m) hơi gọn`,
      });
    }
    if (design.carZone) {
      const p = design.pool;
      const c = design.carZone;
      const ox = Math.max(0, Math.min(p.x + p.w, c.x + c.w) - Math.max(p.x, c.x));
      const oy = Math.max(0, Math.min(p.y + p.d, c.y + c.d) - Math.max(p.y, c.y));
      if (ox * oy > 0.05) {
        errors.push({
          code: 'POOL_OVERLAPS_CAR',
          severity: 'error',
          message: 'Hồ bơi bị chồng lên vị trí đậu ô tô ở sân trước',
        });
      }
    }
  }

  // Phase 2: Validate auxiliary Semi-Basement & Mezzanine floors
  const validateAuxFloor = (aux: EngineFloor, label: string, startFromOutside: boolean) => {
    const roomsByName = new Map<string, EngineRoom>();
    for (const r of aux.rooms) roomsByName.set(r.name, r);
    const footprint = design.houseW * design.houseD;
    const sumArea = aux.rooms.reduce((acc, r) => acc + r.w * r.d, 0);
    if (Math.abs(sumArea - footprint) > 0.25) {
      errors.push({
        floor: aux.floor,
        code: 'AUX_FOOTPRINT_GAP',
        severity: 'error',
        message: `${label}: tổng diện tích (${sumArea.toFixed(1)}m²) không khớp sàn (${footprint.toFixed(1)}m²)`,
      });
    }
    for (const door of aux.doors) {
      const issue = validateDoorOnSharedWall(door, roomsByName, design.houseD, aux.floor);
      if (issue) errors.push(issue);
    }
    // Check vertical stair alignment with Floor 1
    const auxStair = aux.rooms.find((r) => r.kind === 'stair');
    const f1Stair = stairPositions[0];
    if (auxStair && f1Stair) {
      if (Math.abs(auxStair.x - f1Stair.x) > 0.25 || Math.abs(auxStair.y - f1Stair.y) > 0.25) {
        errors.push({
          floor: aux.floor,
          code: 'AUX_STAIR_MISALIGNED',
          severity: 'error',
          message: `${label}: cầu thang không chồng khít vị trí với Tầng 1`,
        });
      }
    }
    // Reachability check
    const adj = new Map<string, Set<string>>();
    for (const r of aux.rooms) adj.set(r.name, new Set());
    adj.set('OUTSIDE', new Set());
    adj.set('REAR', new Set());
    for (const d of aux.doors) {
      if (adj.has(d.a) && adj.has(d.b)) {
        adj.get(d.a)!.add(d.b);
        adj.get(d.b)!.add(d.a);
      }
    }
    const entries = startFromOutside
      ? ['OUTSIDE']
      : aux.rooms.filter((r) => r.kind === 'stair').map((r) => r.name);
    const seen = new Set<string>(entries);
    const queue = [...entries];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of adj.get(cur) || []) {
        if (!seen.has(nxt)) {
          seen.add(nxt);
          queue.push(nxt);
        }
      }
    }
    for (const r of aux.rooms) {
      if (!OPEN_VOID_KINDS.has(r.kind) && !seen.has(r.name)) {
        errors.push({
          floor: aux.floor,
          code: 'AUX_ROOM_UNREACHABLE',
          severity: 'error',
          message: `${label}: ${r.name} không có lối vào hợp lệ`,
        });
      }
    }
  };

  if (design.basementFloor) {
    validateAuxFloor(design.basementFloor, 'Tầng bán hầm', true);
  }
  if (design.mezzanineFloor) {
    validateAuxFloor(design.mezzanineFloor, 'Tầng lửng', false);
    if (!design.mezzanineFloor.rooms.some((r) => r.kind === 'void')) {
      errors.push({
        floor: 1.5,
        code: 'MEZZANINE_NO_VOID',
        severity: 'error',
        message: 'Tầng lửng phải có khoảng Thông tầng nhìn xuống Tầng 1',
      });
    }
  }

  // Phase 2: Irregular land polygon containment check (all 4 outer corners must sit inside landPolygon)
  if (design.landPolygon && design.landPolygon.length >= 3) {
    const outerW = design.houseW + 0.36;
    const outerD = design.houseD + 0.36;
    const cx = design.offsetX ?? 0;
    const cz = design.offsetZ ?? 0;
    const inside = isRectInsidePolygon(
      cx - outerW / 2,
      cx + outerW / 2,
      cz - outerD / 2,
      cz + outerD / 2,
      design.landPolygon
    );
    if (!inside) {
      errors.push({
        code: 'POLYGON_OVERFLOW',
        severity: 'error',
        message: 'Khối nhà bị lòi ra ngoài ranh giới đất đa giác (đất méo)',
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Post-override / Hybrid mode validator directly on FloorLayout[].
 * Never blocks user manual edits — surfaces clear warnings in UI instead.
 */
export function validateFloorLayouts(layouts: FloorLayout[]): ValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  for (const fl of layouts) {
    if (fl.graphValidation && !fl.graphValidation.valid) {
      for (const msg of fl.graphValidation.errors) {
        warnings.push({
          floor: fl.floor,
          code: 'FLOOR_GRAPH_WARNING',
          severity: 'warning',
          message: msg,
        });
      }
    }
    for (const r of fl.rooms) {
      if (r.type === 'bedroom' && r.areaM2 > 34) {
        warnings.push({
          floor: fl.floor,
          code: 'BEDROOM_OVERSIZED',
          severity: 'warning',
          message: `Tầng ${fl.floor}: ${r.label} (${r.areaM2}m²) hơi lớn, có thể tách thêm phòng hoặc phòng thay đồ.`,
        });
      }
      if (r.type === 'bedroom' && Math.min(r.width, r.depth) < 2.4) {
        warnings.push({
          floor: fl.floor,
          code: 'BEDROOM_NARROW',
          severity: 'warning',
          message: `Tầng ${fl.floor}: ${r.label} có cạnh ${Math.min(r.width, r.depth)}m hơi hẹp.`,
        });
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}
