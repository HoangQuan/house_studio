import { BulbType, CeilingStyle, FloorTileType, LightFixtureStyle, WallpaperPattern } from './house';

export type DecorRoomType = 'bedroom' | 'living' | 'kitchen' | 'study' | 'bathroom' | 'studio';

export type DecorStyle = 'modern' | 'japandi' | 'neoclassic' | 'minimal' | 'indochine' | 'wabisabi';

export type DecorWallSide = 'back' | 'front' | 'left' | 'right';

export interface DecorOpening {
  id: string;
  kind: 'door' | 'window';
  wall: DecorWallSide;
  /** Normalized offset along wall (-0.7 .. +0.7, 0 = center) */
  offset: number;
  width: number;
  height?: number;
}

export interface DecorFurnitureItem {
  id: string;
  kind: string;
  label: string;
  /** Local room coordinates in meters (0,0 = room center) */
  x: number;
  z: number;
  rotY: number;
  scaleW?: number;
  color?: string;
  priceVnd?: number;
}

export interface RoomDecorConfig {
  title: string;
  roomType: DecorRoomType;
  style: DecorStyle;
  width: number; // X (meters, 2.2 - 12)
  depth: number; // Z (meters, 2.2 - 14)
  height: number; // Y (meters, 2.4 - 4.5)
  wallColor: string;
  accentWallColor: string;
  accentWallSide: DecorWallSide;
  wallpaper: WallpaperPattern;
  floorTile: FloorTileType;
  ceilingStyle: CeilingStyle;
  ceilingColor: string;
  lightFixtureStyle: LightFixtureStyle;
  bulbType: BulbType;
  lightsOn: boolean;
  lightIntensity: number;
  openings: DecorOpening[];
  items: DecorFurnitureItem[];
  userNotes: string;
}

export const DECOR_ROOM_TYPES: Array<{
  id: DecorRoomType;
  label: string;
  emoji: string;
  defaultW: number;
  defaultD: number;
}> = [
  { id: 'bedroom', label: 'Phòng ngủ', emoji: '🛏️', defaultW: 4.0, defaultD: 4.6 },
  { id: 'living', label: 'Phòng khách', emoji: '🛋️', defaultW: 4.8, defaultD: 5.6 },
  { id: 'kitchen', label: 'Bếp & Phòng ăn', emoji: '🍽️', defaultW: 4.2, defaultD: 4.8 },
  { id: 'study', label: 'Phòng làm việc', emoji: '💻', defaultW: 3.4, defaultD: 4.0 },
  { id: 'bathroom', label: 'Phòng tắm / WC', emoji: '🛁', defaultW: 2.6, defaultD: 3.4 },
  { id: 'studio', label: 'Studio / Chung cư', emoji: '🏢', defaultW: 5.2, defaultD: 6.4 },
];

export const DECOR_STYLES: Array<{
  id: DecorStyle;
  label: string;
  desc: string;
  wallColor: string;
  accentWallColor: string;
  floorTile: FloorTileType;
  ceilingStyle: CeilingStyle;
  lightFixtureStyle: LightFixtureStyle;
  bulbType: BulbType;
  woodColor: string;
  fabricColor: string;
}> = [
  {
    id: 'modern',
    label: 'Hiện đại Luxury',
    desc: 'Tông trung tính sang trọng, kính & kim loại đen',
    wallColor: '#F5F3EE',
    accentWallColor: '#D6CFC2',
    floorTile: 'marble-white',
    ceilingStyle: 'tray-led',
    lightFixtureStyle: 'modern-ring',
    bulbType: 'neutral-4000k',
    woodColor: '#7C583B',
    fabricColor: '#5B6470',
  },
  {
    id: 'japandi',
    label: 'Japandi Ấm áp',
    desc: 'Gỗ sồi sáng, vải linen kem, tối giản tinh tế',
    wallColor: '#F7F3EA',
    accentWallColor: '#E6DCCB',
    floorTile: 'wood-oak',
    ceilingStyle: 'wood-slat',
    lightFixtureStyle: 'pendant',
    bulbType: 'warm-3000k',
    woodColor: '#C49A6C',
    fabricColor: '#D8CFC2',
  },
  {
    id: 'neoclassic',
    label: 'Tân cổ điển',
    desc: 'Phào chỉ thanh lịch, đèn chùm đồng, tông kem vàng',
    wallColor: '#FAF6EE',
    accentWallColor: '#E9DFCE',
    floorTile: 'marble-white',
    ceilingStyle: 'coffered',
    lightFixtureStyle: 'chandelier',
    bulbType: 'warm-3000k',
    woodColor: '#6E472B',
    fabricColor: '#C9B99B',
  },
  {
    id: 'minimal',
    label: 'Tối giản Minimal',
    desc: 'Sạch thoáng, ít chi tiết, ánh sáng trắng tự nhiên',
    wallColor: '#F8FAFC',
    accentWallColor: '#E2E8F0',
    floorTile: 'marble-grey',
    ceilingStyle: 'flat-gypsum',
    lightFixtureStyle: 'recessed',
    bulbType: 'cool-6500k',
    woodColor: '#94A3B8',
    fabricColor: '#64748B',
  },
  {
    id: 'indochine',
    label: 'Indochine Đông Dương',
    desc: 'Gỗ trầm đậm, gạch bông/terrazzo, xanh rêu sang trọng',
    wallColor: '#F6F0E2',
    accentWallColor: '#4F6D5A',
    floorTile: 'terrazzo',
    ceilingStyle: 'wood-slat',
    lightFixtureStyle: 'chandelier',
    bulbType: 'warm-3000k',
    woodColor: '#4A2E1E',
    fabricColor: '#3F6250',
  },
  {
    id: 'wabisabi',
    label: 'Wabi-Sabi Tự nhiên',
    desc: 'Sơn hiệu ứng đất nung/kem cát, nội thất mộc mạc',
    wallColor: '#EFE8DC',
    accentWallColor: '#CBBBA6',
    floorTile: 'ceramic-cream',
    ceilingStyle: 'flat-gypsum',
    lightFixtureStyle: 'pendant',
    bulbType: 'warm-3000k',
    woodColor: '#9C7A54',
    fabricColor: '#B8A896',
  },
];

export const DECOR_FURNITURE_CATALOG: Array<{
  kind: string;
  label: string;
  emoji: string;
  defaultColor: string;
  priceVnd: number;
  rooms: DecorRoomType[];
}> = [
  { kind: 'double-bed', label: 'Giường ngủ 1m8', emoji: '🛏️', defaultColor: '#C8B8A2', priceVnd: 14500000, rooms: ['bedroom', 'studio'] },
  { kind: 'wardrobe-glass', label: 'Tủ quần áo cánh kính', emoji: '🚪', defaultColor: '#5A4332', priceVnd: 18000000, rooms: ['bedroom', 'studio'] },
  { kind: 'vanity-desk', label: 'Bàn trang điểm', emoji: '🪞', defaultColor: '#D6C4AE', priceVnd: 5200000, rooms: ['bedroom'] },
  { kind: 'sofa-set', label: 'Bộ Sofa + Bàn trà', emoji: '🛋️', defaultColor: '#6E7B85', priceVnd: 22000000, rooms: ['living', 'studio'] },
  { kind: 'tv-set', label: 'Kệ TV & Tivi 65"', emoji: '📺', defaultColor: '#3B322C', priceVnd: 19500000, rooms: ['living', 'bedroom', 'studio'] },
  { kind: 'dining-set', label: 'Bàn ăn 4–6 ghế', emoji: '🍽️', defaultColor: '#8B5E3C', priceVnd: 13500000, rooms: ['kitchen', 'living', 'studio'] },
  { kind: 'kitchen-counter', label: 'Hệ tủ bếp chữ I', emoji: '🍳', defaultColor: '#E5DFD3', priceVnd: 28000000, rooms: ['kitchen', 'studio'] },
  { kind: 'fridge', label: 'Tủ lạnh 2 cánh', emoji: '🧊', defaultColor: '#CBD5E1', priceVnd: 16000000, rooms: ['kitchen', 'studio'] },
  { kind: 'study-desk', label: 'Bàn làm việc + Ghế', emoji: '💻', defaultColor: '#A67C52', priceVnd: 6800000, rooms: ['study', 'bedroom', 'studio'] },
  { kind: 'bookshelf', label: 'Kệ sách / Tủ trưng bày', emoji: '📚', defaultColor: '#7C583B', priceVnd: 7500000, rooms: ['study', 'living', 'bedroom'] },
  { kind: 'bathtub', label: 'Bồn tắm nằm', emoji: '🛁', defaultColor: '#F8FAFC', priceVnd: 14000000, rooms: ['bathroom'] },
  { kind: 'sink-vanity', label: 'Tủ chậu Lavabo + Gương', emoji: '🚰', defaultColor: '#C49A6C', priceVnd: 6500000, rooms: ['bathroom'] },
  { kind: 'toilet', label: 'Bồn cầu liền khối', emoji: '🚽', defaultColor: '#FFFFFF', priceVnd: 5800000, rooms: ['bathroom'] },
  { kind: 'plant-pot', label: 'Chậu cây trang trí', emoji: '🪴', defaultColor: '#4D7C4D', priceVnd: 1200000, rooms: ['living', 'bedroom', 'study', 'kitchen', 'studio', 'bathroom'] },
  { kind: 'rug', label: 'Thảm trải sàn', emoji: '🧶', defaultColor: '#DFD6C7', priceVnd: 3200000, rooms: ['living', 'bedroom', 'study', 'studio'] },
  { kind: 'wall-art', label: 'Tranh treo tường nghệ thuật', emoji: '🖼️', defaultColor: '#64748B', priceVnd: 2400000, rooms: ['living', 'bedroom', 'study', 'kitchen', 'studio'] },
  { kind: 'ac-unit', label: 'Điều hòa treo tường', emoji: '❄️', defaultColor: '#F8FAFC', priceVnd: 11500000, rooms: ['living', 'bedroom', 'study', 'studio'] },
];

export function buildDefaultRoomDecorConfig(
  roomType: DecorRoomType = 'bedroom',
  rawW?: number,
  rawD?: number,
  rawH = 3.1,
  style: DecorStyle = 'japandi'
): RoomDecorConfig {
  const roomMeta = DECOR_ROOM_TYPES.find((r) => r.id === roomType) || DECOR_ROOM_TYPES[0];
  const styleMeta = DECOR_STYLES.find((s) => s.id === style) || DECOR_STYLES[0];
  const W = Math.max(2.2, Math.min(12, Math.round((rawW ?? roomMeta.defaultW) * 10) / 10));
  const D = Math.max(2.2, Math.min(14, Math.round((rawD ?? roomMeta.defaultD) * 10) / 10));
  const H = Math.max(2.4, Math.min(4.5, Math.round(rawH * 10) / 10));

  const openings: DecorOpening[] = [
    { id: 'op-door-1', kind: 'door', wall: 'front', offset: -0.45, width: roomType === 'bathroom' ? 0.8 : 0.95, height: 2.2 },
    { id: 'op-win-1', kind: 'window', wall: 'right', offset: 0, width: Math.min(2.0, Math.max(1.0, D * 0.38)), height: 1.4 },
  ];

  const items: DecorFurnitureItem[] = [];
  const addItem = (
    kind: string,
    x: number,
    z: number,
    rotY = 0,
    color?: string,
    scaleW = 1
  ) => {
    const meta = DECOR_FURNITURE_CATALOG.find((c) => c.kind === kind);
    const padX = Math.max(0.35, W / 2 - 0.35);
    const padZ = Math.max(0.35, D / 2 - 0.35);
    items.push({
      id: `dec-${kind}-${items.length + 1}`,
      kind,
      label: meta?.label || kind,
      x: Math.round(Math.max(-padX, Math.min(padX, x)) * 20) / 20,
      z: Math.round(Math.max(-padZ, Math.min(padZ, z)) * 20) / 20,
      rotY,
      scaleW,
      color: color || meta?.defaultColor,
      priceVnd: meta?.priceVnd || 3500000,
    });
  };

  if (roomType === 'bedroom') {
    addItem('double-bed', 0, -D / 2 + 1.15, 0, styleMeta.fabricColor);
    addItem('wardrobe-glass', -W / 2 + 0.42, -0.1, Math.PI / 2, styleMeta.woodColor);
    addItem('vanity-desk', W / 2 - 0.45, -D / 2 + 0.7, -Math.PI / 2, styleMeta.woodColor);
    if (D >= 4.0) addItem('tv-set', 0.25, D / 2 - 0.38, Math.PI, styleMeta.woodColor, 0.9);
    addItem('rug', 0, -D / 2 + 1.55, 0, styleMeta.accentWallColor);
    addItem('plant-pot', W / 2 - 0.42, D / 2 - 0.45, 0);
    addItem('wall-art', 0, -D / 2 + 0.06, 0);
  } else if (roomType === 'living') {
    addItem('sofa-set', -W / 2 + 0.95, -0.2, Math.PI / 2, styleMeta.fabricColor);
    addItem('tv-set', W / 2 - 0.38, -0.2, -Math.PI / 2, styleMeta.woodColor, 1.1);
    addItem('rug', 0, -0.2, 0, styleMeta.accentWallColor, 1.15);
    addItem('bookshelf', 0, -D / 2 + 0.35, 0, styleMeta.woodColor);
    addItem('plant-pot', -W / 2 + 0.45, -D / 2 + 0.45, 0);
    addItem('plant-pot', W / 2 - 0.45, D / 2 - 0.45, 0);
    addItem('wall-art', -W / 2 + 0.06, -0.2, Math.PI / 2);
  } else if (roomType === 'kitchen') {
    addItem('kitchen-counter', 0, -D / 2 + 0.42, 0, styleMeta.accentWallColor, Math.min(1.4, Math.max(0.85, (W - 1.1) / 2.6)));
    addItem('fridge', -W / 2 + 0.48, -D / 2 + 0.48, 0);
    addItem('dining-set', 0.15, 0.55, 0, styleMeta.woodColor);
    addItem('plant-pot', W / 2 - 0.4, D / 2 - 0.42, 0);
  } else if (roomType === 'study') {
    addItem('study-desk', 0.2, -D / 2 + 0.65, 0, styleMeta.woodColor);
    addItem('bookshelf', -W / 2 + 0.38, -0.1, Math.PI / 2, styleMeta.woodColor);
    addItem('rug', 0.1, 0.1, 0, styleMeta.accentWallColor, 0.9);
    addItem('plant-pot', W / 2 - 0.4, -D / 2 + 0.42, 0);
    addItem('wall-art', 0.2, -D / 2 + 0.06, 0);
  } else if (roomType === 'bathroom') {
    addItem('bathtub', 0.1, -D / 2 + 0.55, 0);
    addItem('sink-vanity', -W / 2 + 0.38, 0.25, Math.PI / 2, styleMeta.woodColor);
    addItem('toilet', W / 2 - 0.42, 0.45, -Math.PI / 2);
    addItem('plant-pot', -W / 2 + 0.32, -D / 2 + 0.32, 0, undefined, 0.75);
  } else {
    // studio
    addItem('double-bed', -W / 2 + 1.15, -D / 2 + 1.15, 0, styleMeta.fabricColor);
    addItem('wardrobe-glass', W / 2 - 0.42, -D / 2 + 1.1, -Math.PI / 2, styleMeta.woodColor);
    addItem('sofa-set', -W / 2 + 0.95, D / 2 - 1.55, Math.PI / 2, styleMeta.fabricColor, 0.9);
    addItem('tv-set', W / 2 - 0.38, D / 2 - 1.55, -Math.PI / 2, styleMeta.woodColor, 0.9);
    addItem('study-desk', 0.1, -D / 2 + 0.55, 0, styleMeta.woodColor, 0.85);
    addItem('rug', 0, D / 2 - 1.55, 0, styleMeta.accentWallColor);
    addItem('plant-pot', W / 2 - 0.42, D / 2 - 0.45, 0);
  }

  return {
    title: `Decor ${roomMeta.label} ${W}×${D}m (${styleMeta.label})`,
    roomType,
    style,
    width: W,
    depth: D,
    height: H,
    wallColor: styleMeta.wallColor,
    accentWallColor: styleMeta.accentWallColor,
    accentWallSide: 'back',
    wallpaper: 'none',
    floorTile: styleMeta.floorTile,
    ceilingStyle: styleMeta.ceilingStyle,
    ceilingColor: '#FBFBF9',
    lightFixtureStyle: styleMeta.lightFixtureStyle,
    bulbType: styleMeta.bulbType,
    lightsOn: true,
    lightIntensity: 1.1,
    openings,
    items,
    userNotes: '',
  };
}

export interface RoomDecorCostSummary {
  floorAreaM2: number;
  wallAreaM2: number;
  paintAndWallpaperVnd: number;
  flooringVnd: number;
  ceilingAndLightVnd: number;
  furnitureVnd: number;
  totalVnd: number;
}

export function estimateRoomDecorCost(cfg: RoomDecorConfig): RoomDecorCostSummary {
  const floorAreaM2 = Math.round(cfg.width * cfg.depth * 10) / 10;
  const wallAreaM2 = Math.round(2 * (cfg.width + cfg.depth) * cfg.height * 0.88 * 10) / 10;
  const paintUnit = cfg.wallpaper && cfg.wallpaper !== 'none' ? 280000 : 120000;
  const paintAndWallpaperVnd = Math.round(wallAreaM2 * paintUnit);
  const floorUnit =
    cfg.floorTile === 'wood-oak'
      ? 520000
      : cfg.floorTile === 'marble-white' || cfg.floorTile === 'marble-grey'
      ? 650000
      : 380000;
  const flooringVnd = Math.round(floorAreaM2 * floorUnit);
  const isProCeiling =
    cfg.ceilingStyle === 'linear-magnetic' ||
    cfg.ceilingStyle === 'gold-trim-neoclassic' ||
    cfg.ceilingStyle === 'starry-sky' ||
    cfg.ceilingStyle === 'curved-wave-led';
  const ceilingUnit = isProCeiling ? 680000 : cfg.ceilingStyle === 'wood-slat' ? 540000 : 320000;
  const ceilingAndLightVnd = Math.round(floorAreaM2 * ceilingUnit + 4500000);
  const furnitureVnd = cfg.items.reduce((sum, it) => sum + (it.priceVnd || 3500000), 0);
  return {
    floorAreaM2,
    wallAreaM2,
    paintAndWallpaperVnd,
    flooringVnd,
    ceilingAndLightVnd,
    furnitureVnd,
    totalVnd: paintAndWallpaperVnd + flooringVnd + ceilingAndLightVnd + furnitureVnd,
  };
}
