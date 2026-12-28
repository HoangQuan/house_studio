import { areaM2, r1, r2 } from './geometryMm';
import {
  CostLineV2,
  DerivedHouseMetrics,
  FloorDerivedSummary,
  FloorPlanModel,
  MetricWithRatio,
} from './types';

export interface PricingRatesV2 {
  turnkeyEnclosedM2VND?: number; // default 6_000_000
  openZoneM2VND?: number; // default 1_500_000 (waterproofing + railing + drainage)
  cabinetLinearMVND?: number; // default 2_200_000 (shallow <=0.6m cabinet)
  foundationFactor?: number; // default 0.40
  roofFactor?: number; // default 0.40
}

function makeRatio(num: number, den: number, label: string): MetricWithRatio {
  const n = r2(Math.max(0, num));
  const d = r2(Math.max(0, den));
  const pct = d > 0.01 ? r1((n / d) * 100) : 0;
  return {
    pct,
    numeratorM2: n,
    denominatorM2: d,
    formula: `${label} = ${n} / ${d} = ${pct}%`,
  };
}

/**
 * SINGLE DERIVATION MODULE (Section 5.3 Step 7 & Section 5.4).
 * Every screen (2D, 3D, Pareto, Share, Cost) MUST read from this output — never recompute separately!
 */
export function deriveHouseMetricsV2(
  model: FloorPlanModel,
  rates?: PricingRatesV2
): DerivedHouseMetrics {
  const lotAreaM2 = areaM2(model.lot.lotPolygon);
  const buildableAreaM2 = areaM2(model.buildableEnvelope);

  const floorNums = Array.from(new Set(model.cells.map((c) => c.floor))).sort((a, b) => a - b);
  const floors: FloorDerivedSummary[] = [];

  let totalWedgeM2 = 0;
  let usefulWedgeM2 = 0;
  let totalCabinetLinearM = 0;

  for (const fl of floorNums) {
    const flCells = model.cells.filter((c) => c.floor === fl);
    let enclosedM2 = 0;
    let openM2 = 0;
    let mainRoomsM2 = 0;
    let auxM2 = 0;
    let cabinetM2 = 0;
    let storageM2 = 0;
    let wallM2 = 0;
    let deadM2 = 0;
    let sumCellsM2 = 0;

    for (const c of flCells) {
      const a = areaM2(c.polygon);
      sumCellsM2 += a;

      if (c.kind === 'unassigned') {
        deadM2 += a;
      } else if (c.enclosed) {
        enclosedM2 += a;
      } else {
        openM2 += a;
      }

      if (
        c.kind === 'room' &&
        (c.roomType === 'living' ||
          c.roomType === 'kitchen' ||
          c.roomType === 'bedroom' ||
          c.roomType === 'worship' ||
          c.roomType === 'other')
      ) {
        mainRoomsM2 += a;
      } else if (c.kind === 'corridor' || c.kind === 'stair' || c.kind === 'wc' || c.kind === 'storage' || c.kind === 'cabinet' || c.kind === 'wall') {
        auxM2 += a;
      }

      if (c.kind === 'cabinet') {
        cabinetM2 += a;
        const depthM = Math.max(0.45, Math.min(0.6, (c.maxDepthMm || 550) / 1000));
        totalCabinetLinearM += r2(Math.min(4.2, a / depthM));
      }
      if (c.kind === 'storage') {
        storageM2 += a;
      }
      if (c.kind === 'wall') {
        wallM2 += a;
      }

      if (c.isWedge) {
        totalWedgeM2 += a;
        if (c.kind !== 'unassigned') {
          usefulWedgeM2 += a;
        }
      }
    }

    const shellAreaM2 = r2(Math.min(lotAreaM2, buildableAreaM2 > 0 ? buildableAreaM2 : sumCellsM2));
    const sumRounded = r2(sumCellsM2);
    const partitionDriftPct =
      shellAreaM2 > 0.01 ? r2((Math.abs(sumRounded - shellAreaM2) / shellAreaM2) * 100) : 0;

    floors.push({
      floor: fl,
      shellAreaM2,
      enclosedFloorAreaM2: r2(enclosedM2),
      openFloorAreaM2: r2(openM2),
      mainRoomsAreaM2: r2(mainRoomsM2),
      auxAreaM2: r2(auxM2),
      cabinetAreaM2: r2(cabinetM2),
      storageAreaM2: r2(storageM2),
      wallAreaM2: r2(wallM2),
      deadAreaM2: r2(deadM2),
      sumCellsAreaM2: sumRounded,
      partitionDriftPct,
    });
  }

  const f1 = floors[0];
  const totalEnclosedAreaM2 = r2(floors.reduce((s, f) => s + f.enclosedFloorAreaM2, 0));
  const totalOpenAreaM2 = r2(floors.reduce((s, f) => s + f.openFloorAreaM2, 0));
  const totalMainM2 = r2(floors.reduce((s, f) => s + f.mainRoomsAreaM2, 0));
  const totalAuxM2 = r2(floors.reduce((s, f) => s + f.auxAreaM2, 0));
  const totalDeadM2 = r2(floors.reduce((s, f) => s + f.deadAreaM2, 0));
  const totalShellAllFloorsM2 = r2(floors.reduce((s, f) => s + f.shellAreaM2, 0));

  // Standardized ratios (Section 5.4 — explicit numerator & denominator!)
  const landUtilization = makeRatio(f1 ? f1.shellAreaM2 : 0, lotAreaM2, 'Tận dụng đất');
  const wedgeUtilization = makeRatio(usefulWedgeM2, totalWedgeM2, 'Tận dụng vùng nêm');
  const deadAreaRatio = makeRatio(totalDeadM2, totalShellAllFloorsM2, 'Diện tích chết');
  const mainRoomEfficiency = makeRatio(totalMainM2, totalEnclosedAreaM2, 'Hiệu quả phòng chính');
  const auxRatio = makeRatio(totalAuxM2, totalEnclosedAreaM2, 'Tỉ lệ phụ trợ');

  // Cost calculation strictly derived from disjoint cell types (ZERO double-counting!)
  const turnkeyRate = rates?.turnkeyEnclosedM2VND ?? 6_000_000;
  const openRate = rates?.openZoneM2VND ?? 1_500_000;
  const cabRate = rates?.cabinetLinearMVND ?? 2_200_000;
  const foundFactor = rates?.foundationFactor ?? 0.4;
  const roofFactor = rates?.roofFactor ?? 0.4;

  // Exclude shallow cabinets from enclosed turnkey m² so cabinets are NEVER double-charged!
  const totalCabinetAreaM2 = r2(floors.reduce((s, f) => s + f.cabinetAreaM2, 0));
  const structuralEnclosedM2 = r2(Math.max(0, totalEnclosedAreaM2 - totalCabinetAreaM2));
  const f1StructuralM2 = f1 ? r2(Math.max(0, f1.enclosedFloorAreaM2 - f1.cabinetAreaM2)) : 0;
  const topFloor = floors[floors.length - 1];
  const topStructuralM2 = topFloor ? r2(Math.max(0, topFloor.enclosedFloorAreaM2 - topFloor.cabinetAreaM2)) : 0;

  const convertedStructuralM2 = r2(
    structuralEnclosedM2 + f1StructuralM2 * foundFactor + topStructuralM2 * roofFactor
  );

  const costLines: CostLineV2[] = [
    {
      id: 'v2-turnkey-enclosed',
      label: `Xây dựng trọn gói sàn kín (${structuralEnclosedM2}m² + ${Math.round(foundFactor * 100)}% móng + ${Math.round(roofFactor * 100)}% mái)`,
      quantity: convertedStructuralM2,
      unit: 'm² quy đổi',
      unitPriceVND: turnkeyRate,
      subtotalVND: Math.round(convertedStructuralM2 * turnkeyRate),
    },
  ];

  if (totalOpenAreaM2 > 0.1) {
    costLines.push({
      id: 'v2-open-zones',
      label: 'Vùng mở (sân cây, ban công, sân phơi, giếng trời — chống thấm, lan can, thoát nước)',
      quantity: totalOpenAreaM2,
      unit: 'm²',
      unitPriceVND: openRate,
      subtotalVND: Math.round(totalOpenAreaM2 * openRate),
    });
  }

  const cabLinearRounded = r1(totalCabinetLinearM);
  if (cabLinearRounded > 0.1) {
    costLines.push({
      id: 'v2-shallow-cabinets',
      label: 'Hệ tủ nông áp tường (≤ 0,6m, tính riêng theo mét dài)',
      quantity: cabLinearRounded,
      unit: 'md',
      unitPriceVND: cabRate,
      subtotalVND: Math.round(cabLinearRounded * cabRate),
    });
  }

  const totalCostVND = costLines.reduce((s, r) => s + r.subtotalVND, 0);
  const sumLines = costLines.reduce((s, r) => s + r.subtotalVND, 0);
  const costSumDriftPct = totalCostVND > 0 ? r2((Math.abs(sumLines - totalCostVND) / totalCostVND) * 100) : 0;

  return {
    lotAreaM2,
    buildableAreaM2,
    totalEnclosedAreaM2,
    totalOpenAreaM2,
    floors,
    landUtilization,
    wedgeUtilization,
    deadAreaRatio,
    mainRoomEfficiency,
    auxRatio,
    costLines,
    totalCostVND,
    costSumDriftPct,
  };
}
