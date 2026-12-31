import { PAINT_SWATCHES } from '../data/paintPalettes';
import {
  callBackendAIAnalyze,
  callBackendAIChat,
  callBackendAIComposite,
  fetchPublicCatalogAssets,
  getSavedServerDesignId,
  PublicCatalogAssetRow,
} from './backendApi';
import {
  ArchitecturalConcept,
  CatalogItemKind,
  FurnitureAction,
  HouseConfig,
  HouseConfigPatch,
  PaintSwatch,
  PaintZone,
  Point2D,
  RoomAction,
  RoomType,
} from '../types/house';
import { createQuadFromEdgesAndAngles } from '../utils/landPolygon';
import { computeBuildingLayout, recommendedFloorsForBedrooms } from '../utils/roomLayout';

/**
 * Hard negation enforcement BEFORE and AFTER AI: explicit Vietnamese negations
 * ("không hồ bơi", "không gara", "bỏ ô tô", "không tum", "không thang máy", "không hầm", "không lửng")
 * ALWAYS lock those features OFF — AI or keyword matching can NEVER override them!
 */
export function applyHardNegationsToPatch(promptText: string, patch: HouseConfigPatch): HouseConfigPatch {
  const t = promptText.toLowerCase();
  const out: HouseConfigPatch = { ...patch };
  if (/kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(h[oồ]\s*b[oơ]i|b[eể]\s*b[oơ]i|h[oồ]\s*c[aá])|b[oỏ]\s*(h[oồ]\s*b[oơ]i|b[eể]\s*b[oơ]i|h[oồ])/.test(t)) {
    out.hasPool = false;
  }
  if (/kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(gara|garage|[oô]\s*t[oô]|oto|ch[oỗ]\s*[dđ][eể]\s*xe)|b[oỏ]\s*(gara|garage|[oô]\s*t[oô]|oto|xe)/.test(t)) {
    out.hasGarage = false;
    out.hasCar = false;
  }
  if (/kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(t[aầ]ng\s*)?tum|b[oỏ]\s*(t[aầ]ng\s*)?tum/.test(t)) {
    if (out.roofType === 'tum-terrace') out.roofType = 'flat';
  }
  if (/kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?thang\s*m[aá]y|b[oỏ]\s*thang\s*m[aá]y/.test(t)) {
    out.hasElevator = false;
  }
  if (/kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(b[aá]n\s*h[aầ]m|t[aầ]ng\s*h[aầ]m)|b[oỏ]\s*(b[aá]n\s*)?h[aầ]m/.test(t)) {
    out.hasBasement = false;
  }
  if (/kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(t[aầ]ng\s*l[uử]ng|g[aá]c\s*l[uử]ng)|b[oỏ]\s*(t[aầ]ng\s*|g[aá]c\s*)?l[uử]ng/.test(t)) {
    out.hasMezzanine = false;
  }
  return out;
}

// Helper: load live Roof, Tum, Facade & Furniture catalog items from Admin DB to inject directly into AI prompts!
async function loadDynamicCatalogForAI(): Promise<{
  promptBlock: string;
  furnitures: PublicCatalogAssetRow[];
}> {
  try {
    const assets = await fetchPublicCatalogAssets();
    const roofs = assets.filter((a) => a.asset_type === 'roof' && a.kind);
    const tums = assets.filter((a) => a.asset_type === 'tum' && a.kind);
    const facades = assets.filter((a) => a.asset_type === 'facade' && a.kind);
    const seenFurn = new Set<string>();
    const furnitures = assets.filter((a) => {
      if (a.asset_type !== 'furniture' || !a.kind || seenFurn.has(a.kind)) return false;
      seenFurn.add(a.kind);
      return true;
    });
    if (roofs.length === 0 && tums.length === 0 && facades.length === 0 && furnitures.length === 0) {
      return { promptBlock: '', furnitures: [] };
    }

    const lines: string[] = [
      '\nDANH SÁCH MẶT TIỀN, MÁI NHÀ, TẦNG TUM & ĐỒ NỘI THẤT TRỰC TIẾP TỪ CƠ SỞ DỮ LIỆU ADMIN (LUÔN CHỌN ĐÚNG MÃ "kind" PHÙ HỢP NHẤT TỪ DANH SÁCH NÀY):',
    ];
    if (facades.length > 0) {
      lines.push('- Kiểu Mặt tiền (trường "facadeStyle"):');
      facades.forEach((fc) => {
        lines.push(`  • "${fc.kind}": ${fc.name}${fc.description ? ` — ${fc.description}` : ''}`);
      });
    }
    if (roofs.length > 0) {
      lines.push('- Loại Mái nhà (trường "roofType"):');
      roofs.forEach((r) => {
        const styleVal = String(r.metadata_json?.roof_style || r.kind);
        lines.push(`  • "${styleVal}": ${r.name}${r.description ? ` — ${r.description}` : ''}`);
      });
    }
    if (tums.length > 0) {
      lines.push('- Loại Tầng Tum (trường "tumStyle", dùng khi roofType = "tum-terrace"):');
      tums.forEach((t) => {
        lines.push(`  • "${t.kind}": ${t.name}${t.description ? ` — ${t.description}` : ''}`);
      });
    }
    if (furnitures.length > 0) {
      lines.push('- Đồ nội thất, Bể bơi & Vật phẩm 3D (dùng trong mảng "furnitureActions" -> trường "kind"):');
      furnitures.forEach((f) => {
        const shortDesc = f.description ? ` — ${f.description.slice(0, 95)}` : '';
        lines.push(`  • "${f.kind}": ${f.name} [${f.category}]${shortDesc}`);
      });
    }
    return { promptBlock: lines.join('\n'), furnitures };
  } catch {
    return { promptBlock: '', furnitures: [] };
  }
}

async function buildDynamicRoofTumPromptBlock(): Promise<string> {
  const { promptBlock } = await loadDynamicCatalogForAI();
  return promptBlock;
}

// Chính sách phạm vi hỗ trợ (tham khảo chuẩn LMS-ICI scope_policy_block)
const CONSTRUCTION_SCOPE_POLICY_BLOCK = `CHÍNH SÁCH PHẠM VI HỖ TRỢ CỦA NGÔI NHÀ SỐ (BẮT BUỘC TUÂN THỦ TUYỆT ĐỐI):
- Trợ lý Kiến trúc AI của Ngôi Nhà Số CHỈ hỗ trợ các nội dung thuộc lĩnh vực xây dựng, kiến trúc & nhà ở:
  (1) Thiết kế kiến trúc, bố trí mặt bằng công năng, số tầng, cầu thang, thang máy, cửa, mái, sân vườn, nội thất 3D;
  (2) Phối màu sơn (Dulux, Jotun, Nippon), vật liệu hoàn thiện, ánh sáng, thông gió, điện nước cơ bản, phong thủy nhà ở;
  (3) Dự toán sơ bộ xây dựng & vật tư, hướng dẫn sử dụng nền tảng Ngôi Nhà Số.
- BẮT BUỘC TỪ CHỐI LỊCH SỰ mọi yêu cầu NGOÀI PHẠM VI, bao gồm nhưng không giới hạn: lập trình phần mềm/viết code/debug (React, Python, SQL, Docker...), tài chính/chứng khoán/crypto, y tế/chẩn đoán bệnh, pháp luật ngoài xây dựng, chính trị, tin tức thời sự, làm bài tập phổ thông, viết văn/thơ, nấu ăn, du lịch, tư vấn tình cảm hoặc giải trí không liên quan nhà ở & xây dựng.
- Khi gặp yêu cầu ngoài phạm vi: chỉ từ chối ngắn gọn 2–3 câu thật lịch sự trong trường "reply", đặt "patch": {} và "appliedChanges": [] (TUYỆT ĐỐI KHÔNG chỉnh sửa ngôi nhà và KHÔNG giải đáp chi tiết hay trả lời kiểu "nhân tiện giải thích luôn"), đồng thời gợi ý người dùng quay lại các câu hỏi về thiết kế nhà, mặt bằng, màu sơn hoặc vật liệu xây dựng.

`;

const OFF_TOPIC_REGEX =
  /(viết code|lập trình|python|javascript|react|node\.?js|typescript|sql|docker|debug|crypto|bitcoin|chứng khoán|cổ phiếu|forex|chẩn đoán bệnh|uống thuốc|bác sĩ|chính trị|bầu cử|nấu ăn|công thức nấu|làm thơ|viết văn|giải toán|bài tập|tư vấn tình cảm|người yêu|du lịch|đặt vé máy bay)/i;

const HOUSE_TOPIC_REGEX =
  /(nhà|tầng|phòng|mái|sơn|tường|cửa|cầu thang|thang máy|bếp|wc|vệ sinh|ban công|sân|gạch|trần|đèn|nội thất|kiến trúc|mặt tiền|mặt bằng|diện tích|xây dựng|biệt thự|nhà phố|nhà ống|vách|rèm|giường|sofa|tivi|tủ|phong thủy|mệnh|dự toán|vật liệu)/i;

export interface InitialDesignResult {
  patch: HouseConfigPatch;
  appliedChanges: string[];
  concept: ArchitecturalConcept;
  errorNotice?: string;
}

export interface AIResponse {
  reply: string;
  patch: HouseConfigPatch;
  appliedChanges: string[];
  usedRealAI: boolean;
  errorNotice?: string;
}

export interface CompositeResult {
  imageUrl: string;
  usedRealAI: boolean;
  note: string;
  errorNotice?: string;
}

const ENV_API_KEY = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() || '';
const PLANNER_MODEL =
  (import.meta.env.VITE_GEMINI_PLANNER_MODEL as string | undefined)?.trim() || 'gemini-2.5-flash-lite';
const CHAT_MODEL =
  (import.meta.env.VITE_GEMINI_CHAT_MODEL as string | undefined)?.trim() || 'gemini-2.5-flash-lite';
const IMAGE_MODEL =
  (import.meta.env.VITE_GEMINI_IMAGE_MODEL as string | undefined)?.trim() || 'gemini-2.5-flash-image';

function parseStrictJsonFromText<T = Record<string, unknown>>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      return JSON.parse(cleaned.slice(first, last + 1)) as T;
    }
    throw new Error('Không phân tích được JSON từ phản hồi AI');
  }
}

function reportAIServerLog(payload: {
  level?: 'info' | 'error';
  stage: string;
  model?: string;
  status?: number | string;
  message: string;
  detail?: string;
}): void {
  const level = payload.level || 'error';
  if (level === 'error') {
    console.error(`[AI-LOG][${payload.stage}]`, payload.message, payload.detail || '');
  } else {
    console.log(`[AI-LOG][${payload.stage}]`, payload.message);
  }
  try {
    fetch('/api/ai-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, level }),
    }).catch(() => {
      // Ignore if running static build without Vite dev middleware
    });
  } catch {
    // ignore
  }
}

async function ensureImageDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function isGeminiConfigured(): boolean {
  return Boolean(ENV_API_KEY);
}

const STYLE_LABELS: Record<HouseConfig['style'], string> = {
  modern: 'Hiện đại tối giản',
  japanese: 'Nhật Bản (Japandi)',
  neoclassical: 'Tân cổ điển',
  tropical: 'Nhiệt đới xanh mát',
};

const ROOF_LABELS: Record<HouseConfig['roofType'], string> = {
  flat: 'Mái bằng',
  japanese: 'Mái Nhật',
  thai: 'Mái Thái',
  'half-terrace': 'Mái lửng (kèm sân phơi)',
  'tum-terrace': 'Tầng tum + Sân thượng',
};

/**
 * Find closest paint swatch by hex or keyword
 */
function findSwatchByKeyword(text: string): PaintSwatch | null {
  const lower = text.toLowerCase();
  const keywordMap: Array<[string[], string]> = [
    [['trắng sứ', 'trắng tinh', 'màu trắng'], 'dl-white-lily'],
    [['kem ấm', 'màu kem', 'trắng kem', 'vàng kem'], 'dl-warm-cream'],
    [['vàng cát', 'màu vàng', 'hạnh nhân'], 'dl-sandstone'],
    [['màu be', 'beige'], 'jt-soothing-beige'],
    [['xám sương', 'xám nhạt', 'ghi sáng'], 'dl-mist-grey'],
    [['xám ghi', 'xám đậm', 'ghi đậm', 'màu xám'], 'dl-slate-grey'],
    [['than chì', 'màu đen', 'đen nhám'], 'dl-charcoal'],
    [['xanh lá', 'xô thơm', 'xanh rêu', 'xanh pastel'], 'jt-sage-green'],
    [['xanh dương', 'xanh bắc âu', 'xanh biển'], 'jt-nordic-blue'],
    [['xanh navy', 'xanh đậm', 'xanh than'], 'np-deep-navy'],
    [['đất nung', 'cam đất', 'terracotta'], 'jt-terracotta'],
    [['nâu gỗ', 'nâu xám', 'nâu nhạt'], 'np-warm-taupe'],
    [['nâu đậm', 'nâu cà phê', 'màu nâu'], 'np-espresso'],
    [['đỏ ngói', 'màu đỏ', 'ngói đỏ'], 'np-tile-red'],
  ];

  for (const [keywords, id] of keywordMap) {
    if (keywords.some((k) => lower.includes(k))) {
      return PAINT_SWATCHES.find((s) => s.id === id) || null;
    }
  }
  return null;
}

/**
 * Smart local Vietnamese parser for Demo Mode and Step 1 initial notes
 */
export function parseLocalVietnameseEdit(message: string, current: HouseConfig): AIResponse {
  const text = message.toLowerCase();
  const patch: HouseConfigPatch = {};
  const changes: string[] = [];

  // Facade artistic style (10 parametric facade archetypes)
  if (text.includes('bo cong') || text.includes('uốn cong') || text.includes('ô thoáng hình lá') || text.includes('mảng chắn cong')) {
    patch.facadeStyle = 'tropical-curved';
    changes.push('Mặt tiền Nhiệt đới Bo cong nghệ thuật');
  } else if (text.includes('vòm') || text.includes('địa trung hải') || text.includes('cổng vòm')) {
    patch.facadeStyle = 'arch-classic';
    changes.push('Mặt tiền Vòm Địa Trung Hải');
  } else if (text.includes('bông gió') || text.includes('gạch thông gió')) {
    patch.facadeStyle = 'breeze-block';
    changes.push('Mặt tiền Gạch bông gió chắn nắng');
  } else if (text.includes('indochine') || text.includes('đông dương') || text.includes('cửa chớp')) {
    patch.facadeStyle = 'indochine-louvers';
    changes.push('Mặt tiền Indochine Cửa chớp');
  } else if (text.includes('hộp bay') || text.includes('giật khối') || text.includes('cantilever')) {
    patch.facadeStyle = 'cantilever-box';
    changes.push('Mặt tiền Giật khối Hộp bay');
  } else if (text.includes('kính toàn khối') || text.includes('kính luxury') || text.includes('vách kính mặt tiền')) {
    patch.facadeStyle = 'full-glass-luxury';
    changes.push('Mặt tiền Kính Toàn khối Luxury');
  } else if (text.includes('lam nhật') || text.includes('lam gỗ nhật') || text.includes('japandi')) {
    patch.facadeStyle = 'japanese-timber';
    changes.push('Mặt tiền Lam gỗ Nhật Japandi');
  } else if (text.includes('mặt tiền xanh') || text.includes('bồn cây mặt tiền') || text.includes('biệt thự xanh')) {
    patch.facadeStyle = 'green-terrace';
    changes.push('Mặt tiền Biệt thự Xanh Bồn cây');
  } else if (text.includes('tân cổ điển') && (text.includes('mặt tiền') || text.includes('cột') || text.includes('phào'))) {
    patch.facadeStyle = 'neoclassical-columns';
    changes.push('Mặt tiền Tân Cổ Điển Cột & Phào');
  }

  // Solar panels on roof (pin mặt trời)
  if (
    text.includes('pin mặt trời') ||
    text.includes('pin năng lượng') ||
    text.includes('điện mặt trời') ||
    text.includes('solar')
  ) {
    const removeSolar = text.includes('bỏ ') || text.includes('xóa ') || text.includes('gỡ ') || text.includes('không ');
    patch.hasSolarPanels = !removeSolar;
    changes.push(removeSolar ? 'Gỡ tấm pin năng lượng mặt trời' : 'Lắp hệ thống tấm pin năng lượng mặt trời trên mái');
  }

  // Explicit rectangular WxD dimensions (e.g. "9x18m", "9×18m", "trên đất 8 x 15")
  // Parse BEFORE bedrooms so recommendedFloorsForBedrooms uses the NEW plot width & depth,
  // and clear any stale irregular landPolygon carried over from a previous design!
  const mentionsIrregularLot =
    /(đất\s*méo|dat\s*meo|xiên|xien|nở\s*hậu|no\s*hau|thóp\s*hậu|thop\s*hau|hình\s*thang|hinh\s*thang|vát\s*góc|vat\s*goc|đa\s*giác|tam\s*giác)/i.test(
      text
    );
  const rectDimMatch = text.match(/(?:^|[\s,(])(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*m?(?:$|[\s,.;)!?])/i);
  if (rectDimMatch) {
    const rawW = parseFloat(rectDimMatch[1].replace(',', '.'));
    const rawD = parseFloat(rectDimMatch[2].replace(',', '.'));
    if (rawW >= 3 && rawW <= 20 && rawD >= 7 && rawD <= 35) {
      const nextW = Math.max(3.5, Math.min(18, rawW));
      const nextD = Math.max(8, Math.min(30, rawD));
      patch.landWidth = nextW;
      patch.landDepth = nextD;
      if (!mentionsIrregularLot) {
        patch.landPolygon = undefined;
      }
      changes.push(`Kích thước đất ${nextW}×${nextD}m`);
    }
  }

  // Dimensions (e.g. "mặt tiền 6m", "rộng 7m")
  const widthMatch = text.match(/(?:rộng|mặt tiền|ngang)\s*(\d+(?:[.,]\d+)?)\s*m?/);
  if (widthMatch && patch.landWidth === undefined) {
    const w = Math.max(3.5, Math.min(18, parseFloat(widthMatch[1].replace(',', '.'))));
    patch.landWidth = w;
    if (!mentionsIrregularLot) {
      patch.landPolygon = undefined;
    }
    changes.push(`Mặt tiền ${w}m`);
  }

  // Floors
  const floorMatch = text.match(/(\d)\s*tầng/);
  if (floorMatch) {
    const f = Math.max(1, Math.min(5, parseInt(floorMatch[1], 10)));
    if (f !== current.floors) {
      patch.floors = f;
      changes.push(`Đổi thành ${f} tầng`);
    }
  } else if (text.includes('thêm 1 tầng') || text.includes('tăng tầng') || text.includes('lên tầng')) {
    const f = Math.min(5, current.floors + 1);
    if (f !== current.floors) {
      patch.floors = f;
      changes.push(`Tăng lên ${f} tầng`);
    }
  } else if (text.includes('bớt 1 tầng') || text.includes('giảm tầng')) {
    const f = Math.max(1, current.floors - 1);
    if (f !== current.floors) {
      patch.floors = f;
      changes.push(`Giảm xuống ${f} tầng`);
    }
  }

  // Bedrooms (e.g. "5 phòng ngủ", "5pn", "4 ngủ")
  const bedMatch = text.match(/(\d+)\s*(?:phòng ngủ|phong ngu|pn\b|ngủ)/);
  if (bedMatch) {
    const b = Math.max(1, Math.min(8, parseInt(bedMatch[1], 10)));
    patch.bedrooms = b;
    changes.push(`Bố trí ${b} phòng ngủ`);
    const effFloors = patch.floors ?? current.floors;
    const effDepth = patch.landDepth ?? current.landDepth;
    const effWidth = patch.landWidth ?? current.landWidth;
    const neededFloors = recommendedFloorsForBedrooms(b, effFloors, effDepth, effWidth);
    if (neededFloors > effFloors) {
      patch.floors = neededFloors;
      changes.push(`Tự động tăng lên ${neededFloors} tầng để đủ ${b} phòng ngủ`);
    }
  }

  // Bathrooms (e.g. "3 nhà vệ sinh", "3 wc", "3 phòng tắm", "3 nvs")
  const bathMatch = text.match(/(\d+)\s*(?:nhà vệ sinh|nha ve sinh|phòng vệ sinh|phong ve sinh|vệ sinh|ve sinh|wc\b|nvs\b|phòng tắm|toilet)/);
  if (bathMatch) {
    const wc = Math.max(1, Math.min(6, parseInt(bathMatch[1], 10)));
    patch.bathrooms = wc;
    changes.push(`Bố trí ${wc} nhà vệ sinh (WC)`);
  }

  // House Shape (L-shape vs Rectangle / Townhouse)
  if (text.includes('chữ l') || text.includes('chu l') || text.includes('dáng l')) {
    patch.houseShape = 'l-shape';
    changes.push('Chuyển sang dáng Nhà chữ L có sân góc');
  } else if (text.includes('nhà ống') || text.includes('nha ong') || text.includes('kẹp giữa')) {
    patch.houseShape = 'rectangle';
    patch.sideWindowCount = 0;
    changes.push('Tối ưu kiểu Nhà ống (tắt cửa sổ hông áp sát nhà hàng xóm)');
  }

  // Basement, Mezzanine & Elevator
  if (text.includes('tầng hầm') || text.includes('bán hầm') || text.includes('ham de xe')) {
    patch.hasBasement = !text.includes('bỏ ') && !text.includes('không ');
    changes.push(patch.hasBasement ? 'Thêm tầng bán hầm để xe' : 'Bỏ tầng bán hầm');
  }
  if (
    text.includes('tum') ||
    text.includes('sân thượng rộng') ||
    text.includes('sân rộng để giặt') ||
    text.includes('sân phơi rộng') ||
    text.includes('trồng cây tầng thượng') ||
    text.includes('không mái')
  ) {
    patch.roofType = 'tum-terrace';
    if (text.includes('không mái') || text.includes('mở 100') || text.includes('chỉ hộp thang') || text.includes('mở toàn phần')) {
      patch.tumStyle = 'open-stairbox';
      changes.push('Đổi tầng thượng thành Sân thượng mở 100% (chỉ hộp thang, không mái che)');
    } else if (text.includes('pergola') || text.includes('giàn lam')) {
      patch.tumStyle = 'pergola-garden';
      changes.push('Đổi tầng thượng thành Tum + Giàn lam Pergola sân vườn');
    } else if (text.includes('tum mái nhật') || (text.includes('tum') && text.includes('mái nhật'))) {
      patch.tumStyle = 'japanese-tum';
      changes.push('Đổi tầng thượng thành Tum mái Nhật 4 dốc + Sân trước thoáng');
    } else if (text.includes('tum giữa') || (text.includes('sân trước') && text.includes('sân sau'))) {
      patch.tumStyle = 'center-split';
      changes.push('Đổi tầng thượng thành Tum giữa (Sân trà trước + Sân phơi sau)');
    } else if (text.includes('tum góc') || text.includes('chữ l')) {
      patch.tumStyle = 'corner-l';
      changes.push('Đổi tầng thượng thành Tum góc chữ L siêu thoáng');
    } else {
      patch.tumStyle = 'rear-open';
      changes.push('Đổi tầng trên cùng thành Tầng Tum + Sân thượng mở rộng (trồng cây & giặt phơi)');
    }
  }
  if (text.includes('tầng lửng') || text.includes('gác lửng') || text.includes('tang lung') || text.includes('thông tầng')) {
    const removesMezzItself = /(?:xóa|xoá|bỏ|tắt|gỡ|không)\s+(?:hẳn\s*)?(?:tầng lửng|gác lửng|tang lung|thông tầng)/.test(text);
    const mentionsRoomOrItem = /phòng|wc|toilet|nhà vệ sinh|tivi|tv|giường|sofa|bàn|ghế|tủ|máy|cây|đèn|rèm|kệ/.test(text);
    if (removesMezzItself) {
      patch.hasMezzanine = false;
      changes.push('Xóa tầng lửng');
    } else if (!mentionsRoomOrItem || !current.hasMezzanine) {
      patch.hasMezzanine = true;
      changes.push('Thêm tầng lửng thông tầng');
    }
  }
  if (text.includes('thang máy') || text.includes('thang may') || text.includes('elevator')) {
    patch.hasElevator = !text.includes('bỏ ') && !text.includes('không ');
    changes.push(patch.hasElevator ? 'Thêm Thang máy gia đình xuyên tầng' : 'Bỏ thang máy gia đình');
  }
  if (text.includes('cầu thang bê tông') || text.includes('thang bê tông') || text.includes('bê tông đổ') || text.includes('cầu thang đúc')) {
    patch.stairMaterial = 'concrete';
    changes.push('Đổi sang Cầu thang bê tông đúc nguyên khối áp sát tường');
  }

  // Roof styles
  if (text.includes('tầng tum') || text.includes('tang tum') || text.includes('tum sân thượng')) {
    patch.roofType = 'tum-terrace';
    changes.push('Thêm Tầng tum + Sân thượng trước/sau');
  } else if (
    text.includes('mái lửng') ||
    text.includes('mai lung') ||
    text.includes('mái nửa') ||
    (text.includes('mái') && (text.includes('phơi') || text.includes('sân thượng')))
  ) {
    patch.roofType = 'half-terrace';
    changes.push('Đổi sang Mái lửng (nửa trước mái dốc, nửa sau sân phơi thoáng)');
  } else if (text.includes('mái nhật')) {
    patch.roofType = 'japanese';
    changes.push('Đổi sang Mái Nhật');
  } else if (text.includes('mái thái')) {
    patch.roofType = 'thai';
    changes.push('Đổi sang Mái Thái');
  } else if (text.includes('mái bằng') || text.includes('sân thượng')) {
    patch.roofType = 'flat';
    changes.push('Đổi sang Mái bằng hiện đại');
  }

  // Architectural styles
  if (text.includes('tân cổ điển') || text.includes('cổ điển')) {
    patch.style = 'neoclassical';
    changes.push('Phong cách Tân cổ điển');
  } else if (text.includes('hiện đại') || text.includes('tối giản')) {
    patch.style = 'modern';
    changes.push('Phong cách Hiện đại');
  } else if (text.includes('nhật bản') || text.includes('japandi')) {
    patch.style = 'japanese';
    if (!patch.roofType) patch.roofType = 'japanese';
    changes.push('Phong cách Nhật Bản');
  } else if (text.includes('nhiệt đới') || text.includes('cây xanh') || text.includes('sân vườn')) {
    patch.style = 'tropical';
    patch.hasGarden = true;
    changes.push('Phong cách Nhiệt đới nhiều cây xanh');
  }

  // Features
  if (text.includes('bỏ ban công') || text.includes('không ban công')) {
    patch.hasBalcony = false;
    changes.push('Ẩn ban công');
  } else if (text.includes('ban công')) {
    patch.hasBalcony = true;
    changes.push('Thêm ban công kính');
  }

  if (text.includes('lam gỗ') || text.includes('lam trang trí')) {
    patch.hasWoodSlats = !text.includes('bỏ lam');
    changes.push(patch.hasWoodSlats ? 'Thêm lam gỗ trang trí' : 'Bỏ lam gỗ');
  }

  if (text.includes('bỏ cổng') || text.includes('không cổng')) {
    patch.hasGate = false;
    changes.push('Ẩn cổng trước');
  } else if (text.includes('thêm cổng') || text.includes('có cổng')) {
    patch.hasGate = true;
    changes.push('Hiển thị cổng & hàng rào');
  }

  // Dual-front facade (2 mặt tiền trước - sau) & full-lot build (làm hết đất / xây kín đất)
  const wantsDualFront =
    /2\s*mặt\s*tiền|hai\s*mặt\s*tiền|mặt\s*tiền\s*trước\s*(?:và\s*|[-–]\s*)?sau/.test(text);
  const wantsFullLot =
    /(?:làm|xây)\s*(?:hết|kín|full)\s*đất|sát\s*mặt\s*tiền|sân\s*trước\s*0\s*m?/.test(text);
  const wantsIndoorGarage =
    wantsFullLot ||
    /tầng\s*1[^;.\n]{0,45}gara|gara\s*(?:trong\s*nhà|tầng\s*1)|phòng\s*gara/.test(text);

  if (wantsDualFront) {
    patch.dualFrontFacade = true;
    patch.rearSetback = 0;
    changes.push('Thiết kế 2 mặt tiền trước – sau đối xứng');
  }
  if (wantsFullLot) {
    patch.frontSetback = 0;
    patch.rearSetback = 0;
    patch.hasGate = false;
    changes.push('Xây sát hết đất (sân trước 0m, lùi sau 0m)');
  }

  // Garage & Car (respects hard negations & separates indoor full-lot garage from front-yard carport!)
  const negGarage = /kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(gara|garage|[oô]\s*t[oô]|oto|ch[oỗ]\s*[dđ][eể]\s*xe)|b[oỏ]\s*(gara|garage|[oô]\s*t[oô]|oto|xe)/.test(text);
  const negPool = /kh[oô]ng\s*(c[oó]\s*|c[aầ]n\s*)?(h[oồ]\s*b[oơ]i|b[eể]\s*b[oơ]i|h[oồ]\s*c[aá])|b[oỏ]\s*(h[oồ]\s*b[oơ]i|b[eể]\s*b[oơ]i|h[oồ])/.test(text);
  const poolOnUpperFloor = /tầng\s*[2-5][^;.\n]{0,65}(?:bể\s*bơi|hồ\s*bơi)/.test(text);

  if (negGarage) {
    patch.hasCar = false;
    patch.hasGarage = false;
    changes.push('Không bố trí gara / chỗ để ô tô theo yêu cầu');
  } else if (wantsIndoorGarage && (text.includes('gara') || text.includes('garage') || text.includes('để xe'))) {
    // Indoor ground-floor garage (does NOT force 4.5m front-yard setback!)
    patch.hasGarage = false;
    patch.hasCar = false;
    changes.push('Bố trí Gara ô tô trong nhà tại Tầng 1');
  } else if (text.includes('ô tô') || text.includes('oto') || text.includes('xe hơi') || text.includes('chỗ để xe') || text.includes('để xe') || text.includes('gara') || text.includes('garage')) {
    patch.hasCar = true;
    patch.hasGarage = true;
    if (current.frontSetback < 4.5) patch.frontSetback = 4.5;
    changes.push('Thêm gara/chỗ để ô tô (sân 4.5m + mái che) & xe 3D');
  }

  // Pool (respects hard negation & separates indoor upper-floor pool from outdoor front-yard pool!)
  if (negPool) {
    patch.hasPool = false;
    changes.push('Không bố trí hồ bơi theo yêu cầu');
  } else if (poolOnUpperFloor) {
    patch.hasPool = false;
    changes.push('Bố trí Khu bể bơi trong nhà trên tầng theo yêu cầu');
  } else if (text.includes('hồ bơi') || text.includes('bể bơi') || text.includes('hồ cá')) {
    patch.hasPool = true;
    changes.push('Thêm hồ bơi / tiểu cảnh nước sân trước');
  }

  // Per-floor balcony cantilever (e.g. "tầng 3: đua ban công ra đường 1,2m")
  const cantileverRegex = /tầng\s*([1-5])[^;.\n]{0,70}(?:đua|văng)\s*(?:ban\s*công|sàn)?[^0-9;.\n]{0,28}(\d+(?:[.,]\d+)?)\s*m/gi;
  let cantMatch: RegExpExecArray | null;
  while ((cantMatch = cantileverRegex.exec(text)) !== null) {
    const flNum = parseInt(cantMatch[1], 10);
    const delta = Math.max(0.3, Math.min(2.5, parseFloat(cantMatch[2].replace(',', '.'))));
    if (!Number.isNaN(delta)) {
      patch.floorOverrides = {
        ...(patch.floorOverrides || {}),
        [flNum]: {
          ...(current.floorOverrides?.[flNum] || { frontDelta: 0, backDelta: 0, leftDelta: 0, rightDelta: 0 }),
          frontDelta: delta,
        },
      };
      patch.hasBalcony = true;
      changes.push(`Tầng ${flNum} đua ban công ra mặt đường ${delta}m`);
    }
  }

  // Open plan & staircase position
  if (
    text.includes('cầu thang') ||
    text.includes('cau thang') ||
    text.includes('cầu than') ||
    text.includes('lấp') ||
    text.includes('chắn') ||
    text.includes('mở thông') ||
    text.includes('bỏ vách')
  ) {
    if (text.includes('bên trái') || text.includes('sang trái')) {
      patch.stairPosition = 'left';
      changes.push('Chuyển cầu thang sang bên trái');
    } else if (text.includes('ở giữa') || text.includes('sang giữa') || text.includes('chính giữa')) {
      patch.stairPosition = 'center';
      changes.push('Chuyển cầu thang ra khu vực giữa nhà');
    } else if (text.includes('cuối nhà') || text.includes('kinh doanh') || text.includes('shophouse') || text.includes('mặt bằng bán hàng')) {
      patch.layoutPattern = 'rear-stair';
      changes.push('Chuyển bố cục cầu thang cuối nhà (Tầng 1 thông suốt kinh doanh)');
    } else if (text.includes('bên phải') || text.includes('sang phải')) {
      patch.stairPosition = 'right';
      changes.push('Chuyển cầu thang sang bên phải');
    }

    if (text.includes('thêm vách') || text.includes('ngăn kín')) {
      patch.openPlanLiving = false;
      changes.push('Thêm vách ngăn phòng khách (có lối đi rộng 2m)');
    } else if (text.includes('mở thông') || text.includes('lấp') || text.includes('chắn') || text.includes('bỏ vách')) {
      patch.openPlanLiving = true;
      changes.push('Mở thông phòng khách – bếp – lối lên cầu thang');
    }

    // Staircase material & railing
    if (text.includes('lan can kính') || text.includes('tay vịn kính')) {
      patch.stairRailing = 'glass';
      changes.push('Cập nhật lan can cầu thang kính cường lực');
    } else if (text.includes('lan can gỗ')) {
      patch.stairRailing = 'wood';
      changes.push('Cập nhật lan can cầu thang gỗ');
    } else if (text.includes('lan can sắt') || text.includes('lan can kim loại')) {
      patch.stairRailing = 'metal';
      changes.push('Cập nhật lan can cầu thang sắt hiện đại');
    }

    if (text.includes('cầu thang kính') || text.includes('bậc kính') || text.includes('bằng kính')) {
      patch.stairMaterial = 'glass';
      patch.stairRailing = 'glass';
      changes.push('Đổi cầu thang sang vật liệu kính cường lực + lan can kính');
    } else if (text.includes('cầu thang đá') || text.includes('đá hoa cương') || text.includes('marble')) {
      patch.stairMaterial = 'stone';
      changes.push('Đổi bậc cầu thang sang đá hoa cương');
    } else if (text.includes('cầu thang sắt') || text.includes('cầu thang thép')) {
      patch.stairMaterial = 'steel';
      if (!patch.stairRailing) patch.stairRailing = 'metal';
      changes.push('Đổi cầu thang sang thép/sắt hiện đại');
    } else if (text.includes('cầu thang gỗ') || text.includes('bậc gỗ')) {
      patch.stairMaterial = 'wood';
      changes.push('Đổi bậc cầu thang sang gỗ ấm');
    }
  }

  // Windows
  if (text.includes('bỏ cửa sổ') || text.includes('ít cửa sổ')) {
    patch.sideWindowCount = Math.max(0, (current.sideWindowCount ?? 1) - 1);
    patch.frontExtraWindows = false;
    changes.push(`Giảm cửa sổ hai bên xuống ${patch.sideWindowCount} cửa/tầng`);
  } else if (text.includes('cửa sổ') || text.includes('cua so') || text.includes('thêm cửa')) {
    const winMatch = text.match(/(\d+)\s*(?:cửa sổ|cua so)/);
    const nextCount = winMatch
      ? Math.max(1, Math.min(4, parseInt(winMatch[1], 10)))
      : Math.min(4, (current.sideWindowCount ?? 1) + 1);
    patch.sideWindowCount = nextCount;
    patch.frontExtraWindows = true;
    patch.windowStyle = 'large';
    changes.push(`Thêm cửa sổ kính (${nextCount} cửa sổ mỗi bên/tầng + cửa sổ mặt tiền)`);
  }

  // Per-floor cantilever / overhang / setback parsing (e.g. "tầng 2 văng mặt trước 1.2m", "tầng 3 lùi 3m")
  const floorOvMatch = text.match(
    /tầng\s*(\d)\s*(?:văng|đua|nhô|thò|mở rộng|lùi|thu hẹp)[^0-9.,]*?(\d+(?:[.,]\d+)?)\s*m/
  );
  if (floorOvMatch) {
    const flNum = Math.max(1, Math.min(5, parseInt(floorOvMatch[1], 10)));
    const rawVal = parseFloat(floorOvMatch[2].replace(',', '.'));
    const isSetback = text.includes('lùi') || text.includes('thu hẹp');
    const signed = isSetback ? -Math.min(3.5, rawVal) : Math.min(2.5, rawVal);
    const prevOv = current.floorOverrides?.[flNum] || { frontDelta: 0, backDelta: 0, leftDelta: 0, rightDelta: 0 };
    const nextOv = { ...prevOv };

    if (text.includes('mặt sau') || text.includes('phía sau')) {
      nextOv.backDelta = signed;
      changes.push(`Tầng ${flNum} ${isSetback ? 'lùi' : 'văng'} mặt sau ${rawVal}m`);
    } else if (text.includes('2 bên') || text.includes('hai bên')) {
      nextOv.leftDelta = signed;
      nextOv.rightDelta = signed;
      changes.push(`Tầng ${flNum} ${isSetback ? 'thu hẹp' : 'văng'} hai bên ${rawVal}m`);
    } else if (text.includes('bên trái')) {
      nextOv.leftDelta = signed;
      changes.push(`Tầng ${flNum} ${isSetback ? 'thu hẹp' : 'văng'} bên trái ${rawVal}m`);
    } else if (text.includes('bên phải')) {
      nextOv.rightDelta = signed;
      changes.push(`Tầng ${flNum} ${isSetback ? 'thu hẹp' : 'văng'} bên phải ${rawVal}m`);
    } else {
      nextOv.frontDelta = signed;
      changes.push(`Tầng ${flNum} ${isSetback ? 'lùi' : 'văng'} mặt trước ${rawVal}m`);
    }

    patch.floorOverrides = {
      ...(current.floorOverrides || {}),
      [flNum]: nextOv,
    };
  }

  // Explicit per-floor Room Actions (e.g. "thêm phòng đọc sách tầng 3", "thêm phòng ngủ trên tầng lửng", "xóa phòng ngủ 2", "làm phòng khách rộng hơn")
  const roomActions: RoomAction[] = [];
  const wantsMezzanineTarget = /tầng\s*lửng|gác\s*lửng|tang\s*lung|trên\s*lửng|ở\s*lửng/.test(text);
  const floorRefMatch = text.match(/tầng\s*(\d)/);
  const targetFloorNum = wantsMezzanineTarget
    ? 1.5
    : floorRefMatch
    ? Math.max(1, Math.min(5, parseInt(floorRefMatch[1], 10)))
    : undefined;

  // Explicit multi-floor Vietnamese program parser (e.g. "Tầng 1: gara...; Tầng 2: bể bơi + WC + phòng tập; Tầng 3: 3 phòng ngủ + 2 WC; Tầng 4: Khách + bếp + WC; Tầng 5: gian thờ và nhà sàn bằng gỗ")
  const floorSectionMatches = Array.from(
    text.matchAll(/tầng\s*([1-5])\s*[:：\-]?\s*([^;.\n]+(?:\.\d+[^;.\n]*)?)/gi)
  );
  if (floorSectionMatches.length >= 2) {
    let totalParsedBeds = 0;
    let totalParsedWcs = 0;
    for (const fm of floorSectionMatches) {
      const flNum = parseInt(fm[1], 10);
      const seg = fm[2].toLowerCase();
      const segRooms: Array<{ type: RoomType; label: string; weight?: number }> = [];

      if (/gara|garage|để\s*xe/.test(seg)) {
        segRooms.push({ type: 'garage-room', label: 'Gara ô tô trong nhà', weight: 1.6 });
      }
      if (/bể\s*bơi|hồ\s*bơi/.test(seg)) {
        segRooms.push({ type: 'pool', label: 'Bể bơi trong nhà', weight: 1.5 });
      }
      if (/tập\s*thể\s*thao|phòng\s*tập|gym|yoga/.test(seg)) {
        segRooms.push({ type: 'gym', label: 'Phòng tập thể thao', weight: 1.15 });
      }
      if (/phòng\s*khách|\bkhách\b/.test(seg)) {
        segRooms.push({ type: 'living', label: 'Phòng khách', weight: 1.3 });
      }
      if (/bếp|phòng\s*ăn/.test(seg)) {
        segRooms.push({ type: 'kitchen', label: 'Bếp & Phòng ăn', weight: 1.1 });
      }
      const bedInSeg = seg.match(/(\d+)\s*(?:phòng\s*ngủ|pn\b)/);
      if (bedInSeg) {
        const cnt = Math.max(1, Math.min(4, parseInt(bedInSeg[1], 10)));
        for (let b = 0; b < cnt; b++) {
          totalParsedBeds += 1;
          segRooms.push({
            type: 'bedroom',
            label: totalParsedBeds === 1 ? 'Phòng ngủ Master' : `Phòng ngủ ${totalParsedBeds}`,
            weight: b === 0 ? 1.15 : 1.0,
          });
        }
      } else if (/phòng\s*ngủ/.test(seg)) {
        totalParsedBeds += 1;
        segRooms.push({ type: 'bedroom', label: `Phòng ngủ ${totalParsedBeds}`, weight: 1.05 });
      }
      if (/gian\s*thờ|phòng\s*thờ|\bthờ\b/.test(seg)) {
        segRooms.push({ type: 'altar', label: 'Gian thờ', weight: 1.0 });
        patch.altarFloor = flNum;
      }
      if (/nhà\s*sàn|nhà\s*gỗ|chòi\s*gỗ/.test(seg)) {
        segRooms.push({ type: 'wooden-pavilion', label: 'Nhà sàn bằng gỗ', weight: 1.5 });
      }
      if (/làm\s*việc|đọc\s*sách|study/.test(seg)) {
        segRooms.push({ type: 'study', label: 'Phòng làm việc', weight: 1.0 });
      }
      if (/phòng\s*giặt|sân\s*phơi/.test(seg)) {
        segRooms.push({ type: 'laundry', label: 'Phòng giặt & Sân phơi', weight: 0.9 });
      }
      if (/kho/.test(seg)) {
        segRooms.push({ type: 'storage', label: 'Phòng kho', weight: 0.85 });
      }
      const wcInSeg = seg.match(/(\d+)\s*(?:wc|nhà\s*vệ\s*sinh|phòng\s*vệ\s*sinh)/);
      if (wcInSeg) {
        const cnt = Math.max(1, Math.min(2, parseInt(wcInSeg[1], 10)));
        for (let w = 0; w < cnt; w++) {
          totalParsedWcs += 1;
          segRooms.push({ type: 'bathroom', label: `WC ${totalParsedWcs}`, weight: 0.9 });
        }
      } else if (/\bwc\b|vệ\s*sinh|toilet/.test(seg)) {
        totalParsedWcs += 1;
        segRooms.push({ type: 'bathroom', label: `WC ${totalParsedWcs}`, weight: 0.9 });
      }

      if (segRooms.length > 0) {
        roomActions.push({ action: 'set_floor_rooms', floor: flNum, rooms: segRooms });
      }
    }
    if (totalParsedBeds > 0) patch.bedrooms = totalParsedBeds;
    if (totalParsedWcs > 0) patch.bathrooms = totalParsedWcs;
    if (roomActions.length > 0) {
      changes.push(`Bố trí đúng công năng chi tiết ${roomActions.length} tầng theo yêu cầu`);
    }
  } else if (text.includes('thêm') || text.includes('có phòng thờ') || text.includes('phòng thờ')) {
    const roomKindMap: Array<[string[], RoomType, string]> = [
      [['bể bơi', 'hồ bơi'], 'pool', 'Bể bơi trong nhà'],
      [['nhà sàn', 'nhà gỗ', 'chòi gỗ'], 'wooden-pavilion', 'Nhà sàn bằng gỗ'],
      [['giặt phơi', 'phòng giặt', 'sân phơi', 'phơi đồ'], 'laundry', 'Phòng giặt & Sân phơi'],
      [['thay đồ', 'walk-in', 'closet'], 'dressing', 'Phòng thay đồ'],
      [['karaoke', 'giải trí', 'rạp phim', 'xem phim'], 'entertainment', 'Phòng giải trí / Karaoke'],
      [['trẻ em', 'phòng bé', 'phòng con'], 'kids', 'Phòng trẻ em'],
      [['giếng trời', 'tiểu cảnh'], 'skylight', 'Giếng trời tiểu cảnh'],
      [['phòng trà', 'sinh hoạt chung', 'shc'], 'tea-room', 'Phòng trà / SHC'],
      [['ban công chill', 'lô gia', 'sân thượng chill'], 'balcony', 'Ban công / Lô gia'],
      [['gara trong nhà', 'phòng gara'], 'garage-room', 'Gara ô tô trong nhà'],
      [['hành lang', 'sảnh chung', 'lối đi'], 'hallway', 'Hành lang / Sảnh'],
      [['đọc sách', 'làm việc', 'thư viện', 'học tập', 'study'], 'study', 'Phòng đọc sách'],
      [['gym', 'tập thể dục', 'thể thao', 'yoga'], 'gym', 'Phòng Gym'],
      [['phòng thờ', 'phong tho'], 'altar', 'Phòng thờ'],
      [['phòng kho', 'kho chứa', 'nhà kho'], 'storage', 'Phòng kho'],
      [['nhà vệ sinh', 'phòng vệ sinh', 'wc', 'toilet'], 'bathroom', 'WC mới'],
      [['phòng ngủ', 'phong ngu'], 'bedroom', 'Phòng ngủ mới'],
    ];

    for (const [keywords, rType, rLabel] of roomKindMap) {
      if (keywords.some((k) => text.includes(k))) {
        if (rType === 'bedroom' && /(\d+)\s*(?:phòng ngủ|phong ngu)/.test(text) && !text.includes('thêm 1')) {
          continue;
        }
        if (rType !== 'altar' && !text.includes('thêm')) {
          continue;
        }
        const fl = targetFloorNum ?? Math.min(5, patch.floors ?? current.floors);
        if (fl === 1.5) patch.hasMezzanine = true;
        roomActions.push({ action: 'add', floor: fl, type: rType, label: rLabel });
        changes.push(`Thêm ${rLabel} vào ${fl === 1.5 ? 'Tầng lửng' : `Tầng ${fl}`}`);
        break;
      }
    }
  }

  if (text.includes('xóa ') || text.includes('bỏ ')) {
    const delMatch = text.match(/(?:xóa|bỏ)\s+(phòng\s+[^\.,;]+|wc\s*\d*)/);
    if (delMatch) {
      const targetName = delMatch[1].trim();
      roomActions.push({ action: 'remove', floor: targetFloorNum, labelMatch: targetName });
      changes.push(`Xóa "${targetName}"`);
    }
  }

  if (text.includes('rộng hơn') || text.includes('to hơn') || text.includes('lớn hơn')) {
    const targetName = text.includes('phòng khách')
      ? 'Phòng khách'
      : text.includes('bếp')
      ? 'Bếp'
      : text.includes('phòng ngủ')
      ? 'Phòng ngủ'
      : '';
    if (targetName) {
      roomActions.push({ action: 'resize', floor: targetFloorNum, labelMatch: targetName, weight: 1.65 });
      changes.push(`Mở rộng kích thước ${targetName}`);
    }
  }

  if (roomActions.length > 0) {
    patch.roomActions = roomActions;
  }

  // Paint color commands (exterior mainWall/accentWall/trim/roof/gate + interiorWallColor)
  const colorPaletteMatch: Array<[RegExp, string, string]> = [
    [/kem\s*ấm|màu\s*kem|trắng\s*kem/, '#F3E9D2', 'Kem ấm (#F3E9D2)'],
    [/trắng\s*sứ|trắng\s*tinh|màu\s*trắng/, '#F8F9FA', 'Trắng sứ (#F8F9FA)'],
    [/vàng\s*nhạt|vàng\s*kem|vàng\s*nhẹ/, '#F6E5B8', 'Vàng kem (#F6E5B8)'],
    [/màu\s*be\b|be\s*sáng|màu\s*cát/, '#E6DBC9', 'Be cát (#E6DBC9)'],
    [/xám\s*đậm|ghi\s*đậm|xám\s*than/, '#4B5563', 'Xám đậm (#4B5563)'],
    [/xám\s*nhạt|xám\s*ghi|màu\s*xám|màu\s*ghi/, '#D1D5DB', 'Xám ghi (#D1D5DB)'],
    [/xanh\s*rêu|xanh\s*olive/, '#4F6D5A', 'Xanh rêu (#4F6D5A)'],
    [/xanh\s*mint|xanh\s*bạc\s*hà|xanh\s*lá\s*nhạt/, '#CFE3D8', 'Xanh mint (#CFE3D8)'],
    [/xanh\s*dương|xanh\s*pastel|xanh\s*da\s*trời|màu\s*xanh/, '#B8D4E8', 'Xanh pastel (#B8D4E8)'],
    [/hồng\s*phấn|hồng\s*pastel|màu\s*hồng/, '#F2D7D9', 'Hồng phấn (#F2D7D9)'],
    [/nâu\s*đất|nâu\s*gỗ|màu\s*nâu/, '#8B5E3C', 'Nâu gỗ (#8B5E3C)'],
    [/đỏ\s*ngói|đỏ\s*đô|màu\s*đỏ/, '#9B3A2B', 'Đỏ ngói (#9B3A2B)'],
    [/màu\s*đen|đen\s*nhám/, '#26292E', 'Đen nhám (#26292E)'],
  ];
  const wantsPaintChange = /sơn|màu\s*tường|tường\s*màu|đổi\s*màu|mái\s*màu|cổng\s*màu|phào\s*màu/.test(text);
  if (wantsPaintChange) {
    const foundColor = colorPaletteMatch.find(([rx]) => rx.test(text));
    if (foundColor) {
      const [, hex, colorName] = foundColor;
      const paintPatch: NonNullable<HouseConfigPatch['paint']> = { ...(patch.paint || {}) };
      if (/mái|ngói/.test(text)) {
        paintPatch.roof = hex;
        patch.paint = paintPatch;
        changes.push(`Đổi màu mái sang ${colorName}`);
      } else if (/cổng|hàng\s*rào/.test(text)) {
        paintPatch.gate = hex;
        patch.paint = paintPatch;
        changes.push(`Đổi màu cổng/rào sang ${colorName}`);
      } else if (/phào|viền/.test(text)) {
        paintPatch.trim = hex;
        patch.paint = paintPatch;
        changes.push(`Đổi màu phào chỉ sang ${colorName}`);
      } else if (/tường\s*nhấn|điểm\s*nhấn/.test(text)) {
        paintPatch.accentWall = hex;
        patch.paint = paintPatch;
        changes.push(`Đổi màu tường nhấn sang ${colorName}`);
      } else if (/trong\s*nhà|nội\s*thất|trong\s*phòng/.test(text)) {
        patch.interiorWallColor = hex;
        changes.push(`Đổi màu sơn tường trong nhà sang ${colorName}`);
      } else {
        // Default "sơn tường màu ..." updates BOTH exterior mainWall & interiorWallColor so user sees instant result in every view!
        paintPatch.mainWall = hex;
        patch.paint = paintPatch;
        patch.interiorWallColor = hex;
        changes.push(`Đổi màu sơn tường chính & trong nhà sang ${colorName}`);
      }
    }
  }

  // TV mount replacement ("thay tivi bằng tivi dán tường / treo tường")
  if (/(tivi|tv).*(dán\s*tường|treo\s*tường|áp\s*tường)/.test(text)) {
    patch.interior = { ...(patch.interior || {}), tvMount: 'wall' };
    changes.push('Đổi Tivi sang dạng treo / dán tường');
  } else if (/(tivi|tv).*(đặt\s*kệ|chân\s*đứng|để\s*bàn)/.test(text)) {
    patch.interior = { ...(patch.interior || {}), tvMount: 'stand' };
    changes.push('Đổi Tivi sang đặt kệ đứng');
  }

  // Local furnitureActions shortcuts ("thêm bồn tắm vào nhà vệ sinh", "thêm máy giặt")
  const localFurnitureActions: NonNullable<HouseConfigPatch['furnitureActions']> = [...(patch.furnitureActions || [])];
  if (/(thêm|lắp|đặt|có)\s+.*bồn\s*tắm/.test(text)) {
    localFurnitureActions.push({
      action: 'add',
      kind: 'bathtub',
      floor: targetFloorNum || 1,
      roomMatch: 'wc',
      wallSide: 'back',
      label: 'Bồn tắm nằm',
    });
    changes.push(`Thêm bồn tắm nằm vào WC Tầng ${targetFloorNum || 1}`);
  }
  if (/(thêm|lắp|đặt)\s+.*máy\s*giặt/.test(text)) {
    localFurnitureActions.push({
      action: 'add',
      kind: 'washing-machine',
      floor: targetFloorNum || current.floors,
      roomMatch: 'giặt',
      wallSide: 'left',
      label: 'Máy giặt',
    });
    changes.push(`Thêm máy giặt vào Tầng ${targetFloorNum || current.floors}`);
  }
  if (localFurnitureActions.length > 0) {
    patch.furnitureActions = localFurnitureActions;
  }

  // Rooftop garden
  if (text.includes('vườn sân thượng') || text.includes('cây sân thượng')) {
    patch.hasRooftopGarden = true;
    changes.push('Thêm vườn cây sân thượng');
  }

  // Lighting
  if (text.includes('buổi tối') || text.includes('ban đêm') || text.includes('bật đèn')) {
    patch.lighting = 'night';
    changes.push('Chế độ ánh sáng buổi tối (bật đèn mặt tiền)');
  } else if (text.includes('hoàng hôn') || text.includes('buổi chiều') || text.includes('nắng chiều')) {
    patch.lighting = 'sunset';
    changes.push('Ánh sáng hoàng hôn');
  } else if (text.includes('ban ngày') || text.includes('buổi sáng')) {
    patch.lighting = 'day';
    changes.push('Ánh sáng ban ngày');
  }

  // Paint colors
  const matchedSwatch = findSwatchByKeyword(text);
  if (matchedSwatch) {
    let targetZone: PaintZone = 'mainWall';
    if (text.includes('mái')) targetZone = 'roof';
    else if (text.includes('cổng') || text.includes('hàng rào')) targetZone = 'gate';
    else if (text.includes('nhấn') || text.includes('cột')) targetZone = 'accentWall';
    else if (text.includes('viền') || text.includes('phào')) targetZone = 'trim';

    patch.paint = { [targetZone]: matchedSwatch };
    changes.push(`Sơn ${targetZone === 'mainWall' ? 'tường chính' : targetZone === 'roof' ? 'mái' : targetZone === 'gate' ? 'cổng' : targetZone === 'accentWall' ? 'tường nhấn' : 'viền'} màu ${matchedSwatch.name} (${matchedSwatch.brand} ${matchedSwatch.code})`);
  }

  // Feng shui / general paint advice
  if (text.includes('mệnh mộc') || text.includes('mệnh hỏa')) {
    const green = PAINT_SWATCHES.find((s) => s.id === 'jt-sage-green')!;
    const cream = PAINT_SWATCHES.find((s) => s.id === 'dl-warm-cream')!;
    patch.paint = { mainWall: cream, accentWall: green };
    changes.push('Phối màu hợp mệnh: Kem ấm + Xanh xô thơm');
  } else if (text.includes('mệnh kim') || text.includes('mệnh thủy')) {
    const white = PAINT_SWATCHES.find((s) => s.id === 'dl-white-lily')!;
    const blue = PAINT_SWATCHES.find((s) => s.id === 'jt-nordic-blue')!;
    patch.paint = { mainWall: white, accentWall: blue };
    changes.push('Phối màu hợp mệnh: Trắng sứ + Xanh Bắc Âu');
  } else if (text.includes('mệnh thổ')) {
    const sand = PAINT_SWATCHES.find((s) => s.id === 'dl-sandstone')!;
    const brown = PAINT_SWATCHES.find((s) => s.id === 'np-espresso')!;
    patch.paint = { mainWall: sand, accentWall: brown };
    changes.push('Phối màu hợp mệnh: Vàng cát + Nâu cà phê');
  }

  const reply =
    changes.length > 0
      ? `Mình đã cập nhật mô hình 3D theo yêu cầu của bạn (${changes.join(', ')}). Bạn có thể xoay mô hình để kiểm tra hoặc bấm "Cập nhật ảnh ghép" để xem trên khu đất thật nhé!`
      : `Mình đã ghi nhận ý tưởng "${message}". Ở chế độ cơ bản, bạn có thể thử các lệnh cụ thể như: "đổi sang mái Nhật", "tăng lên 3 tầng", "sơn tường màu kem ấm", "phối màu hợp mệnh Mộc", "nới hành lang lên 1,2m", hoặc "bật đèn buổi tối" để Ngôi Nhà Số AI cập nhật ngay trên 3D!`;

  return { reply, patch, appliedChanges: changes, usedRealAI: false };
}

/**
 * Deep architectural analysis of the Step 1 initial prompt + land specifications.
 * Uses Gemini 2.5 Flash when API key is provided to design a cohesive concept brief + exact 3D config patch.
 */
export async function analyzeInitialDesignPrompt(
  config: HouseConfig,
  landPhotoUrl?: string | null,
  apiKey = ENV_API_KEY
): Promise<InitialDesignResult> {
  const effectiveKey = apiKey.trim() || ENV_API_KEY;
  const localParsed = parseLocalVietnameseEdit(config.userNotes || '', config);

  // Detect explicit "phòng thờ tầng 1" (or "tầng 1 ... phòng thờ") so Parametric Layout Engine v2 places Phòng thờ on Floor 1 with 0 staircase/corridor errors!
  const notesLower = (config.userNotes || '').toLowerCase();
  const wantsAltarFloor1 =
    /phòng thờ[^.,;\n]{0,18}tầng\s*1\b/.test(notesLower) ||
    /tầng\s*1[^\n]{0,90}phòng thờ/.test(notesLower);
  if (wantsAltarFloor1) {
    localParsed.patch.altarFloor = 1;
    if (!localParsed.appliedChanges.some((c) => /phòng thờ/i.test(c))) {
      localParsed.appliedChanges.push('Bố trí Phòng thờ ở Tầng 1');
    }
  }
  if (/\b(kiểu tum|tầng tum|nhà tum)\b/.test(notesLower)) {
    localParsed.patch.roofType = 'tum-terrace';
  }
  const mergedPreview: HouseConfig = {
    ...config,
    ...localParsed.patch,
    paint: config.paint,
    interior: config.interior,
  };

  const buildFallbackConcept = (): ArchitecturalConcept => ({
    title: `Biệt thự / Nhà phố ${STYLE_LABELS[mergedPreview.style]} ${mergedPreview.floors} tầng`,
    tagline: `Thiết kế tối ưu cho khu đất ${mergedPreview.landWidth}m × ${mergedPreview.landDepth}m với ${mergedPreview.bedrooms} phòng ngủ, ${mergedPreview.bathrooms} WC và không gian mở đón sáng tự nhiên.`,
    highlights: [
      `Kiến trúc ${STYLE_LABELS[mergedPreview.style]} kết hợp ${ROOF_LABELS[mergedPreview.roofType]} thanh thoát`,
      `Phòng khách liên thông bếp & cầu thang giúp không gian rộng thoáng`,
      mergedPreview.hasGarage || mergedPreview.hasCar
        ? `Bố trí sân trước ${mergedPreview.frontSetback}m kèm khu vực đỗ ô tô có mái che`
        : `Sân trước ${mergedPreview.frontSetback}m đệm cây xanh giảm bụi và nắng gắt`,
    ],
    colorStory: `Tông chủ đạo ${config.paint.mainWall.name} kết hợp điểm nhấn ${config.paint.accentWall.name}, hài hòa ánh sáng tự nhiên.`,
    usedRealAI: false,
  });

  const resolvedLandDataUrl = await ensureImageDataUrl(landPhotoUrl);
  const photoMatch = resolvedLandDataUrl?.startsWith('data:image/')
    ? resolvedLandDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
    : null;
  const hasPhoto = Boolean(photoMatch);

  const prompt = `${CONSTRUCTION_SCOPE_POLICY_BLOCK}Bạn là Kiến trúc sư trưởng (Lead Architect) tại Việt Nam.
Khách hàng vừa gửi ${hasPhoto ? 'ẢNH CHỤP THỰC TẾ KHU ĐẤT kèm ' : ''}thông số khu đất và mong muốn ban đầu cho ngôi nhà mơ ước của họ:
- Khu đất: Mặt tiền ${config.landWidth}m × Chiều sâu ${config.landDepth}m (sân trước dự kiến ${config.frontSetback}m)
- Số tầng dự kiến: ${config.floors} tầng | Phòng ngủ: ${config.bedrooms} | Nhà vệ sinh: ${config.bathrooms}
- Phong cách chọn sơ bộ: ${STYLE_LABELS[config.style]} | Kiểu mái: ${ROOF_LABELS[config.roofType]}
- Ghi chú chi tiết của chủ nhà: "${config.userNotes || 'Thiết kế đẹp, hiện đại, thoáng sáng'}"

${
  hasPhoto
    ? `NHIỆM VỤ PHÂN TÍCH HIỆN TRẠNG ẢNH ĐẤT THẬT (RẤT QUAN TRỌNG):
Hãy quan sát kỹ bức ảnh khu đất đính kèm:
1. Nếu thấy 2 bên trái/phải ĐÃ CÓ NHÀ HÀNG XÓM XÂY KÍN ÁP SÁT (đất nhà ống phố):
   - Kết luận siteType: "Nhà ống kẹp giữa 2 nhà phố"
   - BẮT BUỘC đặt patch.sideWindowCount = 0 (tuyệt đối KHÔNG mở cửa sổ hông đâm sang tường nhà hàng xóm!), patch.houseShape = "rectangle", patch.frontSetback = 1.5 (xây sát mặt tiền ngang bằng nhà hàng xóm, không chừa sân quá sâu), patch.windowStyle = "large", patch.frontExtraWindows = true, patch.hasBalcony = true.
   - Nếu chủ nhà không bắt buộc mái Nhật/Thái thì ưu tiên patch.roofType = "flat" (mái bằng hiện đại xây kín hết bề ngang đất áp sát 2 nhà bên cạnh).
   - Đề xuất số tầng hài hòa với nhà hàng xóm (VD 3-4 tầng nếu hai bên là nhà 3-4 tầng, trừ khi chủ nhà yêu cầu rõ số tầng khác).
2. Nếu thấy ĐẤT LÔ GÓC (2 mặt tiền thoáng):
   - Kết luận siteType: "Lô góc 2 mặt tiền", đặt patch.sideWindowCount = 2.
3. Nếu thấy ĐẤT RỘNG THOÁNG 3-4 MẶT / ĐẤT VƯỜN (không bị nhà kẹp sát 2 bên):
   - Kết luận siteType: "Đất rộng thoáng 3-4 mặt (Biệt thự / Nhà vườn)"
   - Đặt patch.sideWindowCount = 2 hoặc 3, có thể chọn patch.houseShape = "l-shape" (nếu đất rộng ≥ 7m hoặc chủ nhà muốn nhà chữ L/sân vườn) hoặc "rectangle", patch.hasGarden = true.
`
    : `LƯU Ý QUAN TRỌNG: Chủ nhà CHƯA tải ảnh khu đất thật lên — hãy thiết kế hoàn toàn theo kích thước mảnh đất (${config.landWidth}m × ${config.landDepth}m) và mô tả tiếng Việt của chủ nhà.
- KHÔNG tự suy diễn là "nhà ống kẹp giữa 2 nhà phố" nếu mặt tiền ≥ 7m hoặc chủ nhà mô tả biệt thự / nhà vườn / lô góc.
- Nếu mặt tiền ≤ 6m hoặc chủ nhà ghi rõ nhà phố/nhà ống: đặt sideWindowCount = 0. Nếu mặt tiền ≥ 7m hoặc biệt thự/nhà vườn: đặt sideWindowCount = 2 hoặc 3 để đón sáng tự nhiên.
`
}
Hãy phân tích sâu hiện trạng đất + mong muốn của chủ nhà và thiết kế một PHƯƠNG ÁN KIẾN TRÚC THẬT ẤN TƯỢNG (MAKE-WOW), đầy đủ công năng từng tầng ngay lần đầu tiên!
Trả về DUY NHẤT một JSON object hợp lệ (không markdown):
{
  "concept": {
    "title": "Tên phương án kiến trúc ấn tượng, chuyên nghiệp (VD: Nhà Phố Hiện Đại 3 Tầng Có Thang Máy & Sân Phơi hoặc Biệt Thự Chữ L Mái Nhật)",
    "tagline": "1 câu mô tả tinh thần kiến trúc thật cuốn hút (tối đa 28 từ)",
    "highlights": [
      "Điểm nhấn kiến trúc 1 ngắn gọn",
      "Điểm nhấn công năng 2 ngắn gọn",
      "Điểm nhấn ánh sáng/cảnh quan 3 ngắn gọn"
    ],
    "colorStory": "Giải thích ngắn gọn lý do chọn bảng màu sơn phù hợp phong cách này",
    "siteAnalysis": {
      "siteType": "Nhà ống kẹp giữa 2 nhà phố | Lô góc 2 mặt tiền | Đất rộng thoáng 3-4 mặt",
      "neighborNotes": "1 câu nhận xét cụ thể về hiện trạng khu đất/nhà hàng xóm trong ảnh và giải pháp kiến trúc đã áp dụng"
    }
  },
  "appliedChanges": ["Danh sách ngắn các yếu tố nổi bật đã thiết kế theo ảnh đất & yêu cầu (tối đa 5 mục)"],
  "patch": {
    // ĐẶC BIỆT QUAN TRỌNG — HÃY CHỦ ĐỘNG THIẾT KẾ MẶT BẰNG PHÒNG TỪNG TẦNG BẰNG "roomActions" (set_floor_rooms) ĐỂ MẶT CẮT 3D HIỂN THỊ CHUẨN, HỢP LÝ & ĐÚNG YÊU CẦU NHẤT!
    // Danh sách 19 loại phòng hỗ trợ:
    // "living" (Phòng khách + TV), "kitchen" (Bếp & Phòng ăn), "bedroom" (Phòng ngủ), "bathroom" (WC),
    // "altar" (Phòng thờ), "study" (Phòng đọc sách/làm việc), "gym" (Phòng Gym/Yoga/Thể thao), "storage" (Phòng kho),
    // "laundry" (Phòng giặt/Sân phơi), "balcony" (Ban công/Lô gia), "dressing" (Phòng thay đồ Walk-in),
    // "entertainment" (Phòng giải trí/Karaoke), "kids" (Phòng trẻ em giường tầng),
    // "garage-room" (Gara ô tô trong nhà), "skylight" (Giếng trời tiểu cảnh), "tea-room" (Phòng trà/Sinh hoạt chung),
    // "hallway" (Hành lang / Sảnh chung), "pool" (Bể bơi trong nhà / trên tầng), "wooden-pavilion" (Nhà sàn bằng gỗ / Chòi gỗ truyền thống).
    // QUY TẮC BỐ TRÍ PHÒNG ĐẸP & THỰC TẾ:
    // - Phần tử ĐẦU TIÊN (index 0) luôn nằm ở MẶT TIỀN phía cửa chính; phần tử cuối ở phía sau.
    // - Nếu chủ nhà yêu cầu WC khép kín BÊN TRONG / SÁT CẠNH phòng ngủ (VD: "đưa phòng vệ sinh vào cạnh/trong phòng ngủ Master", "WC khép kín trong Master"):
    //   Hãy gắn "ensuiteParentMatch": "Master" vào object phòng bathroom trong set_floor_rooms, HOẶC dùng action { "action": "attach_ensuite", "floor": 2, "wcMatch": "WC Master", "parentMatch": "Master" } để 3D cắt WC khép kín ngay cạnh/trong phòng ngủ đó!
    // - QUAN TRỌNG: NẾU chủ nhà chỉ định RÕ công năng từng tầng (VD: "Tầng 1 gara; Tầng 2 bể bơi + phòng tập; Tầng 3: 3PN; Tầng 4: Khách + bếp; Tầng 5: gian thờ + nhà sàn gỗ") -> PHẢI TUÂN THỦ TUYỆT ĐỐI 100% đúng tầng chủ nhà ghi (KHÔNG tự kéo phòng khách xuống tầng 1, KHÔNG đặt hasPool=true sân trước khi bể bơi nằm ở tầng 2, KHÔNG ép frontSetback=4.5 khi chủ nhà ghi "làm hết đất"!).
    // - Chỉ khi chủ nhà KHÔNG phân tầng chi tiết mới áp dụng bố cục chuẩn (Tầng 1 Khách → Bếp → WC; tầng trên Phòng ngủ + WC + Phòng thờ tầng cao nhất).
    // - Đảm bảo tổng số phòng ngủ & WC khớp chính xác yêu cầu chủ nhà, không bỏ sót bất kỳ mong muốn nào trong userNotes!
    // Ví dụ roomActions:
    // "roomActions": [
    //   { "action": "set_floor_rooms", "floor": 1, "rooms": [
    //     { "type": "living", "label": "Phòng khách", "weight": 1.3 },
    //     { "type": "kitchen", "label": "Bếp & Phòng ăn", "weight": 1.1 },
    //     { "type": "bathroom", "label": "WC 1", "weight": 0.9 }
    //   ]},
    //   { "action": "set_floor_rooms", "floor": 2, "rooms": [
    //     { "type": "bedroom", "label": "Phòng ngủ Master", "weight": 1.3 },
    //     { "type": "bedroom", "label": "Phòng ngủ 2", "weight": 1.0 },
    //     { "type": "bathroom", "label": "WC 2", "weight": 0.9 }
    //   ]}
    // ],
    // Các trường kiến trúc khác:
    // floors (1-5), hasBasement (boolean), hasMezzanine (boolean), hasElevator (boolean), altarFloor (1 nếu chủ nhà yêu cầu "phòng thờ tầng 1"),
    // bedrooms (1-8), bathrooms (1-6), frontSetback (0-8, đặt 0 nếu "làm hết đất / sát mặt tiền"), rearSetback (0-5, đặt 0 nếu "làm hết đất" hoặc "2 mặt tiền trước sau"), dualFrontFacade (boolean — true nếu "2 mặt tiền trước sau"),
    // houseShape ("rectangle"|"l-shape"),
    // style ("modern"|"japanese"|"neoclassical"|"tropical"),
    // facadeStyle ("modern-box"|"tropical-curved"|"arch-classic"|"breeze-block" — chọn "tropical-curved" nếu chủ nhà muốn nhà nhiệt đới bo cong/ô thoáng/giàn lam, "arch-classic" nếu muốn vòm cong Địa Trung Hải/tân cổ điển, "breeze-block" nếu muốn gạch bông gió, mặc định "modern-box"),
    // roofType ("flat"|"japanese"|"thai"|"half-terrace"|"tum-terrace"),
    // tumStyle (chỉ điền khi roofType === "tum-terrace", chọn đúng mã từ danh sách Tum DB: "rear-open"|"open-stairbox"|"pergola-garden"|"japanese-tum"|"center-split"|"corner-l"|...),
    // hasBalcony (boolean), hasWoodSlats (boolean), hasGate (boolean), hasGarden (boolean),
    // hasGarage (boolean), hasCar (boolean), hasPool (boolean), hasRooftopGarden (boolean), hasSolarPanels (boolean — lắp tấm pin năng lượng mặt trời trên mái),
    // openPlanLiving (boolean, nên đặt true để phòng khách - bếp thông thoáng hiện đại),
    // layoutPattern ("mid-stair"|"rear-stair"|"side-villa" — chọn "mid-stair" cho nhà phố/nhà ống tiêu chuẩn để cầu thang gọn giữa nhà chia 2 phòng trước-sau rộng hết mặt tiền; chọn "rear-stair" nếu chủ nhà muốn Tầng 1 thông suốt làm cửa hàng/kinh doanh/shophouse hoặc cầu thang cuối nhà; chọn "side-villa" cho biệt thự mặt tiền >= 7.8m),
    // stairPosition ("left"|"center"|"right"),
    // stairMaterial ("concrete"|"wood"|"stone"|"glass"|"steel" — mặc định ưu tiên "concrete" cầu thang bê tông đúc sẵn áp tường trừ khi chủ nhà chọn loại khác),
    // stairRailing ("glass"|"wood"|"metal"|"none"),
    // floorOverrides: { "2": { frontDelta: 1.2, backDelta: 0, leftDelta: 0, rightDelta: 0 } },
    // furnitureActions: [{ action: "add", kind: "<mã kind từ DANH SÁCH VẬT PHẨM ADMIN bên dưới>", floor: 2, roomMatch: "bể bơi", label: "..." }] — dùng khi chủ nhà nêu rõ vật phẩm cụ thể từ Catalog (VD: bể bơi vách kính tràn viền "pool-glass-infinity", bể sục jacuzzi "pool-jacuzzi-spa", nhà sàn gỗ "wooden-pavilion-unit", bồn tắm nằm "bathtub"...). LƯU Ý: KHÔNG thêm kind "elevator" vào furnitureActions khi đã đặt hasElevator: true (tránh trùng 2 thang máy!).
    // windowStyle ("large"|"classic"|"minimal"), sideWindowCount (0-4, BẮT BUỘC = 0 nếu kẹp giữa 2 nhà!), frontExtraWindows (boolean),
    // interiorWallColor ("#F7F4EC" hoặc tông sáng ấm),
    // paint: { mainWall?: "#HEX", accentWall?: "#HEX", trim?: "#HEX", roof?: "#HEX", gate?: "#HEX" }
    // LƯU Ý MÀU SƠN: Ưu tiên tông SÁNG SỦA, ẤM ÁP chuẩn gu chủ nhà Việt Nam (trắng sứ #F4F3EE, kem ấm #EFE6D5, vàng cát #DDD0B8, phào trắng #F7F7F5, mái xanh đá #546873 hoặc đỏ ngói #8C3B2B, cổng nâu xám sáng #8F8275). TUYỆT ĐỐI TRÁNH chọn màu đen xì (#1E2A38, #2B2D42, #111111...) cho mái/cổng trừ khi chủ nhà yêu cầu rõ màu đen!
  }
}`;

  const dynamicRoofTumBlock = await buildDynamicRoofTumPromptBlock();
  const fullPrompt = dynamicRoofTumBlock ? `${prompt}\n${dynamicRoofTumBlock}` : prompt;

  const reqParts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [{ text: fullPrompt }];
  if (photoMatch) {
    reqParts.push({ inlineData: { mimeType: photoMatch[1], data: photoMatch[2] } });
  }

  const mergeInitialPatches = (aiPatch: HouseConfigPatch | undefined): HouseConfigPatch => {
    const gp = aiPatch || {};
    const mergedFloorOverrides =
      localParsed.patch.floorOverrides || gp.floorOverrides
        ? {
            ...(gp.floorOverrides || {}),
            ...(localParsed.patch.floorOverrides || {}),
          }
        : undefined;
    const rawCombined: HouseConfigPatch = {
      ...localParsed.patch,
      ...gp,
      ...(mergedFloorOverrides ? { floorOverrides: mergedFloorOverrides } : {}),
      // Hard-lock explicit deterministic structural requirements from user's prompt so AI cannot revert them!
      ...(localParsed.patch.dualFrontFacade ? { dualFrontFacade: true } : {}),
      ...(localParsed.patch.frontSetback === 0 ? { frontSetback: 0, hasGate: false } : {}),
      ...(localParsed.patch.rearSetback === 0 ? { rearSetback: 0 } : {}),
      ...(localParsed.patch.hasElevator ? { hasElevator: true } : {}),
      ...(localParsed.patch.hasPool === false ? { hasPool: false } : {}),
      ...(localParsed.patch.hasGarage === false && localParsed.patch.frontSetback === 0
        ? { hasGarage: false, hasCar: false }
        : {}),
      // When user explicitly wrote a multi-floor program ("Tầng 1: ...; Tầng 2: ...; Tầng 3: ..."),
      // ALWAYS lock deterministic per-floor roomActions so AI cannot replace Floor 1 Garage with Living or drop Pool / Wooden Pavilion!
      ...(localParsed.patch.roomActions &&
      localParsed.patch.roomActions.filter((a) => a.action === 'set_floor_rooms').length >= 2
        ? { roomActions: localParsed.patch.roomActions }
        : {}),
    };
    return applyHardNegationsToPatch(config.userNotes || '', rawCombined);
  };

  // 1. Ưu tiên gọi Backend Python (ai-house-api: Muse AI + Gemini server-side + lưu ai_call_logs vào PostgreSQL)
  const backendRes = await callBackendAIAnalyze({
    prompt: fullPrompt,
    config_json: config,
    land_photo_url: hasPhoto ? resolvedLandDataUrl : null,
    design_id: getSavedServerDesignId(),
  });
  if (backendRes) {
    if (backendRes.ok && backendRes.parsed_json) {
      const parsed = backendRes.parsed_json as {
        patch?: HouseConfigPatch;
        appliedChanges?: string[];
        concept?: {
          title?: string;
          tagline?: string;
          highlights?: string[];
          colorStory?: string;
          siteAnalysis?: { siteType?: string; neighborNotes?: string };
        };
      };
      return {
        patch: mergeInitialPatches(parsed.patch),
        appliedChanges:
          Array.isArray(parsed.appliedChanges) && parsed.appliedChanges.length > 0
            ? parsed.appliedChanges
            : localParsed.appliedChanges,
        concept: {
          title: parsed.concept?.title || buildFallbackConcept().title,
          tagline: parsed.concept?.tagline || buildFallbackConcept().tagline,
          highlights: Array.isArray(parsed.concept?.highlights)
            ? parsed.concept.highlights.slice(0, 3)
            : buildFallbackConcept().highlights,
          colorStory: parsed.concept?.colorStory || buildFallbackConcept().colorStory,
          siteAnalysis: parsed.concept?.siteAnalysis?.siteType
            ? {
                siteType: String(parsed.concept.siteAnalysis.siteType),
                neighborNotes: String(parsed.concept.siteAnalysis.neighborNotes || ''),
              }
            : undefined,
          usedRealAI: true,
        },
      };
    }
    if (backendRes.quota_exceeded) {
      return {
        patch: {},
        appliedChanges: [],
        concept: buildFallbackConcept(),
        errorNotice:
          backendRes.error_notice ||
          'Bạn đã hết hạn mức gọi AI Ngôi Nhà Số hôm nay. Bạn vẫn có thể thực hiện yêu cầu thủ công trực tiếp trên bản thiết kế, liên hệ Admin để nâng cấp hoặc chờ sang ngày hôm sau.',
      };
    }
    return {
      patch: localParsed.patch,
      appliedChanges: localParsed.appliedChanges,
      concept: buildFallbackConcept(),
      errorNotice:
        backendRes.error_notice ||
        'Chưa thể kết nối tới dịch vụ AI lúc này — hệ thống tạm dựng phương án theo thông số cơ bản.',
    };
  }

  if (!effectiveKey) {
    await new Promise((r) => setTimeout(r, 450));
    return {
      patch: localParsed.patch,
      appliedChanges: localParsed.appliedChanges,
      concept: buildFallbackConcept(),
    };
  }

  try {
    // Use configured planner model (default gemini-2.5-pro) with Multimodal Vision + fallback to chat model
    let res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(PLANNER_MODEL)}:generateContent?key=${encodeURIComponent(effectiveKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: reqParts }],
          generationConfig: {
            temperature: 0.45,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!res.ok && PLANNER_MODEL !== CHAT_MODEL) {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(CHAT_MODEL)}:generateContent?key=${encodeURIComponent(effectiveKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: reqParts }],
            generationConfig: {
              temperature: 0.45,
              responseMimeType: 'application/json',
            },
          }),
        }
      );
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      reportAIServerLog({
        stage: 'step1-analyze',
        model: PLANNER_MODEL,
        status: res.status,
        message: `Gemini API HTTP ${res.status}`,
        detail: errBody,
      });
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const rawText: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    const parsed = parseStrictJsonFromText<{
      patch?: HouseConfigPatch;
      appliedChanges?: string[];
      concept?: {
        title?: string;
        tagline?: string;
        highlights?: string[];
        colorStory?: string;
        siteAnalysis?: { siteType?: string; neighborNotes?: string };
      };
    }>(rawText);

    const combinedPatch = mergeInitialPatches(parsed.patch);

    return {
      patch: combinedPatch,
      appliedChanges:
        Array.isArray(parsed.appliedChanges) && parsed.appliedChanges.length > 0
          ? parsed.appliedChanges
          : localParsed.appliedChanges,
      concept: {
        title: parsed.concept?.title || buildFallbackConcept().title,
        tagline: parsed.concept?.tagline || buildFallbackConcept().tagline,
        highlights: Array.isArray(parsed.concept?.highlights)
          ? parsed.concept.highlights.slice(0, 3)
          : buildFallbackConcept().highlights,
        colorStory: parsed.concept?.colorStory || buildFallbackConcept().colorStory,
        siteAnalysis: parsed.concept?.siteAnalysis?.siteType
          ? {
              siteType: String(parsed.concept.siteAnalysis.siteType),
              neighborNotes: String(parsed.concept.siteAnalysis.neighborNotes || ''),
            }
          : undefined,
        usedRealAI: true,
      },
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    reportAIServerLog({
      stage: 'step1-analyze',
      model: PLANNER_MODEL,
      message: 'Initial prompt AI analysis failed; falling back to local parser',
      detail: errMsg,
    });
    return {
      patch: localParsed.patch,
      appliedChanges: localParsed.appliedChanges,
      concept: buildFallbackConcept(),
      errorNotice: 'Chưa thể kết nối tới dịch vụ AI lúc này — hệ thống tạm dựng phương án theo thông số cơ bản.',
    };
  }
}

/**
 * Chat with Gemini AI (or local Demo fallback) to advise and patch HouseConfig JSON
 */
export async function chatAndPatchHouse(
  userMessage: string,
  currentConfig: HouseConfig,
  apiKey = ENV_API_KEY
): Promise<AIResponse> {
  // Fast off-topic guardrail before calling AI (mirroring LMS-ICI domain policy)
  if (OFF_TOPIC_REGEX.test(userMessage) && !HOUSE_TOPIC_REGEX.test(userMessage)) {
    return {
      reply:
        'Xin lỗi anh/chị, Trợ lý Kiến trúc AI của Ngôi Nhà Số chỉ hỗ trợ các chủ đề về thiết kế nhà, bố trí mặt bằng, kiến trúc, nội thất, phối màu sơn và xây dựng. Anh/chị cần điều chỉnh phòng, đổi kiểu mái hay phối màu sơn cho ngôi nhà của mình cứ nhắn em nhé!',
      patch: {},
      appliedChanges: [],
      usedRealAI: false,
    };
  }

  const effectiveKey = apiKey.trim() || ENV_API_KEY;
  const currentLayouts = computeBuildingLayout(currentConfig);
  const systemPrompt = `${CONSTRUCTION_SCOPE_POLICY_BLOCK}Bạn là Kiến trúc sư & Chuyên gia phối màu sơn AI tại Việt Nam.
Người dùng đang thiết kế ngôi nhà trên mảnh đất ${currentConfig.landWidth}m x ${currentConfig.landDepth}m.
Cấu hình hiện tại & Danh sách phòng thực tế từng tầng (JSON):
${JSON.stringify({
  landWidth: currentConfig.landWidth,
  landDepth: currentConfig.landDepth,
  frontSetback: currentConfig.frontSetback,
  floors: currentConfig.floors,
  bedrooms: currentConfig.bedrooms,
  bathrooms: currentConfig.bathrooms,
  style: currentConfig.style,
  roofType: currentConfig.roofType,
  hasBalcony: currentConfig.hasBalcony,
  hasWoodSlats: currentConfig.hasWoodSlats,
  hasGate: currentConfig.hasGate,
  hasGarden: currentConfig.hasGarden,
  hasGarage: currentConfig.hasGarage,
  hasCar: currentConfig.hasCar,
  hasPool: currentConfig.hasPool,
  hasRooftopGarden: currentConfig.hasRooftopGarden,
  interiorWallColor: currentConfig.interiorWallColor,
  openPlanLiving: currentConfig.openPlanLiving,
  layoutPattern: currentConfig.layoutPattern || (currentConfig.landWidth >= 7.8 ? 'side-villa' : 'mid-stair'),
  stairPosition: currentConfig.stairPosition,
  stairMaterial: currentConfig.stairMaterial,
  stairRailing: currentConfig.stairRailing,
  windowStyle: currentConfig.windowStyle,
  sideWindowCount: currentConfig.sideWindowCount,
  frontExtraWindows: currentConfig.frontExtraWindows,
  lighting: currentConfig.lighting,
  floorsLayout: currentLayouts.map((fl) => ({
    floor: fl.floor,
    areaM2: fl.totalAreaM2,
    rooms: fl.rooms.map((r) => ({ label: r.label, type: r.type, size: `${r.width}x${r.depth}m (${r.areaM2}m2)` })),
  })),
  paint: {
    mainWall: currentConfig.paint.mainWall.hex,
    accentWall: currentConfig.paint.accentWall.hex,
    trim: currentConfig.paint.trim.hex,
    roof: currentConfig.paint.roof.hex,
    gate: currentConfig.paint.gate.hex,
  },
})}

QUAN TRỌNG:
- Bạn PHẢI cập nhật các trường tương ứng trong "patch" để mô hình 2D & 3D thay đổi thật sự!
- Nếu người dùng muốn THÊM / XÓA / ĐỔI TÊN / MỞ RỘNG / ĐỔI VỊ TRÍ / SẮP XẾP LẠI thứ tự các phòng trên một tầng (VD: "để phòng thờ trước mặt từ cửa vào, phòng ăn lùi lại", "tầng 1 chưa có bếp", "thêm phòng đọc sách tầng 3", "đổi vị trí phòng khách và bếp") -> PHẢI dùng mảng "roomActions" trong patch!
  LƯU Ý QUAN TRỌNG VỀ THỨ TỰ PHÒNG: Trong mảng rooms của mỗi tầng, phần tử ĐẦU TIÊN (index 0) luôn nằm ở PHÍA TRƯỚC MẶT TỪ CỬA CHÍNH ĐI VÀO, các phần tử tiếp theo đi dần về phía sau.
  Các kiểu phòng hỗ trợ (19 loại): "living" (Phòng khách + TV), "kitchen" (Bếp + Bàn ăn), "bedroom" (Phòng ngủ), "bathroom" (WC), "altar" (Phòng thờ), "study" (Phòng đọc sách/làm việc), "gym" (Phòng Gym/Yoga/Thể thao), "storage" (Phòng kho), "laundry" (Phòng giặt/Sân phơi), "balcony" (Ban công/Lô gia mở), "dressing" (Phòng thay đồ Walk-in), "entertainment" (Phòng giải trí/Karaoke/Rạp phim), "kids" (Phòng trẻ em có giường tầng), "garage-room" (Gara ô tô trong nhà), "skylight" (Giếng trời tiểu cảnh thông tầng), "tea-room" (Phòng trà/Sinh hoạt chung), "hallway" (Hành lang / Sảnh giao thông chung), "pool" (Bể bơi trong nhà / trên tầng), "wooden-pavilion" (Nhà sàn bằng gỗ / Chòi gỗ truyền thống).
  NẾU người dùng đòi 1 phòng đặc biệt chưa có tên sẵn (VD: "phòng thu âm", "phòng trưng bày rượu", "phòng nuôi mèo"), HÃY TỰ THÊM qua roomActions dùng type gần nhất ("study" | "entertainment" | "storage") và giữ nguyên label tiếng Việt đúng yêu cầu!
  Ví dụ roomActions:
  [
    { "action": "set_floor_rooms", "floor": 1, "rooms": [
      { "type": "altar", "label": "Phòng thờ", "weight": 0.9 },
      { "type": "living", "label": "Phòng khách (có Tivi)", "weight": 1.2 },
      { "type": "kitchen", "label": "Bếp & Phòng ăn", "weight": 1.0 },
      { "type": "bathroom", "label": "WC 1", "weight": 1.0 }
    ]},
    { "action": "swap", "floor": 1, "labelA": "Phòng ăn", "labelB": "Phòng thờ" },
    { "action": "attach_ensuite", "floor": 2, "wcMatch": "WC Master", "parentMatch": "Master" },
    { "action": "add", "floor": 3, "type": "study", "label": "Phòng đọc sách", "weight": 1.0 },
    { "action": "add", "floor": 1.5, "type": "bedroom", "label": "Phòng ngủ tầng lửng", "weight": 1.0 },
    { "action": "remove", "floor": 2, "labelMatch": "Phòng ngủ 2" }
  ]
  LƯU Ý WC KHÉP KÍN: Khi người dùng yêu cầu "đưa phòng vệ sinh / WC vào trong / cạnh phòng ngủ Master" hoặc "WC khép kín trong phòng ngủ", BẮT BUỘC gắn thêm "ensuiteParentMatch": "Master" vào object phòng bathroom trong set_floor_rooms, HOẶC thêm action { "action": "attach_ensuite", "floor": 2, "wcMatch": "WC", "parentMatch": "Master" } để engine 3D cắt WC khép kín ngay cạnh/trong phòng ngủ đó!
  LƯU Ý TẦNG LỬNG: Khi người dùng yêu cầu thêm/xóa/sửa phòng hoặc đặt đồ lên "tầng lửng / gác lửng", BẮT BUỘC dùng "floor": 1.5 (và đặt hasMezzanine: true nếu chưa có tầng lửng)!
- Nếu người dùng muốn THÊM / ĐẶT / TREO / BỎ / XÓA ĐỒ NỘI THẤT vào một phòng hoặc tầng cụ thể (VD: "thêm tivi vào tầng 1 ở phòng ăn, tivi treo tường", "đặt máy giặt và giàn phơi trên sân thượng tầng 3", "thêm giường và bàn làm việc lên tầng lửng", "xóa bồn tắm tầng 1") -> PHẢI dùng mảng "furnitureActions" trong patch và chọn đúng mã "kind" từ DANH SÁCH ĐỒ NỘI THẤT TỪ CƠ SỞ DỮ LIỆU ADMIN đính kèm bên dưới!
  Ví dụ furnitureActions:
  [
    { "action": "add", "kind": "tv-wall", "floor": 1, "roomMatch": "phòng ăn", "wallSide": "left", "label": "Tivi treo tường" },
    { "action": "add", "kind": "bed-king", "floor": 1.5, "roomMatch": "phòng ngủ", "label": "Giường ngủ" },
    { "action": "add", "kind": "washing-machine", "floor": 3, "roomMatch": "sân thượng", "label": "Máy giặt" }
  ]
- Nếu người dùng nhắc chưa thấy Tivi hoặc Bếp nấu -> dùng "set_floor_rooms" đảm bảo Tầng 1 có phòng type "living" (có Tivi) và "kitchen" (có Bếp nấu), đồng thời đặt interior: { tvOn: true, hiddenObjects: [] } để đảm bảo không bị ẩn!
- Nếu người dùng yêu cầu số phòng ngủ (VD: 5 phòng ngủ) hoặc số nhà vệ sinh (VD: 3 nhà vệ sinh / 3 WC) -> đặt bedrooms và bathrooms chính xác, đồng thời tăng floors (tối đa 5) nếu số tầng hiện tại chưa đủ chứa hết số phòng ngủ đó.
- Nếu người dùng mô tả văng tầng / đua sàn / lùi tầng (VD: "tầng 2 văng mặt trước 1.2m", "tầng 2 đua hai bên 0.8m", "tầng 3 lùi lại 3m làm sân thượng") -> PHẢI ghi vào "floorOverrides" (key là số tầng "1".."5", mỗi tầng có { frontDelta, backDelta, leftDelta, rightDelta } với số dương = văng ra, số âm = lùi vào)!
- Nếu người dùng góp ý về vách ngăn chắn lối đi, lấp đường vào cầu thang, muốn mở thông phòng khách, hoặc đổi vị trí cầu thang -> PHẢI đặt openPlanLiving và/hoặc stairPosition ("left" | "center" | "right").
- Nếu người dùng muốn đổi vật liệu cầu thang hoặc lan can cầu thang (VD: cầu thang bê tông đúc sẵn, cầu thang kính, lan can kính, cầu thang đá, cầu thang sắt, lan can gỗ) -> PHẢI đặt stairMaterial ("concrete"|"wood"|"stone"|"glass"|"steel") và stairRailing ("glass"|"wood"|"metal"|"none") trong patch!
- Nếu người dùng muốn thêm thang máy / thang máy gia đình / thang máy kính -> PHẢI đặt hasElevator: true trong patch!
- Nếu người dùng đòi thêm cửa sổ / cửa kính / lấy sáng -> tăng sideWindowCount (tối đa 4), đặt frontExtraWindows: true và windowStyle: "large".
- Nếu người dùng đòi thêm ô tô / chỗ để ô tô / gara -> đặt hasGarage: true, hasCar: true và nếu frontSetback < 4.5 thì tăng frontSetback: 4.5.
- Nếu người dùng đòi hồ bơi / hồ cá -> đặt hasPool: true.
- Nếu người dùng đòi sơn màu tường / ngoại thất / mái / cổng / phào chỉ (VD: "sơn tường màu kem ấm", "mái ngói đỏ", "tường nhấn xanh rêu") -> BẮT BUỘC đặt "paint": { "mainWall": "#HEX", "accentWall": "#HEX", "trim": "#HEX", "roof": "#HEX", "gate": "#HEX" } (chỉ điền vùng cần đổi) VÀ đặt "interiorWallColor": "#HEX" nếu sơn tường trong nhà hoặc sơn toàn bộ tường!
- Nếu người dùng muốn thay tivi sang tivi treo/dán tường -> đặt "interior": { "tvMount": "wall" } (hoặc "stand" nếu đặt kệ).
- Nếu người dùng muốn thêm bồn tắm vào WC / nhà vệ sinh -> thêm { "action": "add", "kind": "bathtub", "floor": <tầng>, "roomMatch": "wc", "label": "Bồn tắm nằm" } vào "furnitureActions".
- Nếu người dùng muốn mái lửng / nửa mái nửa sân phơi / mái có chỗ phơi quần áo -> PHẢI đặt roofType: "half-terrace" trong patch!
- Nếu người dùng muốn tầng tum + sân thượng rộng / sân phơi rộng / trồng cây tầng thượng / tầng trên chỉ có phòng để đồ và sân phơi -> PHẢI đặt roofType: "tum-terrace" VÀ chọn đúng "tumStyle" phù hợp nhất từ danh sách Tum bên dưới (VD: nói "không mái che / mở 100%" -> tumStyle: "open-stairbox"; nói "giàn lam pergola" -> "pergola-garden"; nói "tum mái Nhật" -> "japanese-tum"; nói "tum giữa" -> "center-split"; nói "tum góc L" -> "corner-l"; mặc định -> "rear-open")!
- CHỈ đặt hasMezzanine: true khi người dùng NÓI RÕ "gác lửng / tầng lửng / thông tầng" (MẶC ĐỊNH LUÔN LÀ hasMezzanine: false!). Nếu người dùng muốn xóa/bỏ gác lửng -> đặt hasMezzanine: false!
- Muốn tầng hầm / bán hầm để xe -> đặt hasBasement: true!
- Nếu người dùng muốn nới rộng / thu hẹp hành lang hoặc kích thước WC (VD: "nới hành lang từ 1,1 lên 1,2m", "hành lang 1,2m", "WC rộng 1,3m") -> PHẢI ghi vào interior: { hallwayWidth: 1.2, wcWidth: 1.3 } (hallwayWidth từ 1.0 đến 1.4m; wcWidth từ 1.0 đến 2.2m)!
- Nếu người dùng muốn đổi kiểu lan can ban công / sân thượng / sân phơi (lan can kính, lan can sắt, lan can gỗ) -> PHẢI ghi vào interior: { balconyRailingStyle: "glass" | "iron" | "wood", balconyRailingColor?: "#HEX" }!
- QUY TẮC TRUNG THỰC TUYỆT ĐỐI: CHỈ nói đã cập nhật trên 3D những gì bạn thực sự ghi vào "patch" JSON và KHÁC với cấu hình hiện tại. Nếu người dùng yêu cầu kết cấu đặc biệt chưa có trong schema (VD: "thang máy kính", "cầu thang xoắn ốc", "nhà hình tròn"), PHẢI trả về patch: {} và trả lời trung thực rằng hệ thống 3D hiện chưa hỗ trợ tính năng đó (kèm gợi ý giải pháp gần nhất).

Hãy trả về DUY NHẤT một JSON object hợp lệ (không markdown, không giải thích ngoài JSON) theo định dạng:
{
  "reply": "Câu trả lời thân thiện, ngắn gọn bằng tiếng Việt (2-3 câu)",
  "appliedChanges": ["Danh sách ngắn các thay đổi đã áp dụng"],
  "patch": {
    // Chỉ bao gồm các trường cần thay đổi:
    // floors (1-5), hasBasement (boolean), hasMezzanine (boolean), hasElevator (boolean), bedrooms (1-8), bathrooms (1-6), landWidth (3.5-18), landDepth (8-30), frontSetback (0-8), rearSetback (0-5), dualFrontFacade (boolean),
    // houseShape ("rectangle"|"l-shape"),
    // style ("modern"|"japanese"|"neoclassical"|"tropical"),
    // facadeStyle ("modern-box"|"tropical-curved"|"arch-classic"|"breeze-block"),
    // roofType ("flat"|"japanese"|"thai"|"half-terrace"|"tum-terrace"), tumStyle ("rear-open"|"open-stairbox"|"pergola-garden"|"japanese-tum"|"center-split"|"corner-l"|...), hasBalcony (boolean), hasWoodSlats (boolean),
    // hasGate (boolean), hasGarden (boolean), hasGarage (boolean), hasCar (boolean),
    // hasPool (boolean), hasRooftopGarden (boolean), hasSolarPanels (boolean), interiorWallColor ("#HEX"),
    // paint: { mainWall?: "#HEX", accentWall?: "#HEX", trim?: "#HEX", roof?: "#HEX", gate?: "#HEX" },
    // interior: { tvMount?: "wall" | "stand", ceilingStyle?: "tray-led" | "flat-gypsum" | "wood-slat" | "coffered" | "linear-magnetic" | "gold-trim-neoclassic" | "starry-sky" | "curved-wave-led", floorTile?: "marble-white" | "wood-oak" | "ceramic-cream" | "marble-grey" | "terrazzo" },
    // openPlanLiving (boolean), layoutPattern ("mid-stair"|"rear-stair"|"side-villa"), stairPosition ("left"|"center"|"right"),
    // stairMaterial ("concrete"|"wood"|"stone"|"glass"|"steel"), stairRailing ("glass"|"wood"|"metal"|"none"),
    // floorOverrides: { "2": { frontDelta: 1.2, backDelta: 0.6, leftDelta: 0, rightDelta: 0 } },
    // roomActions: [ ... ],
    // furnitureActions: [{ action: "add" | "remove", kind: "tv-wall" | "sofa-set" | "washing-machine" | ..., floor: 1, roomMatch: "phòng ăn", wallSide: "left" | "right" | "back" | "front" | "center", label: "..." }],
    // windowStyle ("large"|"classic"|"minimal"), sideWindowCount (0-4), frontExtraWindows (boolean),
    // lighting ("day"|"sunset"|"night"),
    // paint: { mainWall?: "#HEX", accentWall?: "#HEX", trim?: "#HEX", roof?: "#HEX", gate?: "#HEX" }
  }
}`;

  // Deterministic parser for explicit hallwayWidth / wcWidth / railing requests so AI never misses numeric dimension updates
  const extractExplicitInteriorPatch = (msg: string): Partial<HouseConfig['interior']> => {
    const lower = msg.toLowerCase();
    const out: Partial<HouseConfig['interior']> = {};
    const hallMatch = lower.match(/hành lang[^0-9]{0,28}(?:lên|thành|rộng|=|:)?\s*(\d+(?:[.,]\d+)?)\s*m?/i);
    if (hallMatch) {
      const val = parseFloat(hallMatch[1].replace(',', '.'));
      if (!Number.isNaN(val) && val >= 0.9 && val <= 1.8) {
        out.hallwayWidth = Math.max(1.0, Math.min(1.4, Math.round(val * 100) / 100));
      }
    }
    const wcMatch = lower.match(/(?:wc|nhà vệ sinh|vệ sinh)[^0-9]{0,28}(?:lên|thành|rộng|sâu|=|:)?\s*(\d+(?:[.,]\d+)?)\s*m?/i);
    if (wcMatch) {
      const val = parseFloat(wcMatch[1].replace(',', '.'));
      if (!Number.isNaN(val) && val >= 0.9 && val <= 2.5) {
        out.wcWidth = Math.max(1.0, Math.min(2.2, Math.round(val * 100) / 100));
      }
    }
    if (/lan can\s*(?:ban công|sân thượng|sân phơi)?\s*kính|lan can kính/i.test(lower)) {
      out.balconyRailingStyle = 'glass';
    } else if (/lan can\s*(?:ban công|sân thượng|sân phơi)?\s*(?:sắt|thép|kim loại)|lan can sắt/i.test(lower)) {
      out.balconyRailingStyle = 'iron';
    } else if (/lan can\s*(?:ban công|sân thượng|sân phơi)?\s*gỗ|lan can gỗ/i.test(lower)) {
      out.balconyRailingStyle = 'wood';
    }
    return out;
  };
  const deterministicInterior = extractExplicitInteriorPatch(userMessage);

  // Dynamic DB-driven parser for explicit furniture placement/removal requests (matches ALL live items in PostgreSQL catalog_assets!)
  const extractExplicitFurnitureActions = (
    msg: string,
    cfg: HouseConfig,
    dbFurnitures: PublicCatalogAssetRow[]
  ): FurnitureAction[] => {
    const normalizeText = (s: string) =>
      s
        .toLowerCase()
        .replace(/ti\s*vi|\btv\b/g, 'tivi')
        .replace(/máy lạnh/g, 'điều hòa')
        .replace(/bể nước/g, 'bồn nước')
        .replace(/sào phơi/g, 'giàn phơi')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const lower = normalizeText(msg);
    const isRemove = /\b(xóa|xoá|bỏ|gỡ|bỏ đi|xóa bỏ)\b/.test(lower);
    const isAdd = /\b(thêm|đặt|gắn|treo|bố trí|cho thêm|lắp|bỏ thêm|kê)\b/.test(lower);
    if (!isAdd && !isRemove) return [];

    // Parse target floor (supports "tầng lửng / gác lửng / trên lửng" -> 1.5, "sân thượng/tum" -> top floor, "tầng N" -> N)
    let floorNum: number | undefined;
    if (/tầng lửng|gác lửng|trên lửng|ở lửng|tang lung/.test(lower)) {
      floorNum = 1.5;
    } else if (/sân thượng|tầng thượng|tầng tum/.test(lower)) {
      floorNum = cfg.floors;
    } else {
      const flM = lower.match(/tầng\s*(\d)/);
      if (flM) floorNum = Math.max(1, Math.min(cfg.floors, Number(flM[1])));
    }

    // Parse target room match
    let roomMatch: string | undefined;
    const roomPatterns: Array<[RegExp, string]> = [
      [/phòng ăn|khu ăn|nhà bếp|phòng bếp|\bbếp\b/, 'phòng ăn'],
      [/phòng khách/, 'phòng khách'],
      [/phòng ngủ\s*(\d+)/, 'phòng ngủ'],
      [/phòng ngủ|master/, 'phòng ngủ'],
      [/phòng thờ|gian thờ/, 'phòng thờ'],
      [/phòng làm việc|đọc sách|học tập/, 'làm việc'],
      [/bể bơi|hồ bơi/, 'bể bơi'],
      [/phòng tập|thể thao|gym|yoga/, 'tập'],
      [/nhà sàn|nhà gỗ|chòi gỗ/, 'nhà sàn'],
      [/gara|để xe/, 'gara'],
      [/nhà vệ sinh|phòng tắm|\bwc\b/, 'wc'],
      [/sân thượng|sân phơi|ban công/, 'sân thượng'],
      [/phòng kho|để đồ/, 'kho'],
    ];
    for (const [rx, tag] of roomPatterns) {
      const m = lower.match(rx);
      if (m) {
        roomMatch = tag === 'phòng ngủ' && m[1] ? `phòng ngủ ${m[1]}` : tag;
        break;
      }
    }

    // Score every active DB furniture asset against the user's message so ANY newly added Admin item matches automatically!
    const STOP_WORDS = new Set([
      'bộ', 'chiếc', 'cái', 'mẫu', 'mới', 'cao', 'cấp', 'hiện', 'đại', 'gỗ', 'inox', 'nhà',
      'phòng', 'ngủ', 'khách', 'ăn', 'tầng', 'cho', 'và', 'của', 'đặt', 'thêm', 'trong', 'vào', 'ở',
    ]);
    const scored: Array<{ asset: PublicCatalogAssetRow; score: number }> = [];
    for (const asset of dbFurnitures) {
      const normName = normalizeText(asset.name || '');
      const normDesc = normalizeText(asset.description || '');
      const normKind = normalizeText((asset.kind || '').replace(/[-_]/g, ' '));
      if (!normName) continue;

      let score = 0;
      if (normName.length >= 3 && lower.includes(normName)) {
        score += 100 + normName.length;
      } else {
        const nameTokens = normName.split(' ').filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
        const matchedTokens = nameTokens.filter((t) => lower.includes(t));
        if (nameTokens.length > 0 && matchedTokens.length >= Math.min(2, nameTokens.length)) {
          score += matchedTokens.length * 22 + (matchedTokens.length / nameTokens.length) * 30;
          // Bonus if description keywords (e.g., "treo tường", "di động") also match
          if (normDesc && /treo tường/.test(lower) && /treo tường/.test(normDesc)) score += 35;
          if (normDesc && /di động|chân đứng/.test(lower) && /di động|chân/.test(normDesc)) score += 35;
        } else if (normKind.length >= 4 && lower.includes(normKind)) {
          score += 60;
        }
      }
      if (score >= 40) {
        scored.push({ asset, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const picked: PublicCatalogAssetRow[] = [];
    const usedCoreKeys = new Set<string>();
    for (const { asset } of scored) {
      const coreKey = normalizeText(asset.name || '').split(' ').slice(0, 2).join(' ');
      if (usedCoreKeys.has(coreKey)) continue;
      usedCoreKeys.add(coreKey);
      picked.push(asset);
      if (picked.length >= 3) break;
    }

    return picked.map((asset) => {
      const isWall = /treo tường|tv-|ac-unit|wardrobe|bookshelf|altar|wine|fridge|mirror/.test(
        `${asset.kind} ${normalizeText(asset.name)}`
      );
      return {
        action: isRemove && !isAdd ? 'remove' : 'add',
        kind: asset.kind as CatalogItemKind,
        floor: floorNum,
        roomMatch,
        wallSide: isWall ? 'left' : undefined,
        label: asset.name,
      };
    });
  };

  const extractExplicitStructurePatch = (msg: string): Partial<HouseConfigPatch> => {
    const low = msg.toLowerCase();
    const out: Partial<HouseConfigPatch> = {};
    const isRemove = /\b(xóa|xoá|bỏ|tắt|gỡ|không cần|bỏ đi)\b/.test(low);
    const isAdd = /\b(thêm|bật|có|làm|tạo|đặt|đổi sang|chuyển sang)\b/.test(low);

    if (/tầng lửng|gác lửng|tang lung/.test(low)) {
      const removesMezzItself = /(?:xóa|xoá|bỏ|tắt|gỡ|không cần)\s+(?:hẳn\s*)?(?:tầng lửng|gác lửng|tang lung)/.test(low);
      const mentionsRoomOrItem = /phòng|wc|toilet|nhà vệ sinh|tivi|tv|giường|sofa|bàn|ghế|tủ|máy|cây|đèn|rèm|kệ/.test(low);
      if (removesMezzItself) {
        out.hasMezzanine = false;
      } else if (!mentionsRoomOrItem || !currentConfig.hasMezzanine) {
        out.hasMezzanine = true;
      }
    }
    if (/bán hầm|tầng hầm/.test(low)) {
      out.hasBasement = isRemove && !isAdd ? false : true;
    }
    if (/thang máy/.test(low)) {
      out.hasElevator = isRemove && !isAdd ? false : true;
    }
    if (/tầng tum|kiểu tum|nhà tum/.test(low)) {
      if (/(?:không|bỏ|xóa|xoá)\s+(?:cần\s*)?(?:tầng\s*tum|nhà\s*tum|tum)/.test(low)) {
        out.roofType = 'flat';
      } else if (!isRemove) {
        out.roofType = 'tum-terrace';
      }
    }
    if (/(?:không|bỏ|xóa|xoá)\s+(?:cần\s*|có\s*)?(?:gara|garage|chỗ để xe|để xe)/.test(low)) {
      out.hasGarage = false;
    }
    if (/(?:không|bỏ|xóa|xoá)\s+(?:cần\s*|có\s*)?(?:ô tô|o to|xe hơi|xe ô tô|car)/.test(low)) {
      out.hasCar = false;
    }
    return out;
  };

  // Deterministic room action extractor for explicit Mezzanine ("tầng lửng / gác lửng") room add/remove requests
  const extractExplicitMezzanineRoomActions = (msg: string): RoomAction[] => {
    const low = msg.toLowerCase();
    if (!/tầng\s*lửng|gác\s*lửng|tang\s*lung|trên\s*lửng|ở\s*lửng/.test(low)) return [];
    const localMez = parseLocalVietnameseEdit(msg, currentConfig);
    return (localMez.patch.roomActions || []).filter((a) => a.floor === 1.5);
  };

  // 1. Ưu tiên gọi Backend Python (Muse AI + Gemini server-side + lưu ai_call_logs vào PostgreSQL)
  const { promptBlock: dynamicCatalogBlock, furnitures: dbFurnitures } = await loadDynamicCatalogForAI();
  const deterministicStructure = extractExplicitStructurePatch(userMessage);
  const deterministicFurniture = extractExplicitFurnitureActions(userMessage, currentConfig, dbFurnitures);
  const deterministicMezRooms = extractExplicitMezzanineRoomActions(userMessage);
  const fullPrompt = `${systemPrompt}${dynamicCatalogBlock ? `\n${dynamicCatalogBlock}` : ''}\n\nYêu cầu của chủ nhà: "${userMessage}"`;
  const backendRes = await callBackendAIChat({
    prompt: fullPrompt,
    user_message: userMessage,
    config_json: currentConfig,
    design_id: getSavedServerDesignId(),
  });
  if (backendRes) {
    if (backendRes.ok && backendRes.parsed_json) {
      const parsed = backendRes.parsed_json as {
        reply?: string;
        patch?: HouseConfigPatch;
        appliedChanges?: string[];
      };
      const mergedPatch: HouseConfigPatch = { ...deterministicStructure, ...(parsed.patch || {}) };
      // Hard negation enforcement: explicit user negations ("không gara", "bỏ ô tô", "không tum") ALWAYS override AI output!
      if (deterministicStructure.hasGarage === false) mergedPatch.hasGarage = false;
      if (deterministicStructure.hasCar === false) mergedPatch.hasCar = false;
      if (deterministicStructure.hasMezzanine === false) mergedPatch.hasMezzanine = false;
      if (deterministicStructure.hasBasement === false) mergedPatch.hasBasement = false;
      if (deterministicStructure.hasElevator === false) mergedPatch.hasElevator = false;
      if (Object.keys(deterministicInterior).length > 0) {
        mergedPatch.interior = { ...deterministicInterior, ...(mergedPatch.interior || {}) };
      }
      if ((!mergedPatch.roomActions || mergedPatch.roomActions.length === 0) && deterministicMezRooms.length > 0) {
        mergedPatch.roomActions = deterministicMezRooms;
        mergedPatch.hasMezzanine = true;
      }
      if ((!mergedPatch.furnitureActions || mergedPatch.furnitureActions.length === 0) && deterministicFurniture.length > 0) {
        mergedPatch.furnitureActions = deterministicFurniture;
        if (deterministicFurniture.some((fa) => fa.floor === 1.5)) {
          mergedPatch.hasMezzanine = true;
        }
      }
      return {
        reply: parsed.reply || 'Mình đã cập nhật thiết kế theo yêu cầu của bạn.',
        patch: mergedPatch,
        appliedChanges: Array.isArray(parsed.appliedChanges) ? parsed.appliedChanges : [],
        usedRealAI: true,
      };
    }
    if (backendRes?.quota_exceeded) {
      const notice =
        backendRes.error_notice ||
        'Bạn đã hết hạn mức gọi AI Ngôi Nhà Số hôm nay. Bạn vẫn có thể thực hiện yêu cầu thủ công trực tiếp trên bản thiết kế, liên hệ Admin để nâng cấp hoặc chờ sang ngày hôm sau.';
      return {
        reply: `⛔ ${notice}`,
        patch: {},
        appliedChanges: [],
        usedRealAI: false,
        errorNotice: notice,
      };
    }
    const fallback = parseLocalVietnameseEdit(userMessage, currentConfig);
    return {
      ...fallback,
      errorNotice:
        backendRes.error_notice ||
        'Hiện không kết nối được với trợ lý AI — tạm xử lý bằng bộ phân tích cơ bản. Vui lòng thử lại sau.',
      reply: `⚠️ Hiện chưa kết nối được với trợ lý AI (tạm xử lý nhanh theo từ khóa). ${fallback.reply}`,
    };
  }

  if (!effectiveKey) {
    await new Promise((r) => setTimeout(r, 450));
    return parseLocalVietnameseEdit(userMessage, currentConfig);
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(CHAT_MODEL)}:generateContent?key=${encodeURIComponent(effectiveKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      reportAIServerLog({
        stage: 'chat',
        model: CHAT_MODEL,
        status: res.status,
        message: `Gemini Chat API HTTP ${res.status}`,
        detail: errBody,
      });
      throw new Error(`Gemini API HTTP ${res.status}`);
    }

    const data = await res.json();
    const rawText: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    const parsed = parseStrictJsonFromText<{
      reply?: string;
      patch?: HouseConfigPatch;
      appliedChanges?: string[];
    }>(rawText);

    return {
      reply: parsed.reply || 'Mình đã cập nhật thiết kế theo yêu cầu của bạn.',
      patch: parsed.patch || {},
      appliedChanges: Array.isArray(parsed.appliedChanges) ? parsed.appliedChanges : [],
      usedRealAI: true,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    reportAIServerLog({
      stage: 'chat',
      model: CHAT_MODEL,
      message: 'Chat AI request failed; falling back to local parser',
      detail: errMsg,
    });
    const fallback = parseLocalVietnameseEdit(userMessage, currentConfig);
    return {
      ...fallback,
      errorNotice: 'Hiện không kết nối được với trợ lý AI — tạm xử lý bằng bộ phân tích cơ bản. Vui lòng thử lại sau.',
      reply: `⚠️ Hiện chưa kết nối được với trợ lý AI (tạm xử lý nhanh theo từ khóa). ${fallback.reply}`,
    };
  }
}

/**
 * Demo-mode photorealistic-style compositor: overlays transparent 3D snapshot onto the uploaded land photo
 */
async function composite3DOntoLandLocally(
  landPhotoUrl: string,
  houseSnapshotUrl: string,
  config: HouseConfig,
  includeWatermark = false
): Promise<string> {
  const loadImage = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  const [landImg, houseImg] = await Promise.all([loadImage(landPhotoUrl), loadImage(houseSnapshotUrl)]);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (!ctx) return landPhotoUrl;

  // Draw land photo covering canvas
  const scale = Math.max(canvas.width / landImg.width, canvas.height / landImg.height);
  const lw = landImg.width * scale;
  const lh = landImg.height * scale;
  ctx.drawImage(landImg, (canvas.width - lw) / 2, (canvas.height - lh) / 2, lw, lh);

  // Subtle lighting tint for sunset/night
  if (config.lighting === 'sunset') {
    ctx.fillStyle = 'rgba(230, 120, 45, 0.16)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else if (config.lighting === 'night') {
    ctx.fillStyle = 'rgba(12, 22, 44, 0.48)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Ground contact shadow ellipse positioned strictly inside the grassy plot (behind the sidewalk curb)
  ctx.save();
  const shadowGrad = ctx.createRadialGradient(512, 466, 36, 512, 466, 265);
  shadowGrad.addColorStop(0, 'rgba(15, 15, 15, 0.38)');
  shadowGrad.addColorStop(1, 'rgba(15, 15, 15, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(512, 466, 265, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Draw transparent 3D house snapshot seated cleanly INSIDE the grassy plot behind the curb (y=474, never on the asphalt road!)
  const maxBoxW = includeWatermark ? 700 : 660;
  const maxBoxH = includeWatermark ? 445 : 425;
  const houseScale = Math.min(maxBoxW / houseImg.width, maxBoxH / houseImg.height);
  const hw = houseImg.width * houseScale;
  const hh = houseImg.height * houseScale;
  ctx.drawImage(houseImg, (canvas.width - hw) / 2, 474 - hh, hw, hh);

  if (includeWatermark) {
    // Clean architectural info watermark (for local demo preview only — omitted when sent as AI conditioning input!)
    ctx.fillStyle = 'rgba(28, 25, 23, 0.72)';
    ctx.fillRect(20, 20, 420, 38);
    ctx.fillStyle = '#FAFAF9';
    ctx.font = '600 13px Inter, sans-serif';
    const floorSummary =
      config.roofType === 'tum-terrace' && config.floors >= 2
        ? `${config.floors - 1} tầng + 1 tum`
        : `${config.floors} tầng`;
    ctx.fillText(
      `Phối cảnh 3D ghép trên đất • ${config.landWidth}x${config.landDepth}m • ${floorSummary} • ${ROOF_LABELS[config.roofType]}`,
      34,
      44
    );
  }

  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * Builds a strict, contradiction-free architectural compositing prompt synchronized with the exact 3D model.
 */
export type CompositeAngleMode = 'front' | 'three-quarter-right' | 'three-quarter-left';

function describePaintForAI(
  swatch: { name?: string; hex?: string; brand?: string; code?: string; tone?: string } | undefined,
  fallbackName: string,
  fallbackHex: string
): string {
  const hex = (swatch?.hex || fallbackHex).trim().toUpperCase();
  const rawName = (swatch?.name || fallbackName).trim();
  const engMatch = rawName.match(/\(([^)]+)\)/);
  const readableName = engMatch ? `${engMatch[1]} / ${rawName}` : rawName;
  const toneStr = swatch?.tone ? `${swatch.tone} tone` : '';
  const meta = [toneStr, swatch?.brand && swatch?.code ? `${swatch.brand} ${swatch.code}` : '', `hex ${hex}`]
    .filter(Boolean)
    .join(', ');
  return `${readableName} (${meta})`;
}

export function buildCompositePrompt(
  config: HouseConfig,
  has3DRef: boolean,
  hasPreComposite: boolean,
  customPromptNote?: string,
  angleMode: CompositeAngleMode = 'front'
): string {
  const carSideDesc = config.landWidth >= 6 ? 'strictly on the LEFT side of the front yard' : 'centered in the front yard';
  const poolSideDesc = config.hasCar || config.hasGarage ? 'on the RIGHT side of the front yard' : 'centered in the front yard';

  const negativeConstraints = [
    !config.hasCar ? 'STRICTLY NO CAR, SUV, or parked vehicle anywhere on the property.' : '',
    !config.hasPool ? 'STRICTLY NO SWIMMING POOL, pond, or water basin.' : '',
    !config.hasGarage ? 'STRICTLY NO CARPORT or covered garage canopy.' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const isEnclosedTownhouse = (config.sideWindowCount ?? 1) === 0;
  const isTumTop = config.roofType === 'tum-terrace' && config.floors >= 2;
  const fullFloors = isTumTop ? config.floors - 1 : config.floors;

  const tumLayoutDesc = (() => {
    const ts = config.tumStyle || 'rear-open';
    if (ts === 'open-stairbox') {
      return '100% open flat rooftop terrace enclosed by low railings with only a compact staircase hatch (NO full upper rooms)';
    }
    if (ts === 'center-split') {
      return 'recessed center Tum block with open terraces at both front and rear';
    }
    if (ts === 'corner-l') {
      return 'L-shaped corner Tum block with open wrap-around terrace';
    }
    return 'recessed REAR Tum block with a LARGE OPEN FRONT TERRACE spanning the entire front width enclosed only by a low railing (NO enclosed rooms or walls at the front edge of the top level!)';
  })();

  const floorStructureDesc = isTumTop
    ? `EXACTLY ${fullFloors} FULL FLOOR(S) BELOW + 1 TOP RECESSED TUM & OPEN TERRACE LEVEL (${config.floors} LEVELS TOTAL — STRICTLY NOT ${config.floors + 1} STORIES! DO NOT add an extra full floor!). Top level layout: ${tumLayoutDesc}.`
    : `EXACTLY ${config.floors} FULL FLOOR(S) TOTAL (${ROOF_LABELS[config.roofType]} — STRICTLY DO NOT add or remove any floor!).`;

  const railingMap: Record<string, string> = {
    glass: 'modern tempered glass railing with slim black metal frame',
    iron: 'slim vertical black iron bar railing',
    wood: 'vertical timber slat railing',
  };
  const railingDesc =
    railingMap[config.interior?.balconyRailingStyle || 'glass'] ||
    'modern tempered glass railing with slim black metal frame';

  const isOblique34 = angleMode === 'three-quarter-right' || angleMode === 'three-quarter-left';
  const obliqueDirLabel =
    angleMode === 'three-quarter-left'
      ? '3/4 front-left oblique hero perspective (~32° off-axis, revealing the front facade AND left side depth of the house)'
      : '3/4 front-right oblique hero perspective (~32° off-axis, revealing the front facade AND right side depth of the house)';

  const mainWallColorDesc = describePaintForAI(config.paint?.mainWall, 'White Lily / off-white', '#F4F3EE');
  const accentWallColorDesc = describePaintForAI(config.paint?.accentWall, 'Sandstone / warm beige', '#DDD0B8');
  const trimColorDesc = describePaintForAI(config.paint?.trim, 'Classic White', '#F7F7F5');
  const roofColorDesc = describePaintForAI(config.paint?.roof, 'St. Pauls Blue / dark slate grey', '#546873');
  const gateColorDesc = describePaintForAI(config.paint?.gate, 'Warm Taupe / dark bronze-grey', '#8F8275');

  const roofMaterialDesc =
    config.roofType === 'thai'
      ? `sloped Thai pitched roof covered with realistic architectural roof tiles strictly colored in ${roofColorDesc}`
      : config.roofType === 'japanese'
      ? `low-pitched Japanese hip roof covered with realistic matte roof tiles strictly colored in ${roofColorDesc}`
      : `flat roof parapet cap & roof edge strictly colored in ${roofColorDesc}`;

  const imageRolesBlock = hasPreComposite
    ? `- IMAGE 1 is a rough 3D-on-land placement guide showing the homeowner's target house massing, floor count, facade elements, and 5-zone color scheme on the real Vietnamese land plot (${isOblique34 ? obliqueDirLabel : 'straight-on street elevation'}).
- YOUR JOB IS FULL IMAGE-TO-IMAGE PHOTOREALISTIC ENHANCEMENT & ARCHITECTURAL RE-RENDERING (NOT a CGI/3D overlay!): COMPLETELY transform the rough 3D model into a 100% authentic, real-life architectural photograph shot on a full-frame DSLR (24mm tilt-shift lens, natural Vietnamese sunlight). STRICTLY ELIMINATE every trace of flat 3D/CGI/SketchUp/plastic texture or pasted-cutout edges — render real matte lime-plaster wall grain, recessed window reveals with realistic interior depth and natural sky/tree reflections in glass, real architectural railings, real wood grain on timber louvers, lush real tropical plants, and physically grounded daylight shadows!`
    : has3DRef
    ? `- IMAGE 1 is the real uploaded photograph of an EMPTY plot of land in Vietnam. Keep 100% of its real neighborhood, sky, road, sidewalk, trees, and lighting.
- IMAGE 2 is ONLY a rough schematic 3D massing & color blueprint (${isOblique34 ? obliqueDirLabel : 'front elevation'}). NEVER copy-paste, trace, or preserve the flat CGI/cartoon/SketchUp surfaces from IMAGE 2! Instead, generate a BRAND-NEW, 100% REAL-LIFE constructed Vietnamese house photographed directly onto the empty land plot in IMAGE 1 with full-frame DSLR realism (24mm tilt-shift lens, real textured lime-plaster walls, real individual ceramic/terracotta roof tiles with shadows, real recessed aluminum-glass windows reflecting the sky and trees, real architectural railings, real concrete/stone driveway, and natural daylight shadows) while faithfully matching IMAGE 2's exact floor count, roof/Tum structure, facade silhouette, and 5-zone color palette.`
    : `- IMAGE 1 is the real uploaded photograph of an empty plot of land in Vietnam.`;

  const facadeDescMap: Record<string, string> = {
    'modern-box': 'clean rectangular modern box facade',
    'tropical-curved': 'softly curved tropical facade corners and balconies',
    'arch-classic': 'prominent arched upper-floor facade opening with slim vertical railings',
    'breeze-block': 'decorative concrete breeze-block screen facade',
    'neoclassical-columns': 'symmetrical neoclassical facade with crisp vertical pilasters and moldings',
    'indochine-louvers': 'Indochine timber louver shutters and warm slatted accents',
    'cantilever-box': 'bold cantilevered upper box volume overhanging the lower floor',
    'full-glass-luxury': 'expansive floor-to-ceiling dark aluminum glass curtain wall facade',
    'japanese-timber': 'warm Japanese vertical timber slats and deep minimalist eaves',
    'green-terrace': 'stepped green balcony planters integrated into the facade',
  };
  const facadeDesc = facadeDescMap[config.facadeStyle || 'modern-box'] || `facade archetype "${config.facadeStyle}"`;
  const proportionLock =
    config.landWidth <= 6.5
      ? `NARROW SLIM VIETNAMESE TOWNHOUSE PROPORTION (ONLY ${config.landWidth}m wide × ${config.landDepth}m deep — STRICTLY preserve the slim tall vertical facade ratio; NEVER widen into a broad wide villa!)`
      : `${config.landWidth}m wide × ${config.landDepth}m deep`;

  return `ULTRA-PHOTOREALISTIC ARCHITECTURAL PHOTOGRAPHY COMPOSITING TASK:
${imageRolesBlock}

CRITICAL REALISM, GEOMETRY & COLOR-LOCK RULES (HIGHEST PRIORITY):
1. REAL-WORLD DSLR PHOTOGRAPHY (ZERO 3D/CGI/PASTED LOOK): The finished image MUST look indistinguishable from a real architectural magazine photograph of a newly built Vietnamese house on this exact plot — real stucco plaster micro-texture, real shadowed recesses under eaves/balconies/window sills, natural sunlit highlights, authentic sky & foliage reflections on glass, real concrete/stone driveway paving, and soft ambient occlusion where walls meet the grass and sidewalk.
2. STRICTLY PRESERVE the real-world neighborhood environment from the land photo (sky, trees, street, sidewalk, and any existing neighboring houses). Do NOT encroach onto neighboring houses or onto the asphalt road.
3. ARCHITECTURAL FIDELITY (KEEP THE DESIGN, UPGRADE THE REALISM): Preserve the exact floor count, exact roof/Tum terrace layout, exact facade silhouette, balcony/window arrangement, railing type, and front gate layout from the 3D design — DO NOT invent extra floors or replace the design with unrelated classical arches/ornaments, while rendering every surface with 100% real-world construction detail and material depth.
4. STRICT 5-ZONE PAINT & MATERIAL COLOR LOCK (REALISTIC PAINT FINISH, DO NOT RE-TINT):
   - Main exterior walls (Tường chính): realistic matte exterior architectural paint in ${mainWallColorDesc}.
   - Accent walls / protruding facade volumes / columns (Tường nhấn & vách điểm nhấn): realistic exterior paint/finish in ${accentWallColorDesc}.
   - Architectural trim, cornices, balcony edges & moldings (Viền & Phào chỉ): crisp painted architectural trim in ${trimColorDesc}.
   - Roof & roof tiles (Mái ngói / viền mái): ${roofMaterialDesc}.
   - Front gate, gate pillars & perimeter fence wall (Cổng chào & Hàng rào): ${
     config.hasGate
       ? `realistic built masonry pillars, plastered fence wall, and steel/timber gate panels colored in ${gateColorDesc}.`
       : 'Open frontage without front gate.'
   }
   - Window/door frames: real anodized/powder-coated aluminum in ${config.interior?.windowFrameColor || '#26292E'}; front entry door material: ${config.interior?.doorMaterial || 'glass-aluminum'}${
     config.hasWoodSlats ? '; realistic warm natural teak/cedar vertical timber wood louvers with visible wood grain' : ''
   }.
5. NATURAL GROUNDING & PERSPECTIVE ALIGNMENT (NEVER ON THE ROAD): ${
    isOblique34
      ? `Re-render cleanly from a natural street-level human eye-height (~1.7m) ${obliqueDirLabel} whose vanishing point and horizon line seamlessly match the real land photo. Seat 100% of the building, front gate, and side fences firmly INSIDE the grassy land plot BEHIND the concrete sidewalk curb — NEVER overlapping or jutting out onto the asphalt street! Connect the front gate smoothly to the existing sidewalk with a natural paved concrete/stone apron and let real green grass meet the side fence naturally (NO artificial pasted grass rectangle on asphalt!).`
      : 'Re-render cleanly from a natural street-level human eye-height (~1.7m) straight-on perspective aligned squarely and parallel with the existing sidewalk curb and road. Seat 100% of the house, front gate, and fence firmly INSIDE the grassy land plot BEHIND the sidewalk curb (NEVER on the asphalt street), with a natural paved driveway ramp meeting the curb and realistic sunlight shadows across the yard and sidewalk.'
  }
6. ${
    isEnclosedTownhouse && !isOblique34
      ? 'FULL-WIDTH WALL-TO-WALL TOWNHOUSE RULE: The new house MUST fill 100% of the horizontal width of the empty plot — flush wall-to-wall with left and right neighbors, ZERO side gaps and ZERO side windows.'
      : 'Fit the house naturally inside the plot with clean side setbacks and realistic ground contact.'
  }
7. FORBIDDEN EXTRAS: ${negativeConstraints || 'Do not invent extra structures, extra floors, or ornaments not present in the 3D model.'} Never leave any floating 3D edges, fake grass strips on asphalt, or CGI plastic sheen.

Exact Synchronized House Specifications (matching the latest 3D model):
- Plot & Proportion (STRICT): ${proportionLock}, front yard setback ${config.frontSetback}m
- Floors & Roof (STRICT): ${floorStructureDesc}${config.hasMezzanine ? ' Includes interior mezzanine.' : ''}${config.hasBasement ? ' Includes semi-basement with entry ramp.' : ''}
- Footprint & Facade Silhouette (STRICT): ${config.houseShape === 'l-shape' ? 'L-shaped footprint' : 'rectangular footprint'} matching the exact 3D geometry shown (${facadeDesc}; do NOT invent unrelated shapes or replace the facade with a generic "${STYLE_LABELS[config.style]}" template).
- Railing & Openings: ${railingDesc}; frame color ${config.interior?.windowFrameColor || '#26292E'}; ${
    isEnclosedTownhouse ? 'ZERO side windows' : `${config.sideWindowCount} side window(s) per enclosed floor`
  }${config.frontExtraWindows ? `; ${config.frontExtraWindows} front side window(s)` : ''}.
- Yard & Gate elements: ${[
    config.hasGarage ? `covered glass carport ${carSideDesc}` : '',
    config.hasCar ? `white SUV parked ${carSideDesc}` : '',
    config.hasPool ? `small courtyard pool ${poolSideDesc}` : '',
    config.hasGate ? `front gate & fence strictly in ${gateColorDesc} matching the 3D gate layout` : 'open frontage without gate',
    config.hasGarden ? 'modest greenery matching the 3D yard' : '',
  ]
    .filter(Boolean)
    .join(', ')}.
- Lighting: ${config.lighting === 'night' ? 'evening twilight matching the photo with warm house facade lights turned on' : config.lighting === 'sunset' ? 'warm late afternoon golden sunlight' : 'natural daylight matching the land photo'}${customPromptNote?.trim() ? `\n- Additional homeowner request: "${customPromptNote.trim()}"` : ''}
Output ONLY a single seamless photorealistic architectural photograph (never a split/collage image, never any text/watermark/UI badges).`;
}

/**
 * Generates an AI photorealistic house composited onto the uploaded land photo.
 * Uses Muse AI / Gemini Image Generation via backend, conditioning directly on the clean pre-composited 3D-on-land blueprint.
 */
export async function generateLandComposite(
  landPhotoUrl: string,
  houseSnapshotUrl: string | null,
  config: HouseConfig,
  apiKey = ENV_API_KEY,
  forceLocal3DOverlay = false,
  customPromptNote?: string,
  angleMode: CompositeAngleMode = 'front'
): Promise<CompositeResult> {
  const effectiveKey = apiKey.trim() || ENV_API_KEY;
  const resolvedLandPhoto = (await ensureImageDataUrl(landPhotoUrl)) || landPhotoUrl;
  if (!forceLocal3DOverlay && resolvedLandPhoto.startsWith('data:image/')) {
    const match = resolvedLandPhoto.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      const mimeType = match[1];
      const base64Data = match[2];

      // Also extract 3D house reference snapshot if available
      const ref3DMatch = houseSnapshotUrl?.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      const has3DRef = Boolean(ref3DMatch);

      // IMPORTANT: Do NOT pass a locally pasted 3D-on-land pre-composite as IMAGE 1!
      // Image-editing AI preserves pixels of IMAGE 1, so pasting cartoon Three.js geometry onto the grass causes cartoon-looking output.
      // Instead, send the CLEAN empty land photo as IMAGE 1 + the 3D blueprint as IMAGE 2 so AI generates a brand-new 100% photorealistic house!
      const prompt = buildCompositePrompt(config, has3DRef, false, customPromptNote, angleMode);

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [{ text: prompt }];
      parts.push({ inlineData: { mimeType, data: base64Data } });
      if (ref3DMatch) {
        parts.push({ inlineData: { mimeType: ref3DMatch[1], data: ref3DMatch[2] } });
      }

      // Build a clean watermark-free 3D-on-land placement guide for single-image providers (Muse AI),
      // while multi-image providers (Gemini) still receive clean land_photo_url (IMAGE 1) + house_snapshot_url (IMAGE 2).
      const cleanPreCompositeUrl = has3DRef && houseSnapshotUrl
        ? await composite3DOntoLandLocally(resolvedLandPhoto, houseSnapshotUrl, config, false)
        : null;

      // 1. Ưu tiên gọi Backend Python (/api/v1/ai/composite) để bảo mật API key & lưu log vào PostgreSQL
      const backendComp = await callBackendAIComposite({
        prompt,
        land_photo_url: resolvedLandPhoto,
        house_snapshot_url: houseSnapshotUrl,
        pre_composite_url: cleanPreCompositeUrl,
        design_id: getSavedServerDesignId(),
      });
      if (backendComp) {
        if (backendComp.ok && backendComp.image_url) {
          return {
            imageUrl: backendComp.image_url,
            usedRealAI: true,
            note: has3DRef
              ? 'Ảnh phối cảnh AI được dựng đồng bộ trực tiếp từ mô hình 3D hiện tại trên nền khu đất thật.'
              : 'Ảnh phối cảnh được tạo bởi Ngôi Nhà Số AI trên đúng nền khu đất của bạn.',
          };
        }
        if (backendComp.quota_exceeded) {
          return {
            imageUrl: '',
            usedRealAI: false,
            note: '',
            errorNotice:
              backendComp.error_notice ||
              'Bạn đã hết hạn mức gọi AI Ngôi Nhà Số hôm nay. Bạn vẫn có thể thực hiện yêu cầu thủ công trực tiếp trên bản thiết kế, liên hệ Admin để nâng cấp hoặc chờ sang ngày hôm sau.',
          };
        }
        if (houseSnapshotUrl) {
          const compositeUrl = await composite3DOntoLandLocally(landPhotoUrl, houseSnapshotUrl, config);
          return {
            imageUrl: compositeUrl,
            usedRealAI: false,
            errorNotice:
              backendComp.error_notice ||
              'Chưa thể tạo ảnh phối cảnh AI lúc này — đang tạm hiển thị bản ghép 3D. Vui lòng thử lại sau.',
            note: '⚠️ Kết nối AI tạo ảnh đang gặp sự cố — tạm hiển thị ghép khối 3D lên ảnh đất. Bấm "Cập nhật ảnh ghép" để thử lại.',
          };
        }
      }

      if (!effectiveKey) {
        // Backend chưa chạy & không có key dự phòng ở frontend -> nhảy xuống fallback 3D
      } else {
        let imageAiFailed = false;
        try {
          const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(IMAGE_MODEL)}:generateContent?key=${encodeURIComponent(effectiveKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts }],
              generationConfig: {
                responseModalities: ['IMAGE', 'TEXT'],
              },
            }),
          }
        );

        if (res.ok) {
          const data = await res.json();
          const outParts = data?.candidates?.[0]?.content?.parts || [];
          const imagePart = outParts.find((p: { inlineData?: { data: string; mimeType: string } }) => p.inlineData?.data);
          if (imagePart?.inlineData) {
            reportAIServerLog({
              level: 'info',
              stage: 'image-composite',
              model: IMAGE_MODEL,
              status: 200,
              message: 'Generated AI photorealistic land composite successfully',
            });
            return {
              imageUrl: `data:${imagePart.inlineData.mimeType || 'image/png'};base64,${imagePart.inlineData.data}`,
              usedRealAI: true,
              note: has3DRef
                ? 'Ảnh phối cảnh AI được dựng đồng bộ trực tiếp từ mô hình 3D hiện tại trên nền khu đất thật.'
                : 'Ảnh phối cảnh được tạo bởi Ngôi Nhà Số AI trên đúng nền khu đất của bạn.',
            };
          }
          imageAiFailed = true;
          reportAIServerLog({
            stage: 'image-composite',
            model: IMAGE_MODEL,
            status: res.status,
            message: 'Gemini Image API returned 200 but contained no image data',
            detail: JSON.stringify(data).slice(0, 1800),
          });
        } else {
          imageAiFailed = true;
          const errBody = await res.text().catch(() => '');
          reportAIServerLog({
            stage: 'image-composite',
            model: IMAGE_MODEL,
            status: res.status,
            message: `Gemini Image API HTTP ${res.status}`,
            detail: errBody,
          });
        }
      } catch (err) {
        imageAiFailed = true;
        reportAIServerLog({
          stage: 'image-composite',
          model: IMAGE_MODEL,
          message: 'Gemini Image API threw an exception',
          detail: err instanceof Error ? err.message : String(err),
        });
      }

      // If AI image generation failed, surface a clear generic error notice alongside the local 3D fallback
        if (imageAiFailed && houseSnapshotUrl) {
          await new Promise((r) => setTimeout(r, 300));
          const compositeUrl = await composite3DOntoLandLocally(landPhotoUrl, houseSnapshotUrl, config);
          return {
            imageUrl: compositeUrl,
            usedRealAI: false,
            errorNotice: 'Chưa thể tạo ảnh phối cảnh AI lúc này — đang tạm hiển thị bản ghép 3D. Vui lòng thử lại sau.',
            note: '⚠️ Kết nối AI tạo ảnh đang gặp sự cố — tạm hiển thị ghép khối 3D lên ảnh đất. Bấm "Cập nhật ảnh ghép" để thử lại.',
          };
        }
      }
    }
  }

  // Fallback / Demo Mode: composite live 3D snapshot onto the land photo
  await new Promise((r) => setTimeout(r, 600));
  if (houseSnapshotUrl) {
    const compositeUrl = await composite3DOntoLandLocally(landPhotoUrl, houseSnapshotUrl, config);
    return {
      imageUrl: compositeUrl,
      usedRealAI: false,
      note: forceLocal3DOverlay
        ? 'Đang hiển thị ghép mô hình 3D trực tiếp lên ảnh khu đất gốc.'
        : 'Chế độ Demo: Đang ghép trực tiếp mô hình 3D thật (đúng tỷ lệ & màu sơn) lên ảnh khu đất.',
    };
  }

  return {
    imageUrl: landPhotoUrl,
    usedRealAI: false,
    note: 'Chưa có ảnh chụp mô hình 3D để ghép.',
  };
}

export interface LandPhotoExtractionResult {
  ok: boolean;
  polygon?: Point2D[];
  summary: string;
  quad?: {
    frontW: number;
    leftLen: number;
    rightLen: number;
    angleA: number;
    angleB: number;
  };
  errorNotice?: string;
}

/**
 * Uses server-side Vision AI (Muse AI first -> fallback Gemini Flash-Lite) to read
 * a photo of a Vietnamese land certificate (Sổ đỏ / GCNQSDĐ) or hand-drawn land sketch
 * and extract exact 2D polygon vertices (in meters) for LandPolygonEditor.
 */
export async function extractLandPolygonFromPhoto(
  photoDataUrl: string,
  fallbackConfig?: HouseConfig
): Promise<LandPhotoExtractionResult> {
  const prompt = `${CONSTRUCTION_SCOPE_POLICY_BLOCK}Bạn là kỹ sư trắc địa & kiến trúc sư tại Việt Nam.
Người dùng vừa CHỤP ẢNH SỔ ĐỎ (Sơ đồ thửa đất) hoặc ẢNH VẼ TAY kích thước mảnh đất.
Hãy đọc thật chính xác TẤT CẢ các số đo chiều dài cạnh (đơn vị mét), các góc (độ °) nếu có, đường trước nhà (mặt tiền ở cạnh dưới), và diện tích (m²) trong ảnh!

Trả về DUY NHẤT một JSON object hợp lệ (không markdown, không giải thích ngoài JSON):
{
  "shapeType": "quad" | "polygon",
  "summary": "Tóm tắt ngắn gọn tiếng Việt kích thước đã đọc được (VD: Đất hình thang lệch: Mặt tiền 4,2m · Cạnh trái 13m · Cạnh phải 17m · Đáy sau 7,8m · Diện tích ~81,2m²)",
  "quad": {
    "frontW": 4.2,
    "leftLen": 13.0,
    "rightLen": 17.0,
    "angleA": 95,
    "angleB": 95
  },
  "points": [
    { "x": -3.2, "z": -6.5 },
    { "x": 3.5, "z": -8.5 },
    { "x": 2.1, "z": 8.5 },
    { "x": -2.1, "z": 8.5 }
  ]
}

QUY TẮC QUAN TRỌNG:
- Hệ tọa độ 2D tính bằng MÉT (m), tâm mảnh đất gần (0, 0):
  - Trục X: trái là âm (-), phải là dương (+).
  - Trục Z: phía SAU (đáy hậu) là âm (-), phía TRƯỚC (mặt tiền giáp đường) là dương (+).
- Nếu thửa đất có 4 cạnh (vuông, chữ nhật, nở hậu, tóp hậu, hình thang lệch): ĐẶT "shapeType": "quad" và điền chính xác "quad": { frontW (mặt tiền AB), leftLen (cạnh trái AD), rightLen (cạnh phải BC), angleA (góc trong tại A phía trái mặt tiền, >90 là nở hậu, <90 là tóp hậu, mặc định 90), angleB (góc trong tại B phía phải mặt tiền, >90 là nở hậu, <90 là tóp hậu, mặc định 90) }.
- Nếu thửa đất có từ 5 cạnh trở lên (chữ L, vát góc, đa giác gấp khúc): ĐẶT "shapeType": "polygon" và điền mảng "points" theo chiều kim đồng hồ từ góc sau-trái, đơn vị mét chính xác theo tỷ lệ hình vẽ.
- Nếu ảnh quá mờ hoặc không phải sơ đồ/vẽ tay mảnh đất, trả về { "shapeType": "invalid", "summary": "Không đọc được sơ đồ mảnh đất rõ ràng từ ảnh này." }.`;

  const backendRes = await callBackendAIAnalyze({
    prompt,
    config_json: (fallbackConfig || {}) as HouseConfig,
    land_photo_url: photoDataUrl,
    design_id: getSavedServerDesignId(),
  });

  if (!backendRes) {
    return {
      ok: false,
      summary: '',
      errorNotice: 'Không thể kết nối máy chủ AI để đọc ảnh lúc này. Bạn có thể dùng nút "📐 Nhập sổ đỏ" để nhập tay nhé.',
    };
  }

  if (backendRes.quota_exceeded) {
    return {
      ok: false,
      summary: '',
      errorNotice:
        backendRes.error_notice ||
        'Bạn đã hết hạn mức gọi AI Ngôi Nhà Số hôm nay. Bạn vẫn có thể nhập số đo thủ công bằng nút "📐 Nhập sổ đỏ" hoặc liên hệ Admin để nâng cấp.',
    };
  }

  if (!backendRes.ok || !backendRes.parsed_json) {
    return {
      ok: false,
      summary: '',
      errorNotice:
        backendRes.error_notice ||
        'AI chưa đọc rõ kích thước từ ảnh này — hãy chụp thẳng, đủ sáng hoặc nhập 4 cạnh bằng nút "📐 Nhập sổ đỏ".',
    };
  }

  const parsed = backendRes.parsed_json as {
    shapeType?: string;
    summary?: string;
    quad?: {
      frontW?: number;
      leftLen?: number;
      rightLen?: number;
      angleA?: number;
      angleB?: number;
    };
    points?: Array<{ x?: number; z?: number }>;
  };

  if (parsed.shapeType === 'invalid') {
    return {
      ok: false,
      summary: '',
      errorNotice: parsed.summary || 'Ảnh chưa rõ kích thước mảnh đất. Hãy chụp thẳng sơ đồ sổ đỏ hoặc bản vẽ tay rõ nét hơn.',
    };
  }

  // Case 1: 4-edge quad (most accurate for sổ đỏ & hand-drawn trapezoids!)
  if (
    parsed.shapeType === 'quad' &&
    parsed.quad &&
    Number(parsed.quad.frontW) >= 2.5 &&
    Number(parsed.quad.leftLen) >= 5 &&
    Number(parsed.quad.rightLen) >= 5
  ) {
    const q = {
      frontW: Math.max(3.0, Math.min(25, Number(parsed.quad.frontW))),
      leftLen: Math.max(6.0, Math.min(35, Number(parsed.quad.leftLen))),
      rightLen: Math.max(6.0, Math.min(35, Number(parsed.quad.rightLen))),
      angleA: Math.max(55, Math.min(135, Number(parsed.quad.angleA ?? 90))),
      angleB: Math.max(55, Math.min(135, Number(parsed.quad.angleB ?? 90))),
    };
    const poly = createQuadFromEdgesAndAngles(q.frontW, q.leftLen, q.rightLen, q.angleA, q.angleB);
    return {
      ok: true,
      polygon: poly,
      quad: q,
      summary:
        parsed.summary ||
        `Đã đọc từ ảnh: Mặt tiền ${q.frontW}m · Trái ${q.leftLen}m · Phải ${q.rightLen}m (Góc ${q.angleA}°/${q.angleB}°)`,
    };
  }

  // Case 2: General polygon (5+ vertices: L-shape, chamfer, multi-corner)
  if (Array.isArray(parsed.points) && parsed.points.length >= 3) {
    const cleanPts: Point2D[] = parsed.points
      .filter((p) => Number.isFinite(Number(p?.x)) && Number.isFinite(Number(p?.z)))
      .slice(0, 20)
      .map((p) => ({
        x: Math.round(Number(p.x) * 100) / 100,
        z: Math.round(Number(p.z) * 100) / 100,
      }));
    if (cleanPts.length >= 3) {
      const minX = Math.min(...cleanPts.map((p) => p.x));
      const maxX = Math.max(...cleanPts.map((p) => p.x));
      const minZ = Math.min(...cleanPts.map((p) => p.z));
      const maxZ = Math.max(...cleanPts.map((p) => p.z));
      const spanX = maxX - minX;
      const spanZ = maxZ - minZ;
      if (spanX >= 2.5 && spanZ >= 4.0 && spanX <= 40 && spanZ <= 50) {
        const midX = (minX + maxX) / 2;
        const midZ = (minZ + maxZ) / 2;
        const centered = cleanPts.map((p) => ({
          x: Math.round((p.x - midX) * 100) / 100,
          z: Math.round((p.z - midZ) * 100) / 100,
        }));
        return {
          ok: true,
          polygon: centered,
          summary: parsed.summary || `AI đã dựng đa giác ${centered.length} góc từ ảnh tải lên.`,
        };
      }
    }
  }

  return {
    ok: false,
    summary: '',
    errorNotice: 'AI chưa trích xuất được tọa độ chuẩn từ ảnh — bạn hãy thử chụp rõ nét hơn hoặc nhập số đo thủ công bằng nút "📐 Nhập sổ đỏ".',
  };
}
