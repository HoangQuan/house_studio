import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Box,
  Building2,
  Calculator,
  CheckCircle2,
  Crown,
  Edit3,
  Eye,
  EyeOff,
  ExternalLink,
  FolderKanban,
  Globe,
  HardHat,
  Heart,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdminAILogItem,
  AdminCatalogItem,
  adminCreateCatalogAsset,
  adminCreatePricingMaterial,
  adminCreateTemplate,
  adminCreateUser,
  adminDeleteCatalogAsset,
  adminDeleteDesign,
  adminDeletePricingMaterial,
  adminDeleteTemplate,
  AdminDesignItem,
  adminGetAIQuota,
  adminGetStats,
  adminListCatalog,
  adminListDesigns,
  adminListLogs,
  adminListPricingMaterials,
  adminListTemplates,
  adminListUsers,
  AdminStats,
  AdminTemplateItem,
  adminUpdateAIQuota,
  adminUpdateCatalogAsset,
  adminUpdateDesign,
  adminUpdatePricingMaterial,
  adminUpdateTemplate,
  adminUpdateUser,
  adminUploadImage,
  adminUploadModel,
  AuthUser,
  PricingMaterialItem,
  UserRole,
} from '../services/authApi';

import { ROOF_TUM_BLOCK_PRESETS, validateRoofTumBlocks } from '../utils/roofTumBlocks';
import { AdminAsset3DPreviewModal, AdminPreviewableAsset } from './AdminAsset3DPreviewModal';
import { AdminPlanMatrixTab } from './AdminPlanMatrixTab';

const parseUtcMs = (iso?: string | null): number => {
  if (!iso) return 0;
  const hasTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso);
  const t = Date.parse(hasTz ? iso : `${iso}Z`);
  return Number.isNaN(t) ? 0 : t;
};

const formatVnDateTime = (iso?: string | null): string => {
  if (!iso) return '—';
  const ms = parseUtcMs(iso);
  if (!ms) return iso;
  return new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
};

interface AdminPageProps {
  currentUser: AuthUser | null;
  onBackHome: () => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  onEditTemplateInStudio?: (tpl: AdminTemplateItem) => void;
  onOpenCompanyPortal?: () => void;
}

type AdminTab = 'templates' | 'catalog' | 'pricing' | 'designs' | 'users' | 'plans' | 'logs';

// Locale-safe decimal input: accepts BOTH dot (10.25) and comma (10,25) without browser vi-VN resetting to 025!
const DecimalInput: React.FC<{
  value: number | undefined | null;
  onChangeValue: (val: number | undefined) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  maxDecimals?: number;
}> = ({ value, onChangeValue, placeholder, className, required, maxDecimals = 2 }) => {
  const factor = Math.pow(10, maxDecimals);
  const fmt = (v: number | undefined | null) =>
    v != null && !Number.isNaN(Number(v)) ? String(Math.round(Number(v) * factor) / factor) : '';
  const [text, setText] = useState<string>(() => fmt(value));

  useEffect(() => {
    const parsedLocal = Number(text.replace(',', '.'));
    const incoming = value != null && !Number.isNaN(Number(value)) ? Math.round(Number(value) * factor) / factor : undefined;
    if (incoming === undefined && text.trim() === '') return;
    if (incoming !== undefined && !Number.isNaN(parsedLocal) && Math.round(parsedLocal * factor) / factor === incoming) {
      return;
    }
    setText(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <input
      type="text"
      inputMode="decimal"
      required={required}
      value={text}
      placeholder={placeholder}
      className={className}
      onChange={(e) => {
        // Keep digits and at most one decimal separator (. or ,)
        let raw = e.target.value.replace(/[^0-9.,]/g, '');
        const firstSep = raw.search(/[.,]/);
        if (firstSep >= 0) {
          raw = raw.slice(0, firstSep + 1) + raw.slice(firstSep + 1).replace(/[.,]/g, '');
        }
        setText(raw);
        if (!raw) {
          onChangeValue(undefined);
          return;
        }
        const normalized = raw.replace(',', '.');
        if (normalized === '.' || normalized.endsWith('.')) return;
        const parsed = Number(normalized);
        if (!Number.isNaN(parsed)) {
          onChangeValue(Math.round(parsed * factor) / factor);
        }
      }}
      onBlur={() => {
        const normalized = text.replace(',', '.');
        if (!normalized || normalized === '.') {
          setText('');
          onChangeValue(undefined);
          return;
        }
        const parsed = Number(normalized);
        if (!Number.isNaN(parsed)) {
          const rounded = Math.round(parsed * factor) / factor;
          setText(String(rounded));
          onChangeValue(rounded);
        }
      }}
    />
  );
};

export const AdminPage: React.FC<AdminPageProps> = ({
  currentUser,
  onBackHome,
  onOpenLogin,
  onLogout,
  onEditTemplateInStudio,
  onOpenCompanyPortal,
}) => {
  const [tab, setTab] = useState<AdminTab>('templates');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [templates, setTemplates] = useState<AdminTemplateItem[]>([]);
  const [catalog, setCatalog] = useState<AdminCatalogItem[]>([]);
  const [pricingItems, setPricingItems] = useState<PricingMaterialItem[]>([]);
  const [designs, setDesigns] = useState<AdminDesignItem[]>([]);
  const [designStatusFilter, setDesignStatusFilter] = useState('all');
  const [designVisFilter, setDesignVisFilter] = useState('all');
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [logs, setLogs] = useState<AdminAILogItem[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [assetTypeFilter, setAssetTypeFilter] = useState('all');
  const [catalogTierFilter, setCatalogTierFilter] = useState<'all' | 'free' | 'login' | 'paid'>('all');
  const [pricingCategoryFilter, setPricingCategoryFilter] = useState('all');
  const [optWeightArea, setOptWeightArea] = useState<number>(25);
  const [optWeightDaylight, setOptWeightDaylight] = useState<number>(20);
  const [optWeightCost, setOptWeightCost] = useState<number>(10);
  const [optWeightSaving, setOptWeightSaving] = useState(false);
  const [optWeightMsg, setOptWeightMsg] = useState<string | null>(null);

  useEffect(() => {
    const a = pricingItems.find((p) => p.code === 'opt_weight_area');
    const d = pricingItems.find((p) => p.code === 'opt_weight_daylight');
    const c = pricingItems.find((p) => p.code === 'opt_weight_cost');
    if (a && a.unit_price > 0) setOptWeightArea(a.unit_price);
    if (d && d.unit_price > 0) setOptWeightDaylight(d.unit_price);
    if (c && c.unit_price > 0) setOptWeightCost(c.unit_price);
  }, [pricingItems]);

  const handleSaveOptimizerWeights = async () => {
    setOptWeightSaving(true);
    setOptWeightMsg(null);
    try {
      const specs = [
        { code: 'opt_weight_area', name: 'Trọng số Tối ưu Đất méo: Diện tích & Vùng nêm', value: Math.max(5, Math.min(50, Math.round(optWeightArea))) },
        { code: 'opt_weight_daylight', name: 'Trọng số Tối ưu Đất méo: Ánh sáng & Thông gió', value: Math.max(5, Math.min(50, Math.round(optWeightDaylight))) },
        { code: 'opt_weight_cost', name: 'Trọng số Tối ưu Đất méo: Hiệu quả Chi phí', value: Math.max(5, Math.min(40, Math.round(optWeightCost))) },
      ];
      for (const sp of specs) {
        const existing = pricingItems.find((p) => p.code === sp.code);
        if (existing) {
          await adminUpdatePricingMaterial(existing.id, { unit_price: sp.value, is_active: true });
        } else {
          await adminCreatePricingMaterial({
            code: sp.code,
            name: sp.name,
            category: 'system',
            unit: 'điểm',
            unit_price: sp.value,
            coverage_rate: null,
            description: 'Cấu hình trọng số chấm điểm đa mục tiêu (Pareto Optimizer) cho đất méo.',
            sort_order: 99,
            is_active: true,
          });
        }
      }
      const fresh = await adminListPricingMaterials();
      setPricingItems(fresh);
      setOptWeightMsg('✓ Đã lưu trọng số tối ưu đất méo vào database!');
    } catch (e: unknown) {
      setOptWeightMsg(`Lỗi: ${e instanceof Error ? e.message : 'Không thể lưu'}`);
    } finally {
      setOptWeightSaving(false);
    }
  };

  const getCatalogTier = (meta?: Record<string, unknown>): 'free' | 'login' | 'paid' => {
    const t = meta?.access_tier;
    if (t === 'login' || t === 'paid') return t;
    return 'free';
  };

  const slugifyViKey = (raw: string): string =>
    raw
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);

  const prefixForAssetType = (assetType: string): string => {
    if (assetType === 'wallpaper') return 'wp-';
    if (assetType === 'floor_tile') return 'tile-';
    if (assetType === 'staircase') return 'stair-';
    if (assetType === 'ceiling') return 'ceil-';
    if (assetType === 'wall_art') return 'wall-art-';
    if (assetType === 'roof') return 'roof-';
    if (assetType === 'tum') return 'tum-';
    if (assetType === 'facade') return 'facade-';
    return 'item-';
  };
  const [roleFilter, setRoleFilter] = useState('all');
  const [logStageFilter, setLogStageFilter] = useState('all');
  const [aiDailyLimit, setAiDailyLimit] = useState<number>(-1);
  const [aiDailyLimitInput, setAiDailyLimitInput] = useState<string>('-1');
  const [savingAiQuota, setSavingAiQuota] = useState(false);
  const [aiQuotaSavedMsg, setAiQuotaSavedMsg] = useState<string | null>(null);

  // Edit modals state
  const [editingTpl, setEditingTpl] = useState<Partial<AdminTemplateItem> | null>(null);
  const [editingCat, setEditingCat] = useState<Partial<AdminCatalogItem> | null>(null);
  const [preview3DAsset, setPreview3DAsset] = useState<AdminPreviewableAsset | null>(null);
  const [repeatInputText, setRepeatInputText] = useState<string>('');
  const [metaJsonDraft, setMetaJsonDraft] = useState<string>('');
  const [metaJsonError, setMetaJsonError] = useState<string | null>(null);
  const [editingPrice, setEditingPrice] = useState<Partial<PricingMaterialItem> | null>(null);
  const [uploadingImageFor, setUploadingImageFor] = useState<'template' | 'catalog' | 'catalog-texture' | null>(null);
  const [uploadingModel, setUploadingModel] = useState(false);
  const [showNewUserModal, setShowNewUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<{
    id: string;
    full_name: string;
    email: string;
    phone_number: string;
    address: string;
    company_name: string;
    bio: string;
    role: UserRole;
    plan: string;
    is_active: boolean;
    new_password: string;
  } | null>(null);
  const [savingUserEdit, setSavingUserEdit] = useState(false);
  const [userEditError, setUserEditError] = useState<string | null>(null);
  const [newUserForm, setNewUserForm] = useState({
    full_name: '',
    email: '',
    password: '',
    role: 'USER' as UserRole,
    company_name: '',
    plan: 'free',
  });
  const [selectedLog, setSelectedLog] = useState<AdminAILogItem | null>(null);

  const isAuthorized = Boolean(currentUser && currentUser.role === 'ADMIN');

  const loadData = useCallback(async () => {
    if (!isAuthorized) return;
    setLoading(true);
    setError(null);
    try {
      const [st] = await Promise.all([adminGetStats()]);
      setStats(st);
      if (tab === 'templates') {
        setTemplates(await adminListTemplates(searchQ));
      } else if (tab === 'catalog') {
        setCatalog(await adminListCatalog(assetTypeFilter, searchQ));
      } else if (tab === 'pricing') {
        setPricingItems(await adminListPricingMaterials(pricingCategoryFilter, searchQ));
      } else if (tab === 'designs') {
        const dRows = await adminListDesigns(searchQ, designStatusFilter, designVisFilter);
        setDesigns([...dRows].sort((a, b) => parseUtcMs(b.updated_at) - parseUtcMs(a.updated_at)));
      } else if (tab === 'users') {
        const uRows = await adminListUsers(roleFilter, searchQ);
        setUsers([...uRows].sort((a, b) => parseUtcMs(b.created_at) - parseUtcMs(a.created_at)));
      } else if (tab === 'logs') {
        const [logRows, quotaRes] = await Promise.all([
          adminListLogs(logStageFilter),
          adminGetAIQuota().catch(() => ({ daily_limit: -1 })),
        ]);
        setLogs([...logRows].sort((a, b) => parseUtcMs(b.created_at) - parseUtcMs(a.created_at)));
        setAiDailyLimit(quotaRes.daily_limit);
        setAiDailyLimitInput(String(quotaRes.daily_limit));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được dữ liệu quản trị (kiểm tra backend ai-house-api).');
    } finally {
      setLoading(false);
    }
  }, [isAuthorized, tab, searchQ, assetTypeFilter, pricingCategoryFilter, designStatusFilter, designVisFilter, roleFilter, logStageFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!isAuthorized || !currentUser) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-stone-900 text-amber-400 flex items-center justify-center shadow-md">
          <Shield className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-extrabold text-stone-900">Trang Quản trị Hệ thống Ngôi Nhà Số</h1>
        <p className="text-sm text-stone-600 max-w-md leading-relaxed">
          {currentUser?.role === 'COMPANY_ADMIN' ? (
            <>
              Trang Quản trị Hệ thống chỉ dành cho <strong>Quản trị viên hệ thống</strong>. Tài khoản{' '}
              <strong>Công ty / Nhà thầu</strong> vui lòng quản lý công trình, khách hàng, nhà cung cấp và đơn giá riêng tại{' '}
              <strong>Cổng Quản lý Công trình</strong>.
            </>
          ) : (
            <>
              Vui lòng đăng nhập bằng tài khoản <strong>Quản trị viên hệ thống</strong> để quản lý mẫu nhà, vật phẩm 3D, người dùng, gói dịch vụ và lịch sử hoạt động.
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {currentUser?.role === 'COMPANY_ADMIN' && onOpenCompanyPortal ? (
            <button
              type="button"
              onClick={onOpenCompanyPortal}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
            >
              <HardHat className="w-4 h-4" />
              Mở Cổng Quản lý Công trình
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
            >
              Đăng nhập tài khoản ADMIN
            </button>
          )}
          <button
            type="button"
            onClick={onBackHome}
            className="px-4 py-2.5 rounded-xl bg-white border border-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
          >
            ← Về trang chủ
          </button>
        </div>
      </div>
    );
  }

  const handleUploadThumbnail = async (file: File | undefined, target: 'template' | 'catalog' | 'catalog-texture') => {
    if (!file) return;
    setUploadingImageFor(target);
    setError(null);
    try {
      const res = await adminUploadImage(file, target === 'template' ? 'templates' : 'catalog');
      if (target === 'template') {
        setEditingTpl((prev) => (prev ? { ...prev, thumbnail_url: res.url } : prev));
      } else if (target === 'catalog-texture') {
        setEditingCat((prev) =>
          prev
            ? {
                ...prev,
                metadata_json: {
                  ...(prev.metadata_json || {}),
                  texture_url: res.url,
                },
              }
            : prev
        );
      } else {
        setEditingCat((prev) => (prev ? { ...prev, thumbnail_url: res.url } : prev));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload ảnh thất bại');
    } finally {
      setUploadingImageFor(null);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTpl) return;
    try {
      if (editingTpl.id) {
        await adminUpdateTemplate(editingTpl.id, editingTpl);
      } else {
        await adminCreateTemplate(editingTpl);
      }
      setEditingTpl(null);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu mẫu nhà thất bại');
    }
  };

  const handleSaveCatalog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCat) return;
    try {
      const cleanedMeta = { ...(editingCat.metadata_json || {}) };
      if (cleanedMeta.texture_repeat_m != null && !Number.isNaN(Number(cleanedMeta.texture_repeat_m))) {
        cleanedMeta.texture_repeat_m = Math.round(Number(cleanedMeta.texture_repeat_m) * 100) / 100;
      }
      if (metaJsonError) {
        setError(`Lỗi metadata_json: ${metaJsonError}`);
        return;
      }
      if ((editingCat.asset_type === 'tum' || editingCat.asset_type === 'roof') && cleanedMeta.blocks != null) {
        const blkCheck = validateRoofTumBlocks(cleanedMeta.blocks);
        if (!blkCheck.valid) {
          setMetaJsonError(blkCheck.errors[0]);
          setError(`Lỗi cấu trúc blocks: ${blkCheck.errors[0]}`);
          return;
        }
        cleanedMeta.blocks = blkCheck.blocks;
      }
      const payload = { ...editingCat, metadata_json: cleanedMeta };
      if (payload.id) {
        await adminUpdateCatalogAsset(payload.id, payload);
      } else {
        await adminCreateCatalogAsset(payload);
      }
      setEditingCat(null);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu vật phẩm thất bại');
    }
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPrice) return;
    try {
      if (editingPrice.id) {
        await adminUpdatePricingMaterial(editingPrice.id, editingPrice);
      } else {
        await adminCreatePricingMaterial(editingPrice);
      }
      setEditingPrice(null);
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu đơn giá thất bại');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminCreateUser(newUserForm);
      setShowNewUserModal(false);
      setNewUserForm({ full_name: '', email: '', password: '', role: 'USER', company_name: '', plan: 'free' });
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tạo người dùng thất bại');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-stone-900 flex flex-col">
      {/* Top Admin Header */}
      <header className="sticky top-0 z-30 bg-stone-900 text-white border-b border-stone-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Trang chủ
            </button>
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-amber-400" />
              <span className="font-bold text-sm">Quản trị Ngôi Nhà Số</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold">
                {currentUser.role}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {onOpenCompanyPortal && (
              <button
                type="button"
                onClick={onOpenCompanyPortal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-stone-950 font-extrabold transition-colors cursor-pointer shadow-xs"
              >
                <HardHat className="w-3.5 h-3.5" />
                <span>Quản lý Công trình</span>
              </button>
            )}
            <span className="hidden sm:inline text-stone-300">{currentUser.email}</span>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-red-500/80 text-xs font-semibold transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Đăng xuất
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* KPI Stats Cards (clickable to jump straight to that tab!) */}
        {stats && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {(
              [
                { label: 'Người dùng', value: stats.total_users, sub: 'Admin / Company / User', targetTab: 'users' as AdminTab },
                { label: 'Mẫu nhà', value: stats.total_templates, sub: 'Đang lưu trong DB', targetTab: 'templates' as AdminTab },
                { label: 'Vật phẩm & Vật liệu', value: stats.total_catalog_assets, sub: 'Đồ 3D, Cầu thang, Tranh', targetTab: 'catalog' as AdminTab },
                { label: 'Thiết kế đã lưu', value: stats.total_designs, sub: 'Gồm cả bản nháp · Bấm xem', targetTab: 'designs' as AdminTab },
                {
                  label: 'Lượt gọi AI',
                  value: stats.total_ai_calls,
                  sub: `${stats.failed_ai_calls} lỗi · ${(stats.total_input_tokens + stats.total_output_tokens).toLocaleString()} tok`,
                  targetTab: 'logs' as AdminTab,
                },
              ]
            ).map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => {
                  setTab(card.targetTab);
                  setSearchQ('');
                }}
                className={`text-left bg-white rounded-2xl border p-4 shadow-xs transition-all cursor-pointer ${
                  tab === card.targetTab
                    ? 'border-amber-400 ring-2 ring-amber-200/70'
                    : 'border-stone-200 hover:border-stone-400'
                }`}
              >
                <div className="text-[11px] font-semibold text-stone-500">{card.label}</div>
                <div className="text-2xl font-extrabold text-stone-900 mt-0.5">{card.value}</div>
                <div className="text-[10px] text-stone-400 mt-0.5">{card.sub}</div>
              </button>
            ))}
          </div>
        )}

        {/* Navigation Tabs + Toolbar */}
        <div className="bg-white rounded-2xl border border-stone-200 p-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['templates', Building2, 'Mẫu nhà'],
                ['catalog', Box, 'Vật phẩm & Vật liệu'],
                ['pricing', Calculator, 'Đơn giá & Dự toán'],
                ['designs', FolderKanban, `Thiết kế (${stats?.total_designs ?? designs.length})`],
                ['users', Users, 'Người dùng'],
                ...(currentUser.role === 'ADMIN' ? ([['plans', Crown, 'Gói & Ma trận quyền']] as const) : []),
                ['logs', Activity, 'Lịch sử AI Logs'],
              ] as const
            ).map(([id, Icon, lbl]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setSearchQ('');
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  tab === id ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab !== 'logs' && tab !== 'plans' && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Tìm kiếm..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-stone-200 text-xs w-48 focus:outline-none focus:border-stone-900"
                />
              </div>
            )}

            {tab === 'catalog' && (
              <>
                <select
                  value={assetTypeFilter}
                  onChange={(e) => setAssetTypeFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
                >
                  <option value="all">Tất cả loại</option>
                  <option value="furniture">Đồ nội thất</option>
                  <option value="staircase">Cầu thang</option>
                  <option value="wall_art">Tranh treo tường</option>
                  <option value="wallpaper">Giấy dán tường</option>
                  <option value="floor_tile">Đá hoa &amp; Sàn</option>
                  <option value="ceiling">Trần nhà</option>
                  <option value="roof">Mái nhà</option>
                  <option value="tum">Tầng Tum &amp; Sân thượng</option>
                  <option value="facade">Mặt tiền nghệ thuật</option>
                </select>
                <select
                  value={catalogTierFilter}
                  onChange={(e) => setCatalogTierFilter(e.target.value as 'all' | 'free' | 'login' | 'paid')}
                  className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
                >
                  <option value="all">Mọi quyền dùng</option>
                  <option value="free">🟢 Miễn phí (Free)</option>
                  <option value="login">🔵 Cần đăng nhập</option>
                  <option value="paid">👑 Trả phí (PRO)</option>
                </select>
              </>
            )}

            {tab === 'pricing' && (
              <select
                value={pricingCategoryFilter}
                onChange={(e) => setPricingCategoryFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
              >
                <option value="all">Tất cả nhóm giá</option>
                <option value="paint">Sơn &amp; Định mức</option>
                <option value="construction">Xây dựng trọn gói</option>
                <option value="finishing">Hoàn thiện (Sàn/Trần)</option>
                <option value="addon">Hạng mục thêm (Thang máy/Pin/Hồ bơi)</option>
              </select>
            )}

            {tab === 'designs' && (
              <>
                <select
                  value={designStatusFilter}
                  onChange={(e) => setDesignStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="saved">Đã lưu (saved)</option>
                  <option value="draft">Bản nháp (draft)</option>
                  <option value="published">Công bố (published)</option>
                </select>
                <select
                  value={designVisFilter}
                  onChange={(e) => setDesignVisFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
                >
                  <option value="all">Tất cả hiển thị</option>
                  <option value="public">Công khai</option>
                  <option value="private">Riêng tư</option>
                </select>
              </>
            )}

            {tab === 'users' && (
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
              >
                <option value="all">Tất cả vai trò</option>
                <option value="ADMIN">ADMIN</option>
                <option value="COMPANY_ADMIN">COMPANY_ADMIN</option>
                <option value="USER">USER</option>
              </select>
            )}

            {tab === 'logs' && (
              <select
                value={logStageFilter}
                onChange={(e) => setLogStageFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
              >
                <option value="all">Tất cả bước AI</option>
                <option value="step1_analyze">Bước 1: Phân tích</option>
                <option value="step2_chat">Bước 2: Chat sửa 3D</option>
                <option value="image_composite">Ghép ảnh thật</option>
              </select>
            )}

            <button
              type="button"
              onClick={loadData}
              className="p-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
              title="Tải lại"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {tab === 'templates' && (
              <button
                type="button"
                onClick={() =>
                  setEditingTpl({
                    slug: '',
                    name: '',
                    category: 'townhouse',
                    tag: 'Mẫu mới',
                    summary: '',
                    specs_label: '5×16m • 3 tầng • 3 PN',
                    main_hex: '#F4F3EE',
                    accent_hex: '#B8895C',
                    roof_hex: '#546873',
                    sample_prompt: '',
                    preset_json: { landWidth: 5, landDepth: 16, floors: 3, bedrooms: 3, bathrooms: 2, roofType: 'flat', facadeStyle: 'modern-box' },
                    thumbnail_url: '/static/previews/templates/modern-townhouse-3f.svg',
                    sort_order: templates.length + 1,
                    is_active: true,
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm mẫu
              </button>
            )}

            {tab === 'catalog' && (
              <button
                type="button"
                onClick={() => {
                  setMetaJsonDraft('{}');
                  setMetaJsonError(null);
                  setEditingCat({
                    slug: '',
                    asset_type: 'furniture',
                    category: 'living',
                    kind: '',
                    name: '',
                    description: '',
                    icon: '📦',
                    thumbnail_url: '/static/previews/catalog/item-sofa-set.svg',
                    default_color: '#8B6F52',
                    metadata_json: {},
                    sort_order: catalog.length + 1,
                    is_active: true,
                  });
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm vật phẩm
              </button>
            )}

            {tab === 'pricing' && (
              <button
                type="button"
                onClick={() =>
                  setEditingPrice({
                    code: '',
                    name: '',
                    category: 'paint',
                    unit: 'VNĐ/m²',
                    unit_price: 0,
                    coverage_rate: null,
                    description: '',
                    sort_order: pricingItems.length + 1,
                    is_active: true,
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm đơn giá
              </button>
            )}

            {tab === 'designs' && (
              <>
                <select
                  value={designStatusFilter}
                  onChange={(e) => setDesignStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="saved">Đã lưu (saved)</option>
                  <option value="draft">Bản nháp (draft)</option>
                  <option value="published">Công bố (published)</option>
                </select>
                <select
                  value={designVisFilter}
                  onChange={(e) => setDesignVisFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-stone-200 text-xs bg-white"
                >
                  <option value="all">Tất cả hiển thị</option>
                  <option value="public">Công khai</option>
                  <option value="private">Riêng tư</option>
                </select>
              </>
            )}

            {tab === 'users' && (
              <button
                type="button"
                onClick={() => setShowNewUserModal(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Tạo User
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center justify-between">
            <span>⚠️ {error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ==================== TAB: PLANS & FEATURE MATRIX (SUPER ADMIN ONLY) ==================== */}
        {tab === 'plans' && currentUser.role === 'ADMIN' && <AdminPlanMatrixTab />}

        {/* ==================== TAB 1: TEMPLATES ==================== */}
        {tab === 'templates' && (
          <div className="bg-white rounded-2xl border border-stone-200 overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Ảnh &amp; Tên mẫu</th>
                  <th className="p-3">Phân loại</th>
                  <th className="p-3">Thông số</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {templates.map((t) => (
                  <tr key={t.id} className="hover:bg-stone-50/70">
                    <td className="p-3 flex items-center gap-3">
                      <img
                        src={t.thumbnail_url || `/static/previews/templates/${t.slug}.svg`}
                        alt={t.name}
                        className="w-16 h-11 rounded-lg object-cover bg-stone-100 border border-stone-200 shrink-0"
                      />
                      <div>
                        <div className="font-bold text-stone-900">{t.name}</div>
                        <div className="text-[11px] text-stone-500 font-mono">{t.slug}</div>
                      </div>
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 font-semibold">{t.category}</span>
                      {t.tag && <span className="ml-1 text-[10px] text-amber-700 font-bold">· {t.tag}</span>}
                    </td>
                    <td className="p-3 text-stone-700">{t.specs_label}</td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminUpdateTemplate(t.id, { ...t, is_active: !t.is_active });
                          loadData();
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold cursor-pointer ${
                          t.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'
                        }`}
                      >
                        {t.is_active ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        {t.is_active ? 'Hiển thị' : 'Đang ẩn'}
                      </button>
                    </td>
                    <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                      {onEditTemplateInStudio && (
                        <button
                          type="button"
                          onClick={() => onEditTemplateInStudio(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer align-middle"
                          title="Mở mẫu này trong 3D Studio để sửa kiến trúc, phòng, nội thất và lưu đè lên mẫu gốc"
                        >
                          <Box className="w-3.5 h-3.5" />
                          <span>Sửa 3D</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingTpl(t)}
                        className="p-1.5 rounded-lg bg-stone-100 hover:bg-amber-100 text-stone-700 cursor-pointer align-middle"
                        title="Chỉnh sửa thông tin & ảnh"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!confirm(`Xóa mẫu "${t.name}"?`)) return;
                          await adminDeleteTemplate(t.id);
                          loadData();
                        }}
                        className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer align-middle"
                        title="Xóa"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ==================== TAB 2: CATALOG ASSETS ==================== */}
        {tab === 'catalog' && (
          <div className="bg-white rounded-2xl border border-stone-200 overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Ảnh &amp; Vật phẩm</th>
                  <th className="p-3">Loại / Nhóm</th>
                  <th className="p-3">Quyền sử dụng</th>
                  <th className="p-3">Màu mặc định</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {catalog
                  .filter((c) => catalogTierFilter === 'all' || getCatalogTier(c.metadata_json) === catalogTierFilter)
                  .map((c) => {
                    const tier = getCatalogTier(c.metadata_json);
                    const hasGlb = Boolean(c.metadata_json?.model_url);
                    const hasTextureUrl = Boolean(c.metadata_json?.texture_url);
                    const hasRasterPhoto = /\.(jpe?g|png|webp)(\?.*)?$/i.test(c.thumbnail_url || '');
                    return (
                  <tr key={c.id} className="hover:bg-stone-50/70">
                    <td className="p-3 flex items-center gap-3">
                      <img
                        src={c.thumbnail_url}
                        alt={c.name}
                        className="h-11 w-14 rounded-lg object-contain bg-stone-100 border border-stone-200 shrink-0"
                      />
                      <div>
                        <div className="font-bold text-stone-900 flex items-center gap-1.5 flex-wrap">
                          <span>{c.icon} {c.name}</span>
                          {hasGlb && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">
                              3D .GLB
                            </span>
                          )}
                          {hasTextureUrl && (
                            <span className="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 text-[9px] font-bold">
                              Texture PBR
                              {c.metadata_json?.texture_repeat_m != null
                                ? ` · ${Number(Number(c.metadata_json.texture_repeat_m).toFixed(2))}m`
                                : ''}
                            </span>
                          )}
                          {!hasGlb && !hasTextureUrl && hasRasterPhoto && (
                            <span className="px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 text-[9px] font-bold">
                              Ảnh thật PBR
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-500">{c.description}</div>
                      </div>
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 font-semibold">{c.asset_type}</span>
                      <span className="ml-1 text-stone-500">({c.category})</span>
                    </td>
                    <td className="p-3">
                      <select
                        value={tier}
                        onChange={async (e) => {
                          const nextTier = e.target.value as 'free' | 'login' | 'paid';
                          await adminUpdateCatalogAsset(c.id, {
                            ...c,
                            metadata_json: { ...(c.metadata_json || {}), access_tier: nextTier },
                          });
                          loadData();
                        }}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          tier === 'paid'
                            ? 'bg-amber-50 text-amber-900 border-amber-300'
                            : tier === 'login'
                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        <option value="free">🟢 Miễn phí</option>
                        <option value="login">🔒 Cần đăng nhập</option>
                        <option value="paid">👑 Trả phí (PRO)</option>
                      </select>
                    </td>
                    <td className="p-3">
                      {c.default_color && (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                          <span
                            className="w-4 h-4 rounded-sm border border-stone-300"
                            style={{ backgroundColor: c.default_color }}
                          />
                          {c.default_color}
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminUpdateCatalogAsset(c.id, { ...c, is_active: !c.is_active });
                          loadData();
                        }}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold cursor-pointer ${
                          c.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'
                        }`}
                      >
                        {c.is_active ? 'Hiển thị' : 'Đang ẩn'}
                      </button>
                    </td>
                    <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        title="Xem hình 3D trực quan"
                        onClick={() => setPreview3DAsset(c)}
                        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] cursor-pointer align-middle"
                      >
                        <Box className="w-3.5 h-3.5" />
                        <span>3D</span>
                      </button>
                      <button
                        type="button"
                        title="Chỉnh sửa"
                        onClick={() => {
                          const meta = { ...(c.metadata_json || {}) };
                          if (meta.texture_repeat_m != null && !Number.isNaN(Number(meta.texture_repeat_m))) {
                            meta.texture_repeat_m = Math.round(Number(meta.texture_repeat_m) * 100) / 100;
                          }
                          setRepeatInputText(
                            meta.texture_repeat_m != null ? String(meta.texture_repeat_m) : ''
                          );
                          setMetaJsonDraft(JSON.stringify(meta, null, 2));
                          setMetaJsonError(null);
                          setEditingCat({ ...c, metadata_json: meta });
                        }}
                        className="p-1.5 rounded-lg bg-stone-100 hover:bg-amber-100 text-stone-700 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!confirm(`Xóa vật phẩm "${c.name}"?`)) return;
                          await adminDeleteCatalogAsset(c.id);
                          loadData();
                        }}
                        className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {/* ==================== TAB: SAVED DESIGNS (USER & GUEST) ==================== */}
        {tab === 'designs' && (
          <div className="bg-white rounded-2xl border border-stone-200 overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Thiết kế</th>
                  <th className="p-3">Người tạo</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3">Hiển thị</th>
                  <th className="p-3">Tương tác</th>
                  <th className="p-3">Cập nhật</th>
                  <th className="p-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {designs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-stone-400">
                      Chưa có thiết kế nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  designs.map((d) => (
                    <tr key={d.id} className="hover:bg-stone-50/70">
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          {d.thumbnail_url ? (
                            <img
                              src={d.thumbnail_url}
                              alt={d.name}
                              className="w-12 h-9 rounded-lg object-cover border border-stone-200 shrink-0"
                            />
                          ) : (
                            <div className="w-12 h-9 rounded-lg bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-400 shrink-0">
                              <Building2 className="w-4 h-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-bold text-stone-900 flex items-center gap-1.5">
                              <span className="max-w-[220px] truncate">{d.name}</span>
                              <span className="px-1.5 py-0.2 rounded bg-stone-100 text-stone-500 text-[10px] font-mono">
                                v{d.current_version}
                              </span>
                            </div>
                            <div className="text-[11px] text-amber-800 font-medium">{d.specs_label}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        {d.user_email || d.user_full_name ? (
                          <div>
                            <div className="font-bold text-stone-900 flex items-center gap-1.5">
                              <span>{d.user_full_name || 'Thành viên'}</span>
                              {d.user_role && (
                                <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[9px] font-bold">
                                  {d.user_role}
                                </span>
                              )}
                            </div>
                            {d.user_email && <div className="text-[11px] text-stone-500">{d.user_email}</div>}
                            {d.user_phone && <div className="text-[10px] text-stone-400">{d.user_phone}</div>}
                            {d.client_ip && (
                              <div className="text-[10px] font-mono text-sky-700 mt-0.5">
                                🌐 IP: {d.client_ip}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="text-stone-500 font-medium">Khách (chưa đăng nhập)</div>
                            {d.guest_session_id && (
                              <div className="text-[10px] font-mono text-stone-400">
                                {d.guest_session_id.slice(0, 14)}…
                              </div>
                            )}
                            {d.client_ip && (
                              <div className="text-[10px] font-mono text-sky-700 mt-0.5">
                                🌐 IP: {d.client_ip}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            d.status === 'saved' || d.status === 'published'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-stone-100 text-stone-600'
                          }`}
                        >
                          {d.status === 'draft' ? 'Bản nháp' : d.status === 'saved' ? 'Đã lưu' : d.status}
                        </span>
                      </td>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={async () => {
                            await adminUpdateDesign(d.id, { is_public: !d.is_public });
                            loadData();
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold cursor-pointer ${
                            d.is_public
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-stone-100 text-stone-600 border border-stone-200'
                          }`}
                        >
                          {d.is_public ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                          {d.is_public ? 'Công khai' : 'Riêng tư'}
                        </button>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <div className="flex items-center gap-2.5 text-[11px] text-stone-600">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="w-3.5 h-3.5 text-stone-400" /> {d.view_count}
                          </span>
                          <span className="inline-flex items-center gap-1 text-rose-600 font-semibold">
                            <Heart className="w-3.5 h-3.5 fill-rose-500" /> {d.like_count}
                          </span>
                        </div>
                      </td>
                      <td className="p-3 text-stone-500 whitespace-nowrap">
                        {formatVnDateTime(d.updated_at)}
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={`/design/${d.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-semibold whitespace-nowrap"
                          >
                            <ExternalLink className="w-3 h-3" /> Xem 3D
                          </a>
                          <button
                            type="button"
                            title="Xóa thiết kế này"
                            onClick={async () => {
                              if (!window.confirm(`Xóa thiết kế "${d.name}"? Hành động này không thể hoàn tác.`)) return;
                              await adminDeleteDesign(d.id);
                              loadData();
                            }}
                            className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* ==================== TAB 3: USERS ==================== */}
        {tab === 'users' && (
          <div className="bg-white rounded-2xl border border-stone-200 overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Người dùng</th>
                  <th className="p-3">Vai trò (Role)</th>
                  <th className="p-3">Liên hệ / Địa chỉ</th>
                  <th className="p-3">Công ty / Gói</th>
                  <th className="p-3">Thống kê</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3">Ngày tạo</th>
                  <th className="p-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  return (
                  <tr key={u.id} className={`hover:bg-stone-50/70 ${isSelf ? 'bg-amber-50/40' : ''}`}>
                    <td className="p-3">
                      <div className="font-bold text-stone-900 flex items-center gap-1.5">
                        <span>{u.full_name}</span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[10px] font-bold">
                            Bạn
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-stone-500">{u.email}</div>
                    </td>
                    <td className="p-3">
                      <select
                        value={u.role}
                        disabled={currentUser.role !== 'ADMIN'}
                        onChange={async (e) => {
                          await adminUpdateUser(u.id, { role: e.target.value as UserRole });
                          loadData();
                        }}
                        className="px-2 py-1 rounded-lg border border-stone-200 text-xs font-bold bg-white"
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="COMPANY_ADMIN">COMPANY_ADMIN</option>
                        <option value="USER">USER</option>
                      </select>
                    </td>
                    <td className="p-3 text-stone-600">
                      <div>{u.phone_number || '—'}</div>
                      <div className="text-[10px] text-stone-400 max-w-[180px] truncate">{u.address || ''}</div>
                    </td>
                    <td className="p-3">
                      <div className="text-stone-700">{u.company_name || '—'}</div>
                      <span className="text-[10px] uppercase font-bold text-amber-700">{u.plan}</span>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-bold w-fit">
                          🏠 {u.design_count ?? 0} thiết kế
                        </span>
                        {(u.role === 'COMPANY_ADMIN' || (u.project_count ?? 0) > 0) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold w-fit">
                            🏗️ {u.project_count ?? 0} công trình
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={async () => {
                          await adminUpdateUser(u.id, { is_active: !u.is_active });
                          loadData();
                        }}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold cursor-pointer disabled:opacity-60 ${
                          u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {u.is_active ? 'Hoạt động' : 'Đã khóa'}
                      </button>
                    </td>
                    <td className="p-3 text-stone-500 whitespace-nowrap">{formatVnDateTime(u.created_at)}</td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setUserEditError(null);
                          setEditingUser({
                            id: u.id,
                            full_name: u.full_name || '',
                            email: u.email || '',
                            phone_number: u.phone_number || '',
                            address: u.address || '',
                            company_name: u.company_name || '',
                            bio: u.bio || '',
                            role: u.role,
                            plan: u.plan || 'free',
                            is_active: u.is_active,
                            new_password: '',
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Edit3 className="w-3 h-3" />
                        Sửa / Đổi MK
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* ==================== TAB: PRICING & MATERIALS ==================== */}
        {tab === 'pricing' && (
          <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-stone-900">⚙️ Trọng số Tối ưu Đất méo (Pareto Optimizer)</h3>
                <p className="text-[11px] text-stone-500">
                  Điều chỉnh trọng số chấm điểm 3 phương án đất méo A/B/C mà không cần sửa code. Áp dụng ngay trên Studio.
                </p>
              </div>
              <button
                type="button"
                disabled={optWeightSaving}
                onClick={handleSaveOptimizerWeights}
                className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {optWeightSaving ? 'Đang lưu...' : 'Lưu trọng số'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2">
                <span className="font-medium text-stone-700">Diện tích &amp; Vùng nêm</span>
                <input
                  type="number"
                  min={5}
                  max={50}
                  value={optWeightArea}
                  onChange={(e) => setOptWeightArea(Number(e.target.value) || 25)}
                  className="w-16 px-2 py-1 rounded-lg border border-stone-300 bg-white text-right font-bold"
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2">
                <span className="font-medium text-stone-700">Ánh sáng &amp; Thông gió</span>
                <input
                  type="number"
                  min={5}
                  max={50}
                  value={optWeightDaylight}
                  onChange={(e) => setOptWeightDaylight(Number(e.target.value) || 20)}
                  className="w-16 px-2 py-1 rounded-lg border border-stone-300 bg-white text-right font-bold"
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2">
                <span className="font-medium text-stone-700">Hiệu quả Chi phí</span>
                <input
                  type="number"
                  min={5}
                  max={40}
                  value={optWeightCost}
                  onChange={(e) => setOptWeightCost(Number(e.target.value) || 10)}
                  className="w-16 px-2 py-1 rounded-lg border border-stone-300 bg-white text-right font-bold"
                />
              </label>
            </div>
            {optWeightMsg && (
              <div className="text-[11px] font-semibold text-emerald-700">{optWeightMsg}</div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 overflow-x-auto shadow-xs">
            <div className="px-4 py-3 bg-amber-50/70 border-b border-amber-200/70 text-xs text-amber-950 flex items-center justify-between gap-2">
              <span>
                💡 Mọi thay đổi đơn giá ở bảng này sẽ áp dụng <strong>ngay lập tức</strong> vào công thức Bóc tách &amp; Dự toán
                ở Bước 4 Studio và Trang chia sẻ thiết kế.
              </span>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Mã (`code`)</th>
                  <th className="p-3">Tên hạng mục / Vật liệu</th>
                  <th className="p-3">Nhóm</th>
                  <th className="p-3 text-right">Đơn giá / Giá trị</th>
                  <th className="p-3">Đơn vị</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {pricingItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-stone-400">
                      Chưa có dữ liệu đơn giá. Hãy chạy <code>alembic upgrade head</code> và khởi động lại backend để nạp 12 hạng mục mặc định.
                    </td>
                  </tr>
                ) : (
                  pricingItems.map((item) => (
                    <tr key={item.id} className="hover:bg-stone-50/70">
                      <td className="p-3 font-mono text-[11px] text-stone-600">{item.code}</td>
                      <td className="p-3">
                        <div className="font-bold text-stone-900">{item.name}</div>
                        {item.description && <div className="text-[11px] text-stone-500 mt-0.5">{item.description}</div>}
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 font-semibold text-[10px] uppercase">
                          {item.category}
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono font-extrabold text-stone-900">
                        {item.unit_price.toLocaleString('vi-VN')}
                      </td>
                      <td className="p-3 text-stone-600">{item.unit}</td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            item.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'
                          }`}
                        >
                          {item.is_active ? 'Đang áp dụng' : 'Tạm ẩn'}
                        </span>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setEditingPrice(item)}
                          className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-700 cursor-pointer"
                          title="Chỉnh sửa đơn giá"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (confirm(`Xóa hạng mục đơn giá "${item.name}"?`)) {
                              await adminDeletePricingMaterial(item.id);
                              loadData();
                            }
                          }}
                          className="p-1.5 rounded-lg hover:bg-red-50 text-red-600 cursor-pointer"
                          title="Xóa"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          </div>
        )}

        {/* ==================== TAB 4: AI CALL LOGS & DAILY QUOTA CONFIG ==================== */}
        {tab === 'logs' && (
          <div className="space-y-4">
            {/* Daily AI Quota Settings Card */}
            <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold text-stone-900">⚙️ Giới hạn lượt gọi AI / ngày</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      aiDailyLimit < 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : aiDailyLimit === 0
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {aiDailyLimit < 0
                      ? '∞ Không giới hạn'
                      : aiDailyLimit === 0
                      ? '⛔ Đang tạm khóa AI'
                      : `🔒 Tối đa ${aiDailyLimit} lượt / ngày / người`}
                  </span>
                </div>
                <p className="text-[11px] text-stone-500">
                  Nhập <strong>-1</strong> để không giới hạn, <strong>0</strong> để tạm khóa, hoặc số nguyên dương (tính theo ngày giờ Việt Nam, tự reset lúc 00:00; tài khoản Admin được miễn giới hạn).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="flex items-center gap-1">
                  {[-1, 5, 10, 20, 50].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAiDailyLimitInput(String(preset))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                        aiDailyLimitInput === String(preset)
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200'
                      }`}
                    >
                      {preset === -1 ? '∞ (-1)' : preset}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={-1}
                  max={100000}
                  value={aiDailyLimitInput}
                  onChange={(e) => setAiDailyLimitInput(e.target.value)}
                  className="w-24 px-2.5 py-1.5 rounded-xl border border-stone-300 text-xs font-mono font-bold text-stone-900 text-center"
                />
                <button
                  type="button"
                  disabled={savingAiQuota}
                  onClick={async () => {
                    const parsed = parseInt(aiDailyLimitInput, 10);
                    if (Number.isNaN(parsed) || parsed < -1) {
                      setError('Vui lòng nhập số nguyên >= -1 (-1 là không giới hạn).');
                      return;
                    }
                    setSavingAiQuota(true);
                    setAiQuotaSavedMsg(null);
                    try {
                      const res = await adminUpdateAIQuota(parsed);
                      setAiDailyLimit(res.daily_limit);
                      setAiDailyLimitInput(String(res.daily_limit));
                      setAiQuotaSavedMsg(
                        res.daily_limit < 0
                          ? '✓ Đã lưu: Không giới hạn lượt gọi AI'
                          : `✓ Đã lưu: Tối đa ${res.daily_limit} lượt AI/ngày`
                      );
                      setTimeout(() => setAiQuotaSavedMsg(null), 4000);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Lưu cấu hình hạn mức AI thất bại.');
                    } finally {
                      setSavingAiQuota(false);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-stone-950 text-xs font-extrabold cursor-pointer transition-colors"
                >
                  {savingAiQuota ? 'Đang lưu...' : 'Lưu cấu hình'}
                </button>
                {aiQuotaSavedMsg && (
                  <span className="text-[11px] font-bold text-emerald-700">{aiQuotaSavedMsg}</span>
                )}
              </div>
            </div>

          <div className="bg-white rounded-2xl border border-stone-200 overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50 border-b border-stone-200 text-stone-500 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Thời gian</th>
                  <th className="p-3">Người dùng</th>
                  <th className="p-3">Bước / Provider</th>
                  <th className="p-3">Model / Node</th>
                  <th className="p-3">Tokens &amp; Tốc độ</th>
                  <th className="p-3">Trạng thái</th>
                  <th className="p-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-stone-400">
                      Chưa có lịch sử gọi AI nào được ghi nhận.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-stone-50/70">
                      <td className="p-3 text-stone-500 whitespace-nowrap">
                        {formatVnDateTime(log.created_at)}
                      </td>
                      <td className="p-3">
                        {log.user_full_name || log.user_email ? (
                          <div>
                            <div className="font-bold text-stone-900 flex items-center gap-1.5">
                              <span>{log.user_full_name || 'Thành viên'}</span>
                              {log.user_role && (
                                <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[9px] font-bold">
                                  {log.user_role}
                                </span>
                              )}
                            </div>
                            {log.user_email && <div className="text-[11px] text-stone-500">{log.user_email}</div>}
                            {log.client_ip && (
                              <div className="text-[10px] font-mono text-sky-700 mt-0.5">
                                🌐 IP: {log.client_ip}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="text-stone-500 font-medium">Khách (chưa đăng nhập)</div>
                            {log.guest_session_id && (
                              <div className="text-[10px] font-mono text-stone-400">
                                {log.guest_session_id.slice(0, 14)}…
                              </div>
                            )}
                            {log.client_ip && (
                              <div className="text-[10px] font-mono text-sky-700 mt-0.5">
                                🌐 IP: {log.client_ip}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-stone-900">{log.stage}</span>
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-stone-100 text-[10px] font-mono uppercase">
                          {log.provider}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-[11px] text-stone-700">
                        {log.used_model || '—'}
                        {log.node_base_url && <div className="text-[10px] text-stone-400">{log.node_base_url}</div>}
                      </td>
                      <td className="p-3 font-mono text-[11px]">
                        <div>
                          In: {log.input_token ?? '—'} · Out: {log.output_token ?? '—'}
                        </div>
                        <div className="text-[10px] text-stone-400">
                          {log.latency_ms ? `${Math.round(log.latency_ms)} ms` : '—'}
                        </div>
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            log.status === 'success'
                              ? 'bg-emerald-50 text-emerald-700'
                              : log.status === 'fallback'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {log.status === 'success' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <XCircle className="w-3 h-3" />
                          )}
                          {log.status}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 font-semibold cursor-pointer"
                        >
                          Xem log
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          </div>
        )}
      </main>

      {/* ==================== MODAL EDIT TEMPLATE ==================== */}
      {editingTpl && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTemplate}
            className="bg-white rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-bold text-sm">{editingTpl.id ? 'Chỉnh sửa mẫu nhà' : 'Thêm mẫu nhà mới'}</h3>
              <button type="button" onClick={() => setEditingTpl(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="font-semibold text-stone-600">Slug (duy nhất)</span>
                <input
                  required
                  value={editingTpl.slug || ''}
                  onChange={(e) => setEditingTpl({ ...editingTpl, slug: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Tên mẫu nhà</span>
                <input
                  required
                  value={editingTpl.name || ''}
                  onChange={(e) => setEditingTpl({ ...editingTpl, name: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Danh mục</span>
                <select
                  value={editingTpl.category || 'townhouse'}
                  onChange={(e) => setEditingTpl({ ...editingTpl, category: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
                >
                  <option value="curved">Bo cong / Vòm (curved)</option>
                  <option value="townhouse">Nhà phố (townhouse)</option>
                  <option value="villa">Biệt thự (villa)</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Nhãn nổi bật (Tag)</span>
                <input
                  value={editingTpl.tag || ''}
                  onChange={(e) => setEditingTpl({ ...editingTpl, tag: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <div className="block col-span-2">
                <span className="font-semibold text-stone-600">URL Ảnh minh họa (`thumbnail_url`)</span>
                <div className="mt-1.5 flex items-center gap-2.5">
                  {editingTpl.thumbnail_url ? (
                    <img
                      src={editingTpl.thumbnail_url}
                      alt="Preview"
                      className="w-16 h-11 rounded-lg object-cover border border-stone-200 bg-stone-50 shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-11 rounded-lg border border-dashed border-stone-300 bg-stone-50 flex items-center justify-center text-[10px] text-stone-400 shrink-0">
                      Trống
                    </div>
                  )}
                  <input
                    value={editingTpl.thumbnail_url || ''}
                    onChange={(e) => setEditingTpl({ ...editingTpl, thumbnail_url: e.target.value })}
                    placeholder="/static/uploads/templates/..."
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-stone-200 font-mono"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold cursor-pointer shrink-0 transition-colors">
                    {uploadingImageFor === 'template' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingImageFor === 'template' ? 'Đang tải...' : 'Tải ảnh lên'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                      className="hidden"
                      disabled={uploadingImageFor === 'template'}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleUploadThumbnail(f, 'template');
                      }}
                    />
                  </label>
                </div>
              </div>
              <label className="block col-span-2">
                <span className="font-semibold text-stone-600">Mô tả ngắn</span>
                <textarea
                  rows={2}
                  value={editingTpl.summary || ''}
                  onChange={(e) => setEditingTpl({ ...editingTpl, summary: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <label className="block col-span-2">
                <span className="font-semibold text-stone-600">Prompt mẫu gợi ý cho AI</span>
                <textarea
                  rows={3}
                  value={editingTpl.sample_prompt || ''}
                  onChange={(e) => setEditingTpl({ ...editingTpl, sample_prompt: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
              <button
                type="button"
                onClick={() => setEditingTpl(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold cursor-pointer"
              >
                Lưu vào PostgreSQL
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL EDIT CATALOG ASSET ==================== */}
      {editingCat && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCatalog}
            className={`bg-white rounded-2xl w-full ${
              editingCat.asset_type === 'roof' || editingCat.asset_type === 'tum' || editingCat.asset_type === 'facade'
                ? 'max-w-2xl'
                : 'max-w-lg'
            } p-6 space-y-3 shadow-2xl text-xs`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-sm">{editingCat.id ? 'Chỉnh sửa vật phẩm / vật liệu' : 'Thêm vật phẩm / vật liệu mới'}</h3>
                <button
                  type="button"
                  onClick={() =>
                    setPreview3DAsset({
                      id: editingCat.id,
                      slug: editingCat.slug,
                      asset_type: editingCat.asset_type || 'furniture',
                      category: editingCat.category,
                      kind: editingCat.kind,
                      name: editingCat.name || 'Xem trước 3D',
                      description: editingCat.description,
                      icon: editingCat.icon,
                      thumbnail_url: editingCat.thumbnail_url,
                      default_color: editingCat.default_color,
                      metadata_json: editingCat.metadata_json || {},
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-[10px] font-bold border border-indigo-300 cursor-pointer transition-colors"
                >
                  <Box className="w-3 h-3" />
                  Xem 3D trực tiếp
                </button>
                {(editingCat.asset_type === 'roof' || editingCat.asset_type === 'tum' || editingCat.asset_type === 'facade') && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId =
                        editingCat.asset_type === 'facade'
                          ? 'admin-facade-json-editor'
                          : 'admin-parametric-blocks-editor';
                      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                    className="px-2.5 py-1 rounded-full bg-amber-100 hover:bg-amber-200 text-amber-900 text-[10px] font-bold border border-amber-300 cursor-pointer transition-colors"
                  >
                    {editingCat.asset_type === 'facade'
                      ? '⚙️ Tới trình nhập JSON Mặt tiền ↓'
                      : '⚙️ Tới trình sửa Parametric Blocks JSON ↓'}
                  </button>
                )}
              </div>
              <button type="button" onClick={() => setEditingCat(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 max-h-[75vh] overflow-y-auto pr-1">
              <label className="block">
                <span className="font-semibold text-stone-600">Loại (`asset_type`)</span>
                <select
                  value={editingCat.asset_type || 'furniture'}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    const defaultCat =
                      nextType === 'furniture'
                        ? 'living'
                        : nextType === 'staircase' || nextType === 'roof' || nextType === 'tum'
                        ? 'structure'
                        : nextType === 'facade'
                        ? 'exterior'
                        : 'material';
                    setEditingCat((prev) => {
                      if (!prev) return prev;
                      const nextKind = prev.kind || slugifyViKey(prev.name || '');
                      return {
                        ...prev,
                        asset_type: nextType,
                        category: prev.id ? prev.category : defaultCat,
                        slug: !prev.id && nextKind ? `${prefixForAssetType(nextType)}${nextKind}` : prev.slug,
                      };
                    });
                  }}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-semibold"
                >
                  <option value="furniture">Đồ nội thất 3D (furniture)</option>
                  <option value="wallpaper">Giấy dán / Ốp tường (wallpaper)</option>
                  <option value="floor_tile">Đá hoa &amp; Sàn gỗ (floor_tile)</option>
                  <option value="staircase">Cầu thang (staircase)</option>
                  <option value="ceiling">Trần nhà (ceiling)</option>
                  <option value="wall_art">Tranh treo tường (wall_art)</option>
                  <option value="roof">Kiểu Mái nhà tương tác (roof)</option>
                  <option value="tum">Kiểu tầng Tum tương tác (tum)</option>
                  <option value="facade">Kiểu Mặt tiền nghệ thuật (facade)</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Nhóm hiển thị (`category`)</span>
                <select
                  value={editingCat.category || 'living'}
                  onChange={(e) => setEditingCat({ ...editingCat, category: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
                >
                  <option value="living">Phòng khách &amp; Bếp (living)</option>
                  <option value="bedroom">Phòng ngủ (bedroom)</option>
                  <option value="bathroom">Nhà vệ sinh (bathroom)</option>
                  <option value="door">Tường, Vách &amp; Cửa (door)</option>
                  <option value="structure">Kết cấu / Cầu thang (structure)</option>
                  <option value="material">Vật liệu bề mặt (material)</option>
                  <option value="exterior">Ngoại thất / Mặt tiền (exterior)</option>
                </select>
              </label>
              <label className="block col-span-2">
                <span className="font-semibold text-stone-600">Tên hiển thị</span>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    value={editingCat.icon || '📦'}
                    onChange={(e) => setEditingCat({ ...editingCat, icon: e.target.value })}
                    title="Biểu tượng emoji"
                    className="w-12 px-2 py-2 rounded-xl border border-stone-200 text-center"
                  />
                  <input
                    required
                    placeholder="VD: Sofa Da Bò Ý Thật, Tường Gạch Cổ Điển..."
                    value={editingCat.name || ''}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setEditingCat((prev) => {
                        if (!prev) return prev;
                        if (!prev.id) {
                          const autoKind = slugifyViKey(nextName);
                          return {
                            ...prev,
                            name: nextName,
                            kind: autoKind,
                            slug: autoKind ? `${prefixForAssetType(prev.asset_type || 'furniture')}${autoKind}` : '',
                          };
                        }
                        return { ...prev, name: nextName };
                      });
                    }}
                    className="flex-1 px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Mã 3D (`kind`)</span>
                <input
                  required
                  value={editingCat.kind || ''}
                  onChange={(e) => setEditingCat({ ...editingCat, kind: e.target.value })}
                  placeholder="sofa-da-bo-y"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 font-mono"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Slug (duy nhất)</span>
                <input
                  required
                  value={editingCat.slug || ''}
                  onChange={(e) => setEditingCat({ ...editingCat, slug: e.target.value })}
                  placeholder="item-sofa-da-bo-y"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 font-mono"
                />
              </label>

              {/* Access Tier Flag Selector (Free / Login Required / Paid PRO) */}
              <div className="block col-span-2 p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                <span className="font-bold text-amber-950 block">Quyền sử dụng (Phân cấp Miễn phí / Đăng nhập / Trả phí)</span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['free', '🟢 Miễn phí', 'Mọi khách đều dùng được'],
                      ['login', '🔒 Đăng nhập', 'Yêu cầu tài khoản miễn phí'],
                      ['paid', '👑 Trả phí PRO', 'Dành cho gói PRO / VIP'],
                    ] as const
                  ).map(([tierVal, title, sub]) => {
                    const active = getCatalogTier(editingCat.metadata_json) === tierVal;
                    return (
                      <button
                        key={tierVal}
                        type="button"
                        onClick={() =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: {
                              ...(editingCat.metadata_json || {}),
                              access_tier: tierVal,
                            },
                          })
                        }
                        className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? tierVal === 'paid'
                              ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                              : tierVal === 'login'
                              ? 'bg-sky-600 text-white border-sky-700 shadow-xs'
                              : 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                            : 'bg-white text-stone-700 border-stone-200 hover:border-amber-400'
                        }`}
                      >
                        <div className="font-bold text-[11px]">{title}</div>
                        <div className={`text-[10px] mt-0.5 ${active ? 'text-white/90' : 'text-stone-400'}`}>{sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block">
                <span className="font-semibold text-stone-600">Màu mặc định</span>
                <input
                  value={editingCat.default_color || ''}
                  onChange={(e) => setEditingCat({ ...editingCat, default_color: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 font-mono"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Thứ tự hiển thị</span>
                <input
                  type="number"
                  value={editingCat.sort_order ?? 0}
                  onChange={(e) => setEditingCat({ ...editingCat, sort_order: Number(e.target.value) })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 font-mono"
                />
              </label>

              {/* Cost Estimation Binding: Link directly to a pricing_materials row ID OR set per-item unit_price */}
              <div className="col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <label className="block">
                  <span className="font-semibold text-emerald-950 text-[11px]">
                    💰 Gắn hạng mục đơn giá dự toán (ID)
                  </span>
                  <select
                    value={editingCat.pricing_material_id || ''}
                    onChange={(e) =>
                      setEditingCat({
                        ...editingCat,
                        pricing_material_id: e.target.value || null,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-2 rounded-xl border border-emerald-300 bg-white text-xs text-stone-800"
                  >
                    <option value="">— Không gắn (dùng đơn giá riêng bên cạnh) —</option>
                    {pricingItems.map((pm) => (
                      <option key={pm.id} value={pm.id}>
                        {pm.name} ({pm.unit_price.toLocaleString('vi-VN')} {pm.unit})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-emerald-950 text-[11px]">
                    Hoặc Đơn giá riêng của vật phẩm (VNĐ)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={50000}
                    placeholder="VD: 15000000"
                    value={editingCat.unit_price ?? ''}
                    onChange={(e) =>
                      setEditingCat({
                        ...editingCat,
                        unit_price: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-mono text-xs"
                  />
                </label>
              </div>
              <div className="block col-span-2">
                <span className="font-semibold text-stone-600">URL Ảnh xem trước (`thumbnail_url`)</span>
                <div className="mt-1.5 flex items-center gap-2.5">
                  {editingCat.thumbnail_url ? (
                    <img
                      src={editingCat.thumbnail_url}
                      alt="Preview"
                      className="h-14 w-auto max-w-[140px] rounded-lg object-contain border border-stone-200 bg-stone-50 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg border border-dashed border-stone-300 bg-stone-50 flex items-center justify-center text-[10px] text-stone-400 shrink-0">
                      Trống
                    </div>
                  )}
                  <input
                    required
                    value={editingCat.thumbnail_url || ''}
                    onChange={(e) => setEditingCat({ ...editingCat, thumbnail_url: e.target.value })}
                    placeholder="/static/uploads/catalog/..."
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-stone-200 font-mono"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold cursor-pointer shrink-0 transition-colors">
                    {uploadingImageFor === 'catalog' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingImageFor === 'catalog' ? 'Đang tải...' : 'Tải ảnh lên'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                      className="hidden"
                      disabled={uploadingImageFor === 'catalog'}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleUploadThumbnail(f, 'catalog');
                      }}
                    />
                  </label>
                </div>
              </div>
              <label className="block col-span-2">
                <span className="font-semibold text-stone-600">Mô tả</span>
                <input
                  value={editingCat.description || ''}
                  onChange={(e) => setEditingCat({ ...editingCat, description: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>

              {/* Parametric Roof Structure Config (NO .GLB — keeps 100% interactive 3D architecture!) */}
              {editingCat.asset_type === 'roof' ? (
                <div className="block col-span-2 p-3 rounded-xl bg-indigo-50/80 border border-indigo-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-indigo-950">🏡 Cấu hình Mái nhà tương tác (Tham số cấu trúc — không dùng .GLB)</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] text-indigo-950">
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Dáng mái nền (`roof_style`)</span>
                      <select
                        value={String(editingCat.metadata_json?.roof_style || editingCat.kind || 'flat')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), roof_style: e.target.value },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-indigo-300 bg-white font-semibold"
                      >
                        <option value="flat">Mái bằng hiện đại</option>
                        <option value="japanese">Mái Nhật 4 dốc</option>
                        <option value="thai">Mái Thái chữ A</option>
                        <option value="half-terrace">Mái lửng (Nửa mái + Sân phơi)</option>
                        <option value="tum-terrace">Tầng Tum + Sân thượng mở</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Hệ số độ dốc (0–0.5)</span>
                      <DecimalInput
                        value={
                          editingCat.metadata_json?.slope_ratio != null
                            ? Number(editingCat.metadata_json.slope_ratio)
                            : 0.24
                        }
                        onChangeValue={(v) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: {
                              ...(editingCat.metadata_json || {}),
                              slope_ratio: v != null ? Math.max(0, Math.min(0.5, v)) : 0,
                            },
                          })
                        }
                        placeholder="0.24"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-mono font-bold"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Độ văng mái (m)</span>
                      <DecimalInput
                        value={
                          editingCat.metadata_json?.overhang_m != null
                            ? Number(editingCat.metadata_json.overhang_m)
                            : 0.55
                        }
                        onChangeValue={(v) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: {
                              ...(editingCat.metadata_json || {}),
                              overhang_m: v != null ? Math.max(0.1, Math.min(1.2, v)) : 0.55,
                            },
                          })
                        }
                        placeholder="0.55"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-mono font-bold"
                      />
                    </label>
                  </div>
                  <p className="text-[10px] text-indigo-900/90 leading-relaxed">
                    💡 Admin có thể thêm, sửa, ẩn/hiện hoặc xóa các loại Mái nhà tại đây. Danh sách Mái trên Studio 3D sẽ tự động đồng bộ ngay!
                  </p>
                </div>
              ) : editingCat.asset_type === 'tum' ? (
                <div className="block col-span-2 p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-950">🏠 Cấu hình Tầng Tum tương tác (Tham số cấu trúc — không dùng .GLB)</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] text-amber-950">
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Vị trí khối Tum</span>
                      <select
                        value={String(editingCat.metadata_json?.tum_position || 'rear')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), tum_position: e.target.value },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-amber-300 bg-white font-semibold"
                      >
                        <option value="rear">Lùi phía sau (Sân trước rộng)</option>
                        <option value="stair-only">Chỉ hộp thang (Sân mở toàn phần)</option>
                        <option value="center">Đặt giữa nhà (Sân trước &amp; sau)</option>
                        <option value="corner-l">Góc chữ L (Sân chữ L thoáng)</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Kiểu mái che khối Tum</span>
                      <select
                        value={String(editingCat.metadata_json?.tum_roof || 'flat')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), tum_roof: e.target.value },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-amber-300 bg-white font-semibold"
                      >
                        <option value="flat">Mái bằng hiện đại</option>
                        <option value="japanese">Mái Nhật 4 dốc</option>
                        <option value="none">Không mái che (Mở 100%)</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Tỷ lệ sâu khối Tum (0.2–0.55)</span>
                      <DecimalInput
                        value={
                          editingCat.metadata_json?.tum_depth_ratio != null
                            ? Number(editingCat.metadata_json.tum_depth_ratio)
                            : 0.38
                        }
                        onChangeValue={(v) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: {
                              ...(editingCat.metadata_json || {}),
                              tum_depth_ratio: v != null ? Math.max(0.2, Math.min(0.55, v)) : 0.38,
                            },
                          })
                        }
                        placeholder="0.38"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white font-mono font-bold"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-amber-950 pt-0.5">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={Boolean(editingCat.metadata_json?.has_pergola)}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), has_pergola: e.target.checked },
                          })
                        }
                      />
                      <span>🌿 Có giàn lam Pergola sân thượng</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={Boolean(editingCat.metadata_json?.has_water_tank)}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), has_water_tank: e.target.checked },
                          })
                        }
                      />
                      <span>🛢️ Đặt sẵn bồn nước trên mái Tum</span>
                    </label>
                  </div>
                  <p className="text-[10px] text-amber-900/90 leading-relaxed">
                    💡 Kiểu Tum dùng tham số cấu trúc để người dùng vẫn <strong>đi vào trong, thêm/xóa phòng, kéo vách 2D–3D và đặt máy giặt/bồn nước/cây cảnh</strong> tự do trên tầng thượng.
                  </p>
                </div>
              ) : editingCat.asset_type === 'facade' ? (
                <div className="block col-span-2 p-3 rounded-xl bg-teal-50/80 border border-teal-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-teal-950">🏛️ Cấu hình Mặt tiền nghệ thuật tham số (tự co giãn chuẩn mọi bề ngang 3.5m–15m)</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-teal-950">
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Hình khối nền (`base_style`)</span>
                      <select
                        value={String(editingCat.metadata_json?.base_style || editingCat.kind || 'modern-box')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), base_style: e.target.value },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-teal-300 bg-white font-semibold"
                      >
                        <option value="modern-box">Hiện đại Vuông vắn</option>
                        <option value="tropical-curved">Nhiệt đới Bo cong</option>
                        <option value="arch-classic">Vòm Địa Trung Hải</option>
                        <option value="breeze-block">Gạch Bông Gió</option>
                        <option value="neoclassical-columns">Tân Cổ Điển Cột &amp; Phào</option>
                        <option value="indochine-louvers">Indochine Cửa Chớp</option>
                        <option value="cantilever-box">Giật Khối Hộp Bay</option>
                        <option value="full-glass-luxury">Kính Toàn Khối Luxury</option>
                        <option value="japanese-timber">Lam Gỗ Nhật Japandi</option>
                        <option value="green-terrace">Biệt Thự Xanh Bồn Cây</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Tên ngắn trên nút Chỉnh nhanh</span>
                      <input
                        value={String(editingCat.metadata_json?.short_label || '')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), short_label: e.target.value },
                          })
                        }
                        placeholder="VD: Tân cổ điển, Hộp bay..."
                        className="w-full px-2 py-1.5 rounded-lg border border-teal-300 bg-white"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Lan can ban công</span>
                      <select
                        value={String(editingCat.metadata_json?.railing_style || 'glass')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), railing_style: e.target.value },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-teal-300 bg-white font-semibold"
                      >
                        <option value="glass">Kính cường lực</option>
                        <option value="iron">Nan sắt mảnh</option>
                        <option value="baluster">Con tiện Cổ điển</option>
                        <option value="planter">Bồn cây bê tông</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Hệ lam / Mảng chắn nắng</span>
                      <select
                        value={String(editingCat.metadata_json?.shading_type || 'none')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), shading_type: e.target.value },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-teal-300 bg-white font-semibold"
                      >
                        <option value="none">Không dùng thêm</option>
                        <option value="vertical-wood">Lam gỗ dọc</option>
                        <option value="horizontal-slat">Cửa chớp / Lam ngang</option>
                        <option value="breeze-block">Gạch bông gió</option>
                        <option value="cnc-frame">Khung thép CNC đen</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Mảng ốp mặt tiền</span>
                      <select
                        value={String(editingCat.metadata_json?.cladding_material || 'none')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), cladding_material: e.target.value },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-teal-300 bg-white font-semibold"
                      >
                        <option value="none">Sơn trơn theo bảng màu</option>
                        <option value="stone">Ốp đá tự nhiên</option>
                        <option value="wood">Ốp gỗ nhựa ngoài trời</option>
                        <option value="dark-frame">Khung viền nhôm đen</option>
                        <option value="concrete">Hiệu ứng bê tông trần</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold block mb-0.5">Hệ cột &amp; Phào</span>
                      <select
                        value={String(editingCat.metadata_json?.column_style || 'minimal')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), column_style: e.target.value },
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-teal-300 bg-white font-semibold"
                      >
                        <option value="minimal">Tối giản hiện đại</option>
                        <option value="classical">Cột trụ &amp; Phào cổ điển</option>
                        <option value="framed">Khung hộp viền nổi</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-teal-950 pt-0.5">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={Boolean(editingCat.metadata_json?.has_led_trim)}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), has_led_trim: e.target.checked },
                          })
                        }
                      />
                      <span>💡 Đèn LED hắt viền trần ban công</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={Boolean(editingCat.metadata_json?.has_planter_box)}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), has_planter_box: e.target.checked },
                          })
                        }
                      />
                      <span>🌿 Bồn cây xanh mặt tiền</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-semibold">
                      <span>Màu nhấn:</span>
                      <input
                        type="color"
                        value={String(editingCat.metadata_json?.accent_color || '#4A5568')}
                        onChange={(e) =>
                          setEditingCat({
                            ...editingCat,
                            metadata_json: { ...(editingCat.metadata_json || {}), accent_color: e.target.value },
                          })
                        }
                        className="w-7 h-6 rounded border border-teal-300 cursor-pointer bg-white"
                      />
                    </label>
                  </div>
                  <p className="text-[10px] text-teal-900/90 leading-relaxed">
                    💡 Mặt tiền tham số tự co giãn chuẩn theo bề rộng, số tầng, cửa đi/cửa sổ và đồng bộ trực tiếp lên thanh <strong>Chỉnh nhanh → Mặt tiền</strong>, <strong>Thư viện 3D</strong> và <strong>Ảnh ghép AI</strong> (không ảnh hưởng bố trí phòng hay validate).
                  </p>
                </div>
              ) : (editingCat.asset_type || 'furniture') === 'furniture' &&
              !['partition-brick', 'partition-gypsum', 'wall-custom'].includes(editingCat.kind || '') ? (
              <div className="block col-span-2 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-emerald-950">Mô hình 3D thật (.GLB / .GLTF — tùy chọn cho đồ nội thất)</span>
                  {(editingCat.metadata_json?.model_url as string | undefined) && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                      ✓ Đã gắn 3D thật
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={String(editingCat.metadata_json?.model_url || '')}
                    onChange={(e) =>
                      setEditingCat({
                        ...editingCat,
                        metadata_json: {
                          ...(editingCat.metadata_json || {}),
                          model_url: e.target.value.trim() || undefined,
                        },
                      })
                    }
                    placeholder="/static/uploads/models/sofa.glb"
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-emerald-300 bg-white font-mono text-[11px]"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer shrink-0 transition-colors">
                    {uploadingModel ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingModel ? 'Đang tải...' : 'Tải .GLB'}</span>
                    <input
                      type="file"
                      accept=".glb,.gltf"
                      className="hidden"
                      disabled={uploadingModel}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        setUploadingModel(true);
                        try {
                          const res = await adminUploadModel(f);
                          setEditingCat((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  metadata_json: {
                                    ...(prev.metadata_json || {}),
                                    model_url: res.url,
                                  },
                                }
                              : prev
                          );
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Upload file .GLB thất bại.');
                        } finally {
                          setUploadingModel(false);
                        }
                      }}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] text-emerald-900">
                  <label className="block">
                    <span className="text-[10px] font-semibold block mb-0.5">Chiều rộng chuẩn (m)</span>
                    <DecimalInput
                      value={
                        editingCat.metadata_json?.target_width_m != null
                          ? Number(editingCat.metadata_json.target_width_m)
                          : undefined
                      }
                      onChangeValue={(v) =>
                        setEditingCat({
                          ...editingCat,
                          metadata_json: {
                            ...(editingCat.metadata_json || {}),
                            target_width_m: v,
                          },
                        })
                      }
                      placeholder="VD: 2.2"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-semibold block mb-0.5">Tỷ lệ nhỏ nhất</span>
                    <DecimalInput
                      value={
                        editingCat.metadata_json?.min_scale != null
                          ? Number(editingCat.metadata_json.min_scale)
                          : 0.5
                      }
                      onChangeValue={(v) =>
                        setEditingCat({
                          ...editingCat,
                          metadata_json: {
                            ...(editingCat.metadata_json || {}),
                            min_scale: v ?? 0.5,
                          },
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-semibold block mb-0.5">Tỷ lệ lớn nhất</span>
                    <DecimalInput
                      value={
                        editingCat.metadata_json?.max_scale != null
                          ? Number(editingCat.metadata_json.max_scale)
                          : 2.2
                      }
                      onChangeValue={(v) =>
                        setEditingCat({
                          ...editingCat,
                          metadata_json: {
                            ...(editingCat.metadata_json || {}),
                            max_scale: v ?? 2.2,
                          },
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px] text-emerald-950 pt-0.5">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={editingCat.metadata_json?.allow_resize !== false}
                      onChange={(e) =>
                        setEditingCat({
                          ...editingCat,
                          metadata_json: {
                            ...(editingCat.metadata_json || {}),
                            allow_resize: e.target.checked,
                          },
                        })
                      }
                    />
                    Cho người dùng chỉnh kích thước
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={editingCat.metadata_json?.allow_recolor !== false}
                      onChange={(e) =>
                        setEditingCat({
                          ...editingCat,
                          metadata_json: {
                            ...(editingCat.metadata_json || {}),
                            allow_recolor: e.target.checked,
                          },
                        })
                      }
                    />
                    Cho người dùng đổi màu .GLB
                  </label>
                </div>

                {editingCat.metadata_json?.allow_recolor !== false && (
                  <label className="block text-[11px] text-emerald-900">
                    <span className="text-[10px] font-semibold block mb-0.5">
                      Bảng màu gợi ý cho người dùng (mã hex cách nhau bằng dấu phẩy — để trống dùng mặc định)
                    </span>
                    <input
                      value={
                        Array.isArray(editingCat.metadata_json?.color_presets)
                          ? (editingCat.metadata_json?.color_presets as string[]).join(', ')
                          : String(editingCat.metadata_json?.color_presets || '')
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        const list = raw
                          .split(',')
                          .map((s) => s.trim())
                          .filter((s) => /^#[0-9a-fA-F]{3,8}$/.test(s));
                        setEditingCat({
                          ...editingCat,
                          metadata_json: {
                            ...(editingCat.metadata_json || {}),
                            color_presets: raw.trim() ? (list.length > 0 ? list : raw) : undefined,
                          },
                        });
                      }}
                      placeholder="#E5DDD0, #A38F78, #6E7B85, #5B8A72, #9C663B, #334155"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono text-[11px]"
                    />
                  </label>
                )}

                <p className="text-[10px] text-emerald-800/90 leading-relaxed">
                  💡 Để trống nếu muốn dùng khối 3D dựng sẵn (bản Miễn phí). Tải file <code>.glb</code> (tối ưu &lt; 4MB) để hiển thị mô hình 3D thật cho gói Đăng nhập / PRO.
                </p>
              </div>
              ) : (
              <div className="block col-span-2 p-3 rounded-xl bg-sky-50/80 border border-sky-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sky-950">🎨 Ảnh Texture đơn vị 3D (`texture_url` — tùy chọn)</span>
                  {Boolean(editingCat.metadata_json?.texture_url) && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                      ✓ Đã gắn Texture riêng
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  {editingCat.metadata_json?.texture_url ? (
                    <img
                      src={String(editingCat.metadata_json.texture_url)}
                      alt="Texture preview"
                      className="h-16 w-auto max-w-[160px] rounded-lg object-contain border border-sky-300 bg-stone-100 shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-lg border border-dashed border-sky-300 bg-white flex items-center justify-center text-[9px] text-sky-500 text-center px-1 shrink-0">
                      Dùng ảnh đại diện
                    </div>
                  )}
                  <input
                    value={String(editingCat.metadata_json?.texture_url || '')}
                    onChange={(e) =>
                      setEditingCat({
                        ...editingCat,
                        metadata_json: {
                          ...(editingCat.metadata_json || {}),
                          texture_url: e.target.value.trim() || undefined,
                        },
                      })
                    }
                    placeholder="Để trống = dùng Ảnh đại diện; hoặc tải ảnh vân phẳng Seamless (.jpg/.webp)"
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-sky-300 bg-white font-mono text-[11px]"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer shrink-0 transition-colors">
                    {uploadingImageFor === 'catalog-texture' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingImageFor === 'catalog-texture' ? 'Đang tải...' : 'Tải Texture'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={uploadingImageFor === 'catalog-texture'}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleUploadThumbnail(f, 'catalog-texture');
                      }}
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-sky-950 pt-0.5">
                  <span className="font-semibold shrink-0">Kích thước phủ thật của 1 ảnh đơn vị (`texture_repeat_m`):</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={repeatInputText}
                    onChange={(e) => {
                      // Accept BOTH dot (10.25) and comma (10,25) decimal separators regardless of vi-VN browser locale!
                      const raw = e.target.value.replace(/[^0-9.,]/g, '');
                      setRepeatInputText(raw);
                      const normalized = raw.replace(',', '.');
                      const parsed = Number(normalized);
                      setEditingCat({
                        ...editingCat,
                        metadata_json: {
                          ...(editingCat.metadata_json || {}),
                          texture_repeat_m:
                            normalized && !Number.isNaN(parsed) && parsed > 0
                              ? Math.round(parsed * 100) / 100
                              : undefined,
                        },
                      });
                    }}
                    onBlur={() => {
                      const normalized = repeatInputText.replace(',', '.');
                      const parsed = Number(normalized);
                      if (normalized && !Number.isNaN(parsed) && parsed > 0) {
                        const rounded = Math.round(parsed * 100) / 100;
                        setRepeatInputText(String(rounded));
                        setEditingCat({
                          ...editingCat,
                          metadata_json: {
                            ...(editingCat.metadata_json || {}),
                            texture_repeat_m: rounded,
                          },
                        });
                      }
                    }}
                    placeholder="VD: 1.2 hoặc 1,2"
                    className="w-28 px-2.5 py-1 rounded-lg border border-sky-300 bg-white font-mono font-bold"
                  />
                  <span className="text-[10px] text-sky-800">
                    mét × mét (VD: 0.8 gạch thẻ · 1.0 lam gỗ · 1.2 gạch đỏ/đá 60×60 · 1.5 lá · 1.8 sàn gỗ)
                  </span>
                </div>
                <p className="text-[10px] text-sky-900/90 leading-relaxed">
                  💡 <strong>3 trường tách biệt:</strong> (1) <em>Ảnh đại diện</em> dùng để khách chọn món; (2) <em>Ảnh Texture đơn vị</em> nhìn thẳng lặp liền mạch (không dính phòng/nội thất); (3) <em>Số mét phủ thật</em> để engine tự tính số lần lặp = kích thước tường/sàn ÷ <code>texture_repeat_m</code>, giữ đúng kích thước viên gạch/đá dù tường to hay nhỏ.
                </p>
              </div>
              )}

              {/* Direct JSON Editor (`metadata_json`) + 1-Click Starter Presets + Live Validator for Facade! */}
              {editingCat.asset_type === 'facade' && (() => {
                const FACADE_JSON_PRESETS: Array<{ id: string; label: string; meta: Record<string, unknown> }> = [
                  {
                    id: 'neo',
                    label: '👑 Tân cổ điển',
                    meta: {
                      base_style: 'neoclassical-columns',
                      short_label: 'Tân cổ điển',
                      railing_style: 'baluster',
                      shading_type: 'none',
                      cladding_material: 'stone',
                      column_style: 'classical',
                      has_led_trim: true,
                      has_planter_box: false,
                      accent_color: '#D8CBB8',
                    },
                  },
                  {
                    id: 'indo',
                    label: '🏮 Indochine',
                    meta: {
                      base_style: 'indochine-louvers',
                      short_label: 'Indochine',
                      railing_style: 'iron',
                      shading_type: 'horizontal-slat',
                      cladding_material: 'wood',
                      column_style: 'classical',
                      has_led_trim: false,
                      has_planter_box: true,
                      accent_color: '#7C5638',
                    },
                  },
                  {
                    id: 'canti',
                    label: '📦 Hộp bay',
                    meta: {
                      base_style: 'cantilever-box',
                      short_label: 'Hộp bay',
                      railing_style: 'glass',
                      shading_type: 'cnc-frame',
                      cladding_material: 'dark-frame',
                      column_style: 'framed',
                      has_led_trim: true,
                      has_planter_box: false,
                      accent_color: '#26292E',
                    },
                  },
                  {
                    id: 'glass',
                    label: '✨ Kính Luxury',
                    meta: {
                      base_style: 'full-glass-luxury',
                      short_label: 'Kính Luxury',
                      railing_style: 'glass',
                      shading_type: 'none',
                      cladding_material: 'stone',
                      column_style: 'framed',
                      has_led_trim: true,
                      has_planter_box: false,
                      accent_color: '#1E293B',
                    },
                  },
                  {
                    id: 'jp',
                    label: '🪵 Lam Nhật',
                    meta: {
                      base_style: 'japanese-timber',
                      short_label: 'Lam Nhật',
                      railing_style: 'glass',
                      shading_type: 'vertical-wood',
                      cladding_material: 'wood',
                      column_style: 'minimal',
                      has_led_trim: true,
                      has_planter_box: true,
                      accent_color: '#A67C52',
                    },
                  },
                  {
                    id: 'green',
                    label: '🌳 Mặt tiền Xanh',
                    meta: {
                      base_style: 'green-terrace',
                      short_label: 'Mặt tiền Xanh',
                      railing_style: 'planter',
                      shading_type: 'vertical-wood',
                      cladding_material: 'concrete',
                      column_style: 'minimal',
                      has_led_trim: true,
                      has_planter_box: true,
                      accent_color: '#4E7A51',
                    },
                  },
                ];
                return (
                  <div
                    id="admin-facade-json-editor"
                    className="block col-span-2 p-3 rounded-xl bg-stone-50 border-2 border-teal-300 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-stone-800 text-[11px]">
                        ⚙️ Chỉnh trực tiếp JSON Mặt tiền (<code>metadata_json</code>)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMetaJsonDraft(JSON.stringify(editingCat.metadata_json || {}, null, 2));
                          setMetaJsonError(null);
                        }}
                        className="text-[10px] font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        ↻ Đồng bộ từ form trên
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-stone-500 font-semibold">Chèn mẫu JSON nhanh:</span>
                      {FACADE_JSON_PRESETS.map((pr) => (
                        <button
                          key={pr.id}
                          type="button"
                          onClick={() => {
                            const nextMeta = { ...(editingCat.metadata_json || {}), ...pr.meta };
                            setEditingCat({ ...editingCat, metadata_json: nextMeta });
                            setMetaJsonDraft(JSON.stringify(nextMeta, null, 2));
                            setMetaJsonError(null);
                          }}
                          className="px-2 py-1 rounded-lg bg-white hover:bg-teal-50 border border-stone-200 hover:border-teal-300 text-[10px] font-semibold text-stone-700 cursor-pointer transition-colors"
                        >
                          {pr.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={8}
                      value={metaJsonDraft || JSON.stringify(editingCat.metadata_json || {}, null, 2)}
                      onChange={(e) => {
                        const txt = e.target.value;
                        setMetaJsonDraft(txt);
                        try {
                          const parsed = JSON.parse(txt);
                          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                            setMetaJsonError(null);
                            setEditingCat({ ...editingCat, metadata_json: parsed });
                          } else {
                            setMetaJsonError('JSON phải là một đối tượng { ... }');
                          }
                        } catch {
                          setMetaJsonError('Cú pháp JSON chưa hợp lệ (kiểm tra dấu ngoặc / dấu phẩy)');
                        }
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-stone-300 bg-white font-mono text-[10.5px] leading-relaxed text-stone-800"
                    />
                    {metaJsonError ? (
                      <div className="text-[10.5px] font-semibold text-red-600">❌ {metaJsonError}</div>
                    ) : (
                      <div className="text-[10px] text-teal-800">
                        ✓ JSON hợp lệ — hỗ trợ các trường: <code>base_style</code>, <code>short_label</code>, <code>railing_style</code>, <code>shading_type</code>, <code>cladding_material</code>, <code>column_style</code>, <code>has_led_trim</code>, <code>has_planter_box</code>, <code>accent_color</code>, <code>access_tier</code>.
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Advanced Direct JSON Structure Editor (`metadata_json`) + Live 2D Block Preview + Validator for Tum & Roof! */}
              {(editingCat.asset_type === 'tum' || editingCat.asset_type === 'roof') && (() => {
                const blkCheck = validateRoofTumBlocks(editingCat.metadata_json?.blocks);
                return (
                <div id="admin-parametric-blocks-editor" className="block col-span-2 p-3 rounded-xl bg-stone-50 border-2 border-amber-300 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-stone-800 text-[11px]">
                      ⚙️ Cấu trúc tự do bằng Parametric Blocks JSON (<code>metadata_json</code>)
                    </span>
                    <div className="flex items-center gap-2">
                      {Array.isArray(editingCat.metadata_json?.blocks) && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextMeta = { ...(editingCat.metadata_json || {}) };
                            delete nextMeta.blocks;
                            setEditingCat({ ...editingCat, metadata_json: nextMeta });
                            setMetaJsonDraft(JSON.stringify(nextMeta, null, 2));
                            setMetaJsonError(null);
                          }}
                          className="text-[10px] font-semibold text-red-600 hover:underline cursor-pointer"
                        >
                          ✕ Xóa blocks (về cơ bản)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMetaJsonDraft(JSON.stringify(editingCat.metadata_json || {}, null, 2));
                          setMetaJsonError(null);
                        }}
                        className="text-[10px] font-semibold text-amber-700 hover:underline cursor-pointer"
                      >
                        ↻ Đồng bộ từ form trên
                      </button>
                    </div>
                  </div>

                  {/* 1-Click Starter Structure Presets */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-stone-500 font-semibold">Chèn mẫu cấu trúc mới:</span>
                    {ROOF_TUM_BLOCK_PRESETS.map((pr) => (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() => {
                          const nextMeta = { ...(editingCat.metadata_json || {}), blocks: pr.blocks };
                          setEditingCat({ ...editingCat, metadata_json: nextMeta });
                          setMetaJsonDraft(JSON.stringify(nextMeta, null, 2));
                          setMetaJsonError(null);
                        }}
                        className="px-2 py-1 rounded-lg bg-white hover:bg-amber-50 border border-stone-200 hover:border-amber-300 text-[10px] font-semibold text-stone-700 cursor-pointer transition-colors"
                      >
                        {pr.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                    <div className="sm:col-span-8">
                      <textarea
                        rows={7}
                        value={metaJsonDraft || JSON.stringify(editingCat.metadata_json || {}, null, 2)}
                        onChange={(e) => {
                          const txt = e.target.value;
                          setMetaJsonDraft(txt);
                          try {
                            const parsed = JSON.parse(txt);
                            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                              const check = validateRoofTumBlocks(parsed.blocks);
                              setMetaJsonError(check.valid ? null : check.errors[0]);
                              setEditingCat({ ...editingCat, metadata_json: parsed });
                            } else {
                              setMetaJsonError('JSON phải là một đối tượng { ... }');
                            }
                          } catch {
                            setMetaJsonError('Cú pháp JSON chưa hợp lệ (kiểm tra dấu ngoặc / dấu phẩy)');
                          }
                        }}
                        className="w-full px-2.5 py-2 rounded-lg border border-stone-300 bg-white font-mono text-[10.5px] leading-relaxed text-stone-800"
                      />
                    </div>

                    {/* Live 2D Top-Down Blueprint Preview of `blocks` */}
                    <div className="sm:col-span-4 bg-white rounded-lg border border-stone-200 p-2 flex flex-col items-center">
                      <span className="text-[9.5px] font-bold text-stone-500 uppercase tracking-wide mb-1">
                        Xem trước 2D (Từ trên xuống)
                      </span>
                      <svg viewBox="0 0 120 140" className="w-full max-w-[130px] h-auto">
                        <text x="60" y="9" textAnchor="middle" fontSize="7" fill="#78716C" fontWeight="700">SAU NHÀ (z=0)</text>
                        <rect x="10" y="14" width="100" height="110" rx="3" fill="#F5F3EE" stroke="#57534E" strokeWidth="1.5" strokeDasharray="3 2" />
                        {blkCheck.blocks.length > 0 ? (
                          blkCheck.blocks.map((b, i) => {
                            const rx = 10 + b.x1 * 100;
                            const ry = 14 + b.z1 * 110;
                            const rw = Math.max(4, (b.x2 - b.x1) * 100);
                            const rh = Math.max(4, (b.z2 - b.z1) * 110);
                            const fill =
                              b.kind === 'enclosure'
                                ? '#FDE68A'
                                : b.kind === 'pergola'
                                ? '#E7E5E4'
                                : b.kind === 'planter'
                                ? '#86EFAC'
                                : '#BAE6FD';
                            const stroke =
                              b.kind === 'enclosure'
                                ? '#B45309'
                                : b.kind === 'pergola'
                                ? '#78716C'
                                : b.kind === 'planter'
                                ? '#15803D'
                                : '#0369A1';
                            return (
                              <g key={i}>
                                <rect x={rx} y={ry} width={rw} height={rh} rx="2" fill={fill} stroke={stroke} strokeWidth="1.2" />
                                <text x={rx + rw / 2} y={ry + rh / 2 + 2.5} textAnchor="middle" fontSize="6" fontWeight="700" fill="#1C1917">
                                  {b.kind === 'enclosure' ? b.roof || 'flat' : b.kind}
                                </text>
                              </g>
                            );
                          })
                        ) : (
                          <text x="60" y="72" textAnchor="middle" fontSize="7" fill="#A8A29E">
                            Đang dùng tham số cơ bản
                          </text>
                        )}
                        <text x="60" y="135" textAnchor="middle" fontSize="7" fill="#B45309" fontWeight="700">MẶT TIỀN (z=1)</text>
                      </svg>
                    </div>
                  </div>

                  {metaJsonError ? (
                    <div className="text-[10px] font-semibold text-red-600">⚠️ {metaJsonError}</div>
                  ) : !blkCheck.valid ? (
                    <div className="text-[10px] font-semibold text-red-600">⚠️ {blkCheck.errors[0]}</div>
                  ) : (
                    <div className="text-[10px] text-stone-500 leading-relaxed">
                      ✓ Hợp lệ ({blkCheck.blocks.length > 0 ? `${blkCheck.blocks.length} khối Parametric Blocks` : 'tham số cơ bản'}) — Hệ tọa độ <code>0→1</code> tự co giãn theo mọi kích thước nhà. Loại khối: <code>enclosure</code> (mái: <code>none</code>, <code>flat</code>, <code>shed-left/right/front/back</code>, <code>japanese</code>, <code>thai</code>, <code>arch</code>), <code>pergola</code>, <code>planter</code>, <code>water_tank</code>.
                    </div>
                  )}
                </div>
                );
              })()}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
              <button type="button" onClick={() => setEditingCat(null)} className="px-4 py-2 rounded-xl bg-stone-100 cursor-pointer">
                Hủy
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-stone-900 text-white font-bold cursor-pointer">
                Lưu vật phẩm
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL EDIT PRICING MATERIAL ==================== */}
      {editingPrice && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePricing}
            className="bg-white rounded-2xl w-full max-w-lg p-6 space-y-3 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-bold text-sm">
                {editingPrice.id ? 'Chỉnh sửa đơn giá / định mức' : 'Thêm hạng mục đơn giá mới'}
              </h3>
              <button type="button" onClick={() => setEditingPrice(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-stone-600">Mã định danh (`code`)</span>
                <input
                  required
                  value={editingPrice.code || ''}
                  onChange={(e) => setEditingPrice({ ...editingPrice, code: e.target.value })}
                  placeholder="paint_exterior_m2"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 font-mono"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Nhóm hạng mục</span>
                <select
                  value={editingPrice.category || 'paint'}
                  onChange={(e) => setEditingPrice({ ...editingPrice, category: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
                >
                  <option value="paint">Sơn &amp; Định mức (paint)</option>
                  <option value="construction">Xây dựng (construction)</option>
                  <option value="finishing">Hoàn thiện (finishing)</option>
                  <option value="addon">Hạng mục thêm (addon)</option>
                </select>
              </label>
              <label className="block col-span-2">
                <span className="font-semibold text-stone-600">Tên hạng mục / Vật liệu</span>
                <input
                  required
                  value={editingPrice.name || ''}
                  onChange={(e) => setEditingPrice({ ...editingPrice, name: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Đơn giá / Giá trị số</span>
                <DecimalInput
                  required
                  value={editingPrice.unit_price ?? 0}
                  onChangeValue={(v) => setEditingPrice({ ...editingPrice, unit_price: v ?? 0 })}
                  placeholder="VD: 10.25 hoặc 10,25"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200 font-mono font-bold"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-stone-600">Đơn vị tính</span>
                <input
                  required
                  value={editingPrice.unit || ''}
                  onChange={(e) => setEditingPrice({ ...editingPrice, unit: e.target.value })}
                  placeholder="VNĐ/m²"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <label className="block col-span-2">
                <span className="font-semibold text-stone-600">Mô tả / Ghi chú</span>
                <textarea
                  rows={2}
                  value={editingPrice.description || ''}
                  onChange={(e) => setEditingPrice({ ...editingPrice, description: e.target.value })}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <label className="col-span-2 inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingPrice.is_active ?? true}
                  onChange={(e) => setEditingPrice({ ...editingPrice, is_active: e.target.checked })}
                />
                <span className="font-semibold text-stone-700">Đang áp dụng vào công thức tính</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
              <button type="button" onClick={() => setEditingPrice(null)} className="px-4 py-2 rounded-xl bg-stone-100 cursor-pointer">
                Hủy
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-stone-900 text-white font-bold cursor-pointer">
                Lưu đơn giá
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL CREATE USER ==================== */}
      {showNewUserModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateUser} className="bg-white rounded-2xl w-full max-w-md p-6 space-y-3 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-bold text-sm">Tạo tài khoản người dùng mới</h3>
              <button type="button" onClick={() => setShowNewUserModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              required
              placeholder="Họ và tên"
              value={newUserForm.full_name}
              onChange={(e) => setNewUserForm({ ...newUserForm, full_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200"
            />
            <input
              required
              type="email"
              placeholder="Email"
              value={newUserForm.email}
              onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200"
            />
            <input
              required
              type="password"
              minLength={6}
              placeholder="Mật khẩu (>= 6 ký tự)"
              value={newUserForm.password}
              onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newUserForm.role}
                onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as UserRole })}
                className="px-3 py-2 rounded-xl border border-stone-200 bg-white font-semibold"
              >
                <option value="USER">USER</option>
                <option value="COMPANY_ADMIN">COMPANY_ADMIN</option>
                {currentUser.role === 'ADMIN' && <option value="ADMIN">ADMIN</option>}
              </select>
              <input
                placeholder="Tên công ty (nếu có)"
                value={newUserForm.company_name}
                onChange={(e) => setNewUserForm({ ...newUserForm, company_name: e.target.value })}
                className="px-3 py-2 rounded-xl border border-stone-200"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
              <button type="button" onClick={() => setShowNewUserModal(false)} className="px-4 py-2 rounded-xl bg-stone-100 cursor-pointer">
                Hủy
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-stone-900 text-white font-bold cursor-pointer">
                Tạo tài khoản
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL EDIT USER & CHANGE PASSWORD ==================== */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingUserEdit(true);
              setUserEditError(null);
              try {
                await adminUpdateUser(editingUser.id, {
                  full_name: editingUser.full_name.trim(),
                  email: editingUser.email.trim(),
                  phone_number: editingUser.phone_number.trim(),
                  address: editingUser.address.trim(),
                  company_name: editingUser.company_name.trim(),
                  bio: editingUser.bio.trim(),
                  role: editingUser.role,
                  plan: editingUser.plan,
                  is_active: editingUser.is_active,
                  ...(editingUser.new_password.trim() ? { new_password: editingUser.new_password.trim() } : {}),
                });
                setEditingUser(null);
                loadData();
              } catch (err) {
                setUserEditError(err instanceof Error ? err.message : 'Cập nhật người dùng thất bại.');
              } finally {
                setSavingUserEdit(false);
              }
            }}
            className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-3 text-xs shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2 border-b border-stone-100">
              <h3 className="font-bold text-sm text-stone-900">
                Chỉnh sửa người dùng {editingUser.id === currentUser.id ? '(Tài khoản của bạn)' : ''}
              </h3>
              <button type="button" onClick={() => setEditingUser(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {userEditError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 font-medium">
                ⚠️ {userEditError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="font-semibold text-stone-600">Họ và tên</span>
                <input
                  required
                  value={editingUser.full_name}
                  onChange={(e) => setEditingUser({ ...editingUser, full_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-stone-600">Email</span>
                <input
                  required
                  type="email"
                  value={editingUser.email}
                  onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="font-semibold text-stone-600">Số điện thoại</span>
                <input
                  value={editingUser.phone_number}
                  onChange={(e) => setEditingUser({ ...editingUser, phone_number: e.target.value })}
                  placeholder="VD: 0912 345 678"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-stone-600">Công ty / Đơn vị</span>
                <input
                  value={editingUser.company_name}
                  onChange={(e) => setEditingUser({ ...editingUser, company_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold text-stone-600">Địa chỉ</span>
              <input
                value={editingUser.address}
                onChange={(e) => setEditingUser({ ...editingUser, address: e.target.value })}
                placeholder="VD: Hà Nội"
                className="w-full px-3 py-2 rounded-xl border border-stone-200"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="font-semibold text-stone-600">Vai trò (Role)</span>
                <select
                  value={editingUser.role}
                  disabled={currentUser.role !== 'ADMIN'}
                  onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value as UserRole })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-semibold"
                >
                  <option value="USER">USER</option>
                  <option value="COMPANY_ADMIN">COMPANY_ADMIN</option>
                  {currentUser.role === 'ADMIN' && <option value="ADMIN">ADMIN</option>}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-stone-600">Gói tài khoản</span>
                <select
                  value={editingUser.plan}
                  onChange={(e) => setEditingUser({ ...editingUser, plan: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-semibold"
                >
                  <option value="free">Free</option>
                  <option value="pro">Pro</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold text-stone-600">Giới thiệu ngắn</span>
              <textarea
                rows={2}
                value={editingUser.bio}
                onChange={(e) => setEditingUser({ ...editingUser, bio: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200"
              />
            </label>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
              <label className="block font-bold text-amber-950">Đặt lại mật khẩu mới (để trống nếu không đổi)</label>
              <input
                type="password"
                minLength={6}
                placeholder="Nhập mật khẩu mới (>= 6 ký tự)..."
                value={editingUser.new_password}
                onChange={(e) => setEditingUser({ ...editingUser, new_password: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
              <button type="button" onClick={() => setEditingUser(null)} className="px-4 py-2 rounded-xl bg-stone-100 cursor-pointer">
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingUserEdit}
                className="px-5 py-2 rounded-xl bg-stone-900 text-white font-bold cursor-pointer disabled:opacity-60"
              >
                {savingUserEdit ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL VIEW AI LOG DETAIL ==================== */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm">
                  Chi tiết AI Log · {selectedLog.stage} ({selectedLog.provider})
                </h3>
                <p className="text-[11px] text-stone-500">
                  {selectedLog.used_model} · {selectedLog.latency_ms ? `${Math.round(selectedLog.latency_ms)}ms` : '—'}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedLog(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-stone-800">Người dùng: </span>
                  {selectedLog.user_full_name || selectedLog.user_email ? (
                    <span className="text-stone-900 font-semibold">
                      {selectedLog.user_full_name || 'Thành viên'}
                      {selectedLog.user_email ? ` (${selectedLog.user_email})` : ''}
                      {selectedLog.user_phone ? ` · ${selectedLog.user_phone}` : ''}
                    </span>
                  ) : (
                    <span className="text-stone-500">
                      Khách chưa đăng nhập {selectedLog.guest_session_id ? `(${selectedLog.guest_session_id})` : ''}
                    </span>
                  )}
                </div>
                {selectedLog.user_role && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                    {selectedLog.user_role}
                  </span>
                )}
              </div>
              {selectedLog.error_detail && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 font-mono whitespace-pre-wrap">
                  {selectedLog.error_detail}
                </div>
              )}
              <div>
                <div className="font-bold text-stone-700 mb-1">Prompt gửi đi:</div>
                <pre className="p-3 rounded-xl bg-stone-100 text-[11px] whitespace-pre-wrap max-h-48 overflow-y-auto">
                  {selectedLog.prompt_text}
                </pre>
              </div>
              {selectedLog.response_json && (
                <div>
                  <div className="font-bold text-stone-700 mb-1">JSON AI trả về:</div>
                  <pre className="p-3 rounded-xl bg-stone-900 text-emerald-300 text-[11px] whitespace-pre-wrap max-h-56 overflow-y-auto">
                    {JSON.stringify(selectedLog.response_json, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {preview3DAsset && (
        <AdminAsset3DPreviewModal
          asset={preview3DAsset}
          onClose={() => setPreview3DAsset(null)}
        />
      )}
    </div>
  );
};
