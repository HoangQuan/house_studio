import { ArchitecturalConcept, HouseConfig } from '../types/house';
import { HOUSE_TEMPLATES, HouseTemplate } from '../data/houseTemplates';
import { getStoredToken } from './authApi';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').trim().replace(/\/$/, '');
const GUEST_ID_KEY = 'ai-house-demo:guest-session-id';
const SERVER_DESIGN_ID_KEY = 'ai-house-demo:server-design-id';

export function getGuestSessionId(): string {
  try {
    let id = localStorage.getItem(GUEST_ID_KEY);
    if (!id) {
      id = `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(GUEST_ID_KEY, id);
    }
    return id;
  } catch {
    return 'guest_anonymous';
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
}

export interface BackendAICompositeResponse {
  ok: boolean;
  provider: string;
  used_model?: string;
  image_url?: string;
  log_id?: string;
  error_notice?: string;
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
    if (!res.ok) return null;
    return (await res.json()) as BackendAIJsonResponse;
  } catch {
    return null;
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
    if (!res.ok) return null;
    return (await res.json()) as BackendAIJsonResponse;
  } catch {
    return null;
  }
}

export async function callBackendAIComposite(payload: {
  prompt: string;
  land_photo_url: string;
  house_snapshot_url?: string | null;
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
    if (!res.ok) return null;
    return (await res.json()) as BackendAICompositeResponse;
  } catch {
    return null;
  }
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
  createRevision?: boolean;
}): Promise<{ id: string; current_version: number; is_public: boolean } | null> {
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
        create_revision: params.createRevision ?? true,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.id) {
      setSavedServerDesignId(String(data.id));
      return {
        id: String(data.id),
        current_version: Number(data.current_version || 1),
        is_public: Boolean(data.is_public),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export interface ServerDesignDetail {
  id: string;
  name: string;
  author_name?: string | null;
  status: string;
  is_public?: boolean;
  current_version: number;
  config_json: HouseConfig;
  concept_json?: ArchitecturalConcept | null;
  land_photo_url?: string | null;
  composite_image_url?: string | null;
  thumbnail_url?: string | null;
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
}

export async function fetchPublicPricingMaterials(): Promise<PublicPricingMaterial[]> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/catalog/pricing`);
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
}

let cachedCatalogAssets: PublicCatalogAssetRow[] | null = null;
let cachedCatalogThumbs: Record<string, string> | null = null;

/**
 * Fetches full list of active catalog assets from PostgreSQL (`GET /api/v1/catalog`)
 * so EVERY furniture item, staircase, wall art, wallpaper, ceiling, and floor tile in DB
 * appears dynamically in the 3D Studio Catalog drawer.
 */
export async function fetchPublicCatalogAssets(forceRefresh = false): Promise<PublicCatalogAssetRow[]> {
  if (!forceRefresh && cachedCatalogAssets) {
    return cachedCatalogAssets;
  }
  try {
    const res = await fetch(`${API_BASE}/api/v1/catalog`, { method: 'GET' });
    if (!res.ok) return [];
    const rows = (await res.json()) as PublicCatalogAssetRow[];
    if (!Array.isArray(rows)) return [];
    cachedCatalogAssets = rows;
    return rows;
  } catch {
    return [];
  }
}

export async function fetchPublicCatalogThumbs(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && cachedCatalogThumbs) {
    return cachedCatalogThumbs;
  }
  const rows = await fetchPublicCatalogAssets(forceRefresh);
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
  cachedCatalogThumbs = map;
  return map;
}
