import { ChatMessage, HouseConfig } from '../types/house';

export interface SavedDesign {
  id: string;
  name: string;
  savedAt: number;
  config: HouseConfig;
  thumbnail?: string;
  messages?: ChatMessage[];
}

const DESIGNS_KEY = 'ai_home_saved_designs_v1';
const DRAFT_KEY = 'ai_home_auto_draft_v1';
const DRAFT_MESSAGES_KEY = 'ai_home_auto_draft_messages_v1';

/**
 * Downscale a dataURL image to a lightweight JPEG thumbnail so localStorage stays well under quota
 */
export function createCompactThumbnail(dataUrl: string | null | undefined, maxW = 360): Promise<string | undefined> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(undefined);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => resolve(undefined);
    img.src = dataUrl;
  });
}

export function listSavedDesigns(): SavedDesign[] {
  try {
    const raw = localStorage.getItem(DESIGNS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function persistSavedDesigns(designs: SavedDesign[]): SavedDesign[] {
  try {
    localStorage.setItem(DESIGNS_KEY, JSON.stringify(designs));
    return designs;
  } catch {
    // If quota exceeded, strip thumbnails from older items and retry
    const trimmed = designs.map((d, idx) => (idx > 2 ? { ...d, thumbnail: undefined } : d));
    try {
      localStorage.setItem(DESIGNS_KEY, JSON.stringify(trimmed));
      return trimmed;
    } catch {
      const minimal = designs.map((d) => ({ ...d, thumbnail: undefined, messages: undefined }));
      localStorage.setItem(DESIGNS_KEY, JSON.stringify(minimal));
      return minimal;
    }
  }
}

export function upsertSavedDesign(design: SavedDesign): SavedDesign[] {
  const existing = listSavedDesigns();
  const idx = existing.findIndex((d) => d.id === design.id);
  const next =
    idx >= 0
      ? [design, ...existing.filter((d) => d.id !== design.id)]
      : [design, ...existing];
  return persistSavedDesigns(next);
}

export function deleteSavedDesign(id: string): SavedDesign[] {
  const next = listSavedDesigns().filter((d) => d.id !== id);
  return persistSavedDesigns(next);
}

export function saveAutoDraft(config: HouseConfig): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ config, updatedAt: Date.now() }));
  } catch {
    // ignore storage errors for auto-draft
  }
}

export function loadAutoDraft(): HouseConfig | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.config || null;
  } catch {
    return null;
  }
}

export function saveAutoDraftMessages(messages: ChatMessage[]): void {
  try {
    const compact = messages.slice(-40).map((m) => ({
      ...m,
      // Avoid blowing up localStorage quota with raw multi-MB base64 images; keep compact /static/ URLs & smaller data URLs
      imageUrl:
        m.imageUrl && m.imageUrl.startsWith('data:image/') && m.imageUrl.length > 180_000
          ? undefined
          : m.imageUrl,
    }));
    localStorage.setItem(DRAFT_MESSAGES_KEY, JSON.stringify({ messages: compact, updatedAt: Date.now() }));
  } catch {
    // ignore storage errors
  }
}

export function loadAutoDraftMessages(): ChatMessage[] | null {
  try {
    const raw = localStorage.getItem(DRAFT_MESSAGES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.messages) && parsed.messages.length > 0 ? parsed.messages : null;
  } catch {
    return null;
  }
}

export function exportDesignAsJson(design: SavedDesign): void {
  const blob = new Blob([JSON.stringify(design, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = design.name.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF_-]+/g, '-').slice(0, 40);
  a.href = url;
  a.download = `${safeName || 'thiet-ke-nha'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
