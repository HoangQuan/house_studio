import { FloorLayout, HouseConfig, PlacedCatalogItem, RoomRect, RoomType } from '../types/house';
import { validateDesignForSave } from './calculations';
import { isIrregularLandPolygon } from './landPolygon';
import { computeBuildingLayout } from './roomLayout';

export interface SafeLayoutOpResult {
  ok: boolean;
  nextConfig?: HouseConfig;
  message: string;
}

const MIN_AREA_BY_TYPE: Partial<Record<RoomType, number>> = {
  living: 9.5,
  kitchen: 7.0,
  bedroom: 8.0,
  bathroom: 2.5,
  altar: 4.0,
  study: 4.5,
  storage: 2.0,
  laundry: 2.2,
  gym: 6.0,
  dressing: 3.5,
  entertainment: 8.0,
  kids: 7.5,
  'garage-room': 10.0,
  'tea-room': 5.0,
};

function rectOverlapArea(
  a: { cx: number; cz: number; width: number; depth: number },
  b: { cx: number; cz: number; width: number; depth: number }
): number {
  const ox = Math.min(a.cx + a.width / 2, b.cx + b.width / 2) - Math.max(a.cx - a.width / 2, b.cx - b.width / 2);
  const oz = Math.min(a.cz + a.depth / 2, b.cz + b.depth / 2) - Math.max(a.cz - a.depth / 2, b.cz - b.depth / 2);
  return ox > 0.05 && oz > 0.05 ? ox * oz : 0;
}

function checkFloorGeometryClean(fl: FloorLayout): string | null {
  const rooms = fl.rooms;
  // 1. Check room-room overlap
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      if (rectOverlapArea(rooms[i], rooms[j]) > 0.12) {
        return `Tầng ${fl.floor}: "${rooms[i].label}" bị chồng lấn với "${rooms[j].label}".`;
      }
    }
  }
  // 2. Check room-stairwell overlap
  if (fl.stairwell) {
    for (const r of rooms) {
      if (rectOverlapArea(r, fl.stairwell) > 0.12) {
        return `Tầng ${fl.floor}: "${r.label}" bị đè lên ô cầu thang.`;
      }
    }
  }
  // 3. Check connectivity graph validation
  if (fl.graphValidation && !fl.graphValidation.valid) {
    return (
      fl.graphValidation.errors[0] ||
      `Tầng ${fl.floor}: Lỗi kết nối hành lang / lối đi sau khi đổi vị trí.`
    );
  }
  return null;
}

function shiftPlacedItemsWithMovedRooms(
  placedItems: PlacedCatalogItem[] | undefined,
  beforeLayouts: FloorLayout[],
  afterLayouts: FloorLayout[],
  onlyFloor?: number
): PlacedCatalogItem[] | undefined {
  if (!placedItems || placedItems.length === 0) return placedItems;
  const roomDeltaMap = new Map<string, { floor: number; before: RoomRect; dx: number; dz: number }>();

  for (const bFl of beforeLayouts) {
    if (onlyFloor !== undefined && bFl.floor !== onlyFloor) continue;
    const aFl = afterLayouts.find((x) => x.floor === bFl.floor);
    if (!aFl) continue;
    for (let ri = 0; ri < bFl.rooms.length; ri++) {
      const bRoom = bFl.rooms[ri];
      const aRoom =
        aFl.rooms.find((r) => r.id === bRoom.id && r.label === bRoom.label) ||
        aFl.rooms[ri];
      if (!aRoom) continue;
      const dx = aRoom.cx - bRoom.cx;
      const dz = aRoom.cz - bRoom.cz;
      if (Math.abs(dx) > 0.05 || Math.abs(dz) > 0.05) {
        roomDeltaMap.set(`${bFl.floor}:${bRoom.id}`, { floor: bFl.floor, before: bRoom, dx, dz });
      }
    }
  }
  if (roomDeltaMap.size === 0) return placedItems;

  return placedItems.map((it) => {
    if (onlyFloor !== undefined && it.floor !== onlyFloor) return it;
    for (const entry of roomDeltaMap.values()) {
      if (entry.floor !== it.floor) continue;
      const br = entry.before;
      if (
        it.x >= br.cx - br.width / 2 - 0.15 &&
        it.x <= br.cx + br.width / 2 + 0.15 &&
        it.z >= br.cz - br.depth / 2 - 0.15 &&
        it.z <= br.cz + br.depth / 2 + 0.15
      ) {
        return {
          ...it,
          x: Math.round((it.x + entry.dx) * 100) / 100,
          z: Math.round((it.z + entry.dz) * 100) / 100,
        };
      }
    }
    return it;
  });
}

/**
 * Safely shifts the staircase along the house depth ('front' | 'middle' | 'back')
 * across ALL floors simultaneously, running a full dry-run architectural validator BEFORE committing!
 */
export function trySafeStairDepthPosition(
  config: HouseConfig,
  nextDepthPos: 'front' | 'middle' | 'back'
): SafeLayoutOpResult {
  const currentPos = config.stairDepthPosition || 'middle';
  if (currentPos === nextDepthPos) {
    return { ok: true, nextConfig: config, message: 'Cầu thang đang ở vị trí này.' };
  }
  if (config.floors < 2) {
    return {
      ok: false,
      message: 'Nhà 1 tầng không có cầu thang xuyên tầng để di chuyển.',
    };
  }
  if (isIrregularLandPolygon(config.landPolygon)) {
    return {
      ok: false,
      message:
        'Với đất méo đa giác, vị trí cầu thang được khóa tối ưu theo lõi hình học để tránh lỗi giao thông & chồng lấn.',
    };
  }

  const beforeLayouts = computeBuildingLayout(config);
  const candidate: HouseConfig = {
    ...config,
    stairDepthPosition: nextDepthPos,
  };
  const afterLayouts = computeBuildingLayout(candidate);

  // 1. Ensure staircase actually moved cleanly and stays vertically aligned across ALL floors!
  const firstSw = afterLayouts[0]?.stairwell;
  if (!firstSw) {
    return { ok: false, message: 'Không tìm thấy lõi cầu thang hợp lệ ở Tầng 1.' };
  }
  const beforeSw0 = beforeLayouts[0]?.stairwell;
  if (beforeSw0 && Math.abs(firstSw.cz - beforeSw0.cz) < 0.25) {
    return {
      ok: false,
      message:
        'Cầu thang hiện không thể trượt thêm theo chiều này trên mặt bằng hiện tại (không đủ phòng cùng dãy để hoán đổi mà vẫn giữ diện tích).',
    };
  }

  for (let i = 0; i < afterLayouts.length; i++) {
    const fl = afterLayouts[i];
    const sw = fl.stairwell;
    if (!sw) {
      return { ok: false, message: `Tầng ${fl.floor}: Bị mất ô cầu thang khi dời vị trí.` };
    }
    if (Math.abs(sw.cx - firstSw.cx) > 0.35 || Math.abs(sw.cz - firstSw.cz) > 0.35) {
      return {
        ok: false,
        message: `Không thể dời cầu thang vì sẽ làm lệch trục đứng giữa Tầng 1 và Tầng ${fl.floor} (cầu thang bắt buộc thẳng hàng xuyên tầng).`,
      };
    }
    const geoErr = checkFloorGeometryClean(fl);
    if (geoErr) {
      return { ok: false, message: `Không thể dời cầu thang: ${geoErr}` };
    }
  }

  // 2. Preserve room count & areas (strict area conservation check!)
  for (let i = 0; i < beforeLayouts.length; i++) {
    const bFl = beforeLayouts[i];
    const aFl = afterLayouts[i];
    if (!aFl || aFl.rooms.length !== bFl.rooms.length) {
      return {
        ok: false,
        message: `Không thể dời cầu thang vì Tầng ${bFl.floor} bị thay đổi số phòng.`,
      };
    }
    for (let ri = 0; ri < bFl.rooms.length; ri++) {
      const br = bFl.rooms[ri];
      const ar =
        aFl.rooms.find((r) => r.id === br.id && r.label === br.label) ||
        aFl.rooms[ri];
      if (!ar || Math.abs(ar.areaM2 - br.areaM2) > 0.6) {
        return {
          ok: false,
          message: `Không thể dời cầu thang vì phòng "${br.label}" ở Tầng ${bFl.floor} sẽ bị thay đổi diện tích.`,
        };
      }
    }
  }

  // 3. Full save-gate validation (checks Tum walls cutting stairwell, corridor width >= 0.9m, etc.)
  const saveCheck = validateDesignForSave(candidate);
  if (!saveCheck.canSave) {
    return {
      ok: false,
      message: `Không thể dời cầu thang vì vi phạm quy chuẩn kiến trúc: ${saveCheck.errors[0]}`,
    };
  }

  // Shift any user-placed furniture inside moved rooms cleanly
  const shiftedItems = shiftPlacedItemsWithMovedRooms(
    candidate.interior?.placedItems,
    beforeLayouts,
    afterLayouts
  );
  const finalConfig: HouseConfig = shiftedItems
    ? {
        ...candidate,
        interior: {
          ...candidate.interior,
          placedItems: shiftedItems,
        },
      }
    : candidate;

  const posLabel =
    nextDepthPos === 'front' ? 'ra phía trước' : nextDepthPos === 'back' ? 'lùi về phía sau' : 'về vị trí giữa';
  return {
    ok: true,
    nextConfig: finalConfig,
    message: `✓ Đã dời cầu thang ${posLabel} đồng bộ tất cả ${config.floors} tầng (giữ nguyên 100% diện tích các phòng & đạt chuẩn validate)!`,
  };
}

/**
 * Safely swaps the positions of two rooms on the same floor with full dry-run architectural validation.
 * - Same column / same row adjacent pairs slide cleanly keeping 100% exact area of both rooms.
 * - Cross-wing pairs validate minimum/maximum functional area & aspect ratio before swapping.
 * - Automatically shifts user-placed furniture inside the swapped rooms along with them.
 */
export function trySafeRoomSwap(
  config: HouseConfig,
  floorNum: number,
  roomIdA: string,
  roomIdB: string
): SafeLayoutOpResult {
  if (!roomIdA || !roomIdB || roomIdA === roomIdB) {
    return { ok: false, message: 'Vui lòng chọn 2 phòng khác nhau trên cùng một tầng để đổi vị trí.' };
  }
  if (isIrregularLandPolygon(config.landPolygon)) {
    return {
      ok: false,
      message:
        'Với đất méo đa giác, vị trí các phòng đang khớp chặt với ranh đất vát nên chưa hỗ trợ hoán đổi trực tiếp.',
    };
  }

  const beforeLayouts = computeBuildingLayout(config);
  const bFl = beforeLayouts.find((fl) => fl.floor === floorNum);
  if (!bFl) {
    return { ok: false, message: `Không tìm thấy mặt bằng Tầng ${floorNum}.` };
  }
  const roomA = bFl.rooms.find((r) => r.id === roomIdA);
  const roomB = bFl.rooms.find((r) => r.id === roomIdB);
  if (!roomA || !roomB) {
    return { ok: false, message: 'Không tìm thấy một trong hai phòng cần đổi vị trí.' };
  }
  const blockedTypes = new Set<RoomType>(['hallway', 'balcony', 'skylight']);
  if (blockedTypes.has(roomA.type) || blockedTypes.has(roomB.type)) {
    return {
      ok: false,
      message: 'Không thể hoán đổi vị trí hành lang, ban công hoặc giếng trời để bảo đảm giao thông & thông thoáng.',
    };
  }

  const existingSwaps = [...(config.roomSwapsByFloor?.[floorNum] || [])];
  const last = existingSwaps[existingSwaps.length - 1];
  const isInverseOfLast =
    last && ((last[0] === roomIdA && last[1] === roomIdB) || (last[0] === roomIdB && last[1] === roomIdA));
  const nextSwaps = isInverseOfLast ? existingSwaps.slice(0, -1) : [...existingSwaps, [roomIdA, roomIdB] as [string, string]];

  const nextSwapsByFloor: Record<number, Array<[string, string]>> = {
    ...(config.roomSwapsByFloor || {}),
  };
  if (nextSwaps.length > 0) {
    nextSwapsByFloor[floorNum] = nextSwaps;
  } else {
    delete nextSwapsByFloor[floorNum];
  }

  const candidate: HouseConfig = {
    ...config,
    roomSwapsByFloor: Object.keys(nextSwapsByFloor).length > 0 ? nextSwapsByFloor : undefined,
  };

  const afterLayouts = computeBuildingLayout(candidate);
  const aFl = afterLayouts.find((fl) => fl.floor === floorNum);
  if (!aFl) {
    return { ok: false, message: `Lỗi tái dựng mặt bằng Tầng ${floorNum} sau khi hoán đổi.` };
  }

  // 1. Stairwell must NEVER drift on a single-floor room swap
  if (bFl.stairwell && aFl.stairwell) {
    if (
      Math.abs(aFl.stairwell.cx - bFl.stairwell.cx) > 0.08 ||
      Math.abs(aFl.stairwell.cz - bFl.stairwell.cz) > 0.08
    ) {
      return {
        ok: false,
        message: 'Không thể đổi vị trí cặp phòng này vì sẽ làm lệch trục cầu thang giữa các tầng.',
      };
    }
  }

  // 2. Check functional min/max area for swapped rooms so e.g. a 5m² WC can NEVER swap with a 22m² Bedroom!
  const afterA = aFl.rooms.find((r) => r.id === roomIdA);
  const afterB = aFl.rooms.find((r) => r.id === roomIdB);
  if (!afterA || !afterB) {
    return { ok: false, message: 'Không thể hoàn tất hoán đổi vì phòng bị thiếu sau khi bố trí lại.' };
  }
  for (const r of [afterA, afterB]) {
    const minArea = MIN_AREA_BY_TYPE[r.type] ?? 2.2;
    if (r.areaM2 < minArea - 0.15) {
      return {
        ok: false,
        message: `Không thể đổi chỗ: "${r.label}" sau khi đổi chỉ còn ${r.areaM2}m² (nhỏ hơn mức tối thiểu ${minArea}m² cho công năng này).`,
      };
    }
    if (r.type === 'bathroom' && r.areaM2 > 14.0) {
      return {
        ok: false,
        message: `Không thể đổi chỗ: "${r.label}" sẽ phình quá lớn (${r.areaM2}m² > 14m²), không hợp lý trong thực tế xây dựng.`,
      };
    }
    if (r.type === 'storage' && r.areaM2 > Math.max(10.0, aFl.totalAreaM2 * 0.25)) {
      return {
        ok: false,
        message: `Không thể đổi chỗ: "${r.label}" sẽ vượt giới hạn diện tích kho (${r.areaM2}m²).`,
      };
    }
  }

  // 3. Geometry & connectivity validation on floor
  const geoErr = checkFloorGeometryClean(aFl);
  if (geoErr) {
    return { ok: false, message: `Không thể đổi vị trí phòng: ${geoErr}` };
  }

  // 4. Full save-gate validation
  const saveCheck = validateDesignForSave(candidate);
  if (!saveCheck.canSave) {
    return {
      ok: false,
      message: `Không thể đổi vị trí phòng vì vi phạm quy chuẩn: ${saveCheck.errors[0]}`,
    };
  }

  // Shift user-placed furniture inside the swapped rooms along with them
  const shiftedItems = shiftPlacedItemsWithMovedRooms(
    candidate.interior?.placedItems,
    beforeLayouts,
    afterLayouts,
    floorNum
  );
  const finalConfig: HouseConfig = shiftedItems
    ? {
        ...candidate,
        interior: {
          ...candidate.interior,
          placedItems: shiftedItems,
        },
      }
    : candidate;

  const sameArea =
    Math.abs(afterA.areaM2 - roomA.areaM2) <= 0.2 && Math.abs(afterB.areaM2 - roomB.areaM2) <= 0.2;
  return {
    ok: true,
    nextConfig: finalConfig,
    message: sameArea
      ? `✓ Đã đổi vị trí "${roomA.label}" ↔ "${roomB.label}" trên Tầng ${floorNum} (giữ nguyên 100% diện tích & đạt chuẩn validate)!`
      : `✓ Đã hoán đổi ô phòng "${roomA.label}" (${afterA.areaM2}m²) ↔ "${roomB.label}" (${afterB.areaM2}m²) trên Tầng ${floorNum}!`,
  };
}
