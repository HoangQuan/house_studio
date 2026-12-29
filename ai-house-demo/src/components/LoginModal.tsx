import React, { useEffect, useRef, useState } from 'react';
import { Building2, CheckCircle2, Gift, HardHat, Home, Loader2, Lock, Mail, Phone, User as UserIcon, X } from 'lucide-react';
import { AuthUser, fetchAuthConfigApi, googleAuthApi, loginApi, registerApi } from '../services/authApi';

interface LoginModalProps {
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, options: Record<string, unknown>) => void;
          prompt: () => void;
        };
      };
    };
  }
}

const ENV_GOOGLE_CLIENT_ID = ((import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '').trim();

export const LoginModal: React.FC<LoginModalProps> = ({ onClose, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [accountType, setAccountType] = useState<'user' | 'contractor'>('user');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string>(ENV_GOOGLE_CLIENT_ID);
  const [googleReady, setGoogleReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement>(null);

  const registerContextRef = useRef({
    mode: 'login' as 'login' | 'register',
    accountType: 'user' as 'user' | 'contractor',
    companyName: '',
    phoneNumber: '',
  });
  registerContextRef.current = { mode, accountType, companyName, phoneNumber };

  useEffect(() => {
    if (ENV_GOOGLE_CLIENT_ID) return;
    fetchAuthConfigApi().then((cfg) => {
      if (cfg.google_client_id) setGoogleClientId(cfg.google_client_id);
    });
  }, []);

  useEffect(() => {
    if (!googleClientId) return;
    let cancelled = false;

    const initGsi = () => {
      if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (resp) => {
          if (!resp.credential) return;
          setError(null);
          setGoogleLoading(true);
          try {
            const ctx = registerContextRef.current;
            const authRes = await googleAuthApi(
              resp.credential,
              ctx.mode === 'register' && ctx.accountType === 'contractor'
                ? {
                    account_type: 'contractor',
                    company_name: ctx.companyName.trim() || undefined,
                    phone_number: ctx.phoneNumber.trim() || undefined,
                  }
                : undefined
            );
            onSuccess(authRes.user);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Đăng nhập Gmail thất bại.');
          } finally {
            setGoogleLoading(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        width: 360,
        text: mode === 'register' ? 'signup_with' : 'continue_with',
        shape: 'rectangular',
        locale: 'vi',
      });
      setGoogleReady(true);
    };

    if (window.google?.accounts?.id) {
      initGsi();
    } else {
      const existing = document.getElementById('google-gsi-script') as HTMLScriptElement | null;
      if (existing) {
        existing.addEventListener('load', initGsi);
      } else {
        const script = document.createElement('script');
        script.id = 'google-gsi-script';
        script.src = 'https://accounts.google.com/gsi/client?hl=vi';
        script.async = true;
        script.defer = true;
        script.onload = initGsi;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [googleClientId, mode, onSuccess]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await loginApi(identifier, password);
        onSuccess(res.user);
      } else {
        const res = await registerApi({
          full_name: fullName,
          email: identifier,
          password,
          account_type: accountType,
          company_name: accountType === 'contractor' ? companyName.trim() || undefined : undefined,
          phone_number: phoneNumber.trim() || undefined,
        });
        onSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại. Vui lòng kiểm tra server ai-house-api.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl border border-stone-200 shadow-2xl w-full max-w-md overflow-hidden my-auto max-h-[94vh] flex flex-col">
        <div className="px-6 py-4 bg-stone-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <img src="/logo-192.png" alt="Ngôi Nhà Số" className="w-8 h-8 rounded-xl object-cover shrink-0" />
            <div>
              <h2 className="text-sm font-bold">{mode === 'login' ? 'Đăng nhập Ngôi Nhà Số' : 'Tạo tài khoản mới'}</h2>
              <p className="text-[11px] text-stone-300">
                {mode === 'register' && accountType === 'contractor'
                  ? 'Tặng ngay 30 ngày dùng thử gói Nhà thầu Chuyên nghiệp'
                  : 'Thiết kế nhà 3D, lưu mẫu & quản lý công trình'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-stone-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-3.5 overflow-y-auto">
          <div className="grid grid-cols-2 bg-stone-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                mode === 'login' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
              }`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                mode === 'register' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
              }`}
            >
              Đăng ký
            </button>
          </div>

          {/* Lựa chọn loại tài khoản khi đăng ký — nổi bật gói Nhà thầu Quản lý công trình */}
          {mode === 'register' && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-stone-600">Chọn mục đích sử dụng của bạn:</div>
              <div className="grid grid-cols-1 gap-2">
                {/* Option nổi bật: Nhà thầu / Quản lý công trình */}
                <button
                  type="button"
                  onClick={() => setAccountType('contractor')}
                  className={`relative text-left p-3 rounded-2xl border-2 transition-all cursor-pointer ${
                    accountType === 'contractor'
                      ? 'border-amber-500 bg-gradient-to-r from-amber-50 via-amber-100/70 to-orange-50 shadow-sm ring-2 ring-amber-300/60'
                      : 'border-amber-300/80 bg-amber-50/40 hover:bg-amber-50'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        accountType === 'contractor'
                          ? 'bg-amber-500 text-stone-950 shadow-xs'
                          : 'bg-amber-200/80 text-amber-900'
                      }`}
                    >
                      <HardHat className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-stone-900">
                          Nhà thầu / Quản lý công trình
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-stone-950 text-[10px] font-extrabold">
                          <Gift className="w-3 h-3" />
                          Miễn phí 30 ngày Pro
                        </span>
                      </div>
                      <p className="text-[11px] text-stone-600 leading-snug">
                        Quản lý tiến độ, sổ thu chi, phát sinh, đơn giá riêng &amp; gửi link theo dõi cho chủ nhà.
                      </p>
                    </div>
                    {accountType === 'contractor' && (
                      <CheckCircle2 className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    )}
                  </div>
                </button>

                {/* Option cơ bản: Chủ nhà cá nhân */}
                <button
                  type="button"
                  onClick={() => setAccountType('user')}
                  className={`text-left p-2.5 rounded-2xl border-2 transition-all cursor-pointer ${
                    accountType === 'user'
                      ? 'border-stone-900 bg-stone-50 shadow-2xs'
                      : 'border-stone-200 bg-white hover:border-stone-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        accountType === 'user' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'
                      }`}
                    >
                      <Home className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold text-stone-900">Chủ nhà cá nhân</div>
                      <div className="text-[11px] text-stone-500">
                        Thiết kế nhà 3D bằng AI, phối màu sơn &amp; lưu mẫu nhà yêu thích.
                      </div>
                    </div>
                    {accountType === 'user' && (
                      <CheckCircle2 className="w-4 h-4 text-stone-900 shrink-0" />
                    )}
                  </div>
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium">{error}</div>
          )}

          {/* Google / Gmail Sign-In & Sign-Up (100% thuần Việt) */}
          <div className="space-y-2">
            {googleClientId ? (
              <div className="flex flex-col items-center">
                <div className="relative w-full h-[44px] rounded-xl border border-stone-300 bg-white hover:bg-stone-50 transition-colors overflow-hidden flex items-center justify-center shadow-2xs">
                  {/* Giao diện nút thuần Việt hiển thị cho người dùng */}
                  <div className="pointer-events-none flex items-center justify-center gap-2.5 text-sm font-semibold text-stone-800">
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.89c2.28-2.1 3.53-5.19 3.53-8.87z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.89-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.26v3.11A12 12 0 0 0 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.29a7.2 7.2 0 0 1 0-4.58V6.6H1.26a12 12 0 0 0 0 10.8l4.02-3.11z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.26 6.6l4.02 3.11c.95-2.85 3.6-4.96 6.72-4.96z"
                      />
                    </svg>
                    <span>
                      {mode === 'register' ? 'Đăng ký nhanh bằng Google' : 'Đăng nhập bằng Google'}
                    </span>
                  </div>
                  {/* Lớp nút Google GSI thật trong suốt phủ lên để nhận click chuẩn xác */}
                  <div
                    ref={googleBtnRef}
                    className="absolute inset-0 opacity-[0.001] flex items-center justify-center cursor-pointer"
                  />
                </div>
                {(!googleReady || googleLoading) && (
                  <div className="flex items-center gap-2 text-xs text-stone-500 py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{googleLoading ? 'Đang xác thực Gmail...' : 'Đang tải nút Google...'}</span>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setError(
                    'Chưa cấu hình GOOGLE_CLIENT_ID trên máy chủ (ai-house-api/.env). Vui lòng thêm GOOGLE_CLIENT_ID để kích hoạt đăng ký bằng Gmail.'
                  )
                }
                className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-stone-50 border border-stone-300 text-stone-800 text-xs font-bold flex items-center justify-center gap-2.5 shadow-xs transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                <span>{mode === 'register' ? 'Đăng ký nhanh bằng Gmail (Google)' : 'Tiếp tục bằng Gmail (Google)'}</span>
              </button>
            )}

            <div className="flex items-center gap-3 pt-1">
              <div className="flex-1 h-px bg-stone-200" />
              <span className="text-[10px] font-semibold uppercase text-stone-400">hoặc bằng Email</span>
              <div className="flex-1 h-px bg-stone-200" />
            </div>
          </div>

          {mode === 'register' && (
            <>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700">Họ và tên</span>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                  />
                </div>
              </label>

              {accountType === 'contractor' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-stone-700">Tên Công ty / Đội thầu</span>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-amber-600 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="VD: Xây dựng Minh Phát"
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-amber-300 bg-amber-50/30 text-sm focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-stone-700">Số điện thoại</span>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-amber-600 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        placeholder="09xx xxx xxx"
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-amber-300 bg-amber-50/30 text-sm focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </label>
                </div>
              )}
            </>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-stone-700">
              {mode === 'login' ? 'Email hoặc Tên đăng nhập' : 'Email'}
            </span>
            <div className="relative">
              <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={mode === 'register' ? 'email' : 'text'}
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Nhập email hoặc tên đăng nhập"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
              />
            </div>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-stone-700">Mật khẩu</span>
            <div className="relative">
              <Lock className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
              />
            </div>
          </label>

          <button
            type="submit"
            disabled={loading}
            className={`w-full py-3 rounded-xl disabled:opacity-60 text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
              mode === 'register' && accountType === 'contractor'
                ? 'bg-amber-500 hover:bg-amber-600 text-stone-950 shadow-sm'
                : 'bg-stone-900 hover:bg-stone-800 text-white'
            }`}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'login' ? (
              'Đăng nhập'
            ) : accountType === 'contractor' ? (
              <>
                <HardHat className="w-4 h-4" />
                Đăng ký Nhà thầu · Nhận 30 ngày Pro
              </>
            ) : (
              'Tạo tài khoản'
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
