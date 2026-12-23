import React, { useRef, useState } from 'react';
import { Check, MousePointer2, PenTool, Pencil, RotateCcw, Undo2 } from 'lucide-react';
import { Point2D } from '../types/house';
import {
  computePolygonArea,
  createLandPreset,
  createRectPolygon,
  edgeLength,
  LandPresetType,
  simplifyFreehandPolygon,
} from '../utils/landPolygon';

interface LandPolygonEditorProps {
  polygon: Point2D[];
  landWidth: number;
  landDepth: number;
  onChange: (nextPolygon: Point2D[]) => void;
}

type DrawTool = 'edit' | 'polyline' | 'freehand';

const PRESETS: Array<{ id: LandPresetType; label: string }> = [
  { id: 'rectangle', label: 'Vuông' },
  { id: 'wider-back', label: 'Nở hậu' },
  { id: 'narrower-back', label: 'Tóp hậu' },
  { id: 'chamfer', label: 'Vát góc' },
  { id: 'l-shape', label: 'Chữ L' },
];

export const LandPolygonEditor: React.FC<LandPolygonEditorProps> = ({
  polygon,
  landWidth,
  landDepth,
  onChange,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const initialDimsRef = useRef({ w: landWidth, d: landDepth });
  const [tool, setTool] = useState<DrawTool>('edit');
  const [snapGrid, setSnapGrid] = useState<boolean>(true);

  // Edit mode states
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [draggingEdge, setDraggingEdge] = useState<{
    index: number;
    startWorld: Point2D;
    origA: Point2D;
    origB: Point2D;
  } | null>(null);
  const [hoveredEdgeIdx, setHoveredEdgeIdx] = useState<number | null>(null);

  // Polyline (click-by-click bent corners) mode states
  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
  const [hoverWorld, setHoverWorld] = useState<Point2D | null>(null);

  // Freehand sketch mode states
  const [isSketching, setIsSketching] = useState(false);
  const [sketchStroke, setSketchStroke] = useState<Point2D[]>([]);

  // Dynamic auto-fit viewport centered tightly on the plot so the land fills ~75% of the canvas!
  const xs = polygon.length > 0 ? polygon.map((p) => p.x) : [-landWidth / 2, landWidth / 2];
  const zs = polygon.length > 0 ? polygon.map((p) => p.z) : [-landDepth / 2, landDepth / 2];
  const polyMinX = Math.min(...xs);
  const polyMaxX = Math.max(...xs);
  const polyMinZ = Math.min(...zs);
  const polyMaxZ = Math.max(...zs);
  const spanX = Math.max(9, polyMaxX - polyMinX + 4.5);
  const spanZ = Math.max(11, polyMaxZ - polyMinZ + 4.5);
  const centerWorldX = (polyMinX + polyMaxX) / 2;
  const centerWorldZ = (polyMinZ + polyMaxZ) / 2;
  const viewMinX = Math.floor(centerWorldX - spanX / 2);
  const viewMaxX = Math.ceil(centerWorldX + spanX / 2);
  const viewMinZ = Math.floor(centerWorldZ - spanZ / 2);
  const viewMaxZ = Math.ceil(centerWorldZ + spanZ / 2);
  const svgW = 560;
  const svgH = 440;

  const scale = Math.min(svgW / (viewMaxX - viewMinX), svgH / (viewMaxZ - viewMinZ));
  const originX = svgW / 2 - centerWorldX * scale;
  const originY = svgH / 2 - centerWorldZ * scale;

  const toSvgX = (wx: number) => originX + wx * scale;
  const toSvgY = (wz: number) => originY + wz * scale;

  const snapVal = (v: number) => (snapGrid ? Math.round(v * 4) / 4 : Math.round(v * 10) / 10);

  const clientToWorld = (clientX: number, clientY: number, forceNoSnap = false): Point2D => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, z: 0 };
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * svgW;
    const sy = ((clientY - rect.top) / rect.height) * svgH;
    const rawX = Math.max(-12, Math.min(12, (sx - originX) / scale));
    const rawZ = Math.max(-14, Math.min(14, (sy - originY) / scale));
    if (forceNoSnap) return { x: rawX, z: rawZ };
    return { x: snapVal(rawX), z: snapVal(rawZ) };
  };

  // Finish click-by-click polyline
  const finishPolyline = (pts = draftPoints) => {
    if (pts.length >= 3) {
      onChange(pts);
      setDraftPoints([]);
      setTool('edit');
    }
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'freehand') {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      const pt = clientToWorld(e.clientX, e.clientY, true);
      setIsSketching(true);
      setSketchStroke([pt]);
      return;
    }

    if (tool === 'polyline') {
      const pt = clientToWorld(e.clientX, e.clientY);
      // If clicking near Point 1 and we already have >= 3 points, close the polygon!
      if (draftPoints.length >= 3) {
        const first = draftPoints[0];
        if (Math.hypot(pt.x - first.x, pt.z - first.z) <= 0.9) {
          finishPolyline(draftPoints);
          return;
        }
      }
      if (draftPoints.length < 20) {
        setDraftPoints((prev) => [...prev, pt]);
      }
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'freehand') {
      if (!isSketching) return;
      const pt = clientToWorld(e.clientX, e.clientY, true);
      setSketchStroke((prev) => {
        const last = prev[prev.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.z - last.z) >= 0.25) {
          return [...prev, pt];
        }
        return prev;
      });
      return;
    }

    if (tool === 'polyline') {
      setHoverWorld(clientToWorld(e.clientX, e.clientY));
      return;
    }

    // Edit mode dragging
    if (draggingIdx !== null) {
      const pt = clientToWorld(e.clientX, e.clientY);
      const next = polygon.map((p, i) => (i === draggingIdx ? pt : p));
      onChange(next);
      return;
    }

    if (draggingEdge !== null) {
      const curr = clientToWorld(e.clientX, e.clientY);
      const dx = curr.x - draggingEdge.startWorld.x;
      const dz = curr.z - draggingEdge.startWorld.z;
      const idxA = draggingEdge.index;
      const idxB = (draggingEdge.index + 1) % polygon.length;
      const clampX = (v: number) => Math.max(-12, Math.min(12, snapVal(v)));
      const clampZ = (v: number) => Math.max(-14, Math.min(14, snapVal(v)));

      const next = polygon.map((p, i) => {
        if (i === idxA) return { x: clampX(draggingEdge.origA.x + dx), z: clampZ(draggingEdge.origA.z + dz) };
        if (i === idxB) return { x: clampX(draggingEdge.origB.x + dx), z: clampZ(draggingEdge.origB.z + dz) };
        return p;
      });
      onChange(next);
    }
  };

  const handleSvgPointerUp = () => {
    if (tool === 'freehand' && isSketching) {
      setIsSketching(false);
      if (sketchStroke.length >= 6) {
        const simplified = simplifyFreehandPolygon(sketchStroke, 0.55, snapGrid ? 0.25 : 0.1);
        if (simplified.length >= 3) {
          onChange(simplified);
          setTool('edit');
        }
      }
      setSketchStroke([]);
      return;
    }
    setDraggingIdx(null);
    setDraggingEdge(null);
  };

  const handleInsertVertex = (afterIndex: number) => {
    if (polygon.length >= 20) return;
    const a = polygon[afterIndex];
    const b = polygon[(afterIndex + 1) % polygon.length];
    const mid: Point2D = {
      x: snapVal((a.x + b.x) / 2),
      z: snapVal((a.z + b.z) / 2),
    };
    const next = [...polygon.slice(0, afterIndex + 1), mid, ...polygon.slice(afterIndex + 1)];
    onChange(next);
  };

  const handleRemoveVertex = (index: number) => {
    if (polygon.length <= 3) return;
    const next = polygon.filter((_, i) => i !== index);
    onChange(next);
  };

  const areaM2 = computePolygonArea(polygon);
  const pointsAttr = polygon.map((p) => `${toSvgX(p.x)},${toSvgY(p.z)}`).join(' ');
  const isNearStartPoint =
    tool === 'polyline' &&
    draftPoints.length >= 3 &&
    hoverWorld !== null &&
    Math.hypot(hoverWorld.x - draftPoints[0].x, hoverWorld.z - draftPoints[0].z) <= 0.9;

  return (
    <div className="space-y-2.5">
      {/* Mode Toolbar: Edit | Click-by-Click Bent Draw | Freehand Sketch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTool('edit');
              setDraftPoints([]);
            }}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
              tool === 'edit' ? 'bg-stone-900 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
            Kéo chỉnh
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('polyline');
              setDraftPoints([]);
            }}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
              tool === 'polyline' ? 'bg-amber-500 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            Vẽ gấp khúc
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('freehand');
              setDraftPoints([]);
            }}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
              tool === 'freehand' ? 'bg-amber-500 text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" />
            Vẽ tay tự do
          </button>
        </div>

        <label className="flex items-center gap-1.5 text-[11px] font-medium text-stone-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={snapGrid}
            onChange={(e) => setSnapGrid(e.target.checked)}
            className="accent-amber-500 rounded cursor-pointer"
          />
          Bắt lưới 0.25m
        </label>
      </div>

      {/* Sub-bar: Presets (in Edit mode) OR Polyline Actions (in Polyline mode) */}
      {tool === 'edit' ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap gap-1">
            {PRESETS.map((pr) => (
              <button
                key={pr.id}
                type="button"
                onClick={() => onChange(createLandPreset(pr.id, Math.max(4, landWidth), Math.max(10, landDepth)))}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-stone-100 hover:bg-stone-900 hover:text-white text-stone-700 transition-colors cursor-pointer"
              >
                {pr.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onChange(createRectPolygon(initialDimsRef.current.w, initialDimsRef.current.d))}
            title={`Đặt lại hình chữ nhật gốc (${initialDimsRef.current.w}×${initialDimsRef.current.d}m)`}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-stone-500 hover:bg-stone-100 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      ) : tool === 'polyline' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl">
          <span className="text-[11px] text-amber-900 font-medium">
            Chấm từng góc đất ({draftPoints.length} điểm) — bấm lại điểm 1 hoặc &quot;Hoàn tất&quot; để khép kín.
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={draftPoints.length === 0}
              onClick={() => setDraftPoints((prev) => prev.slice(0, -1))}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-semibold text-amber-900 disabled:opacity-40 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
              Lùi
            </button>
            <button
              type="button"
              disabled={draftPoints.length < 3}
              onClick={() => finishPolyline()}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
            >
              <Check className="w-3 h-3" />
              Hoàn tất
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl text-[11px] text-amber-900 font-medium">
          Nhấn giữ chuột (hoặc ngón tay) và <strong>vẽ một vòng khép kín dáng khu đất</strong> — thả tay ra hệ thống sẽ tự nắn thẳng thành các cạnh gấp khúc gọn đẹp!
        </div>
      )}

      {/* Interactive SVG Drafting Canvas */}
      <div className="relative rounded-xl border border-stone-300 bg-[#FCFBF8] overflow-hidden select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgW} ${svgH}`}
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerLeave={() => {
            setHoverWorld(null);
            handleSvgPointerUp();
          }}
          className={`w-full h-[320px] sm:h-[350px] touch-none ${
            tool === 'polyline' || tool === 'freehand' ? 'cursor-crosshair' : ''
          }`}
        >
          <defs>
            <pattern id="plot-grid-1m" width={scale} height={scale} patternUnits="userSpaceOnUse">
              <path d={`M ${scale} 0 L 0 0 0 ${scale}`} fill="none" stroke="#EAE7E1" strokeWidth="0.9" />
            </pattern>
          </defs>

          {/* 1m Drafting Grid */}
          <rect width={svgW} height={svgH} fill="url(#plot-grid-1m)" />

          {/* Road indication at bottom (+Z) */}
          <rect x={24} y={svgH - 28} width={svgW - 48} height={20} rx={4} fill="#E7E5E4" />
          <text x={svgW / 2} y={svgH - 14} textAnchor="middle" fontSize="10" fontWeight="700" fill="#57534E">
            MẶT ĐƯỜNG PHÍA TRƯỚC (1 Ô LƯỚI = 1 MÉT)
          </text>

          {/* Current Saved Polygon (dimmed as reference while drawing a new one) */}
          <polygon
            points={pointsAttr}
            fill={tool === 'edit' ? 'rgba(245, 158, 11, 0.16)' : 'rgba(168, 162, 158, 0.08)'}
            stroke={tool === 'edit' ? '#D97706' : '#D6D3D1'}
            strokeWidth={tool === 'edit' ? 2.5 : 1.5}
            strokeDasharray={tool === 'edit' ? undefined : '5 4'}
            strokeLinejoin="round"
            pointerEvents="none"
          />

          {/* ==================== EDIT MODE OVERLAYS ==================== */}
          {tool === 'edit' && (
            <>
              {/* Edge Drag Hitboxes, Lengths & Midpoint "+" Add-Corner Handles */}
              {polygon.map((a, i) => {
                const b = polygon[(i + 1) % polygon.length];
                const ax = toSvgX(a.x);
                const ay = toSvgY(a.z);
                const bx = toSvgX(b.x);
                const by = toSvgY(b.z);
                const midX = (ax + bx) / 2;
                const midY = (ay + by) / 2;
                const len = edgeLength(a, b);
                const isActiveEdge = draggingEdge?.index === i || hoveredEdgeIdx === i;

                return (
                  <g key={`edge-${i}`}>
                    {isActiveEdge && (
                      <line
                        x1={ax}
                        y1={ay}
                        x2={bx}
                        y2={by}
                        stroke="#1C1917"
                        strokeWidth={5.5}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                    )}

                    <line
                      x1={ax}
                      y1={ay}
                      x2={bx}
                      y2={by}
                      stroke="transparent"
                      strokeWidth={18}
                      className="cursor-move"
                      onMouseEnter={() => setHoveredEdgeIdx(i)}
                      onMouseLeave={() => setHoveredEdgeIdx((prev) => (prev === i ? null : prev))}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.target as Element).setPointerCapture?.(e.pointerId);
                        setDraggingEdge({
                          index: i,
                          startWorld: clientToWorld(e.clientX, e.clientY),
                          origA: { ...a },
                          origB: { ...b },
                        });
                      }}
                    />

                    <rect
                      x={midX - 22}
                      y={midY - 24}
                      width={44}
                      height={16}
                      rx={4}
                      fill={isActiveEdge ? '#D97706' : 'rgba(28, 25, 23, 0.82)'}
                      pointerEvents="none"
                    />
                    <text
                      x={midX}
                      y={midY - 13}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="700"
                      fill={isActiveEdge ? '#FFFFFF' : '#FDE68A'}
                      pointerEvents="none"
                    >
                      {len}m
                    </text>

                    {polygon.length < 20 && (
                      <g
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleInsertVertex(i);
                        }}
                        className="cursor-pointer opacity-80 hover:opacity-100"
                      >
                        <circle cx={midX} cy={midY} r={7} fill="#FFFFFF" stroke="#D97706" strokeWidth={1.5} />
                        <text x={midX} y={midY + 3.5} textAnchor="middle" fontSize="11" fontWeight="800" fill="#B45309">
                          +
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Draggable Corner Vertices */}
              {polygon.map((p, i) => {
                const cx = toSvgX(p.x);
                const cy = toSvgY(p.z);
                const isDragging = draggingIdx === i;
                return (
                  <g
                    key={`v-${i}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.target as Element).setPointerCapture?.(e.pointerId);
                      setDraggingIdx(i);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      handleRemoveVertex(i);
                    }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isDragging ? 11 : 8}
                      fill={isDragging ? '#1C1917' : '#F59E0B'}
                      stroke="#FFFFFF"
                      strokeWidth={2.5}
                    />
                    <text
                      x={cx}
                      y={cy + 3}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="800"
                      fill="#FFFFFF"
                      pointerEvents="none"
                    >
                      {i + 1}
                    </text>
                  </g>
                );
              })}
            </>
          )}

          {/* ==================== POLYLINE (CLICK-BY-CLICK BENT CORNERS) OVERLAY ==================== */}
          {tool === 'polyline' && (
            <g pointerEvents="none">
              {draftPoints.length >= 2 && (
                <polyline
                  points={draftPoints.map((p) => `${toSvgX(p.x)},${toSvgY(p.z)}`).join(' ')}
                  fill={draftPoints.length >= 3 ? 'rgba(245, 158, 11, 0.12)' : 'none'}
                  stroke="#D97706"
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                />
              )}

              {/* Segment lengths of drawn edges */}
              {draftPoints.slice(0, -1).map((a, i) => {
                const b = draftPoints[i + 1];
                const mx = toSvgX((a.x + b.x) / 2);
                const my = toSvgY((a.z + b.z) / 2);
                return (
                  <g key={`d-len-${i}`}>
                    <rect x={mx - 20} y={my - 10} width={40} height={16} rx={4} fill="rgba(28, 25, 23, 0.8)" />
                    <text x={mx} y={my + 1} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#FDE68A">
                      {edgeLength(a, b)}m
                    </text>
                  </g>
                );
              })}

              {/* Rubber-band preview line to cursor */}
              {draftPoints.length > 0 && hoverWorld && (
                <>
                  <line
                    x1={toSvgX(draftPoints[draftPoints.length - 1].x)}
                    y1={toSvgY(draftPoints[draftPoints.length - 1].z)}
                    x2={toSvgX(isNearStartPoint ? draftPoints[0].x : hoverWorld.x)}
                    y2={toSvgY(isNearStartPoint ? draftPoints[0].z : hoverWorld.z)}
                    stroke={isNearStartPoint ? '#10B981' : '#F59E0B'}
                    strokeWidth={2}
                    strokeDasharray="6 4"
                  />
                  <rect
                    x={toSvgX((draftPoints[draftPoints.length - 1].x + hoverWorld.x) / 2) - 22}
                    y={toSvgY((draftPoints[draftPoints.length - 1].z + hoverWorld.z) / 2) - 10}
                    width={44}
                    height={16}
                    rx={4}
                    fill="#1C1917"
                  />
                  <text
                    x={toSvgX((draftPoints[draftPoints.length - 1].x + hoverWorld.x) / 2)}
                    y={toSvgY((draftPoints[draftPoints.length - 1].z + hoverWorld.z) / 2) + 1}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#FFFFFF"
                  >
                    {edgeLength(draftPoints[draftPoints.length - 1], hoverWorld)}m
                  </text>
                </>
              )}

              {/* Draft vertices */}
              {draftPoints.map((p, i) => (
                <circle
                  key={`dp-${i}`}
                  cx={toSvgX(p.x)}
                  cy={toSvgY(p.z)}
                  r={i === 0 && isNearStartPoint ? 11 : 6.5}
                  fill={i === 0 && isNearStartPoint ? '#10B981' : '#D97706'}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
              ))}
            </g>
          )}

          {/* ==================== FREEHAND SKETCH OVERLAY ==================== */}
          {tool === 'freehand' && sketchStroke.length >= 2 && (
            <polyline
              points={sketchStroke.map((p) => `${toSvgX(p.x)},${toSvgY(p.z)}`).join(' ')}
              fill="rgba(245, 158, 11, 0.14)"
              stroke="#EA580C"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              pointerEvents="none"
            />
          )}

          {/* Top Area Badge */}
          <g pointerEvents="none">
            <rect x={svgW / 2 - 74} y={10} width={148} height={26} rx={8} fill="#1C1917" />
            <text x={svgW / 2} y={27} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#FCD34D">
              Diện tích: {areaM2} m² ({polygon.length} góc)
            </text>
          </g>
        </svg>
      </div>

      <div className="text-[11px] text-stone-500 bg-stone-50 px-3 py-2 rounded-xl leading-relaxed">
        {tool === 'edit' ? (
          <span>
            <strong>Kéo cạnh</strong> để dịch song song • <strong>Kéo chấm góc</strong> để bẻ méo • Bấm <strong>(+)</strong> thêm điểm gấp khúc (tối đa 20 góc) • <strong>Nhấp đúp góc</strong> để xóa
          </span>
        ) : tool === 'polyline' ? (
          <span>
            Chấm liên tiếp các góc gấp khúc theo sổ đỏ (hiện sẵn độ dài mét trực tiếp) • Chạm lại điểm đầu tiên màu xanh lá để hoàn tất.
          </span>
        ) : (
          <span>
            Vẽ 1 nét tay liên tục bao quanh hình dáng mảnh đất • Thả tay ra sẽ tự động nắn thành đa giác gọn đẹp để bạn kéo chỉnh tiếp.
          </span>
        )}
      </div>
    </div>
  );
};
