import { Point2D } from '../types/house';

export type LandPresetType = 'rectangle' | 'wider-back' | 'narrower-back' | 'chamfer' | 'l-shape';

export function createRectPolygon(w: number, d: number): Point2D[] {
  const hw = Math.round((w / 2) * 10) / 10;
  const hd = Math.round((d / 2) * 10) / 10;
  // Clockwise: Back-Left -> Back-Right -> Front-Right -> Front-Left
  return [
    { x: -hw, z: -hd },
    { x: hw, z: -hd },
    { x: hw, z: hd },
    { x: -hw, z: hd },
  ];
}

export function createLandPreset(type: LandPresetType, w: number, d: number): Point2D[] {
  const hw = w / 2;
  const hd = d / 2;
  const r = (n: number) => Math.round(n * 2) / 2; // snap to 0.5m

  if (type === 'wider-back') {
    // Nở hậu: mặt tiền hẹp hơn mặt hậu ~20%
    return [
      { x: r(-hw * 1.15), z: r(-hd) },
      { x: r(hw * 1.15), z: r(-hd) },
      { x: r(hw * 0.85), z: r(hd) },
      { x: r(-hw * 0.85), z: r(hd) },
    ];
  }
  if (type === 'narrower-back') {
    // Tóp hậu: mặt tiền rộng hơn mặt hậu
    return [
      { x: r(-hw * 0.8), z: r(-hd) },
      { x: r(hw * 0.8), z: r(-hd) },
      { x: r(hw * 1.1), z: r(hd) },
      { x: r(-hw * 1.1), z: r(hd) },
    ];
  }
  if (type === 'chamfer') {
    // Vát góc ngã tư (5 cạnh)
    const cut = Math.max(1.5, Math.min(3.5, w * 0.35));
    return [
      { x: r(-hw), z: r(-hd) },
      { x: r(hw), z: r(-hd) },
      { x: r(hw), z: r(hd - cut) },
      { x: r(hw - cut), z: r(hd) },
      { x: r(-hw), z: r(hd) },
    ];
  }
  if (type === 'l-shape') {
    // Hình chữ L (thừa thẹo phía sau bên phải)
    const extraX = Math.max(2, r(w * 0.45));
    return [
      { x: r(-hw), z: r(-hd) },
      { x: r(hw + extraX), z: r(-hd) },
      { x: r(hw + extraX), z: r(0) },
      { x: r(hw), z: r(0) },
      { x: r(hw), z: r(hd) },
      { x: r(-hw), z: r(hd) },
    ];
  }
  return createRectPolygon(w, d);
}

/**
 * Shoelace formula for exact polygon area in m²
 */
export function computePolygonArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return Math.round((Math.abs(sum) / 2) * 10) / 10;
}

/**
 * Bounding box width & depth of a polygon
 */
export function getPolygonBounds(pts: Point2D[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
} {
  if (pts.length === 0) {
    return { minX: -2.5, maxX: 2.5, minZ: -8, maxZ: 8, width: 5, depth: 16 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  pts.forEach((p) => {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  });
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width: Math.round((maxX - minX) * 10) / 10,
    depth: Math.round((maxZ - minZ) * 10) / 10,
  };
}

export function edgeLength(a: Point2D, b: Point2D): number {
  return Math.round(Math.hypot(b.x - a.x, b.z - a.z) * 10) / 10;
}

/**
 * Ramer-Douglas-Peucker simplification for turning a freehand sketch into a clean architectural polygon
 */
function perpDistance(pt: Point2D, lineStart: Point2D, lineEnd: Point2D): number {
  const dx = lineEnd.x - lineStart.x;
  const dz = lineEnd.z - lineStart.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(pt.x - lineStart.x, pt.z - lineStart.z);
  const t = Math.max(0, Math.min(1, ((pt.x - lineStart.x) * dx + (pt.z - lineStart.z) * dz) / lenSq));
  const projX = lineStart.x + t * dx;
  const projZ = lineStart.z + t * dz;
  return Math.hypot(pt.x - projX, pt.z - projZ);
}

export function simplifyFreehandPolygon(rawPoints: Point2D[], epsilon = 0.65, snapStep = 0.25): Point2D[] {
  if (rawPoints.length < 3) return rawPoints;

  const rdp = (pts: Point2D[], eps: number): Point2D[] => {
    if (pts.length <= 2) return pts;
    let maxDist = 0;
    let index = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = perpDistance(pts[i], pts[0], pts[pts.length - 1]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > eps) {
      const left = rdp(pts.slice(0, index + 1), eps);
      const right = rdp(pts.slice(index), eps);
      return [...left.slice(0, -1), ...right];
    }
    return [pts[0], pts[pts.length - 1]];
  };

  // Close the loop for simplification, then drop duplicate end point
  const simplified = rdp([...rawPoints, rawPoints[0]], epsilon).slice(0, -1);
  const snap = (v: number) => Math.round(v / snapStep) * snapStep;

  // Deduplicate very close consecutive points
  const cleaned: Point2D[] = [];
  for (const p of simplified) {
    const sp = { x: snap(p.x), z: snap(p.z) };
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(sp.x - prev.x, sp.z - prev.z) >= 0.4) {
      cleaned.push(sp);
    }
  }
  // Check wrap-around distance
  if (
    cleaned.length > 3 &&
    Math.hypot(cleaned[0].x - cleaned[cleaned.length - 1].x, cleaned[0].z - cleaned[cleaned.length - 1].z) < 0.4
  ) {
    cleaned.pop();
  }

  return cleaned.length >= 3 ? cleaned.slice(0, 20) : rawPoints.slice(0, 4);
}

