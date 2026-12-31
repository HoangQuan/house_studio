import {
  ExplicitRoomSpec,
  FloorDoor,
  FloorGraphValidation,
  FloorLayout,
  FloorWallOverride,
  FloorWindow,
  HouseConfig,
  RoomAction,
  RoomRect,
} from '../types/house';
import { computeAuxiliaryFloorLayouts, tryBuildParametricFloorLayouts } from './layoutEngine';
import { shouldUseSolverV2ForConfig, solveIrregularConfigV2, v2ResultToFloorLayouts } from './solverV2/adapterV2';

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
export function recommendedFloorsForBedrooms(
  bedrooms: number,
  currentFloors: number,
  landDepth: number,
  landWidth = 6
): number {
  const maxGroundBed = landDepth >= 13 || (landWidth >= 8 && landDepth >= 11) ? 1 : 0;
  const perUpper = landDepth >= 18 || (landWidth >= 8 && landDepth >= 14) ? 3 : 2;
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
      const isNarrow = config.landWidth < 7.5;
      list.push({ id: 'f1-living', type: 'living', label: 'Phòng khách', weight: isNarrow ? 0.95 : 1.2 });
      list.push({ id: 'f1-kitchen', type: 'kitchen', label: 'Bếp & Phòng ăn', weight: isNarrow ? 1.12 : 1.0 });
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
  // Seed from actual Parametric Engine v2 floor when available so room IDs (`f1-storage`, `f1-wc`, `f1-bed-1`...)
  // match 100% of the yellow 3D/2D resize handles!
  const paramLayouts = tryBuildParametricFloorLayouts({ ...config, customRoomsByFloor: undefined });
  const paramFloor = paramLayouts?.find((fl) => fl.floor === floorNum);
  if (paramFloor && paramFloor.rooms.length > 0) {
    return paramFloor.rooms
      .filter((r) => r.type !== 'skylight')
      .map((r) => ({ id: r.id, type: r.type, label: r.label, weight: 1.0 }));
  }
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
  // Seed untouched floors from the live Parametric Engine v2 layout so surgical per-floor edits
  // preserve exact existing rooms (Ban công sau, Phòng thờ, WC...) on that floor!
  const liveParametric = tryBuildParametricFloorLayouts({ ...config, customRoomsByFloor: undefined });
  const byFloor: Record<number, ExplicitRoomSpec[]> = {};
  const modifiedFloors = new Set<number>();
  for (let f = 1; f <= 5; f++) {
    if (config.customRoomsByFloor?.[f] && config.customRoomsByFloor[f].length > 0) {
      byFloor[f] = config.customRoomsByFloor[f].map((r) => ({ ...r }));
    } else {
      const pFloor = liveParametric?.find((fl) => fl.floor === f);
      if (pFloor && pFloor.rooms.length > 0) {
        // Filter out tiny technical lightwell shafts (< 2.5m²) so they never get promoted into 8m² rooms when adding a room!
        const meaningfulRooms = pFloor.rooms.filter(
          (rm) => !(rm.type === 'skylight' && rm.areaM2 < 2.5)
        );
        byFloor[f] = meaningfulRooms.map((rm) => ({
          id: rm.id,
          type: rm.type,
          label: rm.label,
          weight: Math.max(0.55, Math.min(2.2, Math.round((rm.areaM2 / 14) * 100) / 100 || 1.0)),
        }));
      } else {
        byFloor[f] = (defaults[f] || []).map((r) => ({ ...r }));
      }
    }
  }

  const isMezFloor = (fl: unknown): boolean =>
    fl === 1.5 || String(fl ?? '').trim() === '1.5' || /lửng|lung|mezz/i.test(String(fl ?? ''));
  const hasAnyMezAction = actions.some((a) => isMezFloor((a as { floor?: unknown }).floor));
  let nextHasMezzanine = Boolean(config.hasMezzanine || hasAnyMezAction);

  // Also seed Mezzanine Floor (floor = 1.5) when hasMezzanine is enabled (or requested by an action) so users can add/remove/resize rooms on Tầng lửng!
  if (nextHasMezzanine) {
    if (config.customRoomsByFloor?.[1.5] && config.customRoomsByFloor[1.5].length > 0) {
      byFloor[1.5] = config.customRoomsByFloor[1.5].map((r) => ({ ...r }));
    } else {
      const auxMez = computeAuxiliaryFloorLayouts({ ...config, hasMezzanine: true, customRoomsByFloor: undefined }).mezzanine;
      const mezRooms = (auxMez?.rooms || []).filter(
        (rm) => rm.type !== 'skylight' && !/thông tầng/i.test(rm.label)
      );
      byFloor[1.5] =
        mezRooms.length > 0
          ? mezRooms.map((rm) => ({
              id: rm.id,
              type: rm.type,
              label: rm.label,
              weight: Math.max(0.55, Math.min(2.2, Math.round((rm.areaM2 / 14) * 100) / 100 || 1.0)),
            }))
          : [{ id: 'fm-family', type: 'study', label: 'Phòng khách lửng / Sinh hoạt', weight: 1.2 }];
    }
  }

  const appliedNotes: string[] = [];

  for (const act of actions) {
    if (act.action === 'add') {
      const isMez = isMezFloor(act.floor);
      const targetFloor = isMez ? 1.5 : Math.max(1, Math.min(5, Math.round(Number(act.floor) || 1)));
      if (!isMez && targetFloor > nextFloors) {
        nextFloors = targetFloor;
        appliedNotes.push(`Mở rộng lên ${nextFloors} tầng`);
      }
      const list = byFloor[targetFloor] || [];
      // Prevent duplicating singleton rooms (Phòng thờ, Phòng khách, Bếp) on the same floor!
      if (
        (act.type === 'altar' || act.type === 'living' || act.type === 'kitchen') &&
        list.some((r) => r.type === act.type)
      ) {
        appliedNotes.push(
          `${isMez ? 'Tầng lửng' : `Tầng ${targetFloor}`} đã có sẵn "${act.label || act.type}" (không nhân đôi phòng)`
        );
        continue;
      }
      const maxRooms = isMez ? 4 : 6;
      if (list.length >= maxRooms) {
        appliedNotes.push(
          `${isMez ? 'Tầng lửng' : `Tầng ${targetFloor}`} đã đủ ${maxRooms} phòng (giới hạn diện tích tối thiểu)`
        );
        continue;
      }
      const newRoom: ExplicitRoomSpec = {
        id: `${isMez ? 'fm' : `f${targetFloor}`}-${act.type}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: act.type,
        label: act.label || (act.type === 'hallway' ? 'Hành lang / Sảnh' : 'Phòng mới'),
        weight: Math.max(0.55, Math.min(2.2, act.weight ?? (act.type === 'hallway' ? 0.65 : 1.0))),
      };
      // Smart trade-off: when adding a primary room (bedroom/altar/study) to a full floor that has a low-priority "Kho gia đình" (storage),
      // replace the storage closet so the requested room stays on the target floor with generous width and unobstructed stairs!
      const isPrimaryNewRoom =
        act.type === 'bedroom' || act.type === 'altar' || act.type === 'study' || act.type === 'kids';
      const storageIdx =
        !isMez && isPrimaryNewRoom && list.filter((r) => r.type !== 'bathroom').length >= 4
          ? list.findIndex((r) => r.type === 'storage')
          : -1;
      if (storageIdx >= 0) {
        const replacedName = list[storageIdx].label;
        const nextList = [...list];
        nextList[storageIdx] = newRoom;
        byFloor[targetFloor] = nextList;
        modifiedFloors.add(targetFloor);
        appliedNotes.push(
          `Thay "${replacedName}" bằng "${newRoom.label}" trên Tầng ${targetFloor} để giữ phòng rộng & cầu thang thông thoáng`
        );
      } else {
        byFloor[targetFloor] = [...list, newRoom];
        modifiedFloors.add(targetFloor);
        appliedNotes.push(`Thêm "${newRoom.label}" vào ${isMez ? 'Tầng lửng' : `Tầng ${targetFloor}`}`);
      }
    } else if (act.action === 'remove') {
      const matchKey = (act.labelMatch || '').toLowerCase();
      const floorsToSearch = act.floor
        ? [act.floor]
        : [1, ...(config.hasMezzanine ? [1.5] : []), 2, 3, 4, 5].filter((f) => f <= nextFloors || f === 1.5);
      for (const fl of floorsToSearch) {
        const idx = (byFloor[fl] || []).findIndex(
          (r) => r.label.toLowerCase().includes(matchKey) || r.type.toLowerCase() === matchKey
        );
        if (idx >= 0 && byFloor[fl].length > 1) {
          const removed = byFloor[fl][idx];
          byFloor[fl] = byFloor[fl].filter((_, i) => i !== idx);
          modifiedFloors.add(fl);
          appliedNotes.push(`Xóa "${removed.label}" khỏi ${fl === 1.5 ? 'Tầng lửng' : `Tầng ${fl}`}`);
          break;
        }
      }
    } else if (act.action === 'resize') {
      const matchKey = (act.labelMatch || '').toLowerCase();
      const floorsToSearch = act.floor
        ? [act.floor]
        : [1, ...(config.hasMezzanine ? [1.5] : []), 2, 3, 4, 5].filter((f) => f <= nextFloors || f === 1.5);
      const clampedW = Math.max(0.55, Math.min(2.2, act.weight || 1.2));
      for (const fl of floorsToSearch) {
        const idx = (byFloor[fl] || []).findIndex(
          (r) => r.label.toLowerCase().includes(matchKey) || r.type.toLowerCase() === matchKey
        );
        if (idx >= 0) {
          byFloor[fl][idx] = { ...byFloor[fl][idx], weight: clampedW };
          modifiedFloors.add(fl);
          appliedNotes.push(`Điều chỉnh kích thước "${byFloor[fl][idx].label}" (${fl === 1.5 ? 'Tầng lửng' : `Tầng ${fl}`})`);
          break;
        }
      }
    } else if (act.action === 'rename') {
      const matchKey = (act.labelMatch || '').trim().toLowerCase();
      const floorsToSearch = act.floor
        ? [act.floor]
        : [1, ...(config.hasMezzanine ? [1.5] : []), 2, 3, 4, 5].filter((f) => f <= nextFloors || f === 1.5);
      for (const fl of floorsToSearch) {
        const list = byFloor[fl] || [];
        let idx = list.findIndex((r) => r.label.trim().toLowerCase() === matchKey || r.id.toLowerCase() === matchKey);
        if (idx < 0) {
          idx = list.findIndex(
            (r) => r.label.toLowerCase().includes(matchKey) || r.type.toLowerCase() === matchKey
          );
        }
        if (idx >= 0) {
          const prevLabel = list[idx].label;
          list[idx] = {
            ...list[idx],
            label: act.newLabel.trim() || prevLabel,
            type: act.newType || list[idx].type,
          };
          byFloor[fl] = [...list];
          modifiedFloors.add(fl);
          appliedNotes.push(
            `Đổi "${prevLabel}" → "${list[idx].label}" (${fl === 1.5 ? 'Tầng lửng' : `Tầng ${fl}`})`
          );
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
          modifiedFloors.add(fl);
          appliedNotes.push(`Đổi vị trí "${list[idxB].label}" ↔ "${list[idxA].label}" (Tầng ${fl})`);
          break;
        }
      }
    } else if (act.action === 'attach_ensuite') {
      const wcKey = (act.wcMatch || 'wc').toLowerCase();
      const parentKey = (act.parentMatch || 'master').toLowerCase();
      const floorsToSearch = act.floor ? [act.floor] : [2, 3, 4, 5, 1].filter((f) => f <= nextFloors);
      for (const fl of floorsToSearch) {
        const list = byFloor[fl] || [];
        const parentRoom =
          list.find((r) => r.type === 'bedroom' && r.label.toLowerCase().includes(parentKey)) ||
          list.find((r) => r.type === 'bedroom');
        const wcRoom =
          list.find((r) => r.type === 'bathroom' && r.label.toLowerCase().includes(wcKey)) ||
          list.find((r) => r.type === 'bathroom');
        if (parentRoom && wcRoom) {
          byFloor[fl] = list.map((r) =>
            r.id === wcRoom.id ? { ...r, ensuiteParentId: parentRoom.id } : r
          );
          modifiedFloors.add(fl);
          appliedNotes.push(`Gắn "${wcRoom.label}" khép kín cạnh "${parentRoom.label}" (Tầng ${fl})`);
          break;
        }
      }
    } else if (act.action === 'set_floor_rooms' && Array.isArray(act.rooms) && act.rooms.length > 0) {
      const isMez = isMezFloor(act.floor);
      const targetFloor = isMez ? 1.5 : Math.max(1, Math.min(5, Math.round(Number(act.floor) || 1)));
      if (!isMez && targetFloor > nextFloors) {
        nextFloors = targetFloor;
      }
      const maxRooms = isMez ? 4 : 6;
      // Deduplicate singleton room types (altar/living/kitchen) within set_floor_rooms so AI can never double Phòng thờ!
      const seenSingletons = new Set<string>();
      const dedupedRooms = act.rooms.filter((rm) => {
        if (rm.type === 'altar' || rm.type === 'living' || rm.type === 'kitchen') {
          if (seenSingletons.has(rm.type)) return false;
          seenSingletons.add(rm.type);
        }
        return true;
      });
      const mapped = dedupedRooms.slice(0, maxRooms).map((rm, idx) => ({
        id: `${isMez ? 'fm' : `f${targetFloor}`}-${rm.type}-${idx}-${Date.now()}`,
        type: rm.type,
        label: rm.label || 'Phòng',
        weight: Math.max(0.55, Math.min(2.2, rm.weight ?? 1.0)),
        _ensuiteParentMatch: rm.ensuiteParentMatch,
      }));
      byFloor[targetFloor] = mapped.map(({ _ensuiteParentMatch, ...spec }) => {
        if (spec.type === 'bathroom' && _ensuiteParentMatch) {
          const pKey = _ensuiteParentMatch.toLowerCase();
          const parent =
            mapped.find((m) => m.type === 'bedroom' && m.label.toLowerCase().includes(pKey)) ||
            mapped.find((m) => m.type === 'bedroom');
          if (parent) {
            return { ...spec, ensuiteParentId: parent.id };
          }
        }
        return spec;
      });
      modifiedFloors.add(targetFloor);
      appliedNotes.push(
        `Sắp xếp lại ${isMez ? 'Tầng lửng' : `Tầng ${targetFloor}`}: ${byFloor[targetFloor].map((r) => r.label).join(' → ')}`
      );
    }
  }

  // SURGICAL PER-FLOOR STORAGE: ONLY store customRoomsByFloor for floors that were actually modified
  // (or previously customized), so untouched floors keep 100% of their Parametric Engine v2 layout!
  const finalCustom: Record<number, ExplicitRoomSpec[]> = {};
  let totalBeds = 0;
  let totalBaths = 0;
  for (let f = 1; f <= nextFloors; f++) {
    const isCustomizedFloor =
      modifiedFloors.has(f) || Boolean(config.customRoomsByFloor?.[f] && config.customRoomsByFloor[f].length > 0);
    const activeRooms =
      byFloor[f] && byFloor[f].length > 0
        ? byFloor[f]
        : [{ id: `f${f}-open`, type: 'altar' as ExplicitRoomSpec['type'], label: 'Không gian đa năng', weight: 1 }];
    if (isCustomizedFloor) {
      finalCustom[f] = activeRooms;
    }
    activeRooms.forEach((r) => {
      if (r.type === 'bedroom') totalBeds++;
      if (r.type === 'bathroom') totalBaths++;
    });
  }
  if (
    nextHasMezzanine &&
    (modifiedFloors.has(1.5) || Boolean(config.customRoomsByFloor?.[1.5] && config.customRoomsByFloor[1.5].length > 0))
  ) {
    finalCustom[1.5] =
      byFloor[1.5] && byFloor[1.5].length > 0
        ? byFloor[1.5]
        : [{ id: 'fm-open', type: 'study', label: 'Phòng khách lửng / Sinh hoạt', weight: 1.2 }];
  }

  return {
    nextConfig: {
      ...config,
      floors: nextFloors,
      hasMezzanine: nextHasMezzanine,
      // Keep base bedrooms/bathrooms program intact when using per-floor customRoomsByFloor
      // so untouched Parametric Engine v2 floors (e.g. Floor 3) NEVER spontaneously spawn extra rooms!
      bedrooms: Object.keys(finalCustom).length > 0 ? config.bedrooms : Math.max(1, totalBeds),
      bathrooms: Object.keys(finalCustom).length > 0 ? config.bathrooms : Math.max(1, totalBaths),
      customRoomsByFloor: Object.keys(finalCustom).length > 0 ? finalCustom : undefined,
    },
    appliedNotes,
  };
}

/**
 * Generates exact architectural doors (Main entrance, interior doors onto Corridor/Living, open arches)
 * and exterior windows / ventilation louvers for a computed floor layout, then validates connectivity via BFS!
 */
export interface TumEnclosureBounds {
  isTumTopFloor: boolean;
  isFullyOpen: boolean;
  tumPos: 'rear' | 'center' | 'corner-l' | 'stair-only';
  /** Closed Tum footprint rectangle(s) in world meters (strictly aligned with stairwell & closed rooms so NO wall ever slices the staircase!). */
  closedRects: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
  /** Overall closed Tum envelope */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** True if any Tum front/back/side wall would cut across the interior of the stairwell */
  wallCutsStairwell: boolean;
}

/**
 * Single-Source-of-Truth Tum enclosure geometry shared by 2D windows, 3D Tum walls/roof, and Validator!
 * Guarantees that the closed Tum front/back/side walls ALWAYS align cleanly around the real stairwell
 * and closed Tum rooms (NEVER slicing halfway through the two flights of stairs or through an open side garden!).
 */
export function computeTumEnclosureBounds(
  config: HouseConfig,
  floorNum: number,
  bounds: FloorLayout['bounds'],
  rooms: RoomRect[],
  corridor: FloorLayout['corridor'],
  stairwell: FloorLayout['stairwell'],
  options?: { tumPosOverride?: string; tumRoofKindOverride?: string; tumDepthRatioOverride?: number }
): TumEnclosureBounds {
  const isTumTopFloor = config.roofType === 'tum-terrace' && config.floors >= 2 && floorNum === config.floors;
  const style = config.tumStyle || 'rear-open';
  const rawPos =
    options?.tumPosOverride ||
    (style === 'open-stairbox'
      ? 'stair-only'
      : style === 'corner-l'
      ? 'corner-l'
      : style === 'center-split'
      ? 'center'
      : 'rear');
  const tumPos: TumEnclosureBounds['tumPos'] =
    rawPos === 'center' || rawPos === 'corner-l' || rawPos === 'stair-only' ? rawPos : 'rear';
  const roofKind = options?.tumRoofKindOverride || (style === 'open-stairbox' ? 'none' : 'flat');
  const isFullyOpen = isTumTopFloor && roofKind === 'none';

  const fLeftX = bounds.minX;
  const fRightX = bounds.maxX;
  const fBackZ = bounds.minZ;
  const fFrontZ = bounds.maxZ;
  const fW = Math.max(2.0, fRightX - fLeftX);
  const fD = Math.max(3.0, fFrontZ - fBackZ);
  const fCz = (fBackZ + fFrontZ) / 2;

  if (!isTumTopFloor || isFullyOpen) {
    return {
      isTumTopFloor,
      isFullyOpen,
      tumPos,
      closedRects: [],
      minX: fLeftX,
      maxX: fRightX,
      minZ: fBackZ,
      maxZ: fBackZ,
      wallCutsStairwell: false,
    };
  }

  const isOpenRoom = (r: RoomRect) =>
    r.type === 'balcony' ||
    r.type === 'skylight' ||
    /sân thượng|sân phơi|sân vườn|ban công|lô gia|logia|không gian mở|mặt thoáng/i.test(r.label);
  const closedRooms = rooms.filter((r) => !isOpenRoom(r));
  const openSideGardens = rooms.filter(
    (r) =>
      isOpenRoom(r) &&
      /sân vườn bên|ban công bên/i.test(r.label) &&
      r.cz + r.depth / 2 < fFrontZ - 0.8
  );

  const defaultRatio = options?.tumDepthRatioOverride ?? (tumPos === 'stair-only' ? 0.24 : 0.38);
  const baseDepth = Math.max(2.2, Math.min(5.2, fD * defaultRatio));
  const swMinX = stairwell ? stairwell.cx - stairwell.width / 2 : fLeftX;
  const swMaxX = stairwell ? stairwell.cx + stairwell.width / 2 : fRightX;
  const swMinZ = stairwell ? stairwell.cz - stairwell.depth / 2 : fBackZ;
  const swMaxZ = stairwell ? stairwell.cz + stairwell.depth / 2 : fBackZ + baseDepth;

  let minX = tumPos === 'corner-l' || tumPos === 'stair-only' ? fRightX - Math.max(2.6, fW * (tumPos === 'stair-only' ? 0.42 : 0.56)) : fLeftX;
  let maxX = fRightX;
  let minZ = tumPos === 'center' ? fCz - baseDepth / 2 : fBackZ;
  let maxZ = minZ + baseDepth;

  // CRITICAL ARCHITECTURAL RULE: Align closed Tum walls cleanly AROUND the stairwell so NO wall EVER cuts between two stair flights!
  if (stairwell) {
    if (tumPos === 'rear' || tumPos === 'corner-l') {
      const closedRoomMaxZ = closedRooms.reduce((m, r) => Math.max(m, r.cz + r.depth / 2), fBackZ + 2.0);
      const neededMaxZ = Math.max(closedRoomMaxZ, swMaxZ + 0.08);
      maxZ = Math.min(fFrontZ - 1.4, Math.max(minZ + 2.0, neededMaxZ));
      if (tumPos === 'corner-l' && minX > swMinX + 0.15 && minX < swMaxX - 0.15) {
        minX = Math.max(fLeftX, swMinX - 0.15);
      }
    } else if (tumPos === 'center') {
      if (minZ > swMinZ + 0.12 && minZ < swMaxZ - 0.12) minZ = Math.max(fBackZ + 1.0, swMinZ - 0.08);
      if (maxZ > swMinZ + 0.12 && maxZ < swMaxZ - 0.12) maxZ = Math.min(fFrontZ - 1.2, swMaxZ + 0.08);
    }
  }

  // Build exact closed rectangle(s): if an open side garden (`Sân vườn bên`) shares the stairwell band,
  // keep the rear closed room full-width and step the stairwell+corridor Tum box cleanly around the open side garden!
  const closedRects: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  if (tumPos === 'rear' && openSideGardens.length > 0 && stairwell) {
    const sg = openSideGardens[0];
    const sgMinZ = sg.cz - sg.depth / 2;
    const sgMaxX = sg.cx + sg.width / 2;
    const sgMinX = sg.cx - sg.width / 2;
    if (sgMinZ - minZ >= 1.2) {
      closedRects.push({ minX, maxX, minZ, maxZ: sgMinZ });
    }
    const corrMinX = corridor ? corridor.cx - corridor.width / 2 : swMinX;
    const corrMaxX = corridor ? corridor.cx + corridor.width / 2 : swMaxX;
    const boxMinX = sg.cx < stairwell.cx ? Math.max(minX, Math.min(corrMinX, swMinX, sgMaxX)) : minX;
    const boxMaxX = sg.cx > stairwell.cx ? Math.min(maxX, Math.max(corrMaxX, swMaxX, sgMinX)) : maxX;
    if (boxMaxX - boxMinX >= 1.5 && maxZ - sgMinZ >= 1.5) {
      closedRects.push({ minX: boxMinX, maxX: boxMaxX, minZ: sgMinZ, maxZ });
    }
  }
  if (closedRects.length === 0) {
    closedRects.push({ minX, maxX, minZ, maxZ });
  }

  // Verify zero Tum wall cuts through stairwell interior!
  const wallCutsStairwell = Boolean(
    stairwell &&
      closedRects.some((r) => {
        const zOverlap = Math.min(r.maxZ, swMaxZ) - Math.max(r.minZ, swMinZ) > 0.25;
        const xOverlap = Math.min(r.maxX, swMaxX) - Math.max(r.minX, swMinX) > 0.25;
        const frontCuts = xOverlap && r.maxZ > swMinZ + 0.22 && r.maxZ < swMaxZ - 0.22;
        const backCuts = xOverlap && r.minZ > swMinZ + 0.22 && r.minZ < swMaxZ - 0.22;
        const leftCuts = zOverlap && r.minX > swMinX + 0.22 && r.minX < swMaxX - 0.22;
        const rightCuts = zOverlap && r.maxX > swMinX + 0.22 && r.maxX < swMaxX - 0.22;
        return frontCuts || backCuts || leftCuts || rightCuts;
      })
  );

  return {
    isTumTopFloor,
    isFullyOpen,
    tumPos,
    closedRects,
    minX,
    maxX,
    minZ,
    maxZ,
    wallCutsStairwell,
  };
}

function buildFloorDoorsWindowsAndValidate(
  config: HouseConfig,
  floorNum: number,
  bounds: FloorLayout['bounds'],
  rooms: RoomRect[],
  corridor: FloorLayout['corridor'],
  stairwell: FloorLayout['stairwell']
): { doors: FloorDoor[]; windows: FloorWindow[]; graphValidation: FloorGraphValidation } {
  const doors: FloorDoor[] = [];
  const windows: FloorWindow[] = [];
  const wallT = 0.18;
  const innerLeft = bounds.minX + wallT;
  const innerRight = bounds.maxX - wallT;
  const innerBackZ = bounds.minZ + wallT;
  const innerFrontZ = bounds.maxZ - wallT;
  const eps = 0.36;

  // 1. MAIN ENTRANCE DOOR on Floor 1 Front Facade (Sân trước -> Phòng khách / phòng mặt tiền)
  if (floorNum === 1 && rooms.length > 0) {
    const frontTouching = rooms
      .filter((r) => Math.abs((r.cz + r.depth / 2) - innerFrontZ) < eps)
      .sort((a, b) => (a.type === 'living' ? -1 : b.type === 'living' ? 1 : b.areaM2 - a.areaM2));
    const entryRoom = frontTouching[0] || rooms[0];
    const mainW = Math.min(2.2, Math.max(1.2, entryRoom.width * 0.42));
    doors.push({
      id: `door-main-f1`,
      kind: 'main',
      fromId: 'front-yard',
      toId: entryRoom.id,
      axis: 'x',
      x: entryRoom.cx,
      z: bounds.maxZ,
      width: round1(mainW),
      swingDir: -1,
    });
  }

  // Helper to check overlap between 2 segments [a1, a2] and [b1, b2]
  const segOverlap = (a1: number, a2: number, b1: number, b2: number) => {
    const lo = Math.max(a1, b1);
    const hi = Math.min(a2, b2);
    return hi - lo > 0.45 ? { lo, hi, mid: (lo + hi) / 2, len: hi - lo } : null;
  };

  // Public / circulation zones that any private room is allowed to open onto
  const publicZones: Array<{ id: string; minX: number; maxX: number; minZ: number; maxZ: number; priority: number }> = [];
  if (corridor) {
    publicZones.push({
      id: 'corridor',
      minX: corridor.cx - corridor.width / 2,
      maxX: corridor.cx + corridor.width / 2,
      minZ: corridor.cz - corridor.depth / 2,
      maxZ: corridor.cz + corridor.depth / 2,
      priority: 1,
    });
  }
  rooms.forEach((r) => {
    if (r.type === 'hallway' || r.type === 'living' || r.type === 'altar' || r.type === 'kitchen') {
      publicZones.push({
        id: r.id,
        minX: r.cx - r.width / 2,
        maxX: r.cx + r.width / 2,
        minZ: r.cz - r.depth / 2,
        maxZ: r.cz + r.depth / 2,
        priority: r.type === 'hallway' ? 1 : r.type === 'living' ? 2 : 3,
      });
    }
  });
  publicZones.sort((a, b) => a.priority - b.priority);

  // Connect Living <-> Corridor (open arch) on Floor 1 if both exist and touch
  if (corridor) {
    rooms.forEach((r) => {
      if (r.type !== 'living' && r.type !== 'kitchen') return;
      const rMinX = r.cx - r.width / 2;
      const rMaxX = r.cx + r.width / 2;
      const rMinZ = r.cz - r.depth / 2;
      const rMaxZ = r.cz + r.depth / 2;
      const cMinX = corridor.cx - corridor.width / 2;
      const cMaxX = corridor.cx + corridor.width / 2;
      const cMinZ = corridor.cz - corridor.depth / 2;
      const cMaxZ = corridor.cz + corridor.depth / 2;

      if (Math.abs(rMinZ - cMaxZ) < eps || Math.abs(rMaxZ - cMinZ) < eps) {
        const ov = segOverlap(rMinX, rMaxX, cMinX, cMaxX);
        if (ov) {
          doors.push({
            id: `arch-${r.id}-corr`,
            kind: 'open-arch',
            fromId: 'corridor',
            toId: r.id,
            axis: 'x',
            x: ov.mid,
            z: Math.abs(rMinZ - cMaxZ) < eps ? rMinZ : rMaxZ,
            width: round1(Math.min(2.2, Math.max(1.0, ov.len * 0.7))),
            swingDir: 1,
          });
        }
      } else if (Math.abs(rMinX - cMaxX) < eps || Math.abs(rMaxX - cMinX) < eps) {
        const ov = segOverlap(rMinZ, rMaxZ, cMinZ, cMaxZ);
        if (ov) {
          doors.push({
            id: `arch-${r.id}-corr`,
            kind: 'open-arch',
            fromId: 'corridor',
            toId: r.id,
            axis: 'z',
            x: Math.abs(rMinX - cMaxX) < eps ? rMinX : rMaxX,
            z: ov.mid,
            width: round1(Math.min(1.8, Math.max(1.0, ov.len * 0.65))),
            swingDir: 1,
          });
        }
      }
    });
  }

  // Open connection between Living and Kitchen when they share a wall (never funnel kitchen through a single tiny door!)
  const livingRoom = rooms.find((r) => r.type === 'living');
  const kitchenRoom = rooms.find((r) => r.type === 'kitchen');
  if (livingRoom && kitchenRoom) {
    const lMinX = livingRoom.cx - livingRoom.width / 2;
    const lMaxX = livingRoom.cx + livingRoom.width / 2;
    const lMinZ = livingRoom.cz - livingRoom.depth / 2;
    const lMaxZ = livingRoom.cz + livingRoom.depth / 2;
    const kMinX = kitchenRoom.cx - kitchenRoom.width / 2;
    const kMaxX = kitchenRoom.cx + kitchenRoom.width / 2;
    const kMinZ = kitchenRoom.cz - kitchenRoom.depth / 2;
    const kMaxZ = kitchenRoom.cz + kitchenRoom.depth / 2;

    if (Math.abs(lMaxX - kMinX) < eps || Math.abs(lMinX - kMaxX) < eps) {
      const ov = segOverlap(lMinZ, lMaxZ, kMinZ, kMaxZ);
      if (ov) {
        doors.push({
          id: `arch-living-kitchen`,
          kind: 'open-arch',
          fromId: livingRoom.id,
          toId: kitchenRoom.id,
          axis: 'z',
          x: Math.abs(lMaxX - kMinX) < eps ? lMaxX : lMinX,
          z: ov.mid,
          width: round1(Math.min(2.4, Math.max(1.3, ov.len * 0.65))),
          swingDir: 1,
        });
      }
    } else if (Math.abs(lMinZ - kMaxZ) < eps || Math.abs(lMaxZ - kMinZ) < eps) {
      const ov = segOverlap(lMinX, lMaxX, kMinX, kMaxX);
      if (ov) {
        doors.push({
          id: `arch-living-kitchen`,
          kind: 'open-arch',
          fromId: livingRoom.id,
          toId: kitchenRoom.id,
          axis: 'x',
          x: ov.mid,
          z: Math.abs(lMinZ - kMaxZ) < eps ? lMinZ : lMaxZ,
          width: round1(Math.min(2.4, Math.max(1.3, ov.len * 0.65))),
          swingDir: 1,
        });
      }
    }
  }

  // 2. INTERIOR DOORS for EVERY private room (bedroom, bathroom, study, gym, storage, etc.)
  // STRICT RULE: Must lie on an INTERIOR wall bordering Corridor / Living / Hall (NEVER on exterior front/side/back wall!)
  rooms.forEach((r) => {
    if (r.type === 'living') return;
    if (r.type === 'kitchen' && doors.some((d) => d.toId === r.id || d.fromId === r.id)) return;

    const rMinX = r.cx - r.width / 2;
    const rMaxX = r.cx + r.width / 2;
    const rMinZ = r.cz - r.depth / 2;
    const rMaxZ = r.cz + r.depth / 2;
    const doorW = r.type === 'bathroom' ? 0.78 : 0.9;

    let placed = false;
    // En-suite WC carved inside/beside its parent bedroom: place doorway directly on the shared wall between parent bedroom & WC!
    if (r.type === 'bathroom' && r.ensuiteParentId) {
      const parent = rooms.find((p) => p.id === r.ensuiteParentId);
      if (parent) {
        const pMinX = parent.cx - parent.width / 2;
        const pMaxX = parent.cx + parent.width / 2;
        const pMinZ = parent.cz - parent.depth / 2;
        const pMaxZ = parent.cz + parent.depth / 2;
        if (Math.abs(rMinX - pMaxX) < eps) {
          const ov = segOverlap(rMinZ, rMaxZ, pMinZ, pMaxZ);
          if (ov) {
            doors.push({ id: `door-${r.id}`, kind: 'interior', fromId: parent.id, toId: r.id, axis: 'z', x: rMinX, z: ov.mid, width: Math.min(doorW, round1(ov.len - 0.16)), swingDir: 1 });
            placed = true;
          }
        } else if (Math.abs(rMaxX - pMinX) < eps) {
          const ov = segOverlap(rMinZ, rMaxZ, pMinZ, pMaxZ);
          if (ov) {
            doors.push({ id: `door-${r.id}`, kind: 'interior', fromId: parent.id, toId: r.id, axis: 'z', x: rMaxX, z: ov.mid, width: Math.min(doorW, round1(ov.len - 0.16)), swingDir: -1 });
            placed = true;
          }
        } else if (Math.abs(rMinZ - pMaxZ) < eps) {
          const ov = segOverlap(rMinX, rMaxX, pMinX, pMaxX);
          if (ov) {
            doors.push({ id: `door-${r.id}`, kind: 'interior', fromId: parent.id, toId: r.id, axis: 'x', x: ov.mid, z: rMinZ, width: Math.min(doorW, round1(ov.len - 0.16)), swingDir: 1 });
            placed = true;
          }
        } else if (Math.abs(rMaxZ - pMinZ) < eps) {
          const ov = segOverlap(rMinX, rMaxX, pMinX, pMaxX);
          if (ov) {
            doors.push({ id: `door-${r.id}`, kind: 'interior', fromId: parent.id, toId: r.id, axis: 'x', x: ov.mid, z: rMaxZ, width: Math.min(doorW, round1(ov.len - 0.16)), swingDir: -1 });
            placed = true;
          }
        }
      }
    }
    if (!placed)
    for (const pz of publicZones) {
      if (pz.id === r.id) continue;
      // Check bottom/back wall (rMinZ) touching pz.maxZ
      if (Math.abs(rMinZ - pz.maxZ) < eps && rMinZ > innerBackZ + 0.25) {
        const ov = segOverlap(rMinX, rMaxX, pz.minX, pz.maxX);
        if (ov) {
          doors.push({
            id: `door-${r.id}`,
            kind: 'interior',
            fromId: pz.id,
            toId: r.id,
            axis: 'x',
            x: ov.mid,
            z: rMinZ,
            width: Math.min(doorW, round1(ov.len - 0.16)),
            swingDir: 1,
          });
          placed = true;
          break;
        }
      }
      // Check top/front wall (rMaxZ) touching pz.minZ
      if (Math.abs(rMaxZ - pz.minZ) < eps && rMaxZ < innerFrontZ - 0.25) {
        const ov = segOverlap(rMinX, rMaxX, pz.minX, pz.maxX);
        if (ov) {
          doors.push({
            id: `door-${r.id}`,
            kind: 'interior',
            fromId: pz.id,
            toId: r.id,
            axis: 'x',
            x: ov.mid,
            z: rMaxZ,
            width: Math.min(doorW, round1(ov.len - 0.16)),
            swingDir: -1,
          });
          placed = true;
          break;
        }
      }
      // Check left wall (rMinX) touching pz.maxX
      if (Math.abs(rMinX - pz.maxX) < eps && rMinX > innerLeft + 0.25) {
        const ov = segOverlap(rMinZ, rMaxZ, pz.minZ, pz.maxZ);
        if (ov) {
          doors.push({
            id: `door-${r.id}`,
            kind: 'interior',
            fromId: pz.id,
            toId: r.id,
            axis: 'z',
            x: rMinX,
            z: ov.mid,
            width: Math.min(doorW, round1(ov.len - 0.16)),
            swingDir: 1,
          });
          placed = true;
          break;
        }
      }
      // Check right wall (rMaxX) touching pz.minX
      if (Math.abs(rMaxX - pz.minX) < eps && rMaxX < innerRight - 0.25) {
        const ov = segOverlap(rMinZ, rMaxZ, pz.minZ, pz.maxZ);
        if (ov) {
          doors.push({
            id: `door-${r.id}`,
            kind: 'interior',
            fromId: pz.id,
            toId: r.id,
            axis: 'z',
            x: rMaxX,
            z: ov.mid,
            width: Math.min(doorW, round1(ov.len - 0.16)),
            swingDir: -1,
          });
          placed = true;
          break;
        }
      }
    }

    // Fallback: if room is adjacent to stairwell (stair landing), open toward stair
    if (!placed && stairwell) {
      const sMinX = stairwell.cx - stairwell.width / 2;
      const sMaxX = stairwell.cx + stairwell.width / 2;
      const sMinZ = stairwell.cz - stairwell.depth / 2;
      const sMaxZ = stairwell.cz + stairwell.depth / 2;
      if (Math.abs(rMinX - sMaxX) < eps || Math.abs(rMaxX - sMinX) < eps) {
        const ov = segOverlap(rMinZ, rMaxZ, sMinZ, sMaxZ);
        if (ov) {
          doors.push({
            id: `door-${r.id}`,
            kind: 'interior',
            fromId: 'stair',
            toId: r.id,
            axis: 'z',
            x: Math.abs(rMinX - sMaxX) < eps ? rMinX : rMaxX,
            z: ov.mid,
            width: Math.min(doorW, round1(ov.len - 0.16)),
            swingDir: Math.abs(rMinX - sMaxX) < eps ? 1 : -1,
          });
        }
      } else if (Math.abs(rMinZ - sMaxZ) < eps || Math.abs(rMaxZ - sMinZ) < eps) {
        const ov = segOverlap(rMinX, rMaxX, sMinX, sMaxX);
        if (ov) {
          doors.push({
            id: `door-${r.id}`,
            kind: 'interior',
            fromId: 'stair',
            toId: r.id,
            axis: 'x',
            x: ov.mid,
            z: Math.abs(rMinZ - sMaxZ) < eps ? rMinZ : rMaxZ,
            width: Math.min(doorW, round1(ov.len - 0.16)),
            swingDir: Math.abs(rMinZ - sMaxZ) < eps ? 1 : -1,
          });
        }
      }
    }
  });

  // 3. WINDOWS & VENTILATION LOUVERS (matching 3D exterior windows — strictly respecting sideWindowCount === 0 & unified Tum closed bounds!)
  const allowSideWindows =
    config.sideWindowCount !== undefined ? config.sideWindowCount > 0 : bounds.width >= 7.5;
  const tumBounds2D = computeTumEnclosureBounds(config, floorNum, bounds, rooms, corridor, stairwell);
  const isTumTopFloor2D = tumBounds2D.isTumTopFloor;
  const tumStyle2D = config.tumStyle || 'rear-open';
  const isOpenOnlyTum2D = tumBounds2D.isFullyOpen;
  const tumMinZ2D = tumBounds2D.minZ;
  const tumMaxZ2D = tumBounds2D.maxZ;
  const tumLeftOpen2D =
    isTumTopFloor2D &&
    (isOpenOnlyTum2D || !tumBounds2D.closedRects.some((r) => r.minX <= bounds.minX + 0.35));
  const isOpenRoom2D = (r: RoomRect) =>
    r.type === 'balcony' ||
    r.type === 'skylight' ||
    /sân thượng|sân phơi|sân vườn|ban công|lô gia|logia|không gian mở|mặt thoáng/i.test(r.label);

  rooms.forEach((r) => {
    if (isOpenOnlyTum2D || isOpenRoom2D(r)) return;
    const rMinX = r.cx - r.width / 2;
    const rMaxX = r.cx + r.width / 2;
    const rMinZ = r.cz - r.depth / 2;
    const rMaxZ = r.cz + r.depth / 2;
    const touchesFront = !isTumTopFloor2D && Math.abs(rMaxZ - innerFrontZ) < eps;
    const touchesBack =
      (!isTumTopFloor2D || tumStyle2D !== 'center-split') && Math.abs(rMinZ - innerBackZ) < eps;
    const inClosedTumZ = !isTumTopFloor2D || (r.cz >= tumMinZ2D - 0.15 && r.cz <= tumMaxZ2D + 0.15);
    const touchesLeft = !tumLeftOpen2D && inClosedTumZ && Math.abs(rMinX - innerLeft) < eps;
    const touchesRight = inClosedTumZ && Math.abs(rMaxX - innerRight) < eps;

    if (r.type === 'bathroom') {
      // WC: exterior louver if touching an allowed exterior wall, else mechanical ventilation
      if (touchesBack) {
        windows.push({ id: `win-${r.id}-back`, roomId: r.id, kind: 'louver', wall: 'back', x: r.cx, z: bounds.minZ, width: 0.6 });
      } else if (allowSideWindows && touchesRight) {
        windows.push({ id: `win-${r.id}-right`, roomId: r.id, kind: 'louver', wall: 'right', x: bounds.maxX, z: r.cz, width: 0.6 });
      } else if (allowSideWindows && touchesLeft) {
        windows.push({ id: `win-${r.id}-left`, roomId: r.id, kind: 'louver', wall: 'left', x: bounds.minX, z: r.cz, width: 0.6 });
      } else {
        windows.push({ id: `win-${r.id}-mech`, roomId: r.id, kind: 'exhaust', wall: 'mechanical', x: r.cx, z: r.cz, width: 0.4 });
      }
      return;
    }

    let addedWin = false;
    if (touchesFront) {
      // Offset window slightly if main entrance door is centered on front wall of this room
      const hasMain = doors.some((d) => d.kind === 'main' && d.toId === r.id);
      const winW = Math.min(1.8, Math.max(1.0, r.width * 0.34));
      const winX = hasMain ? (r.cx - r.width * 0.3) : r.cx;
      windows.push({ id: `win-${r.id}-front`, roomId: r.id, kind: 'window', wall: 'front', x: winX, z: bounds.maxZ, width: round1(winW) });
      addedWin = true;
    }
    if (touchesBack) {
      const winW = Math.min(1.8, Math.max(1.0, r.width * 0.36));
      windows.push({ id: `win-${r.id}-back`, roomId: r.id, kind: 'window', wall: 'back', x: r.cx, z: bounds.minZ, width: round1(winW) });
      addedWin = true;
    }
    if (allowSideWindows && touchesLeft) {
      const winW = Math.min(1.6, Math.max(0.9, r.depth * 0.34));
      windows.push({ id: `win-${r.id}-left`, roomId: r.id, kind: 'window', wall: 'left', x: bounds.minX, z: r.cz, width: round1(winW) });
      addedWin = true;
    }
    if (allowSideWindows && touchesRight) {
      const winW = Math.min(1.6, Math.max(0.9, r.depth * 0.34));
      windows.push({ id: `win-${r.id}-right`, roomId: r.id, kind: 'window', wall: 'right', x: bounds.maxX, z: r.cz, width: round1(winW) });
      addedWin = true;
    }
    if (!addedWin && r.type === 'kitchen') {
      windows.push({ id: `win-${r.id}-exhaust`, roomId: r.id, kind: 'exhaust', wall: 'mechanical', x: r.cx, z: r.cz, width: 0.5 });
    }
  });

  // 4. BFS GRAPH VALIDATION (P0-1, P0-2, P0-3 checks)
  const errors: string[] = [];
  const adj = new Map<string, Set<string>>();
  const addEdge = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };
  doors.forEach((d) => addEdge(d.fromId, d.toId));
  if (corridor && stairwell) addEdge('corridor', 'stair');
  if (!corridor && stairwell && livingRoom) addEdge('stair', livingRoom.id);

  // BFS only traverses through public/circulation nodes (NEVER through private bedrooms or WCs!)
  const publicNodeIds = new Set<string>(['front-yard', 'corridor', 'stair']);
  rooms.forEach((r) => {
    if (r.type === 'living' || r.type === 'kitchen' || r.type === 'altar') publicNodeIds.add(r.id);
  });

  const startNodes = floorNum === 1 ? ['front-yard'] : corridor ? ['corridor', 'stair'] : ['stair'];
  const visited = new Set<string>(startNodes);
  const queue = [...startNodes];
  const ensuiteParentsByWc = new Map<string, string>();
  rooms.forEach((r) => {
    if (r.type === 'bathroom' && r.ensuiteParentId) ensuiteParentsByWc.set(r.id, r.ensuiteParentId);
  });
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const neighbors = adj.get(cur);
    if (!neighbors) continue;
    neighbors.forEach((nxt) => {
      if (!visited.has(nxt)) {
        // Public/circulation nodes can reach any adjacent room; a private bedroom may ONLY reach its own en-suite WC!
        const isPublicCur = publicNodeIds.has(cur) || startNodes.includes(cur);
        const isOwnEnsuite = ensuiteParentsByWc.get(nxt) === cur;
        if (!isPublicCur && !isOwnEnsuite) return;
        visited.add(nxt);
        // Only expand further if nxt is a public/circulation node OR a parent bedroom with an en-suite WC
        const hasOwnEnsuite = rooms.some((rm) => rm.ensuiteParentId === nxt);
        if (publicNodeIds.has(nxt) || hasOwnEnsuite) {
          queue.push(nxt);
        }
      }
    });
  }

  rooms.forEach((r) => {
    // Non-walkable vertical technical lightwell shafts (Giếng trời kỹ thuật) do NOT require a doorway!
    if (r.type === 'skylight') return;
    if (!visited.has(r.id)) {
      errors.push(`Tầng ${floorNum}: "${r.label}" chưa có lối vào độc lập từ không gian chung/hành lang`);
    }
    if (r.type === 'bathroom') {
      const shortEdge = Math.min(r.width, r.depth);
      const longEdge = Math.max(r.width, r.depth);
      if (shortEdge < 1.15 || longEdge / Math.max(0.1, shortEdge) > 2.65) {
        errors.push(`Tầng ${floorNum}: "${r.label}" tỷ lệ chưa hợp lý (${r.width}×${r.depth}m)`);
      }
    }
  });

  const innerArea = (innerRight - innerLeft) * (innerFrontZ - innerBackZ);
  const accountedArea =
    rooms.reduce((s, r) => s + r.width * r.depth, 0) +
    (corridor ? corridor.width * corridor.depth : 0) +
    (stairwell ? stairwell.width * stairwell.depth : 0);
  const unassignedAreaM2 = Math.max(0, round1(innerArea - accountedArea));
  const unexplainedAreaRatio = Math.max(0, round1(((innerArea - accountedArea) / Math.max(1, innerArea)) * 100) / 100);

  // 5. ARCHITECTURAL INTEGRITY CHECKS (Stairwell overlap/landing connection, large unassigned empty zone, oversized storage!)
  if (stairwell && config.floors > 1) {
    const sMinX = stairwell.cx - stairwell.width / 2;
    const sMaxX = stairwell.cx + stairwell.width / 2;
    const sMinZ = stairwell.cz - stairwell.depth / 2;
    const sMaxZ = stairwell.cz + stairwell.depth / 2;

    // 5a. Ensure NO room overlaps the stairwell footprint (prevents walls growing between stair flights!)
    for (const r of rooms) {
      if (r.type === 'skylight') continue;
      const ox = Math.min(sMaxX, r.cx + r.width / 2) - Math.max(sMinX, r.cx - r.width / 2);
      const oz = Math.min(sMaxZ, r.cz + r.depth / 2) - Math.max(sMinZ, r.cz - r.depth / 2);
      if (ox > 0.18 && oz > 0.18) {
        errors.push(`Tầng ${floorNum}: "${r.label}" đang chồng lấn vào lõi cầu thang (${round1(ox)}×${round1(oz)}m)`);
      }
    }

    // 5b. Ensure stairwell has a real landing connection to corridor or an adjacent walkable room
    let stairConnected = Boolean(corridor);
    if (!stairConnected) {
      for (const r of rooms) {
        if (r.type === 'skylight') continue;
        const rMinX = r.cx - r.width / 2;
        const rMaxX = r.cx + r.width / 2;
        const rMinZ = r.cz - r.depth / 2;
        const rMaxZ = r.cz + r.depth / 2;
        const touchLR =
          (Math.abs(rMinX - sMaxX) < 0.42 || Math.abs(rMaxX - sMinX) < 0.42) &&
          Math.min(rMaxZ, sMaxZ) - Math.max(rMinZ, sMinZ) >= 0.75;
        const touchFB =
          (Math.abs(rMinZ - sMaxZ) < 0.42 || Math.abs(rMaxZ - sMinZ) < 0.42) &&
          Math.min(rMaxX, sMaxX) - Math.max(rMinX, sMinX) >= 0.75;
        if (touchLR || touchFB) {
          stairConnected = true;
          break;
        }
      }
    }
    if (!stairConnected && !isOpenOnlyTum2D) {
      errors.push(`Tầng ${floorNum}: Lõi cầu thang không có lối chiếu nghỉ kết nối ra hành lang hoặc phòng`);
    }
    if (tumBounds2D.isTumTopFloor && tumBounds2D.wallCutsStairwell) {
      errors.push(`Tầng ${floorNum} (Tum): Tường bao khối Tum đang cắt xuyên qua lõi cầu thang`);
    }
  }

  // 5c. Block large unassigned / empty floor voids left after deleting rooms (> 22% floor & > 6m²)
  if (!isOpenOnlyTum2D && unexplainedAreaRatio > 0.22 && unassignedAreaM2 > 6.0) {
    errors.push(
      `Tầng ${floorNum}: Còn trống ${unassignedAreaM2}m² (${Math.round(unexplainedAreaRatio * 100)}% sàn) chưa gán công năng — cần mở rộng phòng hoặc thêm khu chức năng`
    );
  }

  // 5d. Block oversized storage rooms (> max(10m², 25% floor)) — prevents mega-storage closets!
  const maxStorageM2 = round1(Math.max(10.0, innerArea * 0.25));
  rooms.forEach((r) => {
    if (r.type === 'storage' && r.areaM2 > maxStorageM2) {
      errors.push(
        `Tầng ${floorNum}: "${r.label}" quá lớn (${r.areaM2}m² > giới hạn ${maxStorageM2}m²), nên đổi thành phòng chức năng hoặc sân thoáng`
      );
    }
  });

  return {
    doors,
    windows,
    graphValidation: {
      valid: errors.length === 0,
      errors,
      unexplainedAreaRatio,
    },
  };
}

/**
 * Cleans up orphaned saved windows floating on open Tum terraces or when side windows are disabled (sideWindowCount === 0).
 * Safe no-op for designs without orphaned Tum/side windows.
 */
export function sanitizeOrphanedTumWindows(config: HouseConfig): HouseConfig {
  const interior = config.interior;
  if (!interior) return config;

  const isTum = config.roofType === 'tum-terrace' && config.floors >= 2;
  const topFloor = Math.max(1, Math.round(config.floors));
  const tumStyle = config.tumStyle || 'rear-open';
  const isOpenOnly = isTum && tumStyle === 'open-stairbox';
  const sideDisabled = config.sideWindowCount === 0;

  let changed = false;

  // 1. Clean orphaned placed catalog `window-custom` items on open Tum terrace zones
  let nextPlaced = interior.placedItems;
  if (isTum && nextPlaced && nextPlaced.length > 0) {
    const D = Math.max(8, Math.min(30, config.landDepth));
    const setback = Math.max(0, Math.min(D * 0.45, config.frontSetback));
    const rearSetback = D >= 12 ? 1.0 : 0;
    const houseD = Math.max(5.5, D - setback - rearSetback);
    const backZ = -D / 2 + rearSetback;
    const tumD = Math.max(2.2, Math.min(5.2, houseD * 0.38));
    const tumMinZ = tumStyle === 'center-split' ? backZ + (houseD - tumD) / 2 : backZ;
    const tumMaxZ = tumMinZ + tumD;

    const filtered = nextPlaced.filter((it) => {
      if (it.kind !== 'window-custom' || it.floor !== topFloor) return true;
      if (isOpenOnly) return false;
      if (it.z > tumMaxZ + 0.15 || it.z < tumMinZ - 0.15) return false;
      return true;
    });
    if (filtered.length !== nextPlaced.length) {
      nextPlaced = filtered;
      changed = true;
    }
  }

  // 2. Clean stale per-window overrides/offsets for disabled side windows or open Tum top floor
  const cleanRecord = <T>(rec?: Record<string, T>): Record<string, T> | undefined => {
    if (!rec) return rec;
    let dirty = false;
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(rec)) {
      const isSideWin = /-left-|-right-/.test(k);
      const isTopFloorWin = k.startsWith(`win-f${topFloor}-`);
      if (sideDisabled && isSideWin) {
        dirty = true;
        continue;
      }
      if (isOpenOnly && isTopFloorWin) {
        dirty = true;
        continue;
      }
      out[k] = v;
    }
    if (dirty) changed = true;
    return dirty ? out : rec;
  };

  const nextWinCustoms = cleanRecord(interior.windowCustoms);
  const nextWinOffsets = cleanRecord(interior.windowOffsets);

  if (!changed) return config;
  return {
    ...config,
    interior: {
      ...interior,
      placedItems: nextPlaced,
      windowCustoms: nextWinCustoms,
      windowOffsets: nextWinOffsets,
    },
  };
}

/**
 * Topology-preserving in-place patcher for Parametric Engine v2 floors!
 * When the user deletes, merges (e.g., Kho + WC1 -> WC lớn), renames, or resizes rooms on a floor
 * WITHOUT adding brand-new rooms, we keep the EXACT original structural skeleton (Hành lang, Cầu thang,
 * and every untouched room stay in place!), absorb each deleted room's exact footprint into its adjacent
 * neighbor sharing a full edge, and re-run doors/windows + graph validation.
 * Returns null only if the edit cannot be represented cleanly in-place (e.g. brand-new rooms added or
 * non-mergeable geometry), in which case we fall back to the full floor packer.
 */
function tryPatchParametricFloorInPlace(
  baseFloor: FloorLayout,
  customSpecs: ExplicitRoomSpec[],
  config: HouseConfig
): FloorLayout | null {
  if (!baseFloor.rooms || baseFloor.rooms.length === 0 || customSpecs.length === 0) return null;
  // Only handle edits that keep <= base room count (delete / merge / rename / resize / swap)
  if (customSpecs.length > baseFloor.rooms.length) return null;

  // Step 1: Match each customSpec to a unique baseRoom (by exact id first, then by type, then by order)
  const usedBaseIdx = new Set<number>();
  const matchedPairs: Array<{ baseIdx: number; spec: ExplicitRoomSpec }> = [];

  // Pass 1: exact ID match
  const unmatchedSpecIdxs: number[] = [];
  customSpecs.forEach((sp, si) => {
    const bi = baseFloor.rooms.findIndex((br, idx) => !usedBaseIdx.has(idx) && br.id === sp.id);
    if (bi >= 0) {
      usedBaseIdx.add(bi);
      matchedPairs.push({ baseIdx: bi, spec: sp });
    } else {
      unmatchedSpecIdxs.push(si);
    }
  });

  // Pass 2: same room type match
  const stillUnmatched: number[] = [];
  for (const si of unmatchedSpecIdxs) {
    const sp = customSpecs[si];
    const bi = baseFloor.rooms.findIndex((br, idx) => !usedBaseIdx.has(idx) && br.type === sp.type);
    if (bi >= 0) {
      usedBaseIdx.add(bi);
      matchedPairs.push({ baseIdx: bi, spec: sp });
    } else {
      stillUnmatched.push(si);
    }
  }

  // Pass 3: renamed room with changed type (e.g. storage -> study or bedroom -> altar)
  // HARD ERGONOMIC GUARD: NEVER shove a habitable room (bedroom, study, kids, living, kitchen, gym, altar...)
  // into a tiny skylight/utility slot (< 6.0m² or min dimension < 2.0m) — fall through to full custom floor packer so it gets a real livable room!
  const HABITABLE_MIN_AREA_TYPES = new Set<ExplicitRoomSpec['type']>([
    'bedroom',
    'kids',
    'study',
    'living',
    'kitchen',
    'gym',
    'entertainment',
    'tea-room',
    'altar',
    'pool',
    'wooden-pavilion',
    'garage-room',
  ]);
  for (const si of stillUnmatched) {
    const sp = customSpecs[si];
    const isHabitable = HABITABLE_MIN_AREA_TYPES.has(sp.type);
    const bi = baseFloor.rooms.findIndex((br, idx) => {
      if (usedBaseIdx.has(idx)) return false;
      if (isHabitable) {
        if (br.type === 'skylight' || br.type === 'hallway') return false;
        if (br.areaM2 < 6.0 || Math.min(br.width, br.depth) < 2.0) return false;
      }
      return true;
    });
    if (bi < 0) return null;
    usedBaseIdx.add(bi);
    matchedPairs.push({ baseIdx: bi, spec: sp });
  }

  // Build mutable surviving rooms (exact original geometry, updated label/type/id from spec)
  interface PatchRoom extends RoomRect {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    specWeight: number;
  }

  const toPatchRoom = (r: RoomRect, sp?: ExplicitRoomSpec): PatchRoom => ({
    ...r,
    id: sp ? sp.id : r.id,
    type: sp ? sp.type : r.type,
    label: sp ? sp.label : r.label,
    minX: r.cx - r.width / 2,
    maxX: r.cx + r.width / 2,
    minZ: r.cz - r.depth / 2,
    maxZ: r.cz + r.depth / 2,
    specWeight: sp?.weight ?? 1.0,
  });

  const survivors: PatchRoom[] = matchedPairs.map(({ baseIdx, spec }) => toPatchRoom(baseFloor.rooms[baseIdx], spec));
  const removedPool: PatchRoom[] = baseFloor.rooms
    .map((br, idx) => ({ br, idx }))
    .filter(({ idx }) => !usedBaseIdx.has(idx))
    .map(({ br }) => toPatchRoom(br));

  // Step 2: Absorb every deleted room into the best surviving adjacent neighbor sharing a full edge!
  const tol = 0.28;
  const mergedSurvivorIds = new Set<string>();
  let progress = true;
  while (removedPool.length > 0 && progress) {
    progress = false;
    for (let ri = 0; ri < removedPool.length; ri++) {
      const rem = removedPool[ri];
      let bestIdx = -1;
      let bestScore = -Infinity;
      let mergeAxis: 'x' | 'z' = 'x';

      for (let si = 0; si < survivors.length; si++) {
        const cand = survivors[si];
        // Horizontal full-edge share (same minZ & maxZ, touching on left/right X)
        const sameZ = Math.abs(cand.minZ - rem.minZ) <= tol && Math.abs(cand.maxZ - rem.maxZ) <= tol;
        const touchX = Math.abs(cand.maxX - rem.minX) <= tol || Math.abs(cand.minX - rem.maxX) <= tol;
        if (sameZ && touchX) {
          // Prefer neighbor whose weight was explicitly boosted (e.g. merged into "WC lớn"), or WC/Bedroom/Kitchen!
          const score =
            100 +
            cand.specWeight * 30 +
            (rem.type === 'storage' && cand.type === 'bathroom' ? 40 : 0) +
            (cand.type === 'bathroom' || cand.type === 'bedroom' || cand.type === 'kitchen' ? 10 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestIdx = si;
            mergeAxis = 'x';
          }
        }

        // Vertical full-edge share (same minX & maxX, touching on front/back Z)
        const sameX = Math.abs(cand.minX - rem.minX) <= tol && Math.abs(cand.maxX - rem.maxX) <= tol;
        const touchZ = Math.abs(cand.maxZ - rem.minZ) <= tol || Math.abs(cand.minZ - rem.maxZ) <= tol;
        if (sameX && touchZ) {
          const score =
            95 +
            cand.specWeight * 30 +
            (rem.type === 'storage' && cand.type === 'bathroom' ? 40 : 0) +
            (cand.type === 'bathroom' || cand.type === 'bedroom' || cand.type === 'kitchen' ? 10 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestIdx = si;
            mergeAxis = 'z';
          }
        }
      }

      if (bestIdx >= 0) {
        const target = survivors[bestIdx];
        if (mergeAxis === 'x') {
          target.minX = Math.min(target.minX, rem.minX);
          target.maxX = Math.max(target.maxX, rem.maxX);
        } else {
          target.minZ = Math.min(target.minZ, rem.minZ);
          target.maxZ = Math.max(target.maxZ, rem.maxZ);
        }
        target.width = round1(target.maxX - target.minX);
        target.depth = round1(target.maxZ - target.minZ);
        target.cx = (target.minX + target.maxX) / 2;
        target.cz = (target.minZ + target.maxZ) / 2;
        target.areaM2 = round1(target.width * target.depth);
        mergedSurvivorIds.add(target.id);
        removedPool.splice(ri, 1);
        progress = true;
        break;
      }
    }
  }

  // If any deleted room couldn't cleanly merge into an adjacent neighbor, fall back so validator/packer handles it!
  if (removedPool.length > 0) return null;

  // Step 2.5: Live In-Place Proportional Resizing from `specWeight` (dragging ANY inner yellow handle!)
  // Handles: (a) vertical column stacks (same X), (b) horizontal row strips (same Z), AND (c) wing width against vertical central corridor!
  const hasWeightEdit = survivors.some((r) => !mergedSurvivorIds.has(r.id) && Math.abs(r.specWeight - 1.0) > 0.02);
  let patchedCorridor = baseFloor.corridor ? { ...baseFloor.corridor } : undefined;
  let patchedStairwell = baseFloor.stairwell ? { ...baseFloor.stairwell } : undefined;

  if (hasWeightEdit) {
    const syncDims = (r: PatchRoom) => {
      r.width = round1(r.maxX - r.minX);
      r.depth = round1(r.maxZ - r.minZ);
      r.cx = (r.minX + r.maxX) / 2;
      r.cz = (r.minZ + r.maxZ) / 2;
      r.areaM2 = round1(r.width * r.depth);
    };

    const resizedInAxis = new Set<number>();

    // (a) Contiguous vertical column stacks (same minX & maxX, touching along Z without a stairwell in between)
    const visitedV = new Set<number>();
    for (let i = 0; i < survivors.length; i++) {
      if (visitedV.has(i)) continue;
      const col = survivors
        .map((r, idx) => ({ r, idx }))
        .filter(({ r }) => Math.abs(r.minX - survivors[i].minX) <= tol && Math.abs(r.maxX - survivors[i].maxX) <= tol)
        .sort((a, b) => a.r.minZ - b.r.minZ);
      if (col.length < 2) continue;

      const runs: Array<typeof col> = [[col[0]]];
      for (let k = 1; k < col.length; k++) {
        const prev = col[k - 1].r;
        const cur = col[k].r;
        if (Math.abs(cur.minZ - prev.maxZ) <= tol) {
          runs[runs.length - 1].push(col[k]);
        } else {
          runs.push([col[k]]);
        }
      }

      for (const run of runs) {
        run.forEach(({ idx }) => visitedV.add(idx));
        if (run.length < 2 || !run.some(({ r }) => !mergedSurvivorIds.has(r.id) && Math.abs(r.specWeight - 1.0) > 0.02)) continue;
        const startZ = run[0].r.minZ;
        const endZ = run[run.length - 1].r.maxZ;
        const totalD = endZ - startZ;
        const minEach = 1.5;
        const rawTargets = run.map(({ r }) => Math.max(minEach, (r.maxZ - r.minZ) * (mergedSurvivorIds.has(r.id) ? 1.0 : r.specWeight)));
        const rawSum = rawTargets.reduce((s, v) => s + v, 0) || 1;
        let curZ = startZ;
        run.forEach(({ r, idx }, pos) => {
          const nextD = pos === run.length - 1 ? Math.max(minEach, endZ - curZ) : Math.max(minEach, (totalD * rawTargets[pos]) / rawSum);
          r.minZ = curZ;
          r.maxZ = pos === run.length - 1 ? endZ : Math.min(endZ - minEach * (run.length - 1 - pos), curZ + nextD);
          syncDims(r);
          resizedInAxis.add(idx);
          curZ = r.maxZ;
        });
      }
    }

    // (b) Contiguous horizontal row strips (same minZ & maxZ, touching along X — e.g. WC1 <-> Kho or PN1 <-> PN2)
    const visitedH = new Set<number>();
    for (let i = 0; i < survivors.length; i++) {
      if (visitedH.has(i)) continue;
      const row = survivors
        .map((r, idx) => ({ r, idx }))
        .filter(({ r }) => Math.abs(r.minZ - survivors[i].minZ) <= tol && Math.abs(r.maxZ - survivors[i].maxZ) <= tol)
        .sort((a, b) => a.r.minX - b.r.minX);
      if (row.length < 2) continue;

      const runs: Array<typeof row> = [[row[0]]];
      for (let k = 1; k < row.length; k++) {
        const prev = row[k - 1].r;
        const cur = row[k].r;
        if (Math.abs(cur.minX - prev.maxX) <= tol) {
          runs[runs.length - 1].push(row[k]);
        } else {
          runs.push([row[k]]);
        }
      }

      for (const run of runs) {
        run.forEach(({ idx }) => visitedH.add(idx));
        if (run.length < 2 || !run.some(({ r }) => !mergedSurvivorIds.has(r.id) && Math.abs(r.specWeight - 1.0) > 0.02)) continue;
        const startX = run[0].r.minX;
        const endX = run[run.length - 1].r.maxX;
        const totalW = endX - startX;
        const minEach = 1.35;
        const rawTargets = run.map(({ r }) => Math.max(minEach, (r.maxX - r.minX) * (mergedSurvivorIds.has(r.id) ? 1.0 : r.specWeight)));
        const rawSum = rawTargets.reduce((s, v) => s + v, 0) || 1;
        let curX = startX;
        run.forEach(({ r, idx }, pos) => {
          const nextW = pos === run.length - 1 ? Math.max(minEach, endX - curX) : Math.max(minEach, (totalW * rawTargets[pos]) / rawSum);
          r.minX = curX;
          r.maxX = pos === run.length - 1 ? endX : Math.min(endX - minEach * (run.length - 1 - pos), curX + nextW);
          syncDims(r);
          resizedInAxis.add(idx);
          curX = r.maxX;
        });
      }
    }

    // (c) Wing-width shift against vertical central corridor ONLY for standalone rooms not already resized in (a) or (b) (e.g. solo Kho / Phòng thờ!)
    if (patchedCorridor && patchedCorridor.depth > patchedCorridor.width * 1.6) {
      const cMinX = patchedCorridor.cx - patchedCorridor.width / 2;
      const cMaxX = patchedCorridor.cx + patchedCorridor.width / 2;
      const leftWing = survivors.filter((r) => Math.abs(r.maxX - cMinX) <= tol);
      const rightWing = survivors.filter((r) => Math.abs(r.minX - cMaxX) <= tol);
      const leftEdit = leftWing.find(
        (r) => !mergedSurvivorIds.has(r.id) && Math.abs(r.specWeight - 1.0) > 0.02 && !resizedInAxis.has(survivors.indexOf(r))
      );
      const rightEdit = rightWing.find(
        (r) => !mergedSurvivorIds.has(r.id) && Math.abs(r.specWeight - 1.0) > 0.02 && !resizedInAxis.has(survivors.indexOf(r))
      );

      if ((leftEdit || rightEdit) && leftWing.length > 0 && rightWing.length > 0) {
        const innerLeft = baseFloor.bounds.minX + 0.18;
        const innerRight = baseFloor.bounds.maxX - 0.18;
        const rawShift = leftEdit
          ? (leftEdit.maxX - leftEdit.minX) * (leftEdit.specWeight - 1.0) * 0.45
          : rightEdit
          ? -(rightEdit.maxX - rightEdit.minX) * (rightEdit.specWeight - 1.0) * 0.45
          : 0;
        const minWingW = 2.4;
        const maxRightShift = Math.max(0, innerRight - cMaxX - minWingW);
        const maxLeftShift = Math.max(0, cMinX - innerLeft - minWingW);
        const shiftX = Math.max(-maxLeftShift, Math.min(maxRightShift, rawShift));
        if (Math.abs(shiftX) > 0.04) {
          const newCMinX = cMinX + shiftX;
          const newCMaxX = cMaxX + shiftX;
          patchedCorridor.cx = (newCMinX + newCMaxX) / 2;
          leftWing.forEach((r) => {
            r.maxX = newCMinX;
            syncDims(r);
          });
          rightWing.forEach((r) => {
            r.minX = newCMaxX;
            syncDims(r);
          });
          if (patchedStairwell) {
            const sMinX = patchedStairwell.cx - patchedStairwell.width / 2;
            const sMaxX = patchedStairwell.cx + patchedStairwell.width / 2;
            if (Math.abs(sMinX - cMaxX) <= tol) {
              const nw = Math.max(1.5, sMaxX - newCMaxX);
              patchedStairwell = { ...patchedStairwell, cx: newCMaxX + nw / 2, width: round1(nw) };
            } else if (Math.abs(sMaxX - cMinX) <= tol) {
              const nw = Math.max(1.5, newCMinX - sMinX);
              patchedStairwell = { ...patchedStairwell, cx: sMinX + nw / 2, width: round1(nw) };
            }
          }
        }
      }
    }
  }

  const finalRooms: RoomRect[] = survivors.map(({ minX: _a, maxX: _b, minZ: _c, maxZ: _d, specWeight: _w, ...r }) => r);
  const { doors, windows, graphValidation } = buildFloorDoorsWindowsAndValidate(
    config,
    baseFloor.floor,
    baseFloor.bounds,
    finalRooms,
    patchedCorridor,
    patchedStairwell
  );

  // If the in-place merge/resize preserved a valid floor layout (no broken doors, no empty voids), use it!
  if (!graphValidation.valid) return null;

  return {
    ...baseFloor,
    corridor: patchedCorridor,
    stairwell: patchedStairwell,
    rooms: finalRooms,
    doors,
    windows,
    graphValidation,
  };
}

/**
 * Safely applies user-requested room position swaps (`config.roomSwapsByFloor[floor]`) in-place:
 * - Same vertical column (same X bounds) & directly adjacent: slides along Z, keeping 100% exact width/depth/area!
 * - Same horizontal row (same Z bounds) & directly adjacent: slides along X, keeping 100% exact width/depth/area!
 * - Non-adjacent / cross-wing pair: swaps their exact bounding rectangles cleanly (without ever shifting stairwell!).
 * Always rebuilds doors, windows & connectivity validation afterward.
 */
function applyRoomSwapsToFloorLayout(
  floorLayout: FloorLayout,
  swaps: Array<[string, string]>,
  config: HouseConfig
): FloorLayout {
  if (!swaps || swaps.length === 0 || floorLayout.rooms.length < 2) return floorLayout;
  const rooms: RoomRect[] = floorLayout.rooms.map((r) => ({ ...r }));
  const tol = 0.35;
  let mutated = false;

  for (const [idA, idB] of swaps) {
    if (!idA || !idB || idA === idB) continue;
    const a = rooms.find((r) => r.id === idA);
    const b = rooms.find((r) => r.id === idB);
    if (!a || !b) continue;

    const aMinX = a.cx - a.width / 2;
    const aMaxX = a.cx + a.width / 2;
    const aMinZ = a.cz - a.depth / 2;
    const aMaxZ = a.cz + a.depth / 2;
    const bMinX = b.cx - b.width / 2;
    const bMaxX = b.cx + b.width / 2;
    const bMinZ = b.cz - b.depth / 2;
    const bMaxZ = b.cz + b.depth / 2;

    const sameColumn = Math.abs(aMinX - bMinX) <= tol && Math.abs(aMaxX - bMaxX) <= tol;
    const sameRow = Math.abs(aMinZ - bMinZ) <= tol && Math.abs(aMaxZ - bMaxZ) <= tol;
    const zAdjacent = Math.abs(aMaxZ - bMinZ) <= tol || Math.abs(bMaxZ - aMinZ) <= tol;
    const xAdjacent = Math.abs(aMaxX - bMinX) <= tol || Math.abs(bMaxX - aMinX) <= tol;

    if (sameColumn && zAdjacent) {
      // Slide along Z preserving 100% exact width, depth & area of both rooms!
      const backMinZ = Math.min(aMinZ, bMinZ);
      const aWasFront = a.cz > b.cz;
      if (aWasFront) {
        a.cz = Math.round((backMinZ + a.depth / 2) * 100) / 100;
        b.cz = Math.round((backMinZ + a.depth + b.depth / 2) * 100) / 100;
      } else {
        b.cz = Math.round((backMinZ + b.depth / 2) * 100) / 100;
        a.cz = Math.round((backMinZ + b.depth + a.depth / 2) * 100) / 100;
      }
      mutated = true;
    } else if (sameRow && xAdjacent) {
      // Slide along X preserving 100% exact width, depth & area of both rooms!
      const leftMinX = Math.min(aMinX, bMinX);
      const aWasRight = a.cx > b.cx;
      if (aWasRight) {
        a.cx = Math.round((leftMinX + a.width / 2) * 100) / 100;
        b.cx = Math.round((leftMinX + a.width + b.width / 2) * 100) / 100;
      } else {
        b.cx = Math.round((leftMinX + b.width / 2) * 100) / 100;
        a.cx = Math.round((leftMinX + b.width + a.width / 2) * 100) / 100;
      }
      mutated = true;
    } else {
      // Cross-wing / non-adjacent slot swap: exchange exact footprints cleanly without shifting stairwell or corridor
      const tmp = { cx: a.cx, cz: a.cz, width: a.width, depth: a.depth, areaM2: a.areaM2 };
      a.cx = b.cx;
      a.cz = b.cz;
      a.width = b.width;
      a.depth = b.depth;
      a.areaM2 = b.areaM2;
      b.cx = tmp.cx;
      b.cz = tmp.cz;
      b.width = tmp.width;
      b.depth = tmp.depth;
      b.areaM2 = tmp.areaM2;
      mutated = true;
    }
  }

  if (!mutated) return floorLayout;

  const { doors, windows, graphValidation } = buildFloorDoorsWindowsAndValidate(
    config,
    floorLayout.floor,
    floorLayout.bounds,
    rooms,
    floorLayout.corridor,
    floorLayout.stairwell
  );

  return {
    ...floorLayout,
    rooms,
    doors,
    windows,
    graphValidation,
  };
}

/**
 * Carves opt-in en-suite WC(s) (`spec.ensuiteParentId`) cleanly inside/beside their parent bedroom
 * along a full-width or full-depth slice so BOTH rooms remain crisp, gap-free rectangles with ZERO L-void!
 */
function carveEnsuiteBathrooms(
  rooms: RoomRect[],
  ensuiteSpecs: ExplicitRoomSpec[],
  floorNum: number,
  floorCenterX: number,
  corridor?: FloorLayout['corridor']
): void {
  if (ensuiteSpecs.length === 0) return;
  for (const wcSpec of ensuiteSpecs) {
    const parent = rooms.find((r) => r.id === wcSpec.ensuiteParentId);
    if (!parent) continue;
    const wScale = Math.max(0.75, Math.min(1.5, wcSpec.weight ?? 1.0));
    const pMinX = parent.cx - parent.width / 2;
    const pMaxX = parent.cx + parent.width / 2;
    const pMinZ = parent.cz - parent.depth / 2;
    const pMaxZ = parent.cz + parent.depth / 2;

    // Choose split axis that keeps BOTH parent bedroom (>= 2.35m min side) and en-suite WC (>= 1.5m wide, >= 3.0m²) ergonomic
    const forceZ = wcSpec.ensuiteSide === 'back' || wcSpec.ensuiteSide === 'front';
    const forceX = wcSpec.ensuiteSide === 'left' || wcSpec.ensuiteSide === 'right';
    const splitAlongX = forceX
      ? parent.width >= 3.8
      : forceZ
      ? false
      : parent.width >= parent.depth
      ? parent.width >= 3.9
      : parent.depth < 3.9 && parent.width >= 3.9;
    if (splitAlongX) {
      const targetWcW = Math.min(2.5, Math.max(1.55, 1.85 * wScale));
      const wcW = round1(Math.min(targetWcW, parent.width - 2.35));
      const remW = round1(parent.width - wcW);
      if (wcW >= 1.45 && remW >= 2.3 && wcW * parent.depth >= 2.8) {
        // Respect user's explicit left/right choice, defaulting to the interior/center side
        const putOnRight =
          wcSpec.ensuiteSide === 'right'
            ? true
            : wcSpec.ensuiteSide === 'left'
            ? false
            : parent.cx <= floorCenterX;
        const wcCx = putOnRight ? pMaxX - wcW / 2 : pMinX + wcW / 2;
        const newParentCx = putOnRight ? pMinX + remW / 2 : pMaxX - remW / 2;
        parent.width = remW;
        parent.cx = round1(newParentCx);
        parent.areaM2 = round1(parent.width * parent.depth);
        rooms.push({
          id: wcSpec.id,
          floor: floorNum,
          type: 'bathroom',
          label: wcSpec.label,
          cx: round1(wcCx),
          cz: parent.cz,
          width: wcW,
          depth: parent.depth,
          areaM2: round1(wcW * parent.depth),
          ensuiteParentId: parent.id,
        });
        continue;
      }
    }

    // Otherwise split along Z (front/back slice, respecting user's back/front choice or defaulting to corridor side)
    const targetWcD = Math.min(2.5, Math.max(1.55, 1.85 * wScale));
    const wcD = round1(Math.min(targetWcD, parent.depth - 2.35));
    const remD = round1(parent.depth - wcD);
    if (wcD >= 1.45 && remD >= 2.3 && parent.width * wcD >= 2.8) {
      const putOnBack =
        wcSpec.ensuiteSide === 'back'
          ? true
          : wcSpec.ensuiteSide === 'front'
          ? false
          : corridor
          ? Math.abs(pMinZ - (corridor.cz + corridor.depth / 2)) < Math.abs(pMaxZ - (corridor.cz - corridor.depth / 2))
          : true;
      const wcCz = putOnBack ? pMinZ + wcD / 2 : pMaxZ - wcD / 2;
      const newParentCz = putOnBack ? pMaxZ - remD / 2 : pMinZ + remD / 2;
      parent.depth = remD;
      parent.cz = round1(newParentCz);
      parent.areaM2 = round1(parent.width * parent.depth);
      rooms.push({
        id: wcSpec.id,
        floor: floorNum,
        type: 'bathroom',
        label: wcSpec.label,
        cx: parent.cx,
        cz: round1(wcCz),
        width: parent.width,
        depth: wcD,
        areaM2: round1(parent.width * wcD),
        ensuiteParentId: parent.id,
      });
    }
  }
}

/**
 * Deterministic Single-Source-of-Truth architectural room layout generator.
 * Packs explicit rooms per floor with zero overlap, explicit door/window graph & 100% boundary compliance!
 */
export function computeBuildingLayout(config: HouseConfig): FloorLayout[] {
  const applyAnySwaps = (list: FloorLayout[]): FloorLayout[] => {
    const hasSwaps = Boolean(config.roomSwapsByFloor && Object.keys(config.roomSwapsByFloor).length > 0);
    return list.map((fl) => {
      const swaps = hasSwaps ? config.roomSwapsByFloor?.[fl.floor] : undefined;
      const swappedFl = swaps && swaps.length > 0 ? applyRoomSwapsToFloorLayout(fl, swaps, config) : fl;
      // Carve opt-in en-suite WCs AFTER any room swaps so the WC ALWAYS carves inside the parent bedroom's TRUE current position!
      const floorSpecs = config.customRoomsByFloor?.[fl.floor] || [];
      const ensuiteSpecs = floorSpecs.filter(
        (s) => s.type === 'bathroom' && s.ensuiteParentId && swappedFl.rooms.some((p) => p.id === s.ensuiteParentId)
      );
      if (ensuiteSpecs.length === 0) return swappedFl;
      const roomsCopy = swappedFl.rooms
        .filter((r) => !ensuiteSpecs.some((e) => e.id === r.id))
        .map((r) => ({ ...r }));
      const flCx = (swappedFl.bounds.minX + swappedFl.bounds.maxX) / 2;
      carveEnsuiteBathrooms(roomsCopy, ensuiteSpecs, fl.floor, flCx, swappedFl.corridor);
      const { doors, windows, graphValidation } = buildFloorDoorsWindowsAndValidate(
        config,
        fl.floor,
        swappedFl.bounds,
        roomsCopy,
        swappedFl.corridor,
        swappedFl.stairwell
      );
      return {
        ...swappedFl,
        rooms: roomsCopy,
        doors,
        windows,
        graphValidation,
      };
    });
  };

  // Primary Irregular Engine: Solver V2 (disjoint integer-mm cell partition — drives 2D, 3D, Share, Validator & Cost from ONE FloorPlanModel!)
  if (shouldUseSolverV2ForConfig(config)) {
    const v2 = solveIrregularConfigV2(config);
    if (v2.model.cells.length > 0) {
      return v2ResultToFloorLayouts(v2, config);
    }
  }

  // Primary Regular Engine: Parametric Typology Layout Engine v2 (zero-error guaranteed geometry & doors)
  const hasCustomFloors =
    Boolean(config.customRoomsByFloor && Object.keys(config.customRoomsByFloor).length > 0) ||
    Boolean(
      config.floorOverrides &&
        Object.values(config.floorOverrides).some(
          (ov) =>
            ov &&
            (Math.abs(ov.frontDelta || 0) > 0.01 ||
              Math.abs(ov.backDelta || 0) > 0.01 ||
              Math.abs(ov.leftDelta || 0) > 0.01 ||
              Math.abs(ov.rightDelta || 0) > 0.01 ||
              Math.abs(ov.splitShift || 0) > 0.01)
        )
    );
  const baseParametricLayouts = tryBuildParametricFloorLayouts(
    hasCustomFloors ? { ...config, customRoomsByFloor: undefined } : config
  );
  if (baseParametricLayouts && !hasCustomFloors) {
    return applyAnySwaps(baseParametricLayouts);
  }

  const W = Math.max(3.5, Math.min(18, config.landWidth));
  const D = Math.max(8, Math.min(30, config.landDepth));
  const setback = Math.max(0, Math.min(D - 6, config.frontSetback));
  const rearSetback =
    config.rearSetback != null
      ? Math.max(0, Math.min(Math.max(0, D - setback - 5.5), config.rearSetback))
      : 1.0; // Sân sau / Giếng trời 1.0m mặc định (0m khi xây hết đất / 2 mặt tiền!)
  const baseHouseD = Math.max(5.5, D - setback - rearSetback);
  const wallT = 0.18;

  const baseCenterZ = -D / 2 + rearSetback + baseHouseD / 2;
  const baseFrontZ = baseCenterZ + baseHouseD / 2;
  const baseBackZ = baseCenterZ - baseHouseD / 2;

  const floors = Math.max(1, Math.min(5, Math.round(config.floors)));
  const defaultSpecsByFloor = buildDefaultRoomSpecsByFloor(config);
  const layouts: FloorLayout[] = [];

  for (let f = 0; f < floors; f++) {
    const floorNum = f + 1;
    const ov = getFloorOverride(config, floorNum);
    const hasFloorOverride =
      Math.abs(ov.frontDelta) > 0.01 ||
      Math.abs(ov.backDelta) > 0.01 ||
      Math.abs(ov.leftDelta) > 0.01 ||
      Math.abs(ov.rightDelta) > 0.01 ||
      Math.abs(ov.splitShift || 0) > 0.01;
    // PER-FLOOR ISOLATION + IN-PLACE MERGE/DELETE PRESERVATION:
    // 1. If this floor was NOT explicitly customized and has no cantilever/wall override, keep the exact Parametric Engine v2 floor.
    // 2. If customized via delete/merge/rename/resize (without cantilever override), patch IN-PLACE on top of
    //    the Parametric Engine v2 floor so Hành lang, Cầu thang & all untouched rooms NEVER jump or rotate 90°!
    const customSpecsForFloor = config.customRoomsByFloor?.[floorNum];
    const hasCustomForThisFloor = Boolean(customSpecsForFloor && customSpecsForFloor.length > 0);
    if (baseParametricLayouts && !hasFloorOverride) {
      const baseFloor = baseParametricLayouts.find((fl) => fl.floor === floorNum);
      if (baseFloor && !hasCustomForThisFloor) {
        layouts.push(baseFloor);
        continue;
      }
      if (baseFloor && hasCustomForThisFloor && customSpecsForFloor && !customSpecsForFloor.some((s) => s.ensuiteParentId)) {
        const patchedInPlace = tryPatchParametricFloorInPlace(baseFloor, customSpecsForFloor, config);
        if (patchedInPlace) {
          layouts.push(patchedInPlace);
          continue;
        }
      }
    }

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

    const ensuiteBathrooms = specs.filter(
      (s) => s.type === 'bathroom' && s.ensuiteParentId && specs.some((p) => p.id === s.ensuiteParentId)
    );
    const ensuiteIdSet = new Set(ensuiteBathrooms.map((b) => b.id));
    const bathrooms = specs.filter((s) => s.type === 'bathroom' && !ensuiteIdSet.has(s.id));
    const mainRooms = specs.filter((s) => s.type !== 'bathroom');
    const rooms: RoomRect[] = [];

    const hasStairs = floors > 1;
    const stairPos = config.stairPosition || 'left';
    const stairScale = Math.max(0.75, Math.min(1.35, config.interior?.stairWidthScale ?? 1.0));
    let stairwell: FloorLayout['stairwell'] = undefined;

    // ================= SPECIAL CASE: FULL-LOT GROUND FLOOR INDOOR GARAGE (Tầng 1 làm hết đất gara + thang bộ + thang máy) =================
    if (f === 0 && mainRooms.length === 1 && mainRooms[0].type === 'garage-room' && bathrooms.length === 0) {
      const gSpec = mainRooms[0];
      if (hasStairs) {
        // Place compact staircase (+ elevator beside/behind it) tucked cleanly at the rear corner,
        // matching upper-floor shaft orientation so Tầng 1 & Tầng 2+ staircases ALWAYS face the exact same direction!
        const isWideLot = innerW >= 7.5;
        const stairCoreD = isWideLot
          ? round1(Math.min(3.6 * stairScale, innerD * 0.3))
          : Math.min(3.0, Math.max(2.3, innerD * 0.22 * stairScale));
        const stairCoreW = isWideLot
          ? Math.min(2.5, Math.max(2.0, innerW * 0.22 * stairScale))
          : Math.min(innerW * 0.44, Math.max(2.0, (config.hasElevator ? 3.2 : 2.2) * stairScale));
        const stairCx =
          stairPos === 'right'
            ? innerRight - stairCoreW / 2
            : stairPos === 'center'
              ? floorCenterX
              : innerLeft + stairCoreW / 2;
        const stairCz = innerBackZ + stairCoreD / 2;
        stairwell = {
          cx: stairCx,
          cz: stairCz,
          width: round1(stairCoreW),
          depth: round1(stairCoreD),
          orientation: isWideLot ? (stairPos === 'right' ? 'right-strip' : 'left-strip') : 'center-band',
        };
        const garageD = Math.max(4.0, innerD - stairCoreD);
        rooms.push({
          id: gSpec.id,
          floor: floorNum,
          type: gSpec.type,
          label: gSpec.label,
          cx: floorCenterX,
          cz: innerBackZ + stairCoreD + garageD / 2,
          width: round1(innerW),
          depth: round1(garageD),
          areaM2: round1(innerW * garageD),
        });
      } else {
        rooms.push({
          id: gSpec.id,
          floor: floorNum,
          type: gSpec.type,
          label: gSpec.label,
          cx: floorCenterX,
          cz: floorCenterZ,
          width: round1(innerW),
          depth: round1(innerD),
          areaM2: round1(innerW * innerD),
        });
      }

      const { doors, windows, graphValidation } = buildFloorDoorsWindowsAndValidate(
        config,
        floorNum,
        {
          minX,
          maxX,
          minZ,
          maxZ,
          width: round1(floorOuterW),
          depth: round1(floorOuterD),
        },
        rooms,
        undefined,
        stairwell
      );
      layouts.push({
        floor: floorNum,
        floorName: 'Tầng 1 (Gara ô tô & Thang)',
        bounds: {
          minX,
          maxX,
          minZ,
          maxZ,
          width: round1(floorOuterW),
          depth: round1(floorOuterD),
        },
        rooms,
        stairwell,
        doors,
        windows,
        graphValidation,
        totalAreaM2: round1(floorOuterW * floorOuterD),
        rearSetback: round1(Math.max(0, minZ - -D / 2)),
      });
      continue;
    }

    // ================= CASE A: WIDE VILLA / BIỆT THỰ 2D ARCHITECTURAL GRID (innerW >= 7.5m) =================
    // Area-budgeted layout: Living <= ~30-32% floor area, Corridor 1.2-1.4m, WC aspect ratio <= 2.5,
    // EVERY bedroom & WC opens directly onto Central Corridor (NEVER WC1 through WC2!),
    // Front balconies are packed as true full-width horizontal front strips (NEVER skinny vertical side rooms!),
    // and bedrooms NEVER get squished into bowling-alley strips (< 2.5m wide).
    if (innerW >= 7.5) {
      const hasWc = bathrooms.length > 0;

      // Extract any explicit front balcony room (e.g. "Ban công đua 1,2m ra đường") so it renders as a TRUE horizontal
      // full-width strip along the street edge (`innerFrontZ`) instead of eating half the Front Wing vertically!
      const explicitFrontBalcony = f > 0 ? mainRooms.find((r) => r.type === 'balcony') : undefined;
      const habitableMainRooms = explicitFrontBalcony
        ? mainRooms.filter((r) => r !== explicitFrontBalcony)
        : mainRooms;

      const balconyStripD = explicitFrontBalcony
        ? Math.max(1.2, Math.min(2.2, ov.frontDelta >= 0.8 ? ov.frontDelta : 1.4))
        : 0;
      const habitableFrontZ = innerFrontZ - balconyStripD;
      const habitableInnerD = Math.max(4.5, innerD - balconyStripD);

      if (explicitFrontBalcony && balconyStripD > 0) {
        rooms.push({
          id: explicitFrontBalcony.id,
          floor: floorNum,
          type: explicitFrontBalcony.type,
          label: explicitFrontBalcony.label,
          cx: floorCenterX,
          cz: innerFrontZ - balconyStripD / 2,
          width: round1(innerW),
          depth: round1(balconyStripD),
          areaM2: round1(innerW * balconyStripD),
        });
      }

      // Smart room assignment to Front Wing vs Back Wing
      const frontRooms: ExplicitRoomSpec[] = [];
      const backRooms: ExplicitRoomSpec[] = [];

      if (f === 0) {
        // Floor 1: Balance Front Wing so Living NEVER swallows 48-55% of the whole floor!
        // Put Living + Kitchen (or Altar) side-by-side in Front Wing when there are >= 3 main rooms,
        // so Living stays ~26-30% and Back Wing bedrooms each get >= 2.8m width!
        const livingSpec = habitableMainRooms.find((r) => r.type === 'living');
        const altarSpec = habitableMainRooms.find((r) => r.type === 'altar');
        const kitchenSpec = habitableMainRooms.find((r) => r.type === 'kitchen');
        const others = habitableMainRooms.filter((r) => r !== livingSpec && r !== altarSpec && r !== kitchenSpec);

        if (livingSpec) frontRooms.push(livingSpec);
        if (altarSpec) {
          frontRooms.push(altarSpec);
          if (kitchenSpec) backRooms.push(kitchenSpec);
        } else if (kitchenSpec && others.length >= 1) {
          // Put Kitchen alongside Living in Front Wing when there are bedrooms on Floor 1 (e.g. 1-story garden villa!)
          frontRooms.push(kitchenSpec);
        } else if (kitchenSpec) {
          // Only Living + Kitchen on Floor 1 -> Living in Front (capped <= 32% floor), Kitchen + Stair + WC in Back Wing!
          backRooms.push(kitchenSpec);
        }
        others.forEach((rm) => backRooms.push(rm));

        if (frontRooms.length === 0 && backRooms.length > 0) {
          frontRooms.push(backRooms.shift()!);
        }
        while (frontRooms.length > 3) {
          backRooms.unshift(frontRooms.pop()!);
        }
      } else {
        // Upper floors: Front Wing has full unobstructed width (`innerW`), while Back Wing shares width with Stairs & WC!
        // Therefore:
        // - 1 room -> Front: 1, Back: 0
        // - 2 rooms -> Front: 1, Back: 1 (e.g. Floor 2: Pool in Front, Gym in Back)
        // - 3 rooms -> Front: 2, Back: 1 (e.g. Floor 3: Master + PN2 in Front, PN3 in Back — EVERY bedroom >= 3.2m wide!)
        // - 4+ rooms -> Front gets ceil((n+1)/2) (up to 3) so Back Wing NEVER gets crushed into skinny strips!
        const nHab = habitableMainRooms.length;
        const frontCount =
          nHab <= 1 ? nHab : nHab === 2 ? 1 : Math.min(3, Math.ceil((nHab + 1) / 2));
        habitableMainRooms.forEach((rm, idx) => {
          if (idx < frontCount) frontRooms.push(rm);
          else backRooms.push(rm);
        });
      }

      // Dedicated Central Corridor (1.2m - 1.4m max):
      // Enabled on upper floors AND on 1-story multi-room/multi-WC villas (e.g. garden-villa-1f) so EVERY bedroom & WC has direct corridor access!
      const needsCorridor =
        (f > 0 || backRooms.length >= 2 || bathrooms.length >= 2 || (f === 0 && backRooms.length >= 1 && hasWc)) &&
        habitableInnerD >= 6.4 &&
        frontRooms.length > 0 &&
        (backRooms.length > 0 || hasWc || hasStairs);
      const corridorD = needsCorridor ? (W >= 8.0 ? 1.35 : 1.2) : 0;
      const usableD = habitableInnerD - corridorD;

      // Area budget: if Front Wing has only 1 room (e.g. solo Living or Master), cap frontRowD to 35% of usableD so Living stays <= 32% of floor!
      const defaultFrontRatio = frontRooms.length === 1 && f === 0 ? 0.35 : frontRooms.length === 1 ? 0.44 : 0.48;
      const frontRowD = Math.max(2.7, Math.min(usableD - 2.7, usableD * defaultFrontRatio + shift * 0.35));
      const backRowD = Math.max(2.7, usableD - frontRowD);
      const backRowCz = innerBackZ + backRowD / 2;
      const frontRowCz = habitableFrontZ - frontRowD / 2;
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

      // Pack BACK WING:
      // Expert architectural sizing:
      // - Keep WC compact & well-proportioned; if 2 WCs and backRowD >= 4.4m, stack the 2 WCs neatly along Z in ONE compact column
      //   so there is ZERO empty dead void behind the WCs AND back bedrooms stay spacious (>= 3.0m wide)!
      // - Lock stairwell horizontal slot to match untouched Parametric Engine v2 floors (vertical shaft alignment across floors!)
      const denseBackWing = backRooms.length >= 2 && hasStairs && hasWc;
      const stackTwoWcsVertically = bathrooms.length >= 2 && backRowD >= 4.4;
      const maxWcWeight = bathrooms.reduce((m, b) => Math.max(m, b.weight ?? 1.0), 1.0);
      const minWcWForRatio = denseBackWing ? 1.45 : Math.max(1.5, backRowD / 2.6);
      const baseSingleWcW = denseBackWing
        ? Math.min(1.65, Math.max(1.42, config.interior?.wcWidth ?? 1.5))
        : Math.min(2.15, Math.max(minWcWForRatio, innerW * 0.2));
      const singleWcW =
        maxWcWeight > 1.15
          ? Math.min(innerW * 0.34, Math.max(baseSingleWcW, baseSingleWcW * maxWcWeight))
          : baseSingleWcW;
      const wcTotalW = hasWc
        ? stackTwoWcsVertically
          ? Math.min(innerW * 0.26, Math.max(1.75, singleWcW))
          : Math.min(innerW * 0.36, bathrooms.length >= 2 ? Math.max(2.8, bathrooms.length * 1.45) : singleWcW)
        : 0;
      const stairCoreW = hasStairs
        ? denseBackWing
          ? Math.min(2.05, Math.max(1.8, innerW * 0.21 * stairScale))
          : Math.min(2.5, Math.max(2.0, innerW * 0.22 * stairScale))
        : 0;
      const backRightLimit = hasWc ? innerRight - wcTotalW : innerRight;
      const backAvailW = Math.max(2.4, backRightLimit - innerLeft);

      // Respect user's explicit `config.stairPosition` ('left' | 'center' | 'right') FIRST so clicking Left/Center/Right ALWAYS moves the staircase!
      const refStair = baseParametricLayouts?.find((fl) => fl.stairwell)?.stairwell;
      const inferredStairSide: 'left' | 'center' | 'right' =
        config.stairPosition ||
        (refStair
          ? refStair.cx < floorCenterX - innerW * 0.16
            ? 'left'
            : refStair.cx > floorCenterX + innerW * 0.16
            ? 'right'
            : 'center'
          : 'center');

      // When user places Staircase on the FAR RIGHT, flip WC column to the LEFT side so Staircase truly sits on the far right!
      const wcOnLeft = hasWc && inferredStairSide === 'right';
      const backLeftStart = wcOnLeft ? innerLeft + wcTotalW : innerLeft;
      const backRightEnd = hasWc && !wcOnLeft ? innerRight - wcTotalW : innerRight;
      const backAvailWActual = Math.max(2.4, backRightEnd - backLeftStart);

      // Build ordered horizontal slots in the Back Wing: [leftRooms..., STAIRWELL, rightRooms...]
      const stairSlotIdx =
        !hasStairs
          ? -1
          : inferredStairSide === 'left'
          ? 0
          : inferredStairSide === 'right'
          ? backRooms.length
          : backRooms.length === 1
          ? 1
          : Math.floor(backRooms.length / 2);

      const backRoomTotalAreaW = Math.max(1.8, backAvailWActual - stairCoreW);
      // Give Bedrooms priority width weight (>= 1.25) so a bedroom ALWAYS fits a queen bed comfortably!
      const bWeights = backRooms.map((r) => {
        const baseW = Math.max(0.65, Math.min(2.0, r.weight ?? 1.0));
        return r.type === 'bedroom' ? Math.max(1.28, baseW) : r.type === 'storage' ? Math.min(0.75, baseW) : baseW;
      });
      const bTotalWeight = bWeights.reduce((a, b) => a + b, 0) || 1;

      let bx = backLeftStart;
      for (let slot = 0; slot <= backRooms.length; slot++) {
        if (slot === stairSlotIdx && hasStairs) {
          const stairD = round1(Math.min(backRowD, 3.6 * stairScale));
          // Vertical shaft alignment: when Floor 1 has no central corridor on a multi-story wide house,
          // keep stairwell Z aligned with the upper-floor central-corridor shaft so Tầng 1 & Tầng 2+ stack plumb!
          const estUpperCorrD = W >= 8.0 ? 1.35 : 1.2;
          const estUpperBackD = Math.max(2.7, (innerD - estUpperCorrD) * 0.56);
          const idealShaftCz = innerBackZ + estUpperBackD - stairD / 2;
          const canUseShaftCz =
            !needsCorridor &&
            f === 0 &&
            floors > 1 &&
            idealShaftCz - stairD / 2 >= innerBackZ + 0.05 &&
            idealShaftCz + stairD / 2 <= innerBackZ + backRowD - 0.05;
          // Align staircase landing FLUSH against the central corridor so entry from Hành lang chung is 100% open!
          const stairCz = needsCorridor
            ? innerBackZ + backRowD - stairD / 2
            : canUseShaftCz
              ? idealShaftCz
              : backRowCz;
          stairwell = {
            cx: bx + stairCoreW / 2,
            cz: stairCz,
            width: round1(stairCoreW),
            depth: stairD,
            orientation: inferredStairSide === 'right' ? 'right-strip' : 'left-strip',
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

      // Pack WC(s): either stacked cleanly along Z (front WC opens onto corridor, rear WC en-suite to adjacent bedroom — ZERO dead corner void!)
      // OR side-by-side when backRowD is shallow (< 4.4m).
      if (hasWc) {
        const wcBaseLeft = wcOnLeft ? innerLeft : innerRight - wcTotalW;
        if (stackTwoWcsVertically) {
          const eachWcD = round1(backRowD / bathrooms.length);
          bathrooms.forEach((wc, idx) => {
            // idx 0 touches central corridor (front of back-wing), idx 1 fills rear half cleanly
            const wcCz = innerBackZ + backRowD - eachWcD * (idx + 0.5);
            rooms.push({
              id: wc.id,
              floor: floorNum,
              type: wc.type,
              label: wc.label,
              cx: wcBaseLeft + wcTotalW / 2,
              cz: wcCz,
              width: round1(wcTotalW),
              depth: eachWcD,
              areaM2: round1(wcTotalW * eachWcD),
            });
          });
        } else {
          const eachWcW = wcTotalW / bathrooms.length;
          const wcD = Math.min(backRowD, Math.max(1.8, eachWcW * 2.35));
          const wcCz = needsCorridor ? innerBackZ + backRowD - wcD / 2 : innerBackZ + wcD / 2;
          bathrooms.forEach((wc, idx) => {
            rooms.push({
              id: wc.id,
              floor: floorNum,
              type: wc.type,
              label: wc.label,
              cx: wcBaseLeft + eachWcW / 2 + idx * eachWcW,
              cz: wcCz,
              width: round1(eachWcW),
              depth: round1(wcD),
              areaM2: round1(eachWcW * wcD),
            });
          });
        }
      }

      const bounds = {
        minX: floorCenterX - floorOuterW / 2,
        maxX: floorCenterX + floorOuterW / 2,
        minZ: floorCenterZ - floorOuterD / 2,
        maxZ: floorCenterZ + floorOuterD / 2,
        width: round1(floorOuterW),
        depth: round1(floorOuterD),
      };
      const { doors, windows, graphValidation } = buildFloorDoorsWindowsAndValidate(
        config,
        floorNum,
        bounds,
        rooms,
        corridor,
        stairwell
      );

      layouts.push({
        floor: floorNum,
        floorName: floorNum === 1 ? 'Tầng 1 (Trệt)' : `Tầng ${floorNum}`,
        totalAreaM2: round1(floorOuterW * floorOuterD),
        rearSetback,
        bounds,
        stairwell,
        corridor,
        rooms,
        doors,
        windows,
        graphValidation,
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
      } else if ((mainRooms.length >= 2 || (mainRooms.length === 1 && hasWc)) && innerD >= 6.8) {
        // STRAIGHT-SPINE NARROW TOWNHOUSE CUSTOM FLOOR PACKER (matches Layout Engine v2!):
        // Left spine: Straight Hành lang (1.0–1.4m) running through core AND down to rear rooms/balcony.
        // Right of corridor in middle core: Cầu thang (front-right) + WC (rear-right, >=1.35x2.1m) + optional Giếng trời kỹ thuật!
        useCenterBand = true;
        const rearBalconies = mainRooms.filter((s) => s.type === 'balcony');
        const habitableRooms = mainRooms.filter((s) => s.type !== 'balcony' && s.type !== 'hallway');
        const listToPack = habitableRooms.length > 0 ? habitableRooms : mainRooms;

        const corrW = Math.max(
          1.0,
          Math.min(
            1.4,
            config.interior?.hallwayWidth ??
              (listToPack.length >= 3
                ? Math.max(1.0, Math.min(1.08, innerW * 0.22))
                : Math.max(1.0, Math.min(1.18, innerW * 0.23)))
          )
        );
        const rightW = Math.max(2.2, innerW - corrW);

        const stairD =
          listToPack.length >= 3
            ? Math.min(1.72, Math.max(1.52, innerD * 0.145 * stairScale))
            : Math.min(1.95, Math.max(1.6, innerD * 0.165 * stairScale));
        const wcD = hasWc
          ? listToPack.length >= 3
            ? Math.min(1.42, Math.max(1.28, config.interior?.wcWidth ?? innerD * 0.12))
            : Math.min(1.65, Math.max(1.35, config.interior?.wcWidth ?? innerD * 0.135))
          : 0;
        const bandD = stairD + wcD;

        // When 3+ habitable rooms are packed on a narrow townhouse floor, only keep rear balcony if there is plenty of depth;
        // otherwise give that ~0.9m back to rear bedrooms so every bedroom stays >= 9.2m² (no cramped 7m² strips!).
        const balconyD =
          rearBalconies.length > 0 && innerD - bandD >= (listToPack.length >= 3 ? 9.8 : 5.5)
            ? 1.1
            : 0;
        const usableHabD = Math.max(4.4, innerD - bandD - balconyD);
        // Reserve 1 primary front room (~40-48% of usable habitable depth) and rear rooms behind core
        const frontRatio = listToPack.length <= 2 ? 0.48 : 0.40;
        const minRearNeeded = listToPack.length >= 3 ? Math.min(usableHabD * 0.60, 5.2) : 2.3;
        const frontD = Math.max(2.9, Math.min(usableHabD - minRearNeeded, usableHabD * frontRatio + shift * 0.25));
        centerBandFrontZ = innerFrontZ - frontD;
        centerBandBackZ = centerBandFrontZ - bandD;

        const rearZoneD = Math.max(1.8, centerBandBackZ - innerBackZ - balconyD);
        const extendCorrToRear = rearBalconies.length > 0 || listToPack.length >= 2;
        const fullCorrBackZ = extendCorrToRear ? innerBackZ + balconyD : centerBandBackZ;
        const fullCorrD = Math.max(bandD, centerBandFrontZ - fullCorrBackZ);

        narrowCorridor = {
          cx: innerLeft + corrW / 2,
          cz: (centerBandFrontZ + fullCorrBackZ) / 2,
          width: round1(corrW),
          depth: round1(fullCorrD),
        };

        // Stairwell on front-right of core
        stairwell = {
          cx: innerLeft + corrW + rightW / 2,
          cz: centerBandFrontZ - stairD / 2,
          width: round1(rightW),
          depth: round1(stairD),
          orientation: 'center-band',
        };

        // WC on rear-right of core (opening directly onto left Hành lang!) + Giếng trời kỹ thuật if extra width
        midBandHasWc = hasWc;
        if (hasWc) {
          const idealWcW = Math.min(rightW, Math.max(1.85, wcD * 2.15));
          const extraW = rightW - idealWcW;
          const actualWcW = extraW > 0.28 ? idealWcW : rightW;
          const shaftW = extraW > 0.28 ? extraW : 0;
          const eachWcW = actualWcW / bathrooms.length;
          bathrooms.forEach((wc, idx) => {
            rooms.push({
              id: wc.id,
              floor: floorNum,
              type: wc.type,
              label: wc.label,
              cx: innerLeft + corrW + eachWcW / 2 + idx * eachWcW,
              cz: centerBandBackZ + wcD / 2,
              width: round1(eachWcW),
              depth: round1(wcD),
              areaM2: round1(eachWcW * wcD),
            });
          });
          if (shaftW > 0.25) {
            rooms.push({
              id: `f${floorNum}-lightwell-tech`,
              floor: floorNum,
              type: 'skylight',
              label: 'Giếng trời kỹ thuật',
              cx: innerRight - shaftW / 2,
              cz: centerBandBackZ + wcD / 2,
              width: round1(shaftW),
              depth: round1(wcD),
              areaM2: round1(shaftW * wcD),
            });
          }
        }

        // Front room (full width, opens directly to Hành lang)
        const frontSpec = listToPack[0];
        if (frontSpec) {
          rooms.push({
            id: frontSpec.id,
            floor: floorNum,
            type: frontSpec.type,
            label: frontSpec.label,
            cx: floorCenterX,
            cz: innerFrontZ - frontD / 2,
            width: round1(innerW),
            depth: round1(frontD),
            areaM2: round1(innerW * frontD),
          });
        }

        // Rear rooms placed along the right of Hành lang so EVERY room opens directly onto Hành lang!
        const rearSpecs = listToPack.slice(1);
        if (rearSpecs.length > 0) {
          const rearW = extendCorrToRear ? rightW : innerW;
          const rearCx = extendCorrToRear ? innerLeft + corrW + rightW / 2 : floorCenterX;
          const allRearBedrooms = rearSpecs.length >= 2 && rearSpecs.every((r) => r.type === 'bedroom');
          const effWeight = (r: ExplicitRoomSpec) => (allRearBedrooms ? 1.0 : Math.max(0.75, r.weight ?? 1));
          const totalWt = rearSpecs.reduce((s, r) => s + effWeight(r), 0) || 1;
          let curZ = centerBandBackZ;
          const rearLimitZ = innerBackZ + balconyD;
          rearSpecs.forEach((spec, idx) => {
            const d =
              idx === rearSpecs.length - 1
                ? Math.max(1.8, curZ - rearLimitZ)
                : Math.max(1.8, rearZoneD * (effWeight(spec) / totalWt));
            rooms.push({
              id: spec.id,
              floor: floorNum,
              type: spec.type,
              label: spec.label,
              cx: rearCx,
              cz: curZ - d / 2,
              width: round1(rearW),
              depth: round1(d),
              areaM2: round1(rearW * d),
            });
            curZ -= d;
          });
        }

        // Rear balcony / Sân phơi at very back, opening directly from Hành lang!
        if (balconyD > 0 && rearBalconies.length > 0) {
          const bSpec = rearBalconies[0];
          rooms.push({
            id: bSpec.id,
            floor: floorNum,
            type: 'balcony',
            label: bSpec.label,
            cx: floorCenterX,
            cz: innerBackZ + balconyD / 2,
            width: round1(innerW),
            depth: round1(balconyD),
            areaM2: round1(innerW * balconyD),
          });
        }

        // Build doors/windows & finish this custom narrow floor immediately!
        const floorBounds: FloorLayout['bounds'] = {
          minX,
          maxX,
          minZ,
          maxZ,
          width: round1(floorOuterW),
          depth: round1(floorOuterD),
        };
        const { doors, windows, graphValidation } = buildFloorDoorsWindowsAndValidate(
          config,
          floorNum,
          floorBounds,
          rooms,
          narrowCorridor,
          stairwell
        );
        layouts.push({
          floor: floorNum,
          floorName: `Tầng ${floorNum}`,
          totalAreaM2: round1(floorOuterW * floorOuterD),
          bounds: floorBounds,
          rearSetback: round1(rearSetback),
          stairwell,
          corridor: narrowCorridor,
          rooms,
          doors,
          windows,
          graphValidation,
        });
        continue;
      } else if (stairPos === 'right') {
        const coreW = Math.min(2.2, Math.max(1.5, innerW * 0.28 * stairScale));
        const landingW = mainRooms.length > 0 && innerW - coreW >= 3.0 ? 1.1 : 0;
        availRight = innerRight - coreW - landingW;
        const coreD = Math.min(3.4, Math.max(2.4, innerD * 0.36 * stairScale));
        stairwell = {
          cx: innerRight - coreW / 2,
          cz: floorCenterZ,
          width: round1(coreW),
          depth: round1(coreD),
          orientation: 'right-strip',
        };
        if (landingW > 0) {
          narrowCorridor = {
            cx: innerRight - coreW - landingW / 2,
            cz: floorCenterZ,
            width: round1(landingW),
            depth: round1(innerD),
          };
        }
      } else {
        const coreW = Math.min(2.2, Math.max(1.5, innerW * 0.28 * stairScale));
        const landingW = mainRooms.length > 0 && innerW - coreW >= 3.0 ? 1.1 : 0;
        availLeft = innerLeft + coreW + landingW;
        const coreD = Math.min(3.4, Math.max(2.4, innerD * 0.36 * stairScale));
        stairwell = {
          cx: innerLeft + coreW / 2,
          cz: floorCenterZ,
          width: round1(coreW),
          depth: round1(coreD),
          orientation: 'left-strip',
        };
        if (landingW > 0) {
          narrowCorridor = {
            cx: innerLeft + coreW + landingW / 2,
            cz: floorCenterZ,
            width: round1(landingW),
            depth: round1(innerD),
          };
        }
      }
    }

    const availW = Math.max(2.2, availRight - availLeft);
    const availCenterX = (availLeft + availRight) / 2;

    const remainingWc = hasWc && !midBandHasWc;
    const wcW = Math.min(1.85, Math.max(1.3, availW * 0.28));
    const mainStripW = remainingWc ? Math.max(1.8, availW - wcW) : availW;

    // Pack main rooms cleanly WITHOUT overlapping the stairwell core, preserving ergonomic room ratios & hallway!
    if (mainRooms.length > 0) {
      if (useCenterBand) {
        const isRearBand = Math.abs(centerBandBackZ - innerBackZ) < 0.2;
        // Separate rear balconies/terraces (compact 1.25m depth) & explicit hallway specs from habitable rooms
        const rearBalconies = mainRooms.filter((s) => s.type === 'balcony');
        const habitableRooms = mainRooms.filter((s) => s.type !== 'balcony' && s.type !== 'hallway');
        const listToPack = habitableRooms.length > 0 ? habitableRooms : mainRooms;

        const frontCount = isRearBand
          ? listToPack.length
          : listToPack.length <= 2
          ? 1
          : Math.min(2, Math.ceil(listToPack.length / 2));
        const frontRooms = listToPack.slice(0, frontCount);
        const backRooms = listToPack.slice(frontCount);

        const frontZoneD = Math.max(2.2, innerFrontZ - centerBandFrontZ);
        const rawBackZoneD = isRearBand ? 0 : Math.max(2.0, centerBandBackZ - innerBackZ);
        const balconyD = !isRearBand && rearBalconies.length > 0 && rawBackZoneD >= 3.4 ? 1.25 : 0;
        const backZoneD = Math.max(1.8, rawBackZoneD - balconyD);

        // Pack FRONT zone: 1 room gets full width; 2 rooms pack side-by-side if wide enough (>=4.6m) else weighted depth (>=2.0m each)
        if (frontRooms.length === 1) {
          const spec = frontRooms[0];
          rooms.push({
            id: spec.id,
            floor: floorNum,
            type: spec.type,
            label: spec.label,
            cx: availCenterX,
            cz: innerFrontZ - frontZoneD / 2,
            width: round1(availW),
            depth: round1(frontZoneD),
            areaM2: round1(availW * frontZoneD),
          });
        } else if (frontRooms.length === 2 && availW >= 4.4 && frontZoneD < 4.5) {
          // Side-by-side in front zone so neither room becomes a narrow 1.7m horizontal strip!
          const w0 = Math.max(0.7, frontRooms[0].weight ?? 1);
          const w1 = Math.max(0.7, frontRooms[1].weight ?? 1);
          const rw0 = availW * (w0 / (w0 + w1));
          const rw1 = availW - rw0;
          rooms.push({
            id: frontRooms[0].id,
            floor: floorNum,
            type: frontRooms[0].type,
            label: frontRooms[0].label,
            cx: availLeft + rw0 / 2,
            cz: innerFrontZ - frontZoneD / 2,
            width: round1(rw0),
            depth: round1(frontZoneD),
            areaM2: round1(rw0 * frontZoneD),
          });
          rooms.push({
            id: frontRooms[1].id,
            floor: floorNum,
            type: frontRooms[1].type,
            label: frontRooms[1].label,
            cx: availLeft + rw0 + rw1 / 2,
            cz: innerFrontZ - frontZoneD / 2,
            width: round1(rw1),
            depth: round1(frontZoneD),
            areaM2: round1(rw1 * frontZoneD),
          });
        } else {
          const fTotalW = frontRooms.reduce((s, r) => s + Math.max(0.6, r.weight ?? 1), 0) || 1;
          let curZ = innerFrontZ;
          frontRooms.forEach((spec, i) => {
            const slotD =
              i === frontRooms.length - 1
                ? Math.max(1.8, curZ - centerBandFrontZ)
                : Math.max(1.9, frontZoneD * (Math.max(0.6, spec.weight ?? 1) / fTotalW));
            rooms.push({
              id: spec.id,
              floor: floorNum,
              type: spec.type,
              label: spec.label,
              cx: availCenterX,
              cz: curZ - slotD / 2,
              width: round1(availW),
              depth: round1(slotD),
              areaM2: round1(availW * slotD),
            });
            curZ -= slotD;
          });
        }

        // Pack REAR zone with proportional weights + compact rear balcony strip
        if (backRooms.length > 0 && !isRearBand) {
          const rTotalW = remainingWc ? mainStripW : availW;
          const rLeft = availLeft;
          if (backRooms.length === 2 && rTotalW >= 4.4 && backZoneD < 4.5) {
            const w0 = Math.max(0.7, backRooms[0].weight ?? 1);
            const w1 = Math.max(0.7, backRooms[1].weight ?? 1);
            const rw0 = rTotalW * (w0 / (w0 + w1));
            const rw1 = rTotalW - rw0;
            rooms.push({
              id: backRooms[0].id,
              floor: floorNum,
              type: backRooms[0].type,
              label: backRooms[0].label,
              cx: rLeft + rw0 / 2,
              cz: centerBandBackZ - backZoneD / 2,
              width: round1(rw0),
              depth: round1(backZoneD),
              areaM2: round1(rw0 * backZoneD),
            });
            rooms.push({
              id: backRooms[1].id,
              floor: floorNum,
              type: backRooms[1].type,
              label: backRooms[1].label,
              cx: rLeft + rw0 + rw1 / 2,
              cz: centerBandBackZ - backZoneD / 2,
              width: round1(rw1),
              depth: round1(backZoneD),
              areaM2: round1(rw1 * backZoneD),
            });
          } else {
            const bTotalWt = backRooms.reduce((s, r) => s + Math.max(0.6, r.weight ?? 1), 0) || 1;
            let curZ = centerBandBackZ;
            const rearLimitZ = innerBackZ + balconyD;
            backRooms.forEach((spec, i) => {
              const slotD =
                i === backRooms.length - 1
                  ? Math.max(1.8, curZ - rearLimitZ)
                  : Math.max(1.9, backZoneD * (Math.max(0.6, spec.weight ?? 1) / bTotalWt));
              rooms.push({
                id: spec.id,
                floor: floorNum,
                type: spec.type,
                label: spec.label,
                cx: rLeft + rTotalW / 2,
                cz: curZ - slotD / 2,
                width: round1(rTotalW),
                depth: round1(slotD),
                areaM2: round1(rTotalW * slotD),
              });
              curZ -= slotD;
            });
          }
        }

        if (balconyD > 0 && rearBalconies.length > 0) {
          const bSpec = rearBalconies[0];
          rooms.push({
            id: bSpec.id,
            floor: floorNum,
            type: 'balcony',
            label: bSpec.label,
            cx: availCenterX,
            cz: innerBackZ + balconyD / 2,
            width: round1(availW),
            depth: round1(balconyD),
            areaM2: round1(availW * balconyD),
          });
        }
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

    const bounds = {
      minX: floorCenterX - floorOuterW / 2,
      maxX: floorCenterX + floorOuterW / 2,
      minZ: floorCenterZ - floorOuterD / 2,
      maxZ: floorCenterZ + floorOuterD / 2,
      width: round1(floorOuterW),
      depth: round1(floorOuterD),
    };
    const { doors, windows, graphValidation } = buildFloorDoorsWindowsAndValidate(
      config,
      floorNum,
      bounds,
      rooms,
      narrowCorridor,
      stairwell
    );

    layouts.push({
      floor: floorNum,
      floorName: floorNum === 1 ? 'Tầng 1 (Trệt)' : `Tầng ${floorNum}`,
      totalAreaM2: round1(floorOuterW * floorOuterD),
      rearSetback,
      bounds,
      stairwell,
      corridor: narrowCorridor,
      rooms,
      doors,
      windows,
      graphValidation,
    });
  }

  // Vertical Shaft Alignment Guarantee for Full-Lot Floor 1 Garage:
  // Ensure Floor 1's staircase (+ elevator behind it) stacks 100% plumb with Floor 2's stairwell (exact cx, cz, width, depth, orientation)!
  if (
    layouts.length >= 2 &&
    layouts[0].stairwell &&
    layouts[1].stairwell &&
    layouts[0].rooms.length === 1 &&
    layouts[0].rooms[0].type === 'garage-room'
  ) {
    const f1 = layouts[0];
    const sw2 = layouts[1].stairwell;
    const f1InnerMinX = f1.bounds.minX + wallT;
    const f1InnerMaxX = f1.bounds.maxX - wallT;
    const f1InnerMinZ = f1.bounds.minZ + wallT;
    const f1InnerMaxZ = f1.bounds.maxZ - wallT;
    const fitsInF1 =
      sw2.cx - sw2.width / 2 >= f1InnerMinX - 0.1 &&
      sw2.cx + sw2.width / 2 <= f1InnerMaxX + 0.1 &&
      sw2.cz - sw2.depth / 2 >= f1InnerMinZ - 0.1 &&
      sw2.cz + sw2.depth / 2 <= f1InnerMaxZ - 3.6;
    if (fitsInF1) {
      f1.stairwell = { ...sw2 };
      const gRoom = f1.rooms[0];
      const swFrontZ = sw2.cz + sw2.depth / 2;
      const newGarageD = Math.max(4.0, f1InnerMaxZ - swFrontZ);
      gRoom.cz = swFrontZ + newGarageD / 2;
      gRoom.depth = round1(newGarageD);
      gRoom.areaM2 = round1(gRoom.width * newGarageD);
    }
  }

  return applyAnySwaps(layouts);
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
  const setback = Math.max(0, Math.min(D - 6, next.frontSetback));
  const rearSetback = next.rearSetback != null ? Math.max(0, Math.min(5, next.rearSetback)) : 1.0;
  const usableFloorArea = Math.max(20, (W - 0.36) * Math.max(5.5, D - setback - rearSetback - 0.36));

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
      const rawList = next.customRoomsByFloor[f];
      if (!rawList || rawList.length === 0) continue;
      const floorOv = next.floorOverrides?.[f];
      const extraDepth = Math.max(0, (floorOv?.frontDelta || 0) + (floorOv?.backDelta || 0));
      const floorNetArea = Math.max(16, netRoomArea + extraDepth * Math.max(3.2, W - 0.36));
      const floorMaxMain = Math.max(3, Math.min(4, Math.floor(floorNetArea / 9.5)));
      const clampedList = rawList.map((r) => ({
        ...r,
        weight: Math.max(0.65, Math.min(1.9, r.weight ?? 1.0)),
      }));
      const mains = clampedList.filter((r) => r.type !== 'bathroom');
      const baths = clampedList.filter((r) => r.type === 'bathroom').slice(0, 2);

      if (mains.length > floorMaxMain) {
        // Smart spill priority: evict low-priority filler rooms (storage/laundry/skylight) FIRST,
        // NEVER evict the newly added primary room (last element) while keeping a storage closet!
        const excessCount = mains.length - floorMaxMain;
        const removableIdxs: number[] = [];
        // Priority 1: storage / laundry / skylight
        mains.forEach((rm, idx) => {
          if (removableIdxs.length < excessCount && (rm.type === 'storage' || rm.type === 'laundry' || rm.type === 'skylight')) {
            removableIdxs.push(idx);
          }
        });
        // Priority 2: older non-essential rooms (excluding living, kitchen, altar, and the newest requested room at the end)
        for (let idx = mains.length - 2; idx >= 0 && removableIdxs.length < excessCount; idx--) {
          if (removableIdxs.includes(idx)) continue;
          if (mains[idx].type !== 'living' && mains[idx].type !== 'kitchen' && mains[idx].type !== 'altar') {
            removableIdxs.push(idx);
          }
        }
        // Fallback: spill from end if still over limit
        for (let idx = mains.length - 1; idx >= 0 && removableIdxs.length < excessCount; idx--) {
          if (!removableIdxs.includes(idx)) removableIdxs.push(idx);
        }
        const removeSet = new Set(removableIdxs);
        const keep = mains.filter((_, idx) => !removeSet.has(idx));
        const spill = mains.filter((rm, idx) => removeSet.has(idx) && rm.type !== 'storage');
        spill.forEach((sp) => overflowBedrooms.push(sp));
        repaired[f] = [...keep, ...baths];
        repairNotes.push(`Tối ưu lại mặt bằng Tầng ${f} (nhường diện tích phòng phụ) để giữ phòng mới rộng thoáng`);
      } else {
        repaired[f] = [...mains, ...baths];
      }
    }

    // Preserve & validate Mezzanine custom rooms (floor = 1.5) when hasMezzanine is active!
    const rawMez = next.customRoomsByFloor[1.5];
    if (next.hasMezzanine && rawMez && rawMez.length > 0) {
      repaired[1.5] = rawMez.slice(0, 4).map((r) => ({
        ...r,
        weight: Math.max(0.65, Math.min(1.9, r.weight ?? 1.0)),
      }));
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
    next.customRoomsByFloor = Object.keys(repaired).length > 0 ? repaired : undefined;
  }

  return { config: next, repairNotes };
}
