import {
  areaM2,
  ensurePositiveWindingMm,
  extractExteriorWallSegmentMm,
  extractSharedWallSegmentMm,
  getBoundsMm,
  horizontalSpanAtYMm,
  isPolygonInsidePolygonMm,
  polygonCentroidMm,
  rectToPolygonMm,
  rotatePolygonMm,
} from './geometryMm';
import { Cell, Opening, PlotMorphology, PointMm, PolygonMm, StrategyId } from './types';

export interface CoreRectMm {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface MorphologyAnalysis {
  morphology: PlotMorphology;
  frontSpanMm: number;
  rearSpanMm: number;
  reflexVertexMm?: PointMm;
  dominantEdgeAngleRad: number;
  dominantEdgeAngleDeg: number;
  sharpRearApex?: { apex: PointMm; angleDeg: number };
}

/**
 * Classifies a buildable envelope polygon into one of 5 real architectural plot morphologies:
 * - 'l-shape': concave polygon with reflex vertex -> 2-wing L-block core!
 * - 'wider-back': trapezoid widening toward the rear -> stepped 2-band core expanding rear rooms!
 * - 'narrower-back': trapezoid narrowing toward the rear -> inverted 2-band core (wide front, compact rear)!
 * - 'skewed': strong diagonal side edges (>= 8°) -> multi-axis rotation candidate!
 * - 'rectangular': regular axis-aligned plot.
 */
export function classifyPlotMorphology(envelope: PolygonMm): MorphologyAnalysis {
  const pos = ensurePositiveWindingMm(envelope);
  const b = getBoundsMm(pos);
  const n = pos.length;

  // 1. Detect concave reflex vertex (L-shape!)
  let reflexVertexMm: PointMm | undefined;
  let sharpRearApex: { apex: PointMm; angleDeg: number } | undefined;
  let longestEdgeLen = 0;
  let dominantEdgeAngleRad = 0;

  const midY = (b.minY + b.maxY) / 2;

  for (let i = 0; i < n; i++) {
    const prev = pos[(i - 1 + n) % n];
    const cur = pos[i];
    const next = pos[(i + 1) % n];

    // Edge length & orientation (angle deviation from vertical Y-axis)
    const edx = next.x - cur.x;
    const edy = next.y - cur.y;
    const eLen = Math.hypot(edx, edy);
    if (eLen > longestEdgeLen && Math.abs(edy) > Math.abs(edx) * 1.2) {
      longestEdgeLen = eLen;
      // Angle needed to rotate this side edge vertical (dx = 0)
      let ang = Math.atan2(edx, edy);
      if (ang > Math.PI / 2) ang -= Math.PI;
      if (ang < -Math.PI / 2) ang += Math.PI;
      dominantEdgeAngleRad = ang;
    }

    // Winding check for reflex vertex (in positive winding, cross < 0 = reflex concave corner!)
    const v1x = cur.x - prev.x;
    const v1y = cur.y - prev.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const cross = v1x * v2y - v1y * v2x;
    if (cross < -50_000) {
      // Only treat interior concave corner (not near extreme top/bottom) as L-shape reflex
      if (cur.y > b.minY + 1200 && cur.y < b.maxY - 1200) {
        reflexVertexMm = cur;
      }
    }

    // Interior angle for sharp rear apex detection (< 60°)
    const l1 = Math.hypot(prev.x - cur.x, prev.y - cur.y);
    const l2 = Math.hypot(next.x - cur.x, next.y - cur.y);
    if (l1 > 800 && l2 > 800 && cur.y < midY && cross > 0) {
      const dot = ((prev.x - cur.x) * (next.x - cur.x) + (prev.y - cur.y) * (next.y - cur.y)) / (l1 * l2);
      const deg = Math.round((Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI);
      if (deg < 62 && (!sharpRearApex || deg < sharpRearApex.angleDeg)) {
        sharpRearApex = { apex: cur, angleDeg: deg };
      }
    }
  }

  const frontSpan = horizontalSpanAtYMm(pos, b.maxY - Math.min(800, b.depthMm * 0.12));
  const rearMidSpan = horizontalSpanAtYMm(pos, b.minY + b.depthMm * 0.35);
  const rearFarSpan = horizontalSpanAtYMm(pos, b.minY + Math.min(1800, b.depthMm * 0.22));
  const frontSpanMm = frontSpan ? frontSpan[1] - frontSpan[0] : b.widthMm;
  const rearSpanMm = Math.max(
    rearMidSpan ? rearMidSpan[1] - rearMidSpan[0] : 0,
    rearFarSpan ? rearFarSpan[1] - rearFarSpan[0] : 0
  ) || b.widthMm;
  const dominantEdgeAngleDeg = Math.round((dominantEdgeAngleRad * 180) / Math.PI);

  let morphology: PlotMorphology = 'rectangular';
  if (reflexVertexMm) {
    morphology = 'l-shape';
  } else if (rearSpanMm - frontSpanMm >= 700) {
    morphology = 'wider-back';
  } else if (frontSpanMm - rearSpanMm >= 700) {
    morphology = 'narrower-back';
  } else if (Math.abs(dominantEdgeAngleDeg) >= 7) {
    morphology = 'skewed';
  }

  return {
    morphology,
    frontSpanMm,
    rearSpanMm,
    reflexVertexMm,
    dominantEdgeAngleRad,
    dominantEdgeAngleDeg,
    sharpRearApex,
  };
}

/**
 * Finds the best inscribed axis-aligned rectangle strictly inside `poly` within [yMinLimit, yMaxLimit].
 */
export function solveBestRectInBandMm(
  poly: PolygonMm,
  yMinLimit: number,
  yMaxLimit: number,
  minWidthMm = 3200,
  minDepthMm = 2800,
  marginMm = 50
): CoreRectMm | null {
  if (yMaxLimit - yMinLimit < minDepthMm) return null;
  const steps = 32;
  const ys: number[] = [];
  const spans: Array<[number, number] | null> = [];
  for (let i = 0; i <= steps; i++) {
    const y = Math.round(yMinLimit + ((yMaxLimit - yMinLimit) * i) / steps);
    ys.push(y);
    spans.push(horizontalSpanAtYMm(poly, y));
  }

  let bestArea = 0;
  let best: CoreRectMm | null = null;
  for (let i = 0; i < steps; i++) {
    if (!spans[i]) continue;
    let curMinX = spans[i]![0];
    let curMaxX = spans[i]![1];
    for (let j = i + 1; j <= steps; j++) {
      if (!spans[j]) break;
      curMinX = Math.max(curMinX, spans[j]![0]);
      curMaxX = Math.min(curMaxX, spans[j]![1]);
      const w = curMaxX - curMinX - marginMm * 2;
      const d = ys[j] - ys[i];
      if (w < minWidthMm || d < minDepthMm) continue;
      const a = w * d;
      if (a > bestArea) {
        const cand: CoreRectMm = {
          minX: Math.round(curMinX + marginMm),
          maxX: Math.round(curMaxX - marginMm),
          minY: ys[i],
          maxY: ys[j],
        };
        if (isPolygonInsidePolygonMm(rectToPolygonMm(cand.minX, cand.maxX, cand.minY, cand.maxY), poly, 35)) {
          bestArea = a;
          best = cand;
        }
      }
    }
  }
  return best;
}

export interface SteppedCoreSolution {
  mode: 'single' | 'stepped-2band' | 'l-wings';
  axisAngleRad: number;
  pivotMm: PointMm;
  frontBand: CoreRectMm;
  rearBand?: CoreRectMm; // meets frontBand cleanly at seam rearBand.maxY === frontBand.minY!
  totalCoreAreaM2: number;
  topologyTag: string;
}

/**
 * Solves a TRUE multi-block / multi-axis core tailored to the plot morphology & Pareto strategy:
 * - 'economical-box': simple single 0° axis-aligned core (cheapest, straight grid columns)
 * - 'max-usable' / 'daylight-open':
 *   • 'l-shape' -> 2-wing L-block core (uses BOTH front bar + full rear L-wing!)
 *   • 'wider-back' -> Stepped 2-band core (expands rear band into wider back so Master & Kitchen grow!)
 *   • 'narrower-back' -> Inverted 2-band core (uses wide front for Living/Master, compact rear!)
 *   • 'skewed' -> Tests rotated axis aligned with longest edge vs 0° and picks higher usable area!
 */
export function solveSmartCoreForMorphology(
  envelope: PolygonMm,
  analysis: MorphologyAnalysis,
  strategy: StrategyId
): SteppedCoreSolution | null {
  const b = getBoundsMm(envelope);
  const pivot = polygonCentroidMm(envelope);

  // Baseline single 0° rectangle (always valid fallback & primary choice for 'economical-box')
  const single0 = solveBestRectInBandMm(envelope, b.minY + 100, b.maxY, 3200, 4800, 50);
  if (!single0) return null;
  const singleArea = areaM2(rectToPolygonMm(single0.minX, single0.maxX, single0.minY, single0.maxY));

  if (strategy === 'economical-box') {
    return {
      mode: 'single',
      axisAngleRad: 0,
      pivotMm: pivot,
      frontBand: single0,
      totalCoreAreaM2: singleArea,
      topologyTag: 'Lõi vuông thẳng 0° (lưới cột đều, dễ thi công)',
    };
  }

  // Case 1: L-Shape -> 2-Wing L-Block Core meeting cleanly at y = reflexVertexMm.y!
  if (analysis.morphology === 'l-shape' && analysis.reflexVertexMm) {
    const ySeam = analysis.reflexVertexMm.y;
    const frontWing = solveBestRectInBandMm(envelope, ySeam, b.maxY, 3000, 3200, 50);
    const rearWing = solveBestRectInBandMm(envelope, b.minY + 100, ySeam, 3400, 3400, 50);
    if (frontWing && rearWing) {
      // Force exact shared seam ySeam with significant X-overlap so corridor flows seamlessly!
      const snappedFront: CoreRectMm = { ...frontWing, minY: ySeam };
      const snappedRear: CoreRectMm = { ...rearWing, maxY: ySeam };
      const overlapX = Math.min(snappedFront.maxX, snappedRear.maxX) - Math.max(snappedFront.minX, snappedRear.minX);
      const frontOk = isPolygonInsidePolygonMm(
        rectToPolygonMm(snappedFront.minX, snappedFront.maxX, snappedFront.minY, snappedFront.maxY),
        envelope,
        40
      );
      const rearOk = isPolygonInsidePolygonMm(
        rectToPolygonMm(snappedRear.minX, snappedRear.maxX, snappedRear.minY, snappedRear.maxY),
        envelope,
        40
      );
      if (frontOk && rearOk && overlapX >= 1800) {
        const areaL =
          areaM2(rectToPolygonMm(snappedFront.minX, snappedFront.maxX, snappedFront.minY, snappedFront.maxY)) +
          areaM2(rectToPolygonMm(snappedRear.minX, snappedRear.maxX, snappedRear.minY, snappedRear.maxY));
        if (areaL > singleArea + 2.5) {
          return {
            mode: 'l-wings',
            axisAngleRad: 0,
            pivotMm: pivot,
            frontBand: snappedFront,
            rearBand: snappedRear,
            totalCoreAreaM2: Math.round(areaL * 100) / 100,
            topologyTag: 'Lõi 2 cánh chữ L (tận dụng trọn cánh phụ L)',
          };
        }
      }
    }
  }

  // Case 2: Wider-Back (nở hậu) or Narrower-Back (thóp hậu) -> Stepped 2-Band Core!
  if (analysis.morphology === 'wider-back' || analysis.morphology === 'narrower-back') {
    let bestStepped: SteppedCoreSolution | null = null;
    for (const frac of [0.38, 0.45, 0.52, 0.6]) {
      const ySeam = Math.round(b.minY + b.depthMm * frac);
      const frontBandRaw = solveBestRectInBandMm(envelope, ySeam, b.maxY, 3200, 3200, 50);
      const rearBandRaw = solveBestRectInBandMm(envelope, b.minY + 100, ySeam, 3200, 3200, 50);
      if (!frontBandRaw || !rearBandRaw) continue;
      const frontBand: CoreRectMm = { ...frontBandRaw, minY: ySeam };
      const rearBand: CoreRectMm = { ...rearBandRaw, maxY: ySeam };
      const overlapX = Math.min(frontBand.maxX, rearBand.maxX) - Math.max(frontBand.minX, rearBand.minX);
      if (overlapX < 2200) continue;
      const fOk = isPolygonInsidePolygonMm(
        rectToPolygonMm(frontBand.minX, frontBand.maxX, frontBand.minY, frontBand.maxY),
        envelope,
        40
      );
      const rOk = isPolygonInsidePolygonMm(
        rectToPolygonMm(rearBand.minX, rearBand.maxX, rearBand.minY, rearBand.maxY),
        envelope,
        40
      );
      if (!fOk || !rOk) continue;

      const fW = frontBand.maxX - frontBand.minX;
      const rW = rearBand.maxX - rearBand.minX;
      // Only adopt stepped core if the second band genuinely widens/adapts by >= 550mm and gains >= 2.0m²!
      const totalA =
        areaM2(rectToPolygonMm(frontBand.minX, frontBand.maxX, frontBand.minY, frontBand.maxY)) +
        areaM2(rectToPolygonMm(rearBand.minX, rearBand.maxX, rearBand.minY, rearBand.maxY));
      if (Math.abs(rW - fW) >= 550 && totalA > singleArea + 2.0 && (!bestStepped || totalA > bestStepped.totalCoreAreaM2)) {
        bestStepped = {
          mode: 'stepped-2band',
          axisAngleRad: 0,
          pivotMm: pivot,
          frontBand,
          rearBand,
          totalCoreAreaM2: Math.round(totalA * 100) / 100,
          topologyTag:
            rW >= fW
              ? `Lõi 2 bậc nở hậu (trước ${(fW / 1000).toFixed(1)}m → sau ${(rW / 1000).toFixed(1)}m)`
              : `Lõi 2 bậc thóp hậu (trước ${(fW / 1000).toFixed(1)}m → sau ${(rW / 1000).toFixed(1)}m)`,
        };
      }
    }
    if (bestStepped) return bestStepped;
  }

  // Case 3: Skewed plot -> try rotating into the dominant straight edge axis if it yields >= +8% larger core!
  if (Math.abs(analysis.dominantEdgeAngleDeg) >= 7 && Math.abs(analysis.dominantEdgeAngleDeg) <= 28) {
    const rotEnv = rotatePolygonMm(envelope, -analysis.dominantEdgeAngleRad, pivot);
    const rb = getBoundsMm(rotEnv);
    const rotRect = solveBestRectInBandMm(rotEnv, rb.minY + 100, rb.maxY, 3200, 4800, 50);
    if (rotRect) {
      const rotArea = areaM2(rectToPolygonMm(rotRect.minX, rotRect.maxX, rotRect.minY, rotRect.maxY));
      if (rotArea > singleArea * 1.07) {
        return {
          mode: 'single',
          axisAngleRad: analysis.dominantEdgeAngleRad,
          pivotMm: pivot,
          frontBand: rotRect,
          totalCoreAreaM2: rotArea,
          topologyTag: `Xoay trục ${analysis.dominantEdgeAngleDeg}° bám cạnh thẳng dài nhất (+${Math.round(((rotArea - singleArea) / singleArea) * 100)}% lõi)`,
        };
      }
    }
  }

  return {
    mode: 'single',
    axisAngleRad: 0,
    pivotMm: pivot,
    frontBand: single0,
    totalCoreAreaM2: singleArea,
    topologyTag: 'Lõi vuông tối ưu bám mặt tiền',
  };
}

/**
 * Generates REAL geometric Openings (Doors on shared walls >= 800mm + Windows on exterior/open edges)
 * directly from `Cell.polygon` geometry — ZERO fake hand-filled access lists!
 */
export function buildRealOpeningsForFloor(
  floorNum: number,
  flCells: Cell[],
  envelope: PolygonMm
): Opening[] {
  const openings: Opening[] = [];
  const openCells = flCells.filter((c) => !c.enclosed);

  // Helper to create a door centered along a shared wall segment
  const makeDoor = (id: string, a: Cell, b: Cell, seg: [PointMm, PointMm], lenMm: number, isOpenPassage: boolean): Opening => {
    const doorW = Math.min(isOpenPassage ? 1600 : 900, Math.max(780, Math.round(lenMm * 0.7)));
    const mx = (seg[0].x + seg[1].x) / 2;
    const my = (seg[0].y + seg[1].y) / 2;
    const ux = (seg[1].x - seg[0].x) / lenMm;
    const uy = (seg[1].y - seg[0].y) / lenMm;
    const p1 = { x: Math.round(mx - (ux * doorW) / 2), y: Math.round(my - (uy * doorW) / 2) };
    const p2 = { x: Math.round(mx + (ux * doorW) / 2), y: Math.round(my + (uy * doorW) / 2) };
    return {
      id,
      floor: floorNum,
      type: isOpenPassage ? 'open-passage' : 'door',
      fromCellId: a.id,
      toCellId: b.id,
      segment: [p1, p2],
      widthMm: doorW,
    };
  };

  // 1. Place real Doors / Open-Passages between circulation hubs (corridor, stair, living) and adjacent rooms/wedges
  const addedPairs = new Set<string>();
  const isCirculationHub = (c: Cell) =>
    c.kind === 'corridor' || c.kind === 'stair' || (floorNum === 1 && c.roomType === 'living');

  for (let i = 0; i < flCells.length; i++) {
    for (let j = i + 1; j < flCells.length; j++) {
      const a = flCells[i];
      const b = flCells[j];
      if (a.kind === 'unassigned' || b.kind === 'unassigned') continue;
      // Do NOT open direct doors between two private rooms (bedroom <-> bedroom or wc <-> wc)
      const aPriv = a.roomType === 'bedroom' || a.kind === 'wc';
      const bPriv = b.roomType === 'bedroom' || b.kind === 'wc';
      if (aPriv && bPriv) continue;
      if (!isCirculationHub(a) && !isCirculationHub(b)) {
        // Allow Kitchen <-> Rear wet-kitchen/storage or Room <-> adjacent open balcony/yard
        const allowPair =
          (a.roomType === 'kitchen' && b.kind === 'storage') ||
          (b.roomType === 'kitchen' && a.kind === 'storage') ||
          (a.enclosed && !b.enclosed) ||
          (!a.enclosed && b.enclosed);
        if (!allowPair) continue;
      }

      const minDoorSpan = a.kind === 'wc' || b.kind === 'wc' ? 660 : 750;
      const shared = extractSharedWallSegmentMm(a.polygon, b.polygon, minDoorSpan, 95);
      if (!shared) continue;

      const pairKey = a.id < b.id ? `${a.id}__${b.id}` : `${b.id}__${a.id}`;
      if (addedPairs.has(pairKey)) continue;
      addedPairs.add(pairKey);

      const isOpenArch =
        (a.kind === 'corridor' && b.kind === 'corridor') ||
        (a.kind === 'corridor' && b.kind === 'stair') ||
        (b.kind === 'corridor' && a.kind === 'stair') ||
        (floorNum === 1 && ((a.roomType === 'living' && b.kind === 'corridor') || (b.roomType === 'living' && a.kind === 'corridor')));

      openings.push(
        makeDoor(`op-fl${floorNum}-${openings.length + 1}`, a, b, shared.segment, shared.lengthMm, isOpenArch)
      );
    }
  }

  // 2. Place Front Main Entry Door on Floor 1 Living Room (touching frontmost envelope edge)
  if (floorNum === 1) {
    const living = flCells.find((c) => c.roomType === 'living');
    if (living) {
      const ext = extractExteriorWallSegmentMm(living.polygon, envelope, 900);
      if (ext) {
        const doorW = Math.min(1800, Math.round(ext.lengthMm * 0.45));
        const mx = (ext.segment[0].x + ext.segment[1].x) / 2;
        const my = (ext.segment[0].y + ext.segment[1].y) / 2;
        const ux = (ext.segment[1].x - ext.segment[0].x) / ext.lengthMm;
        const uy = (ext.segment[1].y - ext.segment[0].y) / ext.lengthMm;
        openings.push({
          id: `op-fl1-main-entry`,
          floor: 1,
          type: 'door',
          fromCellId: living.id,
          toCellId: 'outside',
          segment: [
            { x: Math.round(mx - (ux * doorW) / 2), y: Math.round(my - (uy * doorW) / 2) },
            { x: Math.round(mx + (ux * doorW) / 2), y: Math.round(my + (uy * doorW) / 2) },
          ],
          widthMm: doorW,
        });
      }
    }
  }

  // 3. Place REAL Daylight Windows on every primary room that touches exterior envelope OR an adjacent open zone (yard/balcony/lightwell/drying)!
  for (const c of flCells) {
    if (c.kind !== 'room' && c.kind !== 'wc') continue;
    let winSeg = extractExteriorWallSegmentMm(c.polygon, envelope, 750);
    let winTarget: string | 'outside' = 'outside';
    if (!winSeg) {
      for (const oc of openCells) {
        const s = extractSharedWallSegmentMm(c.polygon, oc.polygon, 750, 95);
        if (s) {
          winSeg = s;
          winTarget = oc.id;
          break;
        }
      }
    }
    if (winSeg) {
      const winW = Math.min(1600, Math.max(700, Math.round(winSeg.lengthMm * 0.55)));
      const mx = (winSeg.segment[0].x + winSeg.segment[1].x) / 2;
      const my = (winSeg.segment[0].y + winSeg.segment[1].y) / 2;
      const ux = (winSeg.segment[1].x - winSeg.segment[0].x) / winSeg.lengthMm;
      const uy = (winSeg.segment[1].y - winSeg.segment[0].y) / winSeg.lengthMm;
      openings.push({
        id: `win-fl${floorNum}-${c.id}`,
        floor: floorNum,
        type: 'window',
        fromCellId: c.id,
        toCellId: winTarget,
        segment: [
          { x: Math.round(mx - (ux * winW) / 2), y: Math.round(my - (uy * winW) / 2) },
          { x: Math.round(mx + (ux * winW) / 2), y: Math.round(my + (uy * winW) / 2) },
        ],
        widthMm: winW,
      });
    }
  }

  return openings;
}
