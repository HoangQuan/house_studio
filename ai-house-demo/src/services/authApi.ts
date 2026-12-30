const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').trim().replace(/\/$/, '');
const TOKEN_KEY = 'ai-house-demo:access-token';
const USER_KEY = 'ai-house-demo:current-user';

export type UserRole = 'ADMIN' | 'COMPANY_ADMIN' | 'USER';

export interface AuthUser {
  id: string;
  role: UserRole;
  full_name: string;
  username?: string | null;
  email: string;
  phone_number?: string | null;
  address?: string | null;
  avatar_url?: string | null;
  company_name?: string | null;
  bio?: string | null;
  plan: string;
  is_active: boolean;
  created_at: string;
  design_count?: number;
  project_count?: number;
}

export interface ProfileDesignItem {
  id: string;
  design_key: string;
  name: string;
  author_name: string;
  specs_label: string;
  status: string;
  is_public: boolean;
  is_template: boolean;
  view_count: number;
  like_count: number;
  thumbnail_url?: string | null;
  updated_at?: string | null;
}

export interface AdminStats {
  total_users: number;
  total_templates: number;
  total_catalog_assets: number;
  total_designs: number;
  total_ai_calls: number;
  failed_ai_calls: number;
  total_input_tokens: number;
  total_output_tokens: number;
}

export interface AdminTemplateItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  tag: string;
  summary: string;
  specs_label: string;
  main_hex: string;
  accent_hex: string;
  roof_hex: string;
  sample_prompt: string;
  preset_json: Record<string, unknown>;
  thumbnail_url?: string | null;
  sort_order: number;
  is_active: boolean;
  updated_at: string;
}

export interface AdminCatalogItem {
  id: string;
  slug: string;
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
  updated_at: string;
}

export interface PricingMaterialItem {
  id: string;
  code: string;
  name: string;
  category: 'paint' | 'construction' | 'finishing' | 'addon' | string;
  unit: string;
  unit_price: number;
  coverage_rate?: number | null;
  description: string;
  owner_company_id?: string | null;
  sort_order: number;
  is_active: boolean;
  updated_at: string;
}

export interface AdminAILogItem {
  id: string;
  user_id?: string | null;
  user_full_name?: string | null;
  user_email?: string | null;
  user_phone?: string | null;
  user_role?: string | null;
  guest_session_id?: string | null;
  client_ip?: string | null;
  design_id?: string | null;
  stage: string;
  provider: string;
  used_model?: string | null;
  node_base_url?: string | null;
  prompt_text: string;
  response_text?: string | null;
  response_json?: Record<string, unknown> | null;
  input_token?: number | null;
  output_token?: number | null;
  latency_ms?: number | null;
  status: string;
  http_status?: number | null;
  error_detail?: string | null;
  created_at: string;
}

export interface AdminDesignItem {
  id: string;
  name: string;
  status: 'draft' | 'saved' | 'published' | string;
  is_public: boolean;
  current_version: number;
  template_slug?: string | null;
  specs_label: string;
  thumbnail_url?: string | null;
  view_count: number;
  like_count: number;
  user_id?: string | null;
  user_full_name?: string | null;
  user_email?: string | null;
  user_phone?: string | null;
  user_role?: string | null;
  guest_session_id?: string | null;
  client_ip?: string | null;
  created_at: string;
  updated_at: string;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function saveAuthSession(token: string, user: AuthUser): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore
  }
}

export function clearAuthSession(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || `Lỗi máy chủ (HTTP ${res.status})`);
  }
  return data as T;
}

function readCurrentGuestFingerprint(): string | null {
  try {
    const ls = localStorage.getItem('ai-house-demo:guest-session-id');
    if (ls) return ls;
    const m = document.cookie.match(/(?:^|; )ngoinhaso_guest_fp=([^;]*)/);
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}

export async function claimGuestSessionApi(guestSessionId?: string | null): Promise<void> {
  const gid = guestSessionId || readCurrentGuestFingerprint();
  if (!gid) return;
  try {
    await apiFetch('/api/v1/auth/me/claim-guest', {
      method: 'POST',
      body: JSON.stringify({ guest_session_id: gid }),
    });
  } catch {
    // Non-blocking best-effort merge
  }
}

export interface AuthTokenResult {
  access_token: string;
  user: AuthUser;
  is_new_contractor_trial?: boolean;
  trial_plan_name?: string | null;
  trial_ends_at?: string | null;
}

export interface ContractorTrialWelcomePayload {
  full_name: string;
  company_name?: string | null;
  trial_plan_name: string;
  trial_ends_at?: string | null;
}

const CONTRACTOR_WELCOME_KEY = 'ai-house-demo:contractor-trial-welcome';

export function savePendingContractorWelcome(payload: ContractorTrialWelcomePayload): void {
  try {
    sessionStorage.setItem(CONTRACTOR_WELCOME_KEY, JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent('ngoinhaso:contractor-trial-welcome', { detail: payload }));
  } catch {
    // ignore
  }
}

export function consumePendingContractorWelcome(): ContractorTrialWelcomePayload | null {
  try {
    const raw = sessionStorage.getItem(CONTRACTOR_WELCOME_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(CONTRACTOR_WELCOME_KEY);
    return JSON.parse(raw) as ContractorTrialWelcomePayload;
  } catch {
    return null;
  }
}

export async function loginApi(identifier: string, password: string): Promise<AuthTokenResult> {
  const res = await apiFetch<AuthTokenResult>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });
  saveAuthSession(res.access_token, res.user);
  void claimGuestSessionApi();
  return res;
}

export async function registerApi(payload: {
  full_name: string;
  email: string;
  password: string;
  phone_number?: string;
  company_name?: string;
  account_type?: 'user' | 'contractor';
}): Promise<AuthTokenResult> {
  const res = await apiFetch<AuthTokenResult>('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  saveAuthSession(res.access_token, res.user);
  if (res.is_new_contractor_trial) {
    savePendingContractorWelcome({
      full_name: res.user.full_name,
      company_name: res.user.company_name,
      trial_plan_name: res.trial_plan_name || 'Nhà thầu Chuyên nghiệp (Pro)',
      trial_ends_at: res.trial_ends_at || null,
    });
  } else if (payload.account_type !== 'contractor') {
    void claimGuestSessionApi();
  }
  return res;
}

export async function fetchAuthConfigApi(): Promise<{ google_client_id: string }> {
  try {
    return await apiFetch<{ google_client_id: string }>('/api/v1/auth/config');
  } catch {
    return { google_client_id: '' };
  }
}

export async function googleAuthApi(
  idToken: string,
  opts?: {
    account_type?: 'user' | 'contractor';
    phone_number?: string;
    company_name?: string;
  }
): Promise<AuthTokenResult> {
  const res = await apiFetch<AuthTokenResult>('/api/v1/auth/google', {
    method: 'POST',
    body: JSON.stringify({
      id_token: idToken,
      account_type: opts?.account_type || 'user',
      phone_number: opts?.phone_number || undefined,
      company_name: opts?.company_name || undefined,
    }),
  });
  saveAuthSession(res.access_token, res.user);
  if (res.is_new_contractor_trial) {
    savePendingContractorWelcome({
      full_name: res.user.full_name,
      company_name: res.user.company_name,
      trial_plan_name: res.trial_plan_name || 'Nhà thầu Chuyên nghiệp (Pro)',
      trial_ends_at: res.trial_ends_at || null,
    });
  } else if (opts?.account_type !== 'contractor') {
    void claimGuestSessionApi();
  }
  return res;
}

export async function fetchMeApi(): Promise<AuthUser | null> {
  if (!getStoredToken()) return null;
  try {
    const user = await apiFetch<AuthUser>('/api/v1/auth/me');
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    return user;
  } catch {
    clearAuthSession();
    return null;
  }
}

// ==================== ADMIN API ====================
export const adminGetStats = () => apiFetch<AdminStats>('/api/v1/admin/stats');

export const adminListTemplates = (q = '') =>
  apiFetch<AdminTemplateItem[]>(`/api/v1/admin/templates${q ? `?q=${encodeURIComponent(q)}` : ''}`);

export const adminCreateTemplate = (payload: Partial<AdminTemplateItem>) =>
  apiFetch<AdminTemplateItem>('/api/v1/admin/templates', { method: 'POST', body: JSON.stringify(payload) });

export const adminUpdateTemplate = (id: string, payload: Partial<AdminTemplateItem>) =>
  apiFetch<AdminTemplateItem>(`/api/v1/admin/templates/${id}`, { method: 'PUT', body: JSON.stringify(payload) });

export const adminDeleteTemplate = (id: string) =>
  apiFetch<{ ok: boolean }>(`/api/v1/admin/templates/${id}`, { method: 'DELETE' });

export const adminListCatalog = (assetType = 'all', q = '') => {
  const params = new URLSearchParams();
  if (assetType && assetType !== 'all') params.set('asset_type', assetType);
  if (q) params.set('q', q);
  const qs = params.toString();
  return apiFetch<AdminCatalogItem[]>(`/api/v1/admin/catalog${qs ? `?${qs}` : ''}`);
};

export const adminCreateCatalogAsset = (payload: Partial<AdminCatalogItem>) =>
  apiFetch<AdminCatalogItem>('/api/v1/admin/catalog', { method: 'POST', body: JSON.stringify(payload) });

export const adminUpdateCatalogAsset = (id: string, payload: Partial<AdminCatalogItem>) =>
  apiFetch<AdminCatalogItem>(`/api/v1/admin/catalog/${id}`, { method: 'PUT', body: JSON.stringify(payload) });

export const adminDeleteCatalogAsset = (id: string) =>
  apiFetch<{ ok: boolean }>(`/api/v1/admin/catalog/${id}`, { method: 'DELETE' });

export const adminListUsers = (role = 'all', q = '') => {
  const params = new URLSearchParams();
  if (role && role !== 'all') params.set('role', role);
  if (q) params.set('q', q);
  const qs = params.toString();
  return apiFetch<AuthUser[]>(`/api/v1/admin/users${qs ? `?${qs}` : ''}`);
};

export const adminCreateUser = (payload: {
  full_name: string;
  email: string;
  password: string;
  role: UserRole;
  company_name?: string;
  plan?: string;
}) => apiFetch<AuthUser>('/api/v1/admin/users', { method: 'POST', body: JSON.stringify(payload) });

export const adminUpdateUser = (
  id: string,
  payload: Partial<
    Pick<
      AuthUser,
      'full_name' | 'email' | 'username' | 'phone_number' | 'address' | 'company_name' | 'bio' | 'role' | 'plan' | 'is_active'
    >
  > & { new_password?: string }
) => apiFetch<AuthUser>(`/api/v1/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const adminListLogs = (stage = 'all', status = 'all') => {
  const params = new URLSearchParams();
  if (stage && stage !== 'all') params.set('stage', stage);
  if (status && status !== 'all') params.set('status', status);
  const qs = params.toString();
  return apiFetch<AdminAILogItem[]>(`/api/v1/admin/logs${qs ? `?${qs}` : ''}`);
};

export const adminListPricingMaterials = (category = 'all', q = '') => {
  const params = new URLSearchParams();
  if (category && category !== 'all') params.set('category', category);
  if (q) params.set('q', q);
  const qs = params.toString();
  return apiFetch<PricingMaterialItem[]>(`/api/v1/admin/pricing${qs ? `?${qs}` : ''}`);
};

export const adminCreatePricingMaterial = (payload: Partial<PricingMaterialItem>) =>
  apiFetch<PricingMaterialItem>('/api/v1/admin/pricing', { method: 'POST', body: JSON.stringify(payload) });

export const adminUpdatePricingMaterial = (id: string, payload: Partial<PricingMaterialItem>) =>
  apiFetch<PricingMaterialItem>(`/api/v1/admin/pricing/${id}`, { method: 'PUT', body: JSON.stringify(payload) });

export const adminDeletePricingMaterial = (id: string) =>
  apiFetch<{ ok: boolean }>(`/api/v1/admin/pricing/${id}`, { method: 'DELETE' });

export const adminListDesigns = (q = '', status = 'all', visibility = 'all') => {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status && status !== 'all') params.set('status', status);
  if (visibility && visibility !== 'all') params.set('visibility', visibility);
  const qs = params.toString();
  return apiFetch<AdminDesignItem[]>(`/api/v1/admin/designs${qs ? `?${qs}` : ''}`);
};

export const adminUpdateDesign = (
  id: string,
  payload: { name?: string; status?: string; is_public?: boolean }
) => apiFetch<{ ok: boolean }>(`/api/v1/admin/designs/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const adminDeleteDesign = (id: string) =>
  apiFetch<{ ok: boolean }>(`/api/v1/admin/designs/${id}`, { method: 'DELETE' });

export async function adminUploadImage(
  file: File,
  folder: 'templates' | 'catalog' | 'general' = 'general'
): Promise<{ url: string; filename: string; size: number }> {
  const token = getStoredToken();
  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', folder);

  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}/api/v1/admin/upload-image`, {
    method: 'POST',
    headers,
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || `Upload ảnh thất bại (HTTP ${res.status})`);
  }
  return data as { url: string; filename: string; size: number };
}

export async function adminUploadModel(
  file: File
): Promise<{ url: string; filename: string; size: number }> {
  const token = getStoredToken();
  const formData = new FormData();
  formData.append('file', file);

  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}/api/v1/admin/upload-model`, {
    method: 'POST',
    headers,
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || `Upload file 3D (.glb) thất bại (HTTP ${res.status})`);
  }
  return data as { url: string; filename: string; size: number };
}

export async function updateMyProfileApi(payload: {
  full_name?: string;
  phone_number?: string;
  address?: string;
  company_name?: string;
  bio?: string;
  avatar_url?: string;
}): Promise<AuthUser> {
  const updated = await apiFetch<AuthUser>('/api/v1/auth/me', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  const token = getStoredToken();
  if (token) saveAuthSession(token, updated);
  return updated;
}

export async function uploadMyAvatarApi(file: File): Promise<AuthUser> {
  const token = getStoredToken();
  const formData = new FormData();
  formData.append('file', file);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}/api/v1/auth/me/avatar`, {
    method: 'POST',
    headers,
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || `Tải ảnh đại diện thất bại (HTTP ${res.status})`);
  }
  const updated = data as AuthUser;
  if (token) saveAuthSession(token, updated);
  return updated;
}

export async function changeMyPasswordApi(
  current_password: string,
  new_password: string
): Promise<{ ok: boolean; message: string }> {
  return apiFetch<{ ok: boolean; message: string }>('/api/v1/auth/me/change-password', {
    method: 'POST',
    body: JSON.stringify({ current_password, new_password }),
  });
}

export async function adminGetAIQuota(): Promise<{ daily_limit: number }> {
  return apiFetch<{ daily_limit: number }>('/api/v1/admin/ai-quota');
}

export async function adminUpdateAIQuota(daily_limit: number): Promise<{ daily_limit: number }> {
  return apiFetch<{ daily_limit: number }>('/api/v1/admin/ai-quota', {
    method: 'PUT',
    body: JSON.stringify({ daily_limit }),
  });
}

export async function fetchMyProfileDesignsApi(): Promise<{
  my_designs: ProfileDesignItem[];
  liked_designs: ProfileDesignItem[];
}> {
  return apiFetch<{
    my_designs: ProfileDesignItem[];
    liked_designs: ProfileDesignItem[];
  }>('/api/v1/auth/me/designs');
}
