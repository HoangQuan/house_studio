import {
  FloorDoor,
  FloorLayout,
  FloorWindow,
  HouseConfig,
  RoomRect,
  StairwellRect,
} from '../../types/house';
import { EngineDesign, EngineFloor, engineKindToRoomType } from './types';
import { buildEngineDesign } from './typologies';
import { houseConfigToProgram } from './router';
import { validateEngineDesign } from './validator';

const round1 = (n: number) => Math.round(n * 10) / 10;
const WALL_T = 0.18;

/**
 * Determines whether a HouseConfig should use the Parametric Layout Engine v2 (Đợt 1 + Đợt 2).
 *
 * Hybrid rule:
 *  - Handles rectangular townhouses, villas, 1-story, elevator, lightwell, pool,
 *    L-shape (`nha_chu_l`), semi-basement (`nha_ban_ham`), mezzanine (`nha_tang_lung`),
 *    and irregular polygons (`dat_meo` via MIAR polygon solver)!
 *  - Falls back to legacy custom-room packer ONLY when the user/AI explicitly set
 *    `customRoomsByFloor` or `layoutPattern === 'rear-stair'`.
 */
export function shouldUseParametricEngine(config: HouseConfig): boolean {
  if (config.layoutPattern === 'rear-stair') return false;
  if (config.customRoomsByFloor && Object.keys(config.customRoomsByFloor).length > 0) {
    return false;
  }
  return true;
}

function convertSingleEngineFloor(
  engFloor: EngineFloor,
  design: EngineDesign,
  config: HouseConfig,
  baseMinX: number,
  baseMaxX: number,
  baseMinZ: number,
  baseMaxZ: number,
  floorNameOverride: string | undefined,
  floorErrors: string[]
): FloorLayout {
  const ov = engFloor.floor >= 1 && Number.isInteger(engFloor.floor)
    ? config.floorOverrides?.[engFloor.floor]
    : undefined;
  const frontDelta = ov?.frontDelta ?? 0;
  const backDelta = ov?.backDelta ?? 0;
  const leftDelta = ov?.leftDelta ?? 0;
  const rightDelta = ov?.rightDelta ?? 0;

  const minX = baseMinX - leftDelta;
  const maxX = baseMaxX + rightDelta;
  const minZ = baseMinZ - backDelta;
  const maxZ = baseMaxZ + frontDelta;
  const outerW = Math.max(3.2, maxX - minX);
  const outerD = Math.max(4.5, maxZ - minZ);
  const innerLeft = minX + WALL_T;
  const innerRight = maxX - WALL_T;
  const innerFrontZ = maxZ - WALL_T;
  const innerBackZ = minZ + WALL_T;
  const innerW = Math.max(2.8, outerW - WALL_T * 2);
  const innerD = Math.max(4.1, outerD - WALL_T * 2);

  const sx = innerW / design.houseW;
  const sy = innerD / design.houseD;

  // Respect user's `stairPosition` ('left' | 'center' | 'right') & `stairWidthScale` (0.75..1.35) cleanly on ALL floors!
  // Determine consistent mirrorX from Floor 1's stairwell so ALL floors stay 100% vertically aligned!
  const refStairEng =
    design.floors[0]?.rooms.find((r) => r.kind === 'stair') ||
    engFloor.rooms.find((r) => r.kind === 'stair');
  const desiredStairPos = config.stairPosition;
  let mirrorX = false;
  if (refStairEng && desiredStairPos && desiredStairPos !== 'center') {
    const stairCenterNorm = (refStairEng.x + refStairEng.w / 2) / Math.max(1, design.houseW);
    if (desiredStairPos === 'left' && stairCenterNorm > 0.52) mirrorX = true;
    if (desiredStairPos === 'right' && stairCenterNorm < 0.48) mirrorX = true;
  }

  const toWorldXRaw = (ex: number) => innerLeft + ex * sx;
  const toWorldX = (ex: number) => (mirrorX ? innerRight - ex * sx : toWorldXRaw(ex));
  const toWorldZ = (ey: number) => innerFrontZ - ey * sy;

  let stairwell: StairwellRect | undefined;
  let corridor: FloorLayout['corridor'];
  const rooms: RoomRect[] = [];
  const roomIdByName = new Map<string, string>();

  for (const er of engFloor.rooms) {
    const w = er.w * sx;
    const d = er.d * sy;
    const worldMinX = mirrorX ? innerRight - (er.x + er.w) * sx : innerLeft + er.x * sx;
    const cx = worldMinX + w / 2;
    const cz = toWorldZ(er.y) - d / 2;

    if (er.kind === 'stair') {
      const mirroredEx = mirrorX ? design.houseW - (er.x + er.w) : er.x;
      stairwell = {
        cx,
        cz,
        width: round1(w),
        depth: round1(d),
        orientation:
          mirroredEx < 0.2
            ? 'left-strip'
            : mirroredEx + er.w > design.houseW - 0.2
            ? 'right-strip'
            : 'center-band',
      };
      roomIdByName.set(er.name, 'stair');
      continue;
    }

    if (er.kind === 'corridor') {
      if (!corridor) {
        corridor = {
          cx,
          cz,
          width: round1(w),
          depth: round1(d),
        };
      } else {
        // Merge colinear corridor segments (e.g. middle Hành lang + Hành lang sau) into one continuous spine,
        // or keep as a hallway room if perpendicular
        const sameX = Math.abs(corridor.cx - cx) < 0.15 && Math.abs(corridor.width - round1(w)) < 0.15;
        if (sameX) {
          const minZ = Math.min(corridor.cz - corridor.depth / 2, cz - d / 2);
          const maxZ = Math.max(corridor.cz + corridor.depth / 2, cz + d / 2);
          corridor = {
            cx: corridor.cx,
            cz: (minZ + maxZ) / 2,
            width: corridor.width,
            depth: round1(maxZ - minZ),
          };
        } else {
          const dispW = round1(w);
          const dispD = round1(d);
          rooms.push({
            id: er.id,
            floor: engFloor.floor,
            type: 'hallway',
            label: er.name,
            cx,
            cz,
            width: dispW,
            depth: dispD,
            areaM2: round1(dispW * dispD),
          });
        }
      }
      roomIdByName.set(er.name, 'corridor');
      continue;
    }

    const dispW = round1(w);
    const dispD = round1(d);
    roomIdByName.set(er.name, er.id);
    rooms.push({
      id: er.id,
      floor: engFloor.floor,
      type: engineKindToRoomType(er.kind),
      label: er.name,
      cx,
      cz,
      width: dispW,
      depth: dispD,
      areaM2: round1(dispW * dispD),
    });
  }

  // Apply interactive Staircase Position ('center'), Staircase Width Scale (`stairWidthScale`),
  // AND Cutaway Inner Yellow Wall Handles (`splitShift`, `bathDepthDelta`) cleanly in-place!
  const tol = 0.28;

  // 1) Staircase Center alignment on wide villas (`stairPosition === 'center'`):
  // Swap stairwell & central corridor horizontally in the mid-band so stairwell moves visibly to the center!
  if (desiredStairPos === 'center' && stairwell && corridor && innerW >= 6.5) {
    const sw = stairwell;
    const stairOnRight = sw.cx > corridor.cx;
    const newSwW = Math.min(sw.width, Math.max(1.8, corridor.width + 0.9));
    const newSwCx = (innerLeft + innerRight) / 2;
    const oldSwMinX = sw.cx - sw.width / 2;
    const oldSwMaxX = sw.cx + sw.width / 2;
    const swMinZ = sw.cz - sw.depth / 2;
    const swMaxZ = sw.cz + sw.depth / 2;
    // Only move if stairwell sits in a side wing (not already centered)
    if (Math.abs(sw.cx - newSwCx) > 0.6) {
      const oldCorrMinX = corridor.cx - corridor.width / 2;
      const oldCorrMaxX = corridor.cx + corridor.width / 2;
      // Place compact stairwell centered at newSwCx, and shift corridor slightly beside it inside the band
      const shiftX = newSwCx - sw.cx;
      stairwell = {
        ...sw,
        cx: newSwCx,
        width: round1(newSwW),
        orientation: 'center-band',
      };
      // Shift side-band corridor & adjacent mid-band room cleanly to avoid overlap
      const newCorrCx = stairOnRight ? newSwCx + newSwW / 2 + corridor.width / 2 : newSwCx - newSwW / 2 - corridor.width / 2;
      if (newCorrCx - corridor.width / 2 >= innerLeft + 1.5 && newCorrCx + corridor.width / 2 <= innerRight - 1.5) {
        const corrDelta = newCorrCx - corridor.cx;
        corridor = { ...corridor, cx: newCorrCx };
        for (const r of rooms) {
          const rMinX = r.cx - r.width / 2;
          const rMaxX = r.cx + r.width / 2;
          const rMinZ = r.cz - r.depth / 2;
          const rMaxZ = r.cz + r.depth / 2;
          const overlapsStairZ = Math.min(rMaxZ, swMaxZ) - Math.max(rMinZ, swMinZ) > 0.3;
          if (Math.abs(rMaxX - oldCorrMinX) <= tol) {
            const nextMaxX = overlapsStairZ ? newSwCx - newSwW / 2 : newCorrCx - corridor.width / 2;
            const nextW = Math.max(1.4, nextMaxX - rMinX);
            r.width = round1(nextW);
            r.cx = rMinX + nextW / 2;
            r.areaM2 = round1(r.width * r.depth);
          } else if (Math.abs(rMinX - oldCorrMaxX) <= tol) {
            const nextMinX = overlapsStairZ ? newCorrCx + corridor.width / 2 : newCorrCx + corridor.width / 2;
            const nextW = Math.max(1.4, rMaxX - nextMinX);
            r.width = round1(nextW);
            r.cx = nextMinX + nextW / 2;
            r.areaM2 = round1(r.width * r.depth);
          } else if (overlapsStairZ && Math.abs(rMinX - oldSwMaxX) <= tol) {
            const nextMinX = newCorrCx + corridor.width / 2;
            const nextW = Math.max(1.4, rMaxX - nextMinX);
            r.width = round1(nextW);
            r.cx = nextMinX + nextW / 2;
            r.areaM2 = round1(r.width * r.depth);
          }
          void shiftX;
          void corrDelta;
          void oldSwMinX;
        }
      }
    }
  }

  // 2) Staircase Width Scale (`stairWidthScale`: 0.75..1.35): smoothly scales stairwell & adjusts touching neighbors!
  const stairScale = Math.max(0.75, Math.min(1.35, config.interior?.stairWidthScale ?? 1.0));
  if (stairwell && Math.abs(stairScale - 1.0) > 0.02) {
    const sw = stairwell;
    const oldMinZ = sw.cz - sw.depth / 2;
    const oldMaxZ = sw.cz + sw.depth / 2;
    const oldMinX = sw.cx - sw.width / 2;
    const oldMaxX = sw.cx + sw.width / 2;
    const desiredD = Math.max(1.6, Math.min(innerD * 0.42, sw.depth * stairScale));
    const halfDelta = (desiredD - sw.depth) / 2;

    const frontNeighbors = rooms.filter(
      (r) =>
        Math.abs((r.cz - r.depth / 2) - oldMaxZ) <= tol &&
        Math.min(r.cx + r.width / 2, oldMaxX) - Math.max(r.cx - r.width / 2, oldMinX) > 0.5
    );
    const backNeighbors = rooms.filter(
      (r) =>
        Math.abs((r.cz + r.depth / 2) - oldMinZ) <= tol &&
        Math.min(r.cx + r.width / 2, oldMaxX) - Math.max(r.cx - r.width / 2, oldMinX) > 0.5
    );
    const maxGrowFront =
      frontNeighbors.length > 0
        ? Math.min(...frontNeighbors.map((r) => Math.max(0, r.depth - 1.6)))
        : Math.max(0, innerFrontZ - oldMaxZ);
    const maxGrowBack =
      backNeighbors.length > 0
        ? Math.min(...backNeighbors.map((r) => Math.max(0, r.depth - 1.6)))
        : Math.max(0, oldMinZ - innerBackZ);
    const dFront = halfDelta > 0 ? Math.min(halfDelta, maxGrowFront) : halfDelta;
    const dBack = halfDelta > 0 ? Math.min(halfDelta, maxGrowBack) : halfDelta;
    const newMaxZ = Math.min(innerFrontZ, oldMaxZ + dFront);
    const newMinZ = Math.max(innerBackZ, oldMinZ - dBack);
    if (newMaxZ - newMinZ >= 1.5) {
      stairwell = {
        ...sw,
        cz: (newMinZ + newMaxZ) / 2,
        depth: round1(newMaxZ - newMinZ),
      };
      frontNeighbors.forEach((r) => {
        const rMaxZ = r.cz + r.depth / 2;
        const nextD = Math.max(1.4, rMaxZ - newMaxZ);
        r.depth = round1(nextD);
        r.cz = newMaxZ + nextD / 2;
        r.areaM2 = round1(r.width * r.depth);
      });
      backNeighbors.forEach((r) => {
        const rMinZ = r.cz - r.depth / 2;
        const nextD = Math.max(1.4, newMinZ - rMinZ);
        r.depth = round1(nextD);
        r.cz = rMinZ + nextD / 2;
        r.areaM2 = round1(r.width * r.depth);
      });
    }
  }

  // 2.5) Staircase Depth Position (`stairDepthPosition`: 'front' | 'middle' | 'back') —
  // Slides stairwell & same-wing Z-bands cleanly along the Z axis while preserving 100% of every room's exact width, depth & area!
  const desiredStairDepth = config.stairDepthPosition || 'middle';
  if (stairwell && (desiredStairDepth === 'front' || desiredStairDepth === 'back')) {
    const sw = stairwell;
    const swMinX = sw.cx - sw.width / 2;
    const swMaxX = sw.cx + sw.width / 2;
    const swMinZ = sw.cz - sw.depth / 2;
    const swMaxZ = sw.cz + sw.depth / 2;

    // Collect rooms occupying the same vertical wing column as the stairwell (including paired side-by-side rooms like Kho + WC1!)
    const wingRooms = rooms.filter((r) => {
      const rMinX = r.cx - r.width / 2;
      const rMaxX = r.cx + r.width / 2;
      return rMinX >= swMinX - 0.45 && rMaxX <= swMaxX + 0.45;
    });
    // Verify no non-wing room intrudes into this stairwell wing's X-span
    const nonWingIntruder = rooms.some((r) => {
      if (wingRooms.includes(r)) return false;
      const rMinX = r.cx - r.width / 2;
      const rMaxX = r.cx + r.width / 2;
      return Math.min(rMaxX, swMaxX) - Math.max(rMinX, swMinX) > 0.35;
    });

    interface ZBand {
      minZ: number;
      maxZ: number;
      depth: number;
      isStair: boolean;
      bandRooms: RoomRect[];
    }

    const buildZBands = (targetRooms: RoomRect[], includeCorridorInStairBand: boolean): ZBand[] => {
      const bands: ZBand[] = [];
      // First push stairwell band (for full-width townhouse mode, attach any rooms/corridor overlapping stairwell Z)
      const stairSideRooms = includeCorridorInStairBand
        ? targetRooms.filter((r) => {
            const rMinZ = r.cz - r.depth / 2;
            const rMaxZ = r.cz + r.depth / 2;
            return Math.min(rMaxZ, swMaxZ) - Math.max(rMinZ, swMinZ) > Math.min(r.depth, sw.depth) * 0.5;
          })
        : [];
      bands.push({
        minZ: swMinZ,
        maxZ: swMaxZ,
        depth: swMaxZ - swMinZ,
        isStair: true,
        bandRooms: stairSideRooms,
      });

      const remaining = targetRooms
        .filter((r) => !stairSideRooms.includes(r))
        .sort((a, b) => (a.cz - a.depth / 2) - (b.cz - b.depth / 2));

      for (const r of remaining) {
        const rMinZ = r.cz - r.depth / 2;
        const rMaxZ = r.cz + r.depth / 2;
        const matchBand = bands.find(
          (b) =>
            !b.isStair &&
            Math.min(b.maxZ, rMaxZ) - Math.max(b.minZ, rMinZ) > Math.min(b.depth, r.depth) * 0.55
        );
        if (matchBand) {
          matchBand.minZ = Math.min(matchBand.minZ, rMinZ);
          matchBand.maxZ = Math.max(matchBand.maxZ, rMaxZ);
          matchBand.depth = matchBand.maxZ - matchBand.minZ;
          matchBand.bandRooms.push(r);
        } else {
          bands.push({ minZ: rMinZ, maxZ: rMaxZ, depth: rMaxZ - rMinZ, isStair: false, bandRooms: [r] });
        }
      }
      bands.sort((a, b) => a.minZ - b.minZ);
      return bands;
    };

    const useWingMode = wingRooms.length > 0 && !nonWingIntruder;
    const bands = useWingMode ? buildZBands(wingRooms, false) : buildZBands(rooms, true);
    const stairBandIdx = bands.findIndex((b) => b.isStair);
    if (bands.length >= 2 && stairBandIdx >= 0) {
      const wingMinZ = bands[0].minZ;
      const wingMaxZ = bands[bands.length - 1].maxZ;
      const totalBandDepth = bands.reduce((s, b) => s + b.depth, 0);
      // Only slide if bands tile contiguously without overlapping each other
      if (Math.abs(totalBandDepth - (wingMaxZ - wingMinZ)) <= 0.5) {
        const stairBand = bands[stairBandIdx];
        const otherBands = bands.filter((_, idx) => idx !== stairBandIdx);
        const reordered =
          desiredStairDepth === 'back' ? [stairBand, ...otherBands] : [...otherBands, stairBand];
        let cursorZ = wingMinZ;
        for (const b of reordered) {
          const newMinZ = cursorZ;
          const newMaxZ = cursorZ + b.depth;
          const deltaZ = newMinZ - b.minZ;
          if (b.isStair) {
            stairwell = {
              ...stairwell,
              cz: Math.round(((newMinZ + newMaxZ) / 2) * 100) / 100,
            };
            if (!useWingMode && corridor) {
              const cMinZ = corridor.cz - corridor.depth / 2;
              const cMaxZ = corridor.cz + corridor.depth / 2;
              if (Math.abs(cMinZ - swMinZ) <= 0.5 && Math.abs(cMaxZ - swMaxZ) <= 0.5) {
                corridor = { ...corridor, cz: Math.round((corridor.cz + deltaZ) * 100) / 100 };
              }
            }
          }
          for (const r of b.bandRooms) {
            r.cz = Math.round((r.cz + deltaZ) * 100) / 100;
          }
          cursorZ = newMaxZ;
        }
      }
    }
  }

  // 3) Inner Horizontal Split Drag (`ov.splitShift`): shifts primary front/back interior partition walls smoothly!
  const splitShift = Math.max(-2.2, Math.min(2.2, ov?.splitShift ?? 0));
  if (Math.abs(splitShift) > 0.03 && rooms.length >= 2) {
    // Collect interior horizontal partition Z lines shared by rooms (avoiding stairwell overlap!)
    const zLines = new Set<number>();
    for (let i = 0; i < rooms.length; i++) {
      const aMaxZ = rooms[i].cz + rooms[i].depth / 2;
      if (aMaxZ > innerBackZ + 1.2 && aMaxZ < innerFrontZ - 1.2) {
        const hasPartner = rooms.some((b, j) => j !== i && Math.abs((b.cz - b.depth / 2) - aMaxZ) <= tol);
        if (hasPartner) zLines.add(Math.round(aMaxZ * 10) / 10);
      }
    }
    const midZ = (innerBackZ + innerFrontZ) / 2;
    const sortedLines = Array.from(zLines).sort((u, v) => Math.abs(u - midZ) - Math.abs(v - midZ));
    if (sortedLines.length > 0) {
      const targetZ = sortedLines[0];
      const below = rooms.filter((r) => Math.abs((r.cz + r.depth / 2) - targetZ) <= tol);
      const above = rooms.filter((r) => Math.abs((r.cz - r.depth / 2) - targetZ) <= tol);
      const maxUp = above.length > 0 ? Math.min(...above.map((r) => Math.max(0, r.depth - 1.6))) : 0;
      const maxDown = below.length > 0 ? Math.min(...below.map((r) => Math.max(0, r.depth - 1.6))) : 0;
      const clampedShift = Math.max(-maxDown, Math.min(maxUp, -splitShift));
      if (Math.abs(clampedShift) > 0.03) {
        const nextZ = targetZ + clampedShift;
        below.forEach((r) => {
          const rMinZ = r.cz - r.depth / 2;
          const nextD = Math.max(1.4, nextZ - rMinZ);
          r.depth = round1(nextD);
          r.cz = rMinZ + nextD / 2;
          r.areaM2 = round1(r.width * r.depth);
        });
        above.forEach((r) => {
          const rMaxZ = r.cz + r.depth / 2;
          const nextD = Math.max(1.4, rMaxZ - nextZ);
          r.depth = round1(nextD);
          r.cz = nextZ + nextD / 2;
          r.areaM2 = round1(r.width * r.depth);
        });
      }
    }
  }

  // 4) Inner Bathroom Depth Drag (`ov.bathDepthDelta`): stretches/shrinks WC depth & adjusts touching room!
  const bathDelta = Math.max(-1.2, Math.min(2.5, ov?.bathDepthDelta ?? 0));
  if (Math.abs(bathDelta) > 0.03) {
    const wcRoom = rooms.find((r) => r.type === 'bathroom');
    if (wcRoom) {
      const oldMaxZ = wcRoom.cz + wcRoom.depth / 2;
      const oldMinZ = wcRoom.cz - wcRoom.depth / 2;
      const oldMinX = wcRoom.cx - wcRoom.width / 2;
      const oldMaxX = wcRoom.cx + wcRoom.width / 2;
      const frontPartners = rooms.filter(
        (r) =>
          r.id !== wcRoom.id &&
          Math.abs((r.cz - r.depth / 2) - oldMaxZ) <= tol &&
          Math.min(r.cx + r.width / 2, oldMaxX) - Math.max(r.cx - r.width / 2, oldMinX) > 0.4
      );
      const stairBlocksFront = Boolean(
        stairwell &&
          Math.abs((stairwell.cz - stairwell.depth / 2) - oldMaxZ) <= tol &&
          Math.min(stairwell.cx + stairwell.width / 2, oldMaxX) - Math.max(stairwell.cx - stairwell.width / 2, oldMinX) > 0.4
      );
      if (!stairBlocksFront) {
        const maxGrow =
          frontPartners.length > 0
            ? Math.min(...frontPartners.map((r) => Math.max(0, r.depth - 1.6)))
            : Math.max(0, innerFrontZ - oldMaxZ - 0.5);
        const effDelta = Math.max(-(wcRoom.depth - 1.3), Math.min(maxGrow, bathDelta));
        if (Math.abs(effDelta) > 0.03) {
          const nextMaxZ = oldMaxZ + effDelta;
          wcRoom.depth = round1(nextMaxZ - oldMinZ);
          wcRoom.cz = (oldMinZ + nextMaxZ) / 2;
          wcRoom.areaM2 = round1(wcRoom.width * wcRoom.depth);
          frontPartners.forEach((r) => {
            const rMaxZ = r.cz + r.depth / 2;
            const nextD = Math.max(1.4, rMaxZ - nextMaxZ);
            r.depth = round1(nextD);
            r.cz = nextMaxZ + nextD / 2;
            r.areaM2 = round1(r.width * r.depth);
          });
        }
      }
    }
  }

  const resolveEndpoint = (name: string) => {
    if (name === 'OUTSIDE') return 'front-yard';
    if (name === 'REAR') return 'rear-yard';
    if (name === 'BALCONY') return 'balcony';
    return roomIdByName.get(name) || name;
  };

  const doors: FloorDoor[] = engFloor.doors.map((ed) => {
    const roomA = engFloor.rooms.find((r) => r.name === ed.a);
    const roomB = engFloor.rooms.find((r) => r.name === ed.b);
    let axis: 'x' | 'z' = 'x';
    if (roomA && roomB) {
      const verticalShared =
        Math.abs(roomA.x + roomA.w - roomB.x) < 0.08 ||
        Math.abs(roomB.x + roomB.w - roomA.x) < 0.08;
      axis = verticalShared ? 'z' : 'x';
    }
    return {
      id: ed.id,
      kind: ed.kind,
      fromId: resolveEndpoint(ed.a),
      toId: resolveEndpoint(ed.b),
      axis,
      x: toWorldX(ed.x),
      z: toWorldZ(ed.y),
      width: round1(ed.width),
      swingDir: ed.swingDir ?? 1,
    };
  });

  const isTumTopFloorEng =
    config.roofType === 'tum-terrace' && config.floors >= 2 && engFloor.floor === config.floors;
  const tumStyleEng = config.tumStyle || 'rear-open';
  const isOpenOnlyTumEng = isTumTopFloorEng && tumStyleEng === 'open-stairbox';
  const tumDepthEng = Math.max(2.2, Math.min(5.2, outerD * 0.38));
  const tumMinZEng =
    tumStyleEng === 'center-split' ? (minZ + maxZ) / 2 - tumDepthEng / 2 : minZ;
  const tumMaxZEng = tumMinZEng + tumDepthEng;

  const windows: FloorWindow[] = engFloor.windows
    .map((ew) => {
      const er = engFloor.rooms.find((r) => r.name === ew.room);
      const wx = er
        ? ew.side === 'left'
          ? toWorldX(er.x)
          : ew.side === 'right'
          ? toWorldX(er.x + er.w)
          : toWorldX(er.x + Math.min(er.w * 0.8, Math.max(0.3, ew.offset)))
        : innerLeft + innerW / 2;
      const wz = er
        ? ew.side === 'front'
          ? toWorldZ(er.y)
          : ew.side === 'rear'
          ? toWorldZ(er.y + er.d)
          : toWorldZ(er.y + Math.min(er.d * 0.8, Math.max(0.3, ew.offset)))
        : innerFrontZ - innerD / 2;

      const mappedWall =
        ew.side === 'rear'
          ? 'back'
          : ew.side === 'mechanical'
          ? 'mechanical'
          : mirrorX && ew.side === 'left'
          ? 'right'
          : mirrorX && ew.side === 'right'
          ? 'left'
          : ew.side;

      return {
        id: ew.id,
        roomId: resolveEndpoint(ew.room),
        kind: (ew.vent ? 'exhaust' : er?.kind === 'wc' ? 'louver' : 'window') as FloorWindow['kind'],
        wall: mappedWall as FloorWindow['wall'],
        x: wx,
        z: wz,
        width: round1(ew.width),
        _erKind: er?.kind,
      };
    })
    .filter((w) => {
      if (w.wall === 'mechanical') return true;
      if (config.sideWindowCount === 0 && (w.wall === 'left' || w.wall === 'right')) return false;
      if (isOpenOnlyTumEng) return false;
      const kStr = String(w._erKind || '');
      if (kStr === 'balcony' || kStr === 'terrace' || kStr === 'yard' || kStr === 'lightwell') return false;
      if (isTumTopFloorEng) {
        if (w.wall === 'front') return false;
        if (w.wall === 'back' && tumStyleEng === 'center-split') return false;
        if (w.wall === 'left' && tumStyleEng === 'corner-l') return false;
        if ((w.wall === 'left' || w.wall === 'right') && (w.z < tumMinZEng - 0.1 || w.z > tumMaxZEng + 0.1)) {
          return false;
        }
      }
      return true;
    })
    .map(({ _erKind: _ignored, ...rest }) => rest);

  return {
    floor: engFloor.floor,
    floorName:
      floorNameOverride ??
      (engFloor.floor === 1 ? 'Tầng 1 (Trệt)' : `Tầng ${engFloor.floor}`),
    totalAreaM2: round1(outerW * outerD),
    rearSetback: round1(design.rearYard),
    bounds: {
      minX,
      maxX,
      minZ,
      maxZ,
      width: round1(outerW),
      depth: round1(outerD),
    },
    stairwell,
    corridor,
    rooms,
    doors,
    windows,
    graphValidation: {
      valid: floorErrors.length === 0,
      errors: floorErrors,
      unexplainedAreaRatio: 0,
    },
  };
}

function computeBaseWorldBounds(design: EngineDesign, config: HouseConfig) {
  const landD = Math.max(8, Math.min(30, config.landDepth));
  const baseOuterW = design.houseW + WALL_T * 2;
  const baseOuterD = design.houseD + WALL_T * 2;

  if (design.offsetX !== undefined && design.offsetZ !== undefined) {
    return {
      baseMinX: design.offsetX - baseOuterW / 2,
      baseMaxX: design.offsetX + baseOuterW / 2,
      baseMinZ: design.offsetZ - baseOuterD / 2,
      baseMaxZ: design.offsetZ + baseOuterD / 2,
    };
  }

  const baseMaxZ = landD / 2 - design.frontYard;
  const baseMinZ = baseMaxZ - baseOuterD;
  return {
    baseMinX: -baseOuterW / 2,
    baseMaxX: baseOuterW / 2,
    baseMinZ,
    baseMaxZ,
  };
}

/**
 * Converts an EngineDesign into FloorLayout[] in Three.js world coords
 * while respecting per-floor manual overrides AND irregular polygon offsets.
 */
export function engineDesignToFloorLayouts(
  design: EngineDesign,
  config: HouseConfig
): FloorLayout[] {
  const report = validateEngineDesign(design);
  const { baseMinX, baseMaxX, baseMinZ, baseMaxZ } = computeBaseWorldBounds(design, config);

  return design.floors.map((engFloor) => {
    const floorErrors = report.errors
      .filter((e) => e.floor === undefined || e.floor === engFloor.floor)
      .map((e) => e.message);
    return convertSingleEngineFloor(
      engFloor,
      design,
      config,
      baseMinX,
      baseMaxX,
      baseMinZ,
      baseMaxZ,
      undefined,
      floorErrors
    );
  });
}

/**
 * Computes validated auxiliary floors (Đợt 2: Tầng bán hầm & Tầng lửng) for 2D inspection.
 */
export function computeAuxiliaryFloorLayouts(config: HouseConfig): {
  basement?: FloorLayout;
  mezzanine?: FloorLayout;
} {
  if (!config.hasBasement && !config.hasMezzanine) return {};
  const program = houseConfigToProgram(config);
  const design = buildEngineDesign(program);
  const report = validateEngineDesign(design);
  const { baseMinX, baseMaxX, baseMinZ, baseMaxZ } = computeBaseWorldBounds(design, config);
  const out: { basement?: FloorLayout; mezzanine?: FloorLayout } = {};

  if (design.basementFloor) {
    const errs = report.errors.filter((e) => e.floor === 0).map((e) => e.message);
    out.basement = convertSingleEngineFloor(
      design.basementFloor,
      design,
      config,
      baseMinX,
      baseMaxX,
      baseMinZ,
      baseMaxZ,
      'Tầng Bán hầm (Gara)',
      errs
    );
  }
  if (design.mezzanineFloor) {
    const errs = report.errors.filter((e) => e.floor === 1.5).map((e) => e.message);
    const baseMez = convertSingleEngineFloor(
      design.mezzanineFloor,
      design,
      config,
      baseMinX,
      baseMaxX,
      baseMinZ,
      baseMaxZ,
      'Tầng Lửng (Thông tầng)',
      errs
    );
    // Support interactive custom rooms added/removed/resized by the user on Tầng lửng (customRoomsByFloor[1.5])!
    const customMezSpecs = config.customRoomsByFloor?.[1.5];
    if (customMezSpecs && customMezSpecs.length > 0) {
      const wallT = 0.18;
      const voidRoom = baseMez.rooms.find(
        (r) => r.type === 'skylight' || /thông tầng/i.test(r.label)
      );
      const innerMinX = baseMinX + wallT;
      const innerMaxX = baseMaxX - wallT;
      const innerW = Math.max(2.0, innerMaxX - innerMinX);
      const deckMinZ = baseMinZ + wallT;
      // Solid rear mezzanine deck sits cleanly behind the front void AND never collides with the staircase landing!
      const rawDeckMaxZ = voidRoom
        ? Math.max(deckMinZ + 2.2, voidRoom.cz - voidRoom.depth / 2)
        : Math.max(deckMinZ + 2.4, baseMinZ + (baseMaxZ - baseMinZ) * 0.56);
      const stairBackZ = baseMez.stairwell
        ? baseMez.stairwell.cz - baseMez.stairwell.depth / 2
        : undefined;
      const deckMaxZ =
        stairBackZ !== undefined && stairBackZ > deckMinZ + 2.2 && stairBackZ < rawDeckMaxZ + 0.15
          ? Math.max(deckMinZ + 2.2, stairBackZ)
          : rawDeckMaxZ;
      const deckD = Math.max(2.0, deckMaxZ - deckMinZ);

      const packedRooms: RoomRect[] = [];
      if (voidRoom) {
        packedRooms.push({ ...voidRoom, floor: 1.5 });
      }

      const mezDoors: FloorDoor[] = [];
      let mezCorridor: FloorLayout['corridor'] = undefined;
      const mezValidationErrors: string[] = [];

      const n = customMezSpecs.length;
      const totalWeight = customMezSpecs.reduce((s, r) => s + Math.max(0.55, r.weight || 1), 0) || 1;
      const desiredCorrW = Math.max(1.0, Math.min(1.2, config.interior?.hallwayWidth || 1.1));
      // Align mezzanine corridor strictly on the SAME side as Floor 1 corridor / staircase landing!
      const houseMidX = (innerMinX + innerMaxX) / 2;
      const corrOnRight = baseMez.corridor
        ? baseMez.corridor.cx > houseMidX
        : config.stairPosition === 'right';

      if (n === 1) {
        const sp = customMezSpecs[0];
        packedRooms.push({
          id: sp.id,
          label: sp.label,
          type: sp.type,
          floor: 1.5,
          cx: Math.round(((innerMinX + innerMaxX) / 2) * 100) / 100,
          cz: Math.round(((deckMinZ + deckMaxZ) / 2) * 100) / 100,
          width: Math.round(innerW * 10) / 10,
          depth: Math.round(deckD * 10) / 10,
          areaM2: Math.round(innerW * deckD * 10) / 10,
        });
        // Direct open stair landing entry onto the single mezzanine room
        const entryX = corrOnRight ? innerMaxX - desiredCorrW / 2 : innerMinX + desiredCorrW / 2;
        mezDoors.push({
          id: 'mez-stair-entry',
          kind: 'open-arch',
          fromId: 'stairwell',
          toId: sp.id,
          axis: 'x',
          x: Math.round(entryX * 100) / 100,
          z: Math.round(deckMaxZ * 100) / 100,
          width: Math.round(Math.min(1.15, desiredCorrW) * 10) / 10,
          swingDir: -1,
        });
      } else if (innerW >= 6.0 && n <= 4) {
        // Wide house / Villa: front transverse gallery corridor overlooking the void + rooms side-by-side behind it, each with its own door!
        const corrD = Math.min(desiredCorrW, Math.max(1.0, deckD * 0.24));
        const roomsMaxZ = Math.max(deckMinZ + 1.8, deckMaxZ - corrD);
        const roomsD = Math.max(1.8, roomsMaxZ - deckMinZ);
        mezCorridor = {
          cx: Math.round(((innerMinX + innerMaxX) / 2) * 100) / 100,
          cz: Math.round(((roomsMaxZ + deckMaxZ) / 2) * 100) / 100,
          width: Math.round(innerW * 10) / 10,
          depth: Math.round(corrD * 10) / 10,
        };
        const stairEntryX = baseMez.stairwell
          ? Math.max(innerMinX + 0.65, Math.min(innerMaxX - 0.65, baseMez.stairwell.cx))
          : corrOnRight
          ? innerMaxX - desiredCorrW / 2
          : innerMinX + desiredCorrW / 2;
        mezDoors.push({
          id: 'mez-stair-entry',
          kind: 'open-arch',
          fromId: 'stairwell',
          toId: 'corridor',
          axis: 'x',
          x: Math.round(stairEntryX * 100) / 100,
          z: Math.round(deckMaxZ * 100) / 100,
          width: Math.round(Math.min(1.15, desiredCorrW) * 10) / 10,
          swingDir: -1,
        });

        let curX = innerMinX;
        customMezSpecs.forEach((sp, idx) => {
          const share = Math.max(0.55, sp.weight || 1) / totalWeight;
          const rw = idx === n - 1 ? innerMaxX - curX : Math.max(1.4, innerW * share);
          const actualW = Math.max(1.2, Math.min(innerMaxX - curX, rw));
          const rmCx = Math.round((curX + actualW / 2) * 100) / 100;
          const rmCz = Math.round(((deckMinZ + roomsMaxZ) / 2) * 100) / 100;
          packedRooms.push({
            id: sp.id,
            label: sp.label,
            type: sp.type,
            floor: 1.5,
            cx: rmCx,
            cz: rmCz,
            width: Math.round(actualW * 10) / 10,
            depth: Math.round(roomsD * 10) / 10,
            areaM2: Math.round(actualW * roomsD * 10) / 10,
          });
          mezDoors.push({
            id: `mez-door-${sp.id}`,
            kind: sp.type === 'living' ? 'open-arch' : 'interior',
            fromId: 'corridor',
            toId: sp.id,
            axis: 'x',
            x: rmCx,
            z: Math.round(roomsMaxZ * 100) / 100,
            width: sp.type === 'bathroom' ? 0.8 : 0.9,
            swingDir: -1,
          });
          curX += actualW;
        });
      } else {
        // Townhouse (width < 6.0m): reserve straight 1.0–1.1m longitudinal corridor aligned with stair landing + stack rooms front-to-back with independent doors!
        const corrW = Math.min(desiredCorrW, Math.max(1.0, innerW - 2.2));
        const corrMinX = corrOnRight ? innerMaxX - corrW : innerMinX;
        const roomMinX = corrOnRight ? innerMinX : innerMinX + corrW;
        const roomW = Math.max(1.8, innerW - corrW);
        const doorWallX = corrOnRight ? corrMinX : roomMinX;

        mezCorridor = {
          cx: Math.round((corrMinX + corrW / 2) * 100) / 100,
          cz: Math.round(((deckMinZ + deckMaxZ) / 2) * 100) / 100,
          width: Math.round(corrW * 10) / 10,
          depth: Math.round(deckD * 10) / 10,
        };
        // Open stair-landing entry right at the front of Hành lang tầng lửng (no railing blocking stairs!)
        mezDoors.push({
          id: 'mez-stair-entry',
          kind: 'open-arch',
          fromId: 'stairwell',
          toId: 'corridor',
          axis: 'x',
          x: mezCorridor.cx,
          z: Math.round(deckMaxZ * 100) / 100,
          width: Math.round(Math.min(1.15, corrW) * 10) / 10,
          swingDir: -1,
        });

        // Pack rooms front-to-back (index 0 at front overlooking living room void; rear rooms private behind)
        let curFrontZ = deckMaxZ;
        customMezSpecs.forEach((sp, idx) => {
          const share = Math.max(0.55, sp.weight || 1) / totalWeight;
          const rd = idx === n - 1 ? curFrontZ - deckMinZ : Math.max(1.8, deckD * share);
          const actualD = Math.max(1.5, Math.min(curFrontZ - deckMinZ, rd));
          const rmMinZ = curFrontZ - actualD;
          const rmCx = Math.round((roomMinX + roomW / 2) * 100) / 100;
          const rmCz = Math.round((rmMinZ + actualD / 2) * 100) / 100;
          packedRooms.push({
            id: sp.id,
            label: sp.label,
            type: sp.type,
            floor: 1.5,
            cx: rmCx,
            cz: rmCz,
            width: Math.round(roomW * 10) / 10,
            depth: Math.round(actualD * 10) / 10,
            areaM2: Math.round(roomW * actualD * 10) / 10,
          });
          mezDoors.push({
            id: `mez-door-${sp.id}`,
            kind: sp.type === 'living' ? 'open-arch' : 'interior',
            fromId: 'corridor',
            toId: sp.id,
            axis: 'z',
            x: Math.round(doorWallX * 100) / 100,
            z: rmCz,
            width: sp.type === 'bathroom' ? 0.8 : 0.9,
            swingDir: corrOnRight ? -1 : 1,
          });
          curFrontZ = rmMinZ;
        });
      }

      // Live traffic, stair-access & dimension validation for Mezzanine rooms
      const stairEntryDoor = mezDoors.find((d) => d.id === 'mez-stair-entry');
      if (!stairEntryDoor || stairEntryDoor.width < 0.95) {
        mezValidationErrors.push('Lối vào Tầng lửng từ chiếu nghỉ cầu thang bị hẹp (< 0,95m) hoặc bị chắn');
      }
      if (mezCorridor && Math.min(mezCorridor.width, mezCorridor.depth) < 1.0) {
        mezValidationErrors.push(
          `Hành lang Tầng lửng đang hẹp (${Math.min(mezCorridor.width, mezCorridor.depth)}m < 1,0m)`
        );
      }
      packedRooms
        .filter((r) => r.type !== 'skylight' && !/thông tầng/i.test(r.label))
        .forEach((rm) => {
          const minDim = rm.type === 'bathroom' ? 1.0 : 1.8;
          if (Math.min(rm.width, rm.depth) < minDim) {
            mezValidationErrors.push(
              `${rm.label} trên Tầng lửng có cạnh nhỏ (${Math.min(rm.width, rm.depth)}m < ${minDim}m)`
            );
          }
          if (n >= 2 && !mezDoors.some((d) => d.toId === rm.id)) {
            mezValidationErrors.push(`${rm.label} trên Tầng lửng chưa có cửa ra hành lang`);
          }
        });

      const solidAreaM2 = Math.round(innerW * deckD * 10) / 10;
      out.mezzanine = {
        ...baseMez,
        floor: 1.5,
        totalAreaM2: solidAreaM2,
        rooms: packedRooms,
        corridor: mezCorridor,
        doors: mezDoors,
        graphValidation: {
          valid: mezValidationErrors.length === 0,
          errors: mezValidationErrors,
          unexplainedAreaRatio: 0,
        },
      };
    } else {
      out.mezzanine = {
        ...baseMez,
        floor: 1.5,
        rooms: baseMez.rooms.map((r) => ({ ...r, floor: 1.5 })),
      };
    }
  }
  return out;
}

/**
 * Generates validated FloorLayout[] directly from HouseConfig using Layout Engine v2.
 * Returns null if the config should use the legacy custom-room/irregular-plot packer
 * OR if the generated parametric design fails validation.
 */
export function tryBuildParametricFloorLayouts(config: HouseConfig): FloorLayout[] | null {
  if (!shouldUseParametricEngine(config)) return null;
  const program = houseConfigToProgram(config);
  const design = buildEngineDesign(program);
  const report = validateEngineDesign(design);
  if (!report.valid) {
    return null;
  }
  return engineDesignToFloorLayouts(design, config);
}
