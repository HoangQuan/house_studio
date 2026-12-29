import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FilePlus2,
  HardHat,
  Image as ImageIcon,
  Loader2,
  Phone,
  Wallet,
  X,
} from 'lucide-react';
import {
  ClientProjectProgress,
  CONTRACT_TYPE_LABELS,
  fetchClientProgressByToken,
  formatDateVN,
  formatVnd,
  formatVndHumanWords,
  getTxCategoryLabel,
  PHASE_LABELS,
  PROJECT_STATUS_LABELS,
  resolveCompanyImageUrl,
} from '../services/companyApi';

interface ClientProgressPageProps {
  shareToken: string;
  onBackHome: () => void;
  onOpenDesign3D: (designId: string) => void;
}

export const ClientProgressPage: React.FC<ClientProgressPageProps> = ({
  shareToken,
  onBackHome,
  onOpenDesign3D,
}) => {
  const [data, setData] = useState<ClientProjectProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchClientProgressByToken(shareToken)
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'Không tải được tiến độ công trình.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [shareToken]);

  const handleOpenDesign = () => {
    if (!data) return;
    const raw = (data.design_url || '').trim();
    if (raw) {
      if (raw.startsWith('/design/')) {
        onOpenDesign3D(raw.replace(/^\/design\//, ''));
      } else {
        window.open(raw, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    if (data.design_id) onOpenDesign3D(data.design_id);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-6 text-stone-600 text-sm font-bold gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
        Đang tải tiến độ ngôi nhà của bạn...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl max-w-md w-full p-7 shadow-lg border border-stone-200 text-center space-y-4">
          <HardHat className="w-12 h-12 mx-auto text-stone-300" />
          <h1 className="text-lg font-extrabold text-stone-900">Không tìm thấy hồ sơ tiến độ</h1>
          <p className="text-sm text-stone-600">{error || 'Đường dẫn có thể đã thay đổi hoặc không còn hiệu lực.'}</p>
          <button
            type="button"
            onClick={onBackHome}
            className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-bold cursor-pointer"
          >
            ← Về Trang chủ Ngôi Nhà Số
          </button>
        </div>
      </div>
    );
  }

  const stInfo = PROJECT_STATUS_LABELS[data.status] || PROJECT_STATUS_LABELS.in_progress;
  const ctInfo = CONTRACT_TYPE_LABELS[data.contract_type] || CONTRACT_TYPE_LABELS.turnkey;

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-stone-900 flex flex-col">
      {/* Top Clean Header */}
      <header className="sticky top-0 z-30 bg-stone-900 text-white border-b border-stone-800">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Ngôi Nhà Số
            </button>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold truncate">
                Theo dõi tiến độ thi công
              </div>
              <div className="text-[11px] text-amber-300 truncate">
                Đơn vị thi công: {data.company_name}
              </div>
            </div>
          </div>

          {(data.design_url || data.design_id) && (
            <button
              type="button"
              onClick={handleOpenDesign}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-extrabold cursor-pointer shrink-0"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Xem bản thiết kế</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 space-y-5">
        {/* Hero Project Overview Card */}
        <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-lg bg-stone-900 text-amber-300 font-mono text-xs font-bold">
                  {data.code}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${stInfo.badgeClass}`}>
                  {stInfo.label}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-stone-100 text-stone-700">
                  {ctInfo.icon} {ctInfo.label} · {data.floors} tầng
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-stone-900">{data.name}</h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-stone-600">
                <span>
                  📅 Khởi công: <strong>{formatDateVN(data.start_date)}</strong> → Dự kiến hoàn thiện:{' '}
                  <strong>{formatDateVN(data.expected_end_date)}</strong>
                </span>
                {data.site_address && <span>📍 {data.site_address}</span>}
              </div>
            </div>

            {data.site_manager_name && (
              <div className="rounded-2xl bg-stone-50 border border-stone-200 px-4 py-2.5 text-xs space-y-0.5 shrink-0">
                <div className="text-stone-500">Kỹ sư phụ trách công trình</div>
                <div className="font-extrabold text-stone-900 text-sm">{data.site_manager_name}</div>
                {data.site_manager_phone && (
                  <a
                    href={`tel:${data.site_manager_phone}`}
                    className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {data.site_manager_phone}
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Big Progress Bar */}
          <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-bold text-stone-800">
                Tiến độ hoàn thiện ngôi nhà:{' '}
                <strong className="text-emerald-700 text-lg font-extrabold">{data.progress_percent}%</strong>
              </span>
              <span className="text-xs font-bold text-emerald-900">
                Đã hoàn thành {data.milestones_completed}/{data.milestones_total} hạng mục chính
              </span>
            </div>
            <div className="h-3.5 rounded-full bg-white border border-emerald-200 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-500"
                style={{ width: `${Math.min(100, data.progress_percent)}%` }}
              />
            </div>
          </div>

          {/* Homeowner Payment Summary (STRICTLY customer-side only — zero contractor costs!) */}
          {data.contract_value > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4">
                <div className="text-xs font-bold text-stone-500">TỔNG GIÁ TRỊ HỢP ĐỒNG</div>
                <div className="text-lg sm:text-xl font-extrabold text-stone-900 mt-1 tabular-nums">
                  {formatVnd(data.adjusted_contract_value)}
                </div>
                <div className="text-[11px] text-stone-500 mt-0.5">
                  {data.approved_variation_net !== 0
                    ? `Gốc ${formatVndHumanWords(data.contract_value)} (${
                        data.approved_variation_net > 0 ? '+' : ''
                      }${formatVndHumanWords(data.approved_variation_net)} phát sinh)`
                    : formatVndHumanWords(data.contract_value)}
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4">
                <div className="text-xs font-bold text-emerald-800">ĐÃ THANH TOÁN</div>
                <div className="text-lg sm:text-xl font-extrabold text-emerald-950 mt-1 tabular-nums">
                  {formatVnd(data.total_customer_paid)}
                </div>
                <div className="text-[11px] text-emerald-700 mt-0.5">
                  {formatVndHumanWords(data.total_customer_paid)}
                </div>
              </div>
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4">
                <div className="text-xs font-bold text-amber-900">CÒN LẠI THEO TIẾN ĐỘ</div>
                <div className="text-lg sm:text-xl font-extrabold text-amber-950 mt-1 tabular-nums">
                  {formatVnd(data.customer_remaining)}
                </div>
                <div className="text-[11px] text-amber-800 mt-0.5">
                  {formatVndHumanWords(data.customer_remaining)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Section 1: Lịch trình các mốc & Ảnh hiện trường */}
        <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4">
          <h2 className="text-base sm:text-lg font-extrabold text-stone-900 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-amber-600" />
            Tiến độ từng hạng mục &amp; Ảnh hiện trường
          </h2>

          <div className="relative pl-6 sm:pl-8 space-y-3.5 before:content-[''] before:absolute before:left-[11px] sm:before:left-[15px] before:top-3 before:bottom-3 before:w-1 before:rounded-full before:bg-stone-200">
            {data.milestones.map((m, idx) => {
              const phaseInfo = PHASE_LABELS[m.phase] || PHASE_LABELS.structure;
              const isDone = m.status === 'completed';
              return (
                <div
                  key={m.id}
                  className={`relative rounded-2xl border-2 p-4 space-y-2 ${
                    isDone
                      ? 'bg-emerald-50/45 border-emerald-200'
                      : m.is_delayed
                      ? 'bg-amber-50/50 border-amber-300'
                      : 'bg-white border-stone-200'
                  }`}
                >
                  <div
                    className={`absolute -left-[25px] sm:-left-[31px] top-5 w-6 h-6 rounded-full border-2 flex items-center justify-center text-[10px] font-extrabold ${
                      isDone
                        ? 'bg-emerald-500 border-emerald-600 text-white'
                        : 'bg-white border-stone-400 text-stone-600'
                    }`}
                  >
                    {isDone ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : idx + 1}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${phaseInfo.color}`}>
                      {phaseInfo.label}
                    </span>
                    {isDone && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white">
                        ✓ Đã hoàn thành
                      </span>
                    )}
                    {m.payment_trigger_percent ? (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          m.payment_status === 'paid'
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                            : m.payment_status === 'partial'
                            ? 'bg-orange-100 text-orange-950 border-orange-300'
                            : 'bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        {m.payment_status === 'paid'
                          ? `💰 Đợt thanh toán ${m.payment_trigger_percent}% · Đã thanh toán đủ`
                          : m.payment_status === 'partial'
                          ? `⚠️ Đợt ${m.payment_trigger_percent}% · Đã đóng ${formatVnd(m.collected_amount)} (Còn thiếu ${formatVnd(m.remaining_payment_amount)})`
                          : `💰 Đợt thanh toán ${m.payment_trigger_percent}%`}
                      </span>
                    ) : null}
                  </div>

                  <div className="text-sm sm:text-base font-extrabold text-stone-900">{m.title}</div>
                  {m.description && <p className="text-xs text-stone-600">{m.description}</p>}

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1 text-stone-600">
                      <Clock className="w-3.5 h-3.5" />
                      Dự kiến: <strong className="text-stone-900">{formatDateVN(m.planned_date)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Thực tế: <strong>{m.actual_date ? formatDateVN(m.actual_date) : 'Đang triển khai'}</strong>
                    </span>
                  </div>

                  {m.evidence_photos && m.evidence_photos.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {m.evidence_photos.map((url, pIdx) => {
                        const full = resolveCompanyImageUrl(url);
                        return (
                          <button
                            key={pIdx}
                            type="button"
                            onClick={() => setLightboxUrl(full)}
                            className="w-20 h-20 rounded-xl overflow-hidden border-2 border-stone-200 hover:border-amber-400 cursor-pointer"
                          >
                            <img src={full} alt={`Ảnh công trình ${m.title}`} className="w-full h-full object-cover" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 2: Phát sinh đã duyệt (nếu có) */}
        {data.approved_variations.length > 0 && (
          <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-3">
            <h2 className="text-base font-extrabold text-stone-900 flex items-center gap-2">
              <FilePlus2 className="w-5 h-5 text-amber-600" />
              Phụ lục phát sinh đã thống nhất ({data.approved_variations.length})
            </h2>
            <div className="divide-y divide-stone-100">
              {data.approved_variations.map((v) => {
                const isAdd = v.variation_type === 'addition';
                return (
                  <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div>
                      <div className="font-bold text-stone-900">{v.title}</div>
                      {v.description && <div className="text-xs text-stone-500">{v.description}</div>}
                    </div>
                    <div className={`font-extrabold tabular-nums ${isAdd ? 'text-amber-800' : 'text-emerald-700'}`}>
                      {isAdd ? '+' : '−'}
                      {formatVnd(v.amount)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Section 3: Lịch sử thanh toán của Chủ nhà */}
        {data.customer_payments.length > 0 && (
          <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-3">
            <h2 className="text-base font-extrabold text-stone-900 flex items-center gap-2">
              <Wallet className="w-5 h-5 text-emerald-600" />
              Lịch sử các đợt thanh toán ({data.customer_payments.length})
            </h2>
            <div className="overflow-x-auto rounded-2xl border border-stone-200">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-stone-50 border-b border-stone-200 text-stone-600 text-xs">
                  <tr>
                    <th className="p-3">Ngày</th>
                    <th className="p-3">Nội dung đợt thanh toán</th>
                    <th className="p-3 text-right">Số tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.customer_payments.map((p) => (
                    <tr key={p.id}>
                      <td className="p-3 whitespace-nowrap font-semibold text-stone-700">
                        {formatDateVN(p.tx_date)}
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-stone-900">{p.title}</div>
                        <div className="text-[11px] text-stone-500 flex flex-wrap items-center gap-2 mt-0.5">
                          <span>{getTxCategoryLabel('income', p.category)}</span>
                          {p.receipt_url && (
                            <button
                              type="button"
                              onClick={() => setLightboxUrl(resolveCompanyImageUrl(p.receipt_url))}
                              className="inline-flex items-center gap-1 text-sky-700 font-bold hover:underline cursor-pointer"
                            >
                              <ImageIcon className="w-3 h-3" />
                              Xem biên lai
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap font-extrabold text-emerald-700 tabular-nums">
                        {formatVnd(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[80] bg-stone-950/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="Ảnh công trình"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
