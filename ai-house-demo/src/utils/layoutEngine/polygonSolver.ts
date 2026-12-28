import { Point2D } from '../../types/house';

export interface ResidualZone {
  id: string;
  kind: 'rear-garden' | 'front-yard' | 'side-pocket';
  label: string;
  suggestion: string;
  cx: number;
  cz: number;
  areaM2: number;
  isAcuteCorner?: boolean;
}

export interface InscribedFootprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  centerX: number;
  centerZ: number;
  frontSetbackActual: number;
  rearSetbackActual: number;
  leftoverAreaM2: number;
  residualZones: ResidualZone[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Standard ray-casting point-in-polygon check (inclusive of boundary within eps).
 */
export function isPointInPolygon(pt: Point2D, poly: Point2D[], eps = 0.04): boolean {
  if (poly.length < 3) return false;
  // Boundary check first
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.z - a.z) * dz) / lenSq));
    const px = a.x + t * dx;
    const pz = a.z + t * dz;
    if (Math.hypot(pt.x - px, pt.z - pz) <= eps) return true;
  }

  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect =
      zi > pt.z !== zj > pt.z && pt.x < ((xj - xi) * (pt.z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Returns horizontal [xMin, xMax] interior interval of a simple polygon at scanline z.
 */
function horizontalSpanAtZ(poly: Point2D[], z: number): [number, number] | null {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((a.z <= z && b.z > z) || (b.z <= z && a.z > z)) {
      const t = (z - a.z) / (b.z - a.z);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  if (xs.length < 2) return null;
  xs.sort((u, v) => u - v);
  // Take widest valid interior span
  let bestSpan: [number, number] = [xs[0], xs[1]];
  let bestLen = xs[1] - xs[0];
  for (let k = 0; k + 1 < xs.length; k += 2) {
    const len = xs[k + 1] - xs[k];
    if (len > bestLen) {
      bestLen = len;
      bestSpan = [xs[k], xs[k + 1]];
    }
  }
  return bestLen > 0.5 ? bestSpan : null;
}

/**
 * Checks whether a rectangle [minX, maxX] x [minZ, maxZ] fits 100% inside `poly`.
 */
export function isRectInsidePolygon(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  poly: Point2D[]
): boolean {
  const corners: Point2D[] = [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
    { x: (minX + maxX) / 2, z: minZ },
    { x: (minX + maxX) / 2, z: maxZ },
    { x: minX, z: (minZ + maxZ) / 2 },
    { x: maxX, z: (minZ + maxZ) / 2 },
  ];
  return corners.every((c) => isPointInPolygon(c, poly, 0.05));
}

/**
 * Finds the Maximum Inscribed Axis-Aligned Rectangle (MIAR) inside an irregular land polygon
 * while respecting frontSetback (from frontmost maxZ) and rearSetback (>= 1.0m from minZ).
 * Works cleanly for nở hậu, tóp hậu, vát góc ngã tư, hình thang, và đa giác tự vẽ!
 */
export function solveInscribedHouseFootprint(
  poly: Point2D[],
  desiredFrontSetback: number,
  minRearSetback = 1.0
): InscribedFootprint | null {
  if (!poly || poly.length < 3) return null;

  let polyMinZ = Infinity;
  let polyMaxZ = -Infinity;
  let polyArea2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a.z < polyMinZ) polyMinZ = a.z;
    if (a.z > polyMaxZ) polyMaxZ = a.z;
    polyArea2 += a.x * b.z - b.x * a.z;
  }
  const polyArea = Math.abs(polyArea2) / 2;
  const totalDepth = polyMaxZ - polyMinZ;
  if (totalDepth < 6.5) return null;

  const frontSetback = Math.max(1.2, Math.min(desiredFrontSetback, totalDepth - 5.5));
  const zBackLimit = polyMinZ + Math.max(0.35, Math.min(minRearSetback, 0.5));
  const zFrontLimit = polyMaxZ - frontSetback;
  if (zFrontLimit - zBackLimit < 4.5) return null;

  // High-resolution scanlines between zBackLimit and zFrontLimit
  const steps = 60;
  const zSamples: number[] = [];
  const spans: Array<[number, number] | null> = [];
  for (let i = 0; i <= steps; i++) {
    const z = zBackLimit + ((zFrontLimit - zBackLimit) * i) / steps;
    zSamples.push(z);
    spans.push(horizontalSpanAtZ(poly, z));
  }

  let bestArea = 0;
  let bestRect: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;
  const margin = 0.06; // tight safe inset so main rooms capture maximum width without crossing plot boundary

  for (let i = 0; i < steps; i++) {
    if (!spans[i]) continue;
    let curMinX = spans[i]![0];
    let curMaxX = spans[i]![1];

    for (let j = i + 1; j <= steps; j++) {
      if (!spans[j]) break;
      curMinX = Math.max(curMinX, spans[j]![0]);
      curMaxX = Math.min(curMaxX, spans[j]![1]);

      const w = curMaxX - curMinX - margin * 2;
      const d = zSamples[j] - zSamples[i];
      if (w < 3.4 || d < 5.0) continue;

      const area = w * d;
      if (area > bestArea) {
        const candMinX = r2(curMinX + margin);
        const candMaxX = r2(curMaxX - margin);
        const candMinZ = r2(zSamples[i]);
        const candMaxZ = r2(zSamples[j]);
        if (isRectInsidePolygon(candMinX, candMaxX, candMinZ, candMaxZ, poly)) {
          bestArea = area;
          bestRect = { minX: candMinX, maxX: candMaxX, minZ: candMinZ, maxZ: candMaxZ };
        }
      }
    }
  }

  if (!bestRect) return null;

  const width = r2(bestRect.maxX - bestRect.minX);
  const depth = r2(bestRect.maxZ - bestRect.minZ);
  const residualZones = computePolygonResidualZones(
    poly,
    bestRect.minX,
    bestRect.maxX,
    bestRect.minZ,
    bestRect.maxZ
  );
  return {
    minX: bestRect.minX,
    maxX: bestRect.maxX,
    minZ: bestRect.minZ,
    maxZ: bestRect.maxZ,
    width,
    depth,
    centerX: r2((bestRect.minX + bestRect.maxX) / 2),
    centerZ: r2((bestRect.minZ + bestRect.maxZ) / 2),
    frontSetbackActual: r2(polyMaxZ - bestRect.maxZ),
    rearSetbackActual: r2(bestRect.minZ - polyMinZ),
    leftoverAreaM2: r2(Math.max(0, polyArea - width * depth)),
    residualZones,
  };
}

/**
 * Analyzes leftover irregular wedges outside the inscribed rectangular house footprint
 * (skewed rear acute corner, front yard, side widening pockets) so 2D & 3D can place
 * landscaping, skylights, and architectural labels right inside those zones!
 */
export function computePolygonResidualZones(
  poly: Point2D[],
  houseMinX: number,
  houseMaxX: number,
  houseMinZ: number,
  houseMaxZ: number
): ResidualZone[] {
  if (!poly || poly.length < 3) return [];
  const zones: ResidualZone[] = [];
  const polyMinZ = Math.min(...poly.map((p) => p.z));
  const polyMaxZ = Math.max(...poly.map((p) => p.z));

  // 1. Rear irregular zone / acute wedge behind houseMinZ
  if (houseMinZ - polyMinZ >= 0.8) {
    let sumX = 0;
    let sumZ = 0;
    let totalW = 0;
    const samples = 14;
    const dz = (houseMinZ - polyMinZ) / samples;
    for (let k = 0; k < samples; k++) {
      const z = polyMinZ + (k + 0.5) * dz;
      const sp = horizontalSpanAtZ(poly, z);
      if (!sp) continue;
      const w = sp[1] - sp[0];
      sumX += ((sp[0] + sp[1]) / 2) * w;
      sumZ += z * w;
      totalW += w;
    }
    const rearArea = r2(totalW * dz);
    if (rearArea >= 1.5 && totalW > 0) {
      const cx = r2(sumX / totalW);
      const cz = r2(sumZ / totalW);
      const isAcute = houseMinZ - polyMinZ >= 2.2;
      zones.push({
        id: 'res-rear',
        kind: 'rear-garden',
        label: isAcute ? 'Sân sau & Tiểu cảnh góc vát' : 'Sân sau & Giếng trời',
        suggestion: isAcute
          ? 'Hóa giải góc nhọn bằng sân vườn + giếng trời lấy sáng'
          : 'Lấy sáng, thông gió & phơi đồ',
        cx,
        cz,
        areaM2: rearArea,
        isAcuteCorner: isAcute,
      });
    }
  }

  // 2. Front yard zone in front of houseMaxZ
  if (polyMaxZ - houseMaxZ >= 1.0) {
    const midZ = (houseMaxZ + polyMaxZ) / 2;
    const sp = horizontalSpanAtZ(poly, midZ);
    if (sp) {
      const frontArea = r2((sp[1] - sp[0]) * (polyMaxZ - houseMaxZ));
      zones.push({
        id: 'res-front',
        kind: 'front-yard',
        label: 'Sân trước bám mặt tiền',
        suggestion: 'Cổng rào bám đường + sân để xe',
        cx: r2((sp[0] + sp[1]) / 2),
        cz: r2(midZ),
        areaM2: frontArea,
      });
    }
  }

  // 3. Left & Right side widening pockets (nở hậu / xéo cạnh)
  const midHouseZ = (houseMinZ + houseMaxZ) / 2;
  const midSpan = horizontalSpanAtZ(poly, midHouseZ);
  if (midSpan) {
    const leftGap = houseMinX - midSpan[0];
    if (leftGap >= 0.7) {
      zones.push({
        id: 'res-left',
        kind: 'side-pocket',
        label: 'Dải nở hậu trái',
        suggestion: 'Bồn cây / Tủ âm / Lối kỹ thuật',
        cx: r2(midSpan[0] + leftGap / 2),
        cz: r2(midHouseZ),
        areaM2: r2(leftGap * (houseMaxZ - houseMinZ) * 0.65),
      });
    }
    const rightGap = midSpan[1] - houseMaxX;
    if (rightGap >= 0.7) {
      zones.push({
        id: 'res-right',
        kind: 'side-pocket',
        label: 'Dải nở hậu phải',
        suggestion: 'Bồn cây / Tủ âm / Lối kỹ thuật',
        cx: r2(houseMaxX + rightGap / 2),
        cz: r2(midHouseZ),
        areaM2: r2(rightGap * (houseMaxZ - houseMinZ) * 0.65),
      });
    }
  }

  return zones;
}

export interface AcuteLightwellZone {
  apex: Point2D;
  vertices: Point2D[];
  cx: number;
  cz: number;
  areaM2: number;
  angleDeg: number;
}

export type IrregularWedgeRole = 'cabinet' | 'storage' | 'planter' | 'open-balcony' | 'wet-kitchen' | 'hidden';

export interface CabinetCapPolicy {
  maxCabinetM2?: number; // default 2.5 m²/floor
  maxCabinetPct?: number; // default 5% of floor area
  maxCabinetDepthM?: number; // default 0.6 m
  preferOpenSideWedges?: boolean; // true for daylight/economical Pareto profiles
  noSideCabinets?: boolean; // true for economical/minimal-millwork profile
}

export interface SmartWedgeZone {
  id: string;
  kind: 'rear-utility' | 'side-cabinet-left' | 'side-cabinet-right';
  role: 'cabinet' | 'storage' | 'planter' | 'open-balcony' | 'wet-kitchen';
  isOpenZone: boolean; // true for open-balcony / planter (NOT enclosed turnkey m²!)
  labelFloor1: string;
  labelFloor2?: string;
  labelUpper: string;
  polygon: Point2D[]; // EXACT clipped polygon strictly inside shellPolygon & landPolygon
  cx: number;
  cz: number;
  width: number;
  depth: number;
  maxDepthM: number; // ergonomic depth perpendicular to room wall (<= 0.6m for cabinets!)
  linearLengthM: number; // usable cabinet/wall run in linear meters for transparent millwork pricing
  areaM2: number; // EXACT shoelace area of `polygon`
}

export interface IrregularShellPlan {
  shellPolygon: Point2D[];
  shellAreaM2: number;
  landAreaM2: number;
  utilizationPct: number;
  frontCutZ: number;
  acuteLightwell?: AcuteLightwellZone;
  smartWedges: SmartWedgeZone[]; // active (non-hidden) clipped wedges
  hiddenWedgeIds?: string[]; // user-deleted wedges (can be restored)
  cabinetTotalAreaM2: number; // total active built-in cabinet area on this floor
  cabinetCapM2: number; // min(2.5m², 5% floorArea)
  cabinetExceedsCap: boolean;
  storageTotalAreaM2: number; // total active enclosed storage/wet-kitchen wedge area on this floor
  storageCapM2: number; // min(6.0m², 14% floorArea) — prevents mega-storage dumping!
  storageExceedsCap: boolean;
  openZoneAreaM2: number; // acute lightwell + open-balcony + planter area (NOT enclosed turnkey m²)
}

/**
 * Checks whether every vertex AND edge midpoint of `inner` lies strictly inside `outer`.
 */
export function isPolygonInsidePolygon(inner: Point2D[], outer: Point2D[], eps = 0.05): boolean {
  if (inner.length < 3 || outer.length < 3) return false;
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i];
    const b = inner[(i + 1) % inner.length];
    if (!isPointInPolygon(a, outer, eps)) return false;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    if (!isPointInPolygon(mid, outer, eps)) return false;
  }
  return true;
}

/**
 * General Sutherland-Hodgman half-plane clipper: keeps points where `evalFn(p) >= 0`.
 */
function clipPolygonByHalfPlane(poly: Point2D[], evalFn: (p: Point2D) => number): Point2D[] {
  if (!poly || poly.length < 3) return [];
  const out: Point2D[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const next = poly[(i + 1) % poly.length];
    const dCur = evalFn(cur);
    const dNext = evalFn(next);
    const curIn = dCur >= -1e-4;
    const nextIn = dNext >= -1e-4;

    if (curIn) out.push({ x: r2(cur.x), z: r2(cur.z) });
    if (curIn !== nextIn && Math.abs(dCur - dNext) > 1e-6) {
      const t = dCur / (dCur - dNext);
      out.push({
        x: r2(cur.x + t * (next.x - cur.x)),
        z: r2(cur.z + t * (next.z - cur.z)),
      });
    }
  }
  const cleaned: Point2D[] = [];
  for (const p of out) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 0.03) {
      cleaned.push(p);
    }
  }
  if (
    cleaned.length > 2 &&
    Math.hypot(cleaned[0].x - cleaned[cleaned.length - 1].x, cleaned[0].z - cleaned[cleaned.length - 1].z) <= 0.03
  ) {
    cleaned.pop();
  }
  return cleaned;
}

function polygonCentroid(pts: Point2D[]): Point2D {
  if (pts.length === 0) return { x: 0, z: 0 };
  let sx = 0;
  let sz = 0;
  for (const p of pts) {
    sx += p.x;
    sz += p.z;
  }
  return { x: r2(sx / pts.length), z: r2(sz / pts.length) };
}

/**
 * Shrinks a clipped wedge polygon slightly inward toward its centroid so it sits cleanly
 * inside the 0.18m perimeter masonry wall (0.00m protrusion outside land boundary!).
 */
function insetPolygonInward(pts: Point2D[], insetM = 0.1): Point2D[] {
  if (pts.length < 3) return pts;
  const c = polygonCentroid(pts);
  return pts.map((p) => {
    const dx = c.x - p.x;
    const dz = c.z - p.z;
    const len = Math.hypot(dx, dz);
    if (len < insetM * 1.6) return p;
    return {
      x: r2(p.x + (dx / len) * insetM),
      z: r2(p.z + (dz / len) * insetM),
    };
  });
}

function shoelaceArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return Math.abs(sum) / 2;
}

/**
 * Sutherland-Hodgman half-plane clip: keeps the portion of `poly` with z <= maxZ
 * (the built house shell behind the front setback line!).
 */
export function clipPolygonByMaxZ(poly: Point2D[], maxZ: number): Point2D[] {
  if (!poly || poly.length < 3) return [];
  const out: Point2D[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const next = poly[(i + 1) % poly.length];
    const curIn = cur.z <= maxZ + 1e-4;
    const nextIn = next.z <= maxZ + 1e-4;

    if (curIn) out.push({ x: r2(cur.x), z: r2(cur.z) });
    if (curIn !== nextIn && Math.abs(next.z - cur.z) > 1e-6) {
      const t = (maxZ - cur.z) / (next.z - cur.z);
      out.push({
        x: r2(cur.x + t * (next.x - cur.x)),
        z: r2(maxZ),
      });
    }
  }
  // Deduplicate consecutive coincident points
  const cleaned: Point2D[] = [];
  for (const p of out) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 0.04) {
      cleaned.push(p);
    }
  }
  if (
    cleaned.length > 2 &&
    Math.hypot(cleaned[0].x - cleaned[cleaned.length - 1].x, cleaned[0].z - cleaned[cleaned.length - 1].z) <= 0.04
  ) {
    cleaned.pop();
  }
  return cleaned;
}

/**
 * Detects any sharp acute corner (angle < 72°) at the rear of the building shell polygon
 * (e.g., the 55° rear-right corner of a skewed trapezoid) and carves a clean triangular
 * vertical skylight shaft (~1.8–3.2 m²) right at the apex to resolve feng-shui & bring natural light!
 */
export function detectAcuteCornerLightwell(shellPoly: Point2D[]): AcuteLightwellZone | undefined {
  if (shellPoly.length < 3) return undefined;
  const minZ = Math.min(...shellPoly.map((p) => p.z));
  const maxZ = Math.max(...shellPoly.map((p) => p.z));
  const midZ = (minZ + maxZ) / 2;

  let best: AcuteLightwellZone | undefined;
  const n = shellPoly.length;
  for (let i = 0; i < n; i++) {
    const prev = shellPoly[(i - 1 + n) % n];
    const cur = shellPoly[i];
    const next = shellPoly[(i + 1) % n];
    // Focus on rear corners (avoid carving the front facade!)
    if (cur.z > midZ) continue;

    const v1x = prev.x - cur.x;
    const v1z = prev.z - cur.z;
    const v2x = next.x - cur.x;
    const v2z = next.z - cur.z;
    const len1 = Math.hypot(v1x, v1z);
    const len2 = Math.hypot(v2x, v2z);
    if (len1 < 1.2 || len2 < 1.2) continue;

    const dot = (v1x * v2x + v1z * v2z) / (len1 * len2);
    const angleDeg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
    if (angleDeg < 72) {
      // Carve a ~2.2–2.8m leg along each adjacent edge so the triangular skylight is ~1.8–3.0 m²
      const leg1 = Math.min(len1 * 0.34, 2.4);
      const leg2 = Math.min(len2 * 0.34, 2.4);
      const p1: Point2D = {
        x: r2(cur.x + (v1x / len1) * leg1),
        z: r2(cur.z + (v1z / len1) * leg1),
      };
      const p2: Point2D = {
        x: r2(cur.x + (v2x / len2) * leg2),
        z: r2(cur.z + (v2z / len2) * leg2),
      };
      const tri = [cur, p1, p2];
      const areaM2 = r2(shoelaceArea(tri));
      if (areaM2 >= 0.8 && (!best || angleDeg < best.angleDeg)) {
        best = {
          apex: cur,
          vertices: tri,
          cx: r2((cur.x + p1.x + p2.x) / 3),
          cz: r2((cur.z + p1.z + p2.z) / 3),
          areaM2,
          angleDeg: Math.round(angleDeg),
        };
      }
    }
  }
  return best;
}

/**
 * Full-Utilization Irregular Plot Architectural Shell Plan:
 * - Builds the exterior house shell polygon flush against the slanted plot boundaries (minus front setback).
 * - Preserves squared core rooms inside for ergonomic furniture & 0-error traffic.
 * - Converts the slanted side pockets into built-in flush cabinetry/storage ("Hệ tủ âm tường vát"),
 *   the slanted rear zone into integrated interior utility (Bếp ướt/Kho T1, Phòng thay đồ/Góc làm việc T2+),
 *   and any sharp acute corner (< 72°) into a vertical Skylight Shaft ("Giếng trời góc nhọn").
 */
export function buildIrregularShellPlan(
  landPoly: Point2D[],
  desiredFrontSetback: number,
  coreBounds?: { minX: number; maxX: number; minZ: number; maxZ: number },
  wedgeOverrides?: Record<string, IrregularWedgeRole>,
  policy?: CabinetCapPolicy
): IrregularShellPlan | null {
  if (!landPoly || landPoly.length < 3) return null;
  const landAreaM2 = r2(shoelaceArea(landPoly));
  if (landAreaM2 < 20) return null;

  const polyMinZ = Math.min(...landPoly.map((p) => p.z));
  const polyMaxZ = Math.max(...landPoly.map((p) => p.z));
  const totalDepth = polyMaxZ - polyMinZ;
  const frontSetback = Math.max(1.2, Math.min(desiredFrontSetback, Math.max(1.5, totalDepth * 0.25)));
  const frontCutZ = coreBounds
    ? Math.max(coreBounds.maxZ, Math.min(polyMaxZ - 1.0, polyMaxZ - frontSetback))
    : polyMaxZ - frontSetback;

  const shellPolygon = clipPolygonByMaxZ(landPoly, frontCutZ);
  if (shellPolygon.length < 3) return null;

  const acuteLightwell = detectAcuteCornerLightwell(shellPolygon);
  const rawShellArea = shoelaceArea(shellPolygon);
  const shellAreaM2 = r2(Math.min(landAreaM2, Math.max(12, rawShellArea - (acuteLightwell?.areaM2 || 0))));
  const utilizationPct = Math.min(96, Math.round((shellAreaM2 / landAreaM2) * 1000) / 10);

  const coreAreaM2 = coreBounds
    ? r2((coreBounds.maxX - coreBounds.minX) * (coreBounds.maxZ - coreBounds.minZ))
    : shellAreaM2;
  const maxCabM2Cfg = policy?.maxCabinetM2 ?? 2.5;
  const maxCabPctCfg = policy?.maxCabinetPct ?? 5;
  const maxCabDepthM = Math.min(0.6, Math.max(0.4, policy?.maxCabinetDepthM ?? 0.6));
  const cabinetCapM2 = r2(Math.min(maxCabM2Cfg, (coreAreaM2 * maxCabPctCfg) / 100));

  const smartWedges: SmartWedgeZone[] = [];
  const hiddenWedgeIds: string[] = [];
  let usedCabinetAreaM2 = 0;

  const roleLabels = (
    role: SmartWedgeZone['role'],
    isRear: boolean
  ): { f1: string; f2: string; upper: string } => {
    if (role === 'open-balcony') {
      return {
        f1: 'Sân cây & Tiểu cảnh mở',
        f2: 'Ban công thoáng góc vát',
        upper: 'Sân phơi & Ban công góc vát',
      };
    }
    if (role === 'planter') {
      return {
        f1: 'Bồn cây & Tiểu cảnh vát',
        f2: 'Bồn hoa / Logia xanh',
        upper: 'Bồn hoa & Sân phơi vát',
      };
    }
    if (role === 'wet-kitchen') {
      return {
        f1: 'Bếp ướt & Khu giặt góc vát',
        f2: 'Phòng giặt / Logia kỹ thuật',
        upper: 'Sân phơi & Giặt góc vát',
      };
    }
    if (role === 'storage') {
      return isRear
        ? { f1: 'Kho & Bếp ướt có cửa', f2: 'Phòng thay đồ / Kho nhỏ', upper: 'Phòng kho / Sân phơi' }
        : { f1: 'Kho nhỏ có cửa', f2: 'Kho nhỏ / Tủ đồ', upper: 'Kho nhỏ' };
    }
    return {
      f1: 'Tủ nông áp tường',
      f2: 'Tủ áo nông áp tường',
      upper: 'Tủ đồ nông áp tường',
    };
  };

  const pushClippedWedge = (
    id: string,
    kind: SmartWedgeZone['kind'],
    defaultRole: SmartWedgeZone['role'],
    rawPoly: Point2D[],
    enforcedDepthM?: number
  ) => {
    if (rawPoly.length < 3) return;
    const insetPoly = insetPolygonInward(rawPoly, 0.1);
    const poly = isPolygonInsidePolygon(insetPoly, landPoly, 0.02) ? insetPoly : rawPoly;
    if (!isPolygonInsidePolygon(poly, landPoly, 0.04)) return;
    const area = r2(shoelaceArea(poly));
    if (area < 0.45) return;

    const override = wedgeOverrides?.[id];
    if (override === 'hidden') {
      hiddenWedgeIds.push(id);
      return;
    }
    const role: SmartWedgeZone['role'] = override || defaultRole;
    const isOpenZone = role === 'open-balcony' || role === 'planter';
    const xs = poly.map((p) => p.x);
    const zs = poly.map((p) => p.z);
    const w = r2(Math.max(...xs) - Math.min(...xs));
    const d = r2(Math.max(...zs) - Math.min(...zs));
    const c = polygonCentroid(poly);
    const labels = roleLabels(role, kind === 'rear-utility');
    const maxDepthM = r2(enforcedDepthM ?? (kind === 'rear-utility' ? d : w));
    const rawSpan = kind === 'rear-utility' ? w : d;
    const linearLengthM =
      role === 'cabinet'
        ? r2(Math.min(rawSpan, Math.max(0.8, area / Math.max(0.45, maxDepthM)), 4.2))
        : r2(Math.min(rawSpan, 4.5));

    if (role === 'cabinet') {
      usedCabinetAreaM2 = r2(usedCabinetAreaM2 + area);
    }

    smartWedges.push({
      id,
      kind,
      role,
      isOpenZone,
      labelFloor1: labels.f1,
      labelFloor2: labels.f2,
      labelUpper: labels.upper,
      polygon: poly,
      cx: c.x,
      cz: c.z,
      width: w,
      depth: d,
      maxDepthM,
      linearLengthM,
      areaM2: area,
    });
  };

  if (coreBounds) {
    // 1. Rear slanted utility wedge: STRICTLY capped at min(6.0m², 14% coreArea) so it NEVER becomes a 21m² mega-storage!
    // Excess rear skewed depth automatically becomes a disjoint OPEN Rear Garden (T1) / Rear Balcony (T2) / Drying Yard (T3)!
    const storageCapM2 = r2(Math.min(6.0, coreAreaM2 * 0.14));
    const rearDepth = coreBounds.minZ - polyMinZ;
    if (rearDepth >= 0.7) {
      let rearPoly = clipPolygonByHalfPlane(shellPolygon, (p) => coreBounds.minZ - 0.08 - p.z);
      if (acuteLightwell && rearPoly.length >= 3) {
        const p1 = acuteLightwell.vertices[1];
        const p2 = acuteLightwell.vertices[2];
        const apex = acuteLightwell.apex;
        const nx = -(p2.z - p1.z);
        const nz = p2.x - p1.x;
        const apexSign = (apex.x - p1.x) * nx + (apex.z - p1.z) * nz;
        const keepSign = apexSign >= 0 ? -1 : 1;
        rearPoly = clipPolygonByHalfPlane(rearPoly, (p) => keepSign * ((p.x - p1.x) * nx + (p.z - p1.z) * nz));
      }
      const rawRearArea = r2(shoelaceArea(rearPoly));
      if (rawRearArea > storageCapM2 && rearPoly.length >= 3) {
        // Binary-search exact horizontal split zSplit so enclosedRear area is strictly <= storageCapM2 (guaranteed even on wide-flaring trapezoids!)
        const rearZMin = Math.min(...rearPoly.map((p) => p.z));
        const rearZMax = Math.max(...rearPoly.map((p) => p.z));
        let lo = rearZMin;
        let hi = rearZMax;
        for (let iter = 0; iter < 10; iter++) {
          const mid = (lo + hi) / 2;
          const testPoly = clipPolygonByHalfPlane(rearPoly, (p) => p.z - mid);
          if (shoelaceArea(testPoly) > storageCapM2 * 0.96) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        const zSplit = r2(hi);
        const enclosedRear = clipPolygonByHalfPlane(rearPoly, (p) => p.z - zSplit);
        const openRear = clipPolygonByHalfPlane(rearPoly, (p) => zSplit - 0.06 - p.z);
        pushClippedWedge('wedge-rear-utility', 'rear-utility', 'wet-kitchen', enclosedRear);
        if (shoelaceArea(openRear) >= 0.8) {
          pushClippedWedge('wedge-rear-open', 'rear-utility', 'open-balcony', openRear);
        }
      } else {
        pushClippedWedge('wedge-rear-utility', 'rear-utility', 'wet-kitchen', rearPoly);
      }
    }

    // 2. Side wedges: VALUE-BASED assignment with STRICT Cabinet Cap (<= 0.6m deep, <= min(2.5m², 5% floor))!
    // NEVER turn a wide 4-6m² slanted pocket into a giant closet!
    const handleSideWedge = (side: 'left' | 'right') => {
      const id = side === 'left' ? 'wedge-cab-left' : 'wedge-cab-right';
      const kind = side === 'left' ? 'side-cabinet-left' : 'side-cabinet-right';
      let fullSidePoly =
        side === 'left'
          ? clipPolygonByHalfPlane(shellPolygon, (p) => coreBounds.minX - 0.06 - p.x)
          : clipPolygonByHalfPlane(shellPolygon, (p) => p.x - (coreBounds.maxX + 0.06));
      fullSidePoly = clipPolygonByHalfPlane(fullSidePoly, (p) => p.z - (coreBounds.minZ + 0.1));
      fullSidePoly = clipPolygonByHalfPlane(fullSidePoly, (p) => coreBounds.maxZ - 0.1 - p.z);
      if (fullSidePoly.length < 3) return;

      const fullArea = r2(shoelaceArea(fullSidePoly));
      if (fullArea < 0.45) return;
      const xs = fullSidePoly.map((p) => p.x);
      const maxWidth = r2(Math.max(...xs) - Math.min(...xs));
      const userOverride = wedgeOverrides?.[id];

      // If user explicitly chose a non-cabinet role OR policy prefers open side zones OR wide pocket (> 0.95m wide):
      // assign as Open Side Garden (T1) / Open Balcony (T2) / Drying Logia (T3) — high value, 0 wasted millwork cost!
      const shouldBeOpen =
        userOverride === 'open-balcony' ||
        userOverride === 'planter' ||
        policy?.preferOpenSideWedges ||
        policy?.noSideCabinets ||
        (!userOverride && maxWidth >= 0.95 && fullArea >= 2.0);

      if (shouldBeOpen) {
        pushClippedWedge(id, kind, policy?.noSideCabinets ? 'planter' : 'open-balcony', fullSidePoly);
        return;
      }

      if (userOverride === 'storage' || userOverride === 'wet-kitchen') {
        pushClippedWedge(id, kind, userOverride, fullSidePoly);
        return;
      }

      // Shallow wall-hugged cabinet strip: strictly <= maxCabDepthM (0.6m) AND <= remaining cabinet budget!
      const remainingCabBudget = r2(Math.max(0, cabinetCapM2 - usedCabinetAreaM2));
      if (remainingCabBudget < 0.55) {
        // Cabinet cap reached! Convert remaining side pocket to open planter/balcony instead of over-building closets
        pushClippedWedge(id, kind, 'open-balcony', fullSidePoly);
        return;
      }

      let cabPoly =
        side === 'left'
          ? clipPolygonByHalfPlane(fullSidePoly, (p) => p.x - (coreBounds.minX - 0.06 - maxCabDepthM))
          : clipPolygonByHalfPlane(fullSidePoly, (p) => coreBounds.maxX + 0.06 + maxCabDepthM - p.x);

      // Trim Z-length if needed so cabinet area strictly respects remainingCabBudget (<= min(2.5m², 5% floor))
      const cabAreaRaw = shoelaceArea(cabPoly);
      if (cabAreaRaw > remainingCabBudget && cabPoly.length >= 3) {
        const zs = cabPoly.map((p) => p.z);
        const zMin = Math.min(...zs);
        const zMax = Math.max(...zs);
        const keepRatio = Math.max(0.25, (remainingCabBudget / cabAreaRaw) * 0.94);
        const keepLen = (zMax - zMin) * keepRatio;
        const zMid = (zMin + zMax) / 2;
        cabPoly = clipPolygonByHalfPlane(cabPoly, (p) => p.z - (zMid - keepLen / 2));
        cabPoly = clipPolygonByHalfPlane(cabPoly, (p) => zMid + keepLen / 2 - p.z);
      }
      pushClippedWedge(id, kind, 'cabinet', cabPoly, maxCabDepthM);
    };

    handleSideWedge('left');
    handleSideWedge('right');
  }

  const cabinetTotalAreaM2 = r2(
    smartWedges.filter((w) => w.role === 'cabinet').reduce((s, w) => s + w.areaM2, 0)
  );
  const storageCapM2Final = r2(Math.min(6.0, coreAreaM2 * 0.14));
  const storageTotalAreaM2 = r2(
    smartWedges
      .filter((w) => w.role === 'storage' || w.role === 'wet-kitchen')
      .reduce((s, w) => s + w.areaM2, 0)
  );
  const openZoneAreaM2 = r2(
    (acuteLightwell?.areaM2 || 0) +
      smartWedges.filter((w) => w.isOpenZone).reduce((s, w) => s + w.areaM2, 0)
  );

  return {
    shellPolygon,
    shellAreaM2,
    landAreaM2,
    utilizationPct,
    frontCutZ: r2(frontCutZ),
    acuteLightwell,
    smartWedges,
    hiddenWedgeIds,
    cabinetTotalAreaM2,
    cabinetCapM2,
    cabinetExceedsCap: cabinetTotalAreaM2 > cabinetCapM2 + 0.1,
    storageTotalAreaM2,
    storageCapM2: storageCapM2Final,
    storageExceedsCap: storageTotalAreaM2 > storageCapM2Final + 0.25,
    openZoneAreaM2,
  };
}
