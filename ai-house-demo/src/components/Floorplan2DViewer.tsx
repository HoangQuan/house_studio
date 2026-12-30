import React, { useMemo, useRef, useState } from 'react';
import { Check, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { FloorWallOverride, HouseConfig, RoomAction, RoomRect, RoomType } from '../types/house';
import { computePolygonArea, edgeLength, getActualFrontageWidth, getPolygonBounds, isIrregularLandPolygon, validatePolygonFeasibility } from '../utils/landPolygon';
import { buildIrregularShellPlan, IrregularWedgeRole, isPointInPolygon, isPolygonInsidePolygon, isRectInsidePolygon } from '../utils/layoutEngine/polygonSolver';
import { computeIrregularPlotMetrics } from '../utils/layoutEngine/irregularOptimizer';
import { getFloorSpaceAudit, getUnifiedFloorAreaM2 } from '../utils/calculations';
import { getV2ShellPolygonM, getV2WedgeRenderItems, shouldUseSolverV2ForConfig, solveIrregularConfigV2 } from '../utils/solverV2/adapterV2';
import { applyRoomActionsWithValidation, computeBuildingLayout, getFloorOverride, getFloorRoomSpecs } from '../utils/roomLayout';
import { computeAuxiliaryFloorLayouts, validateFloorLayouts } from '../utils/layoutEngine';

interface Floorplan2DViewerProps {
  config: HouseConfig;
  selectedFloor: number;
  onSelectFloor: (floor: number) => void;
  onEnterRoom?: (roomId: string) => void;
  onUpdateFloorOverride?: (floorNum: number, patch: Partial<FloorWallOverride>) => void;
  onResizeRoomWeight?: (floorNum: number, roomId: string, nextWeight: number) => void;
  onApplyRoomAction?: (action: RoomAction) => void;
  onSwapRooms?: (floorNum: number, roomIdA: string, roomIdB: string) => void;
  onToggleRemoveWall?: (wallId: string) => void;
  onUpdateWedgeOverride?: (wedgeId: string, role: IrregularWedgeRole) => void;
  onUndo?: () => void;
}

const ROOM_FILLS: Record<RoomRect['type'], string> = {
  living: '#FAF8F5',
  kitchen: '#F6F4EF',
  bedroom: '#FBF9F5',
  bathroom: '#EFF6FA',
  altar: '#FBF7EE',
  study: '#F3F6FA',
  gym: '#F0FDF4',
  storage: '#F5F5F4',
  laundry: '#ECFEFF',
  balcony: '#ECFDF5',
  dressing: '#FDF4FF',
  entertainment: '#EEF2FF',
  kids: '#FFFBEB',
  'garage-room': '#F1F5F9',
  skylight: '#DCFCE7',
  'tea-room': '#FEF3C7',
  hallway: '#F3EFE6',
  pool: '#E0F7FA',
  'wooden-pavilion': '#F5E6D3',
};

export const Floorplan2DViewer: React.FC<Floorplan2DViewerProps> = ({
  config,
  selectedFloor,
  onSelectFloor,
  onEnterRoom,
  onUpdateFloorOverride,
  onResizeRoomWeight,
  onApplyRoomAction,
  onSwapRooms,
  onToggleRemoveWall,
  onUpdateWedgeOverride,
  onUndo,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [selectedRoomId2D, setSelectedRoomId2D] = useState<string | null>(null);
  const [isRenamingRoom2D, setIsRenamingRoom2D] = useState(false);
  const [renameRoomDraft2D, setRenameRoomDraft2D] = useState('');
  const [renameRoomType2D, setRenameRoomType2D] = useState<RoomType>('living');
  const [selectedWedgeId, setSelectedWedgeId] = useState<string | null>(null);
  const [showAllWarnings, setShowAllWarnings] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [pendingAddTradeoff, setPendingAddTradeoff] = useState<{
    action: RoomAction;
    floorNum: number;
    addedLabel: string;
    addedAreaM2?: number;
    lostRooms: Array<{ label: string; areaM2: number }>;
    shrunkRooms: Array<{ label: string; beforeM2: number; afterM2: number }>;
    validatorWarnings: string[];
  } | null>(null);
  const [recentRoomActionNote, setRecentRoomActionNote] = useState<string | null>(null);
  const [auxFloorMode, setAuxFloorMode] = useState<'none' | 'basement' | 'mezzanine'>('none');
  const [draggingWall, setDraggingWall] = useState<{
    side: 'frontDelta' | 'backDelta' | 'leftDelta' | 'rightDelta' | 'splitShift' | 'innerRoom';
    startClientX: number;
    startClientY: number;
    startVal: number;
    roomId?: string;
    roomLabel?: string;
    neighborLabel?: string;
    axis?: 'x' | 'z';
    roomSpanM?: number;
  } | null>(null);
  const removedWallSet = useMemo(() => new Set(config.interior?.removedWalls || []), [config.interior?.removedWalls]);
  const layouts = useMemo(() => computeBuildingLayout(config), [config]);
  const auxLayouts = useMemo(() => computeAuxiliaryFloorLayouts(config), [config]);
  const layoutValidation = useMemo(() => validateFloorLayouts(layouts), [layouts]);
  const activeFloorNum = Math.min(config.floors, Math.max(1, selectedFloor));
  const floorLayout =
    auxFloorMode === 'basement' && auxLayouts.basement
      ? auxLayouts.basement
      : auxFloorMode === 'mezzanine' && auxLayouts.mezzanine
      ? auxLayouts.mezzanine
      : layouts[activeFloorNum - 1] || layouts[0];
  const floor1Bounds = layouts[0].bounds;
  const activeOv = getFloorOverride(config, activeFloorNum);

  const W = Math.max(3.5, Math.min(18, config.landWidth));
  const D = Math.max(8, Math.min(30, config.landDepth));
  const setback = Math.max(0, Math.min(D - 6, config.frontSetback));
  const houseD = floorLayout.bounds.depth;
  const wallT = 0.18;
  const houseCenterZ = (floorLayout.bounds.minZ + floorLayout.bounds.maxZ) / 2;
  const houseBackZ = floorLayout.bounds.minZ;
  const houseFrontZ = floorLayout.bounds.maxZ;

  const customPoly = config.landPolygon && config.landPolygon.length >= 3 ? config.landPolygon : null;
  const polyBounds = customPoly ? getPolygonBounds(customPoly) : null;
  const activeIrregularShell = useMemo(() => {
    if (!customPoly || !isIrregularLandPolygon(customPoly)) return null;
    return buildIrregularShellPlan(
      customPoly,
      config.frontSetback,
      floorLayout.bounds,
      config.irregularWedgeOverrides
    );
  }, [customPoly, config.frontSetback, floorLayout.bounds, config.irregularWedgeOverrides]);
  const v2Solve = useMemo(
    () => (shouldUseSolverV2ForConfig(config) ? solveIrregularConfigV2(config) : null),
    [config]
  );
  const irregularMetrics = useMemo(() => {
    if (!customPoly || !activeIrregularShell) return null;
    return computeIrregularPlotMetrics(customPoly, config.frontSetback, floorLayout.bounds, activeIrregularShell, layouts);
  }, [customPoly, config.frontSetback, floorLayout.bounds, activeIrregularShell, layouts]);
  // Tighter auto-fit bounds + larger scale so the 2D floorplan fills the canvas cleanly!
  const viewW = Math.max(W + 0.8, floorLayout.bounds.width + 0.8, polyBounds ? polyBounds.width + 0.6 : W + 0.8);
  const viewD = Math.max(D + 0.8, floorLayout.bounds.depth + 1.6, polyBounds ? polyBounds.depth + 0.6 : D + 0.8);

  // Map Three.js world (x, z) -> SVG pixels (extra right padding so skylight callouts sit cleanly past the right dimension line!)
  const pxPerM = 48;
  const padX = 56;
  const padRight = 132;
  const padTop = 38;
  const padBottom = 44;

  const svgW = viewW * pxPerM + padX + padRight;
  const svgH = viewD * pxPerM + padTop + padBottom;

  const toX = (wx: number) => padX + (wx + viewW / 2) * pxPerM;
  const toY = (wz: number) => padTop + (wz + viewD / 2) * pxPerM;
  const toS = (m: number) => m * pxPerM;

  // Handle direct 2D mouse dragging of Outer Walls & Interior Partition Walls (0.1m precision snap!)
  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingWall || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const metersPerPxX = (svgW / pxPerM) / Math.max(1, rect.width);
    const metersPerPxY = (svgH / pxPerM) / Math.max(1, rect.height);
    const dxM = (e.clientX - draggingWall.startClientX) * metersPerPxX;
    const dzM = (e.clientY - draggingWall.startClientY) * metersPerPxY;

    // 0.1m architectural grid snap
    const snap01 = (v: number, min: number, max: number) =>
      Math.max(min, Math.min(max, Math.round(v * 10) / 10));

    if (draggingWall.side === 'innerRoom' && draggingWall.roomId && onResizeRoomWeight) {
      const deltaM = draggingWall.axis === 'x' ? dxM : dzM;
      const snappedDelta = Math.round(deltaM * 10) / 10;
      const baseSpan = Math.max(2.0, draggingWall.roomSpanM || 3.2);
      const nextWt = Math.max(0.45, Math.min(2.4, Math.round((draggingWall.startVal + (snappedDelta / baseSpan) * 1.15) * 20) / 20));
      onResizeRoomWeight(activeFloorNum, draggingWall.roomId, nextWt);
      return;
    }

    if (!onUpdateFloorOverride) return;
    if (draggingWall.side === 'frontDelta') {
      onUpdateFloorOverride(activeFloorNum, { frontDelta: snap01(draggingWall.startVal + dzM, -3.5, 2.5) });
    } else if (draggingWall.side === 'backDelta') {
      onUpdateFloorOverride(activeFloorNum, { backDelta: snap01(draggingWall.startVal - dzM, -3.0, 2.0) });
    } else if (draggingWall.side === 'leftDelta') {
      onUpdateFloorOverride(activeFloorNum, { leftDelta: snap01(draggingWall.startVal - dxM, -2.0, 2.0) });
    } else if (draggingWall.side === 'rightDelta') {
      onUpdateFloorOverride(activeFloorNum, { rightDelta: snap01(draggingWall.startVal + dxM, -2.0, 2.0) });
    } else if (draggingWall.side === 'splitShift') {
      onUpdateFloorOverride(activeFloorNum, { splitShift: snap01(draggingWall.startVal - dzM, -2.5, 2.5) });
    }
  };

  const handleSvgPointerUp = () => {
    setDraggingWall(null);
  };

  // Compute LIVE traffic & proportion validation on the active floor (reactive to every 2D drag, door, wall, room!)
  const liveTrafficCheck = useMemo(() => {
    const issues: Array<{ severity: 'error' | 'warn'; roomId?: string; message: string }> = [];
    const flaggedRoomIds = new Set<string>();
    const manualDoors = (config.interior?.placedItems || []).filter(
      (it) => it.floor === activeFloorNum && (it.kind === 'door-single' || it.kind === 'door-double')
    );

    // 1. Check corridor width >= 0.9m
    if (floorLayout.corridor) {
      const cw = Math.min(floorLayout.corridor.width, floorLayout.corridor.depth);
      if (cw < 0.9) {
        issues.push({
          severity: 'error',
          message: `Tầng ${activeFloorNum}: Hành lang chung rộng ${cw.toFixed(1)}m (< 0,9m chuẩn tối thiểu)`,
        });
      }
    }
    floorLayout.rooms.forEach((rm) => {
      if (rm.type === 'hallway') {
        const hw = Math.min(rm.width, rm.depth);
        if (hw < 0.9) {
          flaggedRoomIds.add(rm.id);
          issues.push({
            severity: 'error',
            roomId: rm.id,
            message: `Tầng ${activeFloorNum}: "${rm.label}" rộng ${hw.toFixed(1)}m (< 0,9m chuẩn tối thiểu)`,
          });
        }
      }
      // 2. Check WC minimum dimensions & enclosure
      if (rm.type === 'bathroom') {
        const shortE = Math.min(rm.width, rm.depth);
        if (shortE < 1.0 || rm.areaM2 < 1.8) {
          flaggedRoomIds.add(rm.id);
          issues.push({
            severity: 'error',
            roomId: rm.id,
            message: `Tầng ${activeFloorNum}: "${rm.label}" quá hẹp (${rm.width}×${rm.depth}m = ${rm.areaM2}m²; cần ≥ 1,0×1,8m)`,
          });
        }
      }
    });

    // 3. Check graph connectivity (no door / isolated room / path crossing through a bedroom)
    const graphErrors = floorLayout.graphValidation?.errors || [];
    for (const msg of graphErrors) {
      // Check if a manual door placed by user rescued an isolated room
      const matchedRm = floorLayout.rooms.find((r) => msg.includes(`"${r.label}"`));
      const rescuedByManualDoor =
        matchedRm &&
        manualDoors.some(
          (md) =>
            md.x >= matchedRm.cx - matchedRm.width / 2 - 0.35 &&
            md.x <= matchedRm.cx + matchedRm.width / 2 + 0.35 &&
            md.z >= matchedRm.cz - matchedRm.depth / 2 - 0.35 &&
            md.z <= matchedRm.cz + matchedRm.depth / 2 + 0.35
        );
      if (rescuedByManualDoor) continue;
      if (matchedRm) flaggedRoomIds.add(matchedRm.id);
      issues.push({ severity: 'error', roomId: matchedRm?.id, message: msg });
    }

    // 4. Hard Architectural Checks: Polygon Feasibility, Directional Containment, Arithmetic Consistency & No Duplicate Singleton Rooms
    if (customPoly && isIrregularLandPolygon(customPoly)) {
      const polyCheck = validatePolygonFeasibility(customPoly);
      for (const e of polyCheck.errors) {
        issues.push({ severity: 'error', message: e });
      }
      for (const w of polyCheck.warnings) {
        issues.push({ severity: 'warn', message: w });
      }

      const landArea = computePolygonArea(customPoly);
      const trueFrontage = getActualFrontageWidth(customPoly, config.landWidth);
      const inside = isRectInsidePolygon(
        floorLayout.bounds.minX,
        floorLayout.bounds.maxX,
        floorLayout.bounds.minZ,
        floorLayout.bounds.maxZ,
        customPoly
      );
      if (!inside) {
        // Detect EXACT protruding sides & overhang distance in meters!
        const b = floorLayout.bounds;
        const pBounds = getPolygonBounds(customPoly);
        const sideDetails: string[] = [];
        const midZ = (b.minZ + b.maxZ) / 2;
        const midX = (b.minX + b.maxX) / 2;
        if (!isPointInPolygon({ x: b.minX, z: midZ }, customPoly, 0.04) || !isPointInPolygon({ x: b.minX, z: b.maxZ }, customPoly, 0.04)) {
          const over = Math.max(0.1, Math.round(Math.abs(pBounds.minX - b.minX) * 10) / 10);
          sideDetails.push(`phía trái (~${over}m)`);
        }
        if (!isPointInPolygon({ x: b.maxX, z: midZ }, customPoly, 0.04) || !isPointInPolygon({ x: b.maxX, z: b.maxZ }, customPoly, 0.04)) {
          const over = Math.max(0.1, Math.round(Math.abs(b.maxX - pBounds.maxX) * 10) / 10);
          sideDetails.push(`phía phải (~${over}m)`);
        }
        if (!isPointInPolygon({ x: midX, z: b.minZ }, customPoly, 0.04)) {
          const over = Math.max(0.1, Math.round(Math.abs(pBounds.minZ - b.minZ) * 10) / 10);
          sideDetails.push(`phía sau (~${over}m)`);
        }
        if (!isPointInPolygon({ x: midX, z: b.maxZ }, customPoly, 0.04)) {
          const over = Math.max(0.1, Math.round(Math.abs(b.maxZ - pBounds.maxZ) * 10) / 10);
          sideDetails.push(`phía trước (~${over}m)`);
        }
        issues.push({
          severity: 'error',
          message: `Tầng ${activeFloorNum}: Lõi khối nhà đang vượt ranh giới đất đa giác${sideDetails.length > 0 ? ` ở ${sideDetails.join(', ')}` : ''}`,
        });
      }
      // Check EVERY slanted wedge polygon strictly inside landPolygon (P0.4)
      if (activeIrregularShell) {
        for (const w of activeIrregularShell.smartWedges) {
          if (!isPolygonInsidePolygon(w.polygon, customPoly, 0.05)) {
            issues.push({
              severity: 'error',
              message: `Tầng ${activeFloorNum}: Khối "${w.labelFloor1}" đang vượt ranh giới đất đa giác`,
            });
          }
          if (w.role === 'cabinet' && w.maxDepthM > 0.65) {
            issues.push({
              severity: 'warn',
              message: `Tầng ${activeFloorNum}: Tủ "${w.labelFloor1}" sâu ${w.maxDepthM}m (> 0,6m chuẩn tủ nông — nên chuyển thành kho có cửa hoặc vùng mở)`,
            });
          }
        }
        if (activeIrregularShell.cabinetExceedsCap) {
          issues.push({
            severity: 'warn',
            message: `Tầng ${activeFloorNum}: Tổng tủ âm (${activeIrregularShell.cabinetTotalAreaM2}m²) vượt trần cho phép (${activeIrregularShell.cabinetCapM2}m² = min(2,5m², 5% sàn)) — nên đổi bớt sang Ban công / Sân cây`,
          });
        }
        if (activeIrregularShell.storageExceedsCap) {
          issues.push({
            severity: 'warn',
            message: `Tầng ${activeFloorNum}: Tổng kho/bếp ướt góc vát (${activeIrregularShell.storageTotalAreaM2}m²) vượt trần cho phép (${activeIrregularShell.storageCapM2}m² = min(6m², 14% sàn)) — nên tách phần thừa thành sân/ban công mở`,
          });
        }
        if (!v2Solve && irregularMetrics) {
          if (irregularMetrics.deadAreaPct > 10) {
            issues.push({
              severity: 'error',
              message: `Diện tích chết ${irregularMetrics.deadAreaPct}% (${irregularMetrics.deadAreaM2}/${irregularMetrics.buildableAreaM2}m²) vượt ngưỡng 10% — chưa đạt chuẩn tối ưu`,
            });
          } else if (irregularMetrics.deadAreaPct > 5) {
            issues.push({
              severity: 'warn',
              message: `Diện tích chết ${irregularMetrics.deadAreaPct}% (${irregularMetrics.deadAreaM2}m²) vượt mức lý tưởng 5%`,
            });
          }
        }
        if (v2Solve) {
          for (const vw of v2Solve.validation.warnings) {
            if (vw.floor != null && vw.floor !== activeFloorNum) continue;
            if (!issues.some((i) => i.message === vw.message)) {
              issues.push({ severity: 'warn', message: `[V2] ${vw.message}` });
            }
          }
        }
      }
      const audit = getFloorSpaceAudit(floorLayout, activeIrregularShell);
      const sumCheck =
        audit.roomsAreaM2 +
        audit.stairAreaM2 +
        audit.corridorAreaM2 +
        audit.rearWedgeAreaM2 +
        audit.wallAndCircResidualM2 +
        audit.unassignedCoreGapM2;
      if (audit.totalFloorAreaM2 > 0 && Math.abs(sumCheck - audit.totalFloorAreaM2) / audit.totalFloorAreaM2 > 0.01) {
        issues.push({
          severity: 'error',
          message: `Tầng ${activeFloorNum}: Lệch số học diện tích (tổng thành phần ${sumCheck.toFixed(1)}m² ≠ sàn ${audit.totalFloorAreaM2}m²)`,
        });
      }
      if (audit.unassignedCoreGapM2 > 2.0) {
        issues.push({
          severity: 'warn',
          message: `Tầng ${activeFloorNum}: Có ${audit.unassignedCoreGapM2}m² khoảng trống lõi chưa gán công năng (tường chuẩn đã giới hạn ≤ 14% = ${audit.wallAndCircResidualM2}m²)`,
        });
      }
      const unifiedArea = audit.totalFloorAreaM2;
      if (unifiedArea > landArea + 0.5) {
        issues.push({
          severity: 'error',
          message: `Tầng ${activeFloorNum}: Diện tích sàn (${unifiedArea}m²) lớn hơn diện tích đất (${landArea}m²)`,
        });
      }
      if (v2Solve) {
        for (const ve of v2Solve.validation.errors) {
          if (ve.floor != null && ve.floor !== activeFloorNum) continue;
          if (!issues.some((i) => i.message === ve.message)) {
            issues.push({ severity: 'error', message: `[V2] ${ve.message}` });
          }
        }
      }
      if (activeFloorNum > 1 && config.hasBalcony && floorLayout.bounds.width > trueFrontage + 0.35) {
        issues.push({
          severity: 'warn',
          message: `Tầng ${activeFloorNum}: Chiều rộng ban công được giới hạn theo mặt tiền thật (${trueFrontage}m)`,
        });
      }
    }
    const altarCount = floorLayout.rooms.filter((r) => r.type === 'altar').length;
    if (altarCount > 1) {
      issues.push({
        severity: 'error',
        message: `Tầng ${activeFloorNum}: Bị trùng ${altarCount} Phòng thờ trên cùng một tầng`,
      });
    }

    // 5. Include cross-floor layoutEngine warnings for this floor
    for (const w of layoutValidation.warnings) {
      if (w.floor != null && w.floor !== activeFloorNum) continue;
      if (issues.some((i) => i.message === w.message)) continue;
      issues.push({ severity: 'warn', message: w.message });
    }

    return { issues, flaggedRoomIds };
  }, [floorLayout, activeFloorNum, config.interior?.placedItems, config.landWidth, config.hasBalcony, customPoly, layoutValidation.warnings]);

  // Detect shared interior walls between adjacent rooms on this floor for direct 2D dragging!
  const sharedInnerWalls = useMemo(() => {
    const segs: Array<{
      id: string;
      axis: 'x' | 'z';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      roomA: RoomRect;
      roomB: RoomRect;
      isPrimarySplit: boolean;
    }> = [];
    const rms = floorLayout.rooms.filter((r) => r.type !== 'skylight');
    for (let i = 0; i < rms.length; i++) {
      for (let j = i + 1; j < rms.length; j++) {
        const a = rms[i];
        const b = rms[j];
        const aMinX = a.cx - a.width / 2;
        const aMaxX = a.cx + a.width / 2;
        const aMinZ = a.cz - a.depth / 2;
        const aMaxZ = a.cz + a.depth / 2;
        const bMinX = b.cx - b.width / 2;
        const bMaxX = b.cx + b.width / 2;
        const bMinZ = b.cz - b.depth / 2;
        const bMaxZ = b.cz + b.depth / 2;

        // Horizontal shared wall (constant Z, spans along X)
        if (Math.abs(aMaxZ - bMinZ) < 0.28 || Math.abs(bMaxZ - aMinZ) < 0.28) {
          const ov1 = Math.max(aMinX, bMinX);
          const ov2 = Math.min(aMaxX, bMaxX);
          if (ov2 - ov1 >= 0.9) {
            const z = Math.abs(aMaxZ - bMinZ) < 0.28 ? aMaxZ : aMinZ;
            const topRoom = a.cz < b.cz ? a : b;
            const botRoom = a.cz < b.cz ? b : a;
            segs.push({
              id: `inner-h-${topRoom.id}-${botRoom.id}`,
              axis: 'z',
              x1: ov1,
              y1: z,
              x2: ov2,
              y2: z,
              roomA: topRoom,
              roomB: botRoom,
              isPrimarySplit: ov2 - ov1 >= floorLayout.bounds.width * 0.65,
            });
          }
        }
        // Vertical shared wall (constant X, spans along Z)
        if (Math.abs(aMaxX - bMinX) < 0.28 || Math.abs(bMaxX - aMinX) < 0.28) {
          const ov1 = Math.max(aMinZ, bMinZ);
          const ov2 = Math.min(aMaxZ, bMaxZ);
          if (ov2 - ov1 >= 0.9) {
            const x = Math.abs(aMaxX - bMinX) < 0.28 ? aMaxX : aMinX;
            const leftRoom = a.cx < b.cx ? a : b;
            const rightRoom = a.cx < b.cx ? b : a;
            segs.push({
              id: `inner-v-${leftRoom.id}-${rightRoom.id}`,
              axis: 'x',
              x1: x,
              y1: ov1,
              x2: x,
              y2: ov2,
              roomA: leftRoom,
              roomB: rightRoom,
              isPrimarySplit: false,
            });
          }
        }
      }
    }
    return segs;
  }, [floorLayout]);

  const selectedRoomObj2D = useMemo(
    () => floorLayout.rooms.find((r) => r.id === selectedRoomId2D) || null,
    [floorLayout.rooms, selectedRoomId2D]
  );

  // Staircase coordinates
  const innerW = Math.max(3.1, W - wallT * 2);
  const stairW = Math.min(0.95, innerW * 0.16);
  const stairD = 2.4;
  const stairPos = config.stairPosition || 'left';
  const stairX =
    stairPos === 'left'
      ? -innerW / 2 + stairW / 2 + 0.12
      : stairPos === 'center'
      ? 0
      : innerW / 2 - stairW / 2 - 0.12;
  const stairZ = stairPos === 'right' ? houseCenterZ + houseD * 0.08 : houseCenterZ - 0.35;

  const renderFurniture = (room: RoomRect) => {
    const rx = toX(room.cx - room.width / 2);
    const ry = toY(room.cz - room.depth / 2);
    const rw = toS(room.width);
    const rd = toS(room.depth);
    const stroke = '#78716C';

    if (room.type === 'living') {
      const sofaW = Math.min(toS(0.85), rw * 0.2);
      const sofaH = Math.min(toS(2.3), rd * 0.58);
      const sofaX = rx + 10;
      const sofaY = ry + (rd - sofaH) / 2;
      return (
        <g opacity={0.85} pointerEvents="none">
          {/* Rug */}
          <rect
            x={rx + rw * 0.22}
            y={ry + rd * 0.22}
            width={rw * 0.5}
            height={rd * 0.56}
            rx={4}
            fill="#EAE4D9"
            stroke="#D6CFC2"
            strokeWidth={1}
          />
          {/* Sofa */}
          <rect x={sofaX} y={sofaY} width={sofaW} height={sofaH} rx={3} fill="#CBD5E1" stroke={stroke} strokeWidth={1.2} />
          <rect x={sofaX} y={sofaY} width={sofaW * 0.32} height={sofaH} rx={2} fill="#94A3B8" />
          {/* Coffee Table */}
          <rect
            x={sofaX + sofaW + 14}
            y={ry + rd * 0.34}
            width={Math.min(toS(0.75), rw * 0.18)}
            height={rd * 0.32}
            rx={3}
            fill="#E7D8C5"
            stroke={stroke}
            strokeWidth={1}
          />
          {/* TV Console right */}
          <rect
            x={rx + rw - 18}
            y={ry + rd * 0.28}
            width={11}
            height={rd * 0.44}
            rx={2}
            fill="#57534E"
          />
        </g>
      );
    }

    if (room.type === 'kitchen') {
      const counterW = Math.min(rw * 0.62, toS(2.8));
      const counterH = Math.min(toS(0.62), rd * 0.24);
      const dtW = Math.min(rw * 0.42, toS(1.4));
      const dtH = Math.min(rd * 0.32, toS(0.85));
      const dtX = rx + (rw - dtW) / 2;
      const dtY = ry + rd * 0.52;
      return (
        <g opacity={0.85} pointerEvents="none">
          {/* Kitchen counter */}
          <rect x={rx + 8} y={ry + 6} width={counterW} height={counterH} rx={2} fill="#E7E5E4" stroke={stroke} strokeWidth={1.2} />
          {/* Sink */}
          <rect x={rx + 18} y={ry + 10} width={counterW * 0.24} height={counterH - 8} rx={2} fill="#FFFFFF" stroke={stroke} strokeWidth={1} />
          {/* Stove burners */}
          <circle cx={rx + counterW * 0.7} cy={ry + 6 + counterH * 0.35} r={3.5} fill="none" stroke="#44403C" strokeWidth={1.2} />
          <circle cx={rx + counterW * 0.82} cy={ry + 6 + counterH * 0.65} r={3.5} fill="none" stroke="#44403C" strokeWidth={1.2} />
          {/* Dining table + 4 chairs */}
          <rect x={dtX} y={dtY} width={dtW} height={dtH} rx={3} fill="#E7D8C5" stroke={stroke} strokeWidth={1.2} />
          {[0.25, 0.75].map((p, i) => (
            <React.Fragment key={i}>
              <rect x={dtX + dtW * p - 6} y={dtY - 7} width={12} height={6} rx={1.5} fill="#D6C4AE" stroke={stroke} strokeWidth={0.8} />
              <rect x={dtX + dtW * p - 6} y={dtY + dtH + 1} width={12} height={6} rx={1.5} fill="#D6C4AE" stroke={stroke} strokeWidth={0.8} />
            </React.Fragment>
          ))}
        </g>
      );
    }

    if (room.type === 'bedroom') {
      const bedW = Math.min(toS(1.7), rw * 0.46);
      const bedH = Math.min(toS(1.95), rd * 0.55);
      const bedX = rx + (rw - bedW) / 2;
      const bedY = ry + 10;
      return (
        <g opacity={0.88} pointerEvents="none">
          {/* Bed */}
          <rect x={bedX} y={bedY} width={bedW} height={bedH} rx={4} fill="#FFFFFF" stroke={stroke} strokeWidth={1.2} />
          {/* Blanket */}
          <rect x={bedX + 1} y={bedY + bedH * 0.36} width={bedW - 2} height={bedH * 0.63} rx={3} fill="#E5DCD0" />
          {/* Pillows */}
          <rect x={bedX + 5} y={bedY + 5} width={bedW * 0.4} height={bedH * 0.2} rx={3} fill="#F5F5F4" stroke={stroke} strokeWidth={0.9} />
          <rect x={bedX + bedW * 0.55 - 5} y={bedY + 5} width={bedW * 0.4} height={bedH * 0.2} rx={3} fill="#F5F5F4" stroke={stroke} strokeWidth={0.9} />
          {/* Wardrobe left */}
          {rw > 90 && (
            <rect x={rx + 6} y={ry + rd * 0.3} width={14} height={Math.min(rd * 0.45, 52)} rx={1.5} fill="#D6C4AE" stroke={stroke} strokeWidth={1} />
          )}
        </g>
      );
    }

    if (room.type === 'bathroom') {
      return (
        <g opacity={0.85} pointerEvents="none">
          {/* Vanity sink */}
          <rect x={rx + 6} y={ry + 6} width={Math.min(rw - 12, 32)} height={14} rx={2} fill="#FFFFFF" stroke={stroke} strokeWidth={1} />
          {/* Toilet */}
          <ellipse cx={rx + rw * 0.65} cy={ry + rd * 0.62} rx={7} ry={9} fill="#FFFFFF" stroke={stroke} strokeWidth={1} />
        </g>
      );
    }

    if (room.type === 'study') {
      return (
        <g opacity={0.85} pointerEvents="none">
          <rect x={rx + rw * 0.25} y={ry + 10} width={rw * 0.5} height={18} rx={2} fill="#E7D8C5" stroke={stroke} strokeWidth={1.1} />
          <circle cx={rx + rw * 0.5} cy={ry + 38} r={7} fill="#CBD5E1" stroke={stroke} strokeWidth={1} />
          <rect x={rx + 6} y={ry + rd * 0.25} width={11} height={rd * 0.45} rx={1.5} fill="#C99B6B" stroke={stroke} strokeWidth={0.9} />
        </g>
      );
    }

    if (room.type === 'gym') {
      return (
        <g opacity={0.85} pointerEvents="none">
          <rect x={rx + rw * 0.16} y={ry + rd * 0.22} width={22} height={Math.min(48, rd * 0.5)} rx={3} fill="#475569" stroke="#1E293B" strokeWidth={1} />
          <rect x={rx + rw * 0.58} y={ry + rd * 0.24} width={20} height={Math.min(46, rd * 0.48)} rx={2} fill="#7DD3FC" stroke="#0284C7" strokeWidth={1} />
        </g>
      );
    }

    if (room.type === 'garage-room') {
      const carCount = room.width >= 6.4 ? 2 : 1;
      const carW = Math.min(rw / carCount - 18, 42);
      const carD = Math.min(rd * 0.56, 86);
      const offsets = carCount === 2 ? [-rw * 0.22, rw * 0.22] : [0];
      return (
        <g opacity={0.88} pointerEvents="none">
          {offsets.map((ox, idx) => {
            const cx = rx + rw / 2 + ox;
            const cy = ry + rd * 0.52;
            return (
              <g key={idx}>
                {/* Parking bay dashed box */}
                <rect
                  x={cx - carW / 2 - 5}
                  y={cy - carD / 2 - 6}
                  width={carW + 10}
                  height={carD + 12}
                  rx={3}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth={1.1}
                  strokeDasharray="4,3"
                />
                {/* Top-down car outline */}
                <rect
                  x={cx - carW / 2}
                  y={cy - carD / 2}
                  width={carW}
                  height={carD}
                  rx={8}
                  fill="#E2E8F0"
                  stroke="#334155"
                  strokeWidth={1.3}
                />
                {/* Front & rear windshields */}
                <rect
                  x={cx - carW * 0.36}
                  y={cy - carD * 0.24}
                  width={carW * 0.72}
                  height={carD * 0.48}
                  rx={4}
                  fill="#94A3B8"
                  fillOpacity={0.5}
                  stroke="#475569"
                  strokeWidth={0.9}
                />
              </g>
            );
          })}
        </g>
      );
    }

    if (room.type === 'pool') {
      const padX = Math.max(8, rw * 0.12);
      const padY = Math.max(8, rd * 0.14);
      const pw = Math.max(24, rw - padX * 2);
      const pd = Math.max(24, rd - padY * 2);
      return (
        <g opacity={0.9} pointerEvents="none">
          {/* Pool coping border + turquoise mosaic water basin */}
          <rect x={rx + padX - 3} y={ry + padY - 3} width={pw + 6} height={pd + 6} rx={5} fill="#CBD5E1" stroke="#64748B" strokeWidth={1.1} />
          <rect x={rx + padX} y={ry + padY} width={pw} height={pd} rx={3} fill="#38BDF8" fillOpacity={0.55} stroke="#0284C7" strokeWidth={1.2} />
          {/* Swimming lane / water ripple lines */}
          <line x1={rx + padX + pw * 0.33} y1={ry + padY + 6} x2={rx + padX + pw * 0.33} y2={ry + padY + pd - 6} stroke="#E0F2FE" strokeWidth={1} strokeDasharray="4,3" />
          <line x1={rx + padX + pw * 0.67} y1={ry + padY + 6} x2={rx + padX + pw * 0.67} y2={ry + padY + pd - 6} stroke="#E0F2FE" strokeWidth={1} strokeDasharray="4,3" />
          {/* Entry steps */}
          <rect x={rx + padX + 3} y={ry + padY + 3} width={Math.min(18, pw * 0.25)} height={6} fill="#BAE6FD" stroke="#0369A1" strokeWidth={0.8} />
          <rect x={rx + padX + 3} y={ry + padY + 10} width={Math.min(14, pw * 0.2)} height={5} fill="#E0F2FE" stroke="#0369A1" strokeWidth={0.7} />
        </g>
      );
    }

    if (room.type === 'wooden-pavilion') {
      const padX = Math.max(8, rw * 0.1);
      const padY = Math.max(8, rd * 0.1);
      const ww = Math.max(24, rw - padX * 2);
      const wd = Math.max(24, rd - padY * 2);
      return (
        <g opacity={0.9} pointerEvents="none">
          {/* Raised timber deck + plank lines */}
          <rect x={rx + padX} y={ry + padY} width={ww} height={wd} rx={3} fill="#D6A97A" fillOpacity={0.42} stroke="#78350F" strokeWidth={1.3} />
          {[0.25, 0.5, 0.75].map((t) => (
            <line
              key={t}
              x1={rx + padX + 2}
              y1={ry + padY + wd * t}
              x2={rx + padX + ww - 2}
              y2={ry + padY + wd * t}
              stroke="#92400E"
              strokeWidth={0.6}
              strokeOpacity={0.45}
            />
          ))}
          {/* 4 Corner wooden columns */}
          {[
            [rx + padX + 4, ry + padY + 4],
            [rx + padX + ww - 4, ry + padY + 4],
            [rx + padX + 4, ry + padY + wd - 4],
            [rx + padX + ww - 4, ry + padY + wd - 4],
          ].map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r={3.5} fill="#78350F" stroke="#451A03" strokeWidth={0.8} />
          ))}
          {/* Low wooden tea table in center */}
          <rect x={rx + rw * 0.36} y={ry + rd * 0.38} width={rw * 0.28} height={rd * 0.24} rx={2} fill="#92400E" fillOpacity={0.75} stroke="#451A03" strokeWidth={1} />
        </g>
      );
    }

    if (room.type === 'balcony' || room.type === 'laundry') {
      const dx = rx + rw - 16;
      const dy = ry + rd - 16;
      return (
        <g opacity={0.9} pointerEvents="none">
          {/* Floor drain grate symbol (Phễu thoát nước sàn D90) */}
          <rect x={dx - 6} y={dy - 6} width={12} height={12} rx={1.5} fill="#E2E8F0" stroke="#0284C7" strokeWidth={1.1} />
          <circle cx={dx} cy={dy} r={3} fill="#38BDF8" stroke="#0369A1" strokeWidth={0.8} />
          <line x1={dx - 4} y1={dy - 4} x2={dx + 4} y2={dy + 4} stroke="#0369A1" strokeWidth={0.7} />
          <line x1={dx + 4} y1={dy - 4} x2={dx - 4} y2={dy + 4} stroke="#0369A1" strokeWidth={0.7} />
          {rw >= 62 && rd >= 34 && (
            <text x={dx - 10} y={dy + 3} textAnchor="end" fontSize={7.5} fontWeight={600} fill="#0369A1">
              Thoát nước
            </text>
          )}
        </g>
      );
    }

    return null;
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#F8F6F1] select-none">
      {/* Top Blueprint Bar */}
      <div className="px-4 py-2 bg-white border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-semibold text-stone-500 mr-1">Mặt bằng 2D:</span>
          {auxLayouts.basement && (
            <button
              type="button"
              onClick={() => setAuxFloorMode('basement')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                auxFloorMode === 'basement'
                  ? 'bg-stone-900 text-white shadow-xs'
                  : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
              }`}
            >
              Bán hầm ({auxLayouts.basement.totalAreaM2}m²)
            </button>
          )}
          {layouts.map((fl) => (
            <React.Fragment key={fl.floor}>
              <button
                onClick={() => {
                  setAuxFloorMode('none');
                  onSelectFloor(fl.floor);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  auxFloorMode === 'none' && activeFloorNum === fl.floor
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                Tầng {fl.floor} ({v2Solve ? fl.totalAreaM2 : getUnifiedFloorAreaM2(fl, activeIrregularShell)}m²)
              </button>
              {fl.floor === 1 && auxLayouts.mezzanine && (
                <button
                  type="button"
                  onClick={() => setAuxFloorMode('mezzanine')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    auxFloorMode === 'mezzanine'
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100'
                  }`}
                >
                  Tầng lửng
                </button>
              )}
            </React.Fragment>
          ))}
        </div>
        <div className="flex items-center gap-1.5 relative">
          {onApplyRoomAction && auxFloorMode !== 'basement' && (() => {
            const effFl = auxFloorMode === 'mezzanine' ? 1.5 : activeFloorNum;
            const effTag = auxFloorMode === 'mezzanine' ? 'Tầng lửng' : `T${activeFloorNum}`;
            return (
            <>
              <button
                type="button"
                onClick={() => setShowAddMenu((v) => !v)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Thêm phòng {effTag}
              </button>
              {showAddMenu && (
                <div className="absolute right-0 top-9 z-30 w-60 max-h-80 overflow-y-auto bg-white rounded-xl border border-stone-200 shadow-xl p-1.5 space-y-0.5">
                  {(
                    [
                      ['living', '🛋️ Phòng khách'],
                      ['kitchen', '🍽️ Bếp & Phòng ăn'],
                      ['bedroom', '🛏️ Phòng ngủ mới'],
                      ['bathroom', '🚿 Nhà vệ sinh (WC)'],
                      ['garage-room', '🚗 Gara ô tô trong nhà'],
                      ['pool', '🏊 Khu Bể bơi trong nhà'],
                      ['wooden-pavilion', '🏯 Nhà sàn bằng gỗ'],
                      ['altar', '🏮 Phòng thờ / Gian thờ'],
                      ['gym', '🏋️ Phòng Gym / Thể thao'],
                      ['study', '📚 Phòng đọc sách / Làm việc'],
                      ['balcony', '🌿 Ban công / Sân thượng'],
                      ['laundry', '🫧 Phòng giặt & Sân phơi'],
                      ['dressing', '👗 Phòng thay đồ (Walk-in)'],
                      ['entertainment', '🎬 Phòng giải trí / Karaoke'],
                      ['kids', '🧸 Phòng trẻ em'],
                      ['tea-room', '🍵 Phòng trà / Sinh hoạt chung'],
                      ['storage', '📦 Phòng kho'],
                      ['skylight', '☀️ Giếng trời tiểu cảnh'],
                      ['hallway', '🚪 Hành lang / Sảnh chung'],
                    ] as Array<[RoomType, string]>
                  ).map(([rt, displayLbl]) => {
                    const lbl = displayLbl.replace(/^[^\s]+\s+/, '');
                    return (
                    <button
                      key={rt}
                      type="button"
                      onClick={() => {
                        const action: RoomAction = { action: 'add', floor: effFl, type: rt, label: lbl };
                        setShowAddMenu(false);
                        if (effFl === 1.5) {
                          onApplyRoomAction(action);
                          setRecentRoomActionNote(`Đã thêm "${lbl}" vào Tầng lửng`);
                          return;
                        }
                        // Dry-run the addition to calculate exact trade-offs (lost balcony, shrunk WC/bedrooms) before mutating layout!
                        const beforeFloor = layouts.find((fl) => fl.floor === activeFloorNum);
                        const { nextConfig } = applyRoomActionsWithValidation(config, [action]);
                        const afterLayouts = computeBuildingLayout(nextConfig);
                        const afterFloor = afterLayouts.find((fl) => fl.floor === activeFloorNum);

                        const beforeRooms = (beforeFloor?.rooms || []).filter((r) => r.type !== 'skylight');
                        const afterRooms = (afterFloor?.rooms || []).filter((r) => r.type !== 'skylight');

                        const lostRooms: Array<{ label: string; areaM2: number }> = [];
                        const shrunkRooms: Array<{ label: string; beforeM2: number; afterM2: number }> = [];
                        for (const br of beforeRooms) {
                          const match = afterRooms.find((ar) => ar.id === br.id || ar.label === br.label);
                          if (!match) {
                            lostRooms.push({ label: br.label, areaM2: br.areaM2 });
                          } else if (br.areaM2 - match.areaM2 >= 0.45) {
                            shrunkRooms.push({ label: br.label, beforeM2: br.areaM2, afterM2: match.areaM2 });
                          }
                        }
                        const newlyAdded = afterRooms.find(
                          (ar) => !beforeRooms.some((br) => br.id === ar.id || br.label === ar.label)
                        );
                        const validatorWarnings = afterFloor?.graphValidation?.errors || [];

                        if (lostRooms.length > 0 || shrunkRooms.length > 0 || validatorWarnings.length > 0) {
                          setPendingAddTradeoff({
                            action,
                            floorNum: activeFloorNum,
                            addedLabel: newlyAdded?.label || lbl,
                            addedAreaM2: newlyAdded?.areaM2,
                            lostRooms,
                            shrunkRooms,
                            validatorWarnings,
                          });
                        } else {
                          onApplyRoomAction(action);
                          setRecentRoomActionNote(`Đã thêm "${lbl}" vào Tầng ${activeFloorNum}`);
                        }
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-700 hover:bg-amber-50 hover:text-amber-900 cursor-pointer"
                    >
                      {displayLbl}
                    </button>
                    );
                  })}
                </div>
              )}
            </>
            );
          })()}
          {onApplyRoomAction && auxFloorMode !== 'basement' && (() => {
            const effFl = auxFloorMode === 'mezzanine' ? 1.5 : activeFloorNum;
            const removableRooms = floorLayout.rooms.filter(
              (r) => !(effFl === 1.5 && (r.type === 'skylight' || /thông tầng/i.test(r.label)))
            );
            if (removableRooms.length <= 1) return null;
            const lastRm = removableRooms[removableRooms.length - 1];
            return (
            <div className="hidden sm:flex items-center gap-1">
              <button
                key={lastRm.id}
                type="button"
                title={`Xóa "${lastRm.label}" khỏi ${effFl === 1.5 ? 'Tầng lửng' : `Tầng ${activeFloorNum}`}`}
                onClick={() =>
                  onApplyRoomAction({ action: 'remove', floor: effFl, labelMatch: lastRm.label })
                }
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-semibold cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Bớt phòng
              </button>
            </div>
            );
          })()}
        </div>
      </div>

      {/* Per-Floor Wall Overhang (Văng tầng) & Room Partition Adjuster Bar */}
      {onUpdateFloorOverride && (
        <div className="px-4 py-2 bg-amber-50/70 border-b border-amber-200/70 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
          <span className="font-bold text-amber-900">Chỉnh tường Tầng {activeFloorNum}:</span>
          {(
            [
              ['frontDelta', 'Mặt trước', -3.5, 2.5],
              ['backDelta', 'Mặt sau', -3.0, 2.0],
              ['leftDelta', 'Bên trái', -2.0, 2.0],
              ['rightDelta', 'Bên phải', -2.0, 2.0],
              ['splitShift', 'Vách phòng', -2.0, 2.0],
            ] as Array<[keyof FloorWallOverride, string, number, number]>
          ).map(([key, label, min, max]) => {
            const val = activeOv[key] ?? 0;
            return (
              <label key={key} className="flex items-center gap-1.5 text-stone-700">
                <span className="font-medium">{label}</span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={0.1}
                  value={Math.round(val * 100) / 100}
                  onChange={(e) =>
                    onUpdateFloorOverride(activeFloorNum, { [key]: Math.round(parseFloat(e.target.value) * 100) / 100 })
                  }
                  className="w-16 accent-amber-600 cursor-pointer"
                />
                <span
                  className={`font-mono font-bold w-10 text-right ${
                    val > 0 ? 'text-emerald-700' : val < 0 ? 'text-sky-700' : 'text-stone-400'
                  }`}
                >
                  {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}m
                </span>
              </label>
            );
          })}
          <button
            type="button"
            title="Đặt lại tường tầng này về mặc định"
            onClick={() =>
              onUpdateFloorOverride(activeFloorNum, {
                frontDelta: 0,
                backDelta: 0,
                leftDelta: 0,
                rightDelta: 0,
                splitShift: 0,
              })
            }
            className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset T{activeFloorNum}
          </button>
        </div>
      )}

      {/* Irregular Plot Spatial Efficiency & Dead-Area Explainability Bar (Reads directly from Solver V2 when active!) */}
      {v2Solve ? (
        (() => {
          const d = v2Solve.derived;
          const flV2 = d.floors.find((f) => f.floor === activeFloorNum) || d.floors[0];
          return (
            <div className="px-3 py-1.5 bg-gradient-to-r from-emerald-50/80 via-stone-50 to-sky-50/70 border-b border-stone-200 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold text-[10px]">
                ⚡ Solver V2 (mm)
              </span>
              {flV2 && (
                <span className="text-stone-800">
                  Sàn kín T{flV2.floor}: <strong>{flV2.enclosedFloorAreaM2}m²</strong> · Mở: <strong>{flV2.openFloorAreaM2}m²</strong>
                </span>
              )}
              <span className="text-stone-700">
                Tận dụng đất: <strong>{d.landUtilization.pct}%</strong> ({d.landUtilization.numeratorM2}/{d.landUtilization.denominatorM2}m²)
              </span>
              <span className="text-emerald-800">
                Tận dụng nêm: <strong>{d.wedgeUtilization.pct}%</strong> ({d.wedgeUtilization.numeratorM2}/{d.wedgeUtilization.denominatorM2}m²)
              </span>
              <span
                className={`px-1.5 py-0.5 rounded font-semibold ${
                  d.deadAreaRatio.pct <= 5
                    ? 'bg-emerald-100 text-emerald-800'
                    : d.deadAreaRatio.pct <= 10
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                Diện tích chết: {d.deadAreaRatio.pct}% ({d.deadAreaRatio.numeratorM2}/{d.deadAreaRatio.denominatorM2}m²)
              </span>
              <span className="text-stone-700">
                Phòng chính: <strong>{d.mainRoomEfficiency.pct}%</strong> ({d.mainRoomEfficiency.numeratorM2}/{d.mainRoomEfficiency.denominatorM2}m²)
              </span>
              {flV2 && (
                <span className="text-[10px] text-emerald-700 font-semibold">
                  ✓ Sai số phân hoạch: {flV2.partitionDriftPct}%
                </span>
              )}
            </div>
          );
        })()
      ) : irregularMetrics && (
        <div className="px-3 py-1.5 bg-gradient-to-r from-emerald-50/70 via-stone-50 to-amber-50/60 border-b border-stone-200 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
          <span className="font-bold text-stone-800">📐 Chỉ số đất méo:</span>
          <span className="text-stone-700">
            Tận dụng đất: <strong>{irregularMetrics.utilizationPct}%</strong> ({irregularMetrics.usableTotalM2}/{irregularMetrics.landAreaM2}m²)
          </span>
          <span className="text-emerald-800">
            Tận dụng góc nêm: <strong>{irregularMetrics.wedgeUtilizationPct}%</strong> ({irregularMetrics.wedgeAssignedM2}/{irregularMetrics.wedgeTotalM2}m²)
          </span>
          <span
            className={`px-1.5 py-0.5 rounded font-semibold ${
              irregularMetrics.deadAreaPct <= 5
                ? 'bg-emerald-100 text-emerald-800'
                : irregularMetrics.deadAreaPct <= 10
                ? 'bg-amber-100 text-amber-800'
                : 'bg-rose-100 text-rose-800'
            }`}
          >
            Diện tích chết: {irregularMetrics.deadAreaPct}% ({irregularMetrics.deadAreaM2}/{irregularMetrics.buildableAreaM2}m²)
          </span>
          <span className="text-stone-700">
            Hiệu quả phòng chính: <strong>{irregularMetrics.mainRoomEfficiencyPct}%</strong>
          </span>
          {irregularMetrics.deadAreaWarning && (
            <span className="text-rose-700 font-semibold">⚠️ {irregularMetrics.deadAreaWarning}</span>
          )}
          {activeIrregularShell && (activeIrregularShell.hiddenWedgeIds?.length || 0) > 0 && onUpdateWedgeOverride && (
            <button
              type="button"
              onClick={() => {
                activeIrregularShell.hiddenWedgeIds?.forEach((wid) => onUpdateWedgeOverride(wid, 'cabinet'));
              }}
              className="ml-auto px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold cursor-pointer"
            >
              ↺ Khôi phục {activeIrregularShell.hiddenWedgeIds?.length} khối góc vát đã ẩn
            </button>
          )}
        </div>
      )}

      {/* Selected Irregular Wedge Inspector & Role Switcher (P1.1) */}
      {selectedWedgeId && activeIrregularShell && (() => {
        const w = activeIrregularShell.smartWedges.find((item) => item.id === selectedWedgeId);
        if (!w) return null;
        return (
          <div className="px-3 py-2 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-amber-950">
                📐 Đang chọn: {activeFloorNum === 1 ? w.labelFloor1 : w.labelUpper} ({w.areaM2} m² · dài {w.linearLengthM} md)
              </span>
              <span className="text-[11px] text-amber-800">
                {w.kind === 'rear-utility'
                  ? 'Tính vào diện tích sàn xây dựng'
                  : w.role === 'planter'
                  ? 'Tiểu cảnh / bồn cây (không cộng đơn giá xây thô)'
                  : 'Tính theo đơn giá tủ âm/kho vát (md), không nhân đơn giá xây thô'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {onUpdateWedgeOverride && (
                <>
                  {(
                    [
                      ['open-balcony', 'Ban công / Sân mở'],
                      ['planter', 'Bồn cây / Tiểu cảnh'],
                      ['wet-kitchen', 'Bếp ướt / Giặt'],
                      ['storage', 'Kho nhỏ có cửa'],
                      ['cabinet', 'Tủ nông áp tường'],
                    ] as const
                  ).map(([r, lbl]) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onUpdateWedgeOverride(w.id, r)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        w.role === r
                          ? 'bg-stone-900 text-white'
                          : 'bg-white border border-amber-300 text-amber-950 hover:bg-amber-100'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateWedgeOverride(w.id, 'hidden');
                      setSelectedWedgeId(null);
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                  >
                    Xóa / Để trống
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedWedgeId(null)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold text-stone-600 hover:bg-amber-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        );
      })()}

      {/* Responsive SVG Canvas */}
      <div className="flex-1 overflow-auto flex items-center justify-center p-3">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgW} ${svgH}`}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerLeave={handleSvgPointerUp}
          className="max-w-full max-h-full w-auto h-auto drop-shadow-xs touch-none"
          style={{ minHeight: '340px' }}
        >
          <defs>
            <pattern id="cad-grid" width={pxPerM} height={pxPerM} patternUnits="userSpaceOnUse">
              <path d={`M ${pxPerM} 0 L 0 0 0 ${pxPerM}`} fill="none" stroke="#E7E5E0" strokeWidth="0.8" />
            </pattern>
          </defs>

          {/* Subtle CAD grid */}
          <rect width={svgW} height={svgH} fill="#FCFBF8" />
          <rect x={toX(-W / 2)} y={toY(-D / 2)} width={toS(W)} height={toS(D)} fill="url(#cad-grid)" />

          {/* Land Plot Boundary (Custom Polygon if irregular, or dashed rectangle) */}
          {customPoly ? (
            <g>
              <polygon
                points={customPoly.map((p) => `${toX(p.x)},${toY(p.z)}`).join(' ')}
                fill="rgba(245, 158, 11, 0.08)"
                stroke="#D97706"
                strokeWidth={2.2}
                strokeDasharray="7 4"
              />
              {customPoly.map((a, idx) => {
                const b = customPoly[(idx + 1) % customPoly.length];
                const mx = toX((a.x + b.x) / 2);
                const my = toY((a.z + b.z) / 2);
                return (
                  <text
                    key={`poly-len-${idx}`}
                    x={mx}
                    y={my - 5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#B45309"
                  >
                    {edgeLength(a, b)}m
                  </text>
                );
              })}
              <text
                x={toX(0)}
                y={padTop - 8}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="#B45309"
              >
                (Đất đa giác: {computePolygonArea(customPoly)} m²)
              </text>
              {/* PURE SOLVER V2.1 POLYGON SHELL + DISJOINT WEDGE CELLS (Zero V1 Hybrid!) */}
              {v2Solve && v2Solve.model.buildableEnvelope.length >= 3 ? (
                (() => {
                  const shellPolyM = getV2ShellPolygonM(v2Solve);
                  const v2Wedges = getV2WedgeRenderItems(v2Solve, activeFloorNum);
                  const flV2 = v2Solve.derived.floors.find((f) => f.floor === activeFloorNum) || v2Solve.derived.floors[0];
                  return (
                    <g>
                      <polygon
                        points={shellPolyM.map((p) => `${toX(p.x)},${toY(p.z)}`).join(' ')}
                        fill="#FFFFFF"
                        fillOpacity={0.94}
                        stroke="#1C1917"
                        strokeWidth={4.5}
                        strokeLinejoin="round"
                        pointerEvents="none"
                      />
                      {v2Wedges.map((w) => {
                        const isDead = w.kind === 'unassigned';
                        const isLight = w.kind === 'lightwell';
                        const isOpen = !w.enclosed && !isDead;
                        const isCab = w.kind === 'cabinet';
                        const isSel = selectedWedgeId === w.overrideKey;
                        const fill = isSel
                          ? 'rgba(245, 158, 11, 0.34)'
                          : isDead
                          ? 'rgba(244, 63, 94, 0.16)'
                          : isLight
                          ? 'rgba(14, 165, 233, 0.22)'
                          : isOpen
                          ? 'rgba(34, 197, 94, 0.18)'
                          : isCab
                          ? 'rgba(217, 119, 6, 0.18)'
                          : 'rgba(14, 165, 233, 0.14)';
                        const stroke = isSel
                          ? '#B45309'
                          : isDead
                          ? '#E11D48'
                          : isLight
                          ? '#0284C7'
                          : isOpen
                          ? '#16A34A'
                          : isCab
                          ? '#D97706'
                          : '#0369A1';
                        return (
                          <g
                            key={w.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedWedgeId((prev) => (prev === w.overrideKey ? null : w.overrideKey));
                            }}
                            className="cursor-pointer"
                          >
                            <polygon
                              points={w.polygonM.map((p) => `${toX(p.x)},${toY(p.z)}`).join(' ')}
                              fill={fill}
                              stroke={stroke}
                              strokeWidth={isSel ? 2.4 : 1.4}
                              strokeDasharray={isOpen || isLight || isDead ? '5 3' : undefined}
                              strokeLinejoin="round"
                            />
                            <text
                              x={toX(w.cx)}
                              y={toY(w.cz) - 1}
                              textAnchor="middle"
                              fontSize="7.3"
                              fontWeight="800"
                              fill={stroke}
                              pointerEvents="none"
                            >
                              {w.label}
                            </text>
                            <text
                              x={toX(w.cx)}
                              y={toY(w.cz) + 8}
                              textAnchor="middle"
                              fontSize="6.8"
                              fontWeight="700"
                              fill={stroke}
                              pointerEvents="none"
                            >
                              {w.areaM2} m²
                            </text>
                            <title>{`${w.label} — ${w.areaM2} m²`}</title>
                          </g>
                        );
                      })}
                      {flV2 && (
                        <g pointerEvents="none">
                          <rect x={toX(0) - 148} y={padTop + 4} width={296} height={18} rx={9} fill="#064E3B" />
                          <text x={toX(0)} y={padTop + 16} textAnchor="middle" fontSize="8.3" fontWeight="700" fill="#A7F3D0">
                            ⚡ V2.2 (1 lớp tường) • {v2Solve.model.topologyTag || 'Phân hoạch mm'} • Sàn kín T{activeFloorNum}: {flV2.enclosedFloorAreaM2}m²
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })()
              ) : activeIrregularShell &&
                (() => {
                  const shell = activeIrregularShell;
                  const isFl1 = activeFloorNum === 1 && auxFloorMode === 'none';
                  const unifiedFloorM2 = v2Solve ? floorLayout.totalAreaM2 : getUnifiedFloorAreaM2(floorLayout, shell);
                  return (
                    <g>
                      {/* Exterior slanted building shell walls & extended interior floor flush with plot boundary */}
                      <polygon
                        points={shell.shellPolygon.map((p) => `${toX(p.x)},${toY(p.z)}`).join(' ')}
                        fill="#FFFFFF"
                        fillOpacity={0.92}
                        stroke="#1C1917"
                        strokeWidth={4.5}
                        strokeLinejoin="round"
                        pointerEvents="none"
                      />
                      {/* Triangular Acute Corner Skylight Shaft */}
                      {shell.acuteLightwell && (
                        <g pointerEvents="none">
                          <polygon
                            points={shell.acuteLightwell.vertices.map((p) => `${toX(p.x)},${toY(p.z)}`).join(' ')}
                            fill="rgba(14, 165, 233, 0.22)"
                            stroke="#0284C7"
                            strokeWidth={1.8}
                            strokeDasharray="4 3"
                          />
                          <text
                            x={toX(shell.acuteLightwell.cx)}
                            y={toY(shell.acuteLightwell.cz) - 2}
                            textAnchor="middle"
                            fontSize="8"
                            fontWeight="800"
                            fill="#0369A1"
                          >
                            ☀️ Giếng trời {shell.acuteLightwell.angleDeg}°
                          </text>
                          <text
                            x={toX(shell.acuteLightwell.cx)}
                            y={toY(shell.acuteLightwell.cz) + 8}
                            textAnchor="middle"
                            fontSize="7.5"
                            fontWeight="700"
                            fill="#0284C7"
                          >
                            {shell.acuteLightwell.areaM2} m²
                          </text>
                        </g>
                      )}
                      {/* TRUE Clipped Smart Interior Utility & Built-in Slanted Cabinet Wedges (Clickable & 0.00m protrusion!) */}
                      {shell.smartWedges.map((w) => {
                        const isCab = w.role === 'cabinet';
                        const isOpen = w.isOpenZone;
                        const isSel = selectedWedgeId === w.id;
                        const lbl = isFl1 ? w.labelFloor1 : activeFloorNum === 2 && w.labelFloor2 ? w.labelFloor2 : w.labelUpper;
                        const shortTitle =
                          w.role === 'open-balcony'
                            ? isFl1
                              ? '🌿 Sân cây mở'
                              : activeFloorNum === 2
                              ? '🌤️ Ban công mở'
                              : '👕 Sân phơi mở'
                            : w.role === 'planter'
                            ? '🌿 Bồn cây vát'
                            : w.role === 'wet-kitchen'
                            ? isFl1
                              ? '🧺 Bếp ướt / Giặt'
                              : '👕 Giặt / Phơi'
                            : w.role === 'storage'
                            ? '📦 Kho có cửa'
                            : '🗄️ Tủ nông ≤0.6m';
                        return (
                          <g
                            key={w.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedWedgeId((prev) => (prev === w.id ? null : w.id));
                            }}
                            className="cursor-pointer"
                          >
                            <polygon
                              points={w.polygon.map((p) => `${toX(p.x)},${toY(p.z)}`).join(' ')}
                              fill={
                                isSel
                                  ? 'rgba(245, 158, 11, 0.34)'
                                  : isOpen
                                  ? 'rgba(34, 197, 94, 0.18)'
                                  : isCab
                                  ? 'rgba(217, 119, 6, 0.18)'
                                  : 'rgba(14, 165, 233, 0.15)'
                              }
                              stroke={isSel ? '#B45309' : isOpen ? '#16A34A' : isCab ? '#D97706' : '#0284C7'}
                              strokeWidth={isSel ? 2.4 : 1.4}
                              strokeDasharray={isOpen ? '5 3' : undefined}
                              strokeLinejoin="round"
                            />
                            <text
                              x={toX(w.cx)}
                              y={toY(w.cz) - 1}
                              textAnchor="middle"
                              fontSize="7.5"
                              fontWeight="800"
                              fill={isOpen ? '#166534' : isCab ? '#92400E' : '#075985'}
                              pointerEvents="none"
                            >
                              {shortTitle}
                            </text>
                            <text
                              x={toX(w.cx)}
                              y={toY(w.cz) + 8}
                              textAnchor="middle"
                              fontSize="7"
                              fontWeight="700"
                              fill={isOpen ? '#15803D' : isCab ? '#B45309' : '#0369A1'}
                              pointerEvents="none"
                            >
                              {w.areaM2} m² (bấm sửa)
                            </text>
                            <title>{`${lbl} — ${w.areaM2} m² (Bấm để đổi công năng hoặc xóa)`}</title>
                          </g>
                        );
                      })}
                      {/* Summary Pill: Unified Structural Area (Single Source of Truth) */}
                      <g pointerEvents="none">
                        <rect
                          x={toX(0) - 126}
                          y={padTop + 4}
                          width={252}
                          height={18}
                          rx={9}
                          fill="#064E3B"
                        />
                        <text
                          x={toX(0)}
                          y={padTop + 16}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="700"
                          fill="#A7F3D0"
                        >
                          ✓ Sàn xây dựng T{activeFloorNum}: {unifiedFloorM2}m² (vỏ đất {shell.utilizationPct}%)
                        </text>
                      </g>
                    </g>
                  );
                })()}
            </g>
          ) : (
            <rect
              x={toX(-W / 2)}
              y={toY(-D / 2)}
              width={toS(W)}
              height={toS(D)}
              fill="none"
              stroke="#A8A29E"
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
          )}

          {/* Front Yard / Setback (Floor 1) */}
          {activeFloorNum === 1 && (
            <g>
              <rect
                x={toX(-W / 2)}
                y={toY(houseFrontZ)}
                width={toS(W)}
                height={toS(D / 2 - houseFrontZ)}
                fill="#EFECE6"
                opacity={0.75}
              />
              {(() => {
                // Position "Sân trước" label cleanly away from the parked car/garage box so it NEVER gets clipped!
                const hasCarBox = Boolean(config.hasGarage || config.hasCar);
                const f1Door = layouts[0]?.doors?.find((d) => d.kind === 'main');
                const carSideSign = (f1Door ? f1Door.x : 0) <= 0.1 ? 1 : -1;
                const labelX = hasCarBox ? toX(-carSideSign * Math.max(0.85, W * 0.24)) : toX(0);
                const labelY = hasCarBox
                  ? toY(houseFrontZ + Math.min(0.45, Math.max(0.28, (D / 2 - houseFrontZ) * 0.22)))
                  : toY(houseFrontZ + (D / 2 - houseFrontZ) / 2) + 4;
                return (
                  <g pointerEvents="none">
                    <rect
                      x={labelX - 52}
                      y={labelY - 10}
                      width={104}
                      height={16}
                      rx={4}
                      fill="rgba(255,255,255,0.88)"
                      stroke="#D6D3D1"
                      strokeWidth={0.8}
                    />
                    <text
                      x={labelX}
                      y={labelY + 2}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#57534E"
                    >
                      Sân trước ({setback}m)
                    </text>
                  </g>
                );
              })()}

              {/* Garage & Car top-down CAD symbol — parked on the side OPPOSITE the main entrance door */}
              {(config.hasGarage || config.hasCar) && (() => {
                const f1MainDoor = layouts[0]?.doors?.find((d) => d.kind === 'main');
                const mainDoorX = f1MainDoor ? f1MainDoor.x : 0;
                const carSideSign = mainDoorX <= 0.1 ? 1 : -1;
                const carCx =
                  W >= 6.5
                    ? carSideSign * Math.max(1.5, W / 2 - 1.5)
                    : carSideSign * Math.max(0.8, W / 2 - 1.15);
                return (
                <g>
                  <rect
                    x={toX(carCx - 1.1)}
                    y={toY(houseFrontZ + 0.4)}
                    width={toS(2.2)}
                    height={toS(Math.min(setback - 0.7, 4.1))}
                    rx={6}
                    fill="rgba(255,255,255,0.75)"
                    stroke="#64748B"
                    strokeWidth={1.3}
                    strokeDasharray="4 3"
                  />
                  {config.hasCar && setback >= 4.5 && (
                    <g>
                      <rect
                        x={toX(carCx - 0.85)}
                        y={toY(houseFrontZ + 0.55)}
                        width={toS(1.7)}
                        height={toS(Math.min(setback - 0.9, 4.2))}
                        rx={8}
                        fill="#FFFFFF"
                        stroke="#334155"
                        strokeWidth={1.5}
                      />
                      <text
                        x={toX(carCx)}
                        y={toY(houseFrontZ + 0.55 + Math.min(setback - 0.9, 4.2) / 2) + 4}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="#334155"
                      >
                        Ô TÔ
                      </text>
                    </g>
                  )}
                </g>
                );
              })()}

              {/* Mini Pool — placed on opposite side from car */}
              {config.hasPool && (() => {
                const f1MainDoor = layouts[0]?.doors?.find((d) => d.kind === 'main');
                const mainDoorX = f1MainDoor ? f1MainDoor.x : 0;
                const carSideSign = mainDoorX <= 0.1 ? 1 : -1;
                const poolW = Math.min(2.2, W * 0.32);
                const poolCx =
                  config.hasCar || config.hasGarage
                    ? -carSideSign * Math.max(1.2, W / 2 - poolW / 2 - 0.4)
                    : 0;
                return (
                <g>
                  <rect
                    x={toX(poolCx - poolW / 2)}
                    y={toY(houseFrontZ + 0.5)}
                    width={toS(poolW)}
                    height={toS(Math.min(setback - 0.9, 3.0))}
                    rx={5}
                    fill="#BAE6FD"
                    stroke="#0284C7"
                    strokeWidth={1.4}
                  />
                  <text
                    x={toX(poolCx)}
                    y={toY(houseFrontZ + 0.5 + Math.min(setback - 0.9, 3.0) / 2) + 4}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#0369A1"
                  >
                    HỒ BƠI
                  </text>
                </g>
                );
              })()}

              {/* Explicit Rear Yard / Skylight Strip so frontSetback + houseD + rearSetback === landDepth! */}
              {floorLayout.rearSetback > 0.2 && (
                <g pointerEvents="none">
                  <rect
                    x={toX(-W / 2)}
                    y={toY(-D / 2)}
                    width={toS(W)}
                    height={toS(floorLayout.rearSetback)}
                    fill="#ECFDF5"
                    stroke="#A7F3D0"
                    strokeWidth={1}
                    strokeDasharray="4 3"
                  />
                  <text
                    x={toX(0)}
                    y={toY(-D / 2 + floorLayout.rearSetback / 2) + 3.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#047857"
                  >
                    SÂN SAU / GIẾNG TRỜI ({floorLayout.rearSetback.toFixed(1)}m) — Khớp {setback}m + {houseD.toFixed(1)}m + {floorLayout.rearSetback.toFixed(1)}m = {D}m
                  </text>
                </g>
              )}

              {/* Street strip */}
              <rect x={toX(-W / 2) - 24} y={toY(D / 2) + 8} width={toS(W) + 48} height={22} fill="#E7E5E4" rx={4} />
              <text x={toX(0)} y={toY(D / 2) + 23} textAnchor="middle" fontSize="10" fontWeight="600" fill="#57534E">
                MẶT ĐƯỜNG PHÍA TRƯỚC
              </text>
            </g>
          )}

          {/* ================= CENTRAL CORRIDOR (HÀNH LANG CHUNG) ================= */}
          {floorLayout.corridor && (() => {
            const corrW = Math.min(floorLayout.corridor.width, floorLayout.corridor.depth);
            const isNarrowHub = floorLayout.corridor.width < floorLayout.corridor.depth;
            return (
              <g pointerEvents="none">
                <rect
                  x={toX(floorLayout.corridor.cx - floorLayout.corridor.width / 2)}
                  y={toY(floorLayout.corridor.cz - floorLayout.corridor.depth / 2)}
                  width={toS(floorLayout.corridor.width)}
                  height={toS(floorLayout.corridor.depth)}
                  fill="#F3EFE6"
                  stroke="#D6D3D1"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
                <text
                  x={toX(floorLayout.corridor.cx)}
                  y={toY(floorLayout.corridor.cz) + 3.5}
                  textAnchor="middle"
                  fontSize={isNarrowHub ? '9' : '10'}
                  fontWeight="700"
                  fill="#78716C"
                  transform={
                    isNarrowHub
                      ? `rotate(-90 ${toX(floorLayout.corridor.cx)} ${toY(floorLayout.corridor.cz)})`
                      : undefined
                  }
                >
                  {isNarrowHub ? `HÀNH LANG / SẢNH (${corrW}m)` : `HÀNH LANG CHUNG (Rộng ${corrW}m)`}
                </text>
              </g>
            );
          })()}

          {/* ================= L-SHAPE WING (fallback only if courtyard not modeled in rooms) ================= */}
          {config.houseShape === 'l-shape' &&
            !floorLayout.rooms.some((r) => r.label.toLowerCase().includes('chữ l')) && (
            <g pointerEvents="none">
              <rect
                x={toX(floorLayout.bounds.minX)}
                y={toY(houseFrontZ)}
                width={toS(Math.min(W * 0.45, 4.4))}
                height={toS(Math.min(Math.max(1.8, setback - 0.85), 3.3))}
                fill="#FAF8F5"
                stroke="#1C1917"
                strokeWidth={2.4}
              />
              <text
                x={toX(floorLayout.bounds.minX + Math.min(W * 0.45, 4.4) / 2)}
                y={toY(houseFrontZ + Math.min(Math.max(1.8, setback - 0.85), 3.3) / 2) + 4}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="#44403C"
              >
                Cánh chữ L
              </text>
            </g>
          )}

          {/* ================= ROOMS ================= */}
          {floorLayout.rooms.map((room) => {
            const rx = toX(room.cx - room.width / 2);
            const ry = toY(room.cz - room.depth / 2);
            const rw = toS(room.width);
            const rd = toS(room.depth);
            const isHovered = hoveredRoomId === room.id;
            const isSelected2D = selectedRoomId2D === room.id;
            const hasTrafficIssue = liveTrafficCheck.flaggedRoomIds.has(room.id);

            return (
              <g
                key={room.id}
                onMouseEnter={() => setHoveredRoomId(room.id)}
                onMouseLeave={() => setHoveredRoomId(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  // Select room on 2D (do NOT jump straight to 3D!) so user can inspect/drag walls comfortably
                  setSelectedRoomId2D((prev) => (prev === room.id ? null : room.id));
                }}
                className="cursor-pointer"
              >
                {room.polygon && room.polygon.length >= 3 ? (
                  <polygon
                    points={room.polygon.map((p) => `${toX(p.x)},${toY(p.z)}`).join(' ')}
                    fill={hasTrafficIssue ? '#FEF2F2' : isSelected2D ? '#FEF3C7' : isHovered ? '#FFFBEB' : ROOM_FILLS[room.type]}
                    stroke={hasTrafficIssue ? '#DC2626' : isSelected2D ? '#D97706' : '#57534E'}
                    strokeWidth={hasTrafficIssue || isSelected2D ? 2.4 : 1.6}
                    strokeDasharray={hasTrafficIssue ? '6 3' : undefined}
                    strokeLinejoin="round"
                    className="transition-colors"
                  />
                ) : (
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rd}
                    fill={hasTrafficIssue ? '#FEF2F2' : isSelected2D ? '#FEF3C7' : isHovered ? '#FFFBEB' : ROOM_FILLS[room.type]}
                    stroke={hasTrafficIssue ? '#DC2626' : isSelected2D ? '#D97706' : '#57534E'}
                    strokeWidth={hasTrafficIssue || isSelected2D ? 2.4 : 1.6}
                    strokeDasharray={hasTrafficIssue ? '6 3' : undefined}
                    className="transition-colors"
                  />
                )}

                {/* CAD Furniture */}
                {renderFurniture(room)}

                {/* Crisp Room Name + Metric Dimensions (auto-scaled; narrow skylight uses clean outside callout so text & dims NEVER get clipped by walls!) */}
                {(() => {
                  const isNarrowSkylight = room.type === 'skylight' && (rw < 64 || rd < 48);
                  if (isNarrowSkylight) {
                    const cxPx = rx + rw / 2;
                    const cyPx = ry + rd / 2;
                    // Place skylight callout cleanly to the RIGHT of the "Khối nhà" vertical dimension line (+22..+36) so they NEVER cross!
                    const boxX = Math.max(toX(W / 2), toX(floorLayout.bounds.maxX)) + 50;
                    const boxW = 74;
                    const boxH = 28;
                    return (
                      <g pointerEvents="none">
                        <line
                          x1={cxPx}
                          y1={cyPx}
                          x2={boxX}
                          y2={cyPx}
                          stroke="#15803D"
                          strokeWidth={1.1}
                          strokeDasharray="3 2"
                        />
                        <circle cx={cxPx} cy={cyPx} r={2.2} fill="#15803D" />
                        <rect
                          x={boxX}
                          y={cyPx - boxH / 2}
                          width={boxW}
                          height={boxH}
                          rx={5}
                          fill="#F0FDF4"
                          stroke="#16A34A"
                          strokeWidth={1}
                        />
                        <text x={boxX + boxW / 2} y={cyPx - 2} textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#14532D">
                          Giếng trời
                        </text>
                        <text x={boxX + boxW / 2} y={cyPx + 9} textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#15803D">
                          {room.width}×{room.depth}m
                        </text>
                      </g>
                    );
                  }
                  const cleanName = room.label.replace(' (Master)', '');
                  const pillW = Math.max(54, Math.min(rw - 8, 168));
                  const pillH = rd < 70 ? 30 : 40;
                  const titleFontSize = pillW < 82 ? 9 : pillW < 120 ? 10.5 : 12;
                  const dimFontSize = pillW < 82 ? 8 : 9.5;
                  const maxChars = Math.max(8, Math.floor(pillW / (titleFontSize * 0.56)));
                  const shortLabel =
                    cleanName.length > maxChars ? `${cleanName.slice(0, maxChars - 1)}…` : cleanName;
                  return (
                    <g pointerEvents="none">
                      <rect
                        x={rx + rw / 2 - pillW / 2}
                        y={ry + rd / 2 - pillH / 2}
                        width={pillW}
                        height={pillH}
                        rx={7}
                        fill={isHovered ? '#1C1917' : 'rgba(255,255,255,0.94)'}
                        stroke={isHovered ? '#F59E0B' : '#D6D3D1'}
                        strokeWidth={1.1}
                      />
                      <text
                        x={rx + rw / 2}
                        y={ry + rd / 2 - (pillH >= 38 ? 4 : 2)}
                        textAnchor="middle"
                        fontSize={titleFontSize}
                        fontWeight="800"
                        fill={isHovered ? '#FFFFFF' : '#1C1917'}
                      >
                        {shortLabel}
                      </text>
                      <text
                        x={rx + rw / 2}
                        y={ry + rd / 2 + (pillH >= 38 ? 11 : 9)}
                        textAnchor="middle"
                        fontSize={dimFontSize}
                        fontWeight="600"
                        fill={isHovered ? '#FCD34D' : '#B45309'}
                      >
                        {room.width}×{room.depth}m • {room.areaM2}m²
                      </text>
                    </g>
                  );
                })()}
              </g>
            );
          })}

          {/* ================= U-SHAPED 2-FLIGHT STAIRCASE INSIDE DEDICATED STAIRWELL ================= */}
          {config.floors > 1 && floorLayout.stairwell && (() => {
            const sw = floorLayout.stairwell;
            const sx = toX(sw.cx - sw.width / 2);
            const sy = toY(sw.cz - sw.depth / 2);
            const sW = toS(sw.width);
            const sD = toS(sw.depth);
            return (
              <g pointerEvents="none">
                <rect x={sx} y={sy} width={sW} height={sD} fill="#FEF3C7" stroke="#92400E" strokeWidth={1.6} rx={3} />
                {/* Mid-landing divider */}
                <line x1={sx} y1={sy + sD * 0.3} x2={sx + sW} y2={sy + sD * 0.3} stroke="#92400E" strokeWidth={1.2} />
                {/* Center handrail gap between 2 flights */}
                <line x1={sx + sW / 2} y1={sy + sD * 0.3} x2={sx + sW / 2} y2={sy + sD} stroke="#78350F" strokeWidth={2} />
                {/* Steps on both flights */}
                {Array.from({ length: 6 }, (_, i) => {
                  const stepY = sy + sD * 0.3 + ((i + 1) * (sD * 0.7)) / 7;
                  return (
                    <line key={i} x1={sx + 2} y1={stepY} x2={sx + sW - 2} y2={stepY} stroke="#B45309" strokeWidth={0.85} />
                  );
                })}
                <text x={sx + sW / 2} y={sy + sD * 0.19} textAnchor="middle" fontSize="8" fontWeight="700" fill="#78350F">
                  CHIẾU NGHỈ
                </text>
                {activeFloorNum < config.floors ? (
                  <>
                    <text x={sx + sW * 0.25} y={sy + sD * 0.68} textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#78350F">
                      LÊN ↑
                    </text>
                    <text x={sx + sW * 0.75} y={sy + sD * 0.68} textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#78350F">
                      T{activeFloorNum + 1}
                    </text>
                  </>
                ) : (
                  <text x={sx + sW / 2} y={sy + sD * 0.68} textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#78350F">
                    ↓ XUỐNG T{activeFloorNum - 1}
                  </text>
                )}
              </g>
            );
          })()}

          {/* ================= FAMILY ELEVATOR SHAFT ON 2D PLAN (when hasElevator === true) ================= */}
          {config.hasElevator && floorLayout.stairwell && (() => {
            const sw = floorLayout.stairwell;
            const eSize = 1.25;
            const ex =
              sw.cx < 0
                ? Math.min(floorLayout.bounds.maxX - eSize / 2 - 0.25, sw.cx + sw.width / 2 + eSize / 2 + 0.05)
                : Math.max(floorLayout.bounds.minX + eSize / 2 + 0.25, sw.cx - sw.width / 2 - eSize / 2 - 0.05);
            const ez = sw.cz;
            const px = toX(ex - eSize / 2);
            const py = toY(ez - eSize / 2);
            const ps = toS(eSize);
            return (
              <g pointerEvents="none">
                <rect x={px} y={py} width={ps} height={ps} fill="#E2E8F0" stroke="#334155" strokeWidth={1.8} rx={3} />
                <line x1={px} y1={py} x2={px + ps} y2={py + ps} stroke="#64748B" strokeWidth={1} strokeDasharray="3 2" />
                <line x1={px + ps} y1={py} x2={px} y2={py + ps} stroke="#64748B" strokeWidth={1} strokeDasharray="3 2" />
                <rect x={px + 4} y={py + ps / 2 - 8} width={ps - 8} height={16} rx={3} fill="#0F172A" />
                <text x={px + ps / 2} y={py + ps / 2 + 3} textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#FCD34D">
                  THANG MÁY
                </text>
              </g>
            );
          })()}

          {/* Reference dashed footprint of Floor 1 when viewing Upper Floors (regular plots only — irregular plots draw exact polygon shell) */}
          {!v2Solve && !activeIrregularShell && activeFloorNum > 1 && (
            <rect
              x={toX(floor1Bounds.minX)}
              y={toY(floor1Bounds.minZ)}
              width={toS(floor1Bounds.width)}
              height={toS(floor1Bounds.depth)}
              fill="none"
              stroke="#94A3B8"
              strokeWidth={1.8}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          )}

          {/* Thick Outer Structural Walls of Active Floor (regular plots only; irregular plots already render ONE single polygon outer wall!) */}
          {!v2Solve && !activeIrregularShell && (
            <rect
              x={toX(floorLayout.bounds.minX)}
              y={toY(floorLayout.bounds.minZ)}
              width={toS(floorLayout.bounds.width)}
              height={toS(floorLayout.bounds.depth)}
              fill="none"
              stroke="#1C1917"
              strokeWidth={5}
              pointerEvents="none"
            />
          )}

          {/* ================= REAL DOORS FROM FLOOR GRAPH (Main Entrance, Interior Doors, Open Arches) ================= */}
          {floorLayout.doors.map((door) => {
            const dx = toX(door.x);
            const dy = toY(door.z);
            const dw = toS(door.width);
            if (door.kind === 'main') {
              // Double-leaf Main Entrance Door on Front Facade opening inward (-Y in SVG? Note +Z is downward in SVG!)
              const half = dw / 2;
              return (
                <g key={door.id} pointerEvents="none">
                  {/* Clear wall break */}
                  <line x1={dx - half} y1={dy} x2={dx + half} y2={dy} stroke="#FAF8F5" strokeWidth={7} />
                  {/* Left & right door leaves swinging inward (-Z = upward in SVG) */}
                  <line x1={dx - half} y1={dy} x2={dx - half} y2={dy - half} stroke="#B45309" strokeWidth={2.2} />
                  <line x1={dx + half} y1={dy} x2={dx + half} y2={dy - half} stroke="#B45309" strokeWidth={2.2} />
                  <path
                    d={`M ${dx - half} ${dy - half} A ${half} ${half} 0 0 1 ${dx} ${dy}`}
                    fill="none"
                    stroke="#D97706"
                    strokeWidth={1.3}
                    strokeDasharray="3 2"
                  />
                  <path
                    d={`M ${dx + half} ${dy - half} A ${half} ${half} 0 0 0 ${dx} ${dy}`}
                    fill="none"
                    stroke="#D97706"
                    strokeWidth={1.3}
                    strokeDasharray="3 2"
                  />
                  <rect x={dx - 34} y={dy + 5} width={68} height={14} rx={3} fill="#92400E" />
                  <text x={dx} y={dy + 15} textAnchor="middle" fontSize="8" fontWeight="800" fill="#FFFFFF">
                    CỬA CHÍNH
                  </text>
                </g>
              );
            }
            if (door.kind === 'open-arch') {
              return (
                <g key={door.id} pointerEvents="none">
                  {door.axis === 'x' ? (
                    <line x1={dx - dw / 2} y1={dy} x2={dx + dw / 2} y2={dy} stroke="#FAF8F5" strokeWidth={5} />
                  ) : (
                    <line x1={dx} y1={dy - dw / 2} x2={dx} y2={dy + dw / 2} stroke="#FAF8F5" strokeWidth={5} />
                  )}
                  {door.axis === 'x' ? (
                    <line x1={dx - dw / 2} y1={dy} x2={dx + dw / 2} y2={dy} stroke="#10B981" strokeWidth={1.5} strokeDasharray="4 3" />
                  ) : (
                    <line x1={dx} y1={dy - dw / 2} x2={dx} y2={dy + dw / 2} stroke="#10B981" strokeWidth={1.5} strokeDasharray="4 3" />
                  )}
                </g>
              );
            }
            // Standard Interior Door (exact wall break + leaf + swing arc!)
            const r = Math.min(dw, 34);
            if (door.axis === 'x') {
              const sY = door.swingDir > 0 ? r : -r;
              return (
                <g key={door.id} pointerEvents="none">
                  <line x1={dx - r / 2} y1={dy} x2={dx + r / 2} y2={dy} stroke="#FAF8F5" strokeWidth={5} />
                  <line x1={dx - r / 2} y1={dy} x2={dx - r / 2} y2={dy + sY} stroke="#B45309" strokeWidth={1.8} />
                  <path
                    d={`M ${dx - r / 2} ${dy + sY} A ${r} ${r} 0 0 ${door.swingDir > 0 ? 0 : 1} ${dx + r / 2} ${dy}`}
                    fill="none"
                    stroke="#D97706"
                    strokeWidth={1.2}
                    strokeDasharray="3 2"
                  />
                </g>
              );
            }
            const sX = door.swingDir > 0 ? r : -r;
            return (
              <g key={door.id} pointerEvents="none">
                <line x1={dx} y1={dy - r / 2} x2={dx} y2={dy + r / 2} stroke="#FAF8F5" strokeWidth={5} />
                <line x1={dx} y1={dy - r / 2} x2={dx + sX} y2={dy - r / 2} stroke="#B45309" strokeWidth={1.8} />
                <path
                  d={`M ${dx + sX} ${dy - r / 2} A ${r} ${r} 0 0 ${door.swingDir > 0 ? 1 : 0} ${dx} ${dy + r / 2}`}
                  fill="none"
                  stroke="#D97706"
                  strokeWidth={1.2}
                  strokeDasharray="3 2"
                />
              </g>
            );
          })}

          {/* ================= REAL EXTERIOR WINDOWS & WC/KITCHEN VENTILATION ================= */}
          {floorLayout.windows.map((win) => {
            const wx = toX(win.x);
            const wy = toY(win.z);
            const ww = toS(win.width);
            if (win.wall === 'mechanical') {
              return (
                <g key={win.id} pointerEvents="none">
                  <rect x={wx - 34} y={wy + 19} width={68} height={13} rx={3} fill="#E0F2FE" stroke="#0284C7" strokeWidth={0.8} />
                  <text x={wx} y={wy + 28} textAnchor="middle" fontSize="7" fontWeight="700" fill="#0369A1">
                    Thông gió cơ khí
                  </text>
                </g>
              );
            }
            const isHoriz = win.wall === 'front' || win.wall === 'back';
            const color = win.kind === 'louver' ? '#10B981' : '#0284C7';
            return (
              <g key={win.id} pointerEvents="none">
                {isHoriz ? (
                  <>
                    <rect x={wx - ww / 2} y={wy - 3.5} width={ww} height={7} fill="#E0F2FE" stroke={color} strokeWidth={1.4} />
                    <line x1={wx - ww / 2} y1={wy} x2={wx + ww / 2} y2={wy} stroke={color} strokeWidth={1} />
                  </>
                ) : (
                  <>
                    <rect x={wx - 3.5} y={wy - ww / 2} width={7} height={ww} fill="#E0F2FE" stroke={color} strokeWidth={1.4} />
                    <line x1={wx} y1={wy - ww / 2} x2={wx} y2={wy + ww / 2} stroke={color} strokeWidth={1} />
                  </>
                )}
              </g>
            );
          })}

          {/* Interactive Draggable Inner Partition Walls directly on 2D (0.1m snap + live dimensions!) */}
          {(onUpdateFloorOverride || onResizeRoomWeight) &&
            sharedInnerWalls.map((seg) => {
              const isHorizontal = seg.axis === 'z';
              const isActiveDrag =
                (draggingWall?.side === 'splitShift' && seg.isPrimarySplit) ||
                (draggingWall?.side === 'innerRoom' && draggingWall.roomId === seg.roomA.id);
              const mx = (toX(seg.x1) + toX(seg.x2)) / 2;
              const my = (toY(seg.y1) + toY(seg.y2)) / 2;
              return (
                <g key={seg.id}>
                  <line
                    x1={toX(seg.x1)}
                    y1={toY(seg.y1)}
                    x2={toX(seg.x2)}
                    y2={toY(seg.y2)}
                    stroke={isActiveDrag ? '#D97706' : 'transparent'}
                    strokeWidth={14}
                    className={`${isHorizontal ? 'cursor-ns-resize' : 'cursor-ew-resize'} hover:stroke-amber-500/45`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.target as Element).setPointerCapture?.(e.pointerId);
                      if (seg.isPrimarySplit && onUpdateFloorOverride) {
                        setDraggingWall({
                          side: 'splitShift',
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          startVal: activeOv.splitShift ?? 0,
                          roomLabel: seg.roomA.label,
                          neighborLabel: seg.roomB.label,
                        });
                      } else if (onResizeRoomWeight) {
                        const specs = getFloorRoomSpecs(config, activeFloorNum);
                        const curSpec = specs.find((s) => s.id === seg.roomA.id);
                        setDraggingWall({
                          side: 'innerRoom',
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          startVal: curSpec?.weight ?? 1.0,
                          roomId: seg.roomA.id,
                          roomLabel: seg.roomA.label,
                          neighborLabel: seg.roomB.label,
                          axis: seg.axis,
                          roomSpanM: seg.axis === 'x' ? seg.roomA.width : seg.roomA.depth,
                        });
                      }
                    }}
                  />
                  {/* Subtle golden grip pill on the wall midpoint so user sees it is draggable */}
                  <rect
                    x={mx - (isHorizontal ? 14 : 4)}
                    y={my - (isHorizontal ? 4 : 14)}
                    width={isHorizontal ? 28 : 8}
                    height={isHorizontal ? 8 : 28}
                    rx={4}
                    fill={isActiveDrag ? '#D97706' : '#F59E0B'}
                    fillOpacity={isActiveDrag ? 1 : 0.72}
                    stroke="#FFFFFF"
                    strokeWidth={1.2}
                    pointerEvents="none"
                  />
                </g>
              );
            })}

          {/* Interactive Draggable Outer Walls (Front, Back, Left, Right) */}
          {onUpdateFloorOverride && (
            <g>
              <line
                x1={toX(floorLayout.bounds.minX)}
                y1={toY(floorLayout.bounds.maxZ)}
                x2={toX(floorLayout.bounds.maxX)}
                y2={toY(floorLayout.bounds.maxZ)}
                stroke={draggingWall?.side === 'frontDelta' ? '#F59E0B' : 'transparent'}
                strokeWidth={14}
                className="cursor-ns-resize hover:stroke-amber-500/45"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setDraggingWall({
                    side: 'frontDelta',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startVal: activeOv.frontDelta,
                  });
                }}
              />
              <line
                x1={toX(floorLayout.bounds.minX)}
                y1={toY(floorLayout.bounds.minZ)}
                x2={toX(floorLayout.bounds.maxX)}
                y2={toY(floorLayout.bounds.minZ)}
                stroke={draggingWall?.side === 'backDelta' ? '#F59E0B' : 'transparent'}
                strokeWidth={14}
                className="cursor-ns-resize hover:stroke-amber-500/45"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setDraggingWall({
                    side: 'backDelta',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startVal: activeOv.backDelta,
                  });
                }}
              />
              <line
                x1={toX(floorLayout.bounds.minX)}
                y1={toY(floorLayout.bounds.minZ)}
                x2={toX(floorLayout.bounds.minX)}
                y2={toY(floorLayout.bounds.maxZ)}
                stroke={draggingWall?.side === 'leftDelta' ? '#F59E0B' : 'transparent'}
                strokeWidth={14}
                className="cursor-ew-resize hover:stroke-amber-500/45"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setDraggingWall({
                    side: 'leftDelta',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startVal: activeOv.leftDelta,
                  });
                }}
              />
              <line
                x1={toX(floorLayout.bounds.maxX)}
                y1={toY(floorLayout.bounds.minZ)}
                x2={toX(floorLayout.bounds.maxX)}
                y2={toY(floorLayout.bounds.maxZ)}
                stroke={draggingWall?.side === 'rightDelta' ? '#F59E0B' : 'transparent'}
                strokeWidth={14}
                className="cursor-ew-resize hover:stroke-amber-500/45"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setDraggingWall({
                    side: 'rightDelta',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startVal: activeOv.rightDelta,
                  });
                }}
              />
            </g>
          )}

          {/* Interactive Interior Partition Walls: Drag to Resize Rooms OR Click "×" to Delete/Restore Wall! */}
          {floorLayout.rooms.map((room, rIdx) => {
            const wallZ = room.cz - room.depth / 2;
            if (wallZ <= floorLayout.bounds.minZ + 0.45 || room.type === 'bathroom') return null;
            const wallId = `wall-${room.id}`;
            const isRemoved = removedWallSet.has(wallId);
            const x1 = toX(room.cx - room.width / 2);
            const x2 = toX(room.cx + room.width / 2);
            const wy = toY(wallZ);
            const midX = (x1 + x2) / 2;

            return (
              <g key={wallId}>
                {isRemoved ? (
                  <line x1={x1} y1={wy} x2={x2} y2={wy} stroke="#94A3B8" strokeWidth={2} strokeDasharray="4 4" />
                ) : (
                  <line
                    x1={x1}
                    y1={wy}
                    x2={x2}
                    y2={wy}
                    stroke={draggingWall?.side === 'splitShift' ? '#F59E0B' : '#44403C'}
                    strokeWidth={3.5}
                  />
                )}

                {onUpdateFloorOverride && rIdx === 0 && (
                  <line
                    x1={x1}
                    y1={wy}
                    x2={x2}
                    y2={wy}
                    stroke="transparent"
                    strokeWidth={14}
                    className="cursor-ns-resize hover:stroke-amber-500/40"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.target as Element).setPointerCapture?.(e.pointerId);
                      setDraggingWall({
                        side: 'splitShift',
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        startVal: activeOv.splitShift || 0,
                      });
                    }}
                  />
                )}

                {onToggleRemoveWall && (
                  <g
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleRemoveWall(wallId);
                    }}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={midX}
                      cy={wy}
                      r={9}
                      fill={isRemoved ? '#10B981' : '#EF4444'}
                      stroke="#FFFFFF"
                      strokeWidth={1.8}
                    />
                    <text
                      x={midX}
                      y={wy + 3.5}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="800"
                      fill="#FFFFFF"
                      pointerEvents="none"
                    >
                      {isRemoved ? '+' : '×'}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* ================= SYNCED MANUAL WALLS, PARTITIONS & DOORS (FROM 3D CATALOG -> 2D) ================= */}
          {auxFloorMode !== 'basement' &&
            (config.interior?.placedItems || [])
              .filter(
                (it) =>
                  it.floor === (auxFloorMode === 'mezzanine' ? 1.5 : activeFloorNum) &&
                  (it.kind === 'wall-custom' ||
                    it.kind === 'partition-slat' ||
                    it.kind === 'partition-glass' ||
                    it.kind === 'partition-gypsum' ||
                    it.kind === 'partition-brick' ||
                    it.kind === 'railing-glass' ||
                    it.kind === 'railing-iron' ||
                    it.kind === 'railing-wood' ||
                    it.kind === 'door-single' ||
                    it.kind === 'door-double' ||
                    it.kind === 'window-custom')
              )
              .map((item) => {
                const cx = toX(item.x);
                const cy = toY(item.z);
                const deg = -((item.rotY || 0) * 180) / Math.PI;
                const sc = item.scaleW || 1;

                if (item.kind === 'railing-glass' || item.kind === 'railing-iron' || item.kind === 'railing-wood') {
                  const realW = Math.max(0.8, 1.8 * sc);
                  const pxW = toS(realW);
                  const half = pxW / 2;
                  const strokeCol =
                    item.kind === 'railing-glass' ? '#0284C7' : item.kind === 'railing-wood' ? '#92400E' : '#334155';
                  return (
                    <g key={item.id} transform={`translate(${cx}, ${cy}) rotate(${deg})`} pointerEvents="none">
                      <line x1={-half} y1={-2.5} x2={half} y2={-2.5} stroke={strokeCol} strokeWidth={1.6} />
                      <line x1={-half} y1={2.5} x2={half} y2={2.5} stroke={strokeCol} strokeWidth={1.6} strokeDasharray={item.kind === 'railing-glass' ? undefined : '3 2'} />
                      <circle cx={-half} cy={0} r={2.4} fill={strokeCol} />
                      <circle cx={half} cy={0} r={2.4} fill={strokeCol} />
                      <text x={0} y={-6} textAnchor="middle" fontSize="8" fontWeight="700" fill={strokeCol}>
                        {item.kind === 'railing-glass' ? 'Lan can kính' : item.kind === 'railing-wood' ? 'Lan can gỗ' : 'Lan can sắt'} {realW.toFixed(1)}m
                      </text>
                    </g>
                  );
                }

                if (item.kind === 'door-single' || item.kind === 'door-double') {
                  const realW = (item.kind === 'door-double' ? 1.55 : 0.95) * sc;
                  const pxW = toS(realW);
                  const half = pxW / 2;
                  const isOpen = Boolean(item.powerOn);
                  return (
                    <g key={item.id} transform={`translate(${cx}, ${cy}) rotate(${deg})`} pointerEvents="none">
                      {/* Clear wall break */}
                      <rect x={-half} y={-4} width={pxW} height={8} fill="#FFFFFF" />
                      {/* Door jambs */}
                      <rect x={-half - 2} y={-4} width={3} height={8} fill="#78350F" />
                      <rect x={half - 1} y={-4} width={3} height={8} fill="#78350F" />
                      {item.kind === 'door-double' ? (
                        <>
                          {isOpen ? (
                            <>
                              <line x1={-half} y1={0} x2={-half} y2={-half} stroke="#B45309" strokeWidth={2} />
                              <line x1={half} y1={0} x2={half} y2={-half} stroke="#B45309" strokeWidth={2} />
                            </>
                          ) : (
                            <line x1={-half} y1={0} x2={half} y2={0} stroke="#78350F" strokeWidth={2.4} />
                          )}
                          <path
                            d={`M ${-half} ${-half} A ${half} ${half} 0 0 1 0 0`}
                            fill="none"
                            stroke="#D97706"
                            strokeWidth={1.0}
                            strokeOpacity={isOpen ? 0.9 : 0.45}
                            strokeDasharray="3 2"
                          />
                          <path
                            d={`M ${half} ${-half} A ${half} ${half} 0 0 0 0 0`}
                            fill="none"
                            stroke="#D97706"
                            strokeWidth={1.0}
                            strokeOpacity={isOpen ? 0.9 : 0.45}
                            strokeDasharray="3 2"
                          />
                        </>
                      ) : (
                        <>
                          {isOpen ? (
                            <line x1={-half} y1={0} x2={-half} y2={-pxW} stroke="#B45309" strokeWidth={2.1} />
                          ) : (
                            <line x1={-half} y1={0} x2={half} y2={0} stroke="#78350F" strokeWidth={2.4} />
                          )}
                          <path
                            d={`M ${-half} ${-pxW} A ${pxW} ${pxW} 0 0 1 ${half} 0`}
                            fill="none"
                            stroke="#D97706"
                            strokeWidth={1.1}
                            strokeOpacity={isOpen ? 0.9 : 0.45}
                            strokeDasharray="3 2"
                          />
                        </>
                      )}
                      <text x={0} y={13} textAnchor="middle" fontSize="8" fontWeight="700" fill="#92400E">
                        Cửa {realW.toFixed(1)}m {isOpen ? '(Mở)' : '(Đóng)'}
                      </text>
                    </g>
                  );
                }

                if (item.kind === 'window-custom') {
                  const realW = 1.3 * sc;
                  const pxW = toS(realW);
                  return (
                    <g key={item.id} transform={`translate(${cx}, ${cy}) rotate(${deg})`} pointerEvents="none">
                      <rect x={-pxW / 2} y={-3.5} width={pxW} height={7} fill="#E0F2FE" stroke="#0284C7" strokeWidth={1.4} />
                      <line x1={-pxW / 2} y1={0} x2={pxW / 2} y2={0} stroke="#0369A1" strokeWidth={1} />
                    </g>
                  );
                }

                // Manual wall or partition (`wall-custom`, `partition-*`)
                const baseW = item.kind === 'wall-custom' ? 2.0 : 1.8;
                const realW = Math.max(0.8, baseW * sc);
                const pxW = toS(realW);
                const half = pxW / 2;
                const isBrick = item.kind === 'partition-brick';
                const isGlass = item.kind === 'partition-glass';
                const isWood = item.kind === 'partition-slat';
                const isPunchedWall = item.kind === 'wall-custom' && Boolean(item.powerOn);
                const fillHex = isBrick ? '#B4533C' : isGlass ? '#38BDF8' : isWood ? '#9C663B' : '#292524';
                const strokeHex = isGlass ? '#0284C7' : '#1C1917';
                const gapPx = isPunchedWall ? Math.min(pxW * 0.48, toS(0.95)) : 0;

                return (
                  <g key={item.id} transform={`translate(${cx}, ${cy}) rotate(${deg})`} pointerEvents="none">
                    {isPunchedWall && gapPx > 8 ? (
                      <>
                        <rect x={-half} y={-3.5} width={half - gapPx / 2} height={7} fill={fillHex} stroke={strokeHex} strokeWidth={0.8} />
                        <rect x={gapPx / 2} y={-3.5} width={half - gapPx / 2} height={7} fill={fillHex} stroke={strokeHex} strokeWidth={0.8} />
                        <line x1={-gapPx / 2} y1={0} x2={gapPx / 2} y2={0} stroke="#D97706" strokeWidth={1.2} strokeDasharray="3 2" />
                      </>
                    ) : (
                      <rect
                        x={-half}
                        y={-3.5}
                        width={pxW}
                        height={7}
                        fill={fillHex}
                        fillOpacity={isGlass ? 0.45 : 0.92}
                        stroke={strokeHex}
                        strokeWidth={0.9}
                        strokeDasharray={isWood ? '4 2' : undefined}
                      />
                    )}
                    {(() => {
                      // Always place wall label on the side AWAY from any nearby WC/skylight center so it NEVER covers WC area text!
                      const nearbySmall = floorLayout.rooms.find(
                        (rm) =>
                          (rm.type === 'bathroom' || rm.type === 'skylight') &&
                          Math.hypot(rm.cx - item.x, rm.cz - item.z) < 2.2
                      );
                      let lblY = -13;
                      if (nearbySmall) {
                        const rad = ((deg || 0) * Math.PI) / 180;
                        const dxPx = toX(nearbySmall.cx) - cx;
                        const dyPx = toY(nearbySmall.cz) - cy;
                        // Project room center onto wall's local Y axis (perpendicular to wall)
                        const localY = -dxPx * Math.sin(rad) + dyPx * Math.cos(rad);
                        lblY = localY >= 0 ? -14 : 18;
                      }
                      const wallLbl = `${isBrick ? 'Vách gạch' : isGlass ? 'Vách kính' : isWood ? 'Lam gỗ' : 'Tường'} ${realW.toFixed(1)}m`;
                      return (
                        <g>
                          <rect
                            x={-35}
                            y={lblY - 8.5}
                            width={70}
                            height={12}
                            rx={3}
                            fill="rgba(255,255,255,0.96)"
                            stroke="#D6D3D1"
                            strokeWidth={0.6}
                          />
                          <text x={0} y={lblY} textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#44403C">
                            {wallLbl}
                          </text>
                        </g>
                      );
                    })()}
                  </g>
                );
              })}

          {/* ================= ARCHITECTURAL DIMENSION LINES ================= */}
          {/* Top Width Dimension */}
          <g stroke="#44403C" strokeWidth={1.1} fill="#1C1917">
            <line x1={toX(-W / 2)} y1={padTop - 22} x2={toX(W / 2)} y2={padTop - 22} />
            <line x1={toX(-W / 2)} y1={padTop - 28} x2={toX(-W / 2)} y2={padTop - 16} />
            <line x1={toX(W / 2)} y1={padTop - 28} x2={toX(W / 2)} y2={padTop - 16} />
            <text x={toX(0)} y={padTop - 28} textAnchor="middle" fontSize="11.5" fontWeight="700" stroke="none">
              Mặt tiền: {W} m
            </text>
          </g>

          {/* Left Total Land Depth Dimension */}
          <g stroke="#44403C" strokeWidth={1.1} fill="#1C1917">
            <line x1={padX - 24} y1={toY(-D / 2)} x2={padX - 24} y2={toY(D / 2)} />
            <line x1={padX - 30} y1={toY(-D / 2)} x2={padX - 18} y2={toY(-D / 2)} />
            <line x1={padX - 30} y1={toY(D / 2)} x2={padX - 18} y2={toY(D / 2)} />
            <text
              x={padX - 34}
              y={toY(0)}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              stroke="none"
              transform={`rotate(-90 ${padX - 34} ${toY(0)})`}
            >
              Chiều sâu đất: {D} m
            </text>
          </g>

          {/* Right House Build Depth Dimension */}
          <g stroke="#B45309" strokeWidth={1.1} fill="#B45309">
            <line x1={toX(W / 2) + 22} y1={toY(houseBackZ)} x2={toX(W / 2) + 22} y2={toY(houseFrontZ)} />
            <line x1={toX(W / 2) + 16} y1={toY(houseBackZ)} x2={toX(W / 2) + 28} y2={toY(houseBackZ)} />
            <line x1={toX(W / 2) + 16} y1={toY(houseFrontZ)} x2={toX(W / 2) + 28} y2={toY(houseFrontZ)} />
            <text
              x={toX(W / 2) + 36}
              y={toY(houseCenterZ)}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="700"
              stroke="none"
              transform={`rotate(90 ${toX(W / 2) + 36} ${toY(houseCenterZ)})`}
            >
              Khối nhà: {houseD.toFixed(1)} m
            </text>
          </g>
        </svg>
      </div>

      {/* 1-Click Undo Toast Banner right after applying a room addition */}
      {recentRoomActionNote && (
        <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span className="font-medium">✓ {recentRoomActionNote}</span>
          <div className="flex items-center gap-2 shrink-0">
            {onUndo && (
              <button
                type="button"
                onClick={() => {
                  onUndo();
                  setRecentRoomActionNote(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 font-bold text-[11px] cursor-pointer shadow-2xs"
              >
                <RotateCcw className="w-3 h-3" />
                Hoàn tác ngay
              </button>
            )}
            <button
              type="button"
              onClick={() => setRecentRoomActionNote(null)}
              className="text-emerald-700 hover:text-emerald-950 font-bold cursor-pointer px-1"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Live Dragging Dimension HUD (appears while dragging any outer or inner wall in 2D!) */}
      {draggingWall && (
        <div className="px-4 py-2 bg-amber-600 text-white text-xs font-bold flex flex-wrap items-center justify-between gap-2 shadow-sm">
          <span>
            📏 Đang kéo vách (bắt điểm 0,1m):{' '}
            {draggingWall.roomLabel && draggingWall.neighborLabel
              ? `${draggingWall.roomLabel} ↔ ${draggingWall.neighborLabel}`
              : draggingWall.side === 'splitShift'
              ? 'Vách chia phòng trước/sau'
              : 'Tường bao tầng'}
          </span>
          <span className="font-mono text-[11px] bg-amber-800/70 px-2 py-0.5 rounded-md">
            {floorLayout.rooms
              .filter((r) => r.type !== 'skylight')
              .slice(0, 3)
              .map((r) => `${r.label.replace(' (Master)', '')}: ${r.width}×${r.depth}m (${r.areaM2}m²)`)
              .join('  •  ')}
          </span>
        </div>
      )}

      {/* Selected Room 2D Info Bar (clicking a room selects it WITHOUT jumping straight to 3D!) */}
      {selectedRoomObj2D && (
        <div className="px-4 py-2 bg-stone-900 text-white text-xs flex flex-wrap items-center justify-between gap-2">
          {isRenamingRoom2D && onApplyRoomAction ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = renameRoomDraft2D.trim();
                if (!trimmed) return;
                const effFl = auxFloorMode === 'mezzanine' ? 1.5 : activeFloorNum;
                onApplyRoomAction({
                  action: 'rename',
                  floor: effFl,
                  labelMatch: selectedRoomObj2D.label,
                  newLabel: trimmed,
                  newType: renameRoomType2D,
                });
                setIsRenamingRoom2D(false);
                setRecentRoomActionNote(`Đã đổi tên "${selectedRoomObj2D.label}" → "${trimmed}"`);
              }}
              className="flex flex-wrap items-center gap-2 w-full"
            >
              <span className="text-[11px] font-bold text-amber-300 shrink-0">✏️ Đổi tên phòng:</span>
              <input
                type="text"
                autoFocus
                value={renameRoomDraft2D}
                onChange={(e) => setRenameRoomDraft2D(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setIsRenamingRoom2D(false);
                }}
                placeholder="Nhập tên phòng mới..."
                className="flex-1 min-w-[140px] max-w-[240px] px-2.5 py-1 rounded-lg bg-stone-800 border border-amber-400/60 text-white text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
              />
              <select
                value={renameRoomType2D}
                onChange={(e) => setRenameRoomType2D(e.target.value as RoomType)}
                className="px-2 py-1 rounded-lg bg-stone-800 border border-stone-600 text-stone-100 text-[11px] cursor-pointer"
                title="Đổi công năng & đồ nội thất mặc định của phòng"
              >
                <option value="living">Phòng khách</option>
                <option value="kitchen">Bếp &amp; Phòng ăn</option>
                <option value="bedroom">Phòng ngủ</option>
                <option value="bathroom">Nhà vệ sinh / Phòng tắm</option>
                <option value="garage-room">Gara ô tô trong nhà</option>
                <option value="pool">Khu Bể bơi</option>
                <option value="wooden-pavilion">Nhà sàn bằng gỗ</option>
                <option value="altar">Phòng thờ</option>
                <option value="study">Phòng làm việc / Đọc sách</option>
                <option value="storage">Phòng kho</option>
                <option value="laundry">Giặt phơi</option>
                <option value="balcony">Ban công / Sân thượng</option>
                <option value="dressing">Phòng thay đồ</option>
                <option value="gym">Phòng Gym</option>
                <option value="entertainment">Giải trí / Karaoke</option>
                <option value="kids">Phòng trẻ em</option>
                <option value="tea-room">Phòng trà / SHC</option>
                <option value="skylight">Giếng trời tiểu cảnh</option>
                <option value="hallway">Hành lang / Sảnh</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold text-[11px] cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" /> Lưu tên
              </button>
              <button
                type="button"
                onClick={() => setIsRenamingRoom2D(false)}
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-stone-200 text-[11px] font-semibold cursor-pointer"
              >
                Hủy
              </button>
            </form>
          ) : (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-amber-300">{selectedRoomObj2D.label}</span>
                <span className="text-stone-300 font-mono text-[11px]">
                  {selectedRoomObj2D.width}m × {selectedRoomObj2D.depth}m • {selectedRoomObj2D.areaM2} m²
                </span>
                {liveTrafficCheck.flaggedRoomIds.has(selectedRoomObj2D.id) ? (
                  <span className="px-2 py-0.5 rounded-full bg-red-500/25 border border-red-400/50 text-red-200 text-[10px] font-semibold">
                    ⚠️ Cần kiểm tra giao thông
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-semibold">
                    ✓ Đạt chuẩn
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {onApplyRoomAction && auxFloorMode !== 'basement' && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenameRoomDraft2D(selectedRoomObj2D.label);
                      setRenameRoomType2D(selectedRoomObj2D.type);
                      setIsRenamingRoom2D(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/90 hover:bg-sky-400 text-stone-950 font-bold text-[11px] cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    Đổi tên
                  </button>
                )}
                {onSwapRooms &&
                  !auxFloorMode &&
                  !['hallway', 'balcony', 'skylight'].includes(selectedRoomObj2D.type) &&
                  floorLayout.rooms.filter(
                    (r) => r.id !== selectedRoomObj2D.id && !['hallway', 'balcony', 'skylight'].includes(r.type)
                  ).length > 0 && (
                    <select
                      aria-label="Đổi vị trí với phòng khác"
                      value=""
                      onChange={(e) => {
                        const targetId = e.target.value;
                        if (targetId) {
                          onSwapRooms(activeFloorNum, selectedRoomObj2D.id, targetId);
                        }
                      }}
                      className="px-2 py-1 rounded-lg bg-indigo-500/90 hover:bg-indigo-400 text-white font-bold text-[11px] cursor-pointer border-0 focus:outline-none"
                    >
                      <option value="" className="bg-stone-900 text-stone-200">
                        ⇄ Đổi vị trí với...
                      </option>
                      {floorLayout.rooms
                        .filter(
                          (r) =>
                            r.id !== selectedRoomObj2D.id &&
                            !['hallway', 'balcony', 'skylight'].includes(r.type)
                        )
                        .map((r) => (
                          <option key={r.id} value={r.id} className="bg-stone-900 text-white">
                            ⇄ {r.label} ({r.areaM2}m²)
                          </option>
                        ))}
                    </select>
                  )}
                {onEnterRoom && (
                  <button
                    type="button"
                    onClick={() => onEnterRoom(selectedRoomObj2D.id)}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-[11px] cursor-pointer"
                  >
                    🚶 Tham quan 3D phòng này
                  </button>
                )}
                {onApplyRoomAction &&
                  auxFloorMode !== 'basement' &&
                  !(auxFloorMode === 'mezzanine' && (selectedRoomObj2D.type === 'skylight' || /thông tầng/i.test(selectedRoomObj2D.label))) &&
                  floorLayout.rooms.filter(
                    (r) => !(auxFloorMode === 'mezzanine' && (r.type === 'skylight' || /thông tầng/i.test(r.label)))
                  ).length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const lbl = selectedRoomObj2D.label;
                      const effFl = auxFloorMode === 'mezzanine' ? 1.5 : activeFloorNum;
                      onApplyRoomAction({ action: 'remove', floor: effFl, labelMatch: lbl });
                      setSelectedRoomId2D(null);
                      setIsRenamingRoom2D(false);
                      setRecentRoomActionNote(`Đã xóa "${lbl}" khỏi ${effFl === 1.5 ? 'Tầng lửng' : `Tầng ${activeFloorNum}`}`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/90 hover:bg-red-500 text-white font-bold text-[11px] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Xóa phòng này
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRoomId2D(null);
                    setIsRenamingRoom2D(false);
                  }}
                  className="px-1.5 py-1 rounded-lg hover:bg-white/15 text-stone-300 font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Non-blocking LIVE Traffic & Architecture Validator Footer */}
      {liveTrafficCheck.issues.length > 0 ? (
        <div className="px-3.5 py-2 bg-red-50/90 border-t border-red-200 text-xs text-red-900 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-bold shrink-0">⚠️ Validator live ({liveTrafficCheck.issues.length}):</span>
              <span className="truncate">{liveTrafficCheck.issues[0].message}</span>
            </div>
            {liveTrafficCheck.issues.length > 1 && (
              <button
                type="button"
                onClick={() => setShowAllWarnings((v) => !v)}
                className="text-[11px] font-bold text-red-700 hover:text-red-950 underline cursor-pointer shrink-0"
              >
                {showAllWarnings ? 'Thu gọn' : `Xem tất cả (${liveTrafficCheck.issues.length})`}
              </button>
            )}
          </div>
          {showAllWarnings && liveTrafficCheck.issues.length > 1 && (
            <ul className="pl-4 list-disc space-y-0.5 text-[11px] text-red-800 pt-1 border-t border-red-200/70">
              {liveTrafficCheck.issues.slice(1).map((iss, idx) => (
                <li key={idx}>{iss.message}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="px-3 py-1.5 bg-emerald-50/70 border-t border-emerald-100 text-[11px] text-emerald-700 flex items-center justify-between">
          <span>✓ Validator live: Đạt chuẩn hành lang (≥ 0,9m), WC kín, cửa mở & giao thông độc lập</span>
          <span className="text-emerald-600/80 hidden sm:inline">Kéo trực tiếp thanh vàng trên vách để chỉnh (0,1m)</span>
        </div>
      )}
      {/* Trade-off Confirmation Dialog before adding a room that drops balcony or shrinks existing rooms */}
      {pendingAddTradeoff && (
        <div className="fixed inset-0 z-[80] bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl max-w-md w-full p-5 space-y-3.5 text-stone-800">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-stone-900">
                  ⚠️ Xác nhận thay đổi mặt bằng Tầng {pendingAddTradeoff.floorNum}
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Thêm <strong className="text-emerald-700">{pendingAddTradeoff.addedLabel}</strong>
                  {pendingAddTradeoff.addedAreaM2 ? ` (~${pendingAddTradeoff.addedAreaM2} m²)` : ''} sẽ điều chỉnh các khu vực sau:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingAddTradeoff(null)}
                className="text-stone-400 hover:text-stone-700 font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-xs">
              {pendingAddTradeoff.lostRooms.length > 0 && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-900 space-y-1">
                  <div className="font-bold text-[11px] uppercase tracking-wide text-red-700">Khu vực bị loại bỏ để lấy diện tích:</div>
                  {pendingAddTradeoff.lostRooms.map((lr, idx) => (
                    <div key={idx}>• Mất <strong>{lr.label}</strong> ({lr.areaM2} m²)</div>
                  ))}
                </div>
              )}

              {pendingAddTradeoff.shrunkRooms.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 space-y-1">
                  <div className="font-bold text-[11px] uppercase tracking-wide text-amber-800">Phòng bị thu gọn diện tích:</div>
                  {pendingAddTradeoff.shrunkRooms.map((sr, idx) => (
                    <div key={idx}>
                      • <strong>{sr.label}</strong>: {sr.beforeM2} m² → <strong>{sr.afterM2} m²</strong>{' '}
                      <span className="text-amber-700">(-{(sr.beforeM2 - sr.afterM2).toFixed(1)} m²)</span>
                    </div>
                  ))}
                </div>
              )}

              {pendingAddTradeoff.validatorWarnings.length > 0 && (
                <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-200 text-orange-900 space-y-1">
                  <div className="font-bold text-[11px] uppercase tracking-wide text-orange-800">Lưu ý kiến trúc:</div>
                  {pendingAddTradeoff.validatorWarnings.map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                </div>
              )}
            </div>

            <p className="text-[11px] text-stone-500">
              Sau khi áp dụng, bạn vẫn có thể bấm <strong>Hoàn tác ngay</strong> (1 chạm) để quay lại mặt bằng cũ.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingAddTradeoff(null)}
                className="px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold cursor-pointer"
              >
                Hủy (Giữ nguyên)
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingAddTradeoff.action;
                  const lbl = pendingAddTradeoff.addedLabel;
                  const fl = pendingAddTradeoff.floorNum;
                  setPendingAddTradeoff(null);
                  onApplyRoomAction?.(act);
                  setRecentRoomActionNote(`Đã thêm "${lbl}" vào Tầng ${fl}`);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                Xác nhận thêm phòng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
