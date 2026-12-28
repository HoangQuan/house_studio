import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, MousePointer2, PenTool, Pencil, RotateCcw, Undo2 } from 'lucide-react';
import { Point2D } from '../types/house';
import { extractLandPolygonFromPhoto } from '../services/geminiService';
import {
  computePolygonArea,
  createLandPreset,
  createQuadFromEdgesAndAngles,
  createRectPolygon,
  edgeLength,
  isIrregularLandPolygon,
  LandPresetType,
  simplifyFreehandPolygon,
  validateQuadFeasibility,
} from '../utils/landPolygon';
import { buildIrregularShellPlan, solveInscribedHouseFootprint } from '../utils/layoutEngine/polygonSolver';

interface LandPolygonEditorProps {
  polygon: Point2D[];
  landWidth: number;
  landDepth: number;
  frontSetback?: number;
  onChange: (nextPolygon: Point2D[]) => void;
}

type DrawTool = 'edit' | 'polyline' | 'freehand';

const PRESETS: Array<{ id: LandPresetType; label: string }> = [
  { id: 'rectangle', label: 'Vuông' },
  { id: 'wider-back', label: 'Nở hậu' },
  { id: 'narrower-back', label: 'Tóp hậu' },
  { id: 'skewed-trapezoid', label: 'Thang lệch' },
  { id: 'chamfer', label: 'Vát góc' },
  { id: 'l-shape', label: 'Chữ L' },
];

export const LandPolygonEditor: React.FC<LandPolygonEditorProps> = ({
  polygon,
  landWidth,
  landDepth,
  frontSetback = 2.5,
  onChange,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const initialDimsRef = useRef({ w: landWidth, d: landDepth });
  const [tool, setTool] = useState<DrawTool>('edit');
  const [snapGrid, setSnapGrid] = useState<boolean>(true);
  const [showQuadInput, setShowQuadInput] = useState<boolean>(false);
  const [quadFront, setQuadFront] = useState<string>('4.2');
  const [quadLeft, setQuadLeft] = useState<string>('13');
  const [quadRight, setQuadRight] = useState<string>('17');
  const [quadAngleA, setQuadAngleA] = useState<string>('95');
  const [quadAngleB, setQuadAngleB] = useState<string>('95');
  const [quadBack, setQuadBack] = useState<string>('');
  const [quadFeasibilityWarning, setQuadFeasibilityWarning] = useState<ReturnType<typeof validateQuadFeasibility> | null>(null);
  const [isReadingPhoto, setIsReadingPhoto] = useState<boolean>(false);
  const [isDraggingPhotoOver, setIsDraggingPhotoOver] = useState<boolean>(false);
  const [photoScanMsg, setPhotoScanMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pendingPhotoConfirm, setPendingPhotoConfirm] = useState<{
    previewUrl: string;
    polygon: Point2D[];
    summary: string;
    areaM2: number;
    quad?: { frontW: number; leftLen: number; rightLen: number; angleA: number; angleB: number };
    warning?: string;
  } | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const processLandSketchFile = useCallback(
    async (file: File) => {
      if (!file || !file.type.startsWith('image/')) {
        setPhotoScanMsg({ kind: 'err', text: 'Vui lòng chọn, kéo thả hoặc dán tệp hình ảnh (PNG, JPG, WebP...).' });
        return;
      }
      setIsReadingPhoto(true);
      setPhotoScanMsg(null);
      setPendingPhotoConfirm(null);
      try {
        // Compress camera/sketch photo to <= 1024px JPEG (0.8) so mobile/desktop AI vision calls stay fast & reliable
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Không đọc được file ảnh'));
          reader.onload = () => {
            const img = new Image();
            img.onerror = () => resolve(String(reader.result));
            img.onload = () => {
              const maxDim = 1024;
              const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(img.width * scale));
              canvas.height = Math.max(1, Math.round(img.height * scale));
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                resolve(String(reader.result));
                return;
              }
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL('image/jpeg', 0.8));
            };
            img.src = String(reader.result);
          };
          reader.readAsDataURL(file);
        });

        const res = await extractLandPolygonFromPhoto(dataUrl);
        if (res.ok && res.polygon && res.polygon.length >= 3) {
          const calcArea = computePolygonArea(res.polygon);
          let warn: string | undefined;
          if (res.quad) {
            setQuadFront(String(res.quad.frontW));
            setQuadLeft(String(res.quad.leftLen));
            setQuadRight(String(res.quad.rightLen));
            setQuadAngleA(String(res.quad.angleA));
            setQuadAngleB(String(res.quad.angleB));
            const qCheck = validateQuadFeasibility({
              frontW: res.quad.frontW,
              leftLen: res.quad.leftLen,
              rightLen: res.quad.rightLen,
              angleA: res.quad.angleA,
              angleB: res.quad.angleB,
            });
            if (!qCheck.feasible) {
              warn = `${qCheck.errors[0]} (Đề xuất khả thi: Trái ${qCheck.suggestedQuad.leftLen}m · Phải ${qCheck.suggestedQuad.rightLen}m · Đáy sau ${qCheck.suggestedQuad.backW}m)`;
            } else if (Math.abs(res.quad.leftLen - res.quad.rightLen) > 8) {
              warn = 'Hai cạnh bên chênh lệch lớn (>8m) — vui lòng đối chiếu lại số đo sổ đỏ trước khi xác nhận.';
            }
          }
          // Mandatory user confirmation step before overwriting the single source of truth lotPolygon!
          setPendingPhotoConfirm({
            previewUrl: dataUrl,
            polygon: res.polygon,
            summary: res.summary,
            areaM2: calcArea,
            quad: res.quad,
            warning: warn,
          });
        } else {
          setPhotoScanMsg({
            kind: 'err',
            text: res.errorNotice || 'Chưa đọc được kích thước mảnh đất từ ảnh này.',
          });
          setShowQuadInput(true);
        }
      } catch {
        setPhotoScanMsg({
          kind: 'err',
          text: 'Không thể xử lý ảnh tải lên. Bạn hãy thử ảnh khác hoặc nhập số đo thủ công bên dưới nhé.',
        });
        setShowQuadInput(true);
      } finally {
        setIsReadingPhoto(false);
      }
    },
    []
  );

  const handleLandSketchPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processLandSketchFile(file);
  };

  // Allow Ctrl+V / Cmd+V pasting an image directly (supports BOTH screenshots in clipboardData.items AND copied files from Finder/Explorer in clipboardData.files!)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const cd = e.clipboardData;
      if (!cd) return;
      if (cd.files && cd.files.length > 0) {
        const imgFile = Array.from(cd.files).find((f) => f.type.startsWith('image/'));
        if (imgFile) {
          e.preventDefault();
          void processLandSketchFile(imgFile);
          return;
        }
      }
      const items = cd.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void processLandSketchFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [processLandSketchFile]);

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
  const isIrregular = isIrregularLandPolygon(polygon);
  const inscribedPreview = isIrregular ? solveInscribedHouseFootprint(polygon, frontSetback, 1.0) : null;
  const shellPreview = isIrregular
    ? buildIrregularShellPlan(
        polygon,
        frontSetback,
        inscribedPreview
          ? {
              minX: inscribedPreview.minX,
              maxX: inscribedPreview.maxX,
              minZ: inscribedPreview.minZ,
              maxZ: inscribedPreview.maxZ,
            }
          : undefined
      )
    : null;
  const pointsAttr = polygon.map((p) => `${toSvgX(p.x)},${toSvgY(p.z)}`).join(' ');
  const isNearStartPoint =
    tool === 'polyline' &&
    draftPoints.length >= 3 &&
    hoverWorld !== null &&
    Math.hypot(hoverWorld.x - draftPoints[0].x, hoverWorld.z - draftPoints[0].z) <= 0.9;

  return (
    <div
      className={`relative space-y-2.5 rounded-2xl transition-all ${
        isDraggingPhotoOver ? 'ring-2 ring-amber-500 ring-offset-2 bg-amber-50/40' : ''
      }`}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types || []).includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!isDraggingPhotoOver) setIsDraggingPhotoOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDraggingPhotoOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingPhotoOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) {
          void processLandSketchFile(file);
        }
      }}
    >
      {isDraggingPhotoOver && (
        <div className="pointer-events-none absolute inset-0 z-30 rounded-2xl bg-amber-50/92 border-2 border-dashed border-amber-500 flex flex-col items-center justify-center gap-2 p-4 text-center">
          <Camera className="w-8 h-8 text-amber-600 animate-bounce" />
          <div className="text-sm font-extrabold text-amber-950">
            Thả ảnh sổ đỏ hoặc bản vẽ tay vào đây
          </div>
          <div className="text-xs text-amber-800">
            AI sẽ tự đọc kích thước cạnh &amp; góc rồi dựng mảnh đất 2D ngay!
          </div>
        </div>
      )}
      {/* Mode Toolbar: Edit | Click-by-Click Bent Draw | Freehand Sketch | AI Photo Scan */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 bg-stone-100 p-1 rounded-xl">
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
          <button
            type="button"
            disabled={isReadingPhoto}
            onClick={() => photoInputRef.current?.click()}
            title="Chụp ảnh sổ đỏ hoặc bản vẽ tay kích thước mảnh đất để AI tự dựng đa giác 2D"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-600 hover:to-amber-500 text-stone-950 shadow-xs disabled:opacity-60 transition-all cursor-pointer"
          >
            {isReadingPhoto ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" />
            )}
            <span>{isReadingPhoto ? 'AI đang đọc ảnh...' : 'Chụp sổ đỏ / Vẽ tay'}</span>
          </button>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            onChange={handleLandSketchPhotoUpload}
            className="hidden"
          />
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

      <div className="text-[10.5px] text-amber-900 bg-amber-50/70 border border-amber-200/80 rounded-lg px-2.5 py-1 flex items-center justify-between gap-2">
        <span>💡 Mẹo: <strong>Dán (Ctrl/Cmd+V)</strong> hoặc <strong>kéo thả ảnh sổ đỏ / bản vẽ tay</strong> thẳng vào khung này để AI tự vẽ!</span>
      </div>

      {pendingPhotoConfirm && (
        <div className="rounded-xl bg-amber-50 border-2 border-amber-400 p-3 space-y-2.5 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-extrabold text-amber-950">
              📋 Xác nhận số đo AI đọc được từ ảnh (bắt buộc trước khi áp dụng)
            </div>
            <button
              type="button"
              onClick={() => setPendingPhotoConfirm(null)}
              className="text-stone-500 hover:text-stone-900 text-xs font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
          <div className="flex items-start gap-3">
            <img
              src={pendingPhotoConfirm.previewUrl}
              alt="Ảnh sổ đỏ tải lên"
              className="w-20 h-20 object-cover rounded-lg border border-amber-300 bg-white shrink-0"
            />
            <div className="min-w-0 flex-1 space-y-1 text-[11px] text-stone-800">
              <div className="font-semibold text-stone-900">{pendingPhotoConfirm.summary}</div>
              <div className="text-emerald-800 font-bold">
                Đa giác đề xuất: {pendingPhotoConfirm.polygon.length} góc · Diện tích tính toán: {pendingPhotoConfirm.areaM2} m²
              </div>
              {pendingPhotoConfirm.warning && (
                <div className="text-[10.5px] text-red-700 font-semibold">⚠️ {pendingPhotoConfirm.warning}</div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                // Mirror horizontally (swap left/right edges while keeping front at +Z)
                const mirrored = pendingPhotoConfirm.polygon
                  .map((p) => ({ x: Math.round(-p.x * 100) / 100, z: p.z }))
                  .reverse();
                const swappedQuad = pendingPhotoConfirm.quad
                  ? {
                      ...pendingPhotoConfirm.quad,
                      leftLen: pendingPhotoConfirm.quad.rightLen,
                      rightLen: pendingPhotoConfirm.quad.leftLen,
                      angleA: pendingPhotoConfirm.quad.angleB,
                      angleB: pendingPhotoConfirm.quad.angleA,
                    }
                  : undefined;
                if (swappedQuad) {
                  setQuadLeft(String(swappedQuad.leftLen));
                  setQuadRight(String(swappedQuad.rightLen));
                  setQuadAngleA(String(swappedQuad.angleA));
                  setQuadAngleB(String(swappedQuad.angleB));
                }
                setPendingPhotoConfirm({
                  ...pendingPhotoConfirm,
                  polygon: mirrored,
                  quad: swappedQuad,
                  summary: swappedQuad
                    ? `Mặt tiền ${swappedQuad.frontW}m · Trái ${swappedQuad.leftLen}m · Phải ${swappedQuad.rightLen}m (đã đảo trái/phải)`
                    : `${pendingPhotoConfirm.summary} (đã đảo trái/phải)`,
                });
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-[11px] font-semibold cursor-pointer"
            >
              ⇄ Đảo trái / phải
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingPhotoConfirm(null);
                setShowQuadInput(true);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-stone-300 hover:bg-stone-50 text-stone-700 text-[11px] font-semibold cursor-pointer"
            >
              Sửa tay số đo
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(pendingPhotoConfirm.polygon);
                setTool('edit');
                if (pendingPhotoConfirm.quad) setShowQuadInput(true);
                setPhotoScanMsg({ kind: 'ok', text: `✓ Đã xác nhận & áp dụng: ${pendingPhotoConfirm.summary}` });
                setPendingPhotoConfirm(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-xs cursor-pointer"
            >
              ✓ Xác nhận dáng đất này
            </button>
          </div>
        </div>
      )}

      {photoScanMsg && (
        <div
          className={`flex items-start justify-between gap-2 px-3 py-2 rounded-xl text-[11px] border ${
            photoScanMsg.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950 font-medium'
              : 'bg-amber-50 border-amber-300 text-amber-950 font-medium'
          }`}
        >
          <span>{photoScanMsg.text}</span>
          <button
            type="button"
            onClick={() => setPhotoScanMsg(null)}
            className="text-stone-500 hover:text-stone-800 cursor-pointer shrink-0 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Sub-bar: Presets (in Edit mode) OR Polyline Actions (in Polyline mode) */}
      {tool === 'edit' ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap gap-1">
              {PRESETS.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => onChange(createLandPreset(pr.id, Math.max(4, landWidth), Math.max(10, landDepth)))}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    pr.id === 'skewed-trapezoid'
                      ? 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-500 hover:text-white'
                      : 'bg-stone-100 hover:bg-stone-900 hover:text-white text-stone-700'
                  }`}
                >
                  {pr.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowQuadInput((v) => !v)}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                  showQuadInput
                    ? 'bg-stone-900 text-amber-300 border-stone-900'
                    : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                }`}
              >
                📐 Nhập sổ đỏ
              </button>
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

          {showQuadInput && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-2.5 space-y-2">
              <div className="text-[11px] font-bold text-amber-950">
                Nhập 4 cạnh &amp; 2 góc mặt tiền theo sổ đỏ (đất méo / hình thang lệch):
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                <label className="text-[10px] text-stone-600 flex flex-col gap-0.5">
                  <span>Mặt tiền (m)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={quadFront}
                    onChange={(e) => setQuadFront(e.target.value)}
                    className="px-1.5 py-1 rounded-lg bg-white border border-stone-300 text-xs font-semibold text-stone-900"
                  />
                </label>
                <label className="text-[10px] text-stone-600 flex flex-col gap-0.5">
                  <span>Cạnh trái (m)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={quadLeft}
                    onChange={(e) => setQuadLeft(e.target.value)}
                    className="px-1.5 py-1 rounded-lg bg-white border border-stone-300 text-xs font-semibold text-stone-900"
                  />
                </label>
                <label className="text-[10px] text-stone-600 flex flex-col gap-0.5">
                  <span>Cạnh phải (m)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={quadRight}
                    onChange={(e) => setQuadRight(e.target.value)}
                    className="px-1.5 py-1 rounded-lg bg-white border border-stone-300 text-xs font-semibold text-stone-900"
                  />
                </label>
                <label className="text-[10px] text-stone-600 flex flex-col gap-0.5">
                  <span>Góc trái (°)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={quadAngleA}
                    onChange={(e) => setQuadAngleA(e.target.value)}
                    className="px-1.5 py-1 rounded-lg bg-white border border-stone-300 text-xs font-semibold text-stone-900"
                  />
                </label>
                <label className="text-[10px] text-stone-600 flex flex-col gap-0.5">
                  <span>Góc phải (°)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={quadAngleB}
                    onChange={(e) => setQuadAngleB(e.target.value)}
                    className="px-1.5 py-1 rounded-lg bg-white border border-stone-300 text-xs font-semibold text-stone-900"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-amber-800">
                  Mẹo: góc &gt; 90° là nở hậu, góc &lt; 90° là tóp hậu.
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const prevL = quadLeft;
                      const prevR = quadRight;
                      const prevA = quadAngleA;
                      const prevB = quadAngleB;
                      setQuadLeft(prevR);
                      setQuadRight(prevL);
                      setQuadAngleA(prevB);
                      setQuadAngleB(prevA);
                      const p = (s: string, fb: number) => {
                        const v = parseFloat(s.replace(',', '.'));
                        return Number.isFinite(v) ? v : fb;
                      };
                      onChange(
                        createQuadFromEdgesAndAngles(
                          p(quadFront, 4.2),
                          p(prevR, 17),
                          p(prevL, 13),
                          p(prevB, 95),
                          p(prevA, 95)
                        )
                      );
                    }}
                    className="px-2 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-[11px] font-semibold cursor-pointer"
                  >
                    ⇄ Đảo trái/phải
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const p = (s: string, fb: number) => {
                        const v = parseFloat(s.replace(',', '.'));
                        return Number.isFinite(v) ? v : fb;
                      };
                      const fW = p(quadFront, 4.2);
                      const lL = p(quadLeft, 13);
                      const rL = p(quadRight, 17);
                      const aA = p(quadAngleA, 95);
                      const aB = p(quadAngleB, 95);
                      const bW = quadBack.trim() ? p(quadBack, 0) : undefined;
                      const check = validateQuadFeasibility({
                        frontW: fW,
                        leftLen: lL,
                        rightLen: rL,
                        angleA: aA,
                        angleB: aB,
                        claimedBackW: bW,
                      });
                      if (!check.feasible) {
                        setQuadFeasibilityWarning(check);
                        return;
                      }
                      setQuadFeasibilityWarning(null);
                      onChange(createQuadFromEdgesAndAngles(fW, lL, rL, aA, aB));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Áp dụng sổ đỏ
                  </button>
                </div>
              </div>
              {quadFeasibilityWarning && (
                <div className="mt-2 rounded-xl bg-rose-50 border border-rose-300 p-2.5 text-[11px] text-rose-950 space-y-1.5">
                  <div className="font-extrabold text-rose-800">⛔ Cảnh báo hình học tứ giác bất khả thi / vát hậu mạnh:</div>
                  {quadFeasibilityWarning.errors.map((err, i) => (
                    <div key={i}>• {err}</div>
                  ))}
                  <div className="text-stone-700">
                    💡 Đề xuất bộ số đo khả thi gần nhất: Mặt tiền <strong>{quadFeasibilityWarning.suggestedQuad.frontW}m</strong> · Trái <strong>{quadFeasibilityWarning.suggestedQuad.leftLen}m</strong> · Phải <strong>{quadFeasibilityWarning.suggestedQuad.rightLen}m</strong> · Đáy sau <strong>{quadFeasibilityWarning.suggestedQuad.backW}m</strong>.
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const sq = quadFeasibilityWarning.suggestedQuad;
                        setQuadFront(String(sq.frontW));
                        setQuadLeft(String(sq.leftLen));
                        setQuadRight(String(sq.rightLen));
                        setQuadAngleA(String(sq.angleA));
                        setQuadAngleB(String(sq.angleB));
                        setQuadBack(String(sq.backW));
                        setQuadFeasibilityWarning(null);
                        onChange(createQuadFromEdgesAndAngles(sq.frontW, sq.leftLen, sq.rightLen, sq.angleA, sq.angleB));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                    >
                      ✨ Dùng bộ số đo khả thi gần nhất
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const p = (s: string, fb: number) => {
                          const v = parseFloat(s.replace(',', '.'));
                          return Number.isFinite(v) ? v : fb;
                        };
                        setQuadFeasibilityWarning(null);
                        onChange(
                          createQuadFromEdgesAndAngles(
                            p(quadFront, 4.2),
                            p(quadLeft, 13),
                            p(quadRight, 17),
                            p(quadAngleA, 95),
                            p(quadAngleB, 95)
                          )
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 hover:bg-rose-100 text-rose-900 font-semibold cursor-pointer"
                    >
                      Xác nhận đây là đất vát hậu xiên ({quadFeasibilityWarning.rearSkewAngleDeg}°)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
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

          {/* Live Full-Utilization Polygon Shell + Squared Core + Acute Skylight Preview (ONLY when land polygon is irregular!) */}
          {tool === 'edit' && shellPreview && (
            <g pointerEvents="none">
              {/* Full built shell polygon flush with slanted plot boundaries */}
              <polygon
                points={shellPreview.shellPolygon.map((p) => `${toSvgX(p.x)},${toSvgY(p.z)}`).join(' ')}
                fill="rgba(16, 185, 129, 0.16)"
                stroke="#059669"
                strokeWidth={2.2}
              />
              {/* Squared ergonomic interior core rooms */}
              {inscribedPreview && (
                <rect
                  x={toSvgX(inscribedPreview.minX)}
                  y={toSvgY(inscribedPreview.minZ)}
                  width={Math.max(4, toSvgX(inscribedPreview.maxX) - toSvgX(inscribedPreview.minX))}
                  height={Math.max(4, toSvgY(inscribedPreview.maxZ) - toSvgY(inscribedPreview.minZ))}
                  fill="rgba(255, 255, 255, 0.35)"
                  stroke="#047857"
                  strokeWidth={1.3}
                  strokeDasharray="5 4"
                  rx={2}
                />
              )}
              {/* Acute corner skylight shaft */}
              {shellPreview.acuteLightwell && (
                <g>
                  <polygon
                    points={shellPreview.acuteLightwell.vertices.map((p) => `${toSvgX(p.x)},${toSvgY(p.z)}`).join(' ')}
                    fill="rgba(14, 165, 233, 0.25)"
                    stroke="#0284C7"
                    strokeWidth={1.5}
                  />
                  <text
                    x={toSvgX(shellPreview.acuteLightwell.cx)}
                    y={toSvgY(shellPreview.acuteLightwell.cz) + 3}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="800"
                    fill="#0369A1"
                  >
                    ☀️ Giếng trời {shellPreview.acuteLightwell.angleDeg}°
                  </text>
                </g>
              )}
              {inscribedPreview && (
                <>
                  <text
                    x={toSvgX(inscribedPreview.centerX)}
                    y={toSvgY(inscribedPreview.centerZ) - 4}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="800"
                    fill="#065F46"
                  >
                    Xây bám ranh đất: {shellPreview.shellAreaM2} m²/sàn
                  </text>
                  <text
                    x={toSvgX(inscribedPreview.centerX)}
                    y={toSvgY(inscribedPreview.centerZ) + 10}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#047857"
                  >
                    Tận dụng {shellPreview.utilizationPct}% đất • Lõi vuông + Tủ âm &amp; Khu phụ góc vát
                  </text>
                </>
              )}
            </g>
          )}

          {/* Top Area Badge */}
          <g pointerEvents="none">
            <rect x={svgW / 2 - 86} y={10} width={172} height={26} rx={8} fill="#1C1917" />
            <text x={svgW / 2} y={27} textAnchor="middle" fontSize="11" fontWeight="700" fill="#FCD34D">
              Diện tích: {areaM2} m² ({polygon.length} góc)
            </text>
          </g>
        </svg>
      </div>

      {shellPreview && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-950 leading-relaxed">
          <div className="font-bold text-emerald-900">
            ✓ Xây bám ranh đất méo: ~{shellPreview.shellAreaM2} m²/sàn (tận dụng {shellPreview.utilizationPct}% đất)
          </div>
          <div className="text-[10.5px] text-emerald-800 mt-0.5">
            Lõi phòng chính vuông vắn · Tận dụng phần vát làm:{' '}
            {[
              ...shellPreview.smartWedges.map((w) => `${w.labelFloor1} (~${w.areaM2}m²)`),
              shellPreview.acuteLightwell
                ? `Giếng trời góc nhọn ${shellPreview.acuteLightwell.angleDeg}° (${shellPreview.acuteLightwell.areaM2}m²)`
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      )}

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
