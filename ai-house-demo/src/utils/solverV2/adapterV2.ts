import { FloorDoor, FloorLayout, FloorWindow, HouseConfig, Point2D, RoomRect, RoomType } from '../../types/house';
import { isIrregularLandPolygon } from '../landPolygon';
import { PricingRatesV2 } from './derive';
import { getSolverFeatureFlags } from './featureFlags';
import { areaM2, fromPolygonMm, getBoundsMm, mmToM, polygonCentroidMm } from './geometryMm';
import { configToLotModel, configToRoomProgram, solveFloorPlanV2, SolveV2Result } from './solverV2';
import { Cell, ForbiddenFeature, StrategyId } from './types';

/**
 * Returns true when Solver V2 should drive irregular-lot geometry, metrics, validation & pricing.
 * Regular rectangular plots & the 10 standard templates NEVER take this branch (zero regression).
 */
export function shouldUseSolverV2ForConfig(config: HouseConfig): boolean {
  const flags = getSolverFeatureFlags();
  return flags.solverV2Enabled && isIrregularLandPolygon(config.landPolygon);
}

/**
 * Runs Solver V2.1 for an irregular HouseConfig (respecting selected topology strategy, edits & pricing rates).
 */
export function solveIrregularConfigV2(
  config: HouseConfig,
  options?: { strategy?: StrategyId; promptText?: string; rates?: PricingRatesV2; isFallbackMode?: boolean }
): SolveV2Result {
  const lot = configToLotModel(config);
  const program = configToRoomProgram(config, options?.promptText || '');
  const activeFeatures: ForbiddenFeature[] = [];
  if (config.hasGarage) activeFeatures.push('garage');
  if (config.roofType === 'tum-terrace') activeFeatures.push('tum');
  if (config.hasPool) activeFeatures.push('pool');
  if (config.hasElevator) activeFeatures.push('elevator');

  return solveFloorPlanV2(lot, program, {
    strategy: options?.strategy || config.irregularStrategy || 'max-usable',
    activeFeatures,
    rates: options?.rates,
    isFallbackMode: options?.isFallbackMode,
    floorOverrides: config.floorOverrides,
    customRoomsByFloor: config.customRoomsByFloor,
    irregularWedgeOverrides: config.irregularWedgeOverrides,
  });
}

function mapCellToRoomType(cell: Cell): RoomType {
  if (cell.kind === 'wc') return 'bathroom';
  if (cell.kind === 'corridor') return 'hallway';
  if (cell.kind === 'storage' || cell.kind === 'cabinet') return 'storage';
  if (cell.kind === 'balcony' || cell.kind === 'yard') return 'balcony';
  if (cell.kind === 'drying') return 'laundry';
  if (cell.kind === 'lightwell') return 'skylight';
  if (cell.roomType === 'living') return 'living';
  if (cell.roomType === 'kitchen') return 'kitchen';
  if (cell.roomType === 'bedroom') return 'bedroom';
  if (cell.roomType === 'worship') return 'altar';
  return 'living';
}

/**
 * Adapts a V2.1 `FloorPlanModel` into `FloorLayout[]` including REAL geometric Doors & Windows
 * while preserving the EXACT single-source-of-truth areas from `v2.derived`.
 */
export function v2ResultToFloorLayouts(v2: SolveV2Result, config: HouseConfig): FloorLayout[] {
  const layouts: FloorLayout[] = [];
  const floorNums = v2.derived.floors.map((f) => f.floor);

  for (const fl of floorNums) {
    const flCells = v2.model.cells.filter((c) => c.floor === fl);
    const coreCells = flCells.filter((c) => !c.isWedge);
    const flSummary = v2.derived.floors.find((f) => f.floor === fl);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of coreCells) {
      const b = getBoundsMm(c.polygon);
      if (b.minX < minX) minX = b.minX;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    if (!Number.isFinite(minX)) {
      const eb = getBoundsMm(v2.model.buildableEnvelope);
      minX = eb.minX;
      maxX = eb.maxX;
      minY = eb.minY;
      maxY = eb.maxY;
    }

    const rooms: RoomRect[] = [];
    let corridorRect: FloorLayout['corridor'];
    let stairwellRect: FloorLayout['stairwell'];

    for (const c of coreCells) {
      const b = getBoundsMm(c.polygon);
      const cx = mmToM((b.minX + b.maxX) / 2);
      const cz = mmToM((b.minY + b.maxY) / 2);
      const w = mmToM(b.widthMm);
      const d = mmToM(b.depthMm);
      const aM2 = areaM2(c.polygon);

      if (c.kind === 'stair') {
        stairwellRect = { cx, cz, width: w, depth: d, orientation: 'left-strip' };
        continue;
      }
      if (c.kind === 'corridor') {
        if (!corridorRect) {
          corridorRect = { cx, cz, width: w, depth: d };
        }
        rooms.push({
          id: c.id,
          label: c.label,
          type: 'hallway',
          floor: fl,
          cx,
          cz,
          width: w,
          depth: d,
          areaM2: aM2,
        });
        continue;
      }
      rooms.push({
        id: c.id,
        label: c.label,
        type: mapCellToRoomType(c),
        floor: fl,
        cx,
        cz,
        width: w,
        depth: d,
        areaM2: aM2,
      });
    }

    // Map REAL V2 Openings -> FloorDoor[] and FloorWindow[] for 2D & 3D rendering!
    const doors: FloorDoor[] = [];
    const windows: FloorWindow[] = [];
    for (const op of v2.model.openings) {
      if (op.floor !== fl) continue;
      const p1 = op.segment[0];
      const p2 = op.segment[1];
      const mx = mmToM((p1.x + p2.x) / 2);
      const mz = mmToM((p1.y + p2.y) / 2);
      const isHorizontal = Math.abs(p2.x - p1.x) >= Math.abs(p2.y - p1.y);
      const orientation: 'x' | 'z' = isHorizontal ? 'x' : 'z';
      const wM = mmToM(op.widthMm);

      if (op.type === 'window') {
        const wallSide: FloorWindow['wall'] = isHorizontal
          ? mz >= (mmToM(minY) + mmToM(maxY)) / 2
            ? 'front'
            : 'back'
          : mx <= (mmToM(minX) + mmToM(maxX)) / 2
          ? 'left'
          : 'right';
        windows.push({
          id: op.id,
          roomId: op.fromCellId,
          kind: 'window',
          wall: wallSide,
          x: mx,
          z: mz,
          width: wM,
        });
      } else {
        doors.push({
          id: op.id,
          fromId: op.fromCellId,
          toId: op.toCellId === 'outside' ? 'front-yard' : op.toCellId,
          x: mx,
          z: mz,
          width: wM,
          axis: orientation,
          swingDir: 1,
          kind:
            op.toCellId === 'outside'
              ? 'main'
              : op.type === 'open-passage'
              ? 'open-arch'
              : 'interior',
        });
      }
    }

    const flErrors = v2.validation.errors
      .filter((e) => e.floor == null || e.floor === fl)
      .map((e) => e.message);

    layouts.push({
      floor: fl,
      floorName: fl === 1 ? 'Tầng 1 (Trệt)' : fl === config.floors ? `Tầng ${fl} (Tầng trên)` : `Tầng ${fl}`,
      totalAreaM2: flSummary ? flSummary.enclosedFloorAreaM2 : 0,
      bounds: {
        minX: mmToM(minX),
        maxX: mmToM(maxX),
        minZ: mmToM(minY),
        maxZ: mmToM(maxY),
        width: mmToM(maxX - minX),
        depth: mmToM(maxY - minY),
      },
      rooms,
      corridor: corridorRect,
      stairwell: stairwellRect,
      rearSetback: 0,
      doors,
      windows,
      graphValidation: {
        valid: flErrors.length === 0,
        errors: flErrors,
        unexplainedAreaRatio: flSummary ? flSummary.partitionDriftPct / 100 : 0,
      },
    });
  }

  return layouts;
}

export interface V2WedgeRenderItem {
  id: string;
  overrideKey: string;
  kind: Cell['kind'];
  label: string;
  enclosed: boolean;
  areaM2: number;
  polygonM: Point2D[];
  cx: number;
  cz: number;
  widthM: number;
  depthM: number;
}

export function getV2ShellPolygonM(v2: SolveV2Result): Point2D[] {
  return fromPolygonMm(v2.model.buildableEnvelope);
}

export function getV2WedgeRenderItems(v2: SolveV2Result, floorNum: number): V2WedgeRenderItem[] {
  return v2.model.cells
    .filter((c) => c.floor === floorNum && c.isWedge && c.polygon.length >= 3)
    .map((c) => {
      const cent = polygonCentroidMm(c.polygon);
      const b = getBoundsMm(c.polygon);
      const overrideKey = c.id.includes('left')
        ? 'wedge-cab-left'
        : c.id.includes('right')
        ? 'wedge-cab-right'
        : c.id.includes('rear')
        ? 'wedge-rear-utility'
        : c.id;
      return {
        id: c.id,
        overrideKey,
        kind: c.kind,
        label: c.label,
        enclosed: c.enclosed,
        areaM2: areaM2(c.polygon),
        polygonM: fromPolygonMm(c.polygon),
        cx: mmToM(cent.x),
        cz: mmToM(cent.y),
        widthM: mmToM(b.widthMm),
        depthM: mmToM(b.depthMm),
      };
    });
}
