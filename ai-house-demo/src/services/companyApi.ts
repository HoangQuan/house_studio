import { getStoredToken } from './authApi';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').trim().replace(/\/$/, '');

export function resolveCompanyImageUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`;
}

function authHeaders(extra?: Record<string, string>): HeadersInit {
  const token = getStoredToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra || {}),
  };
}

async function handleApiResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Lỗi máy chủ (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) {
        msg = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

// ==================== VIETNAMESE CONSTRUCTION FORMATTERS & CONSTANTS ====================

export function formatVnd(amount: number | null | undefined): string {
  const v = Math.round(Number(amount || 0));
  return `${v.toLocaleString('vi-VN')} đ`;
}

/** Đọc nhanh số tiền sang chữ bình dân (VD: 1500000000 -> "1 tỷ 500 triệu đồng") để chủ thầu không gõ nhầm số 0! */
export function formatVndHumanWords(amount: number | null | undefined): string {
  const raw = Math.round(Number(amount || 0));
  if (!raw || Number.isNaN(raw)) return '0 đồng';
  const sign = raw < 0 ? 'Âm ' : '';
  const abs = Math.abs(raw);
  if (abs >= 1_000_000_000) {
    const ty = Math.floor(abs / 1_000_000_000);
    const trieu = Math.round((abs % 1_000_000_000) / 1_000_000);
    return trieu > 0 ? `${sign}${ty} tỷ ${trieu} triệu đồng` : `${sign}${ty} tỷ đồng`;
  }
  if (abs >= 1_000_000) {
    const trieu = Math.floor(abs / 1_000_000);
    const nghin = Math.round((abs % 1_000_000) / 1_000);
    return nghin > 0 ? `${sign}${trieu} triệu ${nghin} nghìn đồng` : `${sign}${trieu} triệu đồng`;
  }
  if (abs >= 1_000) {
    const nghin = Math.round(abs / 1_000);
    return `${sign}${nghin.toLocaleString('vi-VN')} nghìn đồng`;
  }
  return `${sign}${abs.toLocaleString('vi-VN')} đồng`;
}

export function formatDateVN(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return isoDate;
}

export function formatPricingValue(value: number | null | undefined, unit: string | null | undefined): string {
  const n = Number(value || 0);
  if (/vnđ|vnd|đ/i.test(unit || '')) {
    return formatVnd(n);
  }
  const rounded = Math.round(n * 100) / 100;
  return rounded.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

export function formatPlanExpiryLabel(endDate?: string | null): string | null {
  if (!endDate) return null;
  const end = new Date(endDate);
  if (Number.isNaN(end.getTime())) return null;
  const diffDays = Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  const dateStr = formatDateVN(endDate);
  if (diffDays <= 0) return `Hết hạn ${dateStr}`;
  return `Còn ${diffDays} ngày (đến ${dateStr})`;
}

export const CONTRACT_TYPE_LABELS: Record<string, { label: string; desc: string; icon: string }> = {
  turnkey: { label: 'Xây nhà trọn gói', desc: 'Chìa khóa trao tay từ móng đến bàn giao', icon: '🏠' },
  rough_only: { label: 'Thi công phần thô', desc: 'Móng, khung sàn, xây tô, điện nước âm', icon: '🧱' },
  interior: { label: 'Hoàn thiện nội thất', desc: 'Trần, sàn, tủ gỗ, lắp đặt thiết bị', icon: '🛋️' },
  renovation: { label: 'Sửa chữa / Cải tạo', desc: 'Phá dỡ, nâng tầng, cải tạo nhà cũ', icon: '🛠️' },
};

export const PROJECT_STATUS_LABELS: Record<string, { label: string; badgeClass: string }> = {
  planning: { label: 'Đang chuẩn bị', badgeClass: 'bg-sky-100 text-sky-800 border-sky-200' },
  in_progress: { label: 'Đang thi công', badgeClass: 'bg-amber-100 text-amber-900 border-amber-300' },
  paused: { label: 'Tạm dừng', badgeClass: 'bg-stone-200 text-stone-700 border-stone-300' },
  completed: { label: 'Đã bàn giao', badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  warranty: { label: 'Đang bảo hành', badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  cancelled: { label: 'Đã hủy', badgeClass: 'bg-red-100 text-red-700 border-red-200' },
};

export const PHASE_LABELS: Record<string, { label: string; color: string }> = {
  prep: { label: 'Chuẩn bị & Pháp lý', color: 'bg-sky-100 text-sky-900 border-sky-200' },
  foundation: { label: 'Phần móng & Ngầm', color: 'bg-amber-100 text-amber-900 border-amber-200' },
  structure: { label: 'Phần thô & Đổ mái', color: 'bg-orange-100 text-orange-900 border-orange-200' },
  mep: { label: 'Điện – Nước âm tường', color: 'bg-cyan-100 text-cyan-900 border-cyan-200' },
  finishing: { label: 'Hoàn thiện & Sơn', color: 'bg-purple-100 text-purple-900 border-purple-200' },
  handover: { label: 'Nghiệm thu & Bàn giao', color: 'bg-emerald-100 text-emerald-900 border-emerald-200' },
};

export const INCOME_CATEGORIES: Array<{ key: string; label: string; icon: string }> = [
  { key: 'deposit', label: 'Tạm ứng ký hợp đồng', icon: '🤝' },
  { key: 'stage_payment', label: 'Khách đóng tiền theo đợt', icon: '💵' },
  { key: 'variation_income', label: 'Thu tiền phát sinh thêm', icon: '➕' },
  { key: 'retention_release', label: 'Thu tiền giữ bảo hành', icon: '🛡️' },
  { key: 'other_income', label: 'Khoản tiền vào khác', icon: '📥' },
];

export const EXPENSE_CATEGORIES: Array<{ key: string; label: string; icon: string }> = [
  { key: 'materials_rough', label: 'Vật tư thô (Thép, Xi măng, Cát đá, Bê tông)', icon: '🧱' },
  { key: 'materials_finish', label: 'Vật tư hoàn thiện (Gạch, Sơn, Cửa, TBVS)', icon: '🎨' },
  { key: 'labor', label: 'Trả lương Nhân công / Đội thợ', icon: '👷' },
  { key: 'subcontractor', label: 'Trả Thầu phụ (Điện nước, Nhôm kính, Thạch cao)', icon: '⚡' },
  { key: 'equipment', label: 'Thuê máy móc, Cốp pha, Vận chuyển', icon: '🚚' },
  { key: 'site_overhead', label: 'Chi phí công trường, Xin phép, Điện nước', icon: '📋' },
  { key: 'other_expense', label: 'Khoản chi khác', icon: '📤' },
];

export const PRICING_CATEGORY_LABELS: Record<string, string> = {
  construction: 'Xây thô & Kết cấu',
  finishing: 'Hoàn thiện & Ốp lát',
  paint: 'Sơn nước & Chống thấm',
  addon: 'Hạng mục cộng thêm / Nội thất',
};

export function getTxCategoryLabel(txType: string, key: string): string {
  const list = txType === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const hit = list.find((c) => c.key === key);
  return hit ? `${hit.icon} ${hit.label}` : key;
}

// ==================== TYPES ====================

export interface FeatureCatalogItem {
  key: string;
  name: string;
  category: string;
  description: string;
  target_roles: string[];
}

export interface QuotaCatalogItem {
  key: string;
  name: string;
  unit: string;
  target_roles: string[];
  description: string;
}

export interface PlanItem {
  id: string;
  code: string;
  name: string;
  description: string;
  target_role: 'USER' | 'COMPANY_ADMIN' | string;
  billing_cycle: 'MONTHLY' | 'YEARLY' | 'LIFETIME' | string;
  price: number;
  yearly_discount_percent: number;
  features: string[];
  quotas: Record<string, number>;
  is_active: boolean;
  is_featured: boolean;
  order_index: number;
  active_subscribers_count: number;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionItem {
  id: string;
  user_id: string;
  plan_id: string;
  plan_code: string;
  plan_name: string;
  target_role: string;
  status: string;
  start_date: string;
  end_date?: string | null;
  assigned_by: string;
  admin_note?: string | null;
  extra_features: string[];
  blocked_features: string[];
  custom_quotas: Record<string, number>;
  user_name: string;
  user_email: string;
  user_role: string;
  user_company_name?: string | null;
  effective_features: string[];
  effective_quotas: Record<string, number>;
  created_at: string;
  updated_at: string;
}

export interface EffectivePermissions {
  plan_id?: string | null;
  plan_code: string;
  plan_name: string;
  status: string;
  end_date?: string | null;
  features: string[];
  quotas: Record<string, number>;
  usage: Record<string, number>;
  is_unlimited: boolean;
}

export interface PlanMatrixBundle {
  feature_catalog: FeatureCatalogItem[];
  quota_catalog: QuotaCatalogItem[];
  plans: PlanItem[];
  subscriptions: SubscriptionItem[];
}

export interface MyContactItem {
  id: string;
  owner_company_id: string;
  contact_type: 'guest' | 'linked_user' | string;
  contact_role: 'customer' | 'supplier' | 'subcontractor' | string;
  user_id?: string | null;
  linked_user_email?: string | null;
  linked_user_name?: string | null;
  full_name: string;
  phone_number?: string | null;
  email?: string | null;
  address?: string | null;
  avatar_url?: string | null;
  company_name?: string | null;
  specialty?: string | null;
  tax_code?: string | null;
  notes: string;
  project_count: number;
  created_at: string;
  updated_at: string;
}

export interface UserSearchCandidate {
  id: string;
  full_name: string;
  email: string;
  phone_number?: string | null;
  address?: string | null;
  avatar_url?: string | null;
  role: string;
}

export interface ProjectSupplierItem {
  id: string;
  project_id: string;
  contact_id: string;
  contact_name: string;
  contact_phone?: string | null;
  contact_role: string;
  company_name?: string | null;
  specialty?: string | null;
  supply_scope: string;
  notes: string;
}

export interface ProjectMilestoneItem {
  id: string;
  project_id: string;
  phase: string;
  code: string;
  title: string;
  description: string;
  planned_date?: string | null;
  actual_date?: string | null;
  status: 'pending' | 'in_progress' | 'completed' | 'skipped' | string;
  is_delayed: boolean;
  delay_days: number;
  weight_percent: number;
  payment_trigger_percent?: number | null;
  payment_status: 'none' | 'unpaid' | 'partial' | 'paid' | string;
  expected_payment_amount: number;
  collected_amount: number;
  remaining_payment_amount: number;
  sort_order: number;
  is_custom: boolean;
  evidence_photos: string[];
  notes: string;
}

export interface ProjectTransactionItem {
  id: string;
  project_id: string;
  tx_type: 'income' | 'expense';
  category: string;
  title: string;
  amount: number;
  tx_date: string;
  status: 'paid' | 'planned' | string;
  payment_method: 'bank_transfer' | 'cash' | 'other' | string;
  milestone_id?: string | null;
  milestone_title?: string | null;
  counterparty_contact_id?: string | null;
  counterparty_name?: string | null;
  receipt_url?: string | null;
  notes: string;
  created_at: string;
}

export interface ProjectVariationItem {
  id: string;
  project_id: string;
  title: string;
  description: string;
  variation_type: 'addition' | 'deduction';
  amount: number;
  status: 'pending' | 'approved' | 'rejected' | string;
  recorded_date: string;
  approved_date?: string | null;
  evidence_url?: string | null;
  notes: string;
  created_at: string;
}

export interface ProjectFinanceSummary {
  contract_value: number;
  approved_variation_net: number;
  adjusted_contract_value: number;
  pending_variation_count: number;
  variation_income_paid?: number;
  variation_remaining?: number;
  estimated_cost: number;
  total_income_paid: number;
  total_income_planned: number;
  total_expense_paid: number;
  total_expense_planned: number;
  net_cashflow: number;
  customer_receivable: number;
  budget_used_percent: number;
  expense_by_category: Record<string, number>;
}

export interface ConstructionProjectSummary {
  id: string;
  code: string;
  owner_company_id: string;
  owner_company_name?: string | null;
  name: string;
  customer_contact_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_type?: string | null;
  design_id?: string | null;
  design_name?: string | null;
  design_url?: string | null;
  site_address?: string | null;
  land_area_m2?: number | null;
  total_floor_area_m2?: number | null;
  floors: number;
  contract_type: string;
  status: string;
  start_date: string;
  expected_end_date: string;
  actual_end_date?: string | null;
  contract_value: number;
  estimated_cost: number;
  site_manager_name?: string | null;
  site_manager_phone?: string | null;
  thumbnail_url?: string | null;
  notes: string;
  client_share_token?: string | null;
  progress_percent: number;
  milestones_completed: number;
  milestones_total: number;
  delayed_milestones_count: number;
  next_milestone_title?: string | null;
  next_milestone_date?: string | null;
  suppliers_count: number;
  finance: ProjectFinanceSummary;
  created_at: string;
  updated_at: string;
}

export interface ConstructionProjectDetail extends ConstructionProjectSummary {
  customer?: MyContactItem | null;
  suppliers: ProjectSupplierItem[];
  milestones: ProjectMilestoneItem[];
  transactions: ProjectTransactionItem[];
  variations: ProjectVariationItem[];
}

export interface ClientPaymentRow {
  id: string;
  title: string;
  category: string;
  amount: number;
  tx_date: string;
  status: string;
  payment_method: string;
  milestone_title?: string | null;
  receipt_url?: string | null;
}

export interface ClientProjectProgress {
  project_id: string;
  code: string;
  name: string;
  company_name: string;
  site_address?: string | null;
  land_area_m2?: number | null;
  total_floor_area_m2?: number | null;
  floors: number;
  contract_type: string;
  status: string;
  start_date: string;
  expected_end_date: string;
  actual_end_date?: string | null;
  site_manager_name?: string | null;
  site_manager_phone?: string | null;
  customer_name?: string | null;
  design_id?: string | null;
  design_name?: string | null;
  design_url?: string | null;
  thumbnail_url?: string | null;
  progress_percent: number;
  milestones_completed: number;
  milestones_total: number;
  delayed_milestones_count: number;
  contract_value: number;
  approved_variation_net: number;
  adjusted_contract_value: number;
  total_customer_paid: number;
  customer_remaining: number;
  milestones: ProjectMilestoneItem[];
  approved_variations: ProjectVariationItem[];
  customer_payments: ClientPaymentRow[];
}

export interface ClientProjectCard {
  project_id: string;
  code: string;
  name: string;
  company_name: string;
  status: string;
  floors: number;
  start_date: string;
  expected_end_date: string;
  progress_percent: number;
  milestones_completed: number;
  milestones_total: number;
  client_share_token?: string | null;
  thumbnail_url?: string | null;
}

export interface CompanyDashboardData {
  total_projects: number;
  active_projects: number;
  completed_projects: number;
  total_contacts: number;
  total_suppliers: number;
  total_income_paid: number;
  total_expense_paid: number;
  net_cashflow: number;
  total_receivable: number;
  delayed_milestones_total: number;
  upcoming_milestones: Array<{
    milestone_id: string;
    project_id: string;
    project_name: string;
    project_code: string;
    title: string;
    phase: string;
    planned_date: string;
    days_left: number;
    is_delayed: boolean;
    payment_trigger_percent?: number | null;
  }>;
  permissions: EffectivePermissions;
}

export interface CompanyPricingRow {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  unit_price: number;
  coverage_rate?: number | null;
  description: string;
  is_active: boolean;
  owner_company_id?: string | null;
  overridden_by_company?: boolean;
  updated_at?: string | null;
}

export interface CompanyPricingListResponse {
  company_items: CompanyPricingRow[];
  system_defaults: CompanyPricingRow[];
  quota_limit: number;
  quota_used: number;
  can_edit: boolean;
}

export interface DesignPickerItem {
  id: string;
  name: string;
  floors: number;
  land_width: number;
  land_depth: number;
  land_area_m2: number;
  total_floor_area_m2?: number;
  estimated_turnkey_vnd?: number;
  estimated_rough_vnd?: number;
  estimated_finishing_vnd?: number;
  suggested_months?: number;
  thumbnail_url?: string | null;
  updated_at?: string | null;
}

export interface CompanyCatalogAssetRow {
  id: string;
  slug: string;
  override_slug?: string | null;
  asset_type: string;
  category: string;
  kind: string;
  name: string;
  description: string;
  icon: string;
  thumbnail_url: string;
  default_color?: string | null;
  metadata_json: Record<string, unknown>;
  pricing_material_id?: string | null;
  unit_price?: number | null;
  owner_company_id?: string | null;
  sort_order: number;
  is_active: boolean;
  updated_at?: string | null;
}

export interface CompanyCatalogListResponse {
  company_items: CompanyCatalogAssetRow[];
  system_defaults: CompanyCatalogAssetRow[];
  quota_limit: number;
  quota_used: number;
  can_edit: boolean;
}

export const COMPANY_ASSET_TYPE_LABELS: Record<string, string> = {
  furniture: 'Đồ nội thất 3D',
  facade: 'Mẫu Mặt tiền',
  wallpaper: 'Giấy dán & Ốp tường',
  floor_tile: 'Gạch sàn & Sàn gỗ',
  staircase: 'Cầu thang',
  ceiling: 'Kiểu trần',
  roof: 'Kiểu mái',
  tum: 'Kiểu tầng tum',
  wall_art: 'Tranh treo tường',
};

export const COMPANY_ASSET_CATEGORY_LABELS: Record<string, string> = {
  living: 'Phòng khách & Bếp',
  bedroom: 'Phòng ngủ',
  bathroom: 'Nhà vệ sinh',
  door: 'Cửa & Vách',
  structure: 'Kết cấu & Cầu thang',
  exterior: 'Ngoại thất & Mặt tiền',
  material: 'Vật liệu hoàn thiện',
  finish: 'Trang trí hoàn thiện',
};

export const FACADE_BASE_STYLE_OPTIONS = [
  { value: 'modern-box', label: 'Hiện đại tối giản (Khối vuông)' },
  { value: 'tropical-curved', label: 'Nhiệt đới Bo cong mềm mại' },
  { value: 'arch-classic', label: 'Địa Trung Hải (Vòm cong)' },
  { value: 'breeze-block', label: 'Gạch bông gió thoáng mát' },
  { value: 'neoclassical-columns', label: 'Tân cổ điển (Cột chỉ phào)' },
  { value: 'indochine-louvers', label: 'Đông Dương (Lam chớp gỗ)' },
  { value: 'cantilever-box', label: 'Khối hộp bay hiện đại' },
  { value: 'full-glass-luxury', label: 'Kính toàn khối sang trọng' },
  { value: 'japanese-timber', label: 'Lam gỗ phong cách Nhật' },
  { value: 'green-terrace', label: 'Mặt tiền Xanh nhiều bồn cây' },
];

export const FACADE_RAILING_OPTIONS = [
  { value: 'glass', label: 'Lan can Kính cường lực' },
  { value: 'iron', label: 'Lan can Sắt mỹ thuật thanh mảnh' },
  { value: 'baluster', label: 'Con tiện Tân cổ điển' },
  { value: 'planter', label: 'Lan can kết hợp Bồn hoa' },
];

export const FACADE_SHADING_OPTIONS = [
  { value: 'none', label: 'Không dùng hệ lam' },
  { value: 'vertical-wood', label: 'Lam gỗ đứng chống nắng' },
  { value: 'horizontal-slat', label: 'Lam ngang hiện đại' },
  { value: 'breeze-block', label: 'Mảng gạch bông gió' },
  { value: 'cnc-frame', label: 'Khung trang trí CNC' },
];

export const FACADE_CLADDING_OPTIONS = [
  { value: 'none', label: 'Sơn nước tiêu chuẩn' },
  { value: 'stone', label: 'Ốp đá tự nhiên mặt tiền' },
  { value: 'wood', label: 'Ốp gỗ / Nhựa giả gỗ' },
  { value: 'dark-frame', label: 'Viền khung nhôm tối màu' },
  { value: 'concrete', label: 'Bê tông trần nghệ thuật' },
];

export const FACADE_COLUMN_OPTIONS = [
  { value: 'minimal', label: 'Cột tối giản phẳng' },
  { value: 'classical', label: 'Cột tròn/vuông Tân cổ điển' },
  { value: 'framed', label: 'Cột khung hộp nổi khối' },
];

// ==================== API FUNCTIONS ====================

export async function fetchMyPermissions(): Promise<EffectivePermissions> {
  const res = await fetch(`${API_BASE}/api/v1/plans/me/permissions`, { headers: authHeaders() });
  return handleApiResponse(res);
}

export async function fetchAdminPlanMatrix(targetRole = 'all'): Promise<PlanMatrixBundle> {
  const res = await fetch(
    `${API_BASE}/api/v1/plans/admin/matrix?target_role=${encodeURIComponent(targetRole)}`,
    { headers: authHeaders() }
  );
  return handleApiResponse(res);
}

export async function adminCreatePlan(payload: Partial<PlanItem>): Promise<PlanItem> {
  const res = await fetch(`${API_BASE}/api/v1/plans/admin`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function adminUpdatePlan(planId: string, payload: Partial<PlanItem>): Promise<PlanItem> {
  const res = await fetch(`${API_BASE}/api/v1/plans/admin/${planId}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function adminDeletePlan(planId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/plans/admin/${planId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

export async function adminAssignSubscription(payload: {
  user_id: string;
  plan_id: string;
  status?: string;
  duration_months?: number | null;
  extra_features?: string[];
  blocked_features?: string[];
  custom_quotas?: Record<string, number>;
  admin_note?: string;
}): Promise<SubscriptionItem> {
  const res = await fetch(`${API_BASE}/api/v1/plans/admin/subscriptions`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function adminCancelSubscription(subId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/plans/admin/subscriptions/${subId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

// Company Portal APIs
export async function fetchCompanyDashboard(): Promise<CompanyDashboardData> {
  const res = await fetch(`${API_BASE}/api/v1/company/dashboard`, { headers: authHeaders(), cache: 'no-store' });
  return handleApiResponse(res);
}

export async function fetchCompanyContacts(role = 'all', q = ''): Promise<MyContactItem[]> {
  const params = new URLSearchParams({ role, q });
  const res = await fetch(`${API_BASE}/api/v1/company/contacts?${params}`, { headers: authHeaders(), cache: 'no-store' });
  return handleApiResponse(res);
}

export async function searchRegisteredUsers(q: string): Promise<UserSearchCandidate[]> {
  const res = await fetch(`${API_BASE}/api/v1/company/contacts/search-users?q=${encodeURIComponent(q)}`, {
    headers: authHeaders(),
    cache: 'no-store',
  });
  return handleApiResponse(res);
}

export async function createCompanyContact(payload: Partial<MyContactItem>): Promise<MyContactItem> {
  const res = await fetch(`${API_BASE}/api/v1/company/contacts`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function updateCompanyContact(id: string, payload: Partial<MyContactItem>): Promise<MyContactItem> {
  const res = await fetch(`${API_BASE}/api/v1/company/contacts/${id}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function deleteCompanyContact(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/company/contacts/${id}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

export async function fetchDesignPicker(q = ''): Promise<DesignPickerItem[]> {
  const res = await fetch(`${API_BASE}/api/v1/company/designs-picker?q=${encodeURIComponent(q)}`, {
    headers: authHeaders(),
    cache: 'no-store',
  });
  return handleApiResponse(res);
}

export async function resolveDesignPickerLink(
  urlOrId: string
): Promise<{ found: boolean; item: DesignPickerItem | null }> {
  const res = await fetch(
    `${API_BASE}/api/v1/company/designs-picker/resolve?url_or_id=${encodeURIComponent(urlOrId)}`,
    {
      headers: authHeaders(),
      cache: 'no-store',
    }
  );
  return handleApiResponse(res);
}

export async function fetchCompanyProjects(statusFilter = 'all', q = ''): Promise<ConstructionProjectSummary[]> {
  const params = new URLSearchParams({ status_filter: statusFilter, q });
  const res = await fetch(`${API_BASE}/api/v1/company/projects?${params}`, { headers: authHeaders(), cache: 'no-store' });
  return handleApiResponse(res);
}

export async function fetchProjectDetail(projectId: string): Promise<ConstructionProjectDetail> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}`, { headers: authHeaders(), cache: 'no-store' });
  return handleApiResponse(res);
}

export async function createCompanyProject(payload: {
  name: string;
  customer_contact_id?: string | null;
  design_id?: string | null;
  design_url?: string | null;
  site_address?: string;
  land_area_m2?: number | null;
  total_floor_area_m2?: number | null;
  floors: number;
  contract_type: string;
  status?: string;
  start_date: string;
  expected_end_date: string;
  contract_value: number;
  estimated_cost: number;
  site_manager_name?: string;
  site_manager_phone?: string;
  notes?: string;
  suppliers: Array<{ contact_id: string; supply_scope?: string; notes?: string }>;
  auto_generate_milestones?: boolean;
  selected_milestone_codes?: string[];
}): Promise<ConstructionProjectDetail> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function updateCompanyProject(
  projectId: string,
  payload: Record<string, unknown>
): Promise<ConstructionProjectDetail> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function deleteCompanyProject(projectId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

export async function addProjectSupplier(
  projectId: string,
  payload: { contact_id: string; supply_scope?: string; notes?: string }
): Promise<ProjectSupplierItem> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/suppliers`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function removeProjectSupplier(projectId: string, linkId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/suppliers/${linkId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

export async function createProjectMilestone(
  projectId: string,
  payload: {
    phase: string;
    title: string;
    description?: string;
    planned_date?: string | null;
    actual_date?: string | null;
    status?: string;
    weight_percent?: number;
    payment_trigger_percent?: number | null;
    payment_status?: string;
    notes?: string;
  }
): Promise<ProjectMilestoneItem> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/milestones`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function updateProjectMilestone(
  projectId: string,
  milestoneId: string,
  payload: {
    phase: string;
    title: string;
    description?: string;
    planned_date?: string | null;
    actual_date?: string | null;
    status: string;
    weight_percent?: number;
    payment_trigger_percent?: number | null;
    payment_status?: string;
    evidence_photos?: string[];
    notes?: string;
    cascade_shift_days?: number;
  }
): Promise<ProjectMilestoneItem> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/milestones/${milestoneId}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function deleteProjectMilestone(projectId: string, milestoneId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/milestones/${milestoneId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

export async function reorderProjectMilestones(
  projectId: string,
  milestoneIds: string[]
): Promise<ProjectMilestoneItem[]> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/milestones/reorder`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify({ milestone_ids: milestoneIds }),
  });
  return handleApiResponse(res);
}

export async function createProjectTransaction(
  projectId: string,
  payload: {
    tx_type: 'income' | 'expense';
    category: string;
    title: string;
    amount: number;
    tx_date: string;
    status?: 'paid' | 'planned';
    payment_method?: 'bank_transfer' | 'cash' | 'other';
    milestone_id?: string | null;
    counterparty_contact_id?: string | null;
    counterparty_name?: string | null;
    receipt_url?: string | null;
    notes?: string;
  }
): Promise<ProjectTransactionItem> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/transactions`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function updateProjectTransaction(
  projectId: string,
  txId: string,
  payload: {
    tx_type: 'income' | 'expense';
    category: string;
    title: string;
    amount: number;
    tx_date: string;
    status?: 'paid' | 'planned';
    payment_method?: 'bank_transfer' | 'cash' | 'other';
    milestone_id?: string | null;
    counterparty_contact_id?: string | null;
    counterparty_name?: string | null;
    receipt_url?: string | null;
    notes?: string;
  }
): Promise<ProjectTransactionItem> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/transactions/${txId}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function deleteProjectTransaction(projectId: string, txId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/transactions/${txId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

export async function fetchCompanyPricing(): Promise<CompanyPricingListResponse> {
  const res = await fetch(`${API_BASE}/api/v1/company/pricing`, { headers: authHeaders(), cache: 'no-store' });
  return handleApiResponse(res);
}

export async function createCompanyPricing(payload: {
  code?: string;
  name: string;
  category: string;
  unit: string;
  unit_price: number;
  coverage_rate?: number | null;
  description?: string;
  is_active?: boolean;
}): Promise<CompanyPricingRow> {
  const res = await fetch(`${API_BASE}/api/v1/company/pricing`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function updateCompanyPricing(
  itemId: string,
  payload: {
    code?: string;
    name: string;
    category: string;
    unit: string;
    unit_price: number;
    coverage_rate?: number | null;
    description?: string;
    is_active?: boolean;
  }
): Promise<CompanyPricingRow> {
  const res = await fetch(`${API_BASE}/api/v1/company/pricing/${itemId}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function deleteCompanyPricing(itemId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/company/pricing/${itemId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

// ==================== ĐỢT 2: UPLOAD ẢNH, PHÁT SINH & TIẾN ĐỘ CHỦ NHÀ ====================

export async function uploadCompanyImage(
  file: File,
  folder: 'milestones' | 'receipts' | 'variations' = 'milestones'
): Promise<{ url: string; filename: string; size: number }> {
  const token = getStoredToken();
  const fd = new FormData();
  fd.append('file', file);
  fd.append('folder', folder);
  const res = await fetch(`${API_BASE}/api/v1/company/upload-image`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: fd,
  });
  return handleApiResponse(res);
}

export async function uploadMilestonePhoto(
  projectId: string,
  milestoneId: string,
  file: File
): Promise<ProjectMilestoneItem> {
  const token = getStoredToken();
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(
    `${API_BASE}/api/v1/company/projects/${projectId}/milestones/${milestoneId}/photos`,
    {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    }
  );
  return handleApiResponse(res);
}

export async function createProjectVariation(
  projectId: string,
  payload: {
    title: string;
    description?: string;
    variation_type: 'addition' | 'deduction';
    amount: number;
    status?: 'pending' | 'approved' | 'rejected';
    recorded_date: string;
    evidence_url?: string | null;
    notes?: string;
  }
): Promise<ProjectVariationItem> {
  const res = await fetch(`${API_BASE}/api/v1/company/projects/${projectId}/variations`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function updateProjectVariation(
  projectId: string,
  variationId: string,
  payload: {
    title: string;
    description?: string;
    variation_type: 'addition' | 'deduction';
    amount: number;
    status: 'pending' | 'approved' | 'rejected';
    recorded_date: string;
    evidence_url?: string | null;
    notes?: string;
  }
): Promise<ProjectVariationItem> {
  const res = await fetch(
    `${API_BASE}/api/v1/company/projects/${projectId}/variations/${variationId}`,
    {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    }
  );
  return handleApiResponse(res);
}

export async function deleteProjectVariation(projectId: string, variationId: string): Promise<void> {
  const res = await fetch(
    `${API_BASE}/api/v1/company/projects/${projectId}/variations/${variationId}`,
    {
      method: 'DELETE',
      headers: authHeaders(),
    }
  );
  await handleApiResponse(res);
}

export async function fetchClientProgressByToken(shareToken: string): Promise<ClientProjectProgress> {
  const res = await fetch(
    `${API_BASE}/api/v1/company/client-progress/${encodeURIComponent(shareToken)}`
  );
  return handleApiResponse(res);
}

export async function fetchMyHomeProjects(): Promise<ClientProjectCard[]> {
  const res = await fetch(`${API_BASE}/api/v1/company/my-home-projects`, {
    headers: authHeaders(),
  });
  return handleApiResponse(res);
}

// ==================== COMPANY CUSTOM CATALOG ASSETS (ĐỢT 3) ====================

export async function fetchCompanyCatalog(): Promise<CompanyCatalogListResponse> {
  const res = await fetch(`${API_BASE}/api/v1/company/catalog`, {
    headers: authHeaders(),
    cache: 'no-store',
  });
  return handleApiResponse(res);
}

export async function createCompanyCatalogAsset(payload: {
  override_slug?: string | null;
  asset_type: string;
  category: string;
  kind: string;
  name: string;
  description?: string;
  icon?: string;
  thumbnail_url?: string;
  default_color?: string | null;
  metadata_json?: Record<string, unknown>;
  pricing_material_id?: string | null;
  unit_price?: number | null;
  sort_order?: number;
  is_active?: boolean;
}): Promise<CompanyCatalogAssetRow> {
  const res = await fetch(`${API_BASE}/api/v1/company/catalog`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function updateCompanyCatalogAsset(
  assetId: string,
  payload: {
    override_slug?: string | null;
    asset_type: string;
    category: string;
    kind: string;
    name: string;
    description?: string;
    icon?: string;
    thumbnail_url?: string;
    default_color?: string | null;
    metadata_json?: Record<string, unknown>;
    pricing_material_id?: string | null;
    unit_price?: number | null;
    sort_order?: number;
    is_active?: boolean;
  }
): Promise<CompanyCatalogAssetRow> {
  const res = await fetch(`${API_BASE}/api/v1/company/catalog/${assetId}`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  return handleApiResponse(res);
}

export async function deleteCompanyCatalogAsset(assetId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/company/catalog/${assetId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handleApiResponse(res);
}

export async function uploadCompanyCatalogAssetFile(
  file: File,
  folder = 'catalog'
): Promise<{ url: string; filename: string; size: number }> {
  const form = new FormData();
  form.append('file', file);
  form.append('folder', folder);
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/v1/company/upload-asset`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  return handleApiResponse(res);
}

export interface DefaultMilestoneTemplateItem {
  phase: string;
  code: string;
  title: string;
  description: string;
  payment_trigger_percent?: number | null;
}

/**
 * Danh sách bộ mốc chuẩn ngành xây dựng tương ứng với hình thức thi công & số tầng
 * (khớp 100% mã mốc với `app/services/milestone_templates.py` ở Backend).
 */
export function getDefaultMilestonePreview(
  floors: number,
  contractType: string
): DefaultMilestoneTemplateItem[] {
  const safeFloors = Math.max(1, Math.min(10, Math.round(floors || 2)));
  const items: DefaultMilestoneTemplateItem[] = [];

  if (contractType === 'interior') {
    return [
      { phase: 'prep', code: 'site_handover', title: 'Nhận mặt bằng & Đo đạc thực tế', description: 'Kiểm tra hiện trạng tường, trần, đường điện nước', payment_trigger_percent: 30 },
      { phase: 'mep', code: 'mep_adjust', title: 'Chỉnh sửa điện nước & Trần thạch cao', description: 'Đi bổ sung ổ cắm, đèn chiếu sáng, đóng trần thạch cao' },
      { phase: 'finishing', code: 'paint_floor', title: 'Sơn tường, ốp vách & Lát sàn gỗ', description: 'Hoàn thiện tường, vách lam trang trí và sàn gỗ', payment_trigger_percent: 30 },
      { phase: 'finishing', code: 'cabinet_install', title: 'Lắp đặt tủ bếp, tủ áo & đồ gỗ cố định', description: 'Lắp đặt đồ gỗ sản xuất tại xưởng khớp thực tế', payment_trigger_percent: 25 },
      { phase: 'finishing', code: 'loose_furniture', title: 'Bố trí sofa, bàn ăn, rèm & thiết bị', description: 'Lắp đặt thiết bị bếp, đèn trang trí, rèm cửa và nội thất rời' },
      { phase: 'handover', code: 'handover', title: 'Vệ sinh, nghiệm thu & Bàn giao', description: 'Kiểm tra tổng thể, vệ sinh và bàn giao chủ nhà', payment_trigger_percent: 15 },
    ];
  }

  if (contractType === 'renovation') {
    return [
      { phase: 'prep', code: 'groundbreaking', title: 'Khởi công & Phá dỡ hiện trạng', description: 'Che chắn, tháo dỡ hạng mục cũ và vận chuyển xà bần', payment_trigger_percent: 20 },
      { phase: 'structure', code: 'structural_reinforce', title: 'Gia cố kết cấu & Xây tường mới', description: 'Gia cố dầm/cột, xây tường ngăn phòng mới', payment_trigger_percent: 25 },
      { phase: 'mep', code: 'mep_rough', title: 'Đi lại hệ thống điện – nước âm tường', description: 'Thay mới ống cấp thoát nước, dây điện, ống máy lạnh' },
      { phase: 'finishing', code: 'plaster_waterproof', title: 'Tô trát & Chống thấm WC, ban công', description: 'Tô phẳng tường, chống thấm kỹ và thử nước', payment_trigger_percent: 25 },
      { phase: 'finishing', code: 'tiling_ceiling', title: 'Ốp lát gạch & Đóng trần thạch cao', description: 'Ốp lát gạch nền, WC, đá cầu thang và đóng trần' },
      { phase: 'finishing', code: 'paint_fixtures', title: 'Sơn nước & Lắp đặt thiết bị, cửa', description: 'Sơn phủ hoàn thiện, lắp cửa, thiết bị vệ sinh và đèn', payment_trigger_percent: 15 },
      { phase: 'handover', code: 'handover', title: 'Nghiệm thu & Bàn giao công trình', description: 'Vệ sinh sạch sẽ, chạy thử điện nước và bàn giao', payment_trigger_percent: 15 },
    ];
  }

  if (contractType === 'rough_only') {
    items.push(
      { phase: 'prep', code: 'site_prep', title: 'Bàn giao mặt bằng & Xin phép xây dựng', description: 'Định vị tim mốc ranh đất, tập kết vật tư', payment_trigger_percent: 15 },
      { phase: 'prep', code: 'groundbreaking', title: 'Lễ động thổ / Khởi công', description: 'Tổ chức lễ động thổ khởi công cùng chủ nhà' },
      { phase: 'foundation', code: 'foundation_pour', title: 'Đào đất, ép cọc & Đổ bê tông móng', description: 'Thi công đài móng, giằng móng, bể phốt và đổ bê tông móng', payment_trigger_percent: 20 }
    );
    for (let fl = 1; fl <= safeFloors; fl++) {
      const isTop = fl === safeFloors;
      items.push({
        phase: 'structure',
        code: isTop ? 'roof_pour' : `floor_${fl}_slab`,
        title: isTop ? `Cất nóc / Đổ mái hoàn thiện (Tầng ${fl})` : `Đổ bê tông sàn / mái Tầng ${fl}`,
        description: 'Gia công cốp pha, lắp dựng cốt thép và đổ bê tông',
        payment_trigger_percent: isTop ? 20 : fl === 1 ? 15 : null,
      });
    }
    items.push(
      { phase: 'structure', code: 'brick_walls', title: 'Xây tường bao & Tường ngăn phòng', description: 'Xây tường gạch các tầng, đổ lanh tô và xây cầu thang', payment_trigger_percent: 15 },
      { phase: 'mep', code: 'mep_rough', title: 'Đi ống điện, nước & Chờ điều hòa âm tường', description: 'Luồn ống gen điện, ống nước và thử áp đường ống' },
      { phase: 'finishing', code: 'plaster_waterproof', title: 'Tô trát trong ngoài & Chống thấm', description: 'Tô phẳng tường trong/ngoài và chống thấm sàn WC, mái' },
      { phase: 'handover', code: 'handover_rough', title: 'Nghiệm thu & Bàn giao phần thô', description: 'Kiểm tra độ phẳng, chống thấm và quyết toán phần thô', payment_trigger_percent: 15 }
    );
    return items;
  }

  // Mặc định: turnkey (Xây nhà trọn gói)
  items.push(
    { phase: 'prep', code: 'site_prep', title: 'Khảo sát, Ký HĐ & Bàn giao mặt bằng', description: 'Đo đạc ranh đất, thống nhất bản vẽ và bàn giao mặt bằng', payment_trigger_percent: 15 },
    { phase: 'prep', code: 'permit_notice', title: 'Hoàn tất GPXD & Thông báo khởi công', description: 'Nộp hồ sơ xin phép xây dựng, chụp hiện trạng liền kề' },
    { phase: 'prep', code: 'groundbreaking', title: 'Lễ động thổ / Khởi công công trình', description: 'Động thổ khởi công đúng ngày đẹp đã thống nhất' },
    { phase: 'foundation', code: 'foundation_pour', title: 'Ép cọc, làm thép & Đổ bê tông móng', description: 'Đào móng, cốt thép đài/giằng móng, hầm tự hoại và đổ móng', payment_trigger_percent: 15 }
  );
  for (let fl = 1; fl <= safeFloors; fl++) {
    const isTop = fl === safeFloors;
    items.push({
      phase: 'structure',
      code: isTop ? 'roof_pour' : `floor_${fl}_slab`,
      title: isTop ? `Cất nóc / Đổ mái hoàn thiện (Tầng ${fl})` : `Đổ bê tông sàn / mái Tầng ${fl}`,
      description: isTop
        ? 'Nghiệm thu thép mái, lễ cất nóc và đổ bê tông mái'
        : `Lắp cốp pha, nghiệm thu sắt sàn dầm Tầng ${fl} và đổ bê tông`,
      payment_trigger_percent: isTop ? 20 : fl === 1 ? 15 : null,
    });
  }
  items.push(
    { phase: 'structure', code: 'brick_walls', title: 'Xây tường bao & Tường ngăn phòng', description: 'Xây tường gạch toàn bộ các tầng theo mặt bằng' },
    { phase: 'mep', code: 'mep_rough', title: 'Thi công điện – nước & Điều hòa âm tường', description: 'Đi ống điện, mạng, ống cấp thoát nước và thử áp lực' },
    { phase: 'finishing', code: 'plaster_waterproof', title: 'Tô trát trong ngoài & Chống thấm', description: 'Tô tường và chống thấm kỹ WC, sân thượng, ban công, mái', payment_trigger_percent: 15 },
    { phase: 'finishing', code: 'tiling_ceiling', title: 'Ốp lát gạch, đá cầu thang & Trần thạch cao', description: 'Cán nền, ốp lát gạch, đá cầu thang và đóng trần' },
    { phase: 'finishing', code: 'painting', title: 'Bả matit & Sơn hoàn thiện nội – ngoại thất', description: 'Sơn chống thấm, sơn lót kháng kiềm và 2 lớp sơn phủ', payment_trigger_percent: 10 },
    { phase: 'finishing', code: 'doors_fixtures', title: 'Lắp đặt cửa, lan can, thiết bị WC & đèn', description: 'Lắp cửa chính, cửa phòng, nhôm kính, lan can, TBVS và đèn' },
    { phase: 'handover', code: 'handover', title: 'Vệ sinh, Nghiệm thu & Bàn giao chìa khóa', description: 'Vệ sinh công nghiệp, kiểm tra tổng thể và bàn giao nhà', payment_trigger_percent: 10 }
  );
  return items;
}
