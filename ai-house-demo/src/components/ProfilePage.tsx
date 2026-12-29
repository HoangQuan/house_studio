import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Camera,
  CheckCircle2,
  Eye,
  Globe,
  HardHat,
  Heart,
  Home,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Save,
  Sparkles,
  User as UserIcon,
  Wand2,
  X,
} from 'lucide-react';
import {
  AuthUser,
  changeMyPasswordApi,
  fetchMyProfileDesignsApi,
  ProfileDesignItem,
  updateMyProfileApi,
  uploadMyAvatarApi,
} from '../services/authApi';
import { renameDesignApi } from '../services/backendApi';
import {
  ClientProjectCard,
  fetchMyHomeProjects,
  formatDateVN,
  PROJECT_STATUS_LABELS,
} from '../services/companyApi';

interface ProfilePageProps {
  currentUser: AuthUser | null;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
  onOpenLogin: () => void;
  onBackHome: () => void;
  onStartStudio: () => void;
  onOpenDesign: (designKey: string) => void;
  onEditDesign?: (designId: string) => void;
  onOpenClientProgress?: (shareToken: string) => void;
  onOpenCompanyPortal?: () => void;
}

type ProfileTab = 'designs' | 'likes' | 'info' | 'password';

export const ProfilePage: React.FC<ProfilePageProps> = ({
  currentUser,
  onUserUpdated,
  onLogout,
  onOpenLogin,
  onBackHome,
  onStartStudio,
  onOpenDesign,
  onEditDesign,
  onOpenClientProgress,
  onOpenCompanyPortal,
}) => {
  const [activeTab, setActiveTab] = useState<ProfileTab>('designs');
  const [myDesigns, setMyDesigns] = useState<ProfileDesignItem[]>([]);
  const [likedDesigns, setLikedDesigns] = useState<ProfileDesignItem[]>([]);
  const [myHomeProjects, setMyHomeProjects] = useState<ClientProjectCard[]>([]);
  const [loadingDesigns, setLoadingDesigns] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  const handleSaveRename = async (designId: string) => {
    const nextName = renameDraft.trim();
    if (!nextName || savingRename) return;
    setSavingRename(true);
    try {
      const updated = await renameDesignApi(designId, nextName);
      if (updated) {
        setMyDesigns((prev) => prev.map((d) => (d.id === designId ? { ...d, name: updated.name } : d)));
        setLikedDesigns((prev) => prev.map((d) => (d.id === designId ? { ...d, name: updated.name } : d)));
        setRenamingId(null);
      }
    } finally {
      setSavingRename(false);
    }
  };

  // Profile info form
  const [fullName, setFullName] = useState(currentUser?.full_name || '');
  const [phoneNumber, setPhoneNumber] = useState(currentUser?.phone_number || '');
  const [address, setAddress] = useState(currentUser?.address || '');
  const [companyName, setCompanyName] = useState(currentUser?.company_name || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [savingInfo, setSavingInfo] = useState(false);
  const [infoNotice, setInfoNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Avatar upload
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!currentUser) return;
    setFullName(currentUser.full_name || '');
    setPhoneNumber(currentUser.phone_number || '');
    setAddress(currentUser.address || '');
    setCompanyName(currentUser.company_name || '');
    setBio(currentUser.bio || '');
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    setLoadingDesigns(true);
    fetchMyProfileDesignsApi()
      .then((res) => {
        if (cancelled) return;
        setMyDesigns(res.my_designs || []);
        setLikedDesigns(res.liked_designs || []);
      })
      .catch(() => {
        // ignore
      })
      .finally(() => {
        if (!cancelled) setLoadingDesigns(false);
      });
    fetchMyHomeProjects()
      .then((rows) => {
        if (!cancelled) setMyHomeProjects(rows || []);
      })
      .catch(() => {
        if (!cancelled) setMyHomeProjects([]);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setInfoNotice(null);
    try {
      const updated = await uploadMyAvatarApi(file);
      onUserUpdated(updated);
      setInfoNotice({ type: 'ok', text: 'Đã cập nhật ảnh đại diện thành công!' });
    } catch (err) {
      setInfoNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Tải ảnh đại diện thất bại.',
      });
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInfo(true);
    setInfoNotice(null);
    try {
      const updated = await updateMyProfileApi({
        full_name: fullName.trim(),
        phone_number: phoneNumber.trim(),
        address: address.trim(),
        company_name: companyName.trim(),
        bio: bio.trim(),
      });
      onUserUpdated(updated);
      setInfoNotice({ type: 'ok', text: 'Đã lưu thông tin cá nhân thành công!' });
    } catch (err) {
      setInfoNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể cập nhật thông tin.',
      });
    } finally {
      setSavingInfo(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordNotice(null);
    if (newPassword.length < 6) {
      setPasswordNotice({ type: 'err', text: 'Mật khẩu mới cần ít nhất 6 ký tự.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice({ type: 'err', text: 'Xác nhận mật khẩu mới chưa khớp.' });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await changeMyPasswordApi(currentPassword, newPassword);
      setPasswordNotice({ type: 'ok', text: res.message || 'Đổi mật khẩu thành công!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Đổi mật khẩu thất bại.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-stone-900 text-amber-400 flex items-center justify-center shadow-lg">
          <UserIcon className="w-8 h-8" />
        </div>
        <h1 className="text-xl font-extrabold text-stone-900">Trang cá nhân Ngôi Nhà Số</h1>
        <p className="text-sm text-stone-500 max-w-sm">
          Đăng nhập để quản lý thông tin cá nhân, xem danh sách thiết kế nhà của bạn và các mẫu nhà đã thả tim.
        </p>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBackHome}
            className="px-4 py-2.5 rounded-xl bg-white border border-stone-200 text-stone-700 text-xs font-semibold hover:bg-stone-100 cursor-pointer"
          >
            Về trang chủ
          </button>
          <button
            type="button"
            onClick={onOpenLogin}
            className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
          >
            Đăng nhập ngay
          </button>
        </div>
      </div>
    );
  }

  const initials = (currentUser.full_name || currentUser.email || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((s) => s[0]?.toUpperCase())
    .join('');

  const renderDesignGrid = (items: ProfileDesignItem[], emptyTitle: string, emptySub: string) => {
    if (loadingDesigns) {
      return (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-stone-500">
          <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
          Đang tải danh sách thiết kế...
        </div>
      );
    }
    if (items.length === 0) {
      return (
        <div className="py-12 text-center bg-white rounded-2xl border border-stone-200 space-y-3">
          <Home className="w-8 h-8 text-stone-300 mx-auto" />
          <div>
            <p className="text-sm font-bold text-stone-800">{emptyTitle}</p>
            <p className="text-xs text-stone-500 mt-1">{emptySub}</p>
          </div>
          <button
            type="button"
            onClick={onStartStudio}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-amber-400" /> Tạo thiết kế nhà mới
          </button>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((item) => (
          <div
            key={`${item.design_key}-${item.id}`}
            onClick={() => onOpenDesign(item.design_key)}
            className="group bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs hover:shadow-md hover:border-amber-300 transition-all cursor-pointer flex flex-col"
          >
            <div className="relative h-44 bg-stone-100 overflow-hidden">
              {item.thumbnail_url ? (
                <img
                  src={item.thumbnail_url}
                  alt={item.name}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-stone-400 text-xs">
                  <Home className="w-8 h-8 opacity-40" />
                </div>
              )}
              <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                {item.is_template ? (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/95 text-white text-[10px] font-bold">
                    Mẫu tham khảo
                  </span>
                ) : item.is_public ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600/90 text-white text-[10px] font-bold">
                    <Globe className="w-2.5 h-2.5" /> Công khai
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-900/80 text-white text-[10px] font-bold">
                    <Lock className="w-2.5 h-2.5" /> Riêng tư
                  </span>
                )}
              </div>
            </div>

            <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
              <div>
                {renamingId === item.id ? (
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveRename(item.id);
                        } else if (e.key === 'Escape') {
                          setRenamingId(null);
                        }
                      }}
                      autoFocus
                      maxLength={160}
                      className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-amber-400 text-xs font-bold text-stone-900 bg-amber-50/40 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                    <button
                      type="button"
                      disabled={savingRename}
                      onClick={() => handleSaveRename(item.id)}
                      className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer shrink-0"
                    >
                      {savingRename ? '...' : 'Lưu'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingId(null)}
                      className="p-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-600 cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <h3 className="font-bold text-sm text-stone-900 line-clamp-1 group-hover:text-amber-800 transition-colors">
                    {item.name}
                  </h3>
                )}
                {item.specs_label && (
                  <p className="text-[11px] font-semibold text-amber-800 mt-0.5">{item.specs_label}</p>
                )}
              </div>
              <div className="space-y-2 pt-2 border-t border-stone-100">
                <div className="flex items-center justify-between text-[11px] text-stone-500">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5" /> {item.view_count}
                    </span>
                    <span className="inline-flex items-center gap-1 text-rose-500 font-semibold">
                      <Heart className="w-3.5 h-3.5 fill-rose-500" /> {item.like_count}
                    </span>
                  </div>
                  <span className="font-semibold text-stone-700 group-hover:text-amber-700">Xem 3D →</span>
                </div>
                {!item.is_template && activeTab === 'designs' && (
                  <div
                    className="flex items-center gap-1.5 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {onEditDesign && (
                      <button
                        type="button"
                        onClick={() => onEditDesign(item.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        <Wand2 className="w-3 h-3 text-amber-400" />
                        Chỉnh sửa
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(item.id);
                        setRenameDraft(item.name);
                      }}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-bold cursor-pointer transition-colors"
                    >
                      <Pencil className="w-3 h-3" />
                      Đổi tên
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-stone-900 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200 px-4 sm:px-6 py-2.5">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Trang chủ</span>
            </button>
            <span className="font-bold text-sm text-stone-900">Trang cá nhân</span>
          </div>
          <div className="flex items-center gap-2">
            {(currentUser.role === 'COMPANY_ADMIN' || currentUser.role === 'ADMIN') && onOpenCompanyPortal && (
              <button
                type="button"
                onClick={onOpenCompanyPortal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-extrabold ring-2 ring-amber-300/70 shadow-sm transition-all cursor-pointer"
              >
                <HardHat className="w-3.5 h-3.5" />
                <span>Quản lý công trình</span>
              </button>
            )}
            <button
              type="button"
              onClick={onStartStudio}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Thiết kế mới</span>
              <span className="sm:hidden">3D</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Profile Header Card */}
        <section className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              {currentUser.avatar_url ? (
                <img
                  src={currentUser.avatar_url}
                  alt={currentUser.full_name}
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-amber-300 shadow-sm"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-stone-800 to-stone-950 text-amber-400 font-extrabold text-2xl flex items-center justify-center shadow-sm">
                  {initials}
                </div>
              )}
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                title="Đổi ảnh đại diện"
                className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-amber-400 hover:bg-amber-300 text-stone-950 border-2 border-white flex items-center justify-center shadow-md cursor-pointer disabled:opacity-60"
              >
                {uploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={handleAvatarChange}
              />
            </div>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold text-stone-900">{currentUser.full_name}</h1>
                <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                  {currentUser.role === 'ADMIN'
                    ? 'Quản trị viên'
                    : currentUser.role === 'COMPANY_ADMIN'
                    ? 'Đối tác'
                    : 'Thành viên'}
                </span>
              </div>
              <p className="text-xs text-stone-500">{currentUser.email}</p>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-600 pt-0.5">
                {currentUser.phone_number && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-stone-400" /> {currentUser.phone_number}
                  </span>
                )}
                {currentUser.address && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-stone-400" /> {currentUser.address}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:min-w-[230px]">
            <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200 text-center">
              <div className="text-xl font-extrabold text-stone-900">{myDesigns.length}</div>
              <div className="text-[11px] text-stone-500 font-medium">Thiết kế của tôi</div>
            </div>
            <div className="p-3 rounded-2xl bg-rose-50/70 border border-rose-200 text-center">
              <div className="text-xl font-extrabold text-rose-600">{likedDesigns.length}</div>
              <div className="text-[11px] text-rose-700 font-medium">Mẫu đã thích</div>
            </div>
          </div>
        </section>

        {/* Lối vào nhanh Quản lý công trình (nổi bật nhẹ dành cho chủ công trình / nhà thầu) */}
        {(currentUser.role === 'COMPANY_ADMIN' || currentUser.role === 'ADMIN') && onOpenCompanyPortal && (
          <section className="rounded-3xl bg-gradient-to-r from-amber-50 via-amber-100/70 to-orange-50 border-2 border-amber-300/90 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-amber-400 text-stone-950 flex items-center justify-center shadow-sm shrink-0">
                <HardHat className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm sm:text-base font-extrabold text-stone-900">
                  Không gian Quản lý Công trình
                </div>
                <p className="text-xs text-stone-600 mt-0.5">
                  Theo dõi lịch trình mốc thi công, sổ thu chi, danh bạ khách hàng – nhà cung cấp, đơn giá và kho vật phẩm riêng.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenCompanyPortal}
              className="px-4 py-2.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-amber-300 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer shrink-0 transition-colors"
            >
              <HardHat className="w-4 h-4" />
              Mở Quản lý công trình →
            </button>
          </section>
        )}

        {/* Công trình thi công đang gắn với tài khoản Chủ nhà (Chỉ xem tiến độ & lịch thanh toán) */}
        {myHomeProjects.length > 0 && (
          <section className="bg-white rounded-3xl border-2 border-emerald-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-stone-900 flex items-center gap-2">
                <HardHat className="w-5 h-5 text-emerald-600" />
                Tiến độ xây nhà của tôi ({myHomeProjects.length})
              </h2>
              <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                Cập nhật trực tiếp từ nhà thầu
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {myHomeProjects.map((p) => {
                const st = PROJECT_STATUS_LABELS[p.status] || PROJECT_STATUS_LABELS.in_progress;
                return (
                  <div
                    key={p.project_id}
                    className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-stone-900 text-amber-300 font-mono text-[10px] font-bold">
                          {p.code}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </div>
                      <div className="font-extrabold text-sm text-stone-900">{p.name}</div>
                      <div className="text-xs text-stone-600">
                        Nhà thầu: <strong>{p.company_name}</strong> · {p.floors} tầng · {formatDateVN(p.start_date)} →{' '}
                        {formatDateVN(p.expected_end_date)}
                      </div>
                      <div className="space-y-1 pt-1">
                        <div className="flex justify-between text-xs font-bold text-stone-700">
                          <span>Tiến độ: {p.progress_percent}%</span>
                          <span className="text-stone-500">
                            {p.milestones_completed}/{p.milestones_total} mốc
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-stone-200 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500"
                            style={{ width: `${Math.min(100, p.progress_percent)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                    {p.client_share_token && onOpenClientProgress && (
                      <button
                        type="button"
                        onClick={() => onOpenClientProgress(p.client_share_token!)}
                        className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                      >
                        Xem tiến độ, ảnh hiện trường &amp; thanh toán →
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 bg-white p-1.5 rounded-2xl border border-stone-200 shadow-xs">
          {(
            [
              { id: 'designs', label: `Thiết kế của tôi (${myDesigns.length})`, icon: Home },
              { id: 'likes', label: `Thiết kế đã thích (${likedDesigns.length})`, icon: Heart },
              { id: 'info', label: 'Thông tin cá nhân', icon: UserIcon },
              { id: 'password', label: 'Đổi mật khẩu', icon: KeyRound },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-amber-400' : ''}`} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        {activeTab === 'designs' &&
          renderDesignGrid(
            myDesigns,
            'Bạn chưa lưu thiết kế nhà nào',
            'Hãy vào Studio để lên ý tưởng và lưu lại các phương án ngôi nhà mơ ước của bạn.'
          )}

        {activeTab === 'likes' &&
          renderDesignGrid(
            likedDesigns,
            'Bạn chưa thả tim thiết kế nào',
            'Khám phá thư viện mẫu và các thiết kế công khai từ cộng đồng để lưu lại ý tưởng yêu thích.'
          )}

        {activeTab === 'info' && (
          <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 shadow-xs max-w-2xl">
            <h2 className="text-base font-extrabold text-stone-900 mb-4">Cập nhật thông tin cá nhân</h2>
            {infoNotice && (
              <div
                className={`mb-4 p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  infoNotice.type === 'ok'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border border-red-200 text-red-800'
                }`}
              >
                {infoNotice.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                <span>{infoNotice.text}</span>
              </div>
            )}
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-stone-700">Họ và tên</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-stone-700">Số điện thoại</span>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="VD: 0912 345 678"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700">Địa chỉ</span>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="VD: Quận Cầu Giấy, Hà Nội"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-stone-400" /> Công ty / Đơn vị (tùy chọn)
                </span>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="VD: Công ty Cổ phần Công nghệ ICI"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700">Giới thiệu ngắn</span>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Chia sẻ ngắn về sở thích kiến trúc hoặc dự án nhà sắp xây của bạn..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                />
              </label>

              <button
                type="submit"
                disabled={savingInfo}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {savingInfo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4 text-amber-400" />}
                Lưu thay đổi
              </button>
            </form>
          </section>
        )}

        {activeTab === 'password' && (
          <section className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 shadow-xs max-w-lg">
            <h2 className="text-base font-extrabold text-stone-900 mb-1">Đổi mật khẩu</h2>
            <p className="text-xs text-stone-500 mb-4">
              Sử dụng mật khẩu mạnh tối thiểu 6 ký tự để bảo vệ các thiết kế nhà của bạn.
            </p>
            {passwordNotice && (
              <div
                className={`mb-4 p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  passwordNotice.type === 'ok'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border border-red-200 text-red-800'
                }`}
              >
                {passwordNotice.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                <span>{passwordNotice.text}</span>
              </div>
            )}
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700">Mật khẩu hiện tại</span>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700">Mật khẩu mới</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700">Nhập lại mật khẩu mới</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-stone-900"
                />
              </label>
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {savingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4 text-amber-400" />}
                Cập nhật mật khẩu
              </button>
            </form>
          </section>
        )}
      </main>
    </div>
  );
};
