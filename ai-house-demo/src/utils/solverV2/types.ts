/**
 * Canonical Version-2 Domain Model (Integer Millimeter Coordinates — Section 5.2).
 *
 * CRITICAL INVARIANT:
 * Derived quantities (floorAreaM2, deadAreaPct, mainRoomEfficiencyPct, wedgeUsePct, estimatedCost)
 * are NEVER stored as primary fields here — they are ALWAYS derived by `derive.ts` from `Cell.polygon`.
 */

export type PointMm = { x: number; y: number }; // integer millimeters (1m = 1000mm)
export type PolygonMm = PointMm[];

export type LotSource = 'drawn' | 'certificate-image' | 'manual-dimensions' | 'preset';
export type PlotMorphology = 'rectangular' | 'wider-back' | 'narrower-back' | 'l-shape' | 'skewed';
export type StrategyId = 'max-usable' | 'daylight-open' | 'economical-box';

export interface LotModel {
  version: 2;
  lotPolygon: PolygonMm;
  frontEdgeIndex: number;
  northAngleDeg?: number;
  setbacksMm: { front: number; rear: number; left: number; right: number };
  source: LotSource;
  confirmedByUser: boolean;
}

export type RequiredRoomType =
  | 'living'
  | 'kitchen'
  | 'bedroom'
  | 'wc'
  | 'worship'
  | 'drying'
  | 'balcony'
  | 'storage'
  | 'other';

export type ForbiddenFeature = 'garage' | 'tum' | 'pool' | 'elevator';

export interface RequiredRoomSpec {
  id: string;
  type: RequiredRoomType;
  label: string;
  floor?: number;
  minAreaM2: number;
  targetAreaM2: number;
  maxAreaM2: number;
  minWidthM: number;
  needsWindow: boolean;
  adjacency: string[];
  forbiddenAdjacency: string[];
}

export interface RoomProgram {
  floors: number;
  requiredRooms: RequiredRoomSpec[];
  forbiddenFeatures: ForbiddenFeature[];
  preferences: Record<string, number>;
}

export type CellKind =
  | 'room'
  | 'corridor'
  | 'stair'
  | 'wc'
  | 'storage'
  | 'cabinet'
  | 'wall'
  | 'lightwell'
  | 'balcony'
  | 'drying'
  | 'yard'
  | 'unassigned';

export interface Cell {
  id: string;
  floor: number;
  kind: CellKind;
  roomType?: RequiredRoomType;
  roomId?: string;
  label: string;
  polygon: PolygonMm;
  enclosed: boolean;
  isWedge?: boolean;
  maxDepthMm?: number; // for shallow cabinets (<= 600mm)
  usableRectMm?: { widthMm: number; depthMm: number }; // guaranteed interior furniture-fit rect
  accessCellIds: string[];
}

export interface Opening {
  id: string;
  floor: number;
  type: 'door' | 'window' | 'open-passage';
  fromCellId: string;
  toCellId: string | 'outside';
  segment: [PointMm, PointMm];
  widthMm: number;
  swingPolygon?: PolygonMm;
}

export interface FurnitureFootprint {
  id: string;
  floor: number;
  cellId: string;
  label: string;
  footprint: PolygonMm;
  clearance: PolygonMm;
}

export interface FloorPlanModel {
  version: 2;
  modelVersion: number;
  solverVersion: string;
  validatorVersion: string;
  lot: LotModel;
  buildableEnvelope: PolygonMm;
  cells: Cell[];
  openings: Opening[];
  furniture: FurnitureFootprint[];
  activeFeatures: ForbiddenFeature[];
  morphology?: PlotMorphology;
  strategy?: StrategyId;
  axisAngleDeg?: number;
  topologyTag?: string;
  isFallbackMode?: boolean;
  infeasibleReason?: string;
}

export interface ValidationIssueV2 {
  code: string;
  severity: 'error' | 'warning';
  floor?: number;
  cellId?: string;
  message: string;
}

export interface ValidationReportV2 {
  valid: boolean; // true ONLY when errors.length === 0
  canSave: boolean;
  validatorVersion: string;
  errors: ValidationIssueV2[];
  warnings: ValidationIssueV2[];
}

export interface MetricWithRatio {
  pct: number;
  numeratorM2: number;
  denominatorM2: number;
  formula: string;
}

export interface FloorDerivedSummary {
  floor: number;
  shellAreaM2: number;
  enclosedFloorAreaM2: number;
  openFloorAreaM2: number;
  mainRoomsAreaM2: number;
  auxAreaM2: number;
  cabinetAreaM2: number;
  storageAreaM2: number;
  wallAreaM2: number;
  deadAreaM2: number;
  sumCellsAreaM2: number;
  partitionDriftPct: number;
}

export interface CostLineV2 {
  id: string;
  label: string;
  quantity: number;
  unit: string;
  unitPriceVND: number;
  subtotalVND: number;
}

export interface DerivedHouseMetrics {
  lotAreaM2: number;
  buildableAreaM2: number;
  totalEnclosedAreaM2: number;
  totalOpenAreaM2: number;
  floors: FloorDerivedSummary[];
  landUtilization: MetricWithRatio;
  wedgeUtilization: MetricWithRatio;
  deadAreaRatio: MetricWithRatio;
  mainRoomEfficiency: MetricWithRatio;
  auxRatio: MetricWithRatio;
  costLines: CostLineV2[];
  totalCostVND: number;
  costSumDriftPct: number;
}
