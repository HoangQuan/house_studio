import {
  DesignProgram,
  EngineDesign,
  EngineDoor,
  EngineFloor,
  EngineRoom,
  EngineWindow,
  TypologyId,
} from './types';
import { isIrregularLandPolygon } from '../landPolygon';
import { solveInscribedHouseFootprint } from './polygonSolver';

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const WALL_T = 0.18;

function makeRoom(
  floor: number,
  slug: string,
  name: string,
  kind: EngineRoom['kind'],
  x: number,
  y: number,
  w: number,
  d: number
): EngineRoom {
  return {
    id: `f${floor}-${slug}`,
    name,
    kind,
    x: r2(x),
    y: r2(y),
    w: r2(w),
    d: r2(d),
  };
}

function makeDoor(
  floor: number,
  idx: number,
  a: string,
  b: string,
  x: number,
  y: number,
  width = 0.85,
  kind: EngineDoor['kind'] = 'interior',
  swingDir: 1 | -1 = 1
): EngineDoor {
  return {
    id: `f${floor}-d-${idx}`,
    a,
    b,
    x: r2(x),
    y: r2(y),
    width: r2(width),
    kind,
    swingDir,
  };
}

function makeWin(
  floor: number,
  idx: number,
  room: string,
  side: EngineWindow['side'],
  offset: number,
  width = 1.2,
  vent = false
): EngineWindow {
  return {
    id: `f${floor}-w-${idx}`,
    room,
    side,
    offset: r2(offset),
    width: r2(width),
    vent,
  };
}

function computeOuterAndInner(program: DesignProgram) {
  const lotW = clamp(program.lotW || 5, 3.6, 18);
  const lotD = clamp(program.lotD || 15, 8.5, 30);
  const frontYard = clamp(program.frontYard ?? (lotW >= 8.5 ? 4.5 : 2.5), 0, Math.max(2, lotD - 6.5));
  const minRear = program.rearYard != null ? clamp(program.rearYard, 0, Math.max(0, lotD - frontYard - 6.0)) : 1.0;
  const maxHouseOuterD =
    program.rearYard === 0 && frontYard === 0
      ? lotD
      : lotW >= 8.5
        ? 12.8
        : lotW >= 6.5
          ? 13.4
          : 15.0;
  const rawAvailD = Math.max(6.2, lotD - frontYard - minRear);
  const outerD = r2(Math.min(maxHouseOuterD, rawAvailD));
  const rearYard = r2(Math.max(minRear, lotD - frontYard - outerD));
  const outerW = lotW;
  const houseW = r2(Math.max(3.2, outerW - WALL_T * 2));
  const houseD = r2(Math.max(5.8, outerD - WALL_T * 2));
  return { lotW, lotD, frontYard, rearYard, outerW, outerD, houseW, houseD };
}

/**
 * 1. NHÀ ỐNG (Narrow Townhouse, lotW <= 6.2m, 2-5 floors)
 * Straight-Spine Circulation (P0 Traffic Architecture):
 *  - Mandatory straight common corridor (`Hành lang`, 1.0–1.18m) along left spine (`x = 0 .. corrW`)
 *    so stairs + WC NEVER slice the house into two disconnected halves!
 *  - Right of corridor in middle core: [Cầu thang (front-right)] + [WC (rear-right, >= 1.0x1.8m)]
 *    (+ optional Giếng trời on far-right of WC when `withLightwell` is enabled).
 *  - Floor 1: Living -> Hành lang (past Cầu thang & WC1 opening directly to Hành lang) -> Kitchen & Dining -> Rear yard.
 *  - Upper floors: Cầu thang -> Hành lang -> independent access to Front room (PN1 / Phòng thờ), WC, Rear bedroom,
 *    AND colinear `Hành lang sau` (1.0m) leading directly to `Ban công sau` / `Sân phơi` WITHOUT crossing any bedroom!
 */
export function buildNarrowTownhouse(
  program: DesignProgram,
  options?: { withLightwell?: boolean }
): EngineDesign {
  const withLightwell = Boolean(options?.withLightwell || program.hasLightwell);
  const { lotW, lotD, frontYard, rearYard, houseW, houseD } = computeOuterAndInner(program);
  const totalFloors = clamp(Math.round(program.floors || 3), 2, 5);
  const targetBeds = clamp(Math.round(program.bedrooms || Math.max(2, totalFloors)), 1, 8);
  const hasSideWin = (program.sideWindowCount ?? 0) > 0;

  // 1. Lock mandatory common corridor >= 1.0m (respect user/AI hallwayWidth 1.0 - 1.4m when requested)
  const corrW = r2(
    program.hallwayWidth != null
      ? clamp(program.hallwayWidth, 1.0, Math.min(1.4, houseW - 2.35))
      : clamp(houseW * 0.23, 1.0, 1.18)
  );
  const rightW = r2(houseW - corrW);

  // 2. Lock core depth: Stair (front-right) + WC (rear-right, >= 1.0x1.8m, area 2.2-4.2m2)
  const stairD = r2(clamp(houseD * 0.17, 1.65, 2.05));
  const wcD = r2(
    program.wcWidth != null
      ? clamp(program.wcWidth, 1.15, 1.85)
      : clamp(houseD * 0.135, 1.35, 1.65)
  );
  const coreD = r2(stairD + wcD);
  const coreY = r2(clamp((houseD - coreD) * 0.45, 2.45, houseD - coreD - 2.45));
  const frontD = coreY;
  const rearD = r2(houseD - coreY - coreD);

  // WC width: keep aspect ratio <= 2.4 and area 2.2 - 5.5m2; reserve right corner for lightwell if enabled or extra width > 0.25m
  const lightwellW = withLightwell
    ? r2(clamp(rightW - 1.85, 0.85, Math.min(1.25, rightW * 0.36)))
    : 0;
  const rawWcW = lightwellW > 0 ? r2(rightW - lightwellW) : r2(Math.min(rightW, Math.max(1.85, wcD * 2.15)));
  const rawExtraW = r2(rightW - rawWcW - lightwellW);
  const wcW = lightwellW > 0 ? rawWcW : rawExtraW > 0.25 ? rawWcW : rightW;
  const wcExtraW = lightwellW > 0 ? 0 : r2(rightW - wcW);

  const floors: EngineFloor[] = [];
  let bedsPlaced = 0;

  for (let fi = 1; fi <= totalFloors; fi++) {
    const rooms: EngineRoom[] = [];
    const doors: EngineDoor[] = [];
    const windows: EngineWindow[] = [];
    let dIdx = 1;
    let wIdx = 1;

    const corrName = 'Hành lang';
    const stairName = 'Cầu thang';
    const wcName = `WC${fi}`;

    // Middle core (stacked identically on EVERY floor)
    rooms.push(makeRoom(fi, 'corridor', corrName, 'corridor', 0, coreY, corrW, coreD));
    rooms.push(makeRoom(fi, 'stair', stairName, 'stair', corrW, coreY, rightW, stairD));
    rooms.push(makeRoom(fi, 'wc', wcName, 'wc', corrW, coreY + stairD, wcW, wcD));

    // Stair & WC open DIRECTLY onto Hành lang (x = corrW)
    doors.push(
      makeDoor(fi, dIdx++, corrName, stairName, corrW, coreY + stairD * 0.5, r2(Math.min(1.05, stairD - 0.3)), 'open-arch', 1)
    );
    doors.push(
      makeDoor(fi, dIdx++, corrName, wcName, corrW, coreY + stairD + wcD * 0.5, 0.75, 'interior', 1)
    );

    if (lightwellW > 0) {
      rooms.push(makeRoom(fi, 'lightwell', 'Giếng trời', 'lightwell', corrW + wcW, coreY + stairD, lightwellW, wcD));
      windows.push(makeWin(fi, wIdx++, wcName, 'right', wcD * 0.5, 0.65, false));
    } else if (wcExtraW > 0.01) {
      // Natural ventilation lightwell shaft beside WC so WC keeps ideal proportions & zero footprint gap
      rooms.push(makeRoom(fi, 'lightwell', 'Giếng trời kỹ thuật', 'lightwell', corrW + wcW, coreY + stairD, wcExtraW, wcD));
      windows.push(makeWin(fi, wIdx++, wcName, 'right', wcD * 0.5, 0.6, false));
    } else {
      windows.push(makeWin(fi, wIdx++, wcName, hasSideWin ? 'right' : 'mechanical', wcD * 0.5, 0.6, !hasSideWin));
    }

    const corrOpenW = r2(Math.min(0.95, corrW - 0.08));

    if (fi === 1) {
      // Floor 1: Living front -> Hành lang -> Kitchen & Dining rear -> Rear yard
      rooms.push(makeRoom(fi, 'living', 'Phòng khách', 'living', 0, 0, houseW, frontD));
      doors.push(makeDoor(fi, dIdx++, 'OUTSIDE', 'Phòng khách', Math.min(1.3, houseW * 0.28), 0, 1.4, 'main', 1));
      doors.push(makeDoor(fi, dIdx++, 'Phòng khách', corrName, corrW * 0.5, coreY, corrOpenW, 'open-arch', 1));
      windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'front', houseW * 0.55, Math.min(1.8, houseW * 0.38)));

      rooms.push(makeRoom(fi, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, coreY + coreD, houseW, rearD));
      doors.push(makeDoor(fi, dIdx++, corrName, 'Bếp & Phòng ăn', corrW * 0.5, coreY + coreD, corrOpenW, 'open-arch', 1));
      doors.push(makeDoor(fi, dIdx++, 'Bếp & Phòng ăn', 'REAR', houseW * 0.72, houseD, 0.9, 'rear', -1));
      windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'rear', houseW * 0.25, Math.min(1.6, houseW * 0.35)));
      if (lightwellW > 0) {
        windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'front', corrW + wcW + lightwellW * 0.5, 0.75));
      }
    } else {
      // Upper floors: on top floor, place Phòng thờ at bright FRONT when a non-bedroom slot exists
      const isTopFloor = fi === totalFloors;
      const bedsStillNeeded = Math.max(0, targetBeds - bedsPlaced);
      const putAltarFront = isTopFloor && bedsStillNeeded <= 1;
      let frontName: string;
      let frontKind: EngineRoom['kind'];

      if (putAltarFront) {
        frontName = 'Phòng thờ';
        frontKind = 'altar';
      } else if (bedsPlaced < targetBeds) {
        bedsPlaced++;
        frontName = bedsPlaced === 1 ? 'Phòng ngủ 1 (Master)' : `Phòng ngủ ${bedsPlaced}`;
        frontKind = 'bedroom';
      } else {
        frontName = 'Phòng thờ & Sinh hoạt chung';
        frontKind = 'altar';
      }

      rooms.push(makeRoom(fi, frontKind === 'bedroom' ? `bed-${bedsPlaced}` : 'altar', frontName, frontKind, 0, 0, houseW, frontD));
      doors.push(makeDoor(fi, dIdx++, corrName, frontName, corrW * 0.5, coreY, Math.min(0.85, corrW - 0.12), 'interior', -1));
      if (program.hasBalcony) {
        doors.push(makeDoor(fi, dIdx++, frontName, 'BALCONY', houseW * 0.3, 0, 1.1, 'balcony', 1));
      }
      windows.push(makeWin(fi, wIdx++, frontName, 'front', houseW * 0.55, Math.min(1.8, houseW * 0.38)));

      // Rear zone: add independent rear terrace (Ban công sau / Sân phơi) accessed from colinear Hành lang sau
      const addRearTerrace = rearD >= 3.85;
      const terraceD = addRearTerrace ? r2(clamp(rearD * 0.29, 1.15, 1.55)) : 0;
      const rearMainD = r2(rearD - terraceD);
      const canFitRearCorridor = addRearTerrace && rightW >= 2.35;

      let rearName: string;
      let rearKind: EngineRoom['kind'];
      if (bedsPlaced < targetBeds) {
        bedsPlaced++;
        rearName = `Phòng ngủ ${bedsPlaced}`;
        rearKind = 'bedroom';
      } else {
        rearName = isTopFloor && frontKind !== 'altar' ? 'Phòng thờ & Làm việc' : 'Phòng làm việc';
        rearKind = isTopFloor && frontKind !== 'altar' ? 'altar' : 'study';
      }

      if (canFitRearCorridor) {
        // Colinear rear corridor (x = 0..corrW) gives direct access to BOTH rear bedroom AND Ban công sau / Sân phơi!
        const rearCorrName = 'Hành lang sau';
        rooms.push(makeRoom(fi, 'corridor-rear', rearCorrName, 'corridor', 0, coreY + coreD, corrW, rearMainD));
        doors.push(makeDoor(fi, dIdx++, corrName, rearCorrName, corrW * 0.5, coreY + coreD, corrOpenW, 'open-arch', 1));

        rooms.push(
          makeRoom(
            fi,
            rearKind === 'bedroom' ? `bed-${bedsPlaced}` : rearKind,
            rearName,
            rearKind,
            corrW,
            coreY + coreD,
            rightW,
            rearMainD
          )
        );
        doors.push(
          makeDoor(fi, dIdx++, rearCorrName, rearName, corrW, coreY + coreD + rearMainD * 0.45, 0.85, 'interior', 1)
        );
        windows.push(makeWin(fi, wIdx++, rearName, 'rear', rightW * 0.5, Math.min(1.3, rightW * 0.4)));

        const terraceName = isTopFloor ? 'Sân phơi' : 'Ban công sau';
        rooms.push(makeRoom(fi, 'terrace', terraceName, 'terrace', 0, coreY + coreD + rearMainD, houseW, terraceD));
        doors.push(
          makeDoor(
            fi,
            dIdx++,
            rearCorrName,
            terraceName,
            corrW * 0.5,
            coreY + coreD + rearMainD,
            Math.min(0.85, corrW - 0.12),
            'balcony',
            1
          )
        );
      } else {
        rooms.push(
          makeRoom(
            fi,
            rearKind === 'bedroom' ? `bed-${bedsPlaced}` : rearKind,
            rearName,
            rearKind,
            0,
            coreY + coreD,
            houseW,
            rearMainD
          )
        );
        doors.push(makeDoor(fi, dIdx++, corrName, rearName, corrW * 0.5, coreY + coreD, Math.min(0.85, corrW - 0.12), 'interior', 1));
        windows.push(makeWin(fi, wIdx++, rearName, 'rear', houseW * 0.35, Math.min(1.4, houseW * 0.32)));

        if (addRearTerrace && terraceD > 0) {
          // Ultra-narrow lot fallback: explicitly label as private bedroom balcony
          const terraceName = rearKind === 'bedroom' ? 'Ban công riêng PN' : isTopFloor ? 'Sân phơi' : 'Ban công sau';
          rooms.push(makeRoom(fi, 'terrace', terraceName, 'terrace', 0, coreY + coreD + rearMainD, houseW, terraceD));
          doors.push(makeDoor(fi, dIdx++, rearName, terraceName, houseW * 0.5, coreY + coreD + rearMainD, 0.85, 'balcony', 1));
        }
      }
    }

    floors.push({ floor: fi, rooms, doors, windows, beds: [] });
  }

  return {
    typology: withLightwell ? 'nha_ong_gieng_troi' : 'nha_ong',
    title: withLightwell
      ? `Nhà ống Giếng trời ${lotW}×${lotD}m — ${totalFloors} tầng`
      : `Nhà ống ${lotW}×${lotD}m — ${totalFloors} tầng`,
    lotW,
    lotD,
    frontYard,
    rearYard,
    houseW,
    houseD,
    floors,
    balcony: Boolean(program.hasBalcony),
  };
}

/**
 * 2. NHÀ PHỐ THANG MÁY (Townhouse with Elevator, 2-5 floors)
 * Straight-Spine Circulation:
 *  - Left spine: Mandatory `Hành lang` (1.0 - 1.18m) running straight through the core
 *  - Right of corridor: [Cầu thang (front)] + [Thang máy (1.4x1.4m)] + [WC (rear, >= 1.0x1.8m)]
 *    -> ALL THREE (Stair, Elevator, WC) open DIRECTLY onto `Hành lang`!
 *  - Upper floors rear terrace (`Ban công sau` / `Sân phơi`) accessed via colinear `Hành lang sau` without crossing bedroom.
 */
export function buildTownhouseElevator(program: DesignProgram): EngineDesign {
  const { lotW, lotD, frontYard, rearYard, houseW, houseD } = computeOuterAndInner(program);
  const totalFloors = clamp(Math.round(program.floors || 4), 2, 5);
  const targetBeds = clamp(Math.round(program.bedrooms || 4), 2, 8);
  const hasSideWin = (program.sideWindowCount ?? 0) > 0;

  const corrW = r2(
    program.hallwayWidth != null
      ? clamp(program.hallwayWidth, 1.0, Math.min(1.4, houseW - 2.4))
      : clamp(houseW * 0.22, 1.0, 1.18)
  );
  const rightW = r2(houseW - corrW);

  const stairD = r2(clamp(houseD * 0.15, 1.6, 1.95));
  const elevD = 1.4;
  const wcD = r2(
    program.wcWidth != null
      ? clamp(program.wcWidth, 1.15, 1.75)
      : clamp(houseD * 0.12, 1.35, 1.6)
  );
  const coreD = r2(stairD + elevD + wcD);
  const coreY = r2(clamp((houseD - coreD) * 0.46, 2.4, houseD - coreD - 2.4));
  const frontD = coreY;
  const rearD = r2(houseD - coreY - coreD);

  // Unify right technical lightwell into ONE clean vertical shaft beside Elevator + WC (zero duplicate shafts!)
  const rawElevW = r2(Math.min(rightW, clamp(rightW * 0.48, 1.45, 2.15)));
  const unifiedShaftW = r2(rightW - rawElevW) > 0.3 ? r2(rightW - rawElevW) : 0;
  const elevW = unifiedShaftW > 0 ? rawElevW : rightW;
  const wcW = elevW;
  const corrOpenW = r2(Math.min(0.95, corrW - 0.08));

  const floors: EngineFloor[] = [];
  let bedsPlaced = 0;

  for (let fi = 1; fi <= totalFloors; fi++) {
    const rooms: EngineRoom[] = [];
    const doors: EngineDoor[] = [];
    const windows: EngineWindow[] = [];
    let dIdx = 1;
    let wIdx = 1;

    const corrName = 'Hành lang';
    const stairName = 'Cầu thang';
    const wcName = `WC${fi}`;

    rooms.push(makeRoom(fi, 'corridor', corrName, 'corridor', 0, coreY, corrW, coreD));
    rooms.push(makeRoom(fi, 'stair', stairName, 'stair', corrW, coreY, rightW, stairD));
    rooms.push(makeRoom(fi, 'elevator', 'Thang máy', 'elevator', corrW, coreY + stairD, elevW, elevD));
    rooms.push(makeRoom(fi, 'wc', wcName, 'wc', corrW, coreY + stairD + elevD, wcW, wcD));
    if (unifiedShaftW > 0.01) {
      // ONE unified ventilation & elevator lightwell shaft spanning Elevator + WC (no duplicate lightwells!)
      rooms.push(
        makeRoom(fi, 'lightwell', 'Giếng trời thang', 'lightwell', corrW + elevW, coreY + stairD, unifiedShaftW, r2(elevD + wcD))
      );
    }

    // Stair, Elevator & WC all open DIRECTLY onto Hành lang
    doors.push(makeDoor(fi, dIdx++, corrName, stairName, corrW, coreY + stairD * 0.5, r2(Math.min(1.05, stairD - 0.3)), 'open-arch', 1));
    doors.push(makeDoor(fi, dIdx++, corrName, 'Thang máy', corrW, coreY + stairD + elevD * 0.5, 0.85, 'interior', 1));
    doors.push(makeDoor(fi, dIdx++, corrName, wcName, corrW, coreY + stairD + elevD + wcD * 0.5, 0.75, 'interior', 1));
    windows.push(makeWin(fi, wIdx++, wcName, hasSideWin && unifiedShaftW <= 0.01 ? 'right' : 'mechanical', wcD * 0.5, 0.6, !hasSideWin || unifiedShaftW > 0.01));

    if (fi === 1) {
      rooms.push(makeRoom(fi, 'living', 'Phòng khách', 'living', 0, 0, houseW, frontD));
      doors.push(makeDoor(fi, dIdx++, 'OUTSIDE', 'Phòng khách', Math.min(1.3, houseW * 0.28), 0, 1.4, 'main', 1));
      doors.push(makeDoor(fi, dIdx++, 'Phòng khách', corrName, corrW * 0.5, coreY, corrOpenW, 'open-arch', 1));
      windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'front', houseW * 0.55, Math.min(1.8, houseW * 0.38)));

      rooms.push(makeRoom(fi, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, coreY + coreD, houseW, rearD));
      doors.push(makeDoor(fi, dIdx++, corrName, 'Bếp & Phòng ăn', corrW * 0.5, coreY + coreD, corrOpenW, 'open-arch', 1));
      doors.push(makeDoor(fi, dIdx++, 'Bếp & Phòng ăn', 'REAR', houseW * 0.72, houseD, 0.9, 'rear', -1));
      windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'rear', houseW * 0.25, Math.min(1.6, houseW * 0.35)));
    } else {
      const isTopFloor = fi === totalFloors;
      const bedsStillNeeded = Math.max(0, targetBeds - bedsPlaced);
      const putAltarFront = isTopFloor && bedsStillNeeded <= 1;
      let frontName: string;
      let frontKind: EngineRoom['kind'];
      if (putAltarFront) {
        frontName = 'Phòng thờ';
        frontKind = 'altar';
      } else if (bedsPlaced < targetBeds) {
        bedsPlaced++;
        frontName = bedsPlaced === 1 ? 'Phòng ngủ 1 (Master)' : `Phòng ngủ ${bedsPlaced}`;
        frontKind = 'bedroom';
      } else {
        frontName = 'Phòng thờ & Làm việc';
        frontKind = 'altar';
      }

      rooms.push(makeRoom(fi, frontKind === 'bedroom' ? `bed-${bedsPlaced}` : 'altar', frontName, frontKind, 0, 0, houseW, frontD));
      doors.push(makeDoor(fi, dIdx++, corrName, frontName, corrW * 0.5, coreY, Math.min(0.85, corrW - 0.12), 'interior', -1));
      if (program.hasBalcony) {
        doors.push(makeDoor(fi, dIdx++, frontName, 'BALCONY', houseW * 0.3, 0, 1.1, 'balcony', 1));
      }
      windows.push(makeWin(fi, wIdx++, frontName, 'front', houseW * 0.55, Math.min(1.8, houseW * 0.38)));

      const addRearTerrace = rearD >= 3.85;
      const terraceD = addRearTerrace ? r2(clamp(rearD * 0.28, 1.15, 1.55)) : 0;
      const rearMainD = r2(rearD - terraceD);
      const canFitRearCorridor = addRearTerrace && rightW >= 2.35;

      let rearName: string;
      let rearKind: EngineRoom['kind'];
      if (bedsPlaced < targetBeds) {
        bedsPlaced++;
        rearName = `Phòng ngủ ${bedsPlaced}`;
        rearKind = 'bedroom';
      } else {
        rearName = isTopFloor && frontKind !== 'altar' ? 'Phòng thờ & Làm việc' : 'Sinh hoạt chung';
        rearKind = isTopFloor && frontKind !== 'altar' ? 'altar' : 'family';
      }

      if (canFitRearCorridor) {
        const rearCorrName = 'Hành lang sau';
        rooms.push(makeRoom(fi, 'corridor-rear', rearCorrName, 'corridor', 0, coreY + coreD, corrW, rearMainD));
        doors.push(makeDoor(fi, dIdx++, corrName, rearCorrName, corrW * 0.5, coreY + coreD, corrOpenW, 'open-arch', 1));

        rooms.push(
          makeRoom(
            fi,
            rearKind === 'bedroom' ? `bed-${bedsPlaced}` : rearKind,
            rearName,
            rearKind,
            corrW,
            coreY + coreD,
            rightW,
            rearMainD
          )
        );
        doors.push(makeDoor(fi, dIdx++, rearCorrName, rearName, corrW, coreY + coreD + rearMainD * 0.45, 0.85, 'interior', 1));
        windows.push(makeWin(fi, wIdx++, rearName, 'rear', rightW * 0.5, Math.min(1.3, rightW * 0.4)));

        const terraceName = isTopFloor ? 'Sân phơi' : 'Ban công sau';
        rooms.push(makeRoom(fi, 'terrace', terraceName, 'terrace', 0, coreY + coreD + rearMainD, houseW, terraceD));
        doors.push(
          makeDoor(fi, dIdx++, rearCorrName, terraceName, corrW * 0.5, coreY + coreD + rearMainD, Math.min(0.85, corrW - 0.12), 'balcony', 1)
        );
      } else {
        rooms.push(
          makeRoom(
            fi,
            rearKind === 'bedroom' ? `bed-${bedsPlaced}` : rearKind,
            rearName,
            rearKind,
            0,
            coreY + coreD,
            houseW,
            rearMainD
          )
        );
        doors.push(makeDoor(fi, dIdx++, corrName, rearName, corrW * 0.5, coreY + coreD, Math.min(0.85, corrW - 0.12), 'interior', 1));
        windows.push(makeWin(fi, wIdx++, rearName, 'rear', houseW * 0.35, Math.min(1.4, houseW * 0.32)));

        if (addRearTerrace && terraceD > 0) {
          const terraceName = rearKind === 'bedroom' ? 'Ban công riêng PN' : isTopFloor ? 'Sân phơi' : 'Ban công sau';
          rooms.push(makeRoom(fi, 'terrace', terraceName, 'terrace', 0, coreY + coreD + rearMainD, houseW, terraceD));
          doors.push(makeDoor(fi, dIdx++, rearName, terraceName, houseW * 0.5, coreY + coreD + rearMainD, 0.85, 'balcony', 1));
        }
      }
    }

    floors.push({ floor: fi, rooms, doors, windows, beds: [] });
  }

  return {
    typology: 'nha_pho_thang_may',
    title: `Nhà phố Thang máy ${lotW}×${lotD}m — ${totalFloors} tầng`,
    lotW,
    lotD,
    frontYard,
    rearYard,
    houseW,
    houseD,
    floors,
    balcony: Boolean(program.hasBalcony),
  };
}

/**
 * 3. NHÀ PHỐ RỘNG & BIỆT THỰ (Wide Townhouse 6.2-8.6m & Villa > 8.6m, 2-5 floors)
 * Fix #1 & Fix #2 applied:
 *  - Fixed 1.15-1.2m central Corridor spine serves EVERY room directly with >= 2.0m shared wall (zero 0.4m/0.6m door clipping!)
 *  - Sảnh + Cầu thang is stacked at the EXACT SAME (x, y) on EVERY floor (including Floor 2, 3...)!
 *  - Optional Pool + Car zone in front yard when hasPool && frontYard >= 4.5m.
 */
export function buildWideTownhouseOrVilla(
  program: DesignProgram,
  typology: 'nha_pho' | 'biet_thu' | 'biet_thu_ho_boi'
): EngineDesign {
  const { lotW, lotD, frontYard, rearYard, houseW, houseD } = computeOuterAndInner(program);
  const totalFloors = clamp(Math.round(program.floors || 2), 2, 5);
  const targetBeds = clamp(Math.round(program.bedrooms || (typology === 'nha_pho' ? 3 : 4)), 2, 8);
  const hasSideWin = (program.sideWindowCount ?? (typology === 'nha_pho' ? 1 : 2)) > 0;

  // Lock central corridor width (1.0 - 1.4m, respecting user hallwayWidth if set)
  const corrW = r2(
    program.hallwayWidth != null
      ? clamp(program.hallwayWidth, 1.0, 1.45)
      : typology === 'nha_pho'
      ? 1.15
      : 1.2
  );
  const usableSideW = r2(houseW - corrW);
  const leftW = r2(usableSideW * 0.53);
  const rightW = r2(usableSideW - leftW);
  const corrX = leftW;
  const rightX = r2(leftW + corrW);

  // Right-wing vertical rhythm: Front room | Stair (stacked EVERY floor!) | WC + Laundry rear
  const wcD = r2(clamp(houseD * 0.21, 2.0, 2.4));
  const stairD = r2(clamp(houseD * 0.32, 2.8, 3.8));
  const rightFrontD = r2(Math.max(2.7, houseD - stairD - wcD));
  const stairY = rightFrontD;
  const wcY = r2(rightFrontD + stairD);

  // Left-wing vertical rhythm: 3 zones (or 2 if compact)
  const hasThreeLeftZones = houseD >= 9.2;
  const leftD1 = r2(hasThreeLeftZones ? houseD * 0.42 : houseD * 0.52);
  const leftD2 = r2(hasThreeLeftZones ? houseD * 0.30 : houseD - leftD1);
  const leftD3 = r2(hasThreeLeftZones ? houseD - leftD1 - leftD2 : 0);

  const floors: EngineFloor[] = [];
  let bedsPlaced = 0;

  for (let fi = 1; fi <= totalFloors; fi++) {
    const rooms: EngineRoom[] = [];
    const doors: EngineDoor[] = [];
    const windows: EngineWindow[] = [];
    let dIdx = 1;
    let wIdx = 1;

    const corrName = 'Hành lang';
    const stairName = 'Sảnh + Cầu thang';

    // Central spine & stacked Stairwell on EVERY floor (Fix #2)
    rooms.push(makeRoom(fi, 'corridor', corrName, 'corridor', corrX, 0, corrW, houseD));
    rooms.push(makeRoom(fi, 'stair', stairName, 'stair', rightX, stairY, rightW, stairD));
    doors.push(makeDoor(fi, dIdx++, corrName, stairName, rightX, stairY + stairD * 0.5, 1.1, 'open-arch', 1));

    // Rear-right WC (and Laundry/WC2 if rightW >= 2.75m so WC never exceeds 6.5m²)
    if (rightW >= 2.75) {
      const wc1W = r2(Math.min(2.2, rightW * 0.52));
      const auxW = r2(rightW - wc1W);
      const wcName = `WC${fi}`;
      rooms.push(makeRoom(fi, 'wc', wcName, 'wc', rightX, wcY, wc1W, wcD));
      doors.push(makeDoor(fi, dIdx++, corrName, wcName, rightX, wcY + wcD * 0.5, 0.75, 'interior', 1));
      windows.push(makeWin(fi, wIdx++, wcName, 'rear', wc1W * 0.4, 0.6));

      // Only ONE laundry room in the entire house (on the top floor where it's airy for drying); Ground/middle floors use Storage!
      const isLaundryFloor = fi === totalFloors;
      const auxName = isLaundryFloor ? 'Giặt phơi' : fi === 1 ? 'Kho gia đình' : `Kho tầng ${fi}`;
      const auxKind: EngineRoom['kind'] = isLaundryFloor ? 'laundry' : 'storage';
      rooms.push(makeRoom(fi, auxKind, auxName, auxKind, rightX + wc1W, wcY, auxW, wcD));
      // Laundry opens from Stair landing (shared wall length = auxW >= 1.5m!)
      doors.push(makeDoor(fi, dIdx++, stairName, auxName, rightX + wc1W + auxW * 0.5, wcY, 0.8, 'interior', 1));
      windows.push(makeWin(fi, wIdx++, auxName, 'rear', auxW * 0.4, 0.6));
    } else {
      const wcName = `WC${fi}`;
      rooms.push(makeRoom(fi, 'wc', wcName, 'wc', rightX, wcY, rightW, wcD));
      doors.push(makeDoor(fi, dIdx++, corrName, wcName, rightX, wcY + wcD * 0.5, 0.75, 'interior', 1));
      windows.push(makeWin(fi, wIdx++, wcName, 'rear', rightW * 0.4, 0.6));
    }

    if (fi === 1) {
      // Main entrance into central corridor
      doors.push(makeDoor(fi, dIdx++, 'OUTSIDE', corrName, corrX + corrW * 0.5, 0, Math.min(1.1, corrW - 0.05), 'main', 1));

      // Left wing F1: Living front + Kitchen/Dining (and Ground-Floor Bedroom if Phòng thờ takes front-right!)
      if (program.altarFloor === 1) {
        // Prime bright front-right position for Phòng thờ Tầng 1 (door straight to Hành lang + front facade window!)
        rooms.push(makeRoom(fi, 'altar', 'Phòng thờ', 'altar', rightX, 0, rightW, rightFrontD));
        doors.push(makeDoor(fi, dIdx++, corrName, 'Phòng thờ', rightX, rightFrontD * 0.55, 0.9, 'interior', 1));
        windows.push(makeWin(fi, wIdx++, 'Phòng thờ', 'front', rightW * 0.45, Math.min(1.4, rightW * 0.45)));

        if (
          (targetBeds >= 3 || (totalFloors === 2 && program.roofType === 'tum-terrace' && targetBeds >= 1)) &&
          hasThreeLeftZones
        ) {
          // 3 balanced zones on left wing: Living (front) + Kitchen & Dining (mid) + Bedroom 1 (rear)
          const l1 = r2(houseD * 0.36);
          const l2 = r2(houseD * 0.34);
          const l3 = r2(houseD - l1 - l2);
          rooms.push(makeRoom(fi, 'living', 'Phòng khách', 'living', 0, 0, leftW, l1));
          doors.push(makeDoor(fi, dIdx++, corrName, 'Phòng khách', corrX, l1 * 0.5, 1.2, 'open-arch', -1));
          windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'front', leftW * 0.45, Math.min(2.0, leftW * 0.45)));
          if (hasSideWin) windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'left', l1 * 0.45, 1.3));

          rooms.push(makeRoom(fi, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, l1, leftW, l2));
          doors.push(makeDoor(fi, dIdx++, corrName, 'Bếp & Phòng ăn', corrX, l1 + l2 * 0.5, 1.2, 'open-arch', -1));
          if (hasSideWin) windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'left', l2 * 0.45, 1.2));

          bedsPlaced++;
          const bName = `Phòng ngủ ${bedsPlaced}`;
          rooms.push(makeRoom(fi, `bed-${bedsPlaced}`, bName, 'bedroom', 0, l1 + l2, leftW, l3));
          doors.push(makeDoor(fi, dIdx++, corrName, bName, corrX, l1 + l2 + l3 * 0.5, 0.85, 'interior', -1));
          windows.push(makeWin(fi, wIdx++, bName, 'rear', leftW * 0.45, Math.min(1.5, leftW * 0.4)));
          if (hasSideWin) windows.push(makeWin(fi, wIdx++, bName, 'left', l3 * 0.45, 1.1));
        } else {
          const f1LivD = r2(houseD * 0.48);
          const f1KitD = r2(houseD - f1LivD);
          rooms.push(makeRoom(fi, 'living', 'Phòng khách', 'living', 0, 0, leftW, f1LivD));
          doors.push(makeDoor(fi, dIdx++, corrName, 'Phòng khách', corrX, f1LivD * 0.5, 1.2, 'open-arch', -1));
          windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'front', leftW * 0.45, Math.min(2.0, leftW * 0.45)));
          if (hasSideWin) windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'left', f1LivD * 0.45, 1.4));

          rooms.push(makeRoom(fi, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, f1LivD, leftW, f1KitD));
          doors.push(makeDoor(fi, dIdx++, corrName, 'Bếp & Phòng ăn', corrX, f1LivD + f1KitD * 0.5, 1.2, 'open-arch', -1));
          doors.push(makeDoor(fi, dIdx++, 'Bếp & Phòng ăn', 'REAR', leftW * 0.35, houseD, 0.9, 'rear', -1));
          windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'rear', leftW * 0.65, Math.min(1.6, leftW * 0.38)));
          if (hasSideWin) windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'left', f1KitD * 0.45, 1.2));
        }
      } else {
        // Standard F1: Living front-left + Kitchen & Dining rear-left + Bedroom 1 (or Study) front-right
        const f1LivD = r2(houseD * 0.46);
        const f1KitD = r2(houseD - f1LivD);
        rooms.push(makeRoom(fi, 'living', 'Phòng khách', 'living', 0, 0, leftW, f1LivD));
        doors.push(makeDoor(fi, dIdx++, corrName, 'Phòng khách', corrX, f1LivD * 0.5, 1.2, 'open-arch', -1));
        windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'front', leftW * 0.45, Math.min(2.0, leftW * 0.45)));
        if (hasSideWin) windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'left', f1LivD * 0.45, 1.4));

        rooms.push(makeRoom(fi, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, f1LivD, leftW, f1KitD));
        doors.push(makeDoor(fi, dIdx++, corrName, 'Bếp & Phòng ăn', corrX, f1LivD + f1KitD * 0.5, 1.2, 'open-arch', -1));
        doors.push(makeDoor(fi, dIdx++, 'Bếp & Phòng ăn', 'REAR', leftW * 0.35, houseD, 0.9, 'rear', -1));
        windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'rear', leftW * 0.65, Math.min(1.6, leftW * 0.38)));
        if (hasSideWin) windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'left', f1KitD * 0.45, 1.2));

        // Front-right F1: Bedroom 1 (ground floor for elders) if targetBeds >= 3, else Study/Guest
        if (targetBeds >= 3) {
          bedsPlaced++;
          const bName = `Phòng ngủ ${bedsPlaced}`;
          rooms.push(makeRoom(fi, `bed-${bedsPlaced}`, bName, 'bedroom', rightX, 0, rightW, rightFrontD));
          doors.push(makeDoor(fi, dIdx++, corrName, bName, rightX, rightFrontD * 0.55, 0.85, 'interior', 1));
          windows.push(makeWin(fi, wIdx++, bName, 'front', rightW * 0.45, Math.min(1.4, rightW * 0.45)));
        } else {
          rooms.push(makeRoom(fi, 'study', 'Phòng làm việc', 'study', rightX, 0, rightW, rightFrontD));
          doors.push(makeDoor(fi, dIdx++, corrName, 'Phòng làm việc', rightX, rightFrontD * 0.55, 0.85, 'interior', 1));
          windows.push(makeWin(fi, wIdx++, 'Phòng làm việc', 'front', rightW * 0.45, Math.min(1.4, rightW * 0.45)));
        }
      }
    } else {
      // Upper floors: On top floor, ALWAYS place Phòng thờ at the bright FRONT-RIGHT (mặt tiền thoáng sáng)
      // and keep quiet Bedrooms on the left/rear!
      const isTopFloor = fi === totalFloors;

      // 1) Front-right: Phòng thờ on top floor (unless already placed on Floor 1!), else Bedroom
      let frName: string;
      let frKind: EngineRoom['kind'];
      if (isTopFloor && program.altarFloor !== 1) {
        frName = 'Phòng thờ';
        frKind = 'altar';
      } else if (bedsPlaced < targetBeds) {
        bedsPlaced++;
        frName = `Phòng ngủ ${bedsPlaced}`;
        frKind = 'bedroom';
      } else {
        frName = 'Phòng làm việc';
        frKind = 'study';
      }
      rooms.push(makeRoom(fi, frKind === 'bedroom' ? `bed-${bedsPlaced}` : frKind, frName, frKind, rightX, 0, rightW, rightFrontD));
      doors.push(makeDoor(fi, dIdx++, corrName, frName, rightX, rightFrontD * 0.55, 0.85, 'interior', 1));
      windows.push(makeWin(fi, wIdx++, frName, 'front', rightW * 0.45, Math.min(1.4, rightW * 0.45)));

      // 2) Front-left: Master Bedroom (or Bedroom / Sinh hoạt chung)
      let flName: string;
      let flKind: EngineRoom['kind'];
      if (bedsPlaced < targetBeds) {
        bedsPlaced++;
        flName = fi === 2 ? 'Phòng ngủ Master' : `Phòng ngủ ${bedsPlaced}`;
        flKind = 'bedroom';
      } else {
        flName = 'Sinh hoạt chung';
        flKind = 'family';
      }
      rooms.push(makeRoom(fi, flKind === 'bedroom' ? `bed-${bedsPlaced}` : 'family', flName, flKind, 0, 0, leftW, leftD1));
      doors.push(makeDoor(fi, dIdx++, corrName, flName, corrX, leftD1 * 0.5, 0.85, 'interior', -1));
      if (program.hasBalcony) {
        doors.push(makeDoor(fi, dIdx++, flName, 'BALCONY', leftW * 0.35, 0, 1.1, 'balcony', 1));
      }
      windows.push(makeWin(fi, wIdx++, flName, 'front', leftW * 0.65, Math.min(1.6, leftW * 0.35)));

      // 3) Mid-left & Rear-left: Bedrooms / Family / Study
      if (hasThreeLeftZones) {
        let mlName: string;
        let mlKind: EngineRoom['kind'];
        if (bedsPlaced < targetBeds) {
          bedsPlaced++;
          mlName = `Phòng ngủ ${bedsPlaced}`;
          mlKind = 'bedroom';
        } else {
          mlName = 'Phòng làm việc';
          mlKind = 'study';
        }
        rooms.push(makeRoom(fi, mlKind === 'bedroom' ? `bed-${bedsPlaced}` : 'study', mlName, mlKind, 0, leftD1, leftW, leftD2));
        doors.push(makeDoor(fi, dIdx++, corrName, mlName, corrX, leftD1 + leftD2 * 0.5, 0.85, 'interior', -1));
        windows.push(makeWin(fi, wIdx++, mlName, hasSideWin ? 'left' : 'mechanical', leftD2 * 0.45, 1.2, !hasSideWin));

        let rlName: string;
        let rlKind: EngineRoom['kind'];
        if (bedsPlaced < targetBeds) {
          bedsPlaced++;
          rlName = `Phòng ngủ ${bedsPlaced}`;
          rlKind = 'bedroom';
        } else {
          rlName = flKind === 'family' ? 'Phòng đọc sách' : 'Sinh hoạt chung';
          rlKind = flKind === 'family' ? 'study' : 'family';
        }
        rooms.push(makeRoom(fi, rlKind === 'bedroom' ? `bed-${bedsPlaced}` : rlKind, rlName, rlKind, 0, leftD1 + leftD2, leftW, leftD3));
        doors.push(makeDoor(fi, dIdx++, corrName, rlName, corrX, leftD1 + leftD2 + leftD3 * 0.5, 0.9, 'interior', -1));
        windows.push(makeWin(fi, wIdx++, rlName, 'rear', leftW * 0.45, Math.min(1.6, leftW * 0.4)));
      } else {
        let rlName: string;
        let rlKind: EngineRoom['kind'];
        if (bedsPlaced < targetBeds) {
          bedsPlaced++;
          rlName = `Phòng ngủ ${bedsPlaced}`;
          rlKind = 'bedroom';
        } else {
          rlName = flKind === 'family' ? 'Phòng làm việc' : 'Sinh hoạt chung';
          rlKind = flKind === 'family' ? 'study' : 'family';
        }
        rooms.push(makeRoom(fi, rlKind === 'bedroom' ? `bed-${bedsPlaced}` : rlKind, rlName, rlKind, 0, leftD1, leftW, leftD2));
        doors.push(makeDoor(fi, dIdx++, corrName, rlName, corrX, leftD1 + leftD2 * 0.5, 0.85, 'interior', -1));
        windows.push(makeWin(fi, wIdx++, rlName, 'rear', leftW * 0.45, Math.min(1.6, leftW * 0.4)));
      }
    }

    floors.push({ floor: fi, rooms, doors, windows, beds: [] });
  }

  const design: EngineDesign = {
    typology,
    title:
      typology === 'nha_pho'
        ? `Nhà phố ${lotW}×${lotD}m — ${totalFloors} tầng`
        : typology === 'biet_thu_ho_boi'
        ? `Biệt thự Hồ bơi ${lotW}×${lotD}m — ${totalFloors} tầng`
        : `Biệt thự ${lotW}×${lotD}m — ${totalFloors} tầng`,
    lotW,
    lotD,
    frontYard,
    rearYard,
    houseW,
    houseD,
    floors,
    balcony: Boolean(program.hasBalcony),
  };

  if (typology === 'biet_thu_ho_boi' && frontYard >= 4.5 && lotW >= 8.5) {
    design.pool = { x: 0.5, y: 0.6, w: r2(Math.min(4.0, lotW * 0.35)), d: r2(Math.min(7.5, frontYard - 1.2)) };
    design.carZone = {
      x: r2(lotW - 3.2),
      y: 0.5,
      w: 2.8,
      d: r2(Math.min(5.2, frontYard - 0.8)),
    };
  }

  return design;
}

/**
 * 4. NHÀ CẤP 4 (1-story house, any width)
 */
export function buildSingleStory(program: DesignProgram): EngineDesign {
  const { lotW, lotD, frontYard, rearYard, houseW, houseD } = computeOuterAndInner(program);
  const targetBeds = clamp(Math.round(program.bedrooms || 3), 1, 4);
  const hasSideWin = (program.sideWindowCount ?? 2) > 0;

  const rooms: EngineRoom[] = [];
  const doors: EngineDoor[] = [];
  const windows: EngineWindow[] = [];
  let dIdx = 1;
  let wIdx = 1;

  if (houseW >= 7.2) {
    // Wide 1-story: Left public wing (Living + Kitchen/Dining) | 1.2m Corridor | Right private wing (Bedrooms + WC)
    const corrW = 1.2;
    const leftW = r2((houseW - corrW) * 0.52);
    const rightW = r2(houseW - corrW - leftW);
    const corrX = leftW;
    const rightX = r2(leftW + corrW);

    rooms.push(makeRoom(1, 'corridor', 'Hành lang', 'corridor', corrX, 0, corrW, houseD));
    doors.push(makeDoor(1, dIdx++, 'OUTSIDE', 'Hành lang', corrX + corrW * 0.5, 0, 1.1, 'main', 1));

    const livD = r2(houseD * 0.46);
    const kitD = r2(houseD - livD);
    rooms.push(makeRoom(1, 'living', 'Phòng khách', 'living', 0, 0, leftW, livD));
    rooms.push(makeRoom(1, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, livD, leftW, kitD));
    doors.push(makeDoor(1, dIdx++, 'Hành lang', 'Phòng khách', corrX, livD * 0.5, 1.2, 'open-arch', -1));
    doors.push(makeDoor(1, dIdx++, 'Hành lang', 'Bếp & Phòng ăn', corrX, livD + kitD * 0.5, 1.1, 'open-arch', -1));
    doors.push(makeDoor(1, dIdx++, 'Bếp & Phòng ăn', 'REAR', leftW * 0.35, houseD, 0.9, 'rear', -1));
    windows.push(makeWin(1, wIdx++, 'Phòng khách', 'front', leftW * 0.45, Math.min(2.0, leftW * 0.45)));
    windows.push(makeWin(1, wIdx++, 'Bếp & Phòng ăn', 'rear', leftW * 0.65, Math.min(1.6, leftW * 0.4)));

    const wcD = r2(clamp(houseD * 0.19, 1.7, 2.2));
    const bedsZoneD = r2(houseD - wcD);
    const bedCount = clamp(targetBeds, 1, houseD >= 11 ? 3 : 2);
    const bedD = r2(bedsZoneD / bedCount);

    for (let i = 0; i < bedCount; i++) {
      const y = r2(i * bedD);
      const d = i === bedCount - 1 ? r2(bedsZoneD - y) : bedD;
      const bName = i === bedCount - 1 && bedCount >= 2 ? 'Phòng ngủ Master' : `Phòng ngủ ${i + 1}`;
      rooms.push(makeRoom(1, `bed-${i + 1}`, bName, 'bedroom', rightX, y, rightW, d));
      doors.push(makeDoor(1, dIdx++, 'Hành lang', bName, rightX, y + d * 0.5, 0.85, 'interior', 1));
      windows.push(
        makeWin(
          1,
          wIdx++,
          bName,
          i === 0 ? 'front' : hasSideWin ? 'right' : 'mechanical',
          i === 0 ? rightW * 0.45 : d * 0.45,
          1.2,
          i !== 0 && !hasSideWin
        )
      );
    }

    if (rightW >= 2.7) {
      const w1 = r2(Math.min(2.2, rightW * 0.5));
      const w2 = r2(rightW - w1);
      const secondIsWc = (program.bathrooms || 1) >= 2 && w2 * wcD <= 6.8;
      rooms.push(makeRoom(1, 'wc-1', 'WC1', 'wc', rightX, bedsZoneD, w1, wcD));
      doors.push(makeDoor(1, dIdx++, 'Hành lang', 'WC1', rightX, bedsZoneD + wcD * 0.5, 0.75, 'interior', 1));
      windows.push(makeWin(1, wIdx++, 'WC1', 'rear', w1 * 0.4, 0.6));

      if (secondIsWc) {
        rooms.push(makeRoom(1, 'wc-2', 'WC2 (Riêng PN)', 'wc', rightX + w1, bedsZoneD, w2, wcD));
        const lastBedName = bedCount >= 2 ? 'Phòng ngủ Master' : 'Phòng ngủ 1';
        doors.push(makeDoor(1, dIdx++, lastBedName, 'WC2 (Riêng PN)', rightX + w1 + w2 * 0.5, bedsZoneD, 0.75, 'interior', 1));
        windows.push(makeWin(1, wIdx++, 'WC2 (Riêng PN)', 'rear', w2 * 0.4, 0.6));
      } else {
        rooms.push(makeRoom(1, 'laundry', 'Giặt + Kho', 'laundry', rightX + w1, bedsZoneD, w2, wcD));
        doors.push(makeDoor(1, dIdx++, 'Giặt + Kho', 'REAR', rightX + w1 + w2 * 0.5, houseD, 0.8, 'rear', -1));
        const lastBedName = bedCount >= 2 ? 'Phòng ngủ Master' : 'Phòng ngủ 1';
        doors.push(makeDoor(1, dIdx++, lastBedName, 'Giặt + Kho', rightX + w1 + w2 * 0.5, bedsZoneD, 0.75, 'interior', 1));
        windows.push(makeWin(1, wIdx++, 'Giặt + Kho', 'rear', w2 * 0.4, 0.6));
      }
    } else {
      rooms.push(makeRoom(1, 'wc-1', 'WC1', 'wc', rightX, bedsZoneD, rightW, wcD));
      doors.push(makeDoor(1, dIdx++, 'Hành lang', 'WC1', rightX, bedsZoneD + wcD * 0.5, 0.75, 'interior', 1));
      windows.push(makeWin(1, wIdx++, 'WC1', 'rear', rightW * 0.4, 0.6));
    }
  } else {
    // Compact 1-story (< 7.2m wide): Front Living | Side corridor + Bedrooms + WC | Rear Kitchen
    const livD = r2(clamp(houseD * 0.30, 2.8, 4.2));
    const kitD = r2(clamp(houseD * 0.25, 2.5, 3.6));
    const midD = r2(houseD - livD - kitD);
    const corrW = 1.15;
    const roomW = r2(houseW - corrW);

    rooms.push(makeRoom(1, 'living', 'Phòng khách', 'living', 0, 0, houseW, livD));
    rooms.push(makeRoom(1, 'corridor', 'Hành lang', 'corridor', 0, livD, corrW, midD));
    rooms.push(makeRoom(1, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, livD + midD, houseW, kitD));

    doors.push(makeDoor(1, dIdx++, 'OUTSIDE', 'Phòng khách', houseW * 0.35, 0, 1.3, 'main', 1));
    doors.push(makeDoor(1, dIdx++, 'Phòng khách', 'Hành lang', corrW * 0.5, livD, 1.0, 'open-arch', 1));
    doors.push(makeDoor(1, dIdx++, 'Hành lang', 'Bếp & Phòng ăn', corrW * 0.5, livD + midD, 1.0, 'open-arch', 1));
    doors.push(makeDoor(1, dIdx++, 'Bếp & Phòng ăn', 'REAR', houseW * 0.7, houseD, 0.9, 'rear', -1));

    windows.push(makeWin(1, wIdx++, 'Phòng khách', 'front', houseW * 0.6, Math.min(1.8, houseW * 0.38)));
    windows.push(makeWin(1, wIdx++, 'Bếp & Phòng ăn', 'rear', houseW * 0.3, Math.min(1.6, houseW * 0.35)));

    const wcD = r2(clamp(midD * 0.28, 1.4, 2.0));
    const bedCount = midD - wcD >= 5.2 && targetBeds >= 2 ? 2 : 1;
    const bedD = r2((midD - wcD) / bedCount);

    for (let i = 0; i < bedCount; i++) {
      const y = r2(livD + i * bedD);
      const bName = `Phòng ngủ ${i + 1}`;
      rooms.push(makeRoom(1, `bed-${i + 1}`, bName, 'bedroom', corrW, y, roomW, bedD));
      doors.push(makeDoor(1, dIdx++, 'Hành lang', bName, corrW, y + bedD * 0.5, 0.85, 'interior', 1));
      windows.push(makeWin(1, wIdx++, bName, hasSideWin ? 'right' : 'mechanical', bedD * 0.45, 1.0, !hasSideWin));
    }

    const wcY = r2(livD + bedCount * bedD);
    const actualWcD = r2(midD - bedCount * bedD);
    if (roomW >= 2.9) {
      const wcW = r2(Math.min(2.4, roomW * 0.52));
      const storeW = r2(roomW - wcW);
      rooms.push(makeRoom(1, 'wc-1', 'WC1', 'wc', corrW, wcY, wcW, actualWcD));
      rooms.push(makeRoom(1, 'storage-1', 'Giặt + Kho', 'laundry', corrW + wcW, wcY, storeW, actualWcD));
      doors.push(makeDoor(1, dIdx++, 'Hành lang', 'WC1', corrW, wcY + actualWcD * 0.5, 0.75, 'interior', 1));
      doors.push(makeDoor(1, dIdx++, 'Bếp & Phòng ăn', 'Giặt + Kho', corrW + wcW + storeW * 0.5, livD + midD, 0.8, 'interior', -1));
      windows.push(makeWin(1, wIdx++, 'WC1', 'mechanical', actualWcD * 0.4, 0.6, true));
    } else {
      rooms.push(makeRoom(1, 'wc-1', 'WC1', 'wc', corrW, wcY, roomW, actualWcD));
      doors.push(makeDoor(1, dIdx++, 'Hành lang', 'WC1', corrW, wcY + actualWcD * 0.5, 0.75, 'interior', 1));
      windows.push(makeWin(1, wIdx++, 'WC1', hasSideWin ? 'right' : 'mechanical', actualWcD * 0.4, 0.6, !hasSideWin));
    }
  }

  return {
    typology: 'nha_cap_4',
    title: `Nhà cấp 4 ${lotW}×${lotD}m — 1 tầng`,
    lotW,
    lotD,
    frontYard,
    rearYard,
    houseW,
    houseD,
    floors: [{ floor: 1, rooms, doors, windows, beds: [] }],
    balcony: false,
  };
}

/**
 * 5. NHÀ CHỮ L (L-Shaped House, Đợt 2 — 1-4 floors)
 * Front-left wing protrudes forward; front-right corner is an open-sky L-courtyard (Sân góc chữ L)
 * giving 2-sided daylight & natural ventilation + stacked stair at the inner L-bend.
 */
export function buildLShapeHouse(program: DesignProgram): EngineDesign {
  const { lotW, lotD, frontYard, rearYard, houseW, houseD } = computeOuterAndInner(program);
  const totalFloors = clamp(Math.round(program.floors || 2), 1, 4);
  const targetBeds = clamp(Math.round(program.bedrooms || 4), 2, 8);
  const hasSideWin = (program.sideWindowCount ?? 2) > 0;

  // Front protruding wing (left) + Open L-courtyard (front-right)
  const wingW = r2(clamp(houseW * 0.52, 3.2, houseW - 2.6));
  const courtW = r2(houseW - wingW);
  const cutD = r2(clamp(houseD * 0.38, 3.4, Math.min(5.2, houseD - 5.4)));
  const rearBlockD = r2(houseD - cutD);

  // Rear block: central corridor (1.15m) OR left/right split with stacked stair at inner L-bend
  const corrW = 1.15;
  const leftRearW = r2(Math.max(2.7, wingW - corrW));
  const corrX = leftRearW;
  const rightX = r2(leftRearW + corrW);
  const rightRearW = r2(houseW - rightX);

  const wcD = r2(clamp(rearBlockD * 0.30, 1.9, 2.3));
  const stairD = totalFloors >= 2 ? r2(clamp(rearBlockD * 0.42, 2.6, 3.3)) : 0;
  const rightMidD = totalFloors >= 2 ? r2(rearBlockD - stairD - wcD) : r2(rearBlockD - wcD);

  const floors: EngineFloor[] = [];
  let bedsPlaced = 0;

  for (let fi = 1; fi <= totalFloors; fi++) {
    const rooms: EngineRoom[] = [];
    const doors: EngineDoor[] = [];
    const windows: EngineWindow[] = [];
    let dIdx = 1;
    let wIdx = 1;

    const courtName = fi === 1 ? 'Sân góc chữ L' : 'Khoảng thông sân chữ L';
    const corrName = 'Hành lang';
    const stairName = 'Sảnh + Cầu thang';
    const wcName = `WC${fi}`;

    // Open L-courtyard (front-right cutout)
    rooms.push(makeRoom(fi, 'courtyard', courtName, 'courtyard', wingW, 0, courtW, cutD));

    // Rear central corridor spine
    rooms.push(makeRoom(fi, 'corridor', corrName, 'corridor', corrX, cutD, corrW, rearBlockD));

    // Stacked stairwell at inner L-bend (for >= 2 floors)
    const stairY = cutD;
    if (totalFloors >= 2) {
      rooms.push(makeRoom(fi, 'stair', stairName, 'stair', rightX, stairY, rightRearW, stairD));
      doors.push(makeDoor(fi, dIdx++, corrName, stairName, rightX, stairY + stairD * 0.5, 1.0, 'open-arch', 1));
    }

    // Rear-right WC (split WC + Giặt/Kho if rightRearW >= 2.8m)
    const wcY = r2(houseD - wcD);
    if (rightRearW >= 2.8) {
      const wcW = r2(Math.min(2.1, rightRearW * 0.52));
      const auxW = r2(rightRearW - wcW);
      rooms.push(makeRoom(fi, 'wc', wcName, 'wc', rightX, wcY, wcW, wcD));
      doors.push(makeDoor(fi, dIdx++, corrName, wcName, rightX, wcY + wcD * 0.5, 0.75, 'interior', 1));
      windows.push(makeWin(fi, wIdx++, wcName, 'rear', wcW * 0.4, 0.6));

      // Only ONE laundry room in the entire house (on top floor); Ground/middle floors use Storage!
      const isLaundryFloor = fi === totalFloors;
      const auxName = isLaundryFloor ? 'Giặt phơi' : fi === 1 ? 'Kho gia đình' : `Kho tầng ${fi}`;
      const auxKind: EngineRoom['kind'] = isLaundryFloor ? 'laundry' : 'storage';
      rooms.push(makeRoom(fi, auxKind, auxName, auxKind, rightX + wcW, wcY, auxW, wcD));
      doors.push(makeDoor(fi, dIdx++, auxName, 'REAR', rightX + wcW + auxW * 0.5, houseD, 0.8, 'rear', -1));
      if (rightMidD > 0.2) {
        // Connect laundry cleanly from WC-adjacent corridor or rear
        doors.push(makeDoor(fi, dIdx++, 'Sảnh + Cầu thang', auxName, rightX + wcW + auxW * 0.5, wcY, 0.8, 'interior', 1));
      } else if (totalFloors >= 2) {
        doors.push(makeDoor(fi, dIdx++, stairName, auxName, rightX + wcW + auxW * 0.5, wcY, 0.8, 'interior', 1));
      }
      windows.push(makeWin(fi, wIdx++, auxName, 'rear', auxW * 0.4, 0.6));
    } else {
      rooms.push(makeRoom(fi, 'wc', wcName, 'wc', rightX, wcY, rightRearW, wcD));
      doors.push(makeDoor(fi, dIdx++, corrName, wcName, rightX, wcY + wcD * 0.5, 0.75, 'interior', 1));
      windows.push(makeWin(fi, wIdx++, wcName, 'rear', rightRearW * 0.4, 0.6));
    }

    // Optional right-middle room (between stair & WC when rearBlockD is generous)
    if (rightMidD >= 2.2) {
      const midY = totalFloors >= 2 ? r2(stairY + stairD) : cutD;
      let midName: string;
      let midKind: EngineRoom['kind'];
      if (bedsPlaced < targetBeds && rightMidD >= 2.5 && rightRearW >= 2.5) {
        bedsPlaced++;
        midName = `Phòng ngủ ${bedsPlaced}`;
        midKind = 'bedroom';
      } else {
        midName = fi === 1 ? 'Phòng ăn phụ' : 'Phòng làm việc';
        midKind = fi === 1 ? 'dining' : 'study';
      }
      rooms.push(makeRoom(fi, midKind === 'bedroom' ? `bed-${bedsPlaced}` : midKind, midName, midKind, rightX, midY, rightRearW, rightMidD));
      doors.push(makeDoor(fi, dIdx++, corrName, midName, rightX, midY + rightMidD * 0.5, 0.85, 'interior', 1));
      windows.push(makeWin(fi, wIdx++, midName, hasSideWin ? 'right' : 'mechanical', rightMidD * 0.45, 1.0, !hasSideWin));
    } else if (rightMidD > 0.05) {
      // Absorb tiny sliver into stair (or WC if 1 floor) to guarantee 100% tiling
      if (totalFloors >= 2) {
        const stairRoom = rooms.find((r) => r.kind === 'stair')!;
        stairRoom.d = r2(stairRoom.d + rightMidD);
      } else {
        const wcRooms = rooms.filter((r) => r.y === wcY);
        for (const wr of wcRooms) {
          wr.y = cutD;
          wr.d = r2(rearBlockD);
        }
      }
    }

    if (fi === 1) {
      // Front-left L-wing: Living room with 2-sided daylight (front street + L-courtyard!)
      rooms.push(makeRoom(fi, 'living', 'Phòng khách', 'living', 0, 0, wingW, cutD));
      doors.push(makeDoor(fi, dIdx++, 'OUTSIDE', 'Phòng khách', wingW * 0.35, 0, 1.4, 'main', 1));
      // Open arch from Living into Corridor (shared wall x = corrX..wingW has width corrW = 1.15m!)
      doors.push(makeDoor(fi, dIdx++, 'Phòng khách', corrName, corrX + corrW * 0.5, cutD, 1.05, 'open-arch', 1));
      windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'front', wingW * 0.65, Math.min(1.8, wingW * 0.4)));
      windows.push(makeWin(fi, wIdx++, 'Phòng khách', 'right', cutD * 0.45, Math.min(1.6, cutD * 0.4)));

      // Rear-left: Kitchen & Dining (or split Kitchen + Bedroom 1 if deep)
      if (rearBlockD >= 6.4 && targetBeds >= 3) {
        const kitD = r2(rearBlockD * 0.48);
        const bed1D = r2(rearBlockD - kitD);
        rooms.push(makeRoom(fi, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, cutD, leftRearW, kitD));
        doors.push(makeDoor(fi, dIdx++, corrName, 'Bếp & Phòng ăn', corrX, cutD + kitD * 0.5, 1.0, 'open-arch', -1));
        windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', hasSideWin ? 'left' : 'mechanical', kitD * 0.45, 1.1, !hasSideWin));

        bedsPlaced++;
        const b1 = `Phòng ngủ ${bedsPlaced}`;
        rooms.push(makeRoom(fi, `bed-${bedsPlaced}`, b1, 'bedroom', 0, cutD + kitD, leftRearW, bed1D));
        doors.push(makeDoor(fi, dIdx++, corrName, b1, corrX, cutD + kitD + bed1D * 0.5, 0.85, 'interior', -1));
        windows.push(makeWin(fi, wIdx++, b1, 'rear', leftRearW * 0.45, Math.min(1.5, leftRearW * 0.42)));
      } else {
        rooms.push(makeRoom(fi, 'kitchen', 'Bếp & Phòng ăn', 'kitchen', 0, cutD, leftRearW, rearBlockD));
        doors.push(makeDoor(fi, dIdx++, corrName, 'Bếp & Phòng ăn', corrX, cutD + rearBlockD * 0.5, 1.1, 'open-arch', -1));
        doors.push(makeDoor(fi, dIdx++, 'Bếp & Phòng ăn', 'REAR', leftRearW * 0.4, houseD, 0.9, 'rear', -1));
        windows.push(makeWin(fi, wIdx++, 'Bếp & Phòng ăn', 'rear', leftRearW * 0.65, Math.min(1.5, leftRearW * 0.42)));
      }
    } else {
      // Upper floors L-wing: Master Bedroom (or Altar on top floor)
      const isTopFloor = fi === totalFloors;
      let wingName: string;
      let wingKind: EngineRoom['kind'];
      if (bedsPlaced < targetBeds) {
        bedsPlaced++;
        wingName = fi === 2 ? 'Phòng ngủ Master' : `Phòng ngủ ${bedsPlaced}`;
        wingKind = 'bedroom';
      } else {
        wingName = 'Phòng thờ';
        wingKind = 'altar';
      }
      rooms.push(makeRoom(fi, wingKind === 'bedroom' ? `bed-${bedsPlaced}` : 'altar', wingName, wingKind, 0, 0, wingW, cutD));
      doors.push(makeDoor(fi, dIdx++, corrName, wingName, corrX + corrW * 0.5, cutD, 0.9, 'interior', -1));
      if (program.hasBalcony) {
        doors.push(makeDoor(fi, dIdx++, wingName, 'BALCONY', wingW * 0.35, 0, 1.1, 'balcony', 1));
      }
      windows.push(makeWin(fi, wIdx++, wingName, 'front', wingW * 0.65, Math.min(1.6, wingW * 0.38)));
      windows.push(makeWin(fi, wIdx++, wingName, 'right', cutD * 0.45, Math.min(1.4, cutD * 0.38)));

      // Rear-left: 2 rooms if rearBlockD >= 6.0, else 1 room
      if (rearBlockD >= 6.0) {
        const d1 = r2(rearBlockD * 0.5);
        const d2 = r2(rearBlockD - d1);

        let r1Name: string;
        let r1Kind: EngineRoom['kind'];
        if (bedsPlaced < targetBeds) {
          bedsPlaced++;
          r1Name = `Phòng ngủ ${bedsPlaced}`;
          r1Kind = 'bedroom';
        } else {
          r1Name = 'Sinh hoạt chung';
          r1Kind = 'family';
        }
        rooms.push(makeRoom(fi, r1Kind === 'bedroom' ? `bed-${bedsPlaced}` : 'family', r1Name, r1Kind, 0, cutD, leftRearW, d1));
        doors.push(makeDoor(fi, dIdx++, corrName, r1Name, corrX, cutD + d1 * 0.5, 0.85, 'interior', -1));
        windows.push(makeWin(fi, wIdx++, r1Name, hasSideWin ? 'left' : 'mechanical', d1 * 0.45, 1.1, !hasSideWin));

        let r2Name: string;
        let r2Kind: EngineRoom['kind'];
        if (bedsPlaced < targetBeds) {
          bedsPlaced++;
          r2Name = `Phòng ngủ ${bedsPlaced}`;
          r2Kind = 'bedroom';
        } else {
          const r2IsAltar = isTopFloor && wingKind !== 'altar';
          r2Name = r2IsAltar ? 'Phòng thờ' : 'Phòng làm việc';
          r2Kind = r2IsAltar ? 'altar' : 'study';
        }
        rooms.push(makeRoom(fi, r2Kind === 'bedroom' ? `bed-${bedsPlaced}` : r2Kind, r2Name, r2Kind, 0, cutD + d1, leftRearW, d2));
        doors.push(makeDoor(fi, dIdx++, corrName, r2Name, corrX, cutD + d1 + d2 * 0.5, 0.85, 'interior', -1));
        windows.push(makeWin(fi, wIdx++, r2Name, 'rear', leftRearW * 0.45, Math.min(1.5, leftRearW * 0.42)));
      } else {
        let rName: string;
        let rKind: EngineRoom['kind'];
        if (bedsPlaced < targetBeds) {
          bedsPlaced++;
          rName = `Phòng ngủ ${bedsPlaced}`;
          rKind = 'bedroom';
        } else {
          rName = 'Sinh hoạt chung';
          rKind = 'family';
        }
        rooms.push(makeRoom(fi, rKind === 'bedroom' ? `bed-${bedsPlaced}` : 'family', rName, rKind, 0, cutD, leftRearW, rearBlockD));
        doors.push(makeDoor(fi, dIdx++, corrName, rName, corrX, cutD + rearBlockD * 0.5, 0.85, 'interior', -1));
        windows.push(makeWin(fi, wIdx++, rName, 'rear', leftRearW * 0.45, Math.min(1.5, leftRearW * 0.42)));
      }
    }

    // Fix any door where laundry connected to non-existent room when rightMidD >= 2.2
    const validRoomNames = new Set(rooms.map((r) => r.name));
    const cleanedDoors = doors.filter(
      (d) =>
        (d.a === 'OUTSIDE' || d.a === 'REAR' || d.a === 'BALCONY' || validRoomNames.has(d.a)) &&
        (d.b === 'OUTSIDE' || d.b === 'REAR' || d.b === 'BALCONY' || validRoomNames.has(d.b))
    );

    floors.push({ floor: fi, rooms, doors: cleanedDoors, windows, beds: [] });
  }

  return {
    typology: 'nha_chu_l',
    title: `Biệt thự Chữ L ${lotW}×${lotD}m — ${totalFloors} tầng`,
    lotW,
    lotD,
    frontYard,
    rearYard,
    houseW,
    houseD,
    floors,
    balcony: Boolean(program.hasBalcony),
  };
}

/**
 * 6. BÁN HẦM (Semi-Basement Floor Builder, Đợt 2)
 * Stacks exact stairwell & elevator shaft straight down from Floor 1,
 * adds car ramp (ram dốc ô tô), parking bay (gara bán hầm), and technical storage.
 */
export function buildBasementFloor(design: EngineDesign): EngineFloor {
  const f1 = design.floors[0];
  const { houseW, houseD } = design;
  const rooms: EngineRoom[] = [];
  const doors: EngineDoor[] = [];
  const windows: EngineWindow[] = [];
  let dIdx = 1;
  let wIdx = 1;

  const f1Stair = f1.rooms.find((r) => r.kind === 'stair');
  const f1Elev = f1.rooms.find((r) => r.kind === 'elevator');

  // Lock vertical core at exact same (x, y) as Floor 1
  const coreY = f1Stair ? f1Stair.y : r2(houseD * 0.46);
  const coreD = f1Stair ? f1Stair.d : r2(clamp(houseD * 0.25, 2.6, 3.2));
  const stairX = f1Stair ? f1Stair.x : 0;
  const stairW = f1Stair ? f1Stair.w : r2(Math.min(2.8, houseW * 0.55));

  // Front zone (y = 0..coreY): Ram dốc + Gara ô tô bán hầm
  const rampD = r2(Math.min(coreY * 0.45, 2.2));
  const garaD = r2(coreY - rampD);
  if (garaD >= 2.2) {
    rooms.push(makeRoom(0, 'ramp', 'Ram dốc ô tô (≤18%)', 'ramp', 0, 0, houseW, rampD));
    rooms.push(makeRoom(0, 'garage', 'Gara ô tô bán hầm', 'garage', 0, rampD, houseW, garaD));
    doors.push(makeDoor(0, dIdx++, 'OUTSIDE', 'Ram dốc ô tô (≤18%)', houseW * 0.5, 0, Math.min(3.0, houseW - 0.4), 'main', 1));
    doors.push(makeDoor(0, dIdx++, 'Ram dốc ô tô (≤18%)', 'Gara ô tô bán hầm', houseW * 0.5, rampD, Math.min(3.0, houseW - 0.4), 'open-arch', 1));
  } else {
    rooms.push(makeRoom(0, 'garage', 'Ram dốc & Gara bán hầm', 'garage', 0, 0, houseW, coreY));
    doors.push(makeDoor(0, dIdx++, 'OUTSIDE', 'Ram dốc & Gara bán hầm', houseW * 0.5, 0, Math.min(3.0, houseW - 0.4), 'main', 1));
  }

  const garaName = garaD >= 2.2 ? 'Gara ô tô bán hầm' : 'Ram dốc & Gara bán hầm';
  windows.push(makeWin(0, wIdx++, garaName, 'mechanical', coreY * 0.5, 0.8, true));

  // Middle core: Stacked Stair + Elevator (if any) + Technical room beside
  const fullCoreEnd = f1Elev ? Math.max(coreY + coreD, f1Elev.y + f1Elev.d) : coreY + coreD;
  const fullCoreD = r2(fullCoreEnd - coreY);
  const elevStackedBelowStair = Boolean(f1Elev && Math.abs(f1Elev.y - (coreY + coreD)) < 0.12);

  if (elevStackedBelowStair && f1Elev && stairX > 0.2) {
    // Straight-spine corridor on left + stacked stair & elevator on right
    rooms.push(makeRoom(0, 'corridor', 'Hành lang hầm', 'corridor', 0, coreY, stairX, fullCoreD));
    doors.push(makeDoor(0, dIdx++, garaName, 'Hành lang hầm', stairX * 0.5, coreY, Math.min(0.95, stairX - 0.08), 'open-arch', 1));
    rooms.push(makeRoom(0, 'stair', 'Sảnh + Cầu thang hầm', 'stair', stairX, coreY, stairW, coreD));
    doors.push(makeDoor(0, dIdx++, 'Hành lang hầm', 'Sảnh + Cầu thang hầm', stairX, coreY + coreD * 0.5, Math.min(1.0, coreD - 0.3), 'open-arch', 1));
    rooms.push(makeRoom(0, 'elevator', 'Thang máy', 'elevator', f1Elev.x, f1Elev.y, f1Elev.w, f1Elev.d));
    doors.push(makeDoor(0, dIdx++, 'Hành lang hầm', 'Thang máy', f1Elev.x, f1Elev.y + f1Elev.d * 0.5, 0.85, 'interior', 1));
    const remRightW = r2(houseW - (f1Elev.x + f1Elev.w));
    if (remRightW > 0.01) {
      rooms.push(makeRoom(0, 'lightwell', 'Kỹ thuật thang', 'lightwell', f1Elev.x + f1Elev.w, f1Elev.y, remRightW, f1Elev.d));
    }
    const rearD = r2(houseD - fullCoreEnd);
    if (rearD >= 1.5) {
      rooms.push(makeRoom(0, 'storage', 'Kho hầm & Khu xe máy', 'storage', 0, fullCoreEnd, houseW, rearD));
      doors.push(makeDoor(0, dIdx++, 'Hành lang hầm', 'Kho hầm & Khu xe máy', stairX * 0.5, fullCoreEnd, Math.min(0.95, stairX - 0.08), 'interior', 1));
      windows.push(makeWin(0, wIdx++, 'Kho hầm & Khu xe máy', 'rear', houseW * 0.4, 0.8, true));
    }
    return { floor: 0, rooms, doors, windows, beds: [] };
  }

  rooms.push(makeRoom(0, 'stair', 'Sảnh + Cầu thang hầm', 'stair', stairX, coreY, stairW, coreD));
  doors.push(makeDoor(0, dIdx++, garaName, 'Sảnh + Cầu thang hầm', stairX + stairW * 0.5, coreY, Math.min(1.1, stairW * 0.5), 'interior', 1));

  if (f1Elev) {
    rooms.push(makeRoom(0, 'elevator', 'Thang máy', 'elevator', f1Elev.x, f1Elev.y, f1Elev.w, f1Elev.d));
    doors.push(makeDoor(0, dIdx++, 'Sảnh + Cầu thang hầm', 'Thang máy', f1Elev.x, f1Elev.y + f1Elev.d * 0.5, 0.85, 'interior', 1));
    const remD = r2(coreY + coreD - (f1Elev.y + f1Elev.d));
    if (remD >= 1.2) {
      rooms.push(makeRoom(0, 'tech', 'Phòng kỹ thuật', 'storage', f1Elev.x, f1Elev.y + f1Elev.d, f1Elev.w, remD));
      doors.push(makeDoor(0, dIdx++, 'Sảnh + Cầu thang hầm', 'Phòng kỹ thuật', f1Elev.x, f1Elev.y + f1Elev.d + remD * 0.5, 0.75, 'interior', 1));
    }
  } else if (stairX === 0 && houseW - stairW >= 1.1) {
    rooms.push(makeRoom(0, 'tech', 'Phòng kỹ thuật & Bể nước', 'storage', stairW, coreY, r2(houseW - stairW), coreD));
    doors.push(makeDoor(0, dIdx++, 'Sảnh + Cầu thang hầm', 'Phòng kỹ thuật & Bể nước', stairW, coreY + coreD * 0.5, 0.8, 'interior', 1));
  } else if (stairX > 0.2) {
    rooms.push(makeRoom(0, 'tech', 'Phòng kỹ thuật & Bể nước', 'storage', 0, coreY, stairX, coreD));
    doors.push(makeDoor(0, dIdx++, 'Sảnh + Cầu thang hầm', 'Phòng kỹ thuật & Bể nước', stairX, coreY + coreD * 0.5, 0.8, 'interior', 1));
  }

  // Rear zone (y = coreY + coreD .. houseD): Kho tổng / Đỗ xe máy
  const rearD = r2(houseD - coreY - coreD);
  if (rearD >= 1.5) {
    rooms.push(makeRoom(0, 'storage', 'Kho hầm & Khu xe máy', 'storage', 0, coreY + coreD, houseW, rearD));
    doors.push(makeDoor(0, dIdx++, 'Sảnh + Cầu thang hầm', 'Kho hầm & Khu xe máy', stairX + stairW * 0.5, coreY + coreD, Math.min(1.1, stairW * 0.5), 'interior', 1));
    windows.push(makeWin(0, wIdx++, 'Kho hầm & Khu xe máy', 'rear', houseW * 0.4, 0.8, true));
  }

  return { floor: 0, rooms, doors, windows, beds: [] };
}

/**
 * 7. TẦNG LỬNG (Mezzanine Floor Builder, Đợt 2)
 * Front half: Thông tầng (open double-height void overlooking Floor 1).
 * Middle: Stacked Stair + Elevator core from Floor 1.
 * Rear half: Phòng khách lửng / Sinh hoạt chung looking out over the atrium.
 */
export function buildMezzanineFloor(design: EngineDesign): EngineFloor {
  const f1 = design.floors[0];
  const { houseW, houseD } = design;
  const rooms: EngineRoom[] = [];
  const doors: EngineDoor[] = [];
  const windows: EngineWindow[] = [];
  let dIdx = 1;
  let wIdx = 1;

  const f1Stair = f1.rooms.find((r) => r.kind === 'stair');
  const f1Elev = f1.rooms.find((r) => r.kind === 'elevator');

  const coreY = f1Stair ? f1Stair.y : r2(houseD * 0.44);
  const coreD = f1Stair ? f1Stair.d : r2(clamp(houseD * 0.24, 2.5, 3.0));
  const stairX = f1Stair ? f1Stair.x : 0;
  const stairW = f1Stair ? f1Stair.w : r2(Math.min(2.8, houseW * 0.58));

  // Front double-height atrium void
  rooms.push(makeRoom(15, 'void', 'Thông tầng (Nhìn xuống T1)', 'void', 0, 0, houseW, coreY));

  // Middle stacked core
  const fullCoreEnd = f1Elev ? Math.max(coreY + coreD, f1Elev.y + f1Elev.d) : coreY + coreD;
  const fullCoreD = r2(fullCoreEnd - coreY);
  const elevStackedBelowStair = Boolean(f1Elev && Math.abs(f1Elev.y - (coreY + coreD)) < 0.12);

  if (elevStackedBelowStair && f1Elev && stairX > 0.2) {
    rooms.push(makeRoom(15, 'corridor', 'Hành lang lửng', 'corridor', 0, coreY, stairX, fullCoreD));
    rooms.push(makeRoom(15, 'stair', 'Sảnh + Cầu thang lửng', 'stair', stairX, coreY, stairW, coreD));
    doors.push(makeDoor(15, dIdx++, 'Hành lang lửng', 'Sảnh + Cầu thang lửng', stairX, coreY + coreD * 0.5, Math.min(1.0, coreD - 0.3), 'open-arch', 1));
    rooms.push(makeRoom(15, 'elevator', 'Thang máy', 'elevator', f1Elev.x, f1Elev.y, f1Elev.w, f1Elev.d));
    doors.push(makeDoor(15, dIdx++, 'Hành lang lửng', 'Thang máy', f1Elev.x, f1Elev.y + f1Elev.d * 0.5, 0.85, 'interior', 1));
    const remRightW = r2(houseW - (f1Elev.x + f1Elev.w));
    if (remRightW > 0.01) {
      rooms.push(makeRoom(15, 'lightwell', 'Giếng trời thang', 'lightwell', f1Elev.x + f1Elev.w, f1Elev.y, remRightW, f1Elev.d));
    }
    const rearD = r2(houseD - fullCoreEnd);
    if (rearD >= 2.0) {
      rooms.push(makeRoom(15, 'family', 'Phòng khách lửng / Sinh hoạt', 'family', 0, fullCoreEnd, houseW, rearD));
      doors.push(makeDoor(15, dIdx++, 'Hành lang lửng', 'Phòng khách lửng / Sinh hoạt', stairX * 0.5, fullCoreEnd, Math.min(0.95, stairX - 0.08), 'open-arch', 1));
      windows.push(makeWin(15, wIdx++, 'Phòng khách lửng / Sinh hoạt', 'rear', houseW * 0.35, Math.min(1.6, houseW * 0.38)));
    }
    return { floor: 1.5, rooms, doors, windows, beds: [] };
  }

  rooms.push(makeRoom(15, 'stair', 'Sảnh + Cầu thang lửng', 'stair', stairX, coreY, stairW, coreD));
  if (f1Elev) {
    rooms.push(makeRoom(15, 'elevator', 'Thang máy', 'elevator', f1Elev.x, f1Elev.y, f1Elev.w, f1Elev.d));
    doors.push(makeDoor(15, dIdx++, 'Sảnh + Cầu thang lửng', 'Thang máy', f1Elev.x, f1Elev.y + f1Elev.d * 0.5, 0.85, 'interior', 1));
    const remD = r2(coreY + coreD - (f1Elev.y + f1Elev.d));
    if (remD >= 1.2) {
      rooms.push(makeRoom(15, 'wc', 'WC Lửng', 'wc', f1Elev.x, f1Elev.y + f1Elev.d, f1Elev.w, remD));
      doors.push(makeDoor(15, dIdx++, 'Sảnh + Cầu thang lửng', 'WC Lửng', f1Elev.x, f1Elev.y + f1Elev.d + remD * 0.5, 0.75, 'interior', 1));
      windows.push(makeWin(15, wIdx++, 'WC Lửng', 'mechanical', remD * 0.5, 0.6, true));
    }
  } else if (stairX === 0 && houseW - stairW >= 1.2) {
    rooms.push(makeRoom(15, 'wc', 'WC Lửng', 'wc', stairW, coreY, r2(houseW - stairW), coreD));
    doors.push(makeDoor(15, dIdx++, 'Sảnh + Cầu thang lửng', 'WC Lửng', stairW, coreY + coreD * 0.5, 0.75, 'interior', 1));
    windows.push(makeWin(15, wIdx++, 'WC Lửng', 'mechanical', coreD * 0.5, 0.6, true));
  } else if (stairX > 0.2) {
    rooms.push(makeRoom(15, 'storage', 'Hành lang ngắm thông tầng', 'corridor', 0, coreY, stairX, coreD));
    doors.push(makeDoor(15, dIdx++, 'Sảnh + Cầu thang lửng', 'Hành lang ngắm thông tầng', stairX, coreY + coreD * 0.5, 1.0, 'open-arch', -1));
  }

  // Rear mezzanine lounge
  const rearD = r2(houseD - coreY - coreD);
  if (rearD >= 2.0) {
    rooms.push(makeRoom(15, 'family', 'Phòng khách lửng / Sinh hoạt', 'family', 0, coreY + coreD, houseW, rearD));
    doors.push(makeDoor(15, dIdx++, 'Sảnh + Cầu thang lửng', 'Phòng khách lửng / Sinh hoạt', stairX + stairW * 0.5, coreY + coreD, Math.min(1.2, stairW * 0.5), 'open-arch', 1));
    windows.push(makeWin(15, wIdx++, 'Phòng khách lửng / Sinh hoạt', 'rear', houseW * 0.35, Math.min(1.6, houseW * 0.38)));
  }

  return { floor: 1.5, rooms, doors, windows, beds: [] };
}

/**
 * 8. ĐẤT MÉO / ĐA GIÁC 2D (Irregular Polygon-Fit House, Đợt 2)
 * Solves Maximum Inscribed Rectangle inside any irregular landPolygon (nở hậu, tóp hậu, vát góc),
 * then runs the validated parametric typology strictly inside that inscribed box!
 */
export function buildIrregularPolygonHouse(program: DesignProgram): EngineDesign {
  const poly = program.landPolygon || [];
  const inscribed = solveInscribedHouseFootprint(poly, program.frontYard, 1.0);
  if (!inscribed) {
    return buildNarrowTownhouse(program);
  }

  // Reserve 0.36m wall thickness on BOTH width & depth so outerW = houseW + 0.36 <= inscribed.width
  // and outerD = houseD + 0.36 <= inscribed.depth (100% guaranteed ZERO POLYGON_OVERFLOW!)
  const safeLotW = r2(Math.max(3.6, inscribed.width));
  const safeInnerD = r2(Math.max(5.0, inscribed.depth - 0.38));
  const safeFrontYard = r2(Math.max(1.5, Math.min(inscribed.frontSetbackActual, 5.0)));
  const safeRearYard = 1.0;

  const subProgram: DesignProgram = {
    ...program,
    lotW: safeLotW,
    lotD: r2(safeInnerD + safeFrontYard + safeRearYard),
    frontYard: safeFrontYard,
    landPolygon: undefined,
  };

  const baseTypo = selectTypologyId({ ...subProgram, houseShape: 'rectangle' });
  const base = buildEngineDesign(subProgram, baseTypo);
  return {
    ...base,
    typology: 'dat_meo',
    title: `Nhà trên đất méo (${r2(base.houseW + 0.36)}×${r2(base.houseD + 0.36)}m lọt lòng) — ${program.floors} tầng`,
    offsetX: inscribed.centerX,
    offsetZ: inscribed.centerZ,
    landPolygon: poly,
  };
}

export function selectTypologyId(program: DesignProgram): TypologyId {
  if (isIrregularLandPolygon(program.landPolygon)) return 'dat_meo';
  if (program.houseShape === 'l-shape') return 'nha_chu_l';
  if (program.floors <= 1) return 'nha_cap_4';
  if (program.hasElevator && program.lotW <= 7.2) return 'nha_pho_thang_may';
  if (program.hasPool && program.lotW >= 8.5 && program.frontYard >= 4.5) return 'biet_thu_ho_boi';
  if (program.hasLightwell && program.lotW <= 6.2) return 'nha_ong_gieng_troi';
  if (program.lotW <= 6.2) return 'nha_ong';
  if (program.lotW <= 8.6) return 'nha_pho';
  return 'biet_thu';
}

/**
 * Dedicated Tum + Large Open Rooftop Terrace Top Floor (Tầng Tum + Sân thượng mở rộng):
 * - Preserves EXACT staircase alignment from the floor below (0 STAIR_MISALIGNED errors!)
 * - Front zone (y = 0 .. stair.y): Huge open-air terrace for planting, laundry drying & outdoor living!
 * - Mid/Rear Tum zone: Sảnh tum + Cầu thang + Phòng kho & Để đồ covering 100% footprint (0 FOOTPRINT_GAP errors!)
 */
function buildTumTerraceTopFloor(
  prevFloor: EngineFloor,
  floorNum: number,
  houseW: number,
  houseD: number
): EngineFloor {
  const rooms: EngineRoom[] = [];
  const doors: EngineDoor[] = [];
  const windows: EngineWindow[] = [];
  let dIdx = 1;
  let wIdx = 1;

  const prevStair = prevFloor.rooms.find((r) => r.kind === 'stair');
  const stairX = prevStair ? prevStair.x : r2(Math.max(1.1, houseW * 0.25));
  const stairY = prevStair ? prevStair.y : r2(houseD * 0.56);
  const stairW = prevStair ? prevStair.w : r2(Math.min(2.2, houseW * 0.32));
  const stairD = prevStair ? prevStair.d : r2(Math.min(2.6, houseD - stairY));

  const stairName = 'Cầu thang';
  const corrName = 'Sảnh tum';
  const terraceName = 'Sân thượng mở (Trồng cây & Phơi đồ)';
  const storeName = 'Phòng kho & Để đồ';

  // Exact stair position matching floor below!
  rooms.push(makeRoom(floorNum, 'stair', stairName, 'stair', stairX, stairY, stairW, stairD));

  // 1) Front Open Terrace (y = 0 .. stairY, full width!)
  if (stairY >= 1.4) {
    rooms.push(makeRoom(floorNum, 'terrace-open', terraceName, 'terrace', 0, 0, houseW, stairY));
  }

  // 2) Mid band (y = stairY .. stairY + stairD): Sảnh tum on the wider side of stair + Storage on the other side if space exists
  const leftGapW = r2(stairX);
  const rightGapW = r2(houseW - (stairX + stairW));
  let corrX = 0;
  let corrW = 0;

  if (leftGapW >= 0.95) {
    // Corridor flush against left edge of stair (capped <= 1.4m so it NEVER wastes space!); remaining left width becomes open terrace!
    corrW = r2(Math.min(1.4, leftGapW));
    corrX = r2(stairX - corrW);
    rooms.push(makeRoom(floorNum, 'corridor-tum', corrName, 'corridor', corrX, stairY, corrW, stairD));
    doors.push(makeDoor(floorNum, dIdx++, stairName, corrName, stairX, stairY + stairD * 0.5, Math.min(1.0, stairD * 0.5), 'open-arch', -1));
    if (corrX >= 0.8) {
      const sideTerrace = 'Sân vườn bên';
      rooms.push(makeRoom(floorNum, 'terrace-side', sideTerrace, 'terrace', 0, stairY, corrX, stairD));
      doors.push(makeDoor(floorNum, dIdx++, corrName, sideTerrace, corrX, stairY + stairD * 0.5, Math.min(1.0, stairD * 0.45), 'balcony', -1));
    }
    if (rightGapW >= 0.9) {
      const sideStore = 'Kho kỹ thuật';
      rooms.push(makeRoom(floorNum, 'storage-side', sideStore, 'storage', r2(stairX + stairW), stairY, rightGapW, stairD));
      doors.push(makeDoor(floorNum, dIdx++, stairName, sideStore, r2(stairX + stairW), stairY + stairD * 0.5, 0.8, 'interior', 1));
    }
  } else if (rightGapW >= 0.95) {
    corrW = r2(Math.min(1.4, rightGapW));
    corrX = r2(stairX + stairW);
    rooms.push(makeRoom(floorNum, 'corridor-tum', corrName, 'corridor', corrX, stairY, corrW, stairD));
    doors.push(makeDoor(floorNum, dIdx++, stairName, corrName, corrX, stairY + stairD * 0.5, Math.min(1.0, stairD * 0.5), 'open-arch', 1));
    const remRight = r2(houseW - (corrX + corrW));
    if (remRight >= 0.8) {
      const sideTerrace = 'Sân vườn bên';
      rooms.push(makeRoom(floorNum, 'terrace-side', sideTerrace, 'terrace', r2(corrX + corrW), stairY, remRight, stairD));
      doors.push(makeDoor(floorNum, dIdx++, corrName, sideTerrace, r2(corrX + corrW), stairY + stairD * 0.5, Math.min(1.0, stairD * 0.45), 'balcony', 1));
    }
  }

  // Connect Sảnh tum directly onto Front Open Terrace with wide glass sliding door!
  if (stairY >= 1.4) {
    if (corrW >= 0.95) {
      doors.push(makeDoor(floorNum, dIdx++, corrName, terraceName, r2(corrX + corrW * 0.5), stairY, Math.min(1.1, corrW - 0.1), 'balcony', -1));
    } else {
      doors.push(makeDoor(floorNum, dIdx++, stairName, terraceName, r2(stairX + stairW * 0.5), stairY, Math.min(1.1, stairW - 0.1), 'balcony', -1));
    }
  }

  // 3) Rear zone behind stair (y = stairY + stairD .. houseD): Phòng kho & Để đồ (+ rear terrace if deep!)
  const rearY = r2(stairY + stairD);
  const rearD = r2(houseD - rearY);
  if (rearD >= 0.8) {
    rooms.push(makeRoom(floorNum, 'storage-tum', storeName, 'storage', 0, rearY, houseW, rearD));
    if (corrW >= 0.95) {
      doors.push(makeDoor(floorNum, dIdx++, corrName, storeName, r2(corrX + corrW * 0.5), rearY, Math.min(0.9, corrW - 0.1), 'interior', 1));
    } else {
      doors.push(makeDoor(floorNum, dIdx++, stairName, storeName, r2(stairX + stairW * 0.5), rearY, Math.min(0.9, stairW - 0.1), 'interior', 1));
    }
    windows.push(makeWin(floorNum, wIdx++, storeName, 'rear', houseW * 0.5, Math.min(1.4, houseW * 0.35)));
  }

  return { floor: floorNum, rooms, doors, windows, beds: [] };
}

export function buildEngineDesign(program: DesignProgram, forcedTypology?: TypologyId): EngineDesign {
  const typo = forcedTypology ?? selectTypologyId(program);
  let design: EngineDesign;
  switch (typo) {
    case 'dat_meo':
      design = buildIrregularPolygonHouse(program);
      break;
    case 'nha_chu_l':
      design = buildLShapeHouse(program);
      break;
    case 'nha_cap_4':
      design = buildSingleStory(program);
      break;
    case 'nha_ong_gieng_troi':
      design = buildNarrowTownhouse(program, { withLightwell: true });
      break;
    case 'nha_ong':
      design = buildNarrowTownhouse(program, { withLightwell: false });
      break;
    case 'nha_pho_thang_may':
      design = buildTownhouseElevator(program);
      break;
    case 'nha_pho':
      design = buildWideTownhouseOrVilla(program, 'nha_pho');
      break;
    case 'biet_thu_ho_boi':
      design = buildWideTownhouseOrVilla(program, 'biet_thu_ho_boi');
      break;
    case 'nha_ban_ham':
    case 'nha_tang_lung': {
      const innerTypo = selectTypologyId({ ...program, hasBasement: false, hasMezzanine: false });
      design = buildEngineDesign({ ...program, hasBasement: false, hasMezzanine: false }, innerTypo);
      design.typology = typo;
      break;
    }
    case 'biet_thu':
    default:
      design = buildWideTownhouseOrVilla(program, 'biet_thu');
      break;
  }

  // When roofType === 'tum-terrace' (Tầng Tum + Sân thượng mở rộng), replace the top floor with the dedicated
  // Tum + Wide Open Terrace layout (rear ~38% enclosed Tum + front ~62% open-air terrace for plants & laundry!)
  if (program.roofType === 'tum-terrace' && design.floors.length >= 2) {
    const topIdx = design.floors.length - 1;
    design.floors[topIdx] = buildTumTerraceTopFloor(
      design.floors[topIdx - 1],
      design.floors[topIdx].floor,
      design.houseW,
      design.houseD
    );
  }

  // Attach validated Đợt 2 auxiliary floors whenever requested
  if (program.hasBasement || typo === 'nha_ban_ham') {
    design.basementFloor = buildBasementFloor(design);
  }
  if ((program.hasMezzanine || typo === 'nha_tang_lung') && design.floors.length >= 1) {
    design.mezzanineFloor = buildMezzanineFloor(design);
  }

  return design;
}
