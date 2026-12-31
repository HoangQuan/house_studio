export type HouseStyle = 'modern' | 'japanese' | 'neoclassical' | 'tropical';
export type BuiltinFacadeStyle =
  | 'modern-box'
  | 'tropical-curved'
  | 'arch-classic'
  | 'breeze-block'
  | 'neoclassical-columns'
  | 'indochine-louvers'
  | 'cantilever-box'
  | 'full-glass-luxury'
  | 'japanese-timber'
  | 'green-terrace';
export type FacadeStyle = BuiltinFacadeStyle | (string & {});
export type StudioBackdrop = 'studio' | 'garden';
export type RoofType = 'flat' | 'japanese' | 'thai' | 'half-terrace' | 'tum-terrace';
export type TumStyle = 'rear-open' | 'open-stairbox' | 'pergola-garden' | 'japanese-tum' | 'center-split' | 'corner-l' | 'wooden-stilt-tum' | 'wooden-tea-pavilion' | (string & {});
export type LightingMode = 'day' | 'sunset' | 'night';
export type PaintZone = 'mainWall' | 'accentWall' | 'trim' | 'roof' | 'gate';
export type PaintBrand = 'Dulux' | 'Jotun' | 'Nippon';

export interface PaintSwatch {
  id: string;
  brand: PaintBrand;
  code: string;
  name: string;
  hex: string;
  tone: 'warm' | 'cool' | 'neutral' | 'dark';
}

export interface PaintConfig {
  mainWall: PaintSwatch;
  accentWall: PaintSwatch;
  trim: PaintSwatch;
  roof: PaintSwatch;
  gate: PaintSwatch;
}

export type CameraViewMode = 'exterior' | 'cutaway' | 'inside';
export type RoomType =
  | 'living'
  | 'kitchen'
  | 'bedroom'
  | 'bathroom'
  | 'altar'
  | 'study'
  | 'gym'
  | 'storage'
  | 'laundry'
  | 'balcony'
  | 'dressing'
  | 'entertainment'
  | 'kids'
  | 'garage-room'
  | 'skylight'
  | 'tea-room'
  | 'hallway'
  | 'pool'
  | 'wooden-pavilion';

export interface ExplicitRoomSpec {
  id: string;
  type: RoomType;
  label: string;
  weight?: number; // relative size weight (0.5 - 2.2, default 1)
  /** Optional parent bedroom ID when this WC is an en-suite bathroom carved directly inside/beside that bedroom. */
  ensuiteParentId?: string;
  /** Optional side of the parent bedroom where the en-suite WC is carved ('left' | 'right' | 'back' | 'front'). */
  ensuiteSide?: 'left' | 'right' | 'back' | 'front';
}

export type RoomAction =
  | { action: 'add'; floor: number; type: RoomType; label: string; weight?: number; ensuiteParentMatch?: string }
  | { action: 'remove'; floor?: number; labelMatch: string }
  | { action: 'resize'; floor?: number; labelMatch: string; weight: number }
  | { action: 'rename'; floor?: number; labelMatch: string; newLabel: string; newType?: RoomType }
  | { action: 'swap'; floor?: number; labelA: string; labelB: string }
  | { action: 'attach_ensuite'; floor?: number; wcMatch: string; parentMatch: string }
  | { action: 'set_floor_rooms'; floor: number; rooms: Array<{ type: RoomType; label: string; weight?: number; ensuiteParentMatch?: string }> };
export type FloorTileType = 'ceramic-cream' | 'marble-white' | 'marble-grey' | 'terrazzo' | 'wood-oak';
export type CeilingStyle =
  | 'flat-gypsum'
  | 'tray-led'
  | 'wood-slat'
  | 'coffered'
  | 'linear-magnetic'
  | 'gold-trim-neoclassic'
  | 'starry-sky'
  | 'curved-wave-led';
export type WallpaperPattern = 'none' | 'vertical-wood' | 'botanical' | 'geometric-gold' | 'linen-weave' | 'brick-white';
export type SofaStyle = 'modern' | 'l-shape' | 'minimal';
export type BedStyle = 'modern' | 'luxury' | 'minimal' | 'bunk';
export type DiningStyle = 'rect-4' | 'rect-6' | 'round-4';
export type AltarStyle = 'traditional' | 'modern-slat' | 'compact';
export type CatalogItemKind =
  | 'bunk-bed'
  | 'double-bed'
  | 'ac-unit'
  | 'tv-set'
  | 'tv-wall'
  | 'tv-rolling'
  | 'sofa-set'
  | 'study-desk'
  | 'wardrobe'
  | 'wardrobe-glass'
  | 'vanity-desk'
  | 'fridge'
  | 'toilet'
  | 'sink-vanity'
  | 'sink-only'
  | 'wall-mirror'
  | 'shower-head'
  | 'shower-glass'
  | 'bathtub'
  | 'washing-machine'
  | 'water-tank'
  | 'drying-rack'
  | 'terrace-table-set'
  | 'pool-indoor-lap'
  | 'pool-glass-infinity'
  | 'pool-jacuzzi-spa'
  | 'pool-garden-mini'
  | 'wooden-pavilion-unit'
  | 'plant-pot'
  | 'dining-set'
  | 'stair-compact'
  | 'elevator'
  | 'door-single'
  | 'door-double'
  | 'window-custom'
  | 'curtain-fabric'
  | 'curtain-blind'
  | 'partition-slat'
  | 'partition-glass'
  | 'partition-gypsum'
  | 'partition-brick'
  | 'wall-custom'
  | 'railing-glass'
  | 'railing-iron'
  | 'railing-wood'
  | 'bookshelf'
  | 'altar-cabinet'
  | 'wine-cabinet';

export interface PlacedCatalogItem {
  id: string;
  kind: CatalogItemKind;
  label: string;
  floor: number;
  x: number;
  z: number;
  rotY: number;
  color?: string;
  color2?: string;
  powerOn?: boolean;
  doorMechanism?: DoorMechanism;
  doorMaterial?: DoorMaterial;
  scaleW?: number;
  /** Exact DB ID of the catalog_assets row (supports per-company custom items) */
  catalogAssetId?: string;
  /** Exact DB ID of the linked pricing_materials row for cost estimation */
  pricingMaterialId?: string;
}
export type TVChannel = 'nature' | 'cinema' | 'art';
export type TVMountType = 'wall' | 'stand';
export type TVSizeInch = 55 | 65 | 75 | 85 | 100;
export type DoorMechanism = 'swing' | 'sliding';
export type DoorMaterial = 'glass-alu' | 'wood-oak' | 'wood-walnut' | 'steel-black';
export type WindowMechanism = 'casement' | 'sliding' | 'awning';
export type WindowGlassTint = 'clear-blue' | 'smoke-grey' | 'warm-bronze';
export type WallRailingMaterial = 'none' | 'glass' | 'iron-black' | 'wood-slat' | 'inox';
export type WallPartitionMaterial = 'default' | 'gypsum' | 'glass' | 'brick' | 'wood-slat';
export interface WallSegmentCustom {
  height?: number; // meters (0.15m - full wall height; e.g. 1.0m = tường lửng)
  lengthScale?: number; // 0.3 - 1.0
  align?: 'start' | 'center' | 'end'; // căn lề đoạn tường khi thu ngắn: 'start' (áp trái/sau), 'center' (giữa), 'end' (áp phải/trước)
  material?: WallPartitionMaterial; // chất liệu vách ngăn: mặc định / thạch cao / kính cường lực / tường gạch / lam gỗ
  railing?: WallRailingMaterial;
  color?: string; // màu sơn riêng cho riêng bức tường này
  wallpaper?: WallpaperPattern; // giấy dán / ốp tường riêng cho bức tường này
}

export interface DoorSegmentCustom {
  open?: boolean;
  mechanism?: DoorMechanism;
  material?: DoorMaterial;
  /** Per-door slide offset along its own wall (-1 = start of wall, 0 = center, +1 = end of wall). */
  slideOffset?: number;
}

export interface WindowSegmentCustom {
  open?: boolean;
  mechanism?: WindowMechanism;
  frameColor?: string;
  glassTint?: WindowGlassTint;
}
export type LightFixtureStyle = 'chandelier' | 'modern-ring' | 'pendant' | 'recessed';
export type BulbType = 'warm-3000k' | 'neutral-4000k' | 'cool-6500k' | 'rgb-mood';
export type InteriorObjectType =
  | 'tv'
  | 'sofa'
  | 'bed'
  | 'wardrobe'
  | 'kitchen'
  | 'dining'
  | 'altar'
  | 'bathroom'
  | 'floor'
  | 'interiorWall'
  | 'door'
  | 'window'
  | 'roof'
  | 'staircase'
  | 'lighting'
  | 'ceiling'
  | 'plant'
  | 'gardenTree'
  | 'storageShelf'
  | 'storageCabinet'
  | 'catalogItem';

export interface ObjectTransformOffset {
  dx: number;
  dz: number;
  rotY?: number; // radians
}

export interface InteriorDesignConfig {
  tvOn: boolean;
  tvChannel: TVChannel;
  tvMount: TVMountType;
  tvSizeInch: TVSizeInch;
  sofaStyle: SofaStyle;
  sofaColor: string;
  bedStyle: BedStyle;
  bedColor: string;
  wardrobeColor?: string;
  diningStyle?: DiningStyle;
  diningColor?: string;
  altarStyle?: AltarStyle;
  altarColor?: string;
  kitchenCabinetColor: string;
  floorTile: FloorTileType;
  ceilingStyle?: CeilingStyle;
  ceilingColor?: string;
  wallpaper?: WallpaperPattern;
  placedItems?: PlacedCatalogItem[];
  doorOpen: boolean;
  doorMechanism: DoorMechanism;
  doorMaterial: DoorMaterial;
  doorWidth: number;  // meters (1.4 - 4.5)
  doorHeight: number; // meters (2.0 - 3.1)
  mainDoorOffsetX?: number; // meters: shift main entrance door left/right along front facade
  interiorDoorOffsetX?: number; // -1 (left), 0 (center), 1 (right) along bedroom partition wall
  windowOpen: boolean;
  windowMechanism: WindowMechanism;
  windowFrameColor: string;
  windowGlassTint: WindowGlassTint;
  stairWidthScale?: number;   // 0.75 - 1.35 (điều chỉnh độ rộng cầu thang)
  stairTreadColor?: string;   // màu sắc bậc cầu thang
  stairRailingColor?: string; // màu tay vịn / khung lan can cầu thang
  hallwayWidth?: number;      // 1.0 - 1.4m (chiều rộng hành lang giao thông chung)
  wcWidth?: number;           // 1.0 - 2.2m (chiều rộng phòng WC)
  balconyRailingStyle?: 'glass' | 'iron' | 'wood'; // kiểu lan can tự động cho ban công / sân thượng / sân phơi / lỗ cầu thang
  balconyRailingColor?: string; // màu khung / tay vịn lan can ban công & sân thượng
  lightsOn?: boolean;         // bật/tắt hệ thống đèn trong nhà
  lightFixtureStyle?: LightFixtureStyle; // kiểu đèn trang trí
  bulbType?: BulbType;        // loại bóng đèn (3000K / 4000K / 6500K / RGB)
  lightIntensity?: number;    // cường độ dimmer 0.5 - 2.0
  removedWalls?: string[];    // IDs of individual removed wall segments (e.g. "wall-f2-bed-2-back")
  punchedWalls?: string[];    // IDs of wall segments punched open with a 1.15m doorway passageway
  wallCustoms?: Record<string, WallSegmentCustom>; // custom height (tường lửng), lengthScale, color, wallpaper & railing per wall segment
  doorCustoms?: Record<string, DoorSegmentCustom>; // per-door open/close, mechanism & material override
  windowCustoms?: Record<string, WindowSegmentCustom>; // per-window open/close, mechanism, frame color & glass tint override
  removedDoors?: string[];    // IDs of removed built-in doors (e.g. "main-door", "door-f1-bed1")
  removedWindows?: string[];  // IDs of removed built-in windows (e.g. "win-f1-left-0")
  windowOffsets?: Record<string, number>; // along-wall shift (meters) for each individual built-in window
  hiddenObjects?: string[]; // keys of removed objects: 'sofa' | 'tv' | 'bed' | 'kitchen' | 'plant' | 'gardenTree'
  objectOffsets?: Record<string, ObjectTransformOffset>;
  plantScale?: number; // 0.5 - 1.4 scale for indoor potted plant
  gardenTreeScale?: number; // 0.5 - 1.4 scale for yard trees
}

export interface RoomRect {
  id: string;
  floor: number; // 1-based
  type: RoomType;
  label: string;
  // Center coordinates in Three.js world space (X, Z) relative to house
  cx: number;
  cz: number;
  width: number; // meters (X)
  depth: number; // meters (Z)
  areaM2: number;
  /** Optional exact polygon footprint in world meters (used by Solver V2.2 direct-polygon partitioning so rooms flush cleanly to slanted walls). */
  polygon?: Array<{ x: number; z: number }>;
  /** Set on an en-suite WC carved directly inside/beside its parent bedroom. */
  ensuiteParentId?: string;
}

export interface FloorWallOverride {
  frontDelta: number; // +m = văng/đua ra mặt trước, -m = lùi vào làm sân thượng
  backDelta: number;  // +m = văng ra mặt sau, -m = lùi vào
  leftDelta: number;  // +m = văng ra bên trái, -m = thu hẹp bên trái
  rightDelta: number; // +m = văng ra bên phải, -m = thu hẹp bên phải
  splitShift?: number; // dịch chuyển vách ngăn giữa các phòng theo chiều sâu (-2.5m .. +2.5m)
  bathDepthDelta?: number; // kéo dãn / thu nhỏ chiều sâu nhà vệ sinh (-1.2m .. +3.5m)
}

export interface StairwellRect {
  cx: number;
  cz: number;
  width: number;
  depth: number;
  orientation: 'left-strip' | 'right-strip' | 'center-band';
}

export interface FloorDoor {
  id: string;
  kind: 'main' | 'interior' | 'open-arch' | 'balcony' | 'rear';
  fromId: string; // e.g. 'front-yard' | 'corridor' | 'stair' | room.id
  toId: string;   // room.id
  axis: 'x' | 'z'; // 'x' = wall runs horizontally (left-right), 'z' = wall runs vertically (front-back)
  x: number; // world X center of doorway
  z: number; // world Z center of doorway
  width: number; // meters
  swingDir: 1 | -1; // swing direction along normal
}

export interface FloorWindow {
  id: string;
  roomId: string;
  kind: 'window' | 'louver' | 'exhaust'; // cửa sổ | ô thoáng WC | hút mùi cơ khí
  wall: 'front' | 'back' | 'left' | 'right' | 'mechanical';
  x: number;
  z: number;
  width: number;
}

export interface FloorGraphValidation {
  valid: boolean;
  errors: string[];
  unexplainedAreaRatio: number;
}

export interface FloorLayout {
  floor: number;
  floorName: string;
  totalAreaM2: number;
  rearSetback: number; // Sân sau / Giếng trời (m) — đảm bảo frontSetback + bounds.depth + rearSetback === landDepth
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    width: number;
    depth: number;
  };
  stairwell?: StairwellRect;
  corridor?: {
    cx: number;
    cz: number;
    width: number;
    depth: number;
  };
  rooms: RoomRect[];
  doors: FloorDoor[];
  windows: FloorWindow[];
  graphValidation?: FloorGraphValidation;
}

export interface Point2D {
  x: number; // meters, +X is right
  z: number; // meters, +Z is front (towards street)
}

export type HouseShape = 'rectangle' | 'l-shape';
export type LayoutPattern = 'mid-stair' | 'rear-stair' | 'side-villa';

export interface HouseConfig {
  landWidth: number;      // meters (e.g. 5)
  landDepth: number;      // meters (e.g. 16)
  houseShape?: HouseShape; // 'rectangle' (nhà ống / vuông) | 'l-shape' (nhà chữ L có sân góc)
  layoutPattern?: LayoutPattern; // 'mid-stair' (cầu thang giữa nhà) | 'rear-stair' (cầu thang cuối nhà, tầng 1 thông suốt) | 'side-villa' (biệt thự hành lang giữa)
  landPolygon?: Point2D[]; // optional custom irregular plot vertices in meters
  irregularStrategy?: 'max-usable' | 'daylight-open' | 'economical-box'; // selected V2.1 real topology strategy
  irregularWedgeOverrides?: Record<string, 'cabinet' | 'storage' | 'planter' | 'open-balcony' | 'wet-kitchen' | 'hidden'>; // per-wedge user role or hide toggle
  floorOverrides?: Record<number, FloorWallOverride>; // per-floor cantilever / setback / wall shift (key: 1..5)
  customRoomsByFloor?: Record<number, ExplicitRoomSpec[]>; // production explicit room list per floor
  frontSetback: number;   // meters (sân trước, e.g. 3; 0 = xây sát mặt tiền)
  rearSetback?: number;   // meters (sân sau / giếng trời, mặc định 1.0; 0 = xây hết đất mặt sau / 2 mặt tiền)
  dualFrontFacade?: boolean; // nhà 2 mặt tiền trước - sau (dựng kiến trúc mặt tiền đối xứng cả mặt sau)
  floors: number;         // 1 to 5
  floorHeight: number;    // meters (default 3.4)
  hasBasement?: boolean;  // tầng bán hầm / hầm để xe
  hasMezzanine?: boolean; // tầng lửng thông tầng trên tầng 1
  altarFloor?: number; // tầng đặt phòng thờ (VD: 1 nếu chủ nhà yêu cầu "phòng thờ tầng 1"; mặc định tầng cao nhất)
  hasElevator?: boolean;  // thang máy gia đình xuyên tầng (cạnh cầu thang)
  bedrooms: number;       // 1 to 8
  bathrooms: number;      // 1 to 6
  style: HouseStyle;
  facadeStyle?: FacadeStyle; // kiểu hình khối mặt tiền nghệ thuật (Hiện đại / Bo cong nhiệt đới / Vòm cổ điển / Gạch bông gió)
  studioBackdrop?: StudioBackdrop; // 'studio' (nền studio kiến trúc kem dịu) | 'garden' (nền sân cỏ)
  roofType: RoofType;
  tumStyle?: TumStyle; // Kiểu tầng tum khi roofType === 'tum-terrace'
  hasBalcony: boolean;
  hasWoodSlats: boolean;  // lam gỗ/nhôm trang trí
  hasGate: boolean;
  hasGarden: boolean;
  hasGarage: boolean;     // gara / mái che chỗ để ô tô
  hasCar: boolean;        // xe ô tô 3D đậu ở sân/gara
  hasPool: boolean;       // hồ bơi / hồ cá Koi mini
  hasRooftopGarden: boolean;
  hasSolarPanels?: boolean; // hệ thống tấm pin năng lượng mặt trời trên mái
  interiorWallColor: string; // màu sơn tường bên trong
  interior: InteriorDesignConfig;
  openPlanLiving: boolean;   // mở thông phòng khách với bếp & cầu thang (không vách chắn kín)
  stairPosition: 'left' | 'center' | 'right'; // vị trí cầu thang (trái / giữa / phải)
  stairDepthPosition?: 'front' | 'middle' | 'back'; // vị trí cầu thang theo chiều sâu (ra trước / ở giữa / lùi sau — đồng bộ mọi tầng)
  roomSwapsByFloor?: Record<number, Array<[string, string]>>; // lịch sử hoán đổi vị trí phòng an toàn theo tầng
  stairMaterial: 'concrete' | 'wood' | 'stone' | 'glass' | 'steel'; // vật liệu bậc cầu thang (bê tông nguyên khối, gỗ, đá, kính, thép)
  stairRailing: 'glass' | 'wood' | 'metal' | 'none';   // kiểu lan can cầu thang
  windowStyle: 'large' | 'classic' | 'minimal';
  sideWindowCount: number;   // số cửa sổ mỗi mặt bên (0 - 4)
  frontExtraWindows: boolean; // thêm cửa sổ phụ mặt tiền
  paint: PaintConfig;
  lighting: LightingMode;
  userNotes: string;
}

export interface FurnitureAction {
  action: 'add' | 'remove';
  kind: CatalogItemKind | (string & {});
  floor?: number; // 1, 1.5 (tầng lửng), 2, 3...
  roomMatch?: string; // VD: "phòng ăn", "bếp", "phòng khách", "phòng ngủ 1", "sân thượng", "WC"
  wallSide?: 'left' | 'right' | 'back' | 'front' | 'center';
  label?: string;
  color?: string;
  count?: number;
}

export type HouseConfigPatch = Partial<Omit<HouseConfig, 'paint' | 'interior'>> & {
  paint?: Partial<{
    [K in PaintZone]: string | PaintSwatch; // hex or full swatch
  }>;
  interior?: Partial<InteriorDesignConfig>;
  roomActions?: RoomAction[];
  furnitureActions?: FurnitureAction[];
};

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  appliedChanges?: string[];
  imageUrl?: string;
}

export interface ArchitecturalConcept {
  title: string;
  tagline: string;
  highlights: string[];
  colorStory: string;
  siteAnalysis?: {
    siteType: string;
    neighborNotes: string;
  };
  usedRealAI: boolean;
}

export interface FloorSummary {
  floorName: string;
  areaM2: number;
  rooms: string[];
}

export interface CostLineItem {
  id: string;
  label: string;
  category: 'construction' | 'paint' | 'finishing' | 'addon' | 'furniture';
  pricingMaterialId?: string;
  catalogAssetId?: string;
  pricingCode?: string;
  quantity: number;
  unit: string;
  unitPriceVND: number;
  subtotalVND: number;
  isCompanyCustom?: boolean;
}

export interface PaintEstimate {
  exteriorWallAreaM2: number;
  interiorWallAreaM2: number;
  deductedOpeningsM2: number;
  primerLiters: number;
  topcoatLiters: number;
  buckets18L: number;
  buckets5L: number;
  estimatedPaintCostVND: number;
  railingLengthM: number;
  estimatedRailingCostVND: number;
  catalogItemsCostVND: number;
  estimatedBuildCostMinVND: number;
  estimatedBuildCostMaxVND: number;
  areaFormulaNote?: string;
  costBreakdown: CostLineItem[];
}
