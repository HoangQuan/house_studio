import { HouseStyle, Point2D, RoomType } from '../../types/house';

export type TypologyId =
  | 'nha_ong'
  | 'nha_ong_gieng_troi'
  | 'nha_pho_thang_may'
  | 'nha_pho'
  | 'biet_thu'
  | 'nha_cap_4'
  | 'biet_thu_ho_boi'
  | 'nha_chu_l'
  | 'nha_ban_ham'
  | 'nha_tang_lung'
  | 'dat_meo';

export type FeatureCode =
  | 'phong_tho'
  | 'ho_boi'
  | 'thang_may'
  | 'tang_lung'
  | 'ban_ham'
  | 'san_phoi'
  | 'gara'
  | 'ban_cong'
  | 'chu_l'
  | 'san_vuon'
  | 'phong_lam_viec'
  | 'gieng_troi';

export type EngineRoomKind =
  | 'living'
  | 'kitchen'
  | 'dining'
  | 'bedroom'
  | 'wc'
  | 'stair'
  | 'elevator'
  | 'corridor'
  | 'family'
  | 'study'
  | 'altar'
  | 'terrace'
  | 'laundry'
  | 'storage'
  | 'lightwell'
  | 'courtyard'
  | 'garage'
  | 'ramp'
  | 'void';

export interface EngineRoom {
  id: string;
  name: string;
  kind: EngineRoomKind;
  /** X from inner left wall (meters) */
  x: number;
  /** Y from inner front wall toward rear wall (meters; 0 = front, houseD = rear) */
  y: number;
  /** Width along X (meters) */
  w: number;
  /** Depth along Y (meters) */
  d: number;
}

export interface EngineDoor {
  id: string;
  /** Room name or 'OUTSIDE' | 'REAR' | 'BALCONY' */
  a: string;
  /** Room name or 'OUTSIDE' | 'REAR' | 'BALCONY' */
  b: string;
  /** Center X on shared boundary (meters, engine coords) */
  x: number;
  /** Center Y on shared boundary (meters, engine coords) */
  y: number;
  /** Clear opening width (meters) */
  width: number;
  kind: 'main' | 'interior' | 'open-arch' | 'balcony' | 'rear';
  swingDir?: 1 | -1;
}

export interface EngineWindow {
  id: string;
  room: string;
  side: 'front' | 'rear' | 'left' | 'right' | 'mechanical';
  /** Offset along wall from room's local start corner (meters) */
  offset: number;
  width: number;
  vent?: boolean;
}

export interface EngineBed {
  room: string;
  x: number;
  y: number;
  w: number;
  d: number;
}

export interface EngineFloor {
  floor: number;
  rooms: EngineRoom[];
  doors: EngineDoor[];
  windows: EngineWindow[];
  beds: EngineBed[];
}

export interface YardRect {
  x: number;
  y: number;
  w: number;
  d: number;
}

export interface EngineDesign {
  typology: TypologyId;
  title: string;
  lotW: number;
  lotD: number;
  frontYard: number;
  rearYard: number;
  /** Inner building width (meters) */
  houseW: number;
  /** Inner building depth (meters) */
  houseD: number;
  /** Optional world X/Z center offset (used by irregular polygon solver to stay 100% inside slanted boundaries) */
  offsetX?: number;
  offsetZ?: number;
  /** Optional irregular land polygon for boundary validation */
  landPolygon?: Point2D[];
  floors: EngineFloor[];
  /** Optional validated Semi-Basement floor (Đợt 2) */
  basementFloor?: EngineFloor;
  /** Optional validated Mezzanine floor with double-height void (Đợt 2) */
  mezzanineFloor?: EngineFloor;
  balcony: boolean;
  pool?: YardRect;
  carZone?: YardRect;
}

export interface ValidationIssue {
  floor?: number;
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ValidationReport {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface DesignProgram {
  lotW: number;
  lotD: number;
  frontYard: number;
  rearYard?: number;
  floors: number;
  bedrooms: number;
  bathrooms: number;
  features: FeatureCode[];
  style?: HouseStyle;
  hasElevator?: boolean;
  hasBalcony?: boolean;
  hasPool?: boolean;
  hasGarage?: boolean;
  hasLightwell?: boolean;
  hasAltar?: boolean;
  hasBasement?: boolean;
  hasMezzanine?: boolean;
  altarFloor?: number;
  roofType?: 'flat' | 'japanese' | 'thai' | 'half-terrace' | 'tum-terrace';
  houseShape?: 'rectangle' | 'l-shape';
  landPolygon?: Point2D[];
  sideWindowCount?: number;
  hallwayWidth?: number;
  wcWidth?: number;
}

export interface RouteDecision {
  status: 'GENERATE' | 'GENERATE_WITH_ADJUSTMENTS' | 'NEEDS_CHOICE';
  typology?: TypologyId;
  program: DesignProgram;
  adjustments: string[];
  warnings: string[];
  validatorReport?: ValidationReport;
}

export function engineKindToRoomType(kind: EngineRoomKind): RoomType {
  switch (kind) {
    case 'living':
      return 'living';
    case 'kitchen':
    case 'dining':
      return 'kitchen';
    case 'bedroom':
      return 'bedroom';
    case 'wc':
      return 'bathroom';
    case 'altar':
      return 'altar';
    case 'study':
      return 'study';
    case 'family':
      return 'entertainment';
    case 'terrace':
      return 'balcony';
    case 'laundry':
      return 'laundry';
    case 'storage':
      return 'storage';
    case 'lightwell':
    case 'void':
      return 'skylight';
    case 'garage':
    case 'ramp':
      return 'garage-room';
    case 'courtyard':
      return 'balcony';
    case 'corridor':
      return 'hallway';
    default:
      return 'storage';
  }
}
