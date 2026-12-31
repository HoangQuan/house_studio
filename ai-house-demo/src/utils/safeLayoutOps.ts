import { ExplicitRoomSpec, FloorLayout, HouseConfig, PlacedCatalogItem, RoomRect, RoomType } from '../types/house';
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
  let areaError: string | null = null;
  for (const r of [afterA, afterB]) {
    const minArea = MIN_AREA_BY_TYPE[r.type] ?? 2.2;
    if (r.areaM2 < minArea - 0.15) {
      areaError = `Không thể đổi chỗ: "${r.label}" sau khi đổi chỉ còn ${r.areaM2}m² (nhỏ hơn mức tối thiểu ${minArea}m² cho công năng này).`;
      break;
    }
    if (r.type === 'bathroom' && r.areaM2 > 14.0) {
      areaError = `Không thể đổi chỗ: "${r.label}" sẽ phình quá lớn (${r.areaM2}m² > 14m²), không hợp lý trong thực tế xây dựng.`;
      break;
    }
    if (r.type === 'storage' && r.areaM2 > Math.max(10.0, aFl.totalAreaM2 * 0.25)) {
      areaError = `Không thể đổi chỗ: "${r.label}" sẽ vượt giới hạn diện tích kho (${r.areaM2}m²).`;
      break;
    }
  }

  // Smart fallback for two non-bathroom rooms of unequal size (e.g. Phòng thờ 7.9m² <-> Phòng ngủ 17.5m²):
  // reorder their specs in customRoomsByFloor while preserving each room's weight so the layout engine
  // proportionally allocates room widths & passes all validators!
  if (areaError && roomA.type !== 'bathroom' && roomB.type !== 'bathroom') {
    const baseSpecs: ExplicitRoomSpec[] =
      config.customRoomsByFloor?.[floorNum] && config.customRoomsByFloor[floorNum].length > 0
        ? config.customRoomsByFloor[floorNum].map((s) => ({ ...s }))
        : bFl.rooms
            .filter((r) => r.type !== 'hallway' && r.type !== 'skylight')
            .map((r) => ({
              id: r.id,
              type: r.type,
              label: r.label,
              weight: 1.0,
              ...(r.ensuiteParentId ? { ensuiteParentId: r.ensuiteParentId } : {}),
            }));
    const idxA = baseSpecs.findIndex((s) => s.id === roomIdA);
    const idxB = baseSpecs.findIndex((s) => s.id === roomIdB);
    if (idxA >= 0 && idxB >= 0 && idxA !== idxB) {
      const reordered = [...baseSpecs];
      const tmp = reordered[idxA];
      reordered[idxA] = reordered[idxB];
      reordered[idxB] = tmp;
      const reorderCandidate: HouseConfig = {
        ...config,
        customRoomsByFloor: {
          ...(config.customRoomsByFloor || {}),
          [floorNum]: reordered,
        },
        roomSwapsByFloor: (() => {
          const copy = { ...(config.roomSwapsByFloor || {}) };
          delete copy[floorNum];
          return Object.keys(copy).length > 0 ? copy : undefined;
        })(),
      };
      const rLayouts = computeBuildingLayout(reorderCandidate);
      const rFl = rLayouts.find((fl) => fl.floor === floorNum);
      const rA = rFl?.rooms.find((r) => r.id === roomIdA);
      const rB = rFl?.rooms.find((r) => r.id === roomIdB);
      if (rFl && rA && rB) {
        const rStairOk =
          !bFl.stairwell ||
          !rFl.stairwell ||
          (Math.abs(rFl.stairwell.cx - bFl.stairwell.cx) <= 0.12 &&
            Math.abs(rFl.stairwell.cz - bFl.stairwell.cz) <= 0.12);
        const rAreaOk = [rA, rB].every((r) => r.areaM2 >= (MIN_AREA_BY_TYPE[r.type] ?? 2.2) - 0.15);
        const rGeoErr = checkFloorGeometryClean(rFl);
        const rSave = validateDesignForSave(reorderCandidate);
        if (rStairOk && rAreaOk && !rGeoErr && rSave.canSave) {
          const shifted = shiftPlacedItemsWithMovedRooms(
            reorderCandidate.interior?.placedItems,
            beforeLayouts,
            rLayouts,
            floorNum
          );
          return {
            ok: true,
            nextConfig: shifted
              ? { ...reorderCandidate, interior: { ...reorderCandidate.interior, placedItems: shifted } }
              : reorderCandidate,
            message: `✓ Đã hoán đổi vị trí "${roomA.label}" (${rA.areaM2}m²) ↔ "${roomB.label}" (${rB.areaM2}m²) trên Tầng ${floorNum} (tự cân lại diện tích đạt chuẩn)!`,
          };
        }
      }
    }
  }
  if (areaError) {
    return { ok: false, message: areaError };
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

/**
 * Safely attaches a WC directly inside/beside a bedroom (en-suite) OR detaches it back to the common corridor
 * (`parentBedroomId = null`), validating bedroom min-area (>= 8.5m²), WC min-area (>= 2.8m²), stairwell & save-gate!
 */
export function tryAttachEnsuiteWcSafely(
  config: HouseConfig,
  floorNum: number,
  wcId: string,
  parentBedroomId: string | null
): SafeLayoutOpResult {
  if (isIrregularLandPolygon(config.landPolygon)) {
    return {
      ok: false,
      message: 'Với đất méo đa giác, mặt bằng đang khóa theo ranh vát nên chưa hỗ trợ gắn WC khép kín trực tiếp.',
    };
  }

  const beforeLayouts = computeBuildingLayout(config);
  const bFl = beforeLayouts.find((fl) => fl.floor === floorNum);
  if (!bFl) {
    return { ok: false, message: `Không tìm thấy mặt bằng Tầng ${floorNum}.` };
  }
  const wcRoom = bFl.rooms.find((r) => r.id === wcId && r.type === 'bathroom');
  if (!wcRoom) {
    return { ok: false, message: 'Không tìm thấy phòng WC cần điều chỉnh trên tầng này.' };
  }
  const parentRoom = parentBedroomId ? bFl.rooms.find((r) => r.id === parentBedroomId && r.type === 'bedroom') : null;
  if (parentBedroomId && !parentRoom) {
    return { ok: false, message: 'Chỉ có thể gắn WC khép kín vào một phòng ngủ trên cùng tầng.' };
  }

  // Materialize floor specs preserving existing weights & IDs
  const existingSpecs: ExplicitRoomSpec[] =
    config.customRoomsByFloor?.[floorNum] && config.customRoomsByFloor[floorNum].length > 0
      ? config.customRoomsByFloor[floorNum].map((s) => ({ ...s }))
      : bFl.rooms
          .filter((r) => r.type !== 'hallway' && r.type !== 'skylight')
          .map((r) => ({
            id: r.id,
            type: r.type,
            label: r.label,
            weight: 1.0,
            ...(r.ensuiteParentId ? { ensuiteParentId: r.ensuiteParentId } : {}),
          }));

  const nextSpecs = existingSpecs.map((s) =>
    s.id === wcId
      ? parentBedroomId
        ? { ...s, ensuiteParentId: parentBedroomId }
        : (() => {
            const { ensuiteParentId: _omit, ...rest } = s;
            return rest;
          })()
      : s
  );

  const candidate: HouseConfig = {
    ...config,
    customRoomsByFloor: {
      ...(config.customRoomsByFloor || {}),
      [floorNum]: nextSpecs,
    },
  };

  const afterLayouts = computeBuildingLayout(candidate);
  const aFl = afterLayouts.find((fl) => fl.floor === floorNum);
  if (!aFl) {
    return { ok: false, message: `Lỗi tái dựng mặt bằng Tầng ${floorNum}.` };
  }

  const afterWc = aFl.rooms.find((r) => r.id === wcId);
  if (!afterWc) {
    return {
      ok: false,
      message: parentRoom
        ? `Không thể gắn "${wcRoom.label}" vào "${parentRoom.label}" vì phòng ngủ không đủ chiều rộng/chiều sâu tối thiểu để cắt WC khép kín.`
        : `Không thể tách "${wcRoom.label}" ra hành lang chung.`,
    };
  }
  if (afterWc.areaM2 < 2.8) {
    return {
      ok: false,
      message: `Không thể gắn WC khép kín: diện tích "${afterWc.label}" chỉ còn ${afterWc.areaM2}m² (tối thiểu 2.8m²).`,
    };
  }
  if (afterWc.areaM2 > 14.0) {
    return {
      ok: false,
      message: `Không thể gắn WC khép kín: diện tích "${afterWc.label}" quá lớn (${afterWc.areaM2}m² > 14m²).`,
    };
  }

  if (parentBedroomId && parentRoom) {
    const afterParent = aFl.rooms.find((r) => r.id === parentBedroomId);
    if (!afterParent || afterParent.areaM2 < 8.5 || Math.min(afterParent.width, afterParent.depth) < 2.25) {
      return {
        ok: false,
        message: `Không thể gắn "${wcRoom.label}" vào "${parentRoom.label}": phòng ngủ sau khi cắt chỉ còn ${afterParent?.areaM2 ?? 0}m² (cần tối thiểu 8.5m² và cạnh ≥ 2.3m). Hãy kéo rộng phòng ngủ hoặc bỏ bớt 1 phòng phụ trước.`,
      };
    }
  }

  const geoErr = checkFloorGeometryClean(aFl);
  if (geoErr) {
    return { ok: false, message: `Không thể gắn WC khép kín: ${geoErr}` };
  }

  const saveCheck = validateDesignForSave(candidate);
  if (!saveCheck.canSave) {
    return {
      ok: false,
      message: `Không thể gắn WC khép kín vì vi phạm quy chuẩn: ${saveCheck.errors[0]}`,
    };
  }

  const shiftedItems = shiftPlacedItemsWithMovedRooms(
    candidate.interior?.placedItems,
    beforeLayouts,
    afterLayouts,
    floorNum
  );
  const finalConfig: HouseConfig = shiftedItems
    ? { ...candidate, interior: { ...candidate.interior, placedItems: shiftedItems } }
    : candidate;

  return {
    ok: true,
    nextConfig: finalConfig,
    message: parentRoom
      ? `✓ Đã đưa "${wcRoom.label}" (${afterWc.areaM2}m²) vào khép kín ngay cạnh "${parentRoom.label}" trên Tầng ${floorNum}!`
      : `✓ Đã tách "${wcRoom.label}" (${afterWc.areaM2}m²) trở lại hành lang chung Tầng ${floorNum}!`,
  };
}

/**
 * Flips an en-suite WC to the opposite side of its parent bedroom (Left <-> Right, or Back <-> Front)
 * so the user can place the WC against the exterior window OR on the inner side in 1 click!
 */
export function tryFlipEnsuiteSideSafely(
  config: HouseConfig,
  floorNum: number,
  wcId: string
): SafeLayoutOpResult {
  const beforeLayouts = computeBuildingLayout(config);
  const bFl = beforeLayouts.find((fl) => fl.floor === floorNum);
  const wcRoom = bFl?.rooms.find((r) => r.id === wcId && r.type === 'bathroom' && r.ensuiteParentId);
  if (!bFl || !wcRoom || !wcRoom.ensuiteParentId) {
    return { ok: false, message: 'WC này hiện chưa gắn khép kín vào phòng ngủ.' };
  }
  const parentRoom = bFl.rooms.find((r) => r.id === wcRoom.ensuiteParentId);
  if (!parentRoom) {
    return { ok: false, message: 'Không tìm thấy phòng ngủ chứa WC khép kín này.' };
  }

  // Determine current side from actual 3D geometry so 1 click ALWAYS flips to the opposite side!
  const isSideBySide = Math.abs(wcRoom.cz - parentRoom.cz) < 0.25;
  const nextSide: 'left' | 'right' | 'back' | 'front' = isSideBySide
    ? wcRoom.cx >= parentRoom.cx
      ? 'left'
      : 'right'
    : wcRoom.cz >= parentRoom.cz
    ? 'back'
    : 'front';

  const existingSpecs = config.customRoomsByFloor?.[floorNum] || [];
  const nextSpecs = existingSpecs.map((s) =>
    s.id === wcId ? { ...s, ensuiteSide: nextSide } : s
  );
  const candidate: HouseConfig = {
    ...config,
    customRoomsByFloor: {
      ...(config.customRoomsByFloor || {}),
      [floorNum]: nextSpecs,
    },
  };

  const afterLayouts = computeBuildingLayout(candidate);
  const aFl = afterLayouts.find((fl) => fl.floor === floorNum);
  if (!aFl) return { ok: false, message: `Lỗi tái dựng mặt bằng Tầng ${floorNum}.` };

  const geoErr = checkFloorGeometryClean(aFl);
  if (geoErr) return { ok: false, message: `Không thể đảo phía WC khép kín: ${geoErr}` };

  const saveCheck = validateDesignForSave(candidate);
  if (!saveCheck.canSave) {
    return { ok: false, message: `Không thể đảo phía WC khép kín: ${saveCheck.errors[0]}` };
  }

  const shiftedItems = shiftPlacedItemsWithMovedRooms(
    candidate.interior?.placedItems,
    beforeLayouts,
    afterLayouts,
    floorNum
  );
  const finalConfig: HouseConfig = shiftedItems
    ? { ...candidate, interior: { ...candidate.interior, placedItems: shiftedItems } }
    : candidate;

  const sideVi = nextSide === 'left' ? 'bên trái' : nextSide === 'right' ? 'bên phải' : nextSide === 'back' ? 'phía sau' : 'phía trước';
  return {
    ok: true,
    nextConfig: finalConfig,
    message: `✓ Đã đảo "${wcRoom.label}" sang ${sideVi} "${parentRoom.label}" (Tầng ${floorNum})!`,
  };
}
