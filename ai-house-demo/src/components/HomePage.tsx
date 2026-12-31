import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Box,
  Building2,
  Calculator,
  CheckCircle2,
  Crown,
  Eye,
  HardHat,
  Heart,
  Layers,
  LogIn,
  MessageSquareText,
  Paintbrush,
  Share2,
  Shield,
  Sparkles,
  Trophy,
  Wand2,
} from 'lucide-react';
import { getFacadeStyleInfo, HOUSE_TEMPLATES, HouseTemplate } from '../data/houseTemplates';
import { AuthUser } from '../services/authApi';
import {
  fetchPublicLeaderboard,
  fetchPublicTemplates,
  LeaderboardPeriod,
  ServerDesignDetail,
} from '../services/backendApi';
import { applyPageSEO } from '../utils/seo';

interface HomePageProps {
  currentUser: AuthUser | null;
  onStartStudio: () => void;
  onTryTemplateInStudio: (tpl: HouseTemplate) => void;
  onViewTemplateDetail: (slug: string) => void;
  onViewPublicDesign: (designId: string) => void;
  onOpenAbout: () => void;
  onOpenDecor?: () => void;
  onOpenLogin: () => void;
  onOpenAdmin: () => void;
  onOpenCompanyPortal?: () => void;
  onOpenProfile: () => void;
}

const FAQS = [
  {
    q: 'Người không biết kiến trúc hay phần mềm 3D có tự thiết kế được không?',
    a: 'Hoàn toàn được. Bạn chỉ cần nhập kích thước mảnh đất, chụp ảnh khu đất thật và mô tả mong muốn bằng tiếng Việt tự nhiên — Kiến trúc sư AI sẽ tự dựng ngay mô hình 3D, chia phòng từng tầng và gợi ý bảng màu sơn.',
  },
  {
    q: 'Tôi có thể chỉnh sửa lại từng phòng, kéo tường hay đặt thêm nội thất không?',
    a: 'Có! Bạn có thể chat thêm với AI hoặc thao tác trực tiếp trên mô hình 3D: kéo thanh vàng đổi diện tích phòng, đục cửa, đặt thang máy, giường, TV, thiết bị nhà vệ sinh, chọn màu sơn Dulux/Jotun/Nippon và Hoàn tác/Làm lại dễ dàng.',
  },
  {
    q: 'Làm sao để gửi căn nhà tôi thiết kế cho người thân hoặc nhà thầu xem?',
    a: 'Chỉ cần bấm nút "Chia sẻ" trong Studio để lấy đường dẫn trang tham quan 3D chuẩn SEO. Người nhận mở link trên điện thoại hay máy tính đều có thể xoay 3D, xem mặt cắt từng tầng, đi dạo bên trong nhà và xem bảng dự toán sơn.',
  },
  {
    q: 'Hệ thống có hỗ trợ đất méo, nhà phố kẹp giữa 2 nhà hàng xóm không?',
    a: 'Có. Bạn có thể vẽ dáng đất gấp khúc bằng công cụ 2D kéo thả, và khi tải ảnh khu đất thật lên, AI sẽ tự nhận diện nhà hàng xóm 2 bên để thiết kế nhà ống xây kín hợp lý không mở cửa sổ đâm sang hàng xóm.',
  },
];

export const HomePage: React.FC<HomePageProps> = ({
  currentUser,
  onStartStudio,
  onTryTemplateInStudio,
  onViewTemplateDetail,
  onViewPublicDesign,
  onOpenAbout,
  onOpenDecor,
  onOpenLogin,
  onOpenAdmin,
  onOpenCompanyPortal,
  onOpenProfile,
}) => {
  const [filter, setFilter] = useState<'all' | 'curved' | 'townhouse' | 'villa'>('all');
  const [liveTemplates, setLiveTemplates] = useState<HouseTemplate[]>(HOUSE_TEMPLATES);
  const [leaderboardPeriod, setLeaderboardPeriod] = useState<LeaderboardPeriod>('week');
  const [publicDesigns, setPublicDesigns] = useState<ServerDesignDetail[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);

  useEffect(() => {
    let active = true;
    fetchPublicTemplates(true).then((rows) => {
      if (active && rows.length > 0) setLiveTemplates(rows);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingLeaderboard(true);
    fetchPublicLeaderboard(leaderboardPeriod, 12)
      .then((rows) => {
        if (active) setPublicDesigns(rows);
      })
      .finally(() => {
        if (active) setLoadingLeaderboard(false);
      });
    return () => {
      active = false;
    };
  }, [leaderboardPeriod]);

  useEffect(() => {
    applyPageSEO({
      title: 'Ngôi Nhà Số — Thiết kế nhà 3D, Mặt bằng 2D & Phối màu sơn cùng AI',
      description:
        'Tự tay lên ý tưởng ngôi nhà mơ ước hoàn toàn miễn phí: mô tả bằng tiếng Việt để Kiến trúc sư AI dựng ngay mô hình 3D, mặt cắt phòng, phối màu sơn Dulux/Jotun/Nippon, ghép lên ảnh đất thật và chia sẻ link tham quan 3D.',
      canonicalPath: '/',
      ogImage: '/static/previews/templates/tropical-curved-3f.jpg',
      ogType: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: FAQS.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: item.a },
        })),
      },
    });
  }, []);

  const filteredTemplates = liveTemplates.filter((t) => filter === 'all' || t.category === filter);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F4] text-stone-900">
      {/* Sticky SEO Navigation Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-stone-200/80">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <a href="/" className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <img
              src="/logo-192.png"
              alt="Ngôi Nhà Số"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl object-cover shadow-sm shrink-0"
            />
            <div>
              <span className="font-extrabold text-sm tracking-tight block leading-none">Ngôi Nhà Số</span>
              <span className="hidden sm:block text-[11px] text-stone-500 mt-0.5">Kiến trúc 3D &amp; Phối sơn AI</span>
            </div>
          </a>

          <nav aria-label="Điều hướng chính" className="hidden lg:flex items-center gap-5 text-xs font-semibold text-stone-600 whitespace-nowrap">
            <a href="#bang-xep-hang" className="hover:text-amber-700 transition-colors flex items-center gap-1">
              <Trophy className="w-3.5 h-3.5 text-amber-500" />
              Bảng xếp hạng
            </a>
            <a href="#quy-trinh" className="hover:text-stone-900 transition-colors">
              Cách hoạt động
            </a>
            <a href="#mau-nha" className="hover:text-stone-900 transition-colors">
              10 Mẫu nhà đẹp
            </a>
            <a href="#tinh-nang" className="hover:text-stone-900 transition-colors">
              Điểm nổi bật
            </a>
            <a href="#hoi-dap" className="hover:text-stone-900 transition-colors">
              Hỏi đáp
            </a>
            {onOpenDecor && (
              <button
                type="button"
                onClick={onOpenDecor}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                Decor Phòng AI
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAbout}
              className="hover:text-amber-700 transition-colors cursor-pointer"
            >
              Giới thiệu &amp; Liên hệ
            </button>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'COMPANY_ADMIN') && onOpenCompanyPortal && (
              <button
                type="button"
                onClick={onOpenCompanyPortal}
                title="Quản lý Công trình, Tiến độ & Sổ thu chi"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 border border-amber-500/40 text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
              >
                <HardHat className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Công trình</span>
              </button>
            )}
            {currentUser && currentUser.role === 'ADMIN' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                title="Quản trị hệ thống (Chỉ ADMIN)"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Quản trị</span>
              </button>
            )}
            {!currentUser ? (
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-white hover:bg-stone-100 text-stone-800 border border-stone-200 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>Đăng nhập</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenProfile}
                title="Mở trang cá nhân"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold transition-colors cursor-pointer shrink-0"
              >
                {currentUser.avatar_url ? (
                  <img
                    src={currentUser.avatar_url}
                    alt={currentUser.full_name}
                    className="w-5 h-5 rounded-full object-cover border border-stone-300 shrink-0"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-stone-800 text-amber-400 text-[10px] font-bold flex items-center justify-center shrink-0">
                    {(currentUser.full_name || 'U')[0]?.toUpperCase()}
                  </span>
                )}
                <span className="hidden md:inline max-w-[130px] truncate">{currentUser.full_name}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onStartStudio}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold shadow-sm transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Thiết kế ngay</span>
            </button>
          </div>
        </div>

        {/* Mobile/Tablet Quick Anchor Bar */}
        <div className="lg:hidden border-t border-stone-100 bg-stone-50/80 px-3 py-1.5 flex items-center gap-2 overflow-x-auto text-[11px] font-semibold text-stone-600">
          <a href="#bang-xep-hang" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 whitespace-nowrap shrink-0">
            <Trophy className="w-3 h-3 text-amber-500" />
            Bảng xếp hạng
          </a>
          <a href="#mau-nha" className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 whitespace-nowrap shrink-0">
            10 Mẫu nhà đẹp
          </a>
          <a href="#quy-trinh" className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 whitespace-nowrap shrink-0">
            Cách hoạt động
          </a>
          <a href="#tinh-nang" className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 whitespace-nowrap shrink-0">
            Điểm nổi bật
          </a>
          <a href="#hoi-dap" className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 whitespace-nowrap shrink-0">
            Hỏi đáp
          </a>
          <button
            type="button"
            onClick={onOpenAbout}
            className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Giới thiệu &amp; Liên hệ
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* ==================== HERO SECTION ==================== */}
        <section className="relative overflow-hidden border-b border-stone-200/80 bg-gradient-to-b from-[#FAF8F4] to-[#F3EFE6]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100/90 border border-amber-300/70 text-amber-950 text-xs font-semibold">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                Dùng thử miễn phí · Không cần đăng nhập
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-stone-900 leading-[1.15]">
                Tự tay phác họa ngôi nhà mơ ước{' '}
                <span className="text-amber-700">trực quan 3D</span> cùng Kiến trúc sư AI
              </h1>

              <p className="text-sm sm:text-base text-stone-600 leading-relaxed max-w-xl">
                Không cần biết phần mềm kiến trúc phức tạp. Chỉ cần nhập thông số mảnh đất và mô tả ý tưởng bằng tiếng Việt —
                AI tự dựng ngay <strong>mặt cắt 3D từng tầng</strong>, cho bạn đi dạo trong phòng, chọn màu sơn{' '}
                <strong>Dulux · Jotun · Nippon</strong>, ghép phối cảnh thật lên ảnh đất và{' '}
                <strong>chia sẻ link tham quan 3D</strong> cho người thân.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onStartStudio}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-bold shadow-lg shadow-stone-900/15 transition-all cursor-pointer"
                >
                  <Wand2 className="w-4 h-4 text-amber-400" />
                  Dùng thử miễn phí ngay (Không cần đăng nhập)
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#mau-nha"
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-white hover:bg-stone-100 text-stone-800 border border-stone-300 text-sm font-semibold transition-all"
                >
                  <Eye className="w-4 h-4 text-amber-600" />
                  Tham quan 10 mẫu nhà 3D
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-stone-600 pt-2">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Miễn phí trải nghiệm ngay trên trình duyệt
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Tự động lưu bản nháp &amp; dự toán sơn
                </span>
              </div>
            </div>

            {/* Hero Interactive Showcase Card */}
            <div className="lg:col-span-6">
              <article className="bg-white rounded-3xl border border-stone-200/90 shadow-xl shadow-stone-900/5 overflow-hidden">
                <div className="relative bg-[#EFECE5] aspect-[16/10] flex items-center justify-center overflow-hidden">
                  <img
                    src="/static/previews/templates/tropical-curved-3f.jpg"
                    alt="Mẫu nhà phố nhiệt đới bo cong 3 tầng dựng bằng Ngôi Nhà Số"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-stone-900/85 text-white text-[11px] font-bold backdrop-blur-xs">
                    ✨ Mẫu nổi bật · Nhiệt đới Bo cong 3 tầng
                  </span>
                  <button
                    type="button"
                    onClick={() => onViewTemplateDetail('tropical-curved-3f')}
                    className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/95 hover:bg-amber-500 hover:text-white text-stone-900 text-xs font-bold shadow-md transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Mở trang tham quan 3D
                  </button>
                </div>
                <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 bg-white">
                  <div>
                    <div className="text-sm font-bold text-stone-900">Nhà phố Nhiệt đới Bo cong 3 tầng</div>
                    <div className="text-xs text-stone-500">5.5 × 18m · 3 PN · 3 WC · Giàn lam Pergola · Cầu thang bê tông</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onTryTemplateInStudio(liveTemplates[0] || HOUSE_TEMPLATES[0])}
                    className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold transition-colors cursor-pointer"
                  >
                    Tùy chỉnh mẫu này →
                  </button>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* ==================== COMMUNITY PUBLIC LEADERBOARD (TOP 3 GOLD/SILVER/BRONZE CROWNS) ==================== */}
        <section id="bang-xep-hang" className="max-w-7xl mx-auto px-4 sm:px-6 pt-16 pb-6 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700">
                <Trophy className="w-3.5 h-3.5 text-amber-500" />
                Thiết kế công khai nổi bật
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-stone-900">
                Bảng xếp hạng Ngôi nhà được yêu thích nhất
              </h2>
              <p className="text-xs sm:text-sm text-stone-600">
                Xếp hạng theo lượt xem &amp; lượt thích nhiều nhất từ cộng đồng. Bật chế độ <strong>Công khai</strong> trong Studio để đưa ngôi nhà của bạn lên đây!
              </p>
            </div>

            <div className="flex items-center gap-1 bg-stone-200/70 p-1 rounded-xl">
              {(
                [
                  ['day', 'Hôm nay'],
                  ['week', 'Tuần này'],
                  ['month', 'Tháng này'],
                  ['all', 'Tất cả'],
                ] as Array<[LeaderboardPeriod, string]>
              ).map(([p, lbl]) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setLeaderboardPeriod(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    leaderboardPeriod === p
                      ? 'bg-stone-900 text-amber-300 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {loadingLeaderboard ? (
            <div className="py-10 text-center text-xs text-stone-500">Đang tải bảng xếp hạng thiết kế công khai...</div>
          ) : publicDesigns.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center space-y-3">
              <Crown className="w-8 h-8 text-amber-400 mx-auto" />
              <div className="text-sm font-bold text-stone-800">
                Chưa có thiết kế công khai nào trong khoảng thời gian này
              </div>
              <p className="text-xs text-stone-500 max-w-md mx-auto">
                Hãy là người đầu tiên thiết kế ngôi nhà mơ ước, bật chế độ <strong>🌐 Công khai</strong> để nhận Vương miện Vàng #1 từ cộng đồng!
              </p>
              <button
                type="button"
                onClick={onStartStudio}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Thiết kế &amp; Công khai ngay
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {publicDesigns.map((d, idx) => {
                const rank = idx + 1;
                const isTop1 = rank === 1;
                const isTop2 = rank === 2;
                const isTop3 = rank === 3;
                const cardRing = isTop1
                  ? 'border-2 border-amber-400 bg-gradient-to-b from-amber-50/90 via-white to-white shadow-lg shadow-amber-500/10'
                  : isTop2
                  ? 'border-2 border-slate-300 bg-gradient-to-b from-slate-50 via-white to-white shadow-md'
                  : isTop3
                  ? 'border-2 border-orange-300 bg-gradient-to-b from-orange-50/70 via-white to-white shadow-md'
                  : 'border border-stone-200 bg-white shadow-xs';
                const crownBadge = isTop1
                  ? { bg: 'bg-gradient-to-r from-amber-400 to-yellow-500 text-stone-950', label: 'TOP 1 · Vàng' }
                  : isTop2
                  ? { bg: 'bg-gradient-to-r from-slate-300 to-slate-400 text-slate-950', label: 'TOP 2 · Bạc' }
                  : isTop3
                  ? { bg: 'bg-gradient-to-r from-orange-400 to-amber-600 text-white', label: 'TOP 3 · Đồng' }
                  : null;
                const cfg = d.config_json;
                return (
                  <article
                    key={d.id}
                    className={`rounded-2xl overflow-hidden transition-all hover:shadow-lg flex flex-col justify-between ${cardRing}`}
                  >
                    <div>
                      <div className="relative h-40 bg-[#EFECE5] overflow-hidden border-b border-stone-200/70">
                        <img
                          src={d.thumbnail_url || '/static/previews/templates/tropical-curved-3f.jpg'}
                          alt={d.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        {crownBadge ? (
                          <span
                            className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold shadow-md ${crownBadge.bg}`}
                          >
                            <Crown className="w-3.5 h-3.5" />
                            {crownBadge.label}
                          </span>
                        ) : (
                          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-stone-900/80 text-white text-[10px] font-bold">
                            #{rank}
                          </span>
                        )}
                      </div>
                      <div className="p-4 space-y-1.5">
                        <h3 className="text-sm font-extrabold text-stone-900 line-clamp-1">{d.name}</h3>
                        <div className="text-[11px] text-stone-500 flex items-center justify-between">
                          <span>Tác giả: <strong className="text-stone-700">{d.author_name || 'Chủ nhà AI Studio'}</strong></span>
                          {cfg && (
                            <span className="font-semibold text-amber-800">
                              {cfg.landWidth}×{cfg.landDepth}m · {cfg.floors}T
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="px-4 pb-4 pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 text-xs font-semibold text-stone-600">
                        <span className="inline-flex items-center gap-1">
                          <Eye className="w-3.5 h-3.5 text-stone-400" />
                          {(d.view_count || 0).toLocaleString()}
                        </span>
                        <span className="inline-flex items-center gap-1 text-rose-600">
                          <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                          {(d.like_count || 0).toLocaleString()}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onViewPublicDesign(d.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-amber-400" />
                        Tham quan 3D
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* ==================== 4 SIMPLE STEPS ==================== */}
        <section id="quy-trinh" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-700">Dễ dùng cho mọi chủ nhà</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-stone-900">
              4 bước biến mảnh đất trống thành bản thiết kế 3D hoàn chỉnh
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                step: '01',
                icon: MessageSquareText,
                title: 'Nhập đất & Viết ý tưởng',
                desc: 'Tải ảnh khu đất thật (hoặc vẽ dáng đất méo 2D) và mô tả số tầng, số phòng ngủ, thang máy, sân vườn theo ý muốn.',
              },
              {
                step: '02',
                icon: Layers,
                title: 'AI dựng Mặt cắt 3D ngay',
                desc: 'Kiến trúc sư AI phân tích hiện trạng và dựng ngay mô hình 3D từng tầng kèm mặt bằng 2D chuẩn kích thước mét.',
              },
              {
                step: '03',
                icon: Paintbrush,
                title: 'Tự chỉnh phòng & Phối sơn',
                desc: 'Đi dạo trong nhà, kéo tường đổi diện tích, kéo thả nội thất và thử màu sơn Dulux, Jotun, Nippon kèm dự toán chi phí.',
              },
              {
                step: '04',
                icon: Share2,
                title: 'Ghép ảnh thật & Chia sẻ',
                desc: 'Khi đã ưng ý, bấm ghép phối cảnh thật lên ảnh đất và chia sẻ link trang tham quan 3D cho gia đình hoặc nhà thầu.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.step}
                  className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs space-y-3 hover:border-amber-300 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center border border-amber-200/70">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-extrabold text-stone-300 font-mono">BƯỚC {item.step}</span>
                  </div>
                  <h3 className="text-sm font-bold text-stone-900">{item.title}</h3>
                  <p className="text-xs text-stone-600 leading-relaxed">{item.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* ==================== 10 REFERENCE TEMPLATES GALLERY ==================== */}
        <section id="mau-nha" className="bg-white border-y border-stone-200/80 py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-700">Thư viện cảm hứng</span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-stone-900">
                  10 mẫu nhà đẹp Việt Nam sẵn sàng tham quan 3D
                </h2>
                <p className="text-xs sm:text-sm text-stone-600">
                  Bấm <strong>Tham quan 3D</strong> để xem chi tiết từng phòng, hoặc <strong>Tùy chỉnh AI</strong> để áp lên mảnh đất của bạn.
                </p>
              </div>

              <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
                {(
                  [
                    ['all', 'Tất cả (10)'],
                    ['curved', 'Bo cong / Vòm'],
                    ['townhouse', 'Nhà phố'],
                    ['villa', 'Biệt thự'],
                  ] as const
                ).map(([cat, lbl]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      filter === cat ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {filteredTemplates.map((tpl) => (
                <article
                  key={tpl.id}
                  className="rounded-2xl border border-stone-200 bg-[#FAF8F4] hover:bg-white hover:shadow-md transition-all overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="relative h-32 bg-[#EFECE5] overflow-hidden border-b border-stone-200/70">
                      <img
                        src={tpl.thumbnailUrl || `/static/previews/templates/${tpl.id}.svg`}
                        alt={tpl.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-900/85 text-white">
                        {tpl.tag}
                      </span>
                    </div>
                    <div className="p-3.5 space-y-1.5">
                      <h3 className="text-xs font-bold text-stone-900 leading-snug">{tpl.name}</h3>
                      <div className="text-[11px] font-semibold text-amber-800">{tpl.specsLabel}</div>
                      <p className="text-[11px] text-stone-600 line-clamp-2 leading-relaxed">{tpl.summary}</p>
                      <div className="text-[10px] text-stone-500 pt-0.5">
                        Mặt tiền: <strong>{getFacadeStyleInfo(tpl.preset.facadeStyle).short}</strong>
                      </div>
                    </div>
                  </div>
                  <div className="px-3.5 pb-3.5 pt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onViewTemplateDetail(tpl.id)}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-white hover:bg-stone-100 text-stone-800 border border-stone-200 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" /> Tham quan
                    </button>
                    <button
                      type="button"
                      onClick={() => onTryTemplateInStudio(tpl)}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Tùy chỉnh AI
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ==================== KEY HIGHLIGHTS ==================== */}
        <section id="tinh-nang" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-700">Vì sao chọn Ngôi Nhà Số</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-stone-900">
              Kết hợp sức mạnh AI và trải nghiệm tự tay thiết kế 3D
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                icon: Box,
                title: 'Trực quan 3D Studio & Đi dạo từng phòng',
                desc: 'Hỗ trợ đầy đủ mặt tiền Bo cong Nhiệt đới, Vòm Địa Trung Hải, Gạch bông gió, cầu thang bê tông áp tường, thang máy gia đình và 50+ đồ nội thất kéo thả.',
              },
              {
                icon: Calculator,
                title: 'Phối màu & Dự toán sơn chuẩn hãng',
                desc: 'Bảng màu thực tế của Dulux, Jotun, Nippon. Tự động tính diện tích tường nội/ngoại thất, số thùng sơn lót & sơn phủ và tổng chi phí dự kiến.',
              },
              {
                icon: Share2,
                title: 'Trang tham quan riêng chuẩn SEO để chia sẻ',
                desc: 'Mỗi căn nhà thiết kế xong đều có trang chi tiết đẹp mắt để gửi Zalo/Facebook cho người thân, kiến trúc sư hoặc thợ thầu xem trực tiếp 3D.',
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <article key={feat.title} className="bg-white rounded-2xl border border-stone-200 p-6 space-y-3 shadow-xs">
                  <div className="w-11 h-11 rounded-2xl bg-stone-900 text-amber-400 flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-bold text-stone-900">{feat.title}</h3>
                  <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">{feat.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* ==================== SEO FAQ SECTION ==================== */}
        <section id="hoi-dap" className="bg-white border-t border-stone-200/80 py-16">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="text-center space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-700">Giải đáp thắc mắc</span>
              <h2 className="text-2xl font-extrabold text-stone-900">Câu hỏi thường gặp</h2>
            </div>

            <div className="space-y-3">
              {FAQS.map((item) => (
                <details
                  key={item.q}
                  className="group rounded-2xl border border-stone-200 bg-[#FAF8F4] px-5 py-4 open:bg-white open:shadow-xs transition-all"
                >
                  <summary className="cursor-pointer list-none font-bold text-sm text-stone-900 flex items-center justify-between gap-3">
                    <span>{item.q}</span>
                    <span className="text-stone-400 group-open:rotate-45 transition-transform text-lg leading-none">+</span>
                  </summary>
                  <p className="mt-2.5 text-xs sm:text-sm text-stone-600 leading-relaxed">{item.a}</p>
                </details>
              ))}
            </div>

            {/* Bottom CTA Banner */}
            <div className="mt-10 rounded-3xl bg-stone-900 text-white p-7 sm:p-9 text-center space-y-4">
              <h2 className="text-xl sm:text-2xl font-extrabold">
                Sẵn sàng nhìn thấy ngôi nhà tương lai của bạn trong 30 giây?
              </h2>
              <p className="text-xs sm:text-sm text-stone-300 max-w-lg mx-auto">
                Bắt đầu hoàn toàn miễn phí — mô tả ý tưởng của bạn để Kiến trúc sư AI dựng ngay bản 3D đầu tiên.
              </p>
              <button
                type="button"
                onClick={onStartStudio}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-extrabold text-sm shadow-lg transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Mở Ngôi Nhà Số ngay
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-stone-950 text-stone-400 py-8 text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-stone-200 font-semibold">
            <img src="/logo-64.png" alt="Ngôi Nhà Số" className="w-5 h-5 rounded-md object-cover shrink-0" />
            Ngôi Nhà Số — Tác giả: Hoàng Văn Quân (CEO Công ty CP Công nghệ ICI)
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onOpenAbout}
              className="text-amber-400 hover:text-amber-300 font-semibold cursor-pointer"
            >
              Giới thiệu &amp; Liên hệ
            </button>
            <a href="https://icitech.net/" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
              icitech.net
            </a>
            <a href="https://trogiang.online/" target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
              trogiang.online
            </a>
            <span>© {new Date().getFullYear()} Ngôi Nhà Số</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
