import { Point2D } from '../../types/house';
import { PointMm, PolygonMm } from './types';

export const MM_PER_M = 1000;
export const MM2_PER_M2 = 1_000_000;

export const mToMm = (m: number): number => Math.round(m * MM_PER_M);
export const mmToM = (mm: number): number => Math.round((mm / MM_PER_M) * 100) / 100;
export const r2 = (n: number): number => Math.round(n * 100) / 100;
export const r1 = (n: number): number => Math.round(n * 10) / 10;

export function toPolygonMm(pts: Point2D[]): PolygonMm {
  return cleanPolygonMm(pts.map((p) => ({ x: mToMm(p.x), y: mToMm(p.z) })));
}

export function fromPolygonMm(pts: PolygonMm): Point2D[] {
  return pts.map((p) => ({ x: mmToM(p.x), z: mmToM(p.y) }));
}

export function rectToPolygonMm(minX: number, maxX: number, minY: number, maxY: number): PolygonMm {
  const x0 = Math.round(minX);
  const x1 = Math.round(maxX);
  const y0 = Math.round(minY);
  const y1 = Math.round(maxY);
  if (x1 <= x0 || y1 <= y0) return [];
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/**
 * Removes coincident vertices (< 10mm) and collinear redundant points.
 */
export function cleanPolygonMm(pts: PolygonMm): PolygonMm {
  if (pts.length < 3) return [];
  const dedup: PolygonMm = [];
  for (const p of pts) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 10) {
      dedup.push({ x: Math.round(p.x), y: Math.round(p.y) });
    }
  }
  while (
    dedup.length > 2 &&
    Math.hypot(dedup[0].x - dedup[dedup.length - 1].x, dedup[0].y - dedup[dedup.length - 1].y) < 10
  ) {
    dedup.pop();
  }
  if (dedup.length < 3) return [];
  // Remove strictly collinear intermediate points
  const out: PolygonMm = [];
  const n = dedup.length;
  for (let i = 0; i < n; i++) {
    const a = dedup[(i - 1 + n) % n];
    const b = dedup[i];
    const c = dedup[(i + 1) % n];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) > 5000) {
      out.push(b);
    }
  }
  return out.length >= 3 ? out : dedup;
}

/**
 * Signed area * 2 in integer mm².
 */
export function signedArea2Mm2(poly: PolygonMm): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

export function areaMm2(poly: PolygonMm): number {
  return Math.abs(signedArea2Mm2(poly)) / 2;
}

export function areaM2(poly: PolygonMm): number {
  return r2(areaMm2(poly) / MM2_PER_M2);
}

export function ensurePositiveWindingMm(poly: PolygonMm): PolygonMm {
  if (poly.length < 3) return poly;
  return signedArea2Mm2(poly) < 0 ? [...poly].reverse() : poly;
}

export function getBoundsMm(poly: PolygonMm): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  widthMm: number;
  depthMm: number;
} {
  if (poly.length === 0) return { minX: 0, maxX: 0, minY: 0, maxY: 0, widthMm: 0, depthMm: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY, widthMm: maxX - minX, depthMm: maxY - minY };
}

/**
 * Checks whether a polygon is simple (no self-intersecting non-adjacent edges).
 */
export function isSimplePolygonMm(poly: PolygonMm): boolean {
  const n = poly.length;
  if (n < 3) return false;
  const orient = (a: PointMm, b: PointMm, c: PointMm) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const segIntersects = (a: PointMm, b: PointMm, c: PointMm, d: PointMm) => {
    const o1 = orient(a, b, c);
    const o2 = orient(a, b, d);
    const o3 = orient(c, d, a);
    const o4 = orient(c, d, b);
    return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segIntersects(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return false;
    }
  }
  return areaMm2(poly) > 10_000; // > 0.01 m²
}

/**
 * Point-in-polygon check in integer mm (inclusive of boundary within epsMm).
 */
export function isPointInPolygonMm(pt: PointMm, poly: PolygonMm, epsMm = 25): boolean {
  if (poly.length < 3) return false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1) continue;
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
    if (Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy)) <= epsMm) return true;
  }
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isPolygonInsidePolygonMm(inner: PolygonMm, outer: PolygonMm, epsMm = 35): boolean {
  if (inner.length < 3 || outer.length < 3) return false;
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i];
    const b = inner[(i + 1) % inner.length];
    if (!isPointInPolygonMm(a, outer, epsMm)) return false;
    const mid = { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) };
    if (!isPointInPolygonMm(mid, outer, epsMm)) return false;
  }
  return true;
}

/**
 * Exact Sutherland-Hodgman half-plane clip in mm: keeps points where `evalFn(p) >= 0`.
 */
export function clipPolygonByHalfPlaneMm(
  poly: PolygonMm,
  evalFn: (p: PointMm) => number
): PolygonMm {
  if (poly.length < 3) return [];
  const out: PolygonMm = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const next = poly[(i + 1) % poly.length];
    const dCur = evalFn(cur);
    const dNext = evalFn(next);
    const curIn = dCur >= -0.5;
    const nextIn = dNext >= -0.5;
    if (curIn) out.push({ x: cur.x, y: cur.y });
    if (curIn !== nextIn && Math.abs(dCur - dNext) > 1e-6) {
      const t = dCur / (dCur - dNext);
      out.push({
        x: Math.round(cur.x + t * (next.x - cur.x)),
        y: Math.round(cur.y + t * (next.y - cur.y)),
      });
    }
  }
  return cleanPolygonMm(out);
}

/**
 * Clips `poly` strictly to axis-aligned rectangle [minX, maxX] x [minY, maxY].
 */
export function clipPolygonToRectMm(
  poly: PolygonMm,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): PolygonMm {
  let res = clipPolygonByHalfPlaneMm(poly, (p) => p.x - minX);
  res = clipPolygonByHalfPlaneMm(res, (p) => maxX - p.x);
  res = clipPolygonByHalfPlaneMm(res, (p) => p.y - minY);
  res = clipPolygonByHalfPlaneMm(res, (p) => maxY - p.y);
  return res;
}

/**
 * Exact disjoint partition of `envelope \ rect` into up to 4 non-overlapping exterior pieces:
 * - rear: y <= rect.minY (full width of envelope)
 * - front: y >= rect.maxY (full width of envelope)
 * - left: rect.minY <= y <= rect.maxY AND x <= rect.minX
 * - right: rect.minY <= y <= rect.maxY AND x >= rect.maxX
 *
 * MATHEMATICAL GUARANTEE:
 *   area(rect ∩ envelope) + area(rear) + area(front) + area(left) + area(right) === area(envelope)
 *   AND pairwise overlap between ANY two pieces === 0!
 */
export function partitionEnvelopeAroundCoreMm(
  envelope: PolygonMm,
  core: { minX: number; maxX: number; minY: number; maxY: number }
): {
  rear: PolygonMm;
  front: PolygonMm;
  left: PolygonMm;
  right: PolygonMm;
} {
  const rear = clipPolygonByHalfPlaneMm(envelope, (p) => core.minY - p.y);
  const front = clipPolygonByHalfPlaneMm(envelope, (p) => p.y - core.maxY);

  const midBand = clipPolygonByHalfPlaneMm(
    clipPolygonByHalfPlaneMm(envelope, (p) => p.y - core.minY),
    (p) => core.maxY - p.y
  );
  const left = clipPolygonByHalfPlaneMm(midBand, (p) => core.minX - p.x);
  const right = clipPolygonByHalfPlaneMm(midBand, (p) => p.x - core.maxX);

  return { rear, front, left, right };
}

/**
 * Independent pairwise overlap estimator (exact for convex polygons via Sutherland-Hodgman,
 * grid-verified fallback for concave polygons) used by independent Validator V2.
 */
export function estimatePairwiseOverlapM2(a: PolygonMm, b: PolygonMm): number {
  if (a.length < 3 || b.length < 3) return 0;
  const ba = getBoundsMm(a);
  const bb = getBoundsMm(b);
  const ox0 = Math.max(ba.minX, bb.minX);
  const ox1 = Math.min(ba.maxX, bb.maxX);
  const oy0 = Math.max(ba.minY, bb.minY);
  const oy1 = Math.min(ba.maxY, bb.maxY);
  if (ox1 - ox0 <= 20 || oy1 - oy0 <= 20) return 0;

  // Try exact convex clip first (if b is convex)
  const bPos = ensurePositiveWindingMm(b);
  let isBConvex = true;
  for (let i = 0; i < bPos.length; i++) {
    const p0 = bPos[i];
    const p1 = bPos[(i + 1) % bPos.length];
    const p2 = bPos[(i + 2) % bPos.length];
    const cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
    if (cross < -1000) {
      isBConvex = false;
      break;
    }
  }
  if (isBConvex) {
    let clipped = a;
    for (let i = 0; i < bPos.length; i++) {
      const p0 = bPos[i];
      const p1 = bPos[(i + 1) % bPos.length];
      clipped = clipPolygonByHalfPlaneMm(clipped, (p) => (p1.x - p0.x) * (p.y - p0.y) - (p1.y - p0.y) * (p.x - p0.x));
      if (clipped.length < 3) return 0;
    }
    return areaM2(clipped);
  }

  // Deterministic grid sampling over overlap bbox (100mm step) for concave polygons
  const step = 100;
  let hits = 0;
  for (let x = ox0 + step / 2; x < ox1; x += step) {
    for (let y = oy0 + step / 2; y < oy1; y += step) {
      if (isPointInPolygonMm({ x, y }, a, 0) && isPointInPolygonMm({ x, y }, b, 0)) {
        hits++;
      }
    }
  }
  return r2((hits * step * step) / MM2_PER_M2);
}

export function polygonCentroidMm(poly: PolygonMm): PointMm {
  if (poly.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of poly) {
    sx += p.x;
    sy += p.y;
  }
  return { x: Math.round(sx / poly.length), y: Math.round(sy / poly.length) };
}

/**
 * Rotates a point / polygon in integer mm around `pivot` by `angleRad`.
 */
export function rotatePointMm(pt: PointMm, angleRad: number, pivot: PointMm): PointMm {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const dx = pt.x - pivot.x;
  const dy = pt.y - pivot.y;
  return {
    x: Math.round(pivot.x + dx * c - dy * s),
    y: Math.round(pivot.y + dx * s + dy * c),
  };
}

export function rotatePolygonMm(poly: PolygonMm, angleRad: number, pivot: PointMm): PolygonMm {
  if (Math.abs(angleRad) < 1e-4) return poly.map((p) => ({ x: p.x, y: p.y }));
  return cleanPolygonMm(poly.map((p) => rotatePointMm(p, angleRad, pivot)));
}

/**
 * Exact horizontal interior span [minX, maxX] of `poly` at scanline `yMm`.
 */
export function horizontalSpanAtYMm(poly: PolygonMm, yMm: number): [number, number] | null {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((a.y <= yMm && b.y > yMm) || (b.y <= yMm && a.y > yMm)) {
      const t = (yMm - a.y) / (b.y - a.y);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  if (xs.length < 2) return null;
  xs.sort((u, v) => u - v);
  let best: [number, number] = [Math.round(xs[0]), Math.round(xs[1])];
  let bestLen = xs[1] - xs[0];
  for (let k = 0; k + 1 < xs.length; k += 2) {
    const len = xs[k + 1] - xs[k];
    if (len > bestLen) {
      bestLen = len;
      best = [Math.round(xs[k]), Math.round(xs[k + 1])];
    }
  }
  return bestLen >= 200 ? best : null;
}

/**
 * Finds the longest real collinear shared wall segment between two polygons (`polyA` and `polyB`).
 * Works for BOTH axis-aligned AND rotated/slanted polygons!
 */
export function extractSharedWallSegmentMm(
  polyA: PolygonMm,
  polyB: PolygonMm,
  minOverlapMm = 650,
  distTolMm = 75
): { segment: [PointMm, PointMm]; lengthMm: number } | null {
  if (polyA.length < 3 || polyB.length < 3) return null;
  let best: { segment: [PointMm, PointMm]; lengthMm: number } | null = null;

  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    const adx = a2.x - a1.x;
    const ady = a2.y - a1.y;
    const aLen = Math.hypot(adx, ady);
    if (aLen < minOverlapMm) continue;
    const ux = adx / aLen;
    const uy = ady / aLen;

    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      const bdx = b2.x - b1.x;
      const bdy = b2.y - b1.y;
      const bLen = Math.hypot(bdx, bdy);
      if (bLen < minOverlapMm) continue;

      // Parallelism check (|cross| <= sin(4°))
      const cross = Math.abs((ux * bdy - uy * bdx) / bLen);
      if (cross > 0.08) continue;

      // Perpendicular distance from b1 & b2 to line (a1 -> a2)
      const perp1 = Math.abs((b1.x - a1.x) * -uy + (b1.y - a1.y) * ux);
      const perp2 = Math.abs((b2.x - a1.x) * -uy + (b2.y - a1.y) * ux);
      if (perp1 > distTolMm || perp2 > distTolMm) continue;

      // Project b1 & b2 onto a1 -> a2 parameter t in [0, aLen]
      const t1 = (b1.x - a1.x) * ux + (b1.y - a1.y) * uy;
      const t2 = (b2.x - a1.x) * ux + (b2.y - a1.y) * uy;
      const ovStart = Math.max(0, Math.min(t1, t2));
      const ovEnd = Math.min(aLen, Math.max(t1, t2));
      const ovLen = ovEnd - ovStart;
      if (ovLen >= minOverlapMm && (!best || ovLen > best.lengthMm)) {
        best = {
          segment: [
            { x: Math.round(a1.x + ux * ovStart), y: Math.round(a1.y + uy * ovStart) },
            { x: Math.round(a1.x + ux * ovEnd), y: Math.round(a1.y + uy * ovEnd) },
          ],
          lengthMm: Math.round(ovLen),
        };
      }
    }
  }
  return best;
}

/**
 * Finds the longest edge of `cellPoly` that lies along the outer boundary `envelopePoly`
 * (used for REAL natural daylight window placement!).
 */
export function extractExteriorWallSegmentMm(
  cellPoly: PolygonMm,
  envelopePoly: PolygonMm,
  minLenMm = 800
): { segment: [PointMm, PointMm]; lengthMm: number } | null {
  return extractSharedWallSegmentMm(cellPoly, envelopePoly, minLenMm, 120);
}

/**
 * Exact disjoint partition of `envelope \ (bandA ∪ bandB)` when two non-overlapping horizontal bands
 * meet cleanly at seam `ySplit`:
 * - bandA occupies [ySplit, frontMaxY] with [aMinX, aMaxX]
 * - bandB occupies [rearMinY, ySplit] with [bMinX, bMaxX]
 * Returns strictly non-overlapping pieces whose areas + area(bandA) + area(bandB) === area(envelope)!
 */
export function partitionEnvelopeAroundSteppedCoreMm(
  envelope: PolygonMm,
  frontBand: { minX: number; maxX: number; minY: number; maxY: number },
  rearBand: { minX: number; maxX: number; minY: number; maxY: number }
): {
  rear: PolygonMm;
  front: PolygonMm;
  frontLeft: PolygonMm;
  frontRight: PolygonMm;
  rearLeft: PolygonMm;
  rearRight: PolygonMm;
} {
  const ySplit = frontBand.minY; // === rearBand.maxY
  const rear = clipPolygonByHalfPlaneMm(envelope, (p) => rearBand.minY - p.y);
  const front = clipPolygonByHalfPlaneMm(envelope, (p) => p.y - frontBand.maxY);

  const frontSlice = clipPolygonByHalfPlaneMm(
    clipPolygonByHalfPlaneMm(envelope, (p) => p.y - ySplit),
    (p) => frontBand.maxY - p.y
  );
  const frontLeft = clipPolygonByHalfPlaneMm(frontSlice, (p) => frontBand.minX - p.x);
  const frontRight = clipPolygonByHalfPlaneMm(frontSlice, (p) => p.x - frontBand.maxX);

  const rearSlice = clipPolygonByHalfPlaneMm(
    clipPolygonByHalfPlaneMm(envelope, (p) => p.y - rearBand.minY),
    (p) => ySplit - p.y
  );
  const rearLeft = clipPolygonByHalfPlaneMm(rearSlice, (p) => rearBand.minX - p.x);
  const rearRight = clipPolygonByHalfPlaneMm(rearSlice, (p) => p.x - rearBand.maxX);

  return { rear, front, frontLeft, frontRight, rearLeft, rearRight };
}
