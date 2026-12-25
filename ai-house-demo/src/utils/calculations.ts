import { FloorSummary, HouseConfig, PaintEstimate } from '../types/house';
import { PublicPricingMaterial } from '../services/backendApi';
import { computeBuildingLayout } from './roomLayout';
import { computeAuxiliaryFloorLayouts } from './layoutEngine';

export function generateFloorSummaries(config: HouseConfig): FloorSummary[] {
  const layouts = computeBuildingLayout(config);
  const auxMez = config.hasMezzanine ? computeAuxiliaryFloorLayouts(config).mezzanine : undefined;
  const out: FloorSummary[] = [];
  layouts.forEach((fl) => {
    const items: string[] = [];
    if (fl.corridor) {
      const corrW = Math.min(fl.corridor.width, fl.corridor.depth);
      items.push(`Hành lang chung: rộng ${corrW.toFixed(1)}m (${fl.corridor.width}m × ${fl.corridor.depth}m)`);
    }
    fl.rooms.forEach((r) => {
      items.push(`${r.label}: ${r.width}m × ${r.depth}m (${r.areaM2} m²)`);
    });
    if (fl.floor > 1 && config.hasBalcony) {
      items.push(`Ban công trước (mặt tiền): rộng ${fl.bounds.width}m × đua 1.1m`);
    }
    out.push({
      floorName: fl.floorName,
      areaM2: fl.totalAreaM2,
      rooms: items,
    });
    if (fl.floor === 1 && auxMez) {
      out.push({
        floorName: auxMez.floorName,
        areaM2: auxMez.totalAreaM2,
        rooms: auxMez.rooms.map((r) => `${r.label}: ${r.width}m × ${r.depth}m (${r.areaM2} m²)`),
      });
    }
  });
  return out;
}

function getPriceByCode(pricingList: PublicPricingMaterial[] | undefined, code: string, fallback: number): number {
  if (!pricingList || pricingList.length === 0) return fallback;
  const found = pricingList.find((item) => item.code === code);
  if (!found || typeof found.unit_price !== 'number' || Number.isNaN(found.unit_price)) return fallback;
  return found.unit_price;
}

export function calculatePaintEstimate(
  config: HouseConfig,
  pricingList?: PublicPricingMaterial[]
): PaintEstimate {
  const buildWidth = Math.max(3.5, config.landWidth);
  const buildDepth = Math.max(6, config.landDepth - config.frontSetback - 1);
  const isTumTop = config.roofType === 'tum-terrace' && config.floors >= 2;
  const tumStyle = config.tumStyle || 'rear-tum';

  // Effective enclosed floor & wall ratios by Roof / Tum structure so estimates react accurately to every style
  const tumTopWallFactor = !isTumTop
    ? 1.0
    : tumStyle === 'open-stairbox'
    ? 0.25
    : tumStyle === 'rear-tum'
    ? 0.48
    : tumStyle === 'front-tum'
    ? 0.52
    : tumStyle === 'tum-glass'
    ? 0.45
    : tumStyle === 'tum-pergola'
    ? 0.55
    : tumStyle === 'tum-japanese'
    ? 0.6
    : 0.55;

  const roofGablePaintMultiplier =
    config.roofType === 'thai' ? 1.14 : config.roofType === 'japanese' ? 1.08 : 1.0;

  const mezzanineFloorFactor = config.hasMezzanine ? 0.5 : 0;
  const effectiveWallFloors = (isTumTop ? config.floors - 1 + tumTopWallFactor : config.floors) + mezzanineFloorFactor * 0.6;
  const totalHeight = effectiveWallFloors * config.floorHeight;

  // Perimeter exterior walls (front + back + 2 sides, assuming townhouse sides partially exposed)
  const rawExteriorM2 = (buildWidth * 2 + buildDepth * 2) * totalHeight * roofGablePaintMultiplier;
  // Deduct ~18% for windows, glass doors, balconies
  const deductedOpeningsM2 = Math.round(rawExteriorM2 * 0.18);
  const exteriorWallAreaM2 = Math.round(rawExteriorM2 - deductedOpeningsM2);

  // Rough interior wall + ceiling estimate (~2.6x floor area per enclosed floor)
  const floorArea = buildWidth * buildDepth;
  const interiorWallAreaM2 = Math.round(floorArea * effectiveWallFloors * 2.6);

  // Coverage rates (admin-configurable via pricing_materials table)
  const primerCoverage = Math.max(1, getPriceByCode(pricingList, 'paint_primer_coverage', 10));
  const topcoatCoverage = Math.max(1, getPriceByCode(pricingList, 'paint_topcoat_coverage', 11));

  const totalPaintableM2 = exteriorWallAreaM2 + interiorWallAreaM2;
  const primerLiters = Math.ceil(totalPaintableM2 / primerCoverage);
  const topcoatLiters = Math.ceil((totalPaintableM2 * 2) / topcoatCoverage);

  const totalLiters = primerLiters + topcoatLiters;
  const buckets18L = Math.floor(totalLiters / 18);
  const remaining = totalLiters - buckets18L * 18;
  const buckets5L = Math.ceil(remaining / 5);

  // Paint unit prices (admin-configurable)
  const extPaintPriceM2 = getPriceByCode(pricingList, 'paint_exterior_m2', 95_000);
  const intPaintPriceM2 = getPriceByCode(pricingList, 'paint_interior_m2', 65_000);
  const estimatedPaintCostVND =
    Math.round(exteriorWallAreaM2 * extPaintPriceM2 + interiorWallAreaM2 * intPaintPriceM2);

  // Turnkey construction reference (admin-configurable) + active add-ons
  const buildMinM2 = getPriceByCode(pricingList, 'build_turnkey_min_m2', 6_000_000);
  const buildMaxM2 = getPriceByCode(pricingList, 'build_turnkey_max_m2', 7_500_000);
  const roofFoundationFactor = Math.max(1, getPriceByCode(pricingList, 'build_foundation_roof_factor', 1.15));

  let addonsVND = 0;
  if (config.hasElevator) {
    addonsVND += getPriceByCode(pricingList, 'addon_elevator', 380_000_000);
  }
  if (config.hasSolarPanels) {
    addonsVND += getPriceByCode(pricingList, 'addon_solar_panels', 95_000_000);
  }
  if (config.hasPool) {
    addonsVND += getPriceByCode(pricingList, 'addon_pool', 220_000_000);
  }

  // Safety Railings linear-meter (md) estimate: front balconies + rear balconies/sân phơi + rooftop terrace + upper stairwell guardrails + manual catalog railings
  const layoutsForRail = computeBuildingLayout(config);
  let autoRailingM = 0;
  for (const fl of layoutsForRail) {
    // Front balcony on upper floors (width + 2 side returns of 1.1m)
    if (fl.floor > 1 && config.hasBalcony) {
      autoRailingM += fl.bounds.width + 2.2;
    }
    // Rear open balconies / sân phơi outer edge
    for (const rm of fl.rooms) {
      if (rm.type === 'balcony' || /sân phơi|ban công/i.test(rm.label)) {
        autoRailingM += rm.width;
      }
    }
    // Upper-floor stairwell opening safety railing (2 open sides)
    if (fl.floor > 1 && fl.stairwell) {
      autoRailingM += Math.min(4.2, fl.stairwell.width + fl.stairwell.depth * 0.5);
    }
  }
  if (config.hasMezzanine) {
    autoRailingM += Math.max(2.5, buildWidth - 0.4); // Lan can kính thông tầng lửng
  }
  // Rooftop / half-terrace / tum-terrace perimeter safety railings
  if (config.roofType === 'tum-terrace') {
    autoRailingM +=
      tumStyle === 'open-stairbox'
        ? buildWidth * 2 + buildDepth * 1.8
        : buildWidth * 1.6 + buildDepth * 1.2;
  } else if (config.roofType === 'flat') {
    autoRailingM += buildWidth * 2 + buildDepth * 0.8;
  } else if (config.roofType === 'half-terrace') {
    autoRailingM += buildWidth + buildDepth * 0.9;
  }
  // Manual catalog railings placed by user
  const manualRailingM = (config.interior?.placedItems || []).reduce((acc, it) => {
    if (it.kind === 'railing-glass' || it.kind === 'railing-iron' || it.kind === 'railing-wood') {
      return acc + Math.max(0.8, 1.8 * (it.scaleW || 1));
    }
    return acc;
  }, 0);
  const railingLengthM = Math.round((autoRailingM + manualRailingM) * 10) / 10;
  const railStyle = config.interior?.balconyRailingStyle || 'glass';
  const defaultRailUnit = railStyle === 'iron' ? 850_000 : railStyle === 'wood' ? 1_050_000 : 1_250_000;
  const railPricePerMd = getPriceByCode(pricingList, 'finishing_railing_md', defaultRailUnit);
  const estimatedRailingCostVND = Math.round(railingLengthM * railPricePerMd);

  // Roof & Tum structural area conversion (standard Vietnamese turnkey coefficients)
  const foundationExtra = Math.max(0.25, roofFoundationFactor - 1.0 + 0.25); // ~0.40 foundation
  let roofExtra = 0.4; // Mái bằng BTCT chống thấm
  let effectiveStructuralFloors = config.floors;
  if (config.roofType === 'japanese') {
    roofExtra = 0.65; // Mái Nhật 4 dốc vì kèo ngói
  } else if (config.roofType === 'thai') {
    roofExtra = 0.8; // Mái Thái chữ A dốc cao ngói
  } else if (config.roofType === 'half-terrace') {
    roofExtra = 0.5; // Nửa mái + sân thượng phơi đồ
  } else if (config.roofType === 'tum-terrace') {
    const tumFloorFactor =
      tumStyle === 'open-stairbox'
        ? 0.35
        : tumStyle === 'rear-tum'
        ? 0.62
        : tumStyle === 'front-tum'
        ? 0.64
        : tumStyle === 'tum-pergola'
        ? 0.7
        : tumStyle === 'tum-glass'
        ? 0.78
        : tumStyle === 'tum-japanese'
        ? 0.82
        : 0.74;
    effectiveStructuralFloors = Math.max(1, config.floors - 1) + tumFloorFactor;
    roofExtra = tumStyle === 'tum-japanese' ? 0.32 : tumStyle === 'open-stairbox' ? 0.12 : 0.22;
    if (tumStyle === 'tum-pergola') addonsVND += 35_000_000;
    if (tumStyle === 'tum-glass') addonsVND += 45_000_000;
  }

  const totalFloorM2 = floorArea * (effectiveStructuralFloors + mezzanineFloorFactor + foundationExtra + roofExtra);
  const estimatedBuildCostMinVND = Math.round(totalFloorM2 * buildMinM2 + addonsVND + estimatedRailingCostVND);
  const estimatedBuildCostMaxVND = Math.round(totalFloorM2 * buildMaxM2 + addonsVND + estimatedRailingCostVND);

  return {
    exteriorWallAreaM2,
    interiorWallAreaM2,
    deductedOpeningsM2,
    primerLiters,
    topcoatLiters,
    buckets18L,
    buckets5L,
    estimatedPaintCostVND,
    railingLengthM,
    estimatedRailingCostVND,
    estimatedBuildCostMinVND,
    estimatedBuildCostMaxVND,
  };
}

export function formatVND(amount: number): string {
  if (amount >= 1_000_000_000) {
    return `${(amount / 1_000_000_000).toFixed(2)} tỷ VNĐ`;
  }
  if (amount >= 1_000_000) {
    return `${Math.round(amount / 1_000_000)} triệu VNĐ`;
  }
  return `${amount.toLocaleString('vi-VN')} VNĐ`;
}
