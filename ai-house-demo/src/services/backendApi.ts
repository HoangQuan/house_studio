import { ArchitecturalConcept, ChatMessage, HouseConfig } from '../types/house';
import { HOUSE_TEMPLATES, HouseTemplate } from '../data/houseTemplates';
import { getStoredToken } from './authApi';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').trim().replace(/\/$/, '');
const GUEST_ID_KEY = 'ai-house-demo:guest-session-id';
const GUEST_COOKIE_NAME = 'ngoinhaso_guest_fp';
const SERVER_DESIGN_ID_KEY = 'ai-house-demo:server-design-id';

let cachedFingerprintId: string | null = null;

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(name: string, val: string): void {
  if (typeof document === 'undefined') return;
  try {
    const maxAge = 60 * 60 * 24 * 365; // 1 year
    document.cookie = `${name}=${encodeURIComponent(val)}; path=/; max-age=${maxAge}; SameSite=Lax`;
  } catch {
    // ignore
  }
}

function computeBrowserFingerprint(): string {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'fp_server_fallback';
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    tz = '';
  }
  let canvasSig = '';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.textBaseline = 'top';
      ctx.font = '14px Arial, sans-serif';
      ctx.fillStyle = '#f60';
      ctx.fillRect(10, 4, 80, 20);
      ctx.fillStyle = '#069';
      ctx.fillText('NgoiNhaSo-FP-v1', 4, 8);
      canvasSig = canvas.toDataURL().slice(-64);
    }
  } catch {
    canvasSig = '';
  }

  const raw = [
    nav.userAgent || '',
    nav.language || '',
    (nav.languages || []).join(','),
    nav.platform || '',
    String(nav.hardwareConcurrency || ''),
    String(nav.deviceMemory || ''),
    `${window.screen?.width || 0}x${window.screen?.height || 0}x${window.screen?.colorDepth || 0}`,
    String(Math.round((window.devicePixelRatio || 1) * 100)),
    tz,
    canvasSig,
  ].join('|');

  return `fp_${fnv1aHex(raw)}`;
}

/**
 * Returns ONE stable, deterministic browser-fingerprint session ID (`fp_<16hex>`) per browser/device,
 * persisted in both localStorage & cookie so guests don't spawn duplicate session IDs and their
 * designs are automatically merged when they sign in or register.
 */
export function getGuestSessionId(): string {
  if (cachedFingerprintId) return cachedFingerprintId;
  try {
    const fromLs = localStorage.getItem(GUEST_ID_KEY);
    if (fromLs && fromLs.startsWith('fp_')) {
      cachedFingerprintId = fromLs;
      writeCookie(GUEST_COOKIE_NAME, fromLs);
      return fromLs;
    }
    const fromCookie = readCookie(GUEST_COOKIE_NAME);
    if (fromCookie && fromCookie.startsWith('fp_')) {
      cachedFingerprintId = fromCookie;
      localStorage.setItem(GUEST_ID_KEY, fromCookie);
      return fromCookie;
    }
    const fp = computeBrowserFingerprint();
    cachedFingerprintId = fp;
    localStorage.setItem(GUEST_ID_KEY, fp);
    writeCookie(GUEST_COOKIE_NAME, fp);
    return fp;
  } catch {
    const fp = computeBrowserFingerprint();
    cachedFingerprintId = fp;
    return fp;
  }
}

export function getSavedServerDesignId(): string | null {
  try {
    return localStorage.getItem(SERVER_DESIGN_ID_KEY);
  } catch {
    return null;
  }
}

export function setSavedServerDesignId(id: string | null): void {
  try {
    if (id) localStorage.setItem(SERVER_DESIGN_ID_KEY, id);
    else localStorage.removeItem(SERVER_DESIGN_ID_KEY);
  } catch {
    // ignore
  }
}

export interface BackendAIJsonResponse {
  ok: boolean;
  provider: string;
  used_model?: string;
  parsed_json?: Record<string, unknown>;
  raw_text?: string;
  log_id?: string;
  error_notice?: string;
  quota_exceeded?: boolean;
}

export interface BackendAICompositeResponse {
  ok: boolean;
  provider: string;
  used_model?: string;
  image_url?: string;
  log_id?: string;
  error_notice?: string;
  quota_exceeded?: boolean;
}

export async function callBackendAIAnalyze(payload: {
  prompt: string;
  config_json: HouseConfig;
  land_photo_url?: string | null;
  design_id?: string | null;
}): Promise<BackendAIJsonResponse | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/ai/analyze`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        ...payload,
        design_id: payload.design_id || undefined,
        guest_session_id: getGuestSessionId(),
      }),
    });
    if (res.status === 429) {
      const errData = await res.json().catch(() => ({}));
      return {
        ok: false,
        provider: 'quota',
        quota_exceeded: true,
        error_notice:
          typeof errData?.detail === 'string'
            ? errData.detail
            : 'Bạn đã hết hạn mức gọi AI Ngôi Nhà Số hôm nay. Bạn vẫn có thể thực hiện yêu cầu thủ công trực tiếp trên bản thiết kế, liên hệ Admin để nâng cấp hoặc chờ sang ngày hôm sau.',
      };
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const detail =
        typeof errData?.detail === 'string'
          ? errData.detail
          : `Máy chủ AI phản hồi HTTP ${res.status}. Vui lòng thử lại sau.`;
      return {
        ok: false,
        provider: 'error',
        error_notice: detail,
      };
    }
    return (await res.json()) as BackendAIJsonResponse;
  } catch (err) {
    return {
      ok: false,
      provider: 'network_error',
      error_notice:
        err instanceof Error && /abort|timeout/i.test(err.message)
          ? 'Quá thời gian chờ phản hồi AI (timeout). Vui lòng thử chụp ảnh rõ gọn hơn hoặc nhập 4 cạnh thủ công.'
          : 'Không kết nối được tới máy chủ AI lúc này. Bạn có thể bấm "📐 Nhập sổ đỏ" để nhập 4 cạnh & góc trực tiếp.',
    };
  }
}

export async function callBackendAIChat(payload: {
  prompt: string;
  user_message: string;
  config_json: HouseConfig;
  design_id?: string | null;
}): Promise<BackendAIJsonResponse | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/ai/chat`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        ...payload,
        design_id: payload.design_id || undefined,
        guest_session_id: getGuestSessionId(),
      }),
    });
    if (res.status === 429) {
      const errData = await res.json().catch(() => ({}));
      return {
        ok: false,
        provider: 'quota',
        quota_exceeded: true,
        error_notice:
          typeof errData?.detail === 'string'
            ? errData.detail
            : 'Bạn đã hết hạn mức gọi AI Ngôi Nhà Số hôm nay. Bạn vẫn có thể thực hiện yêu cầu thủ công trực tiếp trên bản thiết kế, liên hệ Admin để nâng cấp hoặc chờ sang ngày hôm sau.',
      };
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const detail =
        typeof errData?.detail === 'string'
          ? errData.detail
          : `Máy chủ AI phản hồi HTTP ${res.status}. Vui lòng thử lại sau.`;
      return {
        ok: false,
        provider: 'error',
        error_notice: detail,
      };
    }
    return (await res.json()) as BackendAIJsonResponse;
  } catch (err) {
    return {
      ok: false,
      provider: 'network_error',
      error_notice:
        err instanceof Error && /abort|timeout/i.test(err.message)
          ? 'Quá thời gian chờ phản hồi AI (timeout). Vui lòng thử chụp ảnh rõ gọn hơn hoặc nhập 4 cạnh thủ công.'
          : 'Không kết nối được tới máy chủ AI lúc này. Bạn có thể bấm "📐 Nhập sổ đỏ" để nhập 4 cạnh & góc trực tiếp.',
    };
  }
}

export async function callBackendAIComposite(payload: {
  prompt: string;
  land_photo_url: string;
  house_snapshot_url?: string | null;
  pre_composite_url?: string | null;
  design_id?: string | null;
}): Promise<BackendAICompositeResponse | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/ai/composite`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        ...payload,
        design_id: payload.design_id || undefined,
        guest_session_id: getGuestSessionId(),
      }),
    });
    if (res.status === 429) {
      const errData = await res.json().catch(() => ({}));
      return {
        ok: false,
        provider: 'quota',
        quota_exceeded: true,
        error_notice:
          typeof errData?.detail === 'string'
            ? errData.detail
            : 'Bạn đã hết hạn mức gọi AI Ngôi Nhà Số hôm nay. Bạn vẫn có thể thực hiện yêu cầu thủ công trực tiếp trên bản thiết kế, liên hệ Admin để nâng cấp hoặc chờ sang ngày hôm sau.',
      };
    }
    if (!res.ok) return null;
    const data = (await res.json()) as BackendAICompositeResponse;
    if (data?.image_url && data.image_url.startsWith('/static/') && API_BASE) {
      data.image_url = `${API_BASE}${data.image_url}`;
    }
    return data;
  } catch {
    return null;
  }
}

export interface CompositeGalleryItem {
  url: string;
  label?: string;
  createdAt?: number;
}

export async function syncDesignToBackend(params: {
  designId?: string | null;
  userId?: string | null;
  authorName?: string | null;
  name: string;
  status: 'draft' | 'saved' | 'published';
  isPublic?: boolean;
  source: 'manual' | 'autosave_draft' | 'ai_init' | 'ai_chat' | 'template';
  revisionNote?: string;
  templateSlug?: string | null;
  config: HouseConfig;
  concept?: ArchitecturalConcept | null;
  thumbnailUrl?: string | null;
  compositeImageUrl?: string | null;
  compositeGallery?: CompositeGalleryItem[];
  landPhotoUrl?: string | null;
  chatMessages?: ChatMessage[];
  createRevision?: boolean;
}): Promise<{
  id: string;
  current_version: number;
  is_public: boolean;
  composite_image_url?: string | null;
  composite_gallery?: CompositeGalleryItem[];
  chat_messages?: ChatMessage[];
} | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/designs/upsert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        design_id: params.designId || undefined,
        user_id: params.userId || undefined,
        author_name: params.authorName || undefined,
        guest_session_id: getGuestSessionId(),
        template_slug: params.templateSlug || undefined,
        name: params.name,
        status: params.status,
        is_public: params.isPublic,
        source: params.source,
        revision_note: params.revisionNote,
        config_json: params.config,
        concept_json: params.concept || undefined,
        thumbnail_url: params.thumbnailUrl || undefined,
        composite_image_url: params.compositeImageUrl || undefined,
        composite_gallery: params.compositeGallery || undefined,
        land_photo_url: params.landPhotoUrl || undefined,
        chat_messages: params.chatMessages
          ? params.chatMessages.slice(-60).map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              imageUrl: m.imageUrl || undefined,
              appliedChanges: m.appliedChanges || undefined,
              timestamp: m.timestamp,
            }))
          : undefined,
        create_revision: params.createRevision ?? true,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.id) {
      setSavedServerDesignId(String(data.id));
      let compUrl: string | null = data.composite_image_url || null;
      if (compUrl && compUrl.startsWith('/static/') && API_BASE) {
        compUrl = `${API_BASE}${compUrl}`;
      }
      const chatMsgs: ChatMessage[] | undefined = Array.isArray(data.chat_messages)
        ? data.chat_messages.map((m: ChatMessage) => ({
            ...m,
            imageUrl:
              m.imageUrl && m.imageUrl.startsWith('/static/') && API_BASE
                ? `${API_BASE}${m.imageUrl}`
                : m.imageUrl,
          }))
        : undefined;
      const gallery: CompositeGalleryItem[] | undefined = Array.isArray(data.composite_gallery)
        ? data.composite_gallery.map((g: CompositeGalleryItem) => ({
            ...g,
            url: g.url && g.url.startsWith('/static/') && API_BASE ? `${API_BASE}${g.url}` : g.url,
          }))
        : undefined;
      return {
        id: String(data.id),
        current_version: Number(data.current_version || 1),
        is_public: Boolean(data.is_public),
        composite_image_url: compUrl,
        composite_gallery: gallery,
        chat_messages: chatMsgs,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export interface ServerDesignDetail {
  id: string;
  user_id?: string | null;
  guest_session_id?: string | null;
  name: string;
  author_name?: string | null;
  status: string;
  is_public?: boolean;
  current_version: number;
  config_json: HouseConfig;
  concept_json?: ArchitecturalConcept | null;
  land_photo_url?: string | null;
  composite_image_url?: string | null;
  composite_gallery?: CompositeGalleryItem[];
  thumbnail_url?: string | null;
  chat_messages?: ChatMessage[];
  view_count?: number;
  like_count?: number;
  created_at: string;
  updated_at: string;
}

export type LeaderboardPeriod = 'day' | 'week' | 'month' | 'all';

export async function fetchPublicLeaderboard(period: LeaderboardPeriod = 'week', limit = 12): Promise<ServerDesignDetail[]> {
  try {
    const res = await fetch(
      `${API_BASE}/api/v1/designs/public/leaderboard?period=${encodeURIComponent(period)}&limit=${limit}`,
      { method: 'GET' }
    );
    if (!res.ok) return [];
    return (await res.json()) as ServerDesignDetail[];
  } catch {
    return [];
  }
}

export async function updateDesignVisibilityApi(designId: string, isPublic: boolean): Promise<ServerDesignDetail | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/designs/${encodeURIComponent(designId)}/visibility?is_public=${isPublic}`, {
      method: 'PATCH',
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as ServerDesignDetail;
  } catch {
    return null;
  }
}

export async function renameDesignApi(designId: string, name: string): Promise<ServerDesignDetail | null> {
  try {
    const sid = getGuestSessionId();
    const res = await fetch(
      `${API_BASE}/api/v1/designs/${encodeURIComponent(designId)}/rename?session_id=${encodeURIComponent(sid)}`,
      {
        method: 'PATCH',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      }
    );
    if (!res.ok) return null;
    return (await res.json()) as ServerDesignDetail;
  } catch {
    return null;
  }
}

export async function fetchDesignFromBackend(designId: string): Promise<ServerDesignDetail | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/designs/${encodeURIComponent(designId)}`, { method: 'GET' });
    if (!res.ok) return null;
    return (await res.json()) as ServerDesignDetail;
  } catch {
    return null;
  }
}

export interface DesignCommentItem {
  id: string;
  design_key: string;
  user_id: string;
  author_name: string;
  content: string;
  created_at: string;
}

export interface DesignEngagementData {
  design_key: string;
  view_count: number;
  like_count: number;
  liked_by_me: boolean;
  comments: DesignCommentItem[];
}

function authHeaders(): Record<string, string> {
  const token = getStoredToken();
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : { 'Content-Type': 'application/json' };
}

export async function fetchDesignEngagement(designKey: string): Promise<DesignEngagementData | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/designs/${encodeURIComponent(designKey)}/engagement`, {
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as DesignEngagementData;
  } catch {
    return null;
  }
}

export async function recordDesignView(designKey: string): Promise<{ view_count: number; like_count: number } | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/designs/${encodeURIComponent(designKey)}/view`, { method: 'POST' });
    if (!res.ok) return null;
    return (await res.json()) as { view_count: number; like_count: number };
  } catch {
    return null;
  }
}

export async function toggleDesignLikeApi(designKey: string): Promise<{ liked_by_me: boolean; like_count: number }> {
  const res = await fetch(`${API_BASE}/api/v1/designs/${encodeURIComponent(designKey)}/like`, {
    method: 'POST',
    headers: authHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.detail || 'Không thể cập nhật lượt thích');
  return data as { liked_by_me: boolean; like_count: number };
}

export async function postDesignCommentApi(designKey: string, content: string): Promise<DesignCommentItem> {
  const res = await fetch(`${API_BASE}/api/v1/designs/${encodeURIComponent(designKey)}/comments`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ content }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.detail || 'Không thể gửi nhận xét');
  return data as DesignCommentItem;
}

export async function deleteDesignCommentApi(designKey: string, commentId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/designs/${encodeURIComponent(designKey)}/comments/${encodeURIComponent(commentId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.detail || 'Không thể xóa nhận xét');
  }
}

export interface PublicPricingMaterial {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  unit_price: number;
  coverage_rate?: number | null;
  description: string;
  owner_company_id?: string | null;
}

export async function fetchPublicPricingMaterials(companyId?: string | null): Promise<PublicPricingMaterial[]> {
  try {
    const qs = companyId ? `?company_id=${encodeURIComponent(companyId)}` : '';
    const res = await fetch(`${API_BASE}/api/v1/catalog/pricing${qs}`);
    if (!res.ok) return [];
    return (await res.json()) as PublicPricingMaterial[];
  } catch {
    return [];
  }
}

interface BackendTemplateRow {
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
}

let cachedLiveTemplates: HouseTemplate[] | null = null;

/**
 * Fetches live house templates from PostgreSQL (`GET /api/v1/templates`) so Admin edits
 * (uploaded `thumbnail_url`, name, summary, presets) appear immediately for users.
 * Falls back cleanly to static `HOUSE_TEMPLATES` if backend is unreachable.
 */
export async function fetchPublicTemplates(forceRefresh = false): Promise<HouseTemplate[]> {
  if (!forceRefresh && cachedLiveTemplates && cachedLiveTemplates.length > 0) {
    return cachedLiveTemplates;
  }
  try {
    const res = await fetch(`${API_BASE}/api/v1/templates`, { method: 'GET' });
    if (!res.ok) return HOUSE_TEMPLATES;
    const rows = (await res.json()) as BackendTemplateRow[];
    if (!Array.isArray(rows) || rows.length === 0) return HOUSE_TEMPLATES;

    const mapped: HouseTemplate[] = rows.map((row) => {
      const staticFallback = HOUSE_TEMPLATES.find((t) => t.id === row.slug);
      const mergedPreset = {
        ...(staticFallback?.preset || {}),
        ...(row.preset_json || {}),
      } as HouseTemplate['preset'];

      return {
        id: row.slug,
        name: row.name || staticFallback?.name || row.slug,
        category: (row.category === 'townhouse' || row.category === 'villa' || row.category === 'curved'
          ? row.category
          : staticFallback?.category || 'townhouse') as HouseTemplate['category'],
        tag: row.tag ?? staticFallback?.tag ?? '',
        summary: row.summary || staticFallback?.summary || '',
        specsLabel: row.specs_label || staticFallback?.specsLabel || '',
        mainHex: row.main_hex || staticFallback?.mainHex || '#F4F3EE',
        accentHex: row.accent_hex || staticFallback?.accentHex || '#B8895C',
        roofHex: row.roof_hex || staticFallback?.roofHex || '#546873',
        thumbnailUrl: row.thumbnail_url || staticFallback?.thumbnailUrl,
        samplePrompt: row.sample_prompt || staticFallback?.samplePrompt || '',
        preset: mergedPreset,
      };
    });

    cachedLiveTemplates = mapped;
    return mapped;
  } catch {
    return HOUSE_TEMPLATES;
  }
}

export interface PublicCatalogAssetRow {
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
  metadata_json?: Record<string, unknown>;
  pricing_material_id?: string | null;
  unit_price?: number | null;
  owner_company_id?: string | null;
}

let cachedCatalogAssetsByScope: Record<string, PublicCatalogAssetRow[]> = {};
let cachedCatalogThumbsByScope: Record<string, Record<string, string>> = {};

export function invalidatePublicCatalogCache(): void {
  cachedCatalogAssetsByScope = {};
  cachedCatalogThumbsByScope = {};
}

/**
 * Fetches full list of active catalog assets from PostgreSQL (`GET /api/v1/catalog`)
 * including any custom furniture, materials, or facades belonging to `companyId`.
 */
export async function fetchPublicCatalogAssets(
  forceRefresh = false,
  companyId?: string | null
): Promise<PublicCatalogAssetRow[]> {
  const scopeKey = companyId && companyId.trim() ? companyId.trim() : 'global';
  if (!forceRefresh && cachedCatalogAssetsByScope[scopeKey]) {
    return cachedCatalogAssetsByScope[scopeKey];
  }
  try {
    const qs = scopeKey !== 'global' ? `?company_id=${encodeURIComponent(scopeKey)}` : '';
    const res = await fetch(`${API_BASE}/api/v1/catalog${qs}`, { method: 'GET', cache: 'no-store' });
    if (!res.ok) return [];
    const rows = (await res.json()) as PublicCatalogAssetRow[];
    if (!Array.isArray(rows)) return [];
    cachedCatalogAssetsByScope[scopeKey] = rows;
    return rows;
  } catch {
    return [];
  }
}

export async function fetchPublicCatalogThumbs(
  forceRefresh = false,
  companyId?: string | null
): Promise<Record<string, string>> {
  const scopeKey = companyId && companyId.trim() ? companyId.trim() : 'global';
  if (!forceRefresh && cachedCatalogThumbsByScope[scopeKey]) {
    return cachedCatalogThumbsByScope[scopeKey];
  }
  const rows = await fetchPublicCatalogAssets(forceRefresh, companyId);
  const map: Record<string, string> = {};
  for (const r of rows) {
    if (!r.thumbnail_url) continue;
    if (r.slug) map[r.slug] = r.thumbnail_url;
    if (r.kind) map[r.kind] = r.thumbnail_url;
    if (r.asset_type === 'wallpaper' && r.kind) map[`wp-${r.kind}`] = r.thumbnail_url;
    if (r.asset_type === 'ceiling' && r.kind) map[`ceil-${r.kind}`] = r.thumbnail_url;
    if (r.asset_type === 'floor_tile' && r.kind) map[`tile-${r.kind}`] = r.thumbnail_url;
    if (r.asset_type === 'furniture' && r.kind) map[`item-${r.kind}`] = r.thumbnail_url;
    if (r.asset_type === 'staircase' && r.kind) map[`stair-${r.kind}`] = r.thumbnail_url;
  }
  cachedCatalogThumbsByScope[scopeKey] = map;
  return map;
}
