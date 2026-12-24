import { Point2D } from '../../types/house';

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
  const zBackLimit = polyMinZ + Math.max(0.8, minRearSetback);
  const zFrontLimit = polyMaxZ - frontSetback;
  if (zFrontLimit - zBackLimit < 4.5) return null;

  // Sample scanlines between zBackLimit and zFrontLimit
  const steps = 28;
  const zSamples: number[] = [];
  const spans: Array<[number, number] | null> = [];
  for (let i = 0; i <= steps; i++) {
    const z = zBackLimit + ((zFrontLimit - zBackLimit) * i) / steps;
    zSamples.push(z);
    spans.push(horizontalSpanAtZ(poly, z));
  }

  let bestArea = 0;
  let bestRect: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;
  const margin = 0.08; // safe inset from slanted boundary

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
  };
}
