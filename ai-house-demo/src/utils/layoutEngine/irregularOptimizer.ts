import { FloorLayout, HouseConfig, Point2D } from '../../types/house';
import { PublicCatalogAssetRow, PublicPricingMaterial } from '../../services/backendApi';
import { computePolygonArea, getActualFrontageWidth, isIrregularLandPolygon } from '../landPolygon';
import { computeBuildingLayout } from '../roomLayout';
import { calculatePaintEstimate, getUnifiedFloorAreaM2 } from '../calculations';
import {
  buildIrregularShellPlan,
  CabinetCapPolicy,
  IrregularShellPlan,
  isPolygonInsidePolygon,
  isRectInsidePolygon,
  solveInscribedHouseFootprint,
} from './polygonSolver';
import { getV2ShellPolygonM, shouldUseSolverV2ForConfig, solveIrregularConfigV2 } from '../solverV2/adapterV2';
import { StrategyId } from '../solverV2/types';

export interface OptimizerWeights {
  spaceUtilization: number; // default 25
  trafficFunction: number; // default 20
  daylightVent: number; // default 20
  privacyAdjacency: number; // default 10
  structureBuildability: number; // default 10
  costEfficiency: number; // default 10
  lightFengShui: number; // default 5
}

export const DEFAULT_OPTIMIZER_WEIGHTS: OptimizerWeights = {
  spaceUtilization: 25,
  trafficFunction: 20,
  daylightVent: 20,
  privacyAdjacency: 10,
  structureBuildability: 10,
  costEfficiency: 10,
  lightFengShui: 5,
};

export interface ScoreBreakdown {
  spaceUtilization: number;
  trafficFunction: number;
  daylightVent: number;
  privacyAdjacency: number;
  structureBuildability: number;
  costEfficiency: number;
  lightFengShui: number;
  total: number;
  deductionReasons: string[];
}

export interface IrregularPlotMetrics {
  landAreaM2: number;
  buildableAreaM2: number;
  shellAreaM2: number;
  coreAreaM2: number;
  usableTotalM2: number;
  wedgeTotalM2: number;
  wedgeAssignedM2: number;
  deadAreaM2: number;
  utilizationPct: number;
  deadAreaPct: number;
  wedgeUtilizationPct: number;
  mainRoomEfficiencyPct: number;
  actualFrontageM: number;
  minCornerAngleDeg: number;
  deadAreaWarning?: string;
}

export type ParetoProfileId = 'max-area' | 'daylight' | 'economical';

export interface IrregularDesignOption {
  id: ParetoProfileId;
  code: 'A' | 'B' | 'C';
  title: string;
  subtitle: string;
  configPatch: Partial<HouseConfig>;
  shellPlan: IrregularShellPlan;
  unifiedFloorAreaM2: number; // SINGLE SOURCE OF TRUTH matching 2D, 3D, Share & Cost!
  cabinetAreaM2: number; // active built-in cabinet area per floor (strictly capped <= min(2.5m², 5%))
  cabinetCostVND: number; // separate transparent cabinet millwork cost across all floors
  openZoneAreaM2: number; // open garden/balcony/drying/skylight area per floor
  metrics: IrregularPlotMetrics;
  score: ScoreBreakdown;
  estimatedCostMinVND: number;
  estimatedCostMaxVND: number;
  pros: string[];
  cons: string[];
  wedgeSummary: string;
  topologySignature: string;
}

export interface IrregularOptimizationResult {
  options: IrregularDesignOption[];
  warnings: string[];
  note: string;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

function computeMinInteriorAngleDeg(poly: Point2D[]): number {
  if (poly.length < 3) return 90;
  let minAng = 180;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    const v1x = prev.x - cur.x;
    const v1z = prev.z - cur.z;
    const v2x = next.x - cur.x;
    const v2z = next.z - cur.z;
    const l1 = Math.hypot(v1x, v1z);
    const l2 = Math.hypot(v2x, v2z);
    if (l1 < 0.2 || l2 < 0.2) continue;
    const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
    const ang = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
    if (ang < minAng) minAng = ang;
  }
  return Math.round(minAng);
}

/**
 * Computes mandatory Section 5.1 spatial efficiency & dead-area metrics from the real lotPolygon + layout.
 */
export function computeIrregularPlotMetrics(
  poly: Point2D[],
  frontSetback: number,
  coreBounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  shellPlan: IrregularShellPlan,
  layouts?: FloorLayout[]
): IrregularPlotMetrics {
  const landAreaM2 = r1(computePolygonArea(poly));
  const actualFrontageM = getActualFrontageWidth(poly, coreBounds.maxX - coreBounds.minX);
  const minCornerAngleDeg = computeMinInteriorAngleDeg(poly);

  const coreAreaM2 = r1((coreBounds.maxX - coreBounds.minX) * (coreBounds.maxZ - coreBounds.minZ));
  const skylightAreaM2 = r1(shellPlan.acuteLightwell?.areaM2 || 0);
  // Raw built envelope behind frontSetback = shellAreaM2 + skylightAreaM2 (since buildIrregularShellPlan subtracts skylight)
  const rawShellEnvelopeM2 = r1(Math.max(coreAreaM2, shellPlan.shellAreaM2 + skylightAreaM2));
  const buildableAreaM2 = rawShellEnvelopeM2;
  const wedgeTotalM2 = r1(Math.max(0, rawShellEnvelopeM2 - coreAreaM2));
  const assignedWedgesSum = r1(
    shellPlan.smartWedges.reduce((acc, w) => acc + w.areaM2, 0) + skylightAreaM2
  );
  const wedgeAssignedM2 = r1(Math.min(wedgeTotalM2, assignedWedgesSum));

  // Honest dead area: unassigned residual in irregular wedges (never artificially clamped to 0% if gaps exist!)
  const deadAreaM2 = r1(Math.max(0, wedgeTotalM2 - wedgeAssignedM2));
  const usableTotalM2 = r1(coreAreaM2 + wedgeAssignedM2);
  // Every percentage equals exact numerator / denominator × 100 (zero arithmetic drift!)
  const deadAreaPct = buildableAreaM2 > 0 ? r1((deadAreaM2 / buildableAreaM2) * 100) : 0;
  const utilizationPct =
    landAreaM2 > 0 ? r1(Math.min(100, (usableTotalM2 / landAreaM2) * 100)) : 100;
  const wedgeUtilizationPct =
    wedgeTotalM2 > 0.2 ? r1(Math.min(100, (wedgeAssignedM2 / wedgeTotalM2) * 100)) : 100;
  // REAL geometry-based Main Room Efficiency (NEVER hardcoded 94%!):
  // = (actual primary living/kitchen/bedroom/altar/study room area) / (total core floor area) × 100
  let mainRoomEfficiencyPct: number;
  if (layouts && layouts.length > 0) {
    const sampleFloors = layouts.slice(0, Math.min(2, layouts.length));
    const mainTypes = new Set(['living', 'kitchen', 'bedroom', 'altar', 'study']);
    const mainArea = sampleFloors.reduce(
      (s, fl) => s + fl.rooms.filter((r) => mainTypes.has(r.type)).reduce((rs, r) => rs + r.areaM2, 0),
      0
    );
    const totalCoreSample = sampleFloors.reduce((s, fl) => s + fl.totalAreaM2, 0);
    mainRoomEfficiencyPct =
      totalCoreSample > 0 ? r1(Math.min(98, (mainArea / totalCoreSample) * 100)) : 0;
  } else {
    mainRoomEfficiencyPct =
      buildableAreaM2 > 0 ? r1(Math.min(98, (coreAreaM2 / buildableAreaM2) * 100)) : 0;
  }

  let deadAreaWarning: string | undefined;
  if (minCornerAngleDeg < 40) {
    deadAreaWarning = `Góc đất rất nhọn (${minCornerAngleDeg}°) — mũi nhọn chỉ phù hợp làm tiểu cảnh/giếng trời, không nên ép phòng ở.`;
  } else if (deadAreaPct > 10) {
    deadAreaWarning = `Diện tích chết ${deadAreaPct}% (${deadAreaM2}m²) vượt ngưỡng 10% — nên chuyển sang phương án Tối đa diện tích hoặc điều chỉnh khoảng lùi (${frontSetback}m).`;
  }

  return {
    landAreaM2,
    buildableAreaM2,
    shellAreaM2: shellPlan.shellAreaM2,
    coreAreaM2,
    usableTotalM2,
    wedgeTotalM2,
    wedgeAssignedM2,
    deadAreaM2,
    utilizationPct,
    deadAreaPct,
    wedgeUtilizationPct,
    mainRoomEfficiencyPct,
    actualFrontageM,
    minCornerAngleDeg,
    deadAreaWarning,
  };
}

function scoreCandidate(
  cfg: HouseConfig,
  metrics: IrregularPlotMetrics,
  shell: IrregularShellPlan,
  profile: ParetoProfileId,
  estMinVND: number,
  baseCostRefVND: number,
  weights: OptimizerWeights,
  enableFengShui = true
): ScoreBreakdown {
  const deductions: string[] = [];

  // 1. Space Utilization (max weights.spaceUtilization = 25)
  const deadPenalty = Math.min(10, metrics.deadAreaPct * 0.65);
  const wedgeBonus = (metrics.wedgeUtilizationPct / 100) * 10;
  const floorRatio = Math.min(1, metrics.shellAreaM2 / Math.max(25, metrics.landAreaM2 * 0.85));
  const spaceRaw = Math.max(0, Math.min(25, floorRatio * 15 + wedgeBonus - deadPenalty));
  const spaceUtilization = r1((spaceRaw / 25) * weights.spaceUtilization);
  if (metrics.deadAreaPct > 5) {
    deductions.push(`Diện tích chết ${metrics.deadAreaPct}% (-${r1(deadPenalty)}đ)`);
  }

  // 2. Traffic & Function (max 20)
  const hallwayW = cfg.interior?.hallwayWidth ?? 1.1;
  let trafficRaw = 18.5;
  if (hallwayW >= 1.1) trafficRaw += 1.0;
  else if (hallwayW < 1.0) {
    trafficRaw -= 3.5;
    deductions.push('Hành lang hẹp < 1,0m');
  }
  if (cfg.layoutPattern === 'rear-stair') trafficRaw -= 0.8;
  const trafficFunction = r1((Math.max(0, Math.min(20, trafficRaw)) / 20) * weights.trafficFunction);

  // 3. Daylight & Ventilation (max 20)
  let daylightRaw = 13.0;
  if (shell.acuteLightwell) daylightRaw += 3.5;
  if (cfg.frontSetback >= 2.2) daylightRaw += 1.6;
  if (cfg.roofType === 'tum-terrace' || cfg.hasRooftopGarden) daylightRaw += 1.4;
  if (profile === 'daylight') daylightRaw += 0.5;
  if (!shell.acuteLightwell && cfg.landDepth > 13) {
    daylightRaw -= 2.5;
    deductions.push('Nhà sâu > 13m chưa mở giếng trời lớn');
  }
  const daylightVent = r1((Math.max(0, Math.min(20, daylightRaw)) / 20) * weights.daylightVent);

  // 4. Privacy & Adjacency (max 10)
  let privRaw = 8.8;
  if (cfg.frontSetback >= 2.0) privRaw += 0.7;
  if (profile === 'max-area' && cfg.frontSetback <= 1.5) {
    privRaw -= 0.8;
    deductions.push('Sân trước sát đường giảm khoảng đệm riêng tư');
  }
  const privacyAdjacency = r1((Math.max(0, Math.min(10, privRaw)) / 10) * weights.privacyAdjacency);

  // 5. Structure & Buildability (max 10)
  let structRaw = 8.2;
  if (profile === 'economical') structRaw += 1.3;
  if (shell.smartWedges.length >= 3) {
    structRaw -= 1.0;
    deductions.push('Nhiều vách/tủ vát theo cạnh xéo tăng công thi công');
  }
  if (cfg.roofType === 'flat') structRaw += 0.5;
  const structureBuildability = r1((Math.max(0, Math.min(10, structRaw)) / 10) * weights.structureBuildability);

  // 6. Cost Efficiency (max 10)
  const costRatio = baseCostRefVND > 0 ? estMinVND / baseCostRefVND : 1;
  const costRaw = Math.max(4.5, Math.min(10, 9.6 - (costRatio - 0.92) * 8));
  const costEfficiency = r1((costRaw / 10) * weights.costEfficiency);
  if (costRatio > 1.06) {
    deductions.push('Chi phí tăng do mở rộng sàn & hạng mục kính/sân');
  }

  // 7. Light Feng Shui (max 5, optional soft score)
  let fsRaw = enableFengShui ? 4.2 : 5.0;
  if (enableFengShui && shell.acuteLightwell) fsRaw += 0.6; // Hóa giải góc nhọn bằng giếng trời/cây xanh
  const lightFengShui = r1((Math.max(0, Math.min(5, fsRaw)) / 5) * weights.lightFengShui);

  const total = r1(
    spaceUtilization +
      trafficFunction +
      daylightVent +
      privacyAdjacency +
      structureBuildability +
      costEfficiency +
      lightFengShui
  );

  return {
    spaceUtilization,
    trafficFunction,
    daylightVent,
    privacyAdjacency,
    structureBuildability,
    costEfficiency,
    lightFengShui,
    total,
    deductionReasons: deductions,
  };
}

/**
 * Generates up to 3 genuinely distinct Pareto-optimal architectural solutions (A / B / C)
 * for any irregular land polygon:
 *  - Option A: Tối đa diện tích (Max Usable Area — minimal front setback, full slanted shell + built-in wedges)
 *  - Option B: Sáng thoáng (Daylight & Ventilation — deeper front courtyard, open terrace/skylight, wider corridor)
 *  - Option C: Tiết kiệm & Dễ thi công (Economical — flat roof, compact core, minimal slanted complexity)
 *
 * Strictly filtered by hard architectural validator (containment, frontage, 0 graph errors).
 * If only 1 valid option exists (e.g., very tiny/acute triangle), returns honestly without fake duplicates!
 */
export function generateIrregularParetoOptions(
  baseConfig: HouseConfig,
  pricingList?: PublicPricingMaterial[],
  catalogAssets?: PublicCatalogAssetRow[],
  customWeights?: Partial<OptimizerWeights>
): IrregularOptimizationResult {
  const poly = baseConfig.landPolygon;
  if (!poly || !isIrregularLandPolygon(poly)) {
    return {
      options: [],
      warnings: [],
      note: 'Chỉ áp dụng cho mảnh đất đa giác / đất méo.',
    };
  }

  const weights: OptimizerWeights = { ...DEFAULT_OPTIMIZER_WEIGHTS, ...(customWeights || {}) };
  const trueFrontage = getActualFrontageWidth(poly, baseConfig.landWidth);
  const minAngle = computeMinInteriorAngleDeg(poly);
  const warnings: string[] = [];
  if (minAngle < 40) {
    warnings.push(
      `Thửa đất có góc siêu nhọn (${minAngle}°): hiệu quả xây dựng thấp ở mũi nhọn — hệ thống tự động gán mũi nhọn làm tiểu cảnh/giếng trời, không ép phòng ở.`
    );
  }

  // ==================== PURE SOLVER V2.1 MULTI-TOPOLOGY PARETO ENGINE ====================
  if (shouldUseSolverV2ForConfig(baseConfig)) {
    const v2Specs: Array<{
      id: ParetoProfileId;
      code: 'A' | 'B' | 'C';
      strategy: StrategyId;
      title: string;
      subtitle: string;
      patch: Partial<HouseConfig>;
      pros: string[];
      cons: string[];
    }> = [
      {
        id: 'max-area',
        code: 'A',
        strategy: 'max-usable',
        title: 'Tối đa không gian ở (Lõi đa khối)',
        subtitle: 'Mở rộng phòng chính vào hậu rộng / cánh L / trục cạnh dài nhất',
        patch: { irregularStrategy: 'max-usable', roofType: baseConfig.roofType === 'tum-terrace' ? 'tum-terrace' : 'flat' },
        pros: [
          'Phòng khách, bếp ăn & phòng ngủ Master mở rộng tối đa theo thế đất',
          'Cửa mở & cửa sổ thật trên tường chung, tủ nông ≤ 0,6m',
        ],
        cons: ['Kết cấu 2 bậc/cánh L phức tạp hơn lõi vuông đơn'],
      },
      {
        id: 'daylight',
        code: 'B',
        strategy: 'daylight-open',
        title: 'Sáng thoáng & Sân vườn mở',
        subtitle: 'Tăng sân đệm + giếng trời cánh mở rộng + ban công & sân phơi',
        patch: { irregularStrategy: 'daylight-open' },
        pros: [
          'Sân trước thoáng rộng, mở giếng trời & sân cây góc nhọn đón gió tự nhiên',
          '0đ chi phí đóng tủ vát phức tạp, phòng chính 2 mặt thoáng',
        ],
        cons: ['Diện tích sàn kín ít hơn phương án A để đổi lấy sân vườn & sáng gió'],
      },
      {
        id: 'economical',
        code: 'C',
        strategy: 'economical-box',
        title: 'Tiết kiệm & Lõi vuông dễ thi công',
        subtitle: 'Lõi vuông thẳng trục 0°, lưới cột đều, phần méo để sân mở',
        patch: { irregularStrategy: 'economical-box', roofType: 'flat' },
        pros: [
          'Lưới cột vuông đều dễ xây dựng, chi phí tối ưu nhất',
          '0đ chi phí đóng tủ vát, không xây tường xéo tốn nhân công',
        ],
        cons: ['Diện tích sàn kín gọn hơn phương án lõi 2 bậc A'],
      },
    ];

    const v2Opts: IrregularDesignOption[] = [];
    const baseV2Est = calculatePaintEstimate(baseConfig, pricingList, { catalogAssets });
    const baseRefVND = baseV2Est.estimatedBuildCostMinVND || 1_400_000_000;

    for (const sp of v2Specs) {
      const candCfg: HouseConfig = {
        ...baseConfig,
        ...sp.patch,
        customRoomsByFloor: undefined,
      };
      const v2 = solveIrregularConfigV2(candCfg, { strategy: sp.strategy });
      if (!v2.validation.valid || v2.derived.floors.length === 0) continue;

      const d = v2.derived;
      const fl1 = d.floors[0];
      const est = calculatePaintEstimate(candCfg, pricingList, { catalogAssets });
      const cabRow = est.costBreakdown.find((r) => r.id === 'v2-shallow-cabinets');
      const cabinetCostVND = cabRow ? cabRow.subtotalVND : 0;

      const deductions: string[] = [];
      const spacePts = r1(
        Math.max(
          0,
          Math.min(
            weights.spaceUtilization,
            (d.landUtilization.pct / 88) * (weights.spaceUtilization * 0.65) +
              (d.mainRoomEfficiency.pct / 75) * (weights.spaceUtilization * 0.35) -
              d.deadAreaRatio.pct * 0.6
          )
        )
      );
      if (d.deadAreaRatio.pct > 5) deductions.push(`Diện tích chết ${d.deadAreaRatio.pct}%`);

      const doorCount = v2.model.openings.filter((o) => o.type !== 'window').length;
      const winRooms = new Set(v2.model.openings.filter((o) => o.type === 'window').map((o) => o.fromCellId));
      const primaryRooms = v2.model.cells.filter((c) => c.kind === 'room' && (c.roomType === 'living' || c.roomType === 'bedroom'));
      const litRatio = primaryRooms.length > 0 ? primaryRooms.filter((r) => winRooms.has(r.id)).length / primaryRooms.length : 1;

      const trafficPts = r1(Math.min(weights.trafficFunction, (doorCount > 0 ? 0.94 : 0.6) * weights.trafficFunction));
      const daylightPts = r1(
        Math.min(
          weights.daylightVent,
          (0.55 + litRatio * 0.35 + Math.min(0.1, d.totalOpenAreaM2 / 40)) * weights.daylightVent
        )
      );
      if (litRatio < 0.85) deductions.push(`Một số phòng chính chưa có cửa sổ trực tiếp (${Math.round(litRatio * 100)}%)`);

      const privPts = r1((sp.strategy === 'daylight-open' ? 0.94 : 0.88) * weights.privacyAdjacency);
      const structPts = r1(
        (sp.strategy === 'economical-box' ? 0.96 : v2.model.axisAngleDeg ? 0.8 : 0.88) * weights.structureBuildability
      );
      const costRatio = est.estimatedBuildCostMinVND / Math.max(1, baseRefVND);
      const costPts = r1(Math.max(3, Math.min(weights.costEfficiency, (1.28 - costRatio * 0.42) * weights.costEfficiency)));
      const fengPts = r1(0.9 * weights.lightFengShui);
      const total = r1(spacePts + trafficPts + daylightPts + privPts + structPts + costPts + fengPts);

      const shellPolyM = getV2ShellPolygonM(v2);
      const dummyShell: IrregularShellPlan = {
        shellPolygon: shellPolyM,
        shellAreaM2: fl1.shellAreaM2,
        landAreaM2: d.lotAreaM2,
        utilizationPct: d.landUtilization.pct,
        frontCutZ: 0,
        smartWedges: [],
        cabinetTotalAreaM2: fl1.cabinetAreaM2,
        cabinetCapM2: Math.min(2.5, fl1.enclosedFloorAreaM2 * 0.05),
        cabinetExceedsCap: false,
        storageTotalAreaM2: fl1.storageAreaM2,
        storageCapM2: Math.min(6.0, fl1.enclosedFloorAreaM2 * 0.14),
        storageExceedsCap: false,
        openZoneAreaM2: fl1.openFloorAreaM2,
      };

      v2Opts.push({
        id: sp.id,
        code: sp.code,
        title: sp.title,
        subtitle: v2.model.topologyTag || sp.subtitle,
        configPatch: sp.patch,
        shellPlan: dummyShell,
        unifiedFloorAreaM2: fl1.enclosedFloorAreaM2,
        cabinetAreaM2: fl1.cabinetAreaM2,
        cabinetCostVND,
        openZoneAreaM2: fl1.openFloorAreaM2,
        metrics: {
          landAreaM2: d.lotAreaM2,
          buildableAreaM2: d.buildableAreaM2,
          shellAreaM2: fl1.shellAreaM2,
          coreAreaM2: fl1.mainRoomsAreaM2,
          usableTotalM2: r1(fl1.enclosedFloorAreaM2 + fl1.openFloorAreaM2),
          wedgeTotalM2: d.wedgeUtilization.denominatorM2,
          wedgeAssignedM2: d.wedgeUtilization.numeratorM2,
          deadAreaM2: fl1.deadAreaM2,
          utilizationPct: d.landUtilization.pct,
          deadAreaPct: d.deadAreaRatio.pct,
          wedgeUtilizationPct: d.wedgeUtilization.pct,
          mainRoomEfficiencyPct: d.mainRoomEfficiency.pct,
          actualFrontageM: trueFrontage,
          minCornerAngleDeg: minAngle,
        },
        score: {
          spaceUtilization: spacePts,
          trafficFunction: trafficPts,
          daylightVent: daylightPts,
          privacyAdjacency: privPts,
          structureBuildability: structPts,
          costEfficiency: costPts,
          lightFengShui: fengPts,
          total,
          deductionReasons: deductions,
        },
        estimatedCostMinVND: est.estimatedBuildCostMinVND,
        estimatedCostMaxVND: est.estimatedBuildCostMaxVND,
        pros: sp.pros,
        cons: sp.cons,
        wedgeSummary: `${v2.model.topologyTag || sp.title} · Sàn kín ${fl1.enclosedFloorAreaM2}m²/T · Mở ${fl1.openFloorAreaM2}m²/T · Diện tích chết ${d.deadAreaRatio.pct}% · Sai số ${fl1.partitionDriftPct}%.`,
        topologySignature: `${sp.strategy}-${v2.model.morphology}-${v2.model.axisAngleDeg || 0}-${fl1.enclosedFloorAreaM2}`,
      });
    }

    return {
      options: v2Opts,
      warnings,
      note:
        v2Opts.length > 0
          ? `[Solver V2.1] Đã sinh ${v2Opts.length} phương án khác topology thật từ cùng 1 mô hình đa giác nguyên mm (không thay thế hồ sơ thiết kế chi tiết của Kiến trúc sư).`
          : 'Thửa đất quá hẹp hoặc không đủ điều kiện an toàn tối thiểu để sinh phương án hợp lệ.',
    };
  }

  // Candidate blueprints with genuinely different topology & trade-offs
  const blueprints: Array<{
    id: ParetoProfileId;
    code: 'A' | 'B' | 'C';
    title: string;
    subtitle: string;
    patch: Partial<HouseConfig>;
    pros: string[];
    cons: string[];
  }> = [
    {
      id: 'max-area',
      code: 'A',
      title: 'Tối đa diện tích',
      subtitle: 'Sàn kín bám ranh, tủ âm vát & khu phụ góc méo',
      patch: {
        landWidth: trueFrontage,
        frontSetback: 1.5,
        stairPosition: 'left',
        layoutPattern: 'mid-stair',
        roofType: baseConfig.roofType === 'tum-terrace' ? 'flat' : baseConfig.roofType,
        hasBalcony: true,
        hasGarage: false,
        hasCar: false,
        interior: {
          ...baseConfig.interior,
          hallwayWidth: 1.05,
        },
      },
      pros: [
        'Tận dụng tối đa diện tích sàn bám ranh đất méo',
        'Toàn bộ dải vát 2 bên làm tủ âm tường phẳng, phòng chính vuông vắn',
        'Diện tích chết ở mức thấp nhất',
      ],
      cons: [
        'Sân trước gọn (1,5m), khoảng đệm mặt đường ít hơn phương án Sáng thoáng',
        'Nhiều chi tiết tủ/vách vát theo cạnh xéo hơn',
      ],
    },
    {
      id: 'daylight',
      code: 'B',
      title: 'Sáng thoáng & Tiện nghi',
      subtitle: 'Hành lang rộng 1,2m, sân đệm thoáng & sân thượng mở',
      patch: {
        landWidth: trueFrontage,
        frontSetback: 2.6,
        stairPosition: 'right',
        layoutPattern: 'mid-stair',
        roofType: baseConfig.floors >= 2 ? 'tum-terrace' : 'flat',
        tumStyle: 'rear-open',
        hasRooftopGarden: true,
        hasBalcony: true,
        hasGarage: false,
        hasCar: false,
        interior: {
          ...baseConfig.interior,
          hallwayWidth: 1.2,
          balconyRailingStyle: 'glass',
        },
      },
      pros: [
        'Sáng tự nhiên & đối lưu gió tối ưu nhờ sân trước 2,6m + giếng trời góc nhọn + sân thượng mở',
        'Hành lang rộng 1,2m đi lại thoải mái, phòng ngủ sau thoáng',
        'Góc nhọn hóa giải thành giếng trời & khu giặt phơi thông thoáng',
      ],
      cons: [
        'Diện tích sàn kín ít hơn phương án A do chừa sân & khoảng thoáng lớn hơn',
        'Chi phí lan can kính & chống thấm sân thượng cao hơn đôi chút',
      ],
    },
    {
      id: 'economical',
      code: 'C',
      title: 'Tiết kiệm & Dễ thi công',
      subtitle: 'Mái bằng tối giản, lõi gọn, giảm tối đa tường xéo',
      patch: {
        landWidth: trueFrontage,
        frontSetback: 2.2,
        stairPosition: 'left',
        layoutPattern: 'mid-stair',
        roofType: 'flat',
        hasRooftopGarden: false,
        hasBalcony: true,
        hasGarage: false,
        hasCar: false,
        interior: {
          ...baseConfig.interior,
          hallwayWidth: 1.1,
          balconyRailingStyle: 'iron',
        },
      },
      pros: [
        'Chi phí xây dựng thấp nhất nhờ mái bằng gọn, lan can sắt sơn tĩnh điện & lưới kết cấu đơn giản',
        'Thang và WC chồng trục thẳng, giảm đường ống kỹ thuật & rủi ro thi công',
        'Cân bằng tốt giữa diện tích sử dụng và chi phí đầu tư',
      ],
      cons: [
        'Không có sân thượng tum mở rộng như phương án B',
        'Ít diện tích sàn hơn phương án A',
      ],
    },
  ];

  // Baseline cost reference for relative cost scoring
  const refEst = calculatePaintEstimate(baseConfig, pricingList, { catalogAssets });
  const baseCostRef = refEst.estimatedBuildCostMinVND || 1_500_000_000;

  const validOptions: IrregularDesignOption[] = [];
  const seenSignatures = new Set<string>();

  for (const bp of blueprints) {
    const candCfg: HouseConfig = {
      ...baseConfig,
      ...bp.patch,
      customRoomsByFloor: undefined,
    };
    const inscribed = solveInscribedHouseFootprint(poly, candCfg.frontSetback, 1.0);
    if (!inscribed) continue;

    const layouts = computeBuildingLayout(candCfg);
    if (!layouts.length) continue;

    // Hard Validator Gate: containment + zero graph errors
    const f1 = layouts[0];
    const insideOk = isRectInsidePolygon(f1.bounds.minX, f1.bounds.maxX, f1.bounds.minZ, f1.bounds.maxZ, poly);
    const hasHardErr = layouts.some((fl) => fl.graphValidation && !fl.graphValidation.valid);
    if (!insideOk || hasHardErr) continue;

    const policy: CabinetCapPolicy =
      bp.id === 'daylight'
        ? { preferOpenSideWedges: true, maxCabinetM2: 2.5, maxCabinetPct: 5 }
        : bp.id === 'economical'
        ? { noSideCabinets: true, maxCabinetM2: 2.5, maxCabinetPct: 5 }
        : { maxCabinetM2: 2.5, maxCabinetPct: 5, maxCabinetDepthM: 0.6 };

    const candOverrides =
      bp.id === 'economical'
        ? { ...(candCfg.irregularWedgeOverrides || {}), 'wedge-cab-left': 'planter' as const, 'wedge-cab-right': 'planter' as const }
        : bp.id === 'daylight'
        ? { ...(candCfg.irregularWedgeOverrides || {}), 'wedge-cab-left': 'open-balcony' as const, 'wedge-cab-right': 'open-balcony' as const }
        : candCfg.irregularWedgeOverrides;
    const candCfgWithWedges: HouseConfig = { ...candCfg, irregularWedgeOverrides: candOverrides };

    const shellPlan = buildIrregularShellPlan(poly, candCfgWithWedges.frontSetback, f1.bounds, candOverrides, policy);
    if (!shellPlan) continue;
    // Hard Validator Gate (P0.4): EVERY active slanted wedge polygon must sit strictly inside landPolygon
    const wedgesInsideOk = shellPlan.smartWedges.every((w) => isPolygonInsidePolygon(w.polygon, poly, 0.05));
    if (!wedgesInsideOk) continue;

    const metrics = computeIrregularPlotMetrics(poly, candCfgWithWedges.frontSetback, f1.bounds, shellPlan, layouts);
    const est = calculatePaintEstimate(candCfgWithWedges, pricingList, { catalogAssets });
    const cabRow = est.costBreakdown.find((r) => r.id === 'irregular-side-cabinets');
    const cabinetCostVND = cabRow ? cabRow.subtotalVND : 0;
    const score = scoreCandidate(
      candCfgWithWedges,
      metrics,
      shellPlan,
      bp.id,
      est.estimatedBuildCostMinVND,
      baseCostRef,
      weights,
      true
    );
    // Heavy penalty if cabinet exceeds cap or dead area > 10% (Section 9)
    if (shellPlan.cabinetExceedsCap) {
      score.spaceUtilization = r1(Math.max(0, score.spaceUtilization - 5));
      score.total = r1(Math.max(0, score.total - 5));
      score.deductionReasons.push(`Tủ âm vượt trần (${shellPlan.cabinetTotalAreaM2}m² > ${shellPlan.cabinetCapM2}m²/tầng)`);
    }

    const sig = `${candCfgWithWedges.frontSetback}-${candCfgWithWedges.stairPosition}-${candCfgWithWedges.roofType}-${bp.id}-${shellPlan.cabinetTotalAreaM2}`;
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);

    const wedgeParts: string[] = [];
    const leftW = shellPlan.smartWedges.find((w) => w.kind === 'side-cabinet-left');
    const rightW = shellPlan.smartWedges.find((w) => w.kind === 'side-cabinet-right');
    const rearW = shellPlan.smartWedges.find((w) => w.kind === 'rear-utility');
    if (leftW) wedgeParts.push(`trái làm ${leftW.labelFloor1} (${leftW.areaM2}m²)`);
    if (rightW) wedgeParts.push(`phải làm ${rightW.labelFloor1} (${rightW.areaM2}m²)`);
    if (rearW) wedgeParts.push(`sau làm ${rearW.labelFloor1} (${rearW.areaM2}m²)`);
    if (shellPlan.acuteLightwell) {
      wedgeParts.push(`góc nhọn ${shellPlan.acuteLightwell.angleDeg}° để mở (sân cây T1 / ban công T2 / sân phơi T3, ${shellPlan.acuteLightwell.areaM2}m²)`);
    }
    const wedgeSummary =
      wedgeParts.length > 0
        ? `Xử lý góc méo: ${wedgeParts.join(', ')}; tủ đóng ${shellPlan.cabinetTotalAreaM2}m²/T; diện tích chết ${metrics.deadAreaPct}%.`
        : `Tủ đóng ${shellPlan.cabinetTotalAreaM2}m²/T; diện tích chết ${metrics.deadAreaPct}%.`;

    const unifiedFloorAreaM2 = getUnifiedFloorAreaM2(f1, shellPlan);
    validOptions.push({
      id: bp.id,
      code: bp.code,
      title: bp.title,
      subtitle: bp.subtitle,
      configPatch: { ...bp.patch, irregularWedgeOverrides: candOverrides },
      shellPlan,
      unifiedFloorAreaM2,
      cabinetAreaM2: shellPlan.cabinetTotalAreaM2,
      cabinetCostVND,
      openZoneAreaM2: shellPlan.openZoneAreaM2,
      metrics,
      score,
      estimatedCostMinVND: est.estimatedBuildCostMinVND,
      estimatedCostMaxVND: est.estimatedBuildCostMaxVND,
      pros: bp.pros,
      cons: bp.cons,
      wedgeSummary,
      topologySignature: sig,
    });
  }

  return {
    options: validOptions,
    warnings,
    note:
      validOptions.length > 0
        ? `Đã phân tích ${validOptions.length} phương án phác thảo khác nhau theo trọng số hiện tại (không thay thế hồ sơ thiết kế chi tiết của Kiến trúc sư).`
        : 'Thửa đất quá hẹp hoặc góc quá nhọn để sinh phương án đạt ngưỡng an toàn tối thiểu — hãy điều chỉnh lại ranh đất hoặc khoảng lùi.',
  };
}
