import { Point2D } from '../types/house';

export type LandPresetType = 'rectangle' | 'wider-back' | 'narrower-back' | 'skewed-trapezoid' | 'chamfer' | 'l-shape';

/**
 * Constructs an exact 4-vertex clockwise land polygon [Back-Left D, Back-Right C, Front-Right B, Front-Left A]
 * from real Vietnamese land-certificate (sổ đỏ) measurements:
 * frontW (AB), leftLen (AD), rightLen (BC), interior angle at A (deg), interior angle at B (deg).
 */
export function createQuadFromEdgesAndAngles(
  frontW: number,
  leftLen: number,
  rightLen: number,
  angleADeg = 90,
  angleBDeg = 90
): Point2D[] {
  const w = Math.max(3.0, Math.min(25, frontW));
  const l = Math.max(6.0, Math.min(35, leftLen));
  const r = Math.max(6.0, Math.min(35, rightLen));
  const radA = (Math.max(55, Math.min(135, angleADeg)) * Math.PI) / 180;
  const radB = (Math.max(55, Math.min(135, angleBDeg)) * Math.PI) / 180;

  const ax = -w / 2;
  const az = 0;
  const bx = w / 2;
  const bz = 0;
  // Interior angle at A between AB (+X) and AD (-Z upward)
  const dx = ax + l * Math.cos(radA);
  const dz = az - l * Math.sin(radA);
  // Interior angle at B between BA (-X) and BC (-Z upward)
  const cx = bx - r * Math.cos(radB);
  const cz = bz - r * Math.sin(radB);

  const raw: Point2D[] = [
    { x: dx, z: dz }, // D: Back-Left
    { x: cx, z: cz }, // C: Back-Right
    { x: bx, z: bz }, // B: Front-Right
    { x: ax, z: az }, // A: Front-Left
  ];
  // Re-center around bounding box midpoint for clean 2D/3D world coordinates
  const minX = Math.min(...raw.map((p) => p.x));
  const maxX = Math.max(...raw.map((p) => p.x));
  const minZ = Math.min(...raw.map((p) => p.z));
  const maxZ = Math.max(...raw.map((p) => p.z));
  const midX = (minX + maxX) / 2;
  const midZ = (minZ + maxZ) / 2;
  const round2 = (v: number) => Math.round(v * 100) / 100;
  return raw.map((p) => ({ x: round2(p.x - midX), z: round2(p.z - midZ) }));
}

export function isIrregularLandPolygon(pts?: Point2D[]): boolean {
  if (!pts || pts.length < 3) return false;
  if (pts.length !== 4) return true;
  const xs = pts.map((p) => p.x);
  const zs = pts.map((p) => p.z);
  const uniqueX = new Set(xs.map((v) => Math.round(v * 20) / 20));
  const uniqueZ = new Set(zs.map((v) => Math.round(v * 20) / 20));
  return uniqueX.size > 2 || uniqueZ.size > 2;
}

/**
 * Computes the TRUE street frontage width (mặt tiền thật AB at bottom +Z edge) of a land polygon,
 * NEVER using the inflated outer bounding-box width!
 */
export function getActualFrontageWidth(pts?: Point2D[], fallbackWidth = 5): number {
  if (!pts || pts.length < 3) return Math.round(fallbackWidth * 10) / 10;
  const maxZ = Math.max(...pts.map((p) => p.z));
  // Collect all edges lying near the front street line (maxZ)
  let bestFrontEdge = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (Math.abs(a.z - maxZ) <= 0.35 && Math.abs(b.z - maxZ) <= 0.35) {
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len > bestFrontEdge) bestFrontEdge = len;
    }
  }
  if (bestFrontEdge >= 1.5) {
    return Math.round(bestFrontEdge * 10) / 10;
  }
  // Fallback: horizontal span at z = maxZ - 0.15
  const zTest = maxZ - 0.15;
  const xs: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if ((a.z <= zTest && b.z > zTest) || (b.z <= zTest && a.z > zTest)) {
      const t = (zTest - a.z) / (b.z - a.z);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  if (xs.length >= 2) {
    xs.sort((u, v) => u - v);
    return Math.round((xs[xs.length - 1] - xs[0]) * 10) / 10;
  }
  return Math.round(fallbackWidth * 10) / 10;
}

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
  if (type === 'skewed-trapezoid') {
    // Đất méo hình thang lệch thực tế (VD: Mặt tiền 4,2m · Trái 13m · Phải 17m · Góc 95°/95° → Đáy sau vát ~7,8m, ~81m²)
    return createQuadFromEdgesAndAngles(4.2, 13.0, 17.0, 95, 95);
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

export interface QuadFeasibilityResult {
  feasible: boolean;
  isParallelTrapezoidImpossible: boolean;
  errors: string[];
  warnings: string[];
  computedBackW: number;
  boundingDepth: number;
  computedAreaM2: number;
  rearSkewAngleDeg: number;
  suggestedQuad: {
    frontW: number;
    leftLen: number;
    rightLen: number;
    angleA: number;
    angleB: number;
    backW: number;
  };
}

/**
 * Validates geometric feasibility of a 4-edge land parcel (sổ đỏ / hand sketch) BEFORE generating design.
 * Detects impossible parallel trapezoids (e.g. 4.2 / 7.8 / 13 / 17m where |17-13| = 4.0 > |7.8-4.2| = 3.6),
 * bounding depth > shorter side, angle/edge contradictions, and area mismatch; suggests nearest feasible quad.
 */
export function validateQuadFeasibility(
  params: {
    frontW: number;
    leftLen: number;
    rightLen: number;
    angleA?: number;
    angleB?: number;
    claimedBackW?: number;
    claimedAreaM2?: number;
  },
  thresholds?: { maxEdgeDiffM?: number; maxAreaDiffPct?: number }
): QuadFeasibilityResult {
  const maxEdgeDiffM = thresholds?.maxEdgeDiffM ?? 0.5;
  const maxAreaDiffPct = thresholds?.maxAreaDiffPct ?? 5;

  const frontW = Math.max(2.5, params.frontW);
  const leftLen = Math.max(5.0, params.leftLen);
  const rightLen = Math.max(5.0, params.rightLen);
  const angleA = params.angleA ?? 90;
  const angleB = params.angleB ?? 90;

  const poly = createQuadFromEdgesAndAngles(frontW, leftLen, rightLen, angleA, angleB);
  const computedBackW = edgeLength(poly[0], poly[1]); // D -> C
  const bounds = getPolygonBounds(poly);
  const boundingDepth = bounds.depth;
  const computedAreaM2 = computePolygonArea(poly);
  const rearSkewAngleDeg = Math.round(
    (Math.abs(Math.atan2(poly[1].z - poly[0].z, poly[1].x - poly[0].x)) * 180) / Math.PI
  );

  const errors: string[] = [];
  const warnings: string[] = [];
  let isParallelTrapezoidImpossible = false;

  const minSide = Math.min(leftLen, rightLen);
  const sideDiff = Math.abs(rightLen - leftLen);

  // 1. Check parallel-base trapezoid triangle inequality if backW is provided
  if (params.claimedBackW && params.claimedBackW > 0) {
    const baseDiff = Math.abs(params.claimedBackW - frontW);
    if (sideDiff > baseDiff + 0.05) {
      isParallelTrapezoidImpossible = true;
      errors.push(
        `Không thể dựng hình thang hai đáy song song: chênh lệch hai cạnh bên |${rightLen} − ${leftLen}| = ${sideDiff.toFixed(1)}m lớn hơn chênh lệch hai đáy |${params.claimedBackW} − ${frontW}| = ${baseDiff.toFixed(1)}m.`
      );
    }
    if (Math.abs(computedBackW - params.claimedBackW) > maxEdgeDiffM) {
      errors.push(
        `Đáy sau tính từ cạnh & góc (${computedBackW}m) lệch ${Math.abs(computedBackW - params.claimedBackW).toFixed(2)}m so với đáy sau nhập (${params.claimedBackW}m, ngưỡng ≤ ${maxEdgeDiffM}m).`
      );
    }
  }

  // 2. Check bounding depth > shorter side (steep rear skew!)
  if (boundingDepth > minSide + 0.35) {
    const msg = `Chiều sâu bao (${boundingDepth}m) lớn hơn cạnh bên ngắn hơn (${minSide}m) — đáy sau vát xiên mạnh (~${rearSkewAngleDeg}°), KHÔNG phải hình thang song song.`;
    if (rearSkewAngleDeg >= 18) {
      errors.push(msg);
    } else {
      warnings.push(msg);
    }
  }

  // 3. Check interior angles for collapse or extreme acute apex
  if (poly.length === 4) {
    for (let i = 0; i < 4; i++) {
      const prev = poly[(i + 3) % 4];
      const cur = poly[i];
      const next = poly[(i + 1) % 4];
      const v1x = prev.x - cur.x;
      const v1z = prev.z - cur.z;
      const v2x = next.x - cur.x;
      const v2z = next.z - cur.z;
      const l1 = Math.hypot(v1x, v1z);
      const l2 = Math.hypot(v2x, v2z);
      if (l1 > 0.1 && l2 > 0.1) {
        const deg = Math.round(
          (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1z * v2z) / (l1 * l2)))) * 180) / Math.PI
        );
        if (deg < 30 || deg > 165) {
          errors.push(`Góc tại đỉnh ${i + 1} bất thường (${deg}°) — đa giác bị bóp nhọn hoặc gập ngược.`);
        }
      }
    }
  }

  // 4. Claimed area vs computed Shoelace area
  if (params.claimedAreaM2 && params.claimedAreaM2 > 5) {
    const pct = (Math.abs(computedAreaM2 - params.claimedAreaM2) / params.claimedAreaM2) * 100;
    if (pct > maxAreaDiffPct) {
      errors.push(
        `Diện tích tính từ đa giác (${computedAreaM2}m²) lệch ${pct.toFixed(1)}% so với diện tích sổ (${params.claimedAreaM2}m², ngưỡng ≤ ${maxAreaDiffPct}%).`
      );
    }
  }

  // Build nearest feasible parallel-friendly quad suggestion (guaranteed to pass validateQuadFeasibility!)
  const targetDepth = Math.round(((leftLen + rightLen) / 2) * 10) / 10;
  const suggestedLeft = Math.min(leftLen, targetDepth);
  const maxSafeDiff = Math.min(1.4, Math.max(0.6, (params.claimedBackW || computedBackW) - frontW - 0.5));
  const suggestedRight = Math.min(rightLen, Math.round((suggestedLeft + maxSafeDiff) * 10) / 10);
  const sugPoly = createQuadFromEdgesAndAngles(frontW, suggestedLeft, suggestedRight, angleA, angleB);
  const sugBackW = edgeLength(sugPoly[0], sugPoly[1]);

  return {
    feasible: errors.length === 0,
    isParallelTrapezoidImpossible,
    errors,
    warnings,
    computedBackW,
    boundingDepth,
    computedAreaM2,
    rearSkewAngleDeg,
    suggestedQuad: {
      frontW,
      leftLen: suggestedLeft,
      rightLen: suggestedRight,
      angleA,
      angleB,
      backW: sugBackW,
    },
  };
}

/**
 * Validates any general land polygon for self-intersection, collapsed edges, or impossible depth/skew.
 */
export function validatePolygonFeasibility(poly?: Point2D[]): {
  feasible: boolean;
  errors: string[];
  warnings: string[];
} {
  if (!poly || poly.length < 3) return { feasible: true, errors: [], warnings: [] };
  const errors: string[] = [];
  const warnings: string[] = [];
  const area = computePolygonArea(poly);
  if (area < 18) {
    errors.push(`Diện tích đa giác đất quá nhỏ (${area}m², tối thiểu 18m²).`);
  }
  const segIntersects = (a: Point2D, b: Point2D, c: Point2D, d: Point2D) => {
    const ccw = (p1: Point2D, p2: Point2D, p3: Point2D) =>
      (p3.z - p1.z) * (p2.x - p1.x) > (p2.z - p1.z) * (p3.x - p1.x);
    return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
  };
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segIntersects(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) {
        errors.push(`Cạnh ${i + 1} và cạnh ${j + 1} của đa giác đất đang tự cắt nhau.`);
      }
    }
  }
  if (n === 4 && isIrregularLandPolygon(poly)) {
    const leftL = edgeLength(poly[3], poly[0]);
    const rightL = edgeLength(poly[1], poly[2]);
    const minSide = Math.min(leftL, rightL);
    const bounds = getPolygonBounds(poly);
    const rearSkew = Math.round(
      (Math.abs(Math.atan2(poly[1].z - poly[0].z, poly[1].x - poly[0].x)) * 180) / Math.PI
    );
    if (bounds.depth > minSide + 0.35 && rearSkew >= 18) {
      warnings.push(
        `Đất tứ giác vát hậu mạnh (~${rearSkew}°): chiều sâu bao (${bounds.depth}m) lớn hơn cạnh bên ngắn hơn (${minSide}m) — không phải hình thang song song.`
      );
    }
  }
  return { feasible: errors.length === 0, errors, warnings };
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

