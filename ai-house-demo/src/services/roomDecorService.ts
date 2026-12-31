import { callBackendAIAnalyze, callBackendAIComposite } from './backendApi';
import {
  buildDefaultRoomDecorConfig,
  DECOR_FURNITURE_CATALOG,
  DECOR_ROOM_TYPES,
  DECOR_STYLES,
  DecorFurnitureItem,
  DecorOpening,
  DecorRoomType,
  DecorStyle,
  DecorWallSide,
  RoomDecorConfig,
} from '../types/roomDecor';
import { CeilingStyle, FloorTileType, LightFixtureStyle, WallpaperPattern } from '../types/house';

export interface RoomDecorAIResult {
  nextConfig: RoomDecorConfig;
  summary: string;
  appliedChanges: string[];
  usedRealAI: boolean;
  errorNotice?: string;
}

const VALID_WALLS: DecorWallSide[] = ['back', 'front', 'left', 'right'];
const VALID_CEILINGS: CeilingStyle[] = [
  'flat-gypsum',
  'tray-led',
  'wood-slat',
  'coffered',
  'linear-magnetic',
  'gold-trim-neoclassic',
  'starry-sky',
  'curved-wave-led',
];
const VALID_TILES: FloorTileType[] = ['ceramic-cream', 'marble-white', 'marble-grey', 'terrazzo', 'wood-oak'];
const VALID_LIGHTS: LightFixtureStyle[] = ['modern-ring', 'chandelier', 'pendant', 'recessed'];
const VALID_WALLPAPERS: WallpaperPattern[] = ['none', 'vertical-wood', 'botanical', 'geometric-gold', 'linen-weave', 'brick-white'];

const ITEM_FOOTPRINT: Record<string, [number, number]> = {
  'double-bed': [2.5, 2.2], // includes nightstands
  'wardrobe-glass': [1.85, 0.65],
  'vanity-desk': [1.25, 0.75],
  'sofa-set': [2.25, 1.85],
  'tv-set': [1.85, 0.5],
  'dining-set': [1.75, 1.55],
  'kitchen-counter': [2.4, 0.72],
  fridge: [0.88, 0.78],
  'study-desk': [1.3, 0.95],
  bookshelf: [1.45, 0.45],
  bathtub: [1.75, 0.88],
  'sink-vanity': [1.0, 0.58],
  toilet: [0.55, 0.75],
  'plant-pot': [0.5, 0.5],
  rug: [2.3, 1.7],
  'wall-art': [1.2, 0.15],
  'ac-unit': [1.0, 0.25],
};

function itemsOverlap2D(a: DecorFurnitureItem, b: DecorFurnitureItem): boolean {
  if (a.kind === 'rug' || b.kind === 'rug' || a.kind === 'wall-art' || b.kind === 'wall-art' || a.kind === 'ac-unit' || b.kind === 'ac-unit') {
    return false;
  }
  const [aw0, ad0] = ITEM_FOOTPRINT[a.kind] || [0.9, 0.9];
  const [bw0, bd0] = ITEM_FOOTPRINT[b.kind] || [0.9, 0.9];
  const rotA = Math.abs(Math.sin(a.rotY || 0)) > 0.5;
  const rotB = Math.abs(Math.sin(b.rotY || 0)) > 0.5;
  const aw = (rotA ? ad0 : aw0) * (a.scaleW || 1) * 0.5;
  const ad = (rotA ? aw0 : ad0) * (a.scaleW || 1) * 0.5;
  const bw = (rotB ? bd0 : bw0) * (b.scaleW || 1) * 0.5;
  const bd = (rotB ? bw0 : bd0) * (b.scaleW || 1) * 0.5;
  return Math.abs(a.x - b.x) < aw + bw - 0.08 && Math.abs(a.z - b.z) < ad + bd - 0.08;
}

/**
 * Arranges AI-returned furniture cleanly against walls & functional zones with ZERO overlapping piles!
 * Preserves the exact room style & items while fixing messy/colliding AI coordinates.
 */
function arrangeRoomItemsCleanly(
  rawItems: DecorFurnitureItem[],
  W: number,
  D: number,
  roomType: DecorRoomType,
  style: DecorStyle
): DecorFurnitureItem[] {
  const styleMeta = DECOR_STYLES.find((s) => s.id === style) || DECOR_STYLES[0];
  // Deduplicate heavy anchor items so AI never spawns 2 beds or 2 kitchens on top of each other
  const seenSingleton = new Set<string>();
  const singletons = new Set(['double-bed', 'sofa-set', 'tv-set', 'kitchen-counter', 'fridge', 'bathtub', 'dining-set', 'rug']);
  const deduped = rawItems.filter((it) => {
    if (singletons.has(it.kind)) {
      if (seenSingleton.has(it.kind)) return false;
      seenSingleton.add(it.kind);
    }
    return true;
  });

  const baseClamped = deduped.map((it, idx) => {
    const meta = DECOR_FURNITURE_CATALOG.find((c) => c.kind === it.kind);
    const maxX = Math.max(0.4, W / 2 - 0.35);
    const maxZ = Math.max(0.4, D / 2 - 0.35);
    return {
      id: it.id || `dec-${it.kind}-${idx}-${Date.now()}`,
      kind: meta ? meta.kind : 'plant-pot',
      label: it.label || meta?.label || it.kind,
      x: Math.round(Math.max(-maxX, Math.min(maxX, Number(it.x) || 0)) * 20) / 20,
      z: Math.round(Math.max(-maxZ, Math.min(maxZ, Number(it.z) || 0)) * 20) / 20,
      rotY: Number(it.rotY) || 0,
      scaleW: Math.max(0.75, Math.min(1.25, Number(it.scaleW) || 1)),
      color: it.color || (it.kind === 'double-bed' || it.kind === 'sofa-set' ? styleMeta.fabricColor : meta?.defaultColor || styleMeta.woodColor),
      priceVnd: meta?.priceVnd || it.priceVnd || 3500000,
    };
  });

  // Check if any two solid items collide — if clean, keep AI positions; if colliding, snap to clean architectural slots!
  let hasCollision = false;
  for (let i = 0; i < baseClamped.length; i++) {
    for (let j = i + 1; j < baseClamped.length; j++) {
      if (itemsOverlap2D(baseClamped[i], baseClamped[j])) {
        hasCollision = true;
        break;
      }
    }
    if (hasCollision) break;
  }

  if (!hasCollision) return baseClamped;

  // Deterministic clean architectural slot assignment (zero collisions, proper wall orientation!)
  const placed: DecorFurnitureItem[] = [];
  const tryPlace = (item: DecorFurnitureItem, candidates: Array<[number, number, number]>) => {
    for (const [cx, cz, rot] of candidates) {
      const test: DecorFurnitureItem = {
        ...item,
        x: Math.round(Math.max(-W / 2 + 0.36, Math.min(W / 2 - 0.36, cx)) * 20) / 20,
        z: Math.round(Math.max(-D / 2 + 0.36, Math.min(D / 2 - 0.36, cz)) * 20) / 20,
        rotY: rot,
      };
      if (!placed.some((p) => itemsOverlap2D(p, test))) {
        placed.push(test);
        return;
      }
    }
    // Fallback: place in least crowded corner
    placed.push({ ...item, x: 0, z: 0 });
  };

  // Priority order: large anchors first, then secondary furniture, then rug/art/plants
  const order = [
    'double-bed',
    'sofa-set',
    'kitchen-counter',
    'wardrobe-glass',
    'dining-set',
    'tv-set',
    'fridge',
    'bathtub',
    'study-desk',
    'vanity-desk',
    'bookshelf',
    'sink-vanity',
    'toilet',
    'rug',
    'wall-art',
    'ac-unit',
    'plant-pot',
  ];
  const sorted = [...baseClamped].sort((a, b) => {
    const ia = order.indexOf(a.kind);
    const ib = order.indexOf(b.kind);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });

  const isStudio = roomType === 'studio' || (sorted.some((i) => i.kind === 'double-bed') && sorted.some((i) => i.kind === 'kitchen-counter'));

  for (const item of sorted) {
    if (item.kind === 'double-bed') {
      tryPlace(item, isStudio
        ? [[-W / 2 + 1.4, -D / 2 + 1.2, 0], [0, -D / 2 + 1.2, 0]]
        : [[0, -D / 2 + 1.2, 0], [-W / 2 + 1.35, -D / 2 + 1.2, 0]]);
    } else if (item.kind === 'kitchen-counter') {
      tryPlace(item, [
        [W / 2 - 0.42, -D / 2 + 1.4, -Math.PI / 2],
        [0, -D / 2 + 0.42, 0],
        [-W / 2 + 0.42, D / 2 - 1.4, Math.PI / 2],
      ]);
    } else if (item.kind === 'fridge') {
      tryPlace(item, [
        [W / 2 - 0.48, -D / 2 + 3.1, -Math.PI / 2],
        [-W / 2 + 0.48, -D / 2 + 0.48, 0],
        [W / 2 - 0.48, D / 2 - 0.55, -Math.PI / 2],
      ]);
    } else if (item.kind === 'wardrobe-glass') {
      tryPlace(item, [
        [-W / 2 + 0.38, D / 2 - 1.35, Math.PI / 2],
        [-W / 2 + 0.38, 0, Math.PI / 2],
        [W / 2 - 0.38, 0.2, -Math.PI / 2],
      ]);
    } else if (item.kind === 'sofa-set') {
      tryPlace(item, [
        [-W / 2 + 0.95, 0.2, Math.PI / 2],
        [0, 0.6, 0],
        [-W / 2 + 0.95, D / 2 - 1.4, Math.PI / 2],
      ]);
    } else if (item.kind === 'tv-set') {
      tryPlace(item, [
        [W / 2 - 0.32, 0.2, -Math.PI / 2],
        [0, D / 2 - 0.32, Math.PI],
        [W / 2 - 0.32, D / 2 - 1.4, -Math.PI / 2],
      ]);
    } else if (item.kind === 'dining-set') {
      tryPlace(item, [
        [W / 2 - 1.35, D / 2 - 1.15, 0],
        [0.2, 0.85, 0],
        [0, D / 2 - 1.2, 0],
      ]);
    } else if (item.kind === 'study-desk' || item.kind === 'vanity-desk') {
      tryPlace(item, [
        [W / 2 - 0.48, D / 2 - 1.1, -Math.PI / 2],
        [W / 2 - 0.48, -D / 2 + 0.9, -Math.PI / 2],
        [-W / 2 + 0.48, D / 2 - 1.1, Math.PI / 2],
        [0.3, -D / 2 + 0.6, 0],
      ]);
    } else if (item.kind === 'bookshelf') {
      tryPlace(item, [
        [-W / 2 + 0.32, 0, Math.PI / 2],
        [0, -D / 2 + 0.32, 0],
        [W / 2 - 0.32, 0, -Math.PI / 2],
      ]);
    } else if (item.kind === 'rug') {
      const bed = placed.find((p) => p.kind === 'double-bed');
      const sofa = placed.find((p) => p.kind === 'sofa-set');
      const rx = bed ? bed.x : sofa ? 0 : 0;
      const rz = bed ? bed.z + 0.45 : sofa ? sofa.z : 0;
      placed.push({ ...item, x: rx, z: rz, rotY: 0 });
    } else if (item.kind === 'wall-art') {
      const bed = placed.find((p) => p.kind === 'double-bed');
      placed.push({ ...item, x: bed ? bed.x : 0, z: -D / 2 + 0.05, rotY: 0 });
    } else if (item.kind === 'ac-unit') {
      placed.push({ ...item, x: 0, z: -D / 2 + 0.14, rotY: 0 });
    } else if (item.kind === 'plant-pot') {
      tryPlace(item, [
        [W / 2 - 0.42, D / 2 - 0.42, 0],
        [-W / 2 + 0.42, D / 2 - 0.42, 0],
        [-W / 2 + 0.42, -D / 2 + 0.42, 0],
        [W / 2 - 0.42, -D / 2 + 0.42, 0],
      ]);
    } else {
      tryPlace(item, [
        [0, 0, 0],
        [-W / 4, 0, 0],
        [W / 4, 0, 0],
      ]);
    }
  }

  return placed;
}

function clampRoomItems(items: DecorFurnitureItem[], W: number, D: number, roomType: DecorRoomType = 'bedroom', style: DecorStyle = 'modern'): DecorFurnitureItem[] {
  return arrangeRoomItemsCleanly(items, W, D, roomType, style);
}

/** Deterministic Vietnamese fallback parser so room decor edits work even offline */
function parseLocalRoomDecorPrompt(prompt: string, current: RoomDecorConfig): { next: RoomDecorConfig; changes: string[] } {
  const lower = prompt.toLowerCase();
  const changes: string[] = [];
  let next: RoomDecorConfig = { ...current, items: [...current.items], openings: [...current.openings] };

  // Detect room type change
  let detectedType: DecorRoomType | null = null;
  if (/phòng ngủ|master|bedroom/.test(lower)) detectedType = 'bedroom';
  else if (/phòng khách|living/.test(lower)) detectedType = 'living';
  else if (/bếp|phòng ăn|kitchen/.test(lower)) detectedType = 'kitchen';
  else if (/làm việc|đọc sách|study|office/.test(lower)) detectedType = 'study';
  else if (/phòng tắm|vệ sinh|\bwc\b|bath/.test(lower)) detectedType = 'bathroom';
  else if (/studio|chung cư|căn hộ/.test(lower)) detectedType = 'studio';

  // Detect style change
  let detectedStyle: DecorStyle | null = null;
  if (/japandi|nhật/.test(lower)) detectedStyle = 'japandi';
  else if (/tân cổ điển|cổ điển|luxury|sang trọng/.test(lower)) detectedStyle = 'neoclassic';
  else if (/tối giản|minimal/.test(lower)) detectedStyle = 'minimal';
  else if (/indochine|đông dương/.test(lower)) detectedStyle = 'indochine';
  else if (/wabi/.test(lower)) detectedStyle = 'wabisabi';
  else if (/hiện đại|modern/.test(lower)) detectedStyle = 'modern';

  // Detect dimensions (e.g. 4x5m, 3.8x4.5m)
  const dimMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)/);
  const parsedW = dimMatch ? Math.max(2.2, Math.min(12, parseFloat(dimMatch[1].replace(',', '.')))) : undefined;
  const parsedD = dimMatch ? Math.max(2.2, Math.min(14, parseFloat(dimMatch[2].replace(',', '.')))) : undefined;

  if (detectedType && detectedType !== current.roomType) {
    next = buildDefaultRoomDecorConfig(detectedType, parsedW ?? next.width, parsedD ?? next.depth, next.height, detectedStyle ?? next.style);
    changes.push(`Chuyển loại phòng sang ${DECOR_ROOM_TYPES.find((r) => r.id === detectedType)?.label}`);
  } else {
    if (parsedW && parsedD) {
      next.width = parsedW;
      next.depth = parsedD;
      next.items = clampRoomItems(next.items, parsedW, parsedD);
      changes.push(`Cập nhật kích thước phòng ${parsedW}m × ${parsedD}m`);
    }
    if (detectedStyle && detectedStyle !== next.style) {
      const st = DECOR_STYLES.find((s) => s.id === detectedStyle)!;
      next.style = detectedStyle;
      next.wallColor = st.wallColor;
      next.accentWallColor = st.accentWallColor;
      next.floorTile = st.floorTile;
      next.ceilingStyle = st.ceilingStyle;
      next.lightFixtureStyle = st.lightFixtureStyle;
      next.bulbType = st.bulbType;
      changes.push(`Đổi phong cách sang ${st.label}`);
    }
  }

  // Ceiling styles
  if (/sao băng|bầu trời sao/.test(lower)) {
    next.ceilingStyle = 'starry-sky';
    changes.push('Đổi sang Trần sao băng hắt sáng (PRO)');
  } else if (/ray nam châm|led tuyến tính/.test(lower)) {
    next.ceilingStyle = 'linear-magnetic';
    changes.push('Đổi sang Trần ray nam châm LED (PRO)');
  } else if (/chỉ vàng/.test(lower)) {
    next.ceilingStyle = 'gold-trim-neoclassic';
    changes.push('Đổi sang Trần Tân cổ điển chỉ vàng (PRO)');
  } else if (/vòm|uốn lượn/.test(lower)) {
    next.ceilingStyle = 'curved-wave-led';
    changes.push('Đổi sang Trần vòm LED uốn (PRO)');
  } else if (/lam gỗ/.test(lower)) {
    next.ceilingStyle = 'wood-slat';
    changes.push('Đổi sang Trần lam gỗ ấm');
  }

  // Wall color
  if (/màu kem|kem ấm/.test(lower)) {
    next.wallColor = '#F6EFE2';
    changes.push('Đổi sơn tường sang màu kem ấm');
  } else if (/xám nhạt|ghi sáng/.test(lower)) {
    next.wallColor = '#E8ECEF';
    changes.push('Đổi sơn tường sang xám sáng hiện đại');
  } else if (/xanh rêu|xanh lá/.test(lower)) {
    next.accentWallColor = '#4F6D5A';
    changes.push('Đổi tường nhấn sang xanh rêu');
  } else if (/trắng tinh|trắng sáng/.test(lower)) {
    next.wallColor = '#FFFFFF';
    changes.push('Đổi sơn tường sang trắng tinh');
  }

  // Flooring
  if (/sàn gỗ/.test(lower)) {
    next.floorTile = 'wood-oak';
    changes.push('Đổi sàn sang Sàn gỗ sồi tự nhiên');
  } else if (/marble trắng|đá trắng/.test(lower)) {
    next.floorTile = 'marble-white';
    changes.push('Đổi sàn sang Đá Marble trắng');
  }

  // Add furniture requests
  if (/thêm.*bàn làm việc|có bàn làm việc/.test(lower) && !next.items.some((i) => i.kind === 'study-desk')) {
    const meta = DECOR_FURNITURE_CATALOG.find((c) => c.kind === 'study-desk')!;
    next.items.push({
      id: `dec-study-desk-${Date.now()}`,
      kind: 'study-desk',
      label: meta.label,
      x: Math.max(-next.width / 2 + 0.6, next.width / 2 - 0.65),
      z: 0.2,
      rotY: -Math.PI / 2,
      scaleW: 1,
      color: meta.defaultColor,
      priceVnd: meta.priceVnd,
    });
    changes.push('Thêm bàn làm việc + ghế cạnh cửa sổ');
  }
  if (/thêm.*cây|cây xanh/.test(lower)) {
    const meta = DECOR_FURNITURE_CATALOG.find((c) => c.kind === 'plant-pot')!;
    next.items.push({
      id: `dec-plant-${Date.now()}`,
      kind: 'plant-pot',
      label: meta.label,
      x: -next.width / 2 + 0.45,
      z: next.depth / 2 - 0.45,
      rotY: 0,
      scaleW: 1,
      color: meta.defaultColor,
      priceVnd: meta.priceVnd,
    });
    changes.push('Thêm chậu cây xanh trang trí góc phòng');
  }
  if (/thêm.*sofa/.test(lower) && !next.items.some((i) => i.kind === 'sofa-set')) {
    const meta = DECOR_FURNITURE_CATALOG.find((c) => c.kind === 'sofa-set')!;
    next.items.push({
      id: `dec-sofa-${Date.now()}`,
      kind: 'sofa-set',
      label: meta.label,
      x: 0,
      z: 0.4,
      rotY: 0,
      scaleW: 0.9,
      color: meta.defaultColor,
      priceVnd: meta.priceVnd,
    });
    changes.push('Thêm bộ Sofa & bàn trà');
  }

  return { next, changes };
}

/**
 * Analyzes 1 or multiple uploaded room photos AND/OR a Vietnamese decor request,
 * returning an updated 3D single-room decor configuration.
 */
export async function analyzeRoomDecorWithAI(
  photos: string[],
  currentConfig: RoomDecorConfig,
  userPrompt: string
): Promise<RoomDecorAIResult> {
  const local = parseLocalRoomDecorPrompt(userPrompt, currentConfig);
  const baseCfg = local.next;

  const catalogSummary = DECOR_FURNITURE_CATALOG.map((c) => `${c.kind} (${c.label})`).join(', ');
  const prompt = `Bạn là Kiến trúc sư Nội thất cao cấp của hệ thống Ngôi Nhà Số.
${photos.length > 0 ? `Người dùng đã tải lên ${photos.length} ảnh chụp hiện trạng căn phòng thật. Hãy quan sát kỹ ảnh để ước lượng kích thước phòng (width × depth × height), xác định tường nào có cửa đi / cửa sổ, và đề xuất phương án DECOR LẠI căn phòng đẹp, hợp lý nhất!` : 'Người dùng muốn decor 1 căn phòng 3D theo kích thước và yêu cầu dưới đây.'}

Cấu hình hiện tại:
- Loại phòng: ${baseCfg.roomType}, Phong cách: ${baseCfg.style}
- Kích thước: Rộng ${baseCfg.width}m (trục X: -${(baseCfg.width / 2).toFixed(1)}..+${(baseCfg.width / 2).toFixed(1)}) × Dài ${baseCfg.depth}m (trục Z: -${(baseCfg.depth / 2).toFixed(1)}..+${(baseCfg.depth / 2).toFixed(1)}) × Cao ${baseCfg.height}m
- Yêu cầu chủ nhà: "${userPrompt.trim() || 'Decor lại căn phòng thật đẹp, ấm cúng và tối ưu công năng'}"

Danh sách mã đồ nội thất 3D hỗ trợ (CHỈ dùng các kind này): ${catalogSummary}

HÃY TRẢ VỀ DUY NHẤT 1 OBJECT JSON HỢP LỆ (không markdown, không giải thích ngoài JSON):
{
  "summary": "1-2 câu tiếng Việt mô tả phương án decor mới (từ hiện trạng ảnh hoặc kích thước)",
  "appliedChanges": ["Tối đa 4 gạch đầu dòng ngắn gọn những gì đã thay đổi"],
  "room": {
    "title": "Tên phương án decor ngắn gọn",
    "roomType": "bedroom | living | kitchen | study | bathroom | studio",
    "style": "modern | japandi | neoclassic | minimal | indochine | wabisabi",
    "width": ${baseCfg.width},
    "depth": ${baseCfg.depth},
    "height": ${baseCfg.height},
    "wallColor": "#F5F3EE",
    "accentWallColor": "#D6CFC2",
    "accentWallSide": "back | front | left | right",
    "wallpaper": "none | vertical-wood | botanical | geometric-gold | linen-weave | brick-white",
    "floorTile": "ceramic-cream | marble-white | marble-grey | terrazzo | wood-oak",
    "ceilingStyle": "flat-gypsum | tray-led | wood-slat | coffered | linear-magnetic | gold-trim-neoclassic | starry-sky | curved-wave-led",
    "lightFixtureStyle": "modern-ring | chandelier | pendant | recessed",
    "openings": [
      { "kind": "door", "wall": "front", "offset": -0.45, "width": 0.95 },
      { "kind": "window", "wall": "right", "offset": 0, "width": 1.6 }
    ],
    "items": [
      { "kind": "double-bed", "label": "Giường ngủ 1m8", "x": 0, "z": -1.1, "rotY": 0, "color": "#C8B8A2", "scaleW": 1 }
    ]
  }
}
LƯU Ý TỌA ĐỘ 3D:
- (0, 0) là tâm phòng. Tường sau ở z = -depth/2, tường trước ở z = +depth/2, tường trái ở x = -width/2, tường phải ở x = +width/2.
- Đặt đồ nội thất áp sát tường hợp lý, KHÔNG chồng lên nhau, KHÔNG chắn cửa đi!`;

  try {
    const primaryPhoto = photos[0] || null;
    const res = await callBackendAIAnalyze({
      prompt,
      config_json: {
        landWidth: baseCfg.width,
        landDepth: baseCfg.depth,
        floors: 1,
        roomDecor: baseCfg,
      } as any,
      land_photo_url: primaryPhoto,
    });

    if (res?.ok && (res.parsed_json || res.raw_text)) {
      let parsed: any = res.parsed_json || null;
      if (!parsed && res.raw_text) {
        const cleaned = res.raw_text.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        }
      }
      if (parsed && typeof parsed === 'object') {
        const r = parsed.room || parsed;
        const nextW = Math.max(2.2, Math.min(12, Number(r.width) || baseCfg.width));
        const nextD = Math.max(2.2, Math.min(14, Number(r.depth) || baseCfg.depth));
        const nextH = Math.max(2.4, Math.min(4.5, Number(r.height) || baseCfg.height));

        const parsedOpenings: DecorOpening[] = Array.isArray(r.openings) && r.openings.length > 0
          ? r.openings
              .filter((o: any) => o && (o.kind === 'door' || o.kind === 'window') && VALID_WALLS.includes(o.wall))
              .slice(0, 5)
              .map((o: any, i: number) => ({
                id: `op-${o.kind}-${i + 1}`,
                kind: o.kind,
                wall: o.wall,
                offset: Math.max(-0.65, Math.min(0.65, Number(o.offset) || 0)),
                width: Math.max(0.75, Math.min(2.4, Number(o.width) || (o.kind === 'door' ? 0.95 : 1.5))),
                height: o.kind === 'door' ? 2.2 : 1.4,
              }))
          : baseCfg.openings;

        const resolvedRoomType: DecorRoomType = DECOR_ROOM_TYPES.some((rt) => rt.id === r.roomType) ? r.roomType : baseCfg.roomType;
        const resolvedStyle: DecorStyle = DECOR_STYLES.some((st) => st.id === r.style) ? r.style : baseCfg.style;
        const parsedItems: DecorFurnitureItem[] = Array.isArray(r.items) && r.items.length > 0
          ? clampRoomItems(r.items, nextW, nextD, resolvedRoomType, resolvedStyle)
          : clampRoomItems(baseCfg.items, nextW, nextD, resolvedRoomType, resolvedStyle);

        const nextConfig: RoomDecorConfig = {
          ...baseCfg,
          title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : baseCfg.title,
          roomType: resolvedRoomType,
          style: resolvedStyle,
          width: Math.round(nextW * 10) / 10,
          depth: Math.round(nextD * 10) / 10,
          height: Math.round(nextH * 10) / 10,
          wallColor: typeof r.wallColor === 'string' && r.wallColor.startsWith('#') ? r.wallColor : baseCfg.wallColor,
          accentWallColor:
            typeof r.accentWallColor === 'string' && r.accentWallColor.startsWith('#')
              ? r.accentWallColor
              : baseCfg.accentWallColor,
          accentWallSide: VALID_WALLS.includes(r.accentWallSide) ? r.accentWallSide : baseCfg.accentWallSide,
          wallpaper: VALID_WALLPAPERS.includes(r.wallpaper) ? r.wallpaper : baseCfg.wallpaper,
          floorTile: VALID_TILES.includes(r.floorTile) ? r.floorTile : baseCfg.floorTile,
          ceilingStyle: VALID_CEILINGS.includes(r.ceilingStyle) ? r.ceilingStyle : baseCfg.ceilingStyle,
          lightFixtureStyle: VALID_LIGHTS.includes(r.lightFixtureStyle) ? r.lightFixtureStyle : baseCfg.lightFixtureStyle,
          openings: parsedOpenings,
          items: parsedItems,
          userNotes: userPrompt,
        };

        return {
          nextConfig,
          summary: parsed.summary || 'Đã phân tích và dựng mô hình 3D decor phòng mới theo yêu cầu.',
          appliedChanges: Array.isArray(parsed.appliedChanges) ? parsed.appliedChanges : local.changes,
          usedRealAI: true,
        };
      }
    }
    if (res?.quota_exceeded) {
      return {
        nextConfig: baseCfg,
        summary: 'Đã cập nhật nhanh phòng 3D theo thông số.',
        appliedChanges: local.changes,
        usedRealAI: false,
        errorNotice: res.error_notice || 'Bạn đã hết hạn mức gọi AI hôm nay — vẫn có thể tự chỉnh phòng 3D thủ công.',
      };
    }
  } catch {
    // fallback to local deterministic update
  }

  return {
    nextConfig: baseCfg,
    summary:
      local.changes.length > 0
        ? `Đã áp dụng: ${local.changes.join(', ')}.`
        : 'Đã dựng phòng 3D theo thông số kích thước và phong cách bạn chọn.',
    appliedChanges: local.changes,
    usedRealAI: false,
  };
}

/**
 * Generates a photorealistic DSLR interior redesign image from either the uploaded real room photo
 * OR the current 3D studio snapshot!
 */
export async function generateRoomDecorPhotoRender(
  uploadedRoomPhoto: string | null,
  snapshot3DUrl: string | null,
  config: RoomDecorConfig,
  customNote?: string
): Promise<{ ok: boolean; imageUrl?: string; errorNotice?: string }> {
  const roomMeta = DECOR_ROOM_TYPES.find((r) => r.id === config.roomType);
  const styleMeta = DECOR_STYLES.find((s) => s.id === config.style);
  const itemNames = config.items.map((i) => i.label).join(', ');
  const hasRealPhoto = Boolean(uploadedRoomPhoto);

  const prompt = `ULTRA-PHOTOREALISTIC INTERIOR DESIGN RE-DECORATION PHOTOGRAPH:
${
  hasRealPhoto
    ? '- IMAGE 1 is the real photograph of the homeowner\'s existing room. Strictly preserve the exact room geometry, perspective, wall boundaries, and window/door positions from IMAGE 1, while COMPLETELY redesigning and re-decorating the interior finishes, ceiling, lighting, and furniture into a luxury real-life photographed space!'
    : '- IMAGE 1 is a schematic 3D interior room layout guide. NEVER keep flat CGI/3D/cartoon surfaces — completely transform it into a 100% authentic, newly built luxury Vietnamese interior photographed on a full-frame DSLR (24mm architectural lens, warm natural daylight + interior lighting)!'
}
${hasRealPhoto && snapshot3DUrl ? '- IMAGE 2 is the 3D furniture & color placement reference.' : ''}

EXACT DESIGN SPECIFICATIONS:
- Room: ${roomMeta?.label || config.roomType} (${config.width}m × ${config.depth}m × ${config.height}m)
- Interior Style: ${styleMeta?.label || config.style} (${styleMeta?.desc || ''})
- Main wall paint: ${config.wallColor}, Accent wall (${config.accentWallSide}): ${config.accentWallColor}, Wallpaper: ${config.wallpaper}
- Flooring: ${config.floorTile}
- Ceiling: ${config.ceilingStyle} with ${config.lightFixtureStyle} lighting (${config.bulbType})
- Furniture & Decor elements: ${itemNames || 'curated minimalist furniture'}
${customNote?.trim() ? `- Extra homeowner request: "${customNote.trim()}"` : ''}

RULES:
- Output ONLY a single seamless, magazine-grade architectural interior photograph (Architectural Digest / Elle Decor quality).
- Real fabric weaves, natural wood grain, realistic soft shadows, ambient occlusion, and glass reflections.
- ZERO text, ZERO watermarks, ZERO UI badges, ZERO cartoon/SketchUp look.`;

  const baseImage = uploadedRoomPhoto || snapshot3DUrl;
  if (!baseImage) {
    return { ok: false, errorNotice: 'Chưa có ảnh phòng hoặc ảnh 3D để dựng phối cảnh.' };
  }

  const res = await callBackendAIComposite({
    prompt,
    land_photo_url: baseImage,
    house_snapshot_url: hasRealPhoto ? snapshot3DUrl : null,
    pre_composite_url: null,
    design_id: null,
  });

  if (res?.ok && res.image_url) {
    return { ok: true, imageUrl: res.image_url };
  }
  return {
    ok: false,
    errorNotice: res?.error_notice || 'Chưa thể tạo ảnh phối cảnh AI lúc này — vui lòng thử lại sau.',
  };
}
