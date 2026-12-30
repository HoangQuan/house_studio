import { HouseConfig } from '../../types/house';
import { DesignProgram, EngineDesign, FeatureCode, RouteDecision } from './types';
import { buildEngineDesign, selectTypologyId } from './typologies';
import { validateEngineDesign } from './validator';

const FEATURE_KEYWORDS: Array<[string, FeatureCode]> = [
  ['phòng thờ', 'phong_tho'],
  ['hồ bơi', 'ho_boi'],
  ['bể bơi', 'ho_boi'],
  ['thang máy', 'thang_may'],
  ['tầng lửng', 'tang_lung'],
  ['bán hầm', 'ban_ham'],
  ['sân phơi', 'san_phoi'],
  ['gara', 'gara'],
  ['ban công', 'ban_cong'],
  ['chữ l', 'chu_l'],
  ['sân vườn', 'san_vuon'],
  ['phòng làm việc', 'phong_lam_viec'],
  ['giếng trời', 'gieng_troi'],
];

export function estimateMaxBedrooms(lotW: number, lotD: number, floors: number): number {
  const usable = lotW * lotD * 0.78 * Math.max(1, floors);
  return Math.max(1, Math.floor((usable - 34) / 13));
}

export function extractFeaturesFromText(prompt: string): FeatureCode[] {
  const lower = (prompt || '').toLowerCase();
  const out = new Set<FeatureCode>();
  for (const [kw, code] of FEATURE_KEYWORDS) {
    if (lower.includes(kw)) out.add(code);
  }
  return Array.from(out);
}

export function houseConfigToProgram(config: HouseConfig): DesignProgram {
  const features = extractFeaturesFromText(config.userNotes || '');
  const featSet = new Set<FeatureCode>(features);
  if (config.hasElevator) featSet.add('thang_may');
  if (config.hasPool) featSet.add('ho_boi');
  if (config.hasGarage) featSet.add('gara');
  if (config.hasBalcony) featSet.add('ban_cong');
  if (config.hasGarden) featSet.add('san_vuon');
  if (config.hasBasement) featSet.add('ban_ham');
  if (config.hasMezzanine) featSet.add('tang_lung');
  if (config.houseShape === 'l-shape') featSet.add('chu_l');

  return {
    lotW: config.landWidth,
    lotD: config.landDepth,
    frontYard: config.frontSetback,
    rearYard: config.rearSetback,
    floors: config.floors,
    bedrooms: config.bedrooms,
    bathrooms: config.bathrooms,
    features: Array.from(featSet),
    style: config.style,
    hasElevator: Boolean(config.hasElevator || featSet.has('thang_may')),
    hasBalcony: Boolean(config.hasBalcony || featSet.has('ban_cong')),
    hasPool: Boolean(config.hasPool || featSet.has('ho_boi')),
    hasGarage: Boolean(config.hasGarage || featSet.has('gara')),
    hasLightwell: featSet.has('gieng_troi'),
    hasAltar: featSet.has('phong_tho'),
    hasBasement: Boolean(config.hasBasement),
    hasMezzanine: Boolean(config.hasMezzanine),
    altarFloor: config.altarFloor,
    roofType: config.roofType,
    houseShape: config.houseShape || (featSet.has('chu_l') ? 'l-shape' : 'rectangle'),
    landPolygon: config.landPolygon,
    sideWindowCount: config.sideWindowCount,
    hallwayWidth: config.interior?.hallwayWidth,
    wcWidth: config.interior?.wcWidth,
  };
}

/**
 * Evaluates a DesignProgram (from Step 1 UI, Prompt, or Gemini JSON)
 * and routes it cleanly to a validated typology with transparent adjustments & warnings.
 */
export function routeProgram(program: DesignProgram): {
  decision: RouteDecision;
  design: EngineDesign | null;
} {
  const adjustments: string[] = [];
  const warnings: string[] = [];

  const capacity = estimateMaxBedrooms(program.lotW, program.lotD, program.floors);
  const effectiveProgram: DesignProgram = { ...program };

  if (program.bedrooms > capacity) {
    warnings.push(
      `Đất ${program.lotW}×${program.lotD}m (${program.floors} tầng) chỉ đủ ~${capacity} phòng ngủ đạt chuẩn, khó xếp ${program.bedrooms} phòng ngủ. Gợi ý: giảm về ${capacity} PN hoặc tăng thêm tầng.`
    );
    effectiveProgram.bedrooms = capacity;
    adjustments.push(`Tự điều chỉnh tạm về ${capacity} phòng ngủ đạt chuẩn kích thước`);
  }

  if (program.hasGarage && program.frontYard < 4.5) {
    warnings.push('Sân trước nhỏ hơn 4,5m — khó đỗ ô tô thoải mái, nên lùi sân trước thêm hoặc bỏ gara.');
  }

  const typology = selectTypologyId(effectiveProgram);
  if (program.hasPool && typology !== 'biet_thu_ho_boi') {
    warnings.push(
      'Đất/sân trước chưa đủ rộng cho hồ bơi chuẩn (khuyến nghị ngang ≥ 8,5m, sân trước ≥ 4,5m) — tránh vẽ hồ bơi chật.'
    );
  }

  const design = buildEngineDesign(effectiveProgram, typology);
  const report = validateEngineDesign(design);

  if (!report.valid) {
    warnings.push(...report.errors.map((e) => e.message));
    return {
      decision: {
        status: 'NEEDS_CHOICE',
        typology,
        program: effectiveProgram,
        adjustments,
        warnings,
        validatorReport: report,
      },
      design: null,
    };
  }

  if (report.warnings.length > 0) {
    warnings.push(...report.warnings.map((w) => w.message));
  }

  const status =
    adjustments.length > 0 || warnings.length > 0 ? 'GENERATE_WITH_ADJUSTMENTS' : 'GENERATE';

  return {
    decision: {
      status,
      typology,
      program: effectiveProgram,
      adjustments,
      warnings,
      validatorReport: report,
    },
    design,
  };
}

/**
 * Convenience helper matching prompt_router.py for testing Vietnamese prompts directly.
 */
export function routeVietnamesePrompt(prompt: string): {
  decision: RouteDecision;
  design: EngineDesign | null;
} {
  const p = prompt.toLowerCase().replace(/,/g, '.');
  const dimMatch = p.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/);
  const lotW = dimMatch ? parseFloat(dimMatch[1]) : 0;
  const lotD = dimMatch ? parseFloat(dimMatch[2]) : 0;
  let floors = p.includes('cấp 4') ? 1 : 0;
  const flMatch = p.match(/(\d+)\s*tầng/);
  if (flMatch) floors = parseInt(flMatch[1], 10);
  const bedMatch = p.match(/(\d+)\s*phòng ngủ/);
  const bedrooms = bedMatch ? parseInt(bedMatch[1], 10) : 0;
  const features = extractFeaturesFromText(prompt);

  const baseProgram: DesignProgram = {
    lotW,
    lotD,
    frontYard: lotW >= 8.5 ? 5 : 2.5,
    floors,
    bedrooms,
    bathrooms: Math.max(1, Math.min(floors + 1, bedrooms)),
    features,
    hasElevator: features.includes('thang_may'),
    hasBalcony: features.includes('ban_cong'),
    hasPool: features.includes('ho_boi'),
    hasGarage: features.includes('gara'),
    hasLightwell: features.includes('gieng_troi'),
    hasAltar: features.includes('phong_tho'),
    hasBasement: features.includes('ban_ham'),
    hasMezzanine: features.includes('tang_lung'),
    houseShape: features.includes('chu_l') ? 'l-shape' : 'rectangle',
    sideWindowCount: lotW >= 8 ? 2 : 0,
  };

  if (!lotW || !lotD || !floors || !bedrooms) {
    return {
      decision: {
        status: 'NEEDS_CHOICE',
        program: baseProgram,
        adjustments: [],
        warnings: ['Thiếu kích thước đất, số tầng hoặc số phòng ngủ — cần người dùng bổ sung.'],
      },
      design: null,
    };
  }

  return routeProgram(baseProgram);
}
