import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Download,
  Home,
  ImagePlus,
  Lightbulb,
  Loader2,
  Palette,
  Plus,
  Send,
  Sofa,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { AuthUser } from '../services/authApi';
import {
  buildDefaultRoomDecorConfig,
  DECOR_FURNITURE_CATALOG,
  DECOR_ROOM_TYPES,
  DECOR_STYLES,
  DecorFurnitureItem,
  DecorRoomType,
  DecorStyle,
  DecorWallSide,
  estimateRoomDecorCost,
  RoomDecorConfig,
} from '../types/roomDecor';
import { BulbType, CeilingStyle, FloorTileType, LightFixtureStyle } from '../types/house';
import { analyzeRoomDecorWithAI, generateRoomDecorPhotoRender } from '../services/roomDecorService';
import { SingleRoom3DViewer, SingleRoom3DViewerHandle } from './SingleRoom3DViewer';

interface RoomDecorPageProps {
  currentUser: AuthUser | null;
  onBackHome: () => void;
  onOpenHouseStudio: () => void;
  onOpenLogin: () => void;
}

const formatVnd = (n: number) => `${Math.round(n / 100000) / 10} triệu đ`;

const PRO_CEILINGS: Array<{ id: CeilingStyle; label: string; thumb: string; pro: boolean }> = [
  { id: 'tray-led', label: 'Giật cấp LED', thumb: '/static/previews/catalog/ceil-tray-led.svg', pro: false },
  { id: 'flat-gypsum', label: 'Thạch cao phẳng', thumb: '/static/previews/catalog/ceil-flat-gypsum.svg', pro: false },
  { id: 'wood-slat', label: 'Trần lam gỗ', thumb: '/static/previews/catalog/ceil-wood-slat.svg', pro: false },
  { id: 'coffered', label: 'Phào chỉ Cổ điển', thumb: '/static/previews/catalog/ceil-coffered.svg', pro: false },
  { id: 'linear-magnetic', label: 'Ray nam châm LED', thumb: '/static/previews/catalog/ceil-linear-magnetic.webp', pro: true },
  { id: 'gold-trim-neoclassic', label: 'Tân cổ điển chỉ vàng', thumb: '/static/previews/catalog/ceil-gold-trim-neoclassic.webp', pro: true },
  { id: 'starry-sky', label: 'Trần sao băng LED', thumb: '/static/previews/catalog/ceil-starry-sky.webp', pro: true },
  { id: 'curved-wave-led', label: 'Trần vòm LED uốn', thumb: '/static/previews/catalog/ceil-curved-wave-led.webp', pro: true },
];

export const RoomDecorPage: React.FC<RoomDecorPageProps> = ({
  currentUser,
  onBackHome,
  onOpenHouseStudio,
  onOpenLogin,
}) => {
  const [config, setConfig] = useState<RoomDecorConfig>(() =>
    buildDefaultRoomDecorConfig('bedroom', 4.0, 4.6, 3.1, 'japandi')
  );
  const [leftTab, setLeftTab] = useState<'setup' | 'finish' | 'furniture'>('setup');
  const [stageTab, setStageTab] = useState<'3d' | 'photo'>('3d');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const [uploadedPhotos, setUploadedPhotos] = useState<string[]>([]);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [userPrompt, setUserPrompt] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRenderingPhoto, setIsRenderingPhoto] = useState(false);
  const [renderedPhotoUrl, setRenderedPhotoUrl] = useState<string | null>(null);
  const [compareBefore, setCompareBefore] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const viewerRef = useRef<SingleRoom3DViewerHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isProUser = useMemo(() => {
    if (!currentUser) return false;
    if (currentUser.role === 'ADMIN') return true;
    const plan = String(currentUser.plan || '').toUpperCase();
    return plan.includes('PRO') || plan.includes('ENTERPRISE') || plan.includes('COMPANY');
  }, [currentUser]);

  const cost = useMemo(() => estimateRoomDecorCost(config), [config]);

  const handlePhotoUpload = useCallback((files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const fileArr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (fileArr.length === 0) return;
    fileArr.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : null;
        if (res) {
          setUploadedPhotos((prev) => {
            if (prev.length >= 4) return prev;
            return [...prev, res];
          });
        }
      };
      reader.readAsDataURL(file);
    });
  }, []);

  // Support Ctrl+V / Cmd+V pasting screenshots or copied room photos anywhere on /decor!
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const f = items[i].getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        handlePhotoUpload(imageFiles);
        setLeftTab('setup');
        setStatusBanner(`Đã dán ${imageFiles.length} ảnh phòng từ bộ nhớ tạm!`);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handlePhotoUpload]);

  const handleSelectRoomType = (rt: DecorRoomType) => {
    const meta = DECOR_ROOM_TYPES.find((r) => r.id === rt)!;
    setConfig(buildDefaultRoomDecorConfig(rt, meta.defaultW, meta.defaultD, config.height, config.style));
    setSelectedItemId(null);
  };

  const handleSelectStyle = (st: DecorStyle) => {
    const meta = DECOR_STYLES.find((s) => s.id === st)!;
    setConfig((prev) => ({
      ...prev,
      style: st,
      wallColor: meta.wallColor,
      accentWallColor: meta.accentWallColor,
      floorTile: meta.floorTile,
      ceilingStyle: meta.ceilingStyle,
      lightFixtureStyle: meta.lightFixtureStyle,
      bulbType: meta.bulbType,
    }));
  };

  const handleRunAIDecor = async (promptText: string) => {
    setIsAnalyzing(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await analyzeRoomDecorWithAI(uploadedPhotos, config, promptText);
      setConfig(res.nextConfig);
      setStatusBanner(res.summary);
      if (res.errorNotice) setErrorBanner(res.errorNotice);
      setStageTab('3d');
    } catch (e) {
      setErrorBanner(e instanceof Error ? e.message : 'Có lỗi khi phân tích decor phòng.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleGeneratePhotoRender = async () => {
    setIsRenderingPhoto(true);
    setErrorBanner(null);
    try {
      const snap = viewerRef.current?.captureSnapshot() || null;
      const res = await generateRoomDecorPhotoRender(uploadedPhotos[0] || null, snap, config, userPrompt);
      if (res.ok && res.imageUrl) {
        setRenderedPhotoUrl(res.imageUrl);
        setCompareBefore(false);
        setStageTab('photo');
        setStatusBanner('Đã dựng ảnh phối cảnh thực tế từ mô hình decor phòng hiện tại!');
      } else {
        setErrorBanner(res.errorNotice || 'Chưa thể tạo ảnh phối cảnh AI lúc này.');
      }
    } catch (e) {
      setErrorBanner(e instanceof Error ? e.message : 'Lỗi tạo ảnh phối cảnh AI.');
    } finally {
      setIsRenderingPhoto(false);
    }
  };

  const handleAddFurniture = (kind: string) => {
    const meta = DECOR_FURNITURE_CATALOG.find((c) => c.kind === kind);
    if (!meta) return;
    const newItem: DecorFurnitureItem = {
      id: `dec-${kind}-${Date.now()}`,
      kind,
      label: meta.label,
      x: 0,
      z: 0,
      rotY: 0,
      scaleW: 1,
      color: meta.defaultColor,
      priceVnd: meta.priceVnd,
    };
    setConfig((prev) => ({ ...prev, items: [...prev.items, newItem] }));
    setSelectedItemId(newItem.id);
    setStageTab('3d');
  };

  const handleUpdateItem = (id: string, patch: Partial<DecorFurnitureItem>) => {
    setConfig((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
  };

  const handleDeleteItem = (id: string) => {
    setConfig((prev) => ({ ...prev, items: prev.items.filter((it) => it.id !== id) }));
    if (selectedItemId === id) setSelectedItemId(null);
  };

  const sortedCatalog = useMemo(() => {
    return [...DECOR_FURNITURE_CATALOG].sort((a, b) => {
      const aMatch = a.rooms.includes(config.roomType) ? 0 : 1;
      const bMatch = b.rooms.includes(config.roomType) ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [config.roomType]);

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-stone-900 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-stone-200 px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Trang chủ</span>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold text-stone-900 truncate leading-tight">
                Decor Phòng AI 3D
              </h1>
              <p className="text-[10px] text-stone-500 hidden sm:block truncate">
                Nhập kích thước hoặc tải ảnh phòng thật → AI dựng 3D &amp; phối cảnh lại
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenHouseStudio}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Thiết kế Nhà</span>
          </button>
          {!currentUser ? (
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
            >
              Đăng nhập
            </button>
          ) : (
            <span className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
              {currentUser.full_name}
            </span>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1540px] w-full mx-auto p-3 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LEFT SIDEBAR: Setup / Finishes / Furniture */}
        <section className="lg:col-span-4 xl:col-span-4 bg-white rounded-2xl border border-stone-200 shadow-xs flex flex-col overflow-hidden">
          <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-50 p-1 gap-1">
            {[
              { id: 'setup' as const, label: 'Phòng & Ảnh', icon: Camera },
              { id: 'finish' as const, label: 'Tường & Trần', icon: Palette },
              { id: 'furniture' as const, label: 'Đồ nội thất', icon: Sofa },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeftTab(t.id)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    leftTab === t.id
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'text-stone-600 hover:bg-stone-200/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-4 space-y-4 overflow-y-auto max-h-[calc(100vh-145px)]">
            {leftTab === 'setup' && (
              <>
                {/* Room Type */}
                <div>
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block mb-1.5">
                    1. Chọn loại phòng
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {DECOR_ROOM_TYPES.map((rt) => (
                      <button
                        key={rt.id}
                        type="button"
                        onClick={() => handleSelectRoomType(rt.id)}
                        className={`px-2.5 py-2 rounded-xl text-xs font-bold border text-left flex items-center gap-1.5 cursor-pointer transition-all ${
                          config.roomType === rt.id
                            ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                            : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        <span>{rt.emoji}</span>
                        <span className="truncate">{rt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Exact Dimensions */}
                <div>
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block mb-1.5">
                    2. Kích thước phòng (mét)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Chiều rộng', val: config.width, min: 2.2, max: 12, key: 'width' as const },
                      { label: 'Chiều dài', val: config.depth, min: 2.2, max: 14, key: 'depth' as const },
                      { label: 'Chiều cao', val: config.height, min: 2.4, max: 4.5, key: 'height' as const },
                    ].map((dim) => (
                      <label key={dim.key} className="block bg-stone-50 p-2 rounded-xl border border-stone-200">
                        <span className="text-[10px] font-semibold text-stone-500 block">{dim.label}</span>
                        <input
                          type="number"
                          step={0.1}
                          min={dim.min}
                          max={dim.max}
                          value={dim.val}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isNaN(v) && v >= dim.min && v <= dim.max) {
                              setConfig((prev) => ({ ...prev, [dim.key]: Math.round(v * 10) / 10 }));
                            }
                          }}
                          className="w-full mt-0.5 bg-white border border-stone-300 rounded-lg px-2 py-1 text-sm font-bold text-stone-900"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {/* Upload 1 or multiple real room photos */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide">
                      3. Tải 1–4 ảnh chụp phòng thật (tùy chọn)
                    </label>
                    <span className="text-[10px] text-stone-400">{uploadedPhotos.length}/4 ảnh</span>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => handlePhotoUpload(e.target.files)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingPhoto(true);
                    }}
                    onDragLeave={() => setIsDraggingPhoto(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingPhoto(false);
                      handlePhotoUpload(e.dataTransfer.files);
                    }}
                    disabled={uploadedPhotos.length >= 4}
                    className={`w-full py-3 px-3 rounded-xl border-2 border-dashed text-xs font-bold flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-50 transition-colors ${
                      isDraggingPhoto
                        ? 'border-amber-500 bg-amber-100 text-amber-950'
                        : 'border-amber-300 bg-amber-50/50 hover:bg-amber-50 text-amber-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ImagePlus className="w-4 h-4 text-amber-600" />
                      <span>Chọn, kéo thả hoặc bấm Ctrl+V / ⌘V dán ảnh phòng</span>
                    </span>
                    <span className="text-[10px] font-medium text-amber-700/80">
                      Hỗ trợ dán trực tiếp ảnh chụp màn hình hoặc nhiều góc chụp (tối đa 4 ảnh)
                    </span>
                  </button>
                  {uploadedPhotos.length > 0 && (
                    <div className="grid grid-cols-4 gap-2 mt-2">
                      {uploadedPhotos.map((src, idx) => (
                        <div key={idx} className="relative aspect-square rounded-lg overflow-hidden border border-stone-200">
                          <img src={src} alt={`Phòng ${idx + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setUploadedPhotos((prev) => prev.filter((_, i) => i !== idx))}
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Style presets */}
                <div>
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block mb-1.5">
                    4. Phong cách Decor
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {DECOR_STYLES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleSelectStyle(st.id)}
                        className={`p-2 rounded-xl border text-left cursor-pointer transition-all ${
                          config.style === st.id
                            ? 'bg-stone-900 text-white border-stone-900'
                            : 'bg-stone-50 text-stone-800 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        <div className="text-xs font-bold">{st.label}</div>
                        <div className={`text-[10px] mt-0.5 line-clamp-1 ${config.style === st.id ? 'text-stone-300' : 'text-stone-500'}`}>
                          {st.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Prompt & Primary AI Action */}
                <div>
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block mb-1.5">
                    5. Yêu cầu riêng cho AI (tùy chọn)
                  </label>
                  <textarea
                    rows={3}
                    value={userPrompt}
                    onChange={(e) => setUserPrompt(e.target.value)}
                    placeholder="VD: Giữ cửa sổ bên phải, thêm bàn làm việc cạnh cửa sổ, đổi sàn gỗ sồi sáng, tông kem ấm tối giản..."
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => handleRunAIDecor(userPrompt)}
                    className="w-full mt-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
                  >
                    {isAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                    <span>
                      {isAnalyzing
                        ? 'AI đang phân tích & dựng phòng 3D...'
                        : uploadedPhotos.length > 0
                        ? `AI Phân tích ${uploadedPhotos.length} ảnh & Decor 3D`
                        : 'AI Dựng phương án Decor 3D'}
                    </span>
                  </button>
                </div>
              </>
            )}

            {leftTab === 'finish' && (
              <>
                {/* Wall Colors */}
                <div className="space-y-2">
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block">
                    Màu sơn tường chính &amp; Tường nhấn
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2 rounded-xl bg-stone-50 border border-stone-200">
                      <span className="text-[10px] text-stone-500 block mb-1">Tường chính</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={config.wallColor}
                          onChange={(e) => setConfig((p) => ({ ...p, wallColor: e.target.value.toUpperCase() }))}
                          className="w-7 h-6 rounded cursor-pointer"
                        />
                        <span className="text-xs font-mono">{config.wallColor}</span>
                      </div>
                    </div>
                    <div className="p-2 rounded-xl bg-stone-50 border border-stone-200">
                      <span className="text-[10px] text-stone-500 block mb-1">Tường nhấn</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={config.accentWallColor}
                          onChange={(e) => setConfig((p) => ({ ...p, accentWallColor: e.target.value.toUpperCase() }))}
                          className="w-7 h-6 rounded cursor-pointer"
                        />
                        <span className="text-xs font-mono">{config.accentWallColor}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {([
                      ['back', 'Tường sau'],
                      ['left', 'Tường trái'],
                      ['right', 'Tường phải'],
                      ['front', 'Tường trước'],
                    ] as Array<[DecorWallSide, string]>).map(([side, lbl]) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => setConfig((p) => ({ ...p, accentWallSide: side }))}
                        className={`flex-1 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                          config.accentWallSide === side
                            ? 'bg-amber-500 text-white'
                            : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Floor Tile */}
                <div>
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block mb-1.5">
                    Sàn nhà
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      ['wood-oak', 'Sàn gỗ Sồi ấm'],
                      ['marble-white', 'Đá Marble Trắng'],
                      ['marble-grey', 'Đá Marble Xám'],
                      ['ceramic-cream', 'Gạch Kem 60×60'],
                      ['terrazzo', 'Đá mài Terrazzo'],
                    ] as Array<[FloorTileType, string]>).map(([ft, lbl]) => (
                      <button
                        key={ft}
                        type="button"
                        onClick={() => setConfig((p) => ({ ...p, floorTile: ft }))}
                        className={`py-1.5 px-2.5 rounded-xl text-xs font-semibold text-left border cursor-pointer ${
                          config.floorTile === ft
                            ? 'bg-amber-500 text-white border-amber-600'
                            : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Ceiling (4 free + 4 PRO) */}
                <div>
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block mb-1.5">
                    Kiểu trần nhà (chuyển “Vào trong phòng” để xem trần)
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PRO_CEILINGS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          if (c.pro && !isProUser) {
                            setErrorBanner(`Mẫu "${c.label}" thuộc gói PRO — vui lòng đăng nhập hoặc nâng cấp PRO để sử dụng.`);
                            return;
                          }
                          setErrorBanner(null);
                          setConfig((p) => ({ ...p, ceilingStyle: c.id }));
                        }}
                        className={`p-1.5 rounded-xl border text-left flex items-center gap-2 cursor-pointer ${
                          config.ceilingStyle === c.id
                            ? 'bg-amber-500 text-white border-amber-600'
                            : 'bg-stone-50 text-stone-800 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        <img src={c.thumb} alt={c.label} className="w-8 h-6 rounded object-cover shrink-0 bg-stone-200" />
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] font-bold truncate">{c.label}</div>
                          {c.pro && (
                            <span className="inline-block px-1 py-0.2 rounded bg-amber-300 text-stone-950 text-[8px] font-extrabold">
                              👑 PRO
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Lighting */}
                <div className="space-y-2 pt-2 border-t border-stone-200">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide flex items-center gap-1">
                      <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                      Đèn trang trí trần
                    </label>
                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, lightsOn: !p.lightsOn }))}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                        config.lightsOn ? 'bg-amber-500 text-white' : 'bg-stone-200 text-stone-700'
                      }`}
                    >
                      {config.lightsOn ? '💡 Đang bật' : 'Đang tắt'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      ['modern-ring', 'Vòng LED hiện đại'],
                      ['chandelier', 'Đèn chùm đồng'],
                      ['pendant', 'Đèn thả 3 bóng'],
                      ['recessed', 'Đèn LED âm trần'],
                    ] as Array<[LightFixtureStyle, string]>).map(([lt, lbl]) => (
                      <button
                        key={lt}
                        type="button"
                        onClick={() => setConfig((p) => ({ ...p, lightFixtureStyle: lt }))}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          config.lightFixtureStyle === lt
                            ? 'bg-stone-900 text-white'
                            : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {([
                      ['warm-3000k', '3000K Ấm'],
                      ['neutral-4000k', '4000K'],
                      ['cool-6500k', '6500K'],
                      ['rgb-mood', 'Chill'],
                    ] as Array<[BulbType, string]>).map(([bt, lbl]) => (
                      <button
                        key={bt}
                        type="button"
                        onClick={() => setConfig((p) => ({ ...p, bulbType: bt }))}
                        className={`py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                          config.bulbType === bt
                            ? 'bg-amber-500 text-white'
                            : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {leftTab === 'furniture' && (
              <>
                <div>
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block mb-1.5">
                    Bấm để thêm vào phòng 3D (sau đó kéo thả trực tiếp trên sàn)
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {sortedCatalog.map((item) => (
                      <button
                        key={item.kind}
                        type="button"
                        onClick={() => handleAddFurniture(item.kind)}
                        className="p-2 rounded-xl border border-stone-200 bg-stone-50 hover:bg-amber-50 hover:border-amber-300 text-left flex items-center justify-between gap-1.5 cursor-pointer transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-stone-800 truncate">
                            {item.emoji} {item.label}
                          </div>
                          <div className="text-[10px] text-stone-500">{formatVnd(item.priceVnd)}</div>
                        </div>
                        <Plus className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-stone-200">
                  <label className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block mb-1.5">
                    Đồ đang có trong phòng ({config.items.length})
                  </label>
                  <div className="space-y-1">
                    {config.items.map((it) => (
                      <div
                        key={it.id}
                        onClick={() => setSelectedItemId(it.id)}
                        className={`px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer text-xs ${
                          selectedItemId === it.id
                            ? 'bg-amber-50 border-amber-400 text-amber-950 font-bold'
                            : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        <span className="truncate">{it.label}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteItem(it.id);
                          }}
                          className="text-stone-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>

        {/* RIGHT STAGE: 3D Viewer + Photorealistic AI Render + Quick Chat + Cost Summary */}
        <section className="lg:col-span-8 xl:col-span-8 flex flex-col gap-3">
          {/* Action Toolbar */}
          <div className="bg-white rounded-2xl border border-stone-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStageTab('3d')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  stageTab === '3d' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                🧊 Mô hình 3D tương tác
              </button>
              <button
                type="button"
                onClick={() => setStageTab('photo')}
                disabled={!renderedPhotoUrl && !isRenderingPhoto}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                  stageTab === 'photo' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                📸 Ảnh phối cảnh thật AI
              </button>
            </div>

            <button
              type="button"
              disabled={isRenderingPhoto}
              onClick={handleGeneratePhotoRender}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-60"
            >
              {isRenderingPhoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>{isRenderingPhoto ? 'Đang dựng ảnh thật...' : 'Tạo ảnh phối cảnh thật AI'}</span>
            </button>
          </div>

          {statusBanner && (
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
              <span>✨ {statusBanner}</span>
              <button type="button" onClick={() => setStatusBanner(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {errorBanner && (
            <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-semibold flex items-center justify-between gap-2">
              <span>⚠️ {errorBanner}</span>
              <button type="button" onClick={() => setErrorBanner(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Main Stage Viewport */}
          <div className="flex-1 min-h-[440px] sm:min-h-[540px]">
            {stageTab === '3d' ? (
              <SingleRoom3DViewer
                ref={viewerRef}
                config={config}
                selectedItemId={selectedItemId}
                onSelectItem={setSelectedItemId}
                onUpdateItem={handleUpdateItem}
                onDeleteItem={handleDeleteItem}
              />
            ) : (
              <div className="relative w-full h-full min-h-[440px] sm:min-h-[540px] rounded-2xl overflow-hidden bg-stone-900 border border-stone-200 flex items-center justify-center">
                {renderedPhotoUrl ? (
                  <>
                    <img
                      src={compareBefore && uploadedPhotos[0] ? uploadedPhotos[0] : renderedPhotoUrl}
                      alt="Phối cảnh decor phòng AI"
                      className="w-full h-full object-contain max-h-[600px]"
                    />
                    <div className="absolute top-3 right-3 flex items-center gap-2">
                      {uploadedPhotos[0] && (
                        <button
                          type="button"
                          onClick={() => setCompareBefore((v) => !v)}
                          className="px-3 py-1.5 rounded-xl bg-stone-900/80 hover:bg-stone-900 text-white text-xs font-bold border border-white/20 cursor-pointer"
                        >
                          {compareBefore ? 'Xem ảnh Sau Decor' : 'Xem ảnh Hiện trạng gốc'}
                        </button>
                      )}
                      <a
                        href={renderedPhotoUrl}
                        download={`decor-${config.roomType}.jpg`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Tải ảnh
                      </a>
                    </div>
                  </>
                ) : (
                  <p className="text-stone-400 text-sm">Bấm &quot;Tạo ảnh phối cảnh thật AI&quot; để dựng ảnh thực tế.</p>
                )}
              </div>
            )}
          </div>

          {/* Quick AI Chat Refinement Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatInput.trim() || isAnalyzing) return;
              const q = chatInput.trim();
              setChatInput('');
              handleRunAIDecor(q);
            }}
            className="bg-white rounded-2xl border border-stone-200 p-2 flex items-center gap-2 shadow-2xs"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder='Nhắn AI chỉnh nhanh phòng 3D (VD: "đổi phong cách Japandi, sàn gỗ sồi, thêm bàn làm việc")...'
              className="flex-1 px-3 py-1.5 text-xs text-stone-900 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isAnalyzing || !chatInput.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Sửa 3D</span>
            </button>
          </form>

          {/* Instant Interior Cost Estimate Strip */}
          <div className="bg-white rounded-2xl border border-stone-200 p-3.5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <span className="text-xs font-extrabold text-stone-900">
                💰 Dự toán chi phí Decor sơ bộ ({cost.floorAreaM2}m² sàn · {cost.wallAreaM2}m² tường)
              </span>
              <span className="text-sm font-black text-amber-700">{formatVnd(cost.totalVnd)}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2 rounded-xl bg-stone-50 border border-stone-100">
                <div className="text-stone-500">Sơn &amp; Tường</div>
                <div className="font-bold text-stone-900 mt-0.5">{formatVnd(cost.paintAndWallpaperVnd)}</div>
              </div>
              <div className="p-2 rounded-xl bg-stone-50 border border-stone-100">
                <div className="text-stone-500">Sàn nhà</div>
                <div className="font-bold text-stone-900 mt-0.5">{formatVnd(cost.flooringVnd)}</div>
              </div>
              <div className="p-2 rounded-xl bg-stone-50 border border-stone-100">
                <div className="text-stone-500">Trần &amp; Đèn</div>
                <div className="font-bold text-stone-900 mt-0.5">{formatVnd(cost.ceilingAndLightVnd)}</div>
              </div>
              <div className="p-2 rounded-xl bg-stone-50 border border-stone-100">
                <div className="text-stone-500">Đồ nội thất ({config.items.length} món)</div>
                <div className="font-bold text-stone-900 mt-0.5">{formatVnd(cost.furnitureVnd)}</div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
