import { CostLineItem, FloorSummary, HouseConfig, PaintEstimate } from '../types/house';
import { PublicCatalogAssetRow, PublicPricingMaterial } from '../services/backendApi';
import { computeBuildingLayout } from './roomLayout';
import { computeAuxiliaryFloorLayouts } from './layoutEngine';
import { getActualFrontageWidth, isIrregularLandPolygon } from './landPolygon';
import { buildIrregularShellPlan } from './layoutEngine/polygonSolver';

export function generateFloorSummaries(config: HouseConfig): FloorSummary[] {
  const layouts = computeBuildingLayout(config);
  const auxMez = config.hasMezzanine ? computeAuxiliaryFloorLayouts(config).mezzanine : undefined;
  const irregularShell =
    isIrregularLandPolygon(config.landPolygon) && config.landPolygon && layouts[0]
      ? buildIrregularShellPlan(config.landPolygon, config.frontSetback, layouts[0].bounds)
      : null;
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
    if (irregularShell) {
      irregularShell.smartWedges.forEach((w) => {
        items.push(`${fl.floor === 1 ? w.labelFloor1 : w.labelUpper}: ~${w.areaM2} m²`);
      });
      if (irregularShell.acuteLightwell) {
        items.push(
          `Giếng trời góc nhọn (${irregularShell.acuteLightwell.angleDeg}°): ${irregularShell.acuteLightwell.areaM2} m² (lấy sáng & thông gió)`
        );
      }
    }
    if (fl.floor > 1 && config.hasBalcony) {
      const trueFrontage = isIrregularLandPolygon(config.landPolygon)
        ? getActualFrontageWidth(config.landPolygon, config.landWidth)
        : fl.bounds.width;
      const balconyW = Math.round(Math.min(fl.bounds.width, trueFrontage) * 10) / 10;
      items.push(`Ban công trước (mặt tiền): rộng ${balconyW}m × đua 1.1m`);
    }
    out.push({
      floorName: fl.floorName,
      areaM2: irregularShell ? irregularShell.shellAreaM2 : fl.totalAreaM2,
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

export interface CostCalculationOptions {
  catalogAssets?: PublicCatalogAssetRow[];
  companyId?: string | null;
  /** Optional explicit pricing_materials UUID overrides (supports per-company custom pricing entries) */
  pricingIdOverrides?: Partial<{
    paintPrimerCoverageId: string;
    paintTopcoatCoverageId: string;
    paintExteriorId: string;
    paintInteriorId: string;
    buildTurnkeyMinId: string;
    buildTurnkeyMaxId: string;
    foundationRoofFactorId: string;
    railingId: string;
    elevatorId: string;
    solarPanelsId: string;
    poolId: string;
  }>;
}

/**
 * Resolves a pricing_materials row strictly by UUID first (multi-tenant safe),
 * then by (companyId + code), then global system code.
 */
export function resolvePricingMaterial(
  pricingList: PublicPricingMaterial[] | undefined,
  query: { pricingId?: string | null; code?: string; companyId?: string | null }
): PublicPricingMaterial | undefined {
  if (!pricingList || pricingList.length === 0) return undefined;
  if (query.pricingId) {
    const byId = pricingList.find((item) => item.id === query.pricingId);
    if (byId) return byId;
  }
  if (query.code) {
    if (query.companyId) {
      const companyMatch = pricingList.find(
        (item) => item.code === query.code && item.owner_company_id === query.companyId
      );
      if (companyMatch) return companyMatch;
    }
    const globalMatch = pricingList.find((item) => item.code === query.code && !item.owner_company_id);
    if (globalMatch) return globalMatch;
    return pricingList.find((item) => item.code === query.code);
  }
  return undefined;
}

function getResolvedPrice(
  pricingList: PublicPricingMaterial[] | undefined,
  query: { pricingId?: string | null; code?: string; companyId?: string | null },
  fallback: number
): { value: number; entry?: PublicPricingMaterial } {
  const entry = resolvePricingMaterial(pricingList, query);
  if (entry && typeof entry.unit_price === 'number' && !Number.isNaN(entry.unit_price)) {
    return { value: entry.unit_price, entry };
  }
  return { value: fallback, entry: undefined };
}

/**
 * Computes unit price & subtotal for a specific catalog item by its DB `catalogAssetId` and/or `pricingMaterialId`.
 * Priority:
 *  1. Direct `pricingMaterialId` -> exact `pricing_materials.id` row
 *  2. `catalogAssetId` (or company-preferred `kind`) -> asset's `pricing_material_id` -> `pricing_materials.id`
 *  3. Asset's own `unit_price` (or `metadata_json.unit_price`)
 *  4. Matching `pricing_materials` row by `code` (`item_<kind>` or `<kind>`)
 */
export function calculateCatalogItemCost(params: {
  catalogAssetId?: string | null;
  pricingMaterialId?: string | null;
  kind?: string;
  quantity?: number;
  catalogAssets?: PublicCatalogAssetRow[];
  pricingList?: PublicPricingMaterial[];
  companyId?: string | null;
}): {
  unitPriceVND: number;
  subtotalVND: number;
  unit: string;
  pricingMaterialId?: string;
  catalogAssetId?: string;
  pricingCode?: string;
  isCompanyCustom: boolean;
} {
  const qty = Math.max(0, params.quantity ?? 1);
  const { catalogAssets, pricingList, companyId } = params;

  // 1. Resolve matching CatalogAsset by ID first (exact multi-tenant match), else kind
  let asset: PublicCatalogAssetRow | undefined;
  if (catalogAssets && catalogAssets.length > 0) {
    if (params.catalogAssetId) {
      asset = catalogAssets.find((a) => a.id === params.catalogAssetId);
    }
    if (!asset && params.kind) {
      if (companyId) {
        asset = catalogAssets.find((a) => a.kind === params.kind && a.owner_company_id === companyId);
      }
      if (!asset) {
        asset = catalogAssets.find((a) => a.kind === params.kind && !a.owner_company_id) ||
          catalogAssets.find((a) => a.kind === params.kind);
      }
    }
  }

  // 2. Resolve linked PricingMaterial by explicit pricingMaterialId or asset.pricing_material_id
  const effectivePricingId = params.pricingMaterialId || asset?.pricing_material_id || null;
  if (effectivePricingId) {
    const pm = resolvePricingMaterial(pricingList, { pricingId: effectivePricingId, companyId });
    if (pm && typeof pm.unit_price === 'number' && !Number.isNaN(pm.unit_price)) {
      return {
        unitPriceVND: pm.unit_price,
        subtotalVND: Math.round(pm.unit_price * qty),
        unit: pm.unit || 'VNĐ/bộ',
        pricingMaterialId: pm.id,
        catalogAssetId: asset?.id || params.catalogAssetId || undefined,
        pricingCode: pm.code,
        isCompanyCustom: Boolean(pm.owner_company_id || asset?.owner_company_id),
      };
    }
  }

  // 3. Direct unit_price stored on the CatalogAsset itself (supports Company Admin per-item pricing!)
  const metaPrice = Number((asset?.metadata_json as Record<string, unknown> | undefined)?.unit_price);
  const assetPrice =
    typeof asset?.unit_price === 'number' && asset.unit_price > 0
      ? asset.unit_price
      : Number.isFinite(metaPrice) && metaPrice > 0
      ? metaPrice
      : 0;
  if (assetPrice > 0) {
    return {
      unitPriceVND: assetPrice,
      subtotalVND: Math.round(assetPrice * qty),
      unit: 'VNĐ/bộ',
      catalogAssetId: asset?.id || params.catalogAssetId || undefined,
      isCompanyCustom: Boolean(asset?.owner_company_id),
    };
  }

  // 3b. Fallback to Super Admin global CatalogAsset of the same `kind` if Company Admin's item has no custom price yet
  const effectiveKind = params.kind || asset?.kind;
  if (effectiveKind && catalogAssets && catalogAssets.length > 0 && asset?.owner_company_id) {
    const globalAsset = catalogAssets.find((a) => a.kind === effectiveKind && !a.owner_company_id);
    if (globalAsset) {
      if (globalAsset.pricing_material_id) {
        const pm = resolvePricingMaterial(pricingList, { pricingId: globalAsset.pricing_material_id, companyId });
        if (pm && typeof pm.unit_price === 'number' && !Number.isNaN(pm.unit_price) && pm.unit_price > 0) {
          return {
            unitPriceVND: pm.unit_price,
            subtotalVND: Math.round(pm.unit_price * qty),
            unit: pm.unit || 'VNĐ/bộ',
            pricingMaterialId: pm.id,
            catalogAssetId: asset.id,
            pricingCode: pm.code,
            isCompanyCustom: false,
          };
        }
      }
      const gMetaPrice = Number((globalAsset.metadata_json as Record<string, unknown> | undefined)?.unit_price);
      const gPrice =
        typeof globalAsset.unit_price === 'number' && globalAsset.unit_price > 0
          ? globalAsset.unit_price
          : Number.isFinite(gMetaPrice) && gMetaPrice > 0
          ? gMetaPrice
          : 0;
      if (gPrice > 0) {
        return {
          unitPriceVND: gPrice,
          subtotalVND: Math.round(gPrice * qty),
          unit: 'VNĐ/bộ',
          catalogAssetId: asset.id,
          isCompanyCustom: false,
        };
      }
    }
  }

  // 4. Optional fallback: pricing_materials row matching code `item_<kind>` or `<kind>` (prefers company, falls back to Super Admin global!)
  if (effectiveKind) {
    const byKindCode =
      resolvePricingMaterial(pricingList, { code: `item_${effectiveKind}`, companyId }) ||
      resolvePricingMaterial(pricingList, { code: effectiveKind, companyId });
    if (byKindCode && byKindCode.unit_price > 0) {
      return {
        unitPriceVND: byKindCode.unit_price,
        subtotalVND: Math.round(byKindCode.unit_price * qty),
        unit: byKindCode.unit || 'VNĐ/bộ',
        pricingMaterialId: byKindCode.id,
        catalogAssetId: asset?.id || params.catalogAssetId || undefined,
        pricingCode: byKindCode.code,
        isCompanyCustom: Boolean(byKindCode.owner_company_id),
      };
    }
  }

  return {
    unitPriceVND: 0,
    subtotalVND: 0,
    unit: 'VNĐ/bộ',
    catalogAssetId: asset?.id || params.catalogAssetId || undefined,
    isCompanyCustom: Boolean(asset?.owner_company_id),
  };
}

export function calculatePaintEstimate(
  config: HouseConfig,
  pricingList?: PublicPricingMaterial[],
  options?: CostCalculationOptions
): PaintEstimate {
  const companyId = options?.companyId || null;
  const overrides = options?.pricingIdOverrides || {};
  const catalogAssets = options?.catalogAssets || [];
  const layouts = computeBuildingLayout(config);
  const irregularShell =
    isIrregularLandPolygon(config.landPolygon) && config.landPolygon && layouts[0]
      ? buildIrregularShellPlan(config.landPolygon, config.frontSetback, layouts[0].bounds)
      : null;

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

  // Rough interior wall + ceiling estimate (~2.6x floor area per enclosed floor) — uses real irregular polygon area if applicable!
  const floorArea = irregularShell ? irregularShell.shellAreaM2 : buildWidth * buildDepth;
  const interiorWallAreaM2 = Math.round(floorArea * effectiveWallFloors * 2.6);

  // Coverage rates (DB-backed via ID or code)
  const primerCoverageRes = getResolvedPrice(
    pricingList,
    { pricingId: overrides.paintPrimerCoverageId, code: 'paint_primer_coverage', companyId },
    10
  );
  const topcoatCoverageRes = getResolvedPrice(
    pricingList,
    { pricingId: overrides.paintTopcoatCoverageId, code: 'paint_topcoat_coverage', companyId },
    11
  );
  const primerCoverage = Math.max(1, primerCoverageRes.value);
  const topcoatCoverage = Math.max(1, topcoatCoverageRes.value);

  const totalPaintableM2 = exteriorWallAreaM2 + interiorWallAreaM2;
  const primerLiters = Math.ceil(totalPaintableM2 / primerCoverage);
  const topcoatLiters = Math.ceil((totalPaintableM2 * 2) / topcoatCoverage);

  const totalLiters = primerLiters + topcoatLiters;
  const buckets18L = Math.floor(totalLiters / 18);
  const remaining = totalLiters - buckets18L * 18;
  const buckets5L = Math.ceil(remaining / 5);

  // Paint unit prices (DB-backed via ID or code)
  const extPaintRes = getResolvedPrice(
    pricingList,
    { pricingId: overrides.paintExteriorId, code: 'paint_exterior_m2', companyId },
    95_000
  );
  const intPaintRes = getResolvedPrice(
    pricingList,
    { pricingId: overrides.paintInteriorId, code: 'paint_interior_m2', companyId },
    65_000
  );
  const extPaintCost = Math.round(exteriorWallAreaM2 * extPaintRes.value);
  const intPaintCost = Math.round(interiorWallAreaM2 * intPaintRes.value);
  const estimatedPaintCostVND = extPaintCost + intPaintCost;

  // Turnkey construction reference (DB-backed via ID or code)
  const buildMinRes = getResolvedPrice(
    pricingList,
    { pricingId: overrides.buildTurnkeyMinId, code: 'build_turnkey_min_m2', companyId },
    6_000_000
  );
  const buildMaxRes = getResolvedPrice(
    pricingList,
    { pricingId: overrides.buildTurnkeyMaxId, code: 'build_turnkey_max_m2', companyId },
    7_500_000
  );
  const roofFoundationRes = getResolvedPrice(
    pricingList,
    { pricingId: overrides.foundationRoofFactorId, code: 'build_foundation_roof_factor', companyId },
    1.15
  );
  const buildMinM2 = buildMinRes.value;
  const buildMaxM2 = buildMaxRes.value;
  const roofFoundationFactor = Math.max(1, roofFoundationRes.value);

  const costBreakdown: CostLineItem[] = [];
  let addonsVND = 0;

  if (config.hasElevator) {
    const elevRes = getResolvedPrice(
      pricingList,
      { pricingId: overrides.elevatorId, code: 'addon_elevator', companyId },
      380_000_000
    );
    addonsVND += elevRes.value;
    costBreakdown.push({
      id: 'addon-elevator',
      label: elevRes.entry?.name || 'Thang máy gia đình',
      category: 'addon',
      pricingMaterialId: elevRes.entry?.id,
      pricingCode: elevRes.entry?.code || 'addon_elevator',
      quantity: 1,
      unit: elevRes.entry?.unit || 'bộ',
      unitPriceVND: elevRes.value,
      subtotalVND: Math.round(elevRes.value),
      isCompanyCustom: Boolean(elevRes.entry?.owner_company_id),
    });
  }
  if (config.hasSolarPanels) {
    const solarRes = getResolvedPrice(
      pricingList,
      { pricingId: overrides.solarPanelsId, code: 'addon_solar_panels', companyId },
      95_000_000
    );
    addonsVND += solarRes.value;
    costBreakdown.push({
      id: 'addon-solar',
      label: solarRes.entry?.name || 'Hệ thống điện mặt trời áp mái',
      category: 'addon',
      pricingMaterialId: solarRes.entry?.id,
      pricingCode: solarRes.entry?.code || 'addon_solar_panels',
      quantity: 1,
      unit: solarRes.entry?.unit || 'hệ thống',
      unitPriceVND: solarRes.value,
      subtotalVND: Math.round(solarRes.value),
      isCompanyCustom: Boolean(solarRes.entry?.owner_company_id),
    });
  }
  if (config.hasPool) {
    const poolRes = getResolvedPrice(
      pricingList,
      { pricingId: overrides.poolId, code: 'addon_pool', companyId },
      220_000_000
    );
    addonsVND += poolRes.value;
    costBreakdown.push({
      id: 'addon-pool',
      label: poolRes.entry?.name || 'Hồ bơi sân vườn',
      category: 'addon',
      pricingMaterialId: poolRes.entry?.id,
      pricingCode: poolRes.entry?.code || 'addon_pool',
      quantity: 1,
      unit: poolRes.entry?.unit || 'hạng mục',
      unitPriceVND: poolRes.value,
      subtotalVND: Math.round(poolRes.value),
      isCompanyCustom: Boolean(poolRes.entry?.owner_company_id),
    });
  }

  // Safety Railings linear-meter (md) estimate
  let autoRailingM = 0;
  for (const fl of layouts) {
    if (fl.floor > 1 && config.hasBalcony) {
      autoRailingM += fl.bounds.width + 2.2;
    }
    for (const rm of fl.rooms) {
      if (rm.type === 'balcony' || /sân phơi|ban công/i.test(rm.label)) {
        autoRailingM += rm.width;
      }
    }
    if (fl.floor > 1 && fl.stairwell) {
      autoRailingM += Math.min(4.2, fl.stairwell.width + fl.stairwell.depth * 0.5);
    }
  }
  if (config.hasMezzanine) {
    autoRailingM += Math.max(2.5, buildWidth - 0.4);
  }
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
  const manualRailingM = (config.interior?.placedItems || []).reduce((acc, it) => {
    if (it.kind === 'railing-glass' || it.kind === 'railing-iron' || it.kind === 'railing-wood') {
      return acc + Math.max(0.8, 1.8 * (it.scaleW || 1));
    }
    return acc;
  }, 0);
  const railingLengthM = Math.round((autoRailingM + manualRailingM) * 10) / 10;
  const railStyle = config.interior?.balconyRailingStyle || 'glass';
  const defaultRailUnit = railStyle === 'iron' ? 850_000 : railStyle === 'wood' ? 1_050_000 : 1_250_000;
  const railRes = getResolvedPrice(
    pricingList,
    { pricingId: overrides.railingId, code: 'finishing_railing_md', companyId },
    defaultRailUnit
  );
  const estimatedRailingCostVND = Math.round(railingLengthM * railRes.value);

  // Per-item Catalog Furniture & Material Cost (resolved strictly by catalogAssetId / pricingMaterialId from DB!)
  let catalogItemsCostVND = 0;
  const placedNonRail = (config.interior?.placedItems || []).filter(
    (it) => it.kind !== 'railing-glass' && it.kind !== 'railing-iron' && it.kind !== 'railing-wood'
  );
  const groupedItems = new Map<
    string,
    { label: string; catalogAssetId?: string; pricingMaterialId?: string; kind: string; qty: number }
  >();
  placedNonRail.forEach((it) => {
    const key = it.catalogAssetId || it.pricingMaterialId || it.kind;
    const prev = groupedItems.get(key);
    if (prev) {
      prev.qty += 1;
    } else {
      groupedItems.set(key, {
        label: it.label || it.kind,
        catalogAssetId: it.catalogAssetId,
        pricingMaterialId: it.pricingMaterialId,
        kind: it.kind,
        qty: 1,
      });
    }
  });
  groupedItems.forEach((grp, key) => {
    const itemRes = calculateCatalogItemCost({
      catalogAssetId: grp.catalogAssetId,
      pricingMaterialId: grp.pricingMaterialId,
      kind: grp.kind,
      quantity: grp.qty,
      catalogAssets,
      pricingList,
      companyId,
    });
    if (itemRes.subtotalVND > 0) {
      catalogItemsCostVND += itemRes.subtotalVND;
      costBreakdown.push({
        id: `item-${key}`,
        label: grp.label,
        category: 'furniture',
        pricingMaterialId: itemRes.pricingMaterialId,
        catalogAssetId: itemRes.catalogAssetId,
        pricingCode: itemRes.pricingCode,
        quantity: grp.qty,
        unit: itemRes.unit,
        unitPriceVND: itemRes.unitPriceVND,
        subtotalVND: itemRes.subtotalVND,
        isCompanyCustom: itemRes.isCompanyCustom,
      });
    }
  });

  // Roof & Tum structural area conversion
  const foundationExtra = Math.max(0.25, roofFoundationFactor - 1.0 + 0.25);
  let roofExtra = 0.4;
  let effectiveStructuralFloors = config.floors;
  if (config.roofType === 'japanese') {
    roofExtra = 0.65;
  } else if (config.roofType === 'thai') {
    roofExtra = 0.8;
  } else if (config.roofType === 'half-terrace') {
    roofExtra = 0.5;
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
    if (tumStyle === 'tum-pergola') {
      addonsVND += 35_000_000;
      costBreakdown.push({
        id: 'addon-tum-pergola',
        label: 'Giàn lam Pergola sân thượng',
        category: 'addon',
        quantity: 1,
        unit: 'hệ',
        unitPriceVND: 35_000_000,
        subtotalVND: 35_000_000,
      });
    }
    if (tumStyle === 'tum-glass') {
      addonsVND += 45_000_000;
      costBreakdown.push({
        id: 'addon-tum-glass',
        label: 'Mái kính cường lực tầng tum',
        category: 'addon',
        quantity: 1,
        unit: 'hệ',
        unitPriceVND: 45_000_000,
        subtotalVND: 45_000_000,
      });
    }
  }

  const totalFactor = Math.round((effectiveStructuralFloors + mezzanineFloorFactor + foundationExtra + roofExtra) * 100) / 100;
  const totalFloorM2 = Math.round(floorArea * totalFactor * 10) / 10;
  const baseBuildMinVND = Math.round(totalFloorM2 * buildMinM2);
  const baseBuildMaxVND = Math.round(totalFloorM2 * buildMaxM2);
  const estimatedBuildCostMinVND = baseBuildMinVND + addonsVND + estimatedRailingCostVND + catalogItemsCostVND;
  const estimatedBuildCostMaxVND = baseBuildMaxVND + addonsVND + estimatedRailingCostVND + catalogItemsCostVND;

  const roofLabelFormula =
    config.roofType === 'thai'
      ? `mái Thái ${Math.round(roofExtra * 100)}%`
      : config.roofType === 'japanese'
      ? `mái Nhật ${Math.round(roofExtra * 100)}%`
      : config.roofType === 'tum-terrace'
      ? `mái Tum ${Math.round(roofExtra * 100)}%`
      : `mái bằng ${Math.round(roofExtra * 100)}%`;
  const areaFormulaNote = `${Math.round(floorArea * 10) / 10} m²/sàn × (${Math.round(effectiveStructuralFloors * 100) / 100} tầng${mezzanineFloorFactor > 0 ? ` + ${mezzanineFloorFactor} lửng` : ''} + ${Math.round(foundationExtra * 100)}% móng + ${roofLabelFormula}) = ${totalFloorM2} m² quy đổi`;

  // Exact-sum breakdown: ONLY items summed into estimatedBuildCostMinVND (Paint is already included in turnkey package & displayed separately!)
  const fullBreakdown: CostLineItem[] = [
    {
      id: 'build-structure',
      label: buildMinRes.entry?.name || 'Xây dựng trọn gói (đã gồm sơn bả & hoàn thiện cơ bản)',
      category: 'construction',
      pricingMaterialId: buildMinRes.entry?.id,
      pricingCode: buildMinRes.entry?.code || 'build_turnkey_min_m2',
      quantity: totalFloorM2,
      unit: 'm²',
      unitPriceVND: buildMinM2,
      subtotalVND: baseBuildMinVND,
      isCompanyCustom: Boolean(buildMinRes.entry?.owner_company_id),
    },
    ...(railingLengthM > 0
      ? [
          {
            id: 'finishing-railing',
            label: railRes.entry?.name || `Lan can an toàn (${railStyle === 'iron' ? 'Sắt' : railStyle === 'wood' ? 'Gỗ' : 'Kính'})`,
            category: 'finishing' as const,
            pricingMaterialId: railRes.entry?.id,
            pricingCode: railRes.entry?.code || 'finishing_railing_md',
            quantity: railingLengthM,
            unit: 'md',
            unitPriceVND: railRes.value,
            subtotalVND: estimatedRailingCostVND,
            isCompanyCustom: Boolean(railRes.entry?.owner_company_id),
          },
        ]
      : []),
    ...costBreakdown,
  ];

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
    catalogItemsCostVND,
    estimatedBuildCostMinVND,
    estimatedBuildCostMaxVND,
    areaFormulaNote,
    costBreakdown: fullBreakdown,
  };
}

export function formatVNDExact(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} đ`;
}

export function formatVND(amount: number): string {
  if (amount >= 1_000_000_000) {
    return `${(amount / 1_000_000_000).toFixed(2)} tỷ VNĐ`;
  }
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1).replace(/\.0$/, '')} triệu VNĐ`;
  }
  return `${Math.round(amount).toLocaleString('vi-VN')} VNĐ`;
}
