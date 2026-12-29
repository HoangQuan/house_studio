import React, { useEffect, useMemo, useState } from 'react';
import { Check, Cpu, Layers, Sparkles, Compass, Ruler } from 'lucide-react';
import { HouseConfig } from '../types/house';

interface AIDesigningOverlayProps {
  visible: boolean;
  config: HouseConfig;
}

interface DesigningStage {
  id: string;
  label: string;
  detail: string;
}

const STYLE_LABELS: Record<string, string> = {
  modern: 'Hiện đại',
  japanese: 'Nhật Bản',
  neoclassical: 'Tân cổ điển',
  tropical: 'Nhiệt đới',
};

const ROOF_LABELS: Record<string, string> = {
  flat: 'Mái bằng',
  japanese: 'Mái Nhật',
  thai: 'Mái Thái',
  'half-terrace': 'Mái lửng sân phơi',
  'tum-terrace': 'Tầng tum + Sân thượng',
};

export const AIDesigningOverlay: React.FC<AIDesigningOverlayProps> = ({ visible, config }) => {
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [progress, setProgress] = useState(8);
  const [elapsedSec, setElapsedSec] = useState(0);

  const stages = useMemo<DesigningStage[]>(
    () => [
      {
        id: 'analyze',
        label: `Phân tích lô đất ${config.landWidth}×${config.landDepth}m & yêu cầu`,
        detail: 'Đọc kích thước ranh đất, khoảng lùi sân, hướng sáng và công năng mong muốn',
      },
      {
        id: 'layout',
        label: `Quy hoạch mặt bằng ${config.floors} tầng · ${config.bedrooms} PN · ${config.bathrooms} WC`,
        detail: 'Tối ưu vị trí cầu thang, trục hành lang ≥ 0,9m và phân bổ phòng thông thoáng',
      },
      {
        id: 'structure',
        label: `Dựng khối kiến trúc 3D (${STYLE_LABELS[config.style] || 'Hiện đại'} · ${ROOF_LABELS[config.roofType] || 'Mái bằng'})`,
        detail: 'Thiết kế mặt tiền, ban công, hệ cửa đón gió và kết cấu mái chuẩn tỷ lệ',
      },
      {
        id: 'interior',
        label: 'Bố trí nội thất & kiểm định kỹ thuật tự động',
        detail: 'Kiểm tra giao thông, độ mở cửa, thông gió WC và đặt nội thất khớp từng phòng',
      },
      {
        id: 'polish',
        label: 'Hoàn thiện mô hình 3D tương tác & bảng dự toán',
        detail: 'Đồng bộ 2D, 3D mặt cắt, ánh sáng và chuẩn bị mở không gian thiết kế cho bạn',
      },
    ],
    [config.landWidth, config.landDepth, config.floors, config.bedrooms, config.bathrooms, config.style, config.roofType]
  );

  useEffect(() => {
    if (!visible) {
      setActiveStageIdx(0);
      setProgress(8);
      setElapsedSec(0);
      return;
    }

    const startTime = Date.now();
    const tick = window.setInterval(() => {
      const sec = (Date.now() - startTime) / 1000;
      setElapsedSec(Math.floor(sec));

      // Smooth asymptotic progress up to 95% so it always feels fluid and responsive
      const nextProgress = Math.min(95, Math.round(10 + 85 * (1 - Math.exp(-sec / 5.2))));
      setProgress(nextProgress);

      // Advance architectural stages smoothly over time
      const idx =
        sec < 1.8 ? 0 : sec < 4.0 ? 1 : sec < 6.8 ? 2 : sec < 10.5 ? 3 : 4;
      setActiveStageIdx(idx);
    }, 180);

    return () => window.clearInterval(tick);
  }, [visible]);

  if (!visible) return null;

  const landArea = Math.round(config.landWidth * config.landDepth * 10) / 10;
  const promptPreview = (config.userNotes || '').trim();

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Kiến trúc sư AI đang thiết kế mô hình 3D"
      className="fixed inset-0 z-[70] bg-stone-950/88 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      {/* Animated Architectural Blueprint Grid Background */}
      <div className="pointer-events-none fixed inset-0 ai-blueprint-bg opacity-80" />
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 35%, rgba(245, 158, 11, 0.16) 0%, rgba(14, 165, 233, 0.08) 38%, rgba(12, 10, 9, 0.92) 78%)',
        }}
      />

      {/* Main Studio Hologram Card */}
      <div className="ai-overlay-enter relative w-full max-w-2xl rounded-3xl border border-amber-400/25 bg-stone-950/90 shadow-[0_24px_90px_-12px_rgba(0,0,0,0.85),0_0_45px_-10px_rgba(245,158,11,0.22)] overflow-hidden my-auto">
        {/* Top Glowing Accent Bar */}
        <div className="h-1 w-full bg-gradient-to-r from-sky-400 via-amber-400 to-emerald-400" />

        {/* Header Row */}
        <div className="px-5 sm:px-7 pt-5 pb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[11px] font-bold tracking-wide">
            <Cpu className="w-3.5 h-3.5 animate-pulse" />
            <span>KIẾN TRÚC SƯ AI ĐANG THIẾT KẾ</span>
            {/* Live Equalizer Bars */}
            <span className="inline-flex items-end gap-0.5 h-3 ml-1">
              <span className="w-0.5 h-full bg-amber-300 rounded-full ai-eq-bar" style={{ animationDelay: '0ms' }} />
              <span className="w-0.5 h-full bg-sky-300 rounded-full ai-eq-bar" style={{ animationDelay: '180ms' }} />
              <span className="w-0.5 h-full bg-amber-300 rounded-full ai-eq-bar" style={{ animationDelay: '340ms' }} />
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-mono text-stone-400">
            <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-stone-300">
              {config.landWidth}×{config.landDepth}m ({landArea}m²)
            </span>
            <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-amber-300 tabular-nums">
              {progress}% · {elapsedSec}s
            </span>
          </div>
        </div>

        {/* Centerpiece: Live Holographic Isometric Blueprint-to-3D Stage */}
        <div className="relative px-4 sm:px-7 pt-1 pb-2 flex flex-col items-center">
          <div className="relative w-full max-w-[440px] aspect-[400/270] flex items-center justify-center">
            {/* Floating Telemetry HUD Pills */}
            <div className="ai-float-hud hidden sm:flex items-center gap-1.5 absolute top-2 left-0 z-10 px-2.5 py-1 rounded-xl bg-stone-900/90 border border-sky-400/30 text-[10px] font-semibold text-sky-200 shadow-lg backdrop-blur-xs">
              <Ruler className="w-3 h-3 text-sky-400" />
              <span>
                Lô đất {config.landWidth}m × {config.landDepth}m
              </span>
            </div>

            <div className="ai-float-hud-delayed hidden sm:flex items-center gap-1.5 absolute top-5 right-0 z-10 px-2.5 py-1 rounded-xl bg-stone-900/90 border border-amber-400/30 text-[10px] font-semibold text-amber-200 shadow-lg backdrop-blur-xs">
              <Layers className="w-3 h-3 text-amber-400" />
              <span>
                {config.floors} tầng · {config.bedrooms} PN · {config.bathrooms} WC
              </span>
            </div>

            <div className="ai-float-hud hidden sm:flex items-center gap-1.5 absolute bottom-3 right-1 z-10 px-2.5 py-1 rounded-xl bg-stone-900/90 border border-emerald-400/30 text-[10px] font-semibold text-emerald-200 shadow-lg backdrop-blur-xs">
              <Compass className="w-3 h-3 text-emerald-400" />
              <span>{STYLE_LABELS[config.style] || 'Hiện đại'}</span>
            </div>

            {/* Isometric 3D Architectural Hologram SVG */}
            <svg
              viewBox="0 0 400 280"
              className="w-full h-full overflow-visible drop-shadow-[0_0_24px_rgba(245,158,11,0.18)]"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient id="aiFloorGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.22" />
                  <stop offset="50%" stopColor="#f59e0b" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.16" />
                </linearGradient>
                <linearGradient id="aiWallLeft" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#fef3c7" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#d97706" stopOpacity="0.14" />
                </linearGradient>
                <linearGradient id="aiWallRight" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.12" />
                </linearGradient>
                <linearGradient id="aiRoofGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.58" />
                  <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.22" />
                </linearGradient>
                <linearGradient id="aiLaserGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
                  <stop offset="25%" stopColor="#38bdf8" stopOpacity="0.85" />
                  <stop offset="50%" stopColor="#fef08a" stopOpacity="1" />
                  <stop offset="75%" stopColor="#f59e0b" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="aiWindowGold" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#fef08a" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.65" />
                </linearGradient>
                <filter id="aiSoftGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* Outer CAD Compass & Neural Orbit Rings */}
              <g className="ai-orbit-slow" opacity="0.45">
                <circle
                  cx="200"
                  cy="150"
                  r="116"
                  stroke="#38bdf8"
                  strokeWidth="1"
                  strokeDasharray="4 8"
                />
                <circle cx="200" cy="34" r="3" fill="#38bdf8" />
                <circle cx="316" cy="150" r="2.5" fill="#fbbf24" />
                <circle cx="84" cy="150" r="2.5" fill="#34d399" />
              </g>
              <g className="ai-orbit-reverse" opacity="0.55">
                <circle
                  cx="200"
                  cy="150"
                  r="94"
                  stroke="#f59e0b"
                  strokeWidth="1.2"
                  strokeDasharray="24 14 4 14"
                />
                <circle cx="200" cy="56" r="3.2" fill="#fbbf24" filter="url(#aiSoftGlow)" />
                <circle cx="200" cy="244" r="2.6" fill="#38bdf8" />
              </g>

              {/* Isometric Land Lot Base Pad + Coordinate Grid */}
              <g>
                <polygon
                  points="200,124 318,182 200,242 82,182"
                  fill="url(#aiFloorGrad)"
                  stroke="#38bdf8"
                  strokeWidth="1.4"
                  className="ai-draw-stroke"
                />
                {/* Isometric subtle grid lines on land pad */}
                <path
                  d="M141,153 L259,212 M170,138 L288,197 M112,168 L230,227 M259,153 L141,212 M230,138 L112,197 M288,168 L170,227"
                  stroke="#38bdf8"
                  strokeOpacity="0.24"
                  strokeWidth="0.8"
                />
                {/* Dimension callout ticks */}
                <path
                  d="M74,187 L192,247 M208,247 L326,187"
                  stroke="#fbbf24"
                  strokeOpacity="0.65"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <text
                  x="118"
                  y="233"
                  fill="#fde68a"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="monospace"
                >
                  {config.landWidth}m
                </text>
                <text
                  x="266"
                  y="233"
                  fill="#7dd3fc"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="monospace"
                >
                  {config.landDepth}m
                </text>
              </g>

              {/* Stylized Minimalist Glowing Courtyard Trees */}
              <g opacity="0.85">
                <line x1="114" y1="184" x2="114" y2="170" stroke="#a8a29e" strokeWidth="1.8" />
                <circle cx="114" cy="164" r="8.5" fill="#10b981" fillOpacity="0.35" stroke="#34d399" strokeWidth="1.2" />
                <line x1="286" y1="176" x2="286" y2="164" stroke="#a8a29e" strokeWidth="1.6" />
                <circle cx="286" cy="159" r="7" fill="#10b981" fillOpacity="0.35" stroke="#34d399" strokeWidth="1.2" />
              </g>

              {/* LAYER 1: Ground Floor Isometric Core + Interior Room Partitions */}
              <g className="ai-iso-floor-1">
                {/* Ground slab */}
                <polygon
                  points="200,140 276,178 200,216 124,178"
                  fill="#0f172a"
                  fillOpacity="0.55"
                  stroke="#fbbf24"
                  strokeWidth="1.3"
                />
                {/* Interior floorplan partition glow */}
                <path
                  d="M162,159 L238,197 M238,159 L162,197"
                  stroke="#38bdf8"
                  strokeOpacity="0.6"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {/* Left front facade wall */}
                <polygon
                  points="124,178 200,216 200,174 124,136"
                  fill="url(#aiWallLeft)"
                  stroke="#fbbf24"
                  strokeWidth="1.5"
                />
                {/* Right side wall */}
                <polygon
                  points="200,216 276,178 276,136 200,174"
                  fill="url(#aiWallRight)"
                  stroke="#38bdf8"
                  strokeWidth="1.5"
                />
                {/* Main entrance door (glowing glass) */}
                <polygon
                  points="152,192 174,203 174,176 152,165"
                  fill="url(#aiWindowGold)"
                  stroke="#fef08a"
                  strokeWidth="1.2"
                  className="ai-win-glow"
                />
                {/* Ground side window */}
                <polygon
                  points="218,197 254,179 254,161 218,179"
                  fill="#38bdf8"
                  fillOpacity="0.45"
                  stroke="#bae6fd"
                  strokeWidth="1.1"
                  className="ai-win-glow"
                />
              </g>

              {/* LAYER 2: Upper Floor + Cantilevered Balcony */}
              <g className="ai-iso-floor-2">
                {/* Floor 2 slab + balcony overhang */}
                <polygon
                  points="200,98 278,136 200,176 116,134"
                  fill="#1e293b"
                  fillOpacity="0.65"
                  stroke="#fbbf24"
                  strokeWidth="1.4"
                />
                {/* Upper left facade */}
                <polygon
                  points="124,136 200,174 200,130 124,92"
                  fill="url(#aiWallLeft)"
                  stroke="#fbbf24"
                  strokeWidth="1.5"
                />
                {/* Upper right wall */}
                <polygon
                  points="200,174 276,136 276,92 200,130"
                  fill="url(#aiWallRight)"
                  stroke="#38bdf8"
                  strokeWidth="1.5"
                />
                {/* Balcony glass railing */}
                <polygon
                  points="116,134 196,174 196,162 116,122"
                  fill="#38bdf8"
                  fillOpacity="0.22"
                  stroke="#7dd3fc"
                  strokeWidth="1.2"
                />
                {/* Glowing upper panoramic windows */}
                <polygon
                  points="138,133 186,157 186,133 138,109"
                  fill="url(#aiWindowGold)"
                  stroke="#fef08a"
                  strokeWidth="1.2"
                  className="ai-win-glow"
                />
                <polygon
                  points="216,154 256,134 256,114 216,134"
                  fill="url(#aiWindowGold)"
                  stroke="#fef08a"
                  strokeWidth="1.1"
                  className="ai-win-glow"
                />
              </g>

              {/* LAYER 3: Architectural Roof Assembly */}
              <g className="ai-iso-roof">
                {config.roofType === 'thai' || config.roofType === 'japanese' ? (
                  <>
                    {/* Sloped pyramidal / gable architectural roof */}
                    <polygon
                      points="200,52 284,94 200,134 116,94"
                      fill="url(#aiRoofGrad)"
                      stroke="#fef08a"
                      strokeWidth="1.6"
                      filter="url(#aiSoftGlow)"
                    />
                    <polygon
                      points="200,52 116,94 200,134"
                      fill="#fbbf24"
                      fillOpacity="0.28"
                      stroke="#fde68a"
                      strokeWidth="1.4"
                    />
                    <line x1="200" y1="52" x2="200" y2="134" stroke="#fef08a" strokeWidth="1.3" />
                  </>
                ) : (
                  <>
                    {/* Modern floating canopy / terrace roof */}
                    <polygon
                      points="200,56 284,96 200,136 116,96"
                      fill="url(#aiRoofGrad)"
                      stroke="#fef08a"
                      strokeWidth="1.6"
                      filter="url(#aiSoftGlow)"
                    />
                    {/* Skylight / Tum penthouse accent */}
                    <polygon
                      points="200,72 240,92 200,112 160,92"
                      fill="#38bdf8"
                      fillOpacity="0.32"
                      stroke="#7dd3fc"
                      strokeWidth="1.3"
                    />
                  </>
                )}
              </g>

              {/* Holographic Laser Scan Plane Sweeping Through Building */}
              <g className="ai-laser-beam">
                <rect
                  x="72"
                  y="144"
                  width="256"
                  height="3.5"
                  rx="2"
                  fill="url(#aiLaserGrad)"
                  filter="url(#aiSoftGlow)"
                />
                <rect
                  x="92"
                  y="147"
                  width="216"
                  height="16"
                  fill="url(#aiLaserGrad)"
                  opacity="0.16"
                />
              </g>

              {/* Rising AI Golden & Cyan Particle Sparks */}
              <g>
                <circle cx="135" cy="145" r="2.2" fill="#fde047" className="ai-spark" style={{ animationDelay: '0s' }} />
                <circle cx="262" cy="135" r="2" fill="#38bdf8" className="ai-spark" style={{ animationDelay: '0.7s' }} />
                <circle cx="195" cy="95" r="2.4" fill="#fbbf24" className="ai-spark" style={{ animationDelay: '1.3s' }} />
                <circle cx="235" cy="170" r="1.8" fill="#34d399" className="ai-spark" style={{ animationDelay: '1.9s' }} />
                <circle cx="160" cy="175" r="2" fill="#7dd3fc" className="ai-spark" style={{ animationDelay: '2.4s' }} />
              </g>
            </svg>
          </div>

          {/* Animated Smooth Progress Bar */}
          <div className="w-full max-w-lg space-y-1.5 mt-1">
            <div className="relative h-2 w-full rounded-full bg-stone-800/90 overflow-hidden border border-white/10">
              <div
                className="ai-progress-sheen relative h-full rounded-full bg-gradient-to-r from-sky-400 via-amber-400 to-emerald-400 transition-all duration-300 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-stone-400">
              <span className="font-semibold text-amber-300 flex items-center gap-1.5 truncate">
                <Sparkles className="w-3.5 h-3.5 shrink-0 animate-spin" style={{ animationDuration: '3.5s' }} />
                <span className="truncate">{stages[activeStageIdx]?.label}</span>
              </span>
              <span className="font-mono text-stone-300 shrink-0 ml-2">{progress}%</span>
            </div>
          </div>
        </div>

        {/* Live Architectural Pipeline Checklist */}
        <div className="px-5 sm:px-7 py-3.5 bg-white/[0.03] border-t border-white/10 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {stages.map((st, idx) => {
              const isDone = idx < activeStageIdx;
              const isActive = idx === activeStageIdx;
              return (
                <div
                  key={st.id}
                  className={`flex items-start gap-2 px-2.5 py-2 rounded-xl border transition-all duration-300 ${
                    isActive
                      ? 'bg-amber-400/12 border-amber-400/40 text-white shadow-[0_0_20px_-8px_rgba(251,191,36,0.6)]'
                      : isDone
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                      : 'bg-white/[0.02] border-white/5 text-stone-500'
                  } ${idx === stages.length - 1 ? 'sm:col-span-2' : ''}`}
                >
                  <div
                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                      isDone
                        ? 'bg-emerald-500 text-stone-950'
                        : isActive
                        ? 'bg-amber-400 text-stone-950 animate-pulse'
                        : 'bg-stone-800 text-stone-500 border border-stone-700'
                    }`}
                  >
                    {isDone ? (
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    ) : (
                      <span className="text-[9px] font-extrabold">{idx + 1}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div
                      className={`text-[11px] leading-snug ${
                        isActive ? 'font-bold text-amber-100' : isDone ? 'font-semibold text-emerald-200' : 'font-medium text-stone-400'
                      }`}
                    >
                      {st.label}
                    </div>
                    {isActive && (
                      <div className="text-[10px] text-stone-300/90 mt-0.5 leading-snug">
                        {st.detail}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Prompt Echo Pill */}
          {promptPreview && (
            <div className="pt-1 flex items-center gap-2 text-[11px] text-stone-400">
              <span className="px-2 py-0.5 rounded-md bg-white/10 text-stone-200 font-semibold text-[10px] shrink-0">
                Yêu cầu của bạn
              </span>
              <span className="truncate italic text-stone-300">&ldquo;{promptPreview}&rdquo;</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
