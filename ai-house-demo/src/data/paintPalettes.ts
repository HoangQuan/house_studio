import { PaintConfig, PaintSwatch, PaintZone } from '../types/house';

export const PAINT_SWATCHES: PaintSwatch[] = [
  // Dulux
  { id: 'dl-white-lily', brand: 'Dulux', code: '30GY 88/014', name: 'Trắng Sứ (White Lily)', hex: '#F4F3EE', tone: 'neutral' },
  { id: 'dl-warm-cream', brand: 'Dulux', code: '40YY 83/075', name: 'Kem Ấm (Warm Cream)', hex: '#EFE6D5', tone: 'warm' },
  { id: 'dl-sandstone', brand: 'Dulux', code: '30YY 68/108', name: 'Vàng Cát (Sandstone)', hex: '#DDD0B8', tone: 'warm' },
  { id: 'dl-mist-grey', brand: 'Dulux', code: '30BB 62/044', name: 'Xám Sương (Mist Grey)', hex: '#C8CFD4', tone: 'cool' },
  { id: 'dl-slate-grey', brand: 'Dulux', code: '30BB 16/031', name: 'Xám Ghi Đậm (Slate)', hex: '#525B63', tone: 'dark' },
  { id: 'dl-charcoal', brand: 'Dulux', code: '00NN 13/000', name: 'Than Chì (Charcoal)', hex: '#35383B', tone: 'dark' },

  // Jotun
  { id: 'jt-classic-white', brand: 'Jotun', code: '9918', name: 'Trắng Tinh Khiết (Classic White)', hex: '#F7F7F5', tone: 'neutral' },
  { id: 'jt-frosted-almond', brand: 'Jotun', code: '1140', name: 'Hạnh Nhân Sáng (Sand)', hex: '#E5DAC8', tone: 'warm' },
  { id: 'jt-soothing-beige', brand: 'Jotun', code: '12075', name: 'Be Dịu Nhẹ (Soothing Beige)', hex: '#CFC3B0', tone: 'warm' },
  { id: 'jt-sage-green', brand: 'Jotun', code: '8252', name: 'Xanh Xô Thơm (Green Harmony)', hex: '#94A187', tone: 'cool' },
  { id: 'jt-nordic-blue', brand: 'Jotun', code: '5030', name: 'Xanh Bắc Âu (St. Pauls Blue)', hex: '#546873', tone: 'cool' },
  { id: 'jt-terracotta', brand: 'Jotun', code: '20120', name: 'Đất Nung Nhẹ (Organic Red)', hex: '#A56953', tone: 'warm' },

  // Nippon
  { id: 'np-ivory', brand: 'Nippon', code: 'OW 023', name: 'Trắng Ngà (Ivory Mist)', hex: '#F3EFE6', tone: 'warm' },
  { id: 'np-ash-grey', brand: 'Nippon', code: 'NP N 1995 P', name: 'Xám Tro Nhẹ (Ash Grey)', hex: '#B9BDC0', tone: 'neutral' },
  { id: 'np-warm-taupe', brand: 'Nippon', code: 'NP N 1916 T', name: 'Nâu Xám (Warm Taupe)', hex: '#8F8275', tone: 'warm' },
  { id: 'np-espresso', brand: 'Nippon', code: 'NP N 1875 A', name: 'Nâu Cà Phê (Espresso)', hex: '#4B3E36', tone: 'dark' },
  { id: 'np-deep-navy', brand: 'Nippon', code: 'NP PB 1506 A', name: 'Xanh Navy Đậm (Deep Navy)', hex: '#2F3E4E', tone: 'dark' },
  { id: 'np-tile-red', brand: 'Nippon', code: 'NP R 1295 A', name: 'Đỏ Ngói (Tile Red)', hex: '#8C3B2B', tone: 'warm' },
];

export const PAINT_ZONE_LABELS: Record<PaintZone, { label: string; desc: string }> = {
  mainWall: { label: 'Tường chính', desc: 'Mảng tường ngoại thất chủ đạo' },
  accentWall: { label: 'Tường nhấn', desc: 'Khối lồi, cột, mảng nhấn mặt tiền' },
  trim: { label: 'Viền & Phào chỉ', desc: 'Chỉ ban công, viền mái, khung cửa' },
  roof: { label: 'Mái nhà', desc: 'Ngói mái Nhật/Thái hoặc viền mái bằng' },
  gate: { label: 'Cổng & Hàng rào', desc: 'Cổng chính và tường rào trước nhà' },
};

export interface PaintPreset {
  id: string;
  name: string;
  description: string;
  paint: PaintConfig;
}

const byId = (id: string): PaintSwatch =>
  PAINT_SWATCHES.find((s) => s.id === id) || PAINT_SWATCHES[0];

export const PAINT_PRESETS: PaintPreset[] = [
  {
    id: 'modern-minimal',
    name: 'Hiện đại Trắng Sứ - Kem Cát',
    description: 'Sáng sủa, thanh lịch, rất được chủ nhà Việt ưa chuộng',
    paint: {
      mainWall: byId('dl-white-lily'),
      accentWall: byId('dl-sandstone'),
      trim: byId('jt-classic-white'),
      roof: byId('jt-nordic-blue'),
      gate: byId('np-warm-taupe'),
    },
  },
  {
    id: 'warm-japandi',
    name: 'Mái Nhật Kem Ấm - Nâu Gỗ',
    description: 'Ấm cúng, sáng thoáng, gần gũi thiên nhiên',
    paint: {
      mainWall: byId('dl-warm-cream'),
      accentWall: byId('jt-soothing-beige'),
      trim: byId('np-ivory'),
      roof: byId('np-warm-taupe'),
      gate: byId('np-warm-taupe'),
    },
  },
  {
    id: 'neoclassical-luxury',
    name: 'Tân cổ điển Vàng Kem - Trắng Ngà',
    description: 'Quý phái, nổi bật phào chỉ trắng sáng và hệ cột',
    paint: {
      mainWall: byId('jt-frosted-almond'),
      accentWall: byId('dl-sandstone'),
      trim: byId('jt-classic-white'),
      roof: byId('jt-nordic-blue'),
      gate: byId('np-warm-taupe'),
    },
  },
  {
    id: 'tropical-sage',
    name: 'Nhiệt đới Xanh Xô Thơm - Ngói Đỏ',
    description: 'Tươi sáng, nổi bật giữa cây xanh & ánh nắng',
    paint: {
      mainWall: byId('np-ivory'),
      accentWall: byId('jt-sage-green'),
      trim: byId('jt-classic-white'),
      roof: byId('np-tile-red'),
      gate: byId('np-warm-taupe'),
    },
  },
];

export const DEFAULT_PAINT_CONFIG: PaintConfig = PAINT_PRESETS[0].paint;

/**
 * Generates a realistic-looking sample empty land plot photo (data URL)
 * so users can test the full workflow in 1 click without uploading a file.
 */
export type LandPhotoPreset = 'townhouse' | 'villa' | 'garden';

export const REAL_LAND_PHOTOS: Record<LandPhotoPreset, { url: string; label: string }> = {
  townhouse: { url: '/static/lands/land-townhouse.jpg', label: 'Đất nhà phố' },
  villa: { url: '/static/lands/land-villa.jpg', label: 'Đất biệt thự' },
  garden: { url: '/static/lands/land-garden.jpg', label: 'Đất nhà vườn' },
};

export function getRecommendedLandPreset(cfg: {
  landWidth: number;
  floors: number;
  houseShape?: string;
}): LandPhotoPreset {
  if ((cfg.floors === 1 && cfg.landWidth >= 9) || cfg.landWidth >= 11.5) {
    return 'garden';
  }
  if (cfg.landWidth >= 7.5 || cfg.houseShape === 'l-shape') {
    return 'villa';
  }
  return 'townhouse';
}

export function createSampleLandPhotoDataUrl(preset: LandPhotoPreset = 'townhouse'): string {
  return REAL_LAND_PHOTOS[preset].url;
}
