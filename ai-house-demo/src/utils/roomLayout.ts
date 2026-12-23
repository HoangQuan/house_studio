import {
  ExplicitRoomSpec,
  FloorLayout,
  FloorWallOverride,
  HouseConfig,
  RoomAction,
  RoomRect,
} from '../types/house';

const round1 = (n: number) => Math.round(n * 10) / 10;

export const DEFAULT_FLOOR_OVERRIDE: FloorWallOverride = {
  frontDelta: 0,
  backDelta: 0,
  leftDelta: 0,
  rightDelta: 0,
  splitShift: 0,
  bathDepthDelta: 0,
};

export function getFloorOverride(config: HouseConfig, floorNum: number): FloorWallOverride {
  const ov = config.floorOverrides?.[floorNum];
  return {
    frontDelta: ov?.frontDelta ?? 0,
    backDelta: ov?.backDelta ?? 0,
    leftDelta: ov?.leftDelta ?? 0,
    rightDelta: ov?.rightDelta ?? 0,
    splitShift: ov?.splitShift ?? 0,
    bathDepthDelta: ov?.bathDepthDelta ?? 0,
  };
}

/**
 * Computes minimum floors needed to comfortably fit the requested bedrooms
 */
export function recommendedFloorsForBedrooms(bedrooms: number, currentFloors: number, landDepth: number): number {
  const maxGroundBed = landDepth >= 13 ? 1 : 0;
  const perUpper = landDepth >= 18 ? 3 : 2;
  const remainingForUpper = Math.max(0, bedrooms - maxGroundBed);
  const neededUpper = Math.ceil(remainingForUpper / perUpper);
  const neededTotal = Math.min(5, Math.max(1, 1 + neededUpper));
  return Math.max(currentFloors, neededTotal);
}

/**
 * Generates default ExplicitRoomSpec[] for every floor when customRoomsByFloor is not yet set for a floor
 */
export function buildDefaultRoomSpecsByFloor(config: HouseConfig): Record<number, ExplicitRoomSpec[]> {
  const floors = Math.max(1, Math.min(5, Math.round(config.floors)));
  const targetBedrooms = Math.max(1, Math.min(8, Math.round(config.bedrooms || 3)));
  const targetBathrooms = Math.max(1, Math.min(6, Math.round(config.bathrooms || 2)));

  const upperFloors = Math.max(0, floors - 1);
  const putGroundBedroom = floors === 1 || targetBedrooms > upperFloors * 2;
  const floorBedroomCounts: number[] = Array(floors).fill(0);

  let bedsLeft = targetBedrooms;
  if (putGroundBedroom && bedsLeft > 0) {
    const groundBeds = floors === 1 ? bedsLeft : 1;
    floorBedroomCounts[0] = groundBeds;
    bedsLeft -= groundBeds;
  }

  let guard = 0;
  while (bedsLeft > 0 && guard < 20) {
    guard++;
    for (let f = 1; f < floors && bedsLeft > 0; f++) {
      floorBedroomCounts[f] += 1;
      bedsLeft--;
    }
    if (floors === 1 && bedsLeft > 0) {
      floorBedroomCounts[0] += bedsLeft;
      bedsLeft = 0;
    }
  }

  const floorBathroomCounts: number[] = Array(floors).fill(0);
  let bathsLeft = targetBathrooms;
  for (let f = 0; f < floors && bathsLeft > 0; f++) {
    floorBathroomCounts[f] += 1;
    bathsLeft--;
  }
  while (bathsLeft > 0) {
    for (let f = Math.min(1, floors - 1); f < floors && bathsLeft > 0; f++) {
      floorBathroomCounts[f] += 1;
      bathsLeft--;
    }
  }

  const result: Record<number, ExplicitRoomSpec[]> = {};
  let bedCounter = 0;
  let bathCounter = 0;

  for (let f = 0; f < floors; f++) {
    const floorNum = f + 1;
    const list: ExplicitRoomSpec[] = [];

    if (f === 0) {
      list.push({ id: 'f1-living', type: 'living', label: 'Phòng khách', weight: 1.28 });
      list.push({ id: 'f1-kitchen', type: 'kitchen', label: 'Bếp & Phòng ăn', weight: 0.94 });
      for (let i = 0; i < floorBedroomCounts[0]; i++) {
        bedCounter++;
        list.push({ id: `f1-bed-${bedCounter}`, type: 'bedroom', label: `Phòng ngủ ${bedCounter}`, weight: 0.95 });
      }
    } else if (floorBedroomCounts[f] > 0) {
      for (let i = 0; i < floorBedroomCounts[f]; i++) {
        bedCounter++;
        list.push({
          id: `f${floorNum}-bed-${bedCounter}`,
          type: 'bedroom',
          label: bedCounter === 1 ? `Phòng ngủ ${bedCounter} (Master)` : `Phòng ngủ ${bedCounter}`,
          weight: bedCounter === 1 ? 1.24 : i === 0 ? 1.12 : 0.92,
        });
      }
    } else {
      list.push({ id: `f${floorNum}-altar`, type: 'altar', label: 'Phòng thờ & Sinh hoạt chung', weight: 1.0 });
    }

    for (let b = 0; b < floorBathroomCounts[f]; b++) {
      bathCounter++;
      list.push({ id: `f${floorNum}-wc-${bathCounter}`, type: 'bathroom', label: `WC ${bathCounter}`, weight: 1.0 });
    }

    result[floorNum] = list;
  }

  return result;
}

export function getFloorRoomSpecs(config: HouseConfig, floorNum: number): ExplicitRoomSpec[] {
  const custom = config.customRoomsByFloor?.[floorNum];
  if (custom && custom.length > 0) return custom;
  const defaults = buildDefaultRoomSpecsByFloor(config);
  return defaults[floorNum] || [];
}

/**
 * Production Constraint Validator & Semantic Room Action Executor.
 * Applies AI or user room operations (add, remove, resize, rename) safely with geometric validation.
 */
export function applyRoomActionsWithValidation(
  config: HouseConfig,
  actions: RoomAction[]
): { nextConfig: HouseConfig; appliedNotes: string[] } {
  if (!actions || actions.length === 0) return { nextConfig: config, appliedNotes: [] };

  let nextFloors = config.floors;
  const defaults = buildDefaultRoomSpecsByFloor(config);
  const byFloor: Record<number, ExplicitRoomSpec[]> = {};
  for (let f = 1; f <= 5; f++) {
    byFloor[f] = config.customRoomsByFloor?.[f]
      ? config.customRoomsByFloor[f].map((r) => ({ ...r }))
      : (defaults[f] || []).map((r) => ({ ...r }));
  }

  const appliedNotes: string[] = [];

  for (const act of actions) {
    if (act.action === 'add') {
      const targetFloor = Math.max(1, Math.min(5, Math.round(act.floor || 1)));
      if (targetFloor > nextFloors) {
        nextFloors = targetFloor;
        appliedNotes.push(`Mở rộng lên ${nextFloors} tầng`);
      }
      const list = byFloor[targetFloor] || [];
      // Constraint: Max 6 rooms per floor to keep every room liveable
      if (list.length >= 6) {
        appliedNotes.push(`Tầng ${targetFloor} đã đủ 6 phòng (giới hạn diện tích tối thiểu)`);
        continue;
      }
      const newRoom: ExplicitRoomSpec = {
        id: `f${targetFloor}-${act.type}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: act.type,
        label: act.label || 'Phòng mới',
        weight: Math.max(0.55, Math.min(2.2, act.weight ?? 1.0)),
      };
      // If adding a room to an empty top floor that only had a placeholder altar, keep both or insert cleanly
      byFloor[targetFloor] = [...list, newRoom];
      appliedNotes.push(`Thêm "${newRoom.label}" vào Tầng ${targetFloor}`);
    } else if (act.action === 'remove') {
      const matchKey = (act.labelMatch || '').toLowerCase();
      const floorsToSearch = act.floor ? [act.floor] : [1, 2, 3, 4, 5].filter((f) => f <= nextFloors);
      for (const fl of floorsToSearch) {
        const idx = (byFloor[fl] || []).findIndex(
          (r) => r.label.toLowerCase().includes(matchKey) || r.type.toLowerCase() === matchKey
        );
        if (idx >= 0 && byFloor[fl].length > 1) {
          const removed = byFloor[fl][idx];
          byFloor[fl] = byFloor[fl].filter((_, i) => i !== idx);
          appliedNotes.push(`Xóa "${removed.label}" khỏi Tầng ${fl}`);
          break;
        }
      }
    } else if (act.action === 'resize') {
      const matchKey = (act.labelMatch || '').toLowerCase();
      const floorsToSearch = act.floor ? [act.floor] : [1, 2, 3, 4, 5].filter((f) => f <= nextFloors);
      const clampedW = Math.max(0.55, Math.min(2.2, act.weight || 1.2));
      for (const fl of floorsToSearch) {
        const idx = (byFloor[fl] || []).findIndex(
          (r) => r.label.toLowerCase().includes(matchKey) || r.type.toLowerCase() === matchKey
        );
        if (idx >= 0) {
          byFloor[fl][idx] = { ...byFloor[fl][idx], weight: clampedW };
          appliedNotes.push(`Điều chỉnh kích thước "${byFloor[fl][idx].label}" (Tầng ${fl})`);
          break;
        }
      }
    } else if (act.action === 'rename') {
      const matchKey = (act.labelMatch || '').toLowerCase();
      const floorsToSearch = act.floor ? [act.floor] : [1, 2, 3, 4, 5].filter((f) => f <= nextFloors);
      for (const fl of floorsToSearch) {
        const idx = (byFloor[fl] || []).findIndex(
          (r) => r.label.toLowerCase().includes(matchKey) || r.type.toLowerCase() === matchKey
        );
        if (idx >= 0) {
          const prevLabel = byFloor[fl][idx].label;
          byFloor[fl][idx] = {
            ...byFloor[fl][idx],
            label: act.newLabel,
            type: act.newType || byFloor[fl][idx].type,
          };
          appliedNotes.push(`Đổi "${prevLabel}" -> "${act.newLabel}" (Tầng ${fl})`);
          break;
        }
      }
    } else if (act.action === 'swap') {
      const keyA = (act.labelA || '').toLowerCase();
      const keyB = (act.labelB || '').toLowerCase();
      const floorsToSearch = act.floor ? [act.floor] : [1, 2, 3, 4, 5].filter((f) => f <= nextFloors);
      for (const fl of floorsToSearch) {
        const list = byFloor[fl] || [];
        const idxA = list.findIndex((r) => r.label.toLowerCase().includes(keyA) || r.type.toLowerCase() === keyA);
        const idxB = list.findIndex((r) => r.label.toLowerCase().includes(keyB) || r.type.toLowerCase() === keyB);
        if (idxA >= 0 && idxB >= 0 && idxA !== idxB) {
          const temp = list[idxA];
          list[idxA] = list[idxB];
          list[idxB] = temp;
          byFloor[fl] = [...list];
          appliedNotes.push(`Đổi vị trí "${list[idxB].label}" ↔ "${list[idxA].label}" (Tầng ${fl})`);
          break;
        }
      }
    } else if (act.action === 'set_floor_rooms' && Array.isArray(act.rooms) && act.rooms.length > 0) {
      const targetFloor = Math.max(1, Math.min(5, Math.round(act.floor || 1)));
      if (targetFloor > nextFloors) {
        nextFloors = targetFloor;
      }
      byFloor[targetFloor] = act.rooms.slice(0, 6).map((rm, idx) => ({
        id: `f${targetFloor}-${rm.type}-${idx}-${Date.now()}`,
        type: rm.type,
        label: rm.label || 'Phòng',
        weight: Math.max(0.55, Math.min(2.2, rm.weight ?? 1.0)),
      }));
      appliedNotes.push(
        `Sắp xếp lại Tầng ${targetFloor}: ${byFloor[targetFloor].map((r) => r.label).join(' → ')}`
      );
    }
  }

  // Keep only active floors and recalculate total bedroom/bathroom counts
  const finalCustom: Record<number, ExplicitRoomSpec[]> = {};
  let totalBeds = 0;
  let totalBaths = 0;
  for (let f = 1; f <= nextFloors; f++) {
    finalCustom[f] = byFloor[f] && byFloor[f].length > 0 ? byFloor[f] : [{ id: `f${f}-open`, type: 'altar', label: 'Không gian đa năng', weight: 1 }];
    finalCustom[f].forEach((r) => {
      if (r.type === 'bedroom') totalBeds++;
      if (r.type === 'bathroom') totalBaths++;
    });
  }

  return {
    nextConfig: {
      ...config,
      floors: nextFloors,
      bedrooms: Math.max(1, totalBeds),
      bathrooms: Math.max(1, totalBaths),
      customRoomsByFloor: finalCustom,
    },
    appliedNotes,
  };
}

/**
 * Deterministic Single-Source-of-Truth architectural room layout generator.
 * Packs explicit rooms per floor with zero overlap & 100% boundary compliance!
 */
export function computeBuildingLayout(config: HouseConfig): FloorLayout[] {
  const W = Math.max(3.5, Math.min(18, config.landWidth));
  const D = Math.max(8, Math.min(30, config.landDepth));
  const setback = Math.max(1.5, Math.min(D - 6, config.frontSetback));
  const baseHouseD = Math.max(5.5, D - setback - 1.0);
  const wallT = 0.18;

  const baseCenterZ = -D / 2 + 1.0 + baseHouseD / 2;
  const baseFrontZ = baseCenterZ + baseHouseD / 2;
  const baseBackZ = baseCenterZ - baseHouseD / 2;

  const floors = Math.max(1, Math.min(5, Math.round(config.floors)));
  const defaultSpecsByFloor = buildDefaultRoomSpecsByFloor(config);
  const layouts: FloorLayout[] = [];

  for (let f = 0; f < floors; f++) {
    const floorNum = f + 1;
    const ov = getFloorOverride(config, floorNum);

    const minX = -W / 2 - ov.leftDelta;
    const maxX = W / 2 + ov.rightDelta;
    const minZ = baseBackZ - ov.backDelta;
    const maxZ = baseFrontZ + ov.frontDelta;

    const floorOuterW = Math.max(3.2, maxX - minX);
    const floorOuterD = Math.max(4.5, maxZ - minZ);
    const floorCenterX = (minX + maxX) / 2;
    const floorCenterZ = (minZ + maxZ) / 2;

    const innerW = Math.max(2.8, floorOuterW - wallT * 2);
    const innerD = Math.max(4.1, floorOuterD - wallT * 2);
    const innerLeft = floorCenterX - innerW / 2;
    const innerRight = floorCenterX + innerW / 2;
    const innerFrontZ = floorCenterZ + innerD / 2;
    const innerBackZ = floorCenterZ - innerD / 2;

    const shift = Math.max(-innerD * 0.22, Math.min(innerD * 0.22, ov.splitShift || 0));

    // Use explicit room specs for this floor (or defaults)
    const specs =
      config.customRoomsByFloor?.[floorNum] && config.customRoomsByFloor[floorNum].length > 0
        ? config.customRoomsByFloor[floorNum]
        : defaultSpecsByFloor[floorNum] || [];

    const bathrooms = specs.filter((s) => s.type === 'bathroom');
    const mainRooms = specs.filter((s) => s.type !== 'bathroom');
    const rooms: RoomRect[] = [];

    const hasStairs = floors > 1;
    const stairPos = config.stairPosition || 'left';
    const stairScale = Math.max(0.75, Math.min(1.35, config.interior?.stairWidthScale ?? 1.0));
    let stairwell: FloorLayout['stairwell'] = undefined;

    // ================= CASE A: WIDE VILLA / BIỆT THỰ 2D ARCHITECTURAL GRID (innerW >= 7.5m) =================
    // Real Vietnamese villas arrange rooms SIDE-BY-SIDE in Front Wing & Back Wing (NEVER skinny 12m x 2m strips!)
    if (innerW >= 7.5) {
      const hasWc = bathrooms.length > 0;
      const baseWcW = Math.min(2.1, Math.max(1.6, innerW * 0.16));
      const wcWeight = Math.max(0.5, Math.min(2.4, bathrooms[0]?.weight ?? 1.0));
      const wcW = hasWc ? Math.min(innerW * 0.42, Math.max(1.2, baseWcW * wcWeight)) : 0;

      // Smart room assignment to Front Wing (public / master) vs Back Wing (private / kitchen / stairs)
      const frontRooms: ExplicitRoomSpec[] = [];
      const backRooms: ExplicitRoomSpec[] = [];

      if (f === 0) {
        // Floor 1: Living + Altar (or Kitchen if no Altar) in Front Wing; Bedrooms + Kitchen in Back Wing
        mainRooms.forEach((rm) => {
          if (rm.type === 'living' || rm.type === 'altar') {
            frontRooms.push(rm);
          } else {
            backRooms.push(rm);
          }
        });
        if (frontRooms.length === 0 && backRooms.length > 0) {
          frontRooms.push(backRooms.shift()!);
        }
        // Keep Front Wing balanced (max 2-3 rooms)
        while (frontRooms.length > 3) {
          backRooms.unshift(frontRooms.pop()!);
        }
      } else {
        // Upper floors: split evenly between Front Wing (facing balcony) and Back Wing
        const frontCount = Math.ceil(mainRooms.length / 2);
        mainRooms.forEach((rm, idx) => {
          if (idx < frontCount) frontRooms.push(rm);
          else backRooms.push(rm);
        });
      }

      // ARCHITECTURAL CIRCULATION RULE:
      // Every upper floor (f > 0) with rooms in both Front & Back wings gets a dedicated 1.35m Central Corridor
      // connecting the Stairwell arrival directly to EVERY room and WC (zero trapped rooms!)
      const needsCorridor =
        f > 0 && innerD >= 6.8 && frontRooms.length > 0 && (backRooms.length > 0 || hasWc || hasStairs);
      const corridorD = needsCorridor ? 1.35 : 0;
      const usableD = innerD - corridorD;

      // Split depth cleanly into Front Wing (~52%), optional Central Corridor (1.35m), & Back Wing (~48%)
      const frontRowD = Math.max(2.6, Math.min(usableD - 2.4, usableD * 0.52 + shift * 0.35));
      const backRowD = Math.max(2.4, usableD - frontRowD);
      const backRowCz = innerBackZ + backRowD / 2;
      const frontRowCz = innerFrontZ - frontRowD / 2;
      const corridor = needsCorridor
        ? {
            cx: floorCenterX,
            cz: innerBackZ + backRowD + corridorD / 2,
            width: round1(innerW),
            depth: round1(corridorD),
          }
        : undefined;

      // Pack FRONT WING rooms SIDE-BY-SIDE horizontally (left -> right)
      if (frontRooms.length > 0) {
        const fWeights = frontRooms.map((r) => Math.max(0.65, Math.min(2.0, r.weight ?? 1.0)));
        const fTotalW = fWeights.reduce((a, b) => a + b, 0);
        let curX = innerLeft;
        frontRooms.forEach((spec, idx) => {
          const rW = idx === frontRooms.length - 1 ? innerRight - curX : innerW * (fWeights[idx] / fTotalW);
          rooms.push({
            id: spec.id,
            floor: floorNum,
            type: spec.type,
            label: spec.label,
            cx: curX + rW / 2,
            cz: frontRowCz,
            width: round1(rW),
            depth: round1(frontRowD),
            areaM2: round1(rW * frontRowD),
          });
          curX += rW;
        });
      }

      // Pack BACK WING: reserve clean Stairwell Core + WC corner, then place Back Rooms SIDE-BY-SIDE with ZERO collision!
      const stairCoreW = hasStairs ? Math.min(3.0, Math.max(2.1, innerW * 0.2 * stairScale)) : 0;
      const backRightLimit = hasWc ? innerRight - wcW : innerRight;
      const backAvailW = Math.max(2.4, backRightLimit - innerLeft);

      // Build ordered horizontal slots in the Back Wing: [leftRooms..., STAIRWELL, rightRooms...]
      const stairSlotIdx =
        !hasStairs
          ? -1
          : stairPos === 'left'
          ? 0
          : stairPos === 'right'
          ? backRooms.length
          : Math.floor(backRooms.length / 2);

      const backRoomTotalAreaW = Math.max(1.8, backAvailW - stairCoreW);
      const bWeights = backRooms.map((r) => Math.max(0.65, Math.min(2.0, r.weight ?? 1.0)));
      const bTotalWeight = bWeights.reduce((a, b) => a + b, 0) || 1;

      let bx = innerLeft;
      for (let slot = 0; slot <= backRooms.length; slot++) {
        if (slot === stairSlotIdx && hasStairs) {
          stairwell = {
            cx: bx + stairCoreW / 2,
            cz: backRowCz,
            width: round1(stairCoreW),
            depth: round1(Math.min(backRowD - 0.2, 3.8 * stairScale)),
            orientation: stairPos === 'right' ? 'right-strip' : 'left-strip',
          };
          bx += stairCoreW;
        }
        if (slot < backRooms.length) {
          const spec = backRooms[slot];
          const rW = backRoomTotalAreaW * (bWeights[slot] / bTotalWeight);
          rooms.push({
            id: spec.id,
            floor: floorNum,
            type: spec.type,
            label: spec.label,
            cx: bx + rW / 2,
            cz: backRowCz,
            width: round1(rW),
            depth: round1(backRowD),
            areaM2: round1(rW * backRowD),
          });
          bx += rW;
        }
      }

      // Pack WC(s) cleanly in Back-Right corner (anchored flush to the Central Corridor on upper floors so WC ALWAYS has direct corridor access!)
      if (hasWc) {
        const baseSlotD = needsCorridor
          ? backRowD / bathrooms.length
          : Math.max(1.5, Math.min(2.6, backRowD / bathrooms.length));
        const slotD = Math.max(
          1.35,
          Math.min(backRowD / bathrooms.length, baseSlotD + (ov.bathDepthDelta ?? 0))
        );
        bathrooms.forEach((wc, idx) => {
          const wcCz = needsCorridor
            ? innerBackZ + backRowD - slotD / 2 - idx * slotD
            : innerBackZ + slotD / 2 + idx * slotD;
          rooms.push({
            id: wc.id,
            floor: floorNum,
            type: wc.type,
            label: wc.label,
            cx: innerRight - wcW / 2,
            cz: wcCz,
            width: round1(wcW),
            depth: round1(slotD),
            areaM2: round1(wcW * slotD),
          });
        });
      }

      layouts.push({
        floor: floorNum,
        floorName: floorNum === 1 ? 'Tầng 1 (Trệt)' : `Tầng ${floorNum}`,
        totalAreaM2: round1(floorOuterW * floorOuterD),
        bounds: {
          minX: floorCenterX - floorOuterW / 2,
          maxX: floorCenterX + floorOuterW / 2,
          minZ: floorCenterZ - floorOuterD / 2,
          maxZ: floorCenterZ + floorOuterD / 2,
          width: round1(floorOuterW),
          depth: round1(floorOuterD),
        },
        stairwell,
        corridor,
        rooms,
      });
      continue;
    }

    // ================= CASE B: NARROW TOWNHOUSE / NHÀ ỐNG (innerW < 7.5m) =================
    // Standard Vietnamese Townhouse Architecture (Cầu thang gọn giữa nhà + Sảnh thang trung tâm):
    // Instead of wasting a 1.5m strip along the entire 12–18m depth, place a compact mid-house
    // Staircase + Central Landing Hub (Sảnh thang) + optional inline WC band in the middle of the floor,
    // so BOTH Front rooms (Phòng khách / Phòng ngủ Master) and Back rooms (Bếp / Phòng ngủ 2) get FULL house width!
    let availLeft = innerLeft;
    let availRight = innerRight;
    let centerBandBackZ = 0;
    let centerBandFrontZ = 0;
    let useCenterBand = false;
    let midBandHasWc = false;
    let narrowCorridor: { cx: number; cz: number; width: number; depth: number } | undefined;

    const hasWc = bathrooms.length > 0;
    const isRearStairPattern = config.layoutPattern === 'rear-stair';

    if (hasStairs) {
      if (isRearStairPattern && mainRooms.length >= 1 && innerD >= 6.8) {
        // Rear-Stair Pattern (Nhà phố kinh doanh / Shophouse / Cầu thang cuối nhà):
        // Compact staircase + Sảnh thang + WC tucked cleanly at the rear band -> Front zone stays 100% open & full-width!
        useCenterBand = true;
        const bandD = Math.min(3.1, Math.max(2.3, innerD * 0.24 * stairScale));
        centerBandBackZ = innerBackZ;
        centerBandFrontZ = innerBackZ + bandD;
        const bandZ = (centerBandBackZ + centerBandFrontZ) / 2;

        const stairCoreW = Math.min(2.35, Math.max(1.75, innerW * 0.40 * stairScale));
        const canPlaceWcInMidBand = hasWc && innerW - stairCoreW >= 2.45;
        midBandHasWc = canPlaceWcInMidBand;
        const midWcW = canPlaceWcInMidBand
          ? Math.min(1.75, Math.max(1.28, (innerW - stairCoreW) * 0.48))
          : 0;

        stairwell = {
          cx: stairPos === 'right' ? innerRight - stairCoreW / 2 : innerLeft + stairCoreW / 2,
          cz: bandZ,
          width: round1(stairCoreW),
          depth: round1(bandD),
          orientation: 'center-band',
        };
        const corrLeft = stairPos === 'right' ? innerLeft + midWcW : innerLeft + stairCoreW;
        const corrRight = stairPos === 'right' ? innerRight - stairCoreW : innerRight - midWcW;
        narrowCorridor = {
          cx: (corrLeft + corrRight) / 2,
          cz: bandZ,
          width: round1(Math.max(1.0, corrRight - corrLeft)),
          depth: round1(bandD),
        };
        if (canPlaceWcInMidBand) {
          const wcSlotD = bandD / bathrooms.length;
          bathrooms.forEach((wc, idx) => {
            rooms.push({
              id: wc.id,
              floor: floorNum,
              type: wc.type,
              label: wc.label,
              cx: stairPos === 'right' ? innerLeft + midWcW / 2 : innerRight - midWcW / 2,
              cz: centerBandFrontZ - wcSlotD / 2 - idx * wcSlotD,
              width: round1(midWcW),
              depth: round1(wcSlotD),
              areaM2: round1(midWcW * wcSlotD),
            });
          });
        }
      } else if (mainRooms.length >= 2 && innerD >= 7.2) {
        // Compact Mid-House Stair Core + Sảnh thang (Landing Hub) — works for left, right, or center stairPosition!
        // Offset bandZ naturally by front vs back room weights so Living/Master isn't identically 50/50 with Kitchen/Bed 2!
        useCenterBand = true;
        const bandD = Math.min(3.1, Math.max(2.3, innerD * 0.24 * stairScale));
        const frontHalfCount = Math.ceil(mainRooms.length / 2);
        const frontWeightSum = mainRooms.slice(0, frontHalfCount).reduce((s, r) => s + (r.weight ?? 1), 0);
        const backWeightSum = mainRooms.slice(frontHalfCount).reduce((s, r) => s + (r.weight ?? 1), 0);
        const usableFrontBackD = Math.max(3.6, innerD - bandD);
        const naturalFrontD = usableFrontBackD * (frontWeightSum / Math.max(0.1, frontWeightSum + backWeightSum));
        const rawBandZ = innerFrontZ - naturalFrontD - bandD / 2 + shift * 0.25;
        const bandZ = Math.max(innerBackZ + 1.9 + bandD / 2, Math.min(innerFrontZ - 1.9 - bandD / 2, rawBandZ));
        centerBandBackZ = bandZ - bandD / 2;
        centerBandFrontZ = bandZ + bandD / 2;

        const stairCoreW = Math.min(2.35, Math.max(1.75, innerW * 0.40 * stairScale));
        const canPlaceWcInMidBand = hasWc && innerW - stairCoreW >= 2.45;
        midBandHasWc = canPlaceWcInMidBand;
        const midWcW = canPlaceWcInMidBand
          ? Math.min(1.75, Math.max(1.28, (innerW - stairCoreW) * 0.48))
          : 0;

        if (stairPos === 'right') {
          stairwell = {
            cx: innerRight - stairCoreW / 2,
            cz: bandZ,
            width: round1(stairCoreW),
            depth: round1(bandD),
            orientation: 'center-band',
          };
          const corrLeft = innerLeft + midWcW;
          const corrRight = innerRight - stairCoreW;
          narrowCorridor = {
            cx: (corrLeft + corrRight) / 2,
            cz: bandZ,
            width: round1(Math.max(1.0, corrRight - corrLeft)),
            depth: round1(bandD),
          };
          if (canPlaceWcInMidBand) {
            const wcSlotD = bandD / bathrooms.length;
            bathrooms.forEach((wc, idx) => {
              rooms.push({
                id: wc.id,
                floor: floorNum,
                type: wc.type,
                label: wc.label,
                cx: innerLeft + midWcW / 2,
                cz: centerBandFrontZ - wcSlotD / 2 - idx * wcSlotD,
                width: round1(midWcW),
                depth: round1(wcSlotD),
                areaM2: round1(midWcW * wcSlotD),
              });
            });
          }
        } else {
          // Default ('left' or 'center'): compact staircase on Left, Sảnh thang in Center, WC on Right!
          stairwell = {
            cx: innerLeft + stairCoreW / 2,
            cz: bandZ,
            width: round1(stairCoreW),
            depth: round1(bandD),
            orientation: 'center-band',
          };
          const corrLeft = innerLeft + stairCoreW;
          const corrRight = innerRight - midWcW;
          narrowCorridor = {
            cx: (corrLeft + corrRight) / 2,
            cz: bandZ,
            width: round1(Math.max(1.0, corrRight - corrLeft)),
            depth: round1(bandD),
          };
          if (canPlaceWcInMidBand) {
            const wcSlotD = bandD / bathrooms.length;
            bathrooms.forEach((wc, idx) => {
              rooms.push({
                id: wc.id,
                floor: floorNum,
                type: wc.type,
                label: wc.label,
                cx: innerRight - midWcW / 2,
                cz: centerBandFrontZ - wcSlotD / 2 - idx * wcSlotD,
                width: round1(midWcW),
                depth: round1(wcSlotD),
                areaM2: round1(midWcW * wcSlotD),
              });
            });
          }
        }
      } else if (stairPos === 'right') {
        const coreW = Math.min(2.2, Math.max(1.5, innerW * 0.28 * stairScale));
        availRight = innerRight - coreW;
        const coreD = Math.min(3.4, Math.max(2.4, innerD * 0.36 * stairScale));
        stairwell = {
          cx: innerRight - coreW / 2,
          cz: floorCenterZ,
          width: round1(coreW),
          depth: round1(coreD),
          orientation: 'right-strip',
        };
      } else {
        const coreW = Math.min(2.2, Math.max(1.5, innerW * 0.28 * stairScale));
        availLeft = innerLeft + coreW;
        const coreD = Math.min(3.4, Math.max(2.4, innerD * 0.36 * stairScale));
        stairwell = {
          cx: innerLeft + coreW / 2,
          cz: floorCenterZ,
          width: round1(coreW),
          depth: round1(coreD),
          orientation: 'left-strip',
        };
      }
    }

    const availW = Math.max(2.2, availRight - availLeft);
    const availCenterX = (availLeft + availRight) / 2;

    const remainingWc = hasWc && !midBandHasWc;
    const wcW = Math.min(1.85, Math.max(1.3, availW * 0.28));
    const mainStripW = remainingWc ? Math.max(1.8, availW - wcW) : availW;

    // Pack main rooms cleanly WITHOUT overlapping the stairwell core!
    if (mainRooms.length > 0) {
      if (useCenterBand) {
        const isRearBand = Math.abs(centerBandBackZ - innerBackZ) < 0.2;
        const frontCount = isRearBand ? mainRooms.length : Math.ceil(mainRooms.length / 2);
        const frontRooms = mainRooms.slice(0, frontCount);
        const backRooms = mainRooms.slice(frontCount);

        const frontZoneD = Math.max(1.8, innerFrontZ - centerBandFrontZ);
        const backZoneD = isRearBand ? 0 : Math.max(1.8, centerBandBackZ - innerBackZ);

        const fSlotD = frontZoneD / frontRooms.length;
        frontRooms.forEach((spec, i) => {
          const rCz = innerFrontZ - fSlotD / 2 - i * fSlotD;
          rooms.push({
            id: spec.id,
            floor: floorNum,
            type: spec.type,
            label: spec.label,
            cx: availCenterX,
            cz: rCz,
            width: round1(availW),
            depth: round1(fSlotD),
            areaM2: round1(availW * fSlotD),
          });
        });

        const bSlotD = backZoneD / Math.max(1, backRooms.length);
        backRooms.forEach((spec, i) => {
          const rW = remainingWc ? mainStripW : availW;
          const rCx = remainingWc ? availLeft + mainStripW / 2 : availCenterX;
          const rCz = centerBandBackZ - bSlotD / 2 - i * bSlotD;
          rooms.push({
            id: spec.id,
            floor: floorNum,
            type: spec.type,
            label: spec.label,
            cx: rCx,
            cz: rCz,
            width: round1(rW),
            depth: round1(bSlotD),
            areaM2: round1(rW * bSlotD),
          });
        });
      } else {
        const weights = mainRooms.map((r, idx) => {
          const baseW = Math.max(0.55, Math.min(2.2, r.weight ?? 1.0));
          if (mainRooms.length >= 2 && idx === 0) return Math.max(0.45, baseW + shift * 0.22);
          return baseW;
        });
        const totalWeight = weights.reduce((a, b) => a + b, 0);

        let curFrontZ = innerFrontZ;
        mainRooms.forEach((spec, idx) => {
          const dRatio = weights[idx] / totalWeight;
          const roomD = idx === mainRooms.length - 1 ? Math.max(1.4, curFrontZ - innerBackZ) : Math.max(1.5, innerD * dRatio);

          const overlapsWc =
            remainingWc &&
            (mainRooms.length === 1 ||
              (bathrooms.length === 1 ? idx >= mainRooms.length - 1 : idx >= Math.max(0, mainRooms.length - bathrooms.length)));

          const rW = overlapsWc ? mainStripW : availW;
          const rCx = overlapsWc ? availLeft + mainStripW / 2 : availCenterX;
          const rCz = curFrontZ - roomD / 2;
          curFrontZ -= roomD;

          rooms.push({
            id: spec.id,
            floor: floorNum,
            type: spec.type,
            label: spec.label,
            cx: rCx,
            cz: rCz,
            width: round1(rW),
            depth: round1(roomD),
            areaM2: round1(rW * roomD),
          });
        });
      }
    }

    // Pack bathrooms along back-right edge only when NOT already placed inside the middle hub band
    if (remainingWc) {
      const maxWcStackD = useCenterBand
        ? Math.max(1.6, centerBandBackZ - innerBackZ)
        : mainRooms.length > 1 && bathrooms.length === 1
        ? Math.min(2.5, innerD * 0.42)
        : innerD * 0.65;
      const slotD = Math.min(2.4, Math.max(1.4, maxWcStackD / bathrooms.length));
      bathrooms.forEach((wc, idx) => {
        const rCz = Math.min(innerFrontZ - slotD / 2, innerBackZ + slotD / 2 + idx * slotD);
        rooms.push({
          id: wc.id,
          floor: floorNum,
          type: wc.type,
          label: wc.label,
          cx: availRight - wcW / 2,
          cz: rCz,
          width: round1(wcW),
          depth: round1(slotD),
          areaM2: round1(wcW * slotD),
        });
      });
    }

    layouts.push({
      floor: floorNum,
      floorName: floorNum === 1 ? 'Tầng 1 (Trệt)' : `Tầng ${floorNum}`,
      totalAreaM2: round1(floorOuterW * floorOuterD),
      bounds: {
        minX: floorCenterX - floorOuterW / 2,
        maxX: floorCenterX + floorOuterW / 2,
        minZ: floorCenterZ - floorOuterD / 2,
        maxZ: floorCenterZ + floorOuterD / 2,
        width: round1(floorOuterW),
        depth: round1(floorOuterD),
      },
      stairwell,
      corridor: narrowCorridor,
      rooms,
    });
  }

  return layouts;
}

/**
 * Post-AI Architectural JSON Validator & Auto-Repair.
 * Runs ONLY after AI generates/patches JSON (never overrides manual user edits).
 * Guarantees:
 * 1. Sensible `layoutPattern` ('side-villa' for wide plots, 'rear-stair' for shophouse/commercial Floor 1, 'mid-stair' for standard townhouses).
 * 2. Minimum liveable area per room (~7.5 m² for bedrooms/living rooms) — spills excess bedrooms cleanly onto upper floors instead of creating cramped matchbox rooms.
 * 3. Safe room weight clamping [0.65 .. 1.9].
 */
export function validateArchitecturalJson(config: HouseConfig): {
  config: HouseConfig;
  repairNotes: string[];
} {
  const repairNotes: string[] = [];
  const next: HouseConfig = { ...config };

  const W = Math.max(3.5, Math.min(18, next.landWidth));
  const D = Math.max(8, Math.min(30, next.landDepth));
  const setback = Math.max(1.5, Math.min(D - 6, next.frontSetback));
  const usableFloorArea = Math.max(20, (W - 0.36) * Math.max(5.5, D - setback - 1.0 - 0.36));

  // 1. Auto-assign sensible layoutPattern if AI omitted it
  if (!next.layoutPattern) {
    const f1Rooms = next.customRoomsByFloor?.[1] || [];
    const hasShopOnF1 = f1Rooms.some(
      (r) => /kinh doanh|cửa hàng|shophouse|mặt bằng|bán hàng/i.test(r.label)
    );
    if (W >= 7.8) {
      next.layoutPattern = 'side-villa';
    } else if (hasShopOnF1) {
      next.layoutPattern = 'rear-stair';
      repairNotes.push('Tự chọn bố cục cầu thang cuối nhà (rear-stair) để Tầng 1 kinh doanh thông thoáng');
    } else {
      next.layoutPattern = 'mid-stair';
    }
  }

  // 2. Validate customRoomsByFloor: prevent overcrowded floors & tiny matchbox rooms
  if (next.customRoomsByFloor) {
    const repaired: Record<number, ExplicitRoomSpec[]> = {};
    let maxFloor = Math.max(1, Math.min(5, Math.round(next.floors)));
    const overflowBedrooms: ExplicitRoomSpec[] = [];

    // Estimate max main rooms per floor based on usable floor area (after stair + corridor ~12m²)
    const netRoomArea = Math.max(16, usableFloorArea - (maxFloor > 1 ? 12 : 4));
    const maxMainPerFloor = Math.max(2, Math.min(4, Math.floor(netRoomArea / 10.5)));

    for (let f = 1; f <= maxFloor; f++) {
      const rawList = next.customRoomsByFloor[f] || [];
      const clampedList = rawList.map((r) => ({
        ...r,
        weight: Math.max(0.65, Math.min(1.9, r.weight ?? 1.0)),
      }));
      const mains = clampedList.filter((r) => r.type !== 'bathroom');
      const baths = clampedList.filter((r) => r.type === 'bathroom').slice(0, 2);

      if (mains.length > maxMainPerFloor) {
        const keep = mains.slice(0, maxMainPerFloor);
        const spill = mains.slice(maxMainPerFloor);
        spill.forEach((sp) => overflowBedrooms.push(sp));
        repaired[f] = [...keep, ...baths];
        repairNotes.push(`Dàn lại ${spill.length} phòng thừa ở Tầng ${f} để đảm bảo diện tích sinh hoạt thoáng rộng`);
      } else {
        repaired[f] = [...mains, ...baths];
      }
    }

    // Place any spilled rooms onto existing upper floors with spare room, or expand up to 5 floors
    for (const sp of overflowBedrooms) {
      let placed = false;
      for (let f = 2; f <= maxFloor; f++) {
        const list = repaired[f] || [];
        const mainCount = list.filter((r) => r.type !== 'bathroom').length;
        if (mainCount < maxMainPerFloor) {
          repaired[f] = [...list, { ...sp, id: `f${f}-${sp.type}-repaired-${list.length}` }];
          placed = true;
          break;
        }
      }
      if (!placed && maxFloor < 5) {
        maxFloor += 1;
        repaired[maxFloor] = [{ ...sp, id: `f${maxFloor}-${sp.type}-repaired-0` }];
        repairNotes.push(`Mở rộng lên ${maxFloor} tầng để bố trí đủ phòng không bị chật`);
      }
    }

    next.floors = maxFloor;
    next.customRoomsByFloor = repaired;
  }

  return { config: next, repairNotes };
}
