import { FloorSummary, HouseConfig, PaintEstimate } from '../types/house';
import { PublicPricingMaterial } from '../services/backendApi';
import { computeBuildingLayout } from './roomLayout';

export function generateFloorSummaries(config: HouseConfig): FloorSummary[] {
  const layouts = computeBuildingLayout(config);
  return layouts.map((fl) => ({
    floorName: fl.floorName,
    areaM2: fl.totalAreaM2,
    rooms: fl.rooms.map((r) => `${r.label}: ${r.width}m × ${r.depth}m (${r.areaM2} m²)`),
  }));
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
  const totalHeight = config.floors * config.floorHeight;

  // Perimeter exterior walls (front + back + 2 sides, assuming townhouse sides partially exposed)
  const rawExteriorM2 = (buildWidth * 2 + buildDepth * 2) * totalHeight;
  // Deduct ~18% for windows, glass doors, balconies
  const deductedOpeningsM2 = Math.round(rawExteriorM2 * 0.18);
  const exteriorWallAreaM2 = Math.round(rawExteriorM2 - deductedOpeningsM2);

  // Rough interior wall + ceiling estimate (~2.6x floor area per floor)
  const floorArea = buildWidth * buildDepth;
  const interiorWallAreaM2 = Math.round(floorArea * config.floors * 2.6);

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

  const totalFloorM2 = floorArea * config.floors * roofFoundationFactor;
  const estimatedBuildCostMinVND = Math.round(totalFloorM2 * buildMinM2 + addonsVND);
  const estimatedBuildCostMaxVND = Math.round(totalFloorM2 * buildMaxM2 + addonsVND);

  return {
    exteriorWallAreaM2,
    interiorWallAreaM2,
    deductedOpeningsM2,
    primerLiters,
    topcoatLiters,
    buckets18L,
    buckets5L,
    estimatedPaintCostVND,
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
