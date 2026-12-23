import React, { useEffect } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  Briefcase,
  Building2,
  Cpu,
  Globe,
  GraduationCap,
  Layers,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Sparkles,
  User,
} from 'lucide-react';
import { applyPageSEO } from '../utils/seo';

interface AboutContactPageProps {
  onBackHome: () => void;
  onStartStudio: () => void;
}

export const AboutContactPage: React.FC<AboutContactPageProps> = ({ onBackHome, onStartStudio }) => {
  useEffect(() => {
    applyPageSEO({
      title: 'Giới thiệu & Liên hệ Tác giả — Hoàng Văn Quân (CEO ICI Tech) | Ngôi Nhà Số',
      description:
        'Thông tin cá nhân và liên hệ tác giả Hoàng Văn Quân — CEO Công ty Cổ phần Công nghệ ICI (icitech.net), Chuyên gia AI & Chuyển đổi số, Nhà sáng lập Trợ giảng Online (trogiang.online) và Ngôi Nhà Số.',
      canonicalPath: '/gioi-thieu',
      ogImage: '/static/previews/templates/tropical-curved-3f.jpg',
      ogType: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Person',
        name: 'Hoàng Văn Quân',
        jobTitle: 'CEO & Chuyên gia AI, Chuyển đổi số',
        email: 'mailto:quanhv@icitech.net',
        telephone: '+84356087075',
        worksFor: {
          '@type': 'Organization',
          name: 'Công ty Cổ phần Công nghệ ICI',
          url: 'https://icitech.net/',
        },
        url: 'https://icitech.net/',
        sameAs: [
          'https://icitech.net/',
          'https://trogiang.online/',
          'https://www.facebook.com/zoro.kunkun',
        ],
        knowsAbout: ['Artificial Intelligence', 'Digital Transformation', 'EdTech', '3D Architectural AI'],
      },
    });
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F4] text-stone-900">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-stone-200/80">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Trang chủ</span>
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs font-bold text-stone-500 truncate">
              <span>/</span>
              <span className="text-stone-900">Giới thiệu &amp; Liên hệ tác giả</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onStartStudio}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Mở Ngôi Nhà Số</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
        {/* ==================== FOREWORD / LỜI NÓI ĐẦU ==================== */}
        <section className="rounded-3xl bg-gradient-to-br from-amber-50 via-white to-stone-50 border border-amber-200/90 p-6 sm:p-8 shadow-xs space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 border border-amber-300/70 text-amber-950 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 text-amber-700" />
            Lời nói đầu — Triết lý xây dựng Ngôi Nhà Số
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-stone-900 leading-snug">
            Ngôi Nhà Số <span className="text-amber-700">không nhằm mục đích thay thế Kiến trúc sư chuyên nghiệp</span>
          </h2>
          <div className="space-y-2.5 text-sm text-stone-700 leading-relaxed">
            <p>
              Một ngôi nhà an toàn, bền vững và giàu thẩm mỹ luôn cần bàn tay, kinh nghiệm và trách nhiệm nghề nghiệp của{' '}
              <strong>Kiến trúc sư, Kỹ sư kết cấu và đội ngũ thiết kế – thi công chuyên nghiệp</strong>.
            </p>
            <p>
              <strong>Ngôi Nhà Số</strong> được xây dựng như một <strong>công cụ hỗ trợ lên ý tưởng ban đầu</strong> giúp
              chủ nhà tự do phác thảo mong muốn về mặt bằng công năng, số tầng, phong cách kiến trúc và bảng màu sơn trực
              quan ngay trên mảnh đất của mình. Nhờ đó, <strong>Chủ nhà và Kiến trúc sư có cái nhìn đồng nhất hơn</strong>,
              dễ dàng trao đổi chung một ngôn ngữ hình ảnh 3D, rút ngắn thời gian chỉnh sửa và sớm đi tới bản hồ sơ thiết
              kế kỹ thuật hoàn chỉnh.
            </p>
            <p className="text-xs text-stone-500 pt-1 border-t border-amber-200/70">
              * Lưu ý: Mọi mô hình 3D, mặt bằng 2D, bóc tách diện tích và dự toán chi phí trên Ngôi Nhà Số đều{' '}
              <strong>chỉ mang tính chất tham khảo sơ bộ ở giai đoạn ý tưởng</strong>, không thay thế hồ sơ thiết kế kỹ
              thuật thi công, tính toán kết cấu, điện nước (MEP) hay thủ tục xin cấp phép xây dựng.
            </p>
          </div>
        </section>

        {/* ==================== AUTHOR PROFILE HERO ==================== */}
        <section className="rounded-3xl bg-white border border-stone-200/90 shadow-sm overflow-hidden">
          <div className="bg-gradient-to-r from-stone-900 via-stone-800 to-stone-900 text-white px-6 sm:px-10 py-8 sm:py-10 relative overflow-hidden">
            <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-amber-500/15 blur-2xl pointer-events-none" />
            <div className="relative flex flex-col md:flex-row items-start md:items-center gap-6">
              {/* Executive Monogram Avatar */}
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-stone-950 flex flex-col items-center justify-center shadow-lg shrink-0 border-2 border-amber-200/50">
                <span className="text-2xl sm:text-3xl font-black tracking-tight leading-none">HQ</span>
                <span className="text-[9px] font-extrabold uppercase tracking-widest mt-1">CEO · ICI</span>
              </div>

              <div className="space-y-2.5 flex-1">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-300 text-[11px] font-bold">
                  <Award className="w-3.5 h-3.5" />
                  Tác giả &amp; Kiến trúc sư sản phẩm Ngôi Nhà Số
                </div>
                <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">Hoàng Văn Quân</h1>
                <p className="text-sm sm:text-base text-stone-300 font-medium leading-relaxed max-w-2xl">
                  CEO <strong className="text-white">Công ty Cổ phần Công nghệ ICI</strong> · Chuyên gia{' '}
                  <strong className="text-amber-300">Trí tuệ nhân tạo (AI) &amp; Chuyển đổi số</strong> · Nhà sáng lập nền tảng{' '}
                  <strong className="text-white">Trợ giảng Online</strong>.
                </p>
              </div>
            </div>
          </div>

          {/* Personal Info & Mission */}
          <div className="p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-4">
              <h2 className="text-lg font-extrabold text-stone-900 flex items-center gap-2">
                <User className="w-5 h-5 text-amber-600" />
                Về tác giả Hoàng Văn Quân
              </h2>
              <p className="text-sm text-stone-600 leading-relaxed">
                Với định hướng đưa <strong>Trí tuệ nhân tạo (AI)</strong> và <strong>Chuyển đổi số</strong> đi vào đời sống
                thực tiễn một cách dễ hiểu, gần gũi và mang lại giá trị đo lường được, anh{' '}
                <strong>Hoàng Văn Quân</strong> cùng đội ngũ tại <strong>Công ty Cổ phần Công nghệ ICI</strong> đã nghiên
                cứu và phát triển nhiều sản phẩm công nghệ ứng dụng cho giáo dục, doanh nghiệp và người dùng Việt Nam.
              </p>
              <p className="text-sm text-stone-600 leading-relaxed">
                Từ nền tảng hỗ trợ giảng dạy &amp; học tập thông minh <strong>Trợ giảng Online</strong> đến ứng dụng thiết kế
                kiến trúc 3D trực quan <strong>Ngôi Nhà Số</strong>, mục tiêu xuyên suốt là giúp bất kỳ ai — dù không
                chuyên về kỹ thuật — đều có thể khai thác sức mạnh của AI để giải quyết bài toán thực tế nhanh chóng và hiệu
                quả.
              </p>

              {/* Core Expertise Pills */}
              <div className="pt-2 flex flex-wrap gap-2">
                {[
                  'Trí tuệ nhân tạo (AI & LLM)',
                  'Chuyển đổi số doanh nghiệp',
                  'EdTech & Trợ giảng AI',
                  'Kiến trúc phần mềm & 3D Web',
                  'Tư vấn chiến lược công nghệ',
                ].map((skill) => (
                  <span
                    key={skill}
                    className="px-3 py-1.5 rounded-xl bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>

            {/* Structured Personal Profile Card */}
            <div className="lg:col-span-5 rounded-2xl bg-[#FAF8F4] border border-stone-200 p-5 space-y-3.5 text-xs">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                Thông tin cá nhân &amp; Vai trò
              </div>
              <dl className="space-y-3">
                <div className="flex items-start gap-2.5">
                  <User className="w-4 h-4 text-stone-500 mt-0.5 shrink-0" />
                  <div>
                    <dt className="text-stone-500 font-medium">Họ và tên</dt>
                    <dd className="font-bold text-stone-900 text-sm">Hoàng Văn Quân</dd>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Briefcase className="w-4 h-4 text-stone-500 mt-0.5 shrink-0" />
                  <div>
                    <dt className="text-stone-500 font-medium">Chức vụ</dt>
                    <dd className="font-bold text-stone-900">CEO — Công ty Cổ phần Công nghệ ICI</dd>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Cpu className="w-4 h-4 text-stone-500 mt-0.5 shrink-0" />
                  <div>
                    <dt className="text-stone-500 font-medium">Chuyên môn</dt>
                    <dd className="font-bold text-stone-900">Chuyên gia AI, Chuyển đổi số</dd>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <GraduationCap className="w-4 h-4 text-stone-500 mt-0.5 shrink-0" />
                  <div>
                    <dt className="text-stone-500 font-medium">Dự án sáng lập</dt>
                    <dd className="font-bold text-stone-900">Trợ giảng Online · Ngôi Nhà Số</dd>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-stone-500 mt-0.5 shrink-0" />
                  <div>
                    <dt className="text-stone-500 font-medium">Khu vực hoạt động</dt>
                    <dd className="font-bold text-stone-900">Việt Nam</dd>
                  </div>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* ==================== ECOSYSTEM & PROJECTS ==================== */}
        <section className="space-y-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-amber-700">Hệ sinh thái sản phẩm</span>
            <h2 className="text-xl sm:text-2xl font-extrabold text-stone-900 mt-0.5">
              Doanh nghiệp &amp; Dự án tiêu biểu
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* ICI Tech */}
            <a
              href="https://icitech.net/"
              target="_blank"
              rel="noopener noreferrer"
              className="group rounded-2xl bg-white border border-stone-200 hover:border-amber-400 hover:shadow-md p-6 flex flex-col justify-between gap-4 transition-all"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-11 h-11 rounded-2xl bg-stone-900 text-amber-400 flex items-center justify-center">
                    <Globe className="w-5 h-5" />
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-amber-600 transition-colors" />
                </div>
                <div>
                  <div className="text-[11px] font-bold text-amber-700 uppercase">CEO &amp; Điều hành</div>
                  <h3 className="text-base font-extrabold text-stone-900 mt-0.5">Công ty Cổ phần Công nghệ ICI</h3>
                </div>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Đơn vị tư vấn &amp; triển khai giải pháp Chuyển đổi số, ứng dụng Trí tuệ nhân tạo (AI), phát triển hệ
                  thống phần mềm doanh nghiệp và nền tảng số.
                </p>
              </div>
              <div className="text-xs font-bold text-stone-900 group-hover:text-amber-700 flex items-center gap-1">
                <span>https://icitech.net/</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </a>

            {/* Tro Giang Online */}
            <a
              href="https://trogiang.online/"
              target="_blank"
              rel="noopener noreferrer"
              className="group rounded-2xl bg-white border border-stone-200 hover:border-amber-400 hover:shadow-md p-6 flex flex-col justify-between gap-4 transition-all"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-900 text-emerald-300 flex items-center justify-center">
                    <GraduationCap className="w-5 h-5" />
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-amber-600 transition-colors" />
                </div>
                <div>
                  <div className="text-[11px] font-bold text-emerald-700 uppercase">Nhà sáng lập</div>
                  <h3 className="text-base font-extrabold text-stone-900 mt-0.5">Trợ giảng Online</h3>
                </div>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Nền tảng ứng dụng AI hỗ trợ giảng dạy, soạn giảng, học tập và quản lý đào tạo trực tuyến hiện đại cho giáo
                  viên, nhà trường và học viên.
                </p>
              </div>
              <div className="text-xs font-bold text-stone-900 group-hover:text-emerald-700 flex items-center gap-1">
                <span>https://trogiang.online/</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </a>

            {/* Ngôi Nhà Số */}
            <button
              type="button"
              onClick={onStartStudio}
              className="group text-left rounded-2xl bg-white border border-stone-200 hover:border-amber-400 hover:shadow-md p-6 flex flex-col justify-between gap-4 transition-all cursor-pointer"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500 text-stone-950 flex items-center justify-center">
                    <Layers className="w-5 h-5" />
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-amber-600 transition-colors" />
                </div>
                <div>
                  <div className="text-[11px] font-bold text-amber-700 uppercase">Sản phẩm 3D AI</div>
                  <h3 className="text-base font-extrabold text-stone-900 mt-0.5">Ngôi Nhà Số</h3>
                </div>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Nền tảng thiết kế nhà 3D, mặt bằng 2D, phối màu sơn và ghép phối cảnh lên ảnh khu đất thật bằng AI dành
                  cho chủ nhà Việt Nam.
                </p>
              </div>
              <div className="text-xs font-bold text-stone-900 group-hover:text-amber-700 flex items-center gap-1">
                <span>Trải nghiệm Ngôi Nhà Số</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </button>
          </div>
        </section>

        {/* ==================== DIRECT CONTACT CHANNELS ==================== */}
        <section id="lien-he" className="rounded-3xl bg-stone-900 text-white p-6 sm:p-10 space-y-6 shadow-sm">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-400">
              <MessageSquare className="w-3.5 h-3.5" />
              Kết nối trực tiếp
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold">Liên hệ với anh Hoàng Văn Quân</h2>
            <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
              Kết nối nhanh qua Zalo, WhatsApp, Email, Messenger hoặc Facebook để trao đổi về tư vấn AI, chuyển đổi số,
              hợp tác phát triển sản phẩm hoặc đóng góp ý kiến cho <strong>Ngôi Nhà Số</strong>.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
            {/* Zalo */}
            <a
              href="https://zalo.me/84356087075"
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between p-4 rounded-2xl bg-white/10 hover:bg-sky-500/20 border border-white/10 hover:border-sky-400/50 transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-sky-500 text-white font-black text-sm flex items-center justify-center shrink-0">
                  Z
                </div>
                <div className="min-w-0">
                  <div className="text-stone-400 text-[11px]">Zalo</div>
                  <div className="font-bold text-white text-sm truncate">+84 356087075</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-sky-300 shrink-0" />
            </a>

            {/* WhatsApp */}
            <a
              href="https://wa.me/84356087075"
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between p-4 rounded-2xl bg-white/10 hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/50 transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
                  <Phone className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-stone-400 text-[11px]">WhatsApp</div>
                  <div className="font-bold text-white text-sm truncate">+84 356087075</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-emerald-300 shrink-0" />
            </a>

            {/* Email 1 */}
            <a
              href="mailto:quandhcn@gmail.com"
              className="group flex items-center justify-between p-4 rounded-2xl bg-white/10 hover:bg-amber-500/20 border border-white/10 hover:border-amber-400/50 transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-stone-950 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-stone-400 text-[11px]">Email cá nhân</div>
                  <div className="font-bold text-white text-sm truncate">quandhcn@gmail.com</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-amber-300 shrink-0" />
            </a>

            {/* Email 2 */}
            <a
              href="mailto:quanhv@icitech.net"
              className="group flex items-center justify-between p-4 rounded-2xl bg-white/10 hover:bg-amber-500/20 border border-white/10 hover:border-amber-400/50 transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-stone-700 text-amber-300 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-stone-400 text-[11px]">Email công việc (ICI Tech)</div>
                  <div className="font-bold text-white text-sm truncate">quanhv@icitech.net</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-amber-300 shrink-0" />
            </a>

            {/* Messenger */}
            <a
              href="https://m.me/zoro.kunkun"
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between p-4 rounded-2xl bg-white/10 hover:bg-indigo-500/20 border border-white/10 hover:border-indigo-400/50 transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 text-white flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-stone-400 text-[11px]">Messenger</div>
                  <div className="font-bold text-white text-sm truncate">m.me/zoro.kunkun</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-indigo-300 shrink-0" />
            </a>

            {/* Facebook */}
            <a
              href="https://www.facebook.com/zoro.kunkun"
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between p-4 rounded-2xl bg-white/10 hover:bg-blue-500/20 border border-white/10 hover:border-blue-400/50 transition-all"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white font-black text-base flex items-center justify-center shrink-0">
                  f
                </div>
                <div className="min-w-0">
                  <div className="text-stone-400 text-[11px]">Facebook</div>
                  <div className="font-bold text-white text-sm truncate">facebook.com/zoro.kunkun</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-blue-300 shrink-0" />
            </a>
          </div>
        </section>
      </main>

      <footer className="bg-stone-950 text-stone-400 py-8 text-xs mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-stone-200 font-semibold">
            <img src="/logo-64.png" alt="Ngôi Nhà Số" className="w-5 h-5 rounded-md object-cover shrink-0" />
            Ngôi Nhà Số — Phát triển bởi Hoàng Văn Quân (CEO Công ty CP Công nghệ ICI)
          </div>
          <div className="flex items-center gap-4">
            <a href="https://icitech.net/" target="_blank" rel="noopener noreferrer" className="hover:text-amber-400 transition-colors">
              icitech.net
            </a>
            <a href="https://trogiang.online/" target="_blank" rel="noopener noreferrer" className="hover:text-emerald-400 transition-colors">
              trogiang.online
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
