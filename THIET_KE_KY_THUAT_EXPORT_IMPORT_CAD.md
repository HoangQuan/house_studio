# Tài Liệu Thiết Kế Kỹ Thuật: Xuất (Export) & Nhập (Import) File CAD 2D/3D

> **Dự án:** House Studio (`ai-house-demo` + `ai-house-api`)  
> **Mục tiêu:** Thiết kế kiến trúc 2 chiều giữa hệ thống House Studio và phần mềm CAD chuyên dụng (AutoCAD, SketchUp, Revit/BIM), đặc biệt giải quyết bài toán B2B cho các công ty xây dựng đưa bản vẽ AutoCAD (bao gồm đất méo, mặt bằng phức tạp) lên dựng 3D tương tác và chia sẻ cho chủ nhà trải nghiệm.

---

## 1. Tổng Quan & Bối Cảnh Hệ Thống Hiện Tại

### 1.1. Kiến trúc hiện tại của House Studio
- **Frontend (`ai-house-demo`)**: React 18 + TypeScript + Three.js (`0.170.0`).
  - Dữ liệu thiết kế xoay quanh `HouseConfig` ([house.ts](ai-house-demo/src/types/house.ts)).
  - Toàn bộ mặt bằng 2D ([Floorplan2DViewer.tsx](ai-house-demo/src/components/Floorplan2DViewer.tsx)) và mô hình 3D ([House3DViewer.tsx](ai-house-demo/src/components/House3DViewer.tsx)) hiện hoạt động theo cơ chế **Parametric (tham số hóa)**: `layoutEngine` tự chia phòng dạng hình chữ nhật (`RoomRect`) từ kích thước đất và quy tắc bố cục (`mid-stair`, `rear-stair`, `side-villa`).
- **Backend (`ai-house-api`)**: FastAPI + SQLAlchemy 2 + PostgreSQL + Alembic.
  - Đã có sẵn cơ chế phân tách dữ liệu theo doanh nghiệp (`owner_company_id` trên `pricing_materials`, `catalog_assets`) và cơ chế chia sẻ thiết kế công khai (`is_public`, `DesignDetailPage`).

### 1.2. Bài toán nghiệp vụ 2 chiều
1. **Chiều xuôi (Export: House Studio → CAD / 3D / BIM)**:
   - Xuất bản vẽ mặt bằng 2D chuẩn AutoCAD (`.dxf`), mô hình 3D (`.glb` / `.obj`) và mở rộng BIM (`.ifc`) để kiến trúc sư/kỹ sư tiếp tục triển khai hồ sơ kỹ thuật thi công.
2. **Chiều ngược (Import: AutoCAD `.dwg`/`.dxf` → House Studio 2D/3D)**:
   - Cho phép các công ty xây dựng tải lên bản vẽ mặt bằng AutoCAD có sẵn (kể cả **đất méo, tường xéo, phòng chữ L, mặt bằng bất quy tắc**) để dựng nhanh thành không gian 3D tương tác (xoay 360°, cắt tầng, đi dạo bên trong, thử màu sơn, đặt nội thất 3D) và **gửi link chia sẻ** cho chủ nhà trải nghiệm.

---

## 2. Kiến Trúc Tổng Thể & Mô Hình Dữ Liệu Mở Rộng

Để không phá vỡ hệ thống thiết kế nhanh hiện tại, `HouseConfig` sẽ hỗ trợ **2 chế độ song song (Dual-Mode Architecture)**:

```mermaid
flowchart LR
    subgraph Input["Nguồn Thiết Kế"]
        A["Parametric / AI Chat<br/>(Chế độ hiện tại)"]
        B["Import AutoCAD<br/>(.DWG / .DXF)"]
    end

    subgraph Data["HouseConfig (Unified Schema)"]
        C["mode: 'parametric'<br/>layoutEngine -> FloorLayout[]"]
        D["mode: 'imported_cad'<br/>cadGeometry -> CadFloorSpec[]"]
    end

    subgraph Shared["Hệ Sinh Thái Dùng Chung"]
        E["Floorplan2DViewer (SVG)"]
        F["House3DViewer (Three.js)"]
        G["Paint / Textures / PlacedCatalogItems"]
        H["Dự toán sơn & vật liệu / Share Link"]
        I["CAD Exporter (.DXF / .GLB / .IFC)"]
    end

    A --> C
    B --> D
    C --> E & F & G & H & I
    D --> E & F & G & H & I
```

### 2.1. Quy ước hệ tọa độ chuẩn hóa
- **AutoCAD (DXF/DWG)**: Hệ 2D mặt bằng `(X_cad, Y_cad)`, trục `+Y` hướng lên trên, đơn vị thường là `mm` (phổ biến tại VN) hoặc `m`.
- **Three.js (House Studio)**: Hệ 3D Y-up `(X, Y, Z)` tính bằng **mét (`m`)**:
  - `X_3d = +(X_cad - originX) * unitToMeters` (trái → phải)
  - `Z_3d = -(Y_cad - originY) * unitToMeters` (sau → trước, đảo dấu trục Y của CAD sang trục Z của Three.js)
  - `Y_3d = cao độ tầng (m)` (dưới → lên trên)
- **Tâm gốc `(0, 0)`**: Đưa về tâm bounding box của lô đất (hoặc điểm mốc trục giao `anchorPoint` do KTS chọn để các tầng chồng khớp chính xác theo phương thẳng đứng).

### 2.2. Mở rộng Schema dữ liệu (`ImportedCadGeometry`)

Bổ sung vào `HouseConfig` trong `ai-house-demo/src/types/house.ts` (và tương ứng Pydantic schema ở `ai-house-api/app/schemas/cad.py`):

```ts
export type DesignGeometryMode = 'parametric' | 'imported_cad';

export interface CadPoint2D {
  x: number; // meters (Three.js X)
  z: number; // meters (Three.js Z)
}

export interface CadOpening {
  id: string;
  kind: 'door-single' | 'door-double' | 'door-sliding' | 'window' | 'arch-opening';
  /** Khoảng cách từ điểm start của đoạn tường tới tâm lỗ mở (m) */
  offsetAlongWall: number;
  width: number;      // meters
  height: number;     // meters (VD: cửa đi 2.2m, cửa sổ 1.4m)
  sillHeight: number; // cao độ bệ cửa từ mặt sàn (0m cho cửa đi, 0.9m cho cửa sổ)
  swingDir?: 1 | -1;  // chiều mở cánh theo pháp tuyến tường
  material?: DoorMaterial;
  frameColor?: string;
}

export interface CadWallSegment {
  id: string;
  start: CadPoint2D;
  end: CadPoint2D;
  thickness: number;  // meters (VD: 0.11, 0.22)
  height: number;     // meters (mặc định = floorHeight của tầng, cho phép chỉnh tường lửng)
  role: 'exterior' | 'interior' | 'railing' | 'column';
  openings: CadOpening[];
  /** Tái sử dụng hệ thống tùy biến vật liệu hiện có */
  customColor?: string;
  wallpaper?: WallpaperPattern;
  material?: WallPartitionMaterial;
}

export interface CadRoomPolygon {
  id: string;
  type: RoomType;       // tái sử dụng RoomType hiện có ('living', 'bedroom', 'bathroom'...)
  label: string;        // VD: "P.KHÁCH", "WC 01"
  polygon: CadPoint2D[]; // đa giác khép kín (hỗ trợ đất méo, phòng chữ L, góc vát)
  holes?: CadPoint2D[][]; // lỗ thông tầng / giếng trời / lỗ cầu thang
  areaM2: number;
  centroid: CadPoint2D;
  floorTile?: FloorTileType;
  ceilingStyle?: CeilingStyle;
}

export interface CadStairSpec {
  id: string;
  polygon: CadPoint2D[]; // khung bao cầu thang
  direction: CadPoint2D; // vector hướng đi lên
  style: 'straight' | 'u-turn' | 'l-turn' | 'spiral';
  stepCount?: number;
}

export interface CadFloorSpec {
  floor: number;          // 1, 2, 3... (0 = tầng hầm)
  floorName: string;      // "Tầng 1", "Tầng 2", "Tầng Tum"
  elevationY: number;     // cao độ đáy sàn so với cốt 0.00 (m)
  floorHeight: number;    // chiều cao thông thủy + sàn (m), VD: 3.6, 3.3
  slabPolygon: CadPoint2D[]; // ranh sàn tầng (có thể khác nhau giữa các tầng khi đua ban công)
  slabHoles?: CadPoint2D[][]; // lỗ mở sàn (cầu thang, thông tầng)
  walls: CadWallSegment[];
  rooms: CadRoomPolygon[];
  stairs: CadStairSpec[];
}

export interface ImportedCadGeometry {
  sourceFileName: string;
  sourceUnit: 'mm' | 'cm' | 'm';
  importedAt: string;
  landBoundary?: CadPoint2D[]; // ranh đất tổng (kể cả đất méo)
  floors: CadFloorSpec[];
  layerMappingUsed?: Record<string, string[]>;
}
```

Trong `HouseConfig`:
```ts
export interface HouseConfig {
  // ... các trường hiện có giữ nguyên 100%
  geometryMode?: DesignGeometryMode; // mặc định 'parametric'
  importedCad?: ImportedCadGeometry; // có dữ liệu khi geometryMode === 'imported_cad'
}
```

### 2.3. Bảng cơ sở dữ liệu mới cho Preset Layer theo Công ty (`cad_layer_presets`)

Tận dụng sẵn cơ chế `owner_company_id` của hệ thống để mỗi công ty xây dựng chỉ phải cấu hình map Layer **một lần duy nhất**:

| Cột | Kiểu dữ liệu | Mô tả |
| :--- | :--- | :--- |
| `id` | `UUID` (PK) | Mã preset |
| `owner_company_id` | `VARCHAR(120)` (Index) | ID công ty xây dựng (hoặc `NULL` cho preset mặc định hệ thống) |
| `name` | `VARCHAR(200)` | Tên bộ chuẩn (VD: `"Chuẩn AutoCAD Công ty ABC"`) |
| `mapping_json` | `JSONB` | `{ "wall": ["A-WALL", "K_TUONG"], "door": ["A-DOOR"], "window": ["A-GLAZ"], "stair": ["A-STAIR"], "slab": ["A-SLAB"], "land": ["L-BOUND"], "text": ["A-ANNO-TEXT"] }` |
| `default_unit` | `VARCHAR(10)` | `'mm' \| 'cm' \| 'm'` |
| `wall_min_thickness_mm` | `INTEGER` | Mặc định `80` |
| `wall_max_thickness_mm` | `INTEGER` | Mặc định `350` |
| `created_at` / `updated_at` | `TIMESTAMP` | Thời gian tạo/cập nhật |

---

## 3. Phần A — Chi Tiết Kỹ Thuật XUẤT FILE CAD (Export)

### 3.1. Các định dạng xuất & mục đích sử dụng

| Định dạng | Nơi xử lý | Thư viện | Mục đích sử dụng |
| :--- | :--- | :--- | :--- |
| **DXF 2D (`.dxf`)** | Backend (Python) | `ezdxf` | Mở trực tiếp trong AutoCAD / ZWCAD / BricsCAD; đầy đủ Layer, Dim kích thước, ký hiệu cửa, cầu thang, nhãn phòng & diện tích. |
| **GLB / GLTF 3D (`.glb`)** | Frontend (Three.js) | `three/examples/jsm/exporters/GLTFExporter` | Đưa vào SketchUp, Blender, 3dsMax, Lumion, Unreal hoặc xem trên thiết bị khác; giữ nguyên vật liệu/màu sơn. |
| **OBJ + MTL (`.zip`)** | Frontend (Three.js) | `OBJExporter` | Tương thích các phiên bản CAD/3D cũ không hỗ trợ GLB. |
| **IFC 4 (`.ifc`)** *(Phase 2)* | Backend (Python) | `ifcopenshell` | Chuẩn BIM mở cho Revit, Archicad (giữ đầy đủ đối tượng `IfcWall`, `IfcSlab`, `IfcDoor`, `IfcWindow`, `IfcSpace`). |

> **Lưu ý về `.dwg`**: Định dạng `.dwg` là định dạng đóng (proprietary) của Autodesk. Xuất `.dxf` (phiên bản `R2010` / `AC1024`) mở được trực tiếp trên mọi phiên bản AutoCAD mà không mất dữ liệu. Nếu khách hàng bắt buộc file `.dwg`, Backend có thể chạy thêm **ODA File Converter** (headless CLI) để convert `.dxf → .dwg` trước khi trả về.

### 3.2. Quy ước hệ Layer chuẩn khi xuất DXF

Tất cả đối tượng được đưa về đơn vị **milimét (`mm`)** (`$INSUNITS = 4`), tuân theo chuẩn đặt tên dễ đọc cho KTS Việt Nam:

| Tên Layer | Màu (ACI) | Nét vẽ (Linetype) | Độ dày nét | Nội dung |
| :--- | :--- | :--- | :--- | :--- |
| `A-LAND-BOUND` | 3 (Green) | `DASHDOT` | 0.25mm | Ranh giới lô đất (`landPolygon` hoặc hình chữ nhật `W x D`) |
| `A-WALL-EXT` | 7 (White) | `CONTINUOUS` | 0.35mm | Tường bao ngoài (vẽ tường đôi đúng độ dày thực tế) |
| `A-WALL-INT` | 8 (Dark Grey) | `CONTINUOUS` | 0.25mm | Vách ngăn nội thất (tính cả `removedWalls`, `punchedWalls`, `wallCustoms`) |
| `A-WALL-HATCH` | 9 (Light Grey) | `ANSI31` / `SOLID` | 0.13mm | Hatch tô đặc/gạch chéo lõi tường |
| `A-DOOR` | 30 (Orange) | `CONTINUOUS` | 0.18mm | Khung cửa, cánh cửa và cung tròn mở 90° (`ARC`) |
| `A-WINDOW` | 4 (Cyan) | `CONTINUOUS` | 0.18mm | Khung cửa sổ & nét kính đôi ở giữa |
| `A-STAIR` | 2 (Yellow) | `CONTINUOUS` | 0.18mm | Các bậc cầu thang, chiếu nghỉ, đường cắt & mũi tên hướng đi lên |
| `A-FURN` | 252 (Grey) | `CONTINUOUS` | 0.13mm | Block/biên dạng 2D nội thất từ `placedItems` & đồ mặc định |
| `A-ANNO-ROOM` | 7 (White) | `CONTINUOUS` | 0.18mm | Tên phòng (`MTEXT`) + diện tích (`m²`) ở tâm phòng |
| `A-ANNO-DIMS` | 1 (Red) | `CONTINUOUS` | 0.13mm | Đường kích thước phủ bì, kích thước từng phòng (`LINEAR DIMENSION`) |
| `A-GRID` | 8 (Grey) | `CENTER` | 0.13mm | Lưới trục định vị `1, 2, 3...` và `A, B, C...` |

### 3.3. Thuật toán xuất DXF chi tiết

1. **Chuẩn hóa dữ liệu nguồn**:
   - Nếu `geometryMode === 'parametric'`: Frontend gửi kèm `FloorLayout[]` đã tính từ `computeBuildingLayout(config)` (hoặc Backend tái tạo từ `config_json`) để đảm bảo khớp tuyệt đối 100% với bản vẽ 2D đang hiển thị trên màn hình.
   - Nếu `geometryMode === 'imported_cad'`: Xuất trực tiếp từ `config.importedCad.floors`.
2. **Bố cục Model Space**:
   - Đặt các mặt bằng tầng nằm ngang từ trái sang phải, cách nhau khoảng `spacingX = landWidth * 1000 + 6000` (mm), kèm tiêu đề `MẶT BẰNG TẦNG 1`, `MẶT BẰNG TẦNG 2`... và khung bảng thống kê diện tích tổng hợp ở phía dưới.
3. **Vẽ đối tượng chính xác**:
   - **Tường**: Chuyển từng đoạn tường thành 2 đường biên song song (offset `±thickness/2`), xử lý cắt giao điểm (bo góc chữ L/T bằng `shapely.unary_union` trên các đa giác tường) để không bị chồng nét góc, sau đó đục lỗ tại vị trí `doors[]` và `windows[]`.
   - **Cửa đi**: Vẽ 2 khung bao, đoạn thẳng cánh cửa dài `width`, và cung `ARC` 90° theo `swingDir` (hoặc 2 nét trượt song song nếu `mechanism === 'sliding'`).
   - **Kích thước (Dimensions)**: Tự động sinh 2 lớp Dim bên ngoài 4 cạnh (lớp 1: kích thước chi tiết từng khoang phòng; lớp 2: kích thước phủ bì nhà & ranh đất) bằng `msp.add_linear_dim(...)` và gọi `dim.render()` để tương thích mọi trình xem DXF.

### 3.4. API Contract — Export CAD

```http
POST /api/v1/cad/export/dxf
Content-Type: application/json
```

**Request Body:**
```json
{
  "design_id": "optional-uuid",
  "project_name": "Nha-Pho-5x16-3Tang",
  "config_json": { "...HouseConfig..." },
  "computed_layouts": [ "...FloorLayout[]..." ],
  "options": {
    "unit": "mm",
    "include_furniture": true,
    "include_dimensions": true,
    "include_hatch": true,
    "output_format": "dxf"
  }
}
```

**Response:** `200 OK` với `Content-Type: application/dxf` (hoặc `application/octet-stream` cho `.dwg`), header `Content-Disposition: attachment; filename="Nha-Pho-5x16-3Tang.dxf"`.

---

## 4. Phần B — Chi Tiết Kỹ Thuật IMPORT FILE CAD (AutoCAD → 2D/3D)

Đây là phần trọng tâm cho khách hàng B2B (công ty xây dựng), được thiết kế để xử lý tốt **đất méo, tường xéo, phòng phức tạp** mà không ép KTS phải vẽ lại từ đầu.

### 4.1. Luồng trải nghiệm người dùng (4 bước, ~2–3 phút/công trình)

```mermaid
sequenceDiagram
    actor KTS as KTS / Công ty XD
    participant FE as Frontend (Import Wizard)
    participant BE as Backend (CAD Parser)
    participant DB as PostgreSQL

    KTS->>FE: 1. Upload file .DWG hoặc .DXF
    FE->>BE: POST /api/v1/cad/import/inspect
    BE->>BE: Convert .dwg -> .dxf (nếu cần), đọc Layers, Bounds, Preview SVG/Lines
    BE->>DB: Lấy cad_layer_presets của owner_company_id
    BE-->>FE: Danh sách Layers + Preview 2D nhẹ + Gợi ý Preset

    KTS->>FE: 2. Chọn/Map Layer (Wall, Door, Window, Stair, Text) & Khoanh vùng từng tầng + chấm điểm gốc trục
    FE->>BE: POST /api/v1/cad/import/parse (kèm option lưu Preset)
    BE->>BE: Chạy Pipeline hình học (ezdxf + shapely)
    BE-->>FE: Trả về ImportedCadGeometry (JSON)

    KTS->>FE: 3. Rà soát nhanh trên 2D Clean-up (chỉnh cao độ tầng, sửa tên phòng/cửa nếu cần)
    KTS->>FE: 4. Chuyển sang 3D Viewer -> Sơn màu, đặt nội thất, Lưu & Share Link cho chủ nhà
```

### 4.2. Pipeline xử lý Backend chi tiết (5 giai đoạn)

#### Giai đoạn 1: Chuẩn hóa file đầu vào
1. **Chuyển đổi `.dwg → .dxf`**:
   - Nếu người dùng upload `.dwg`, gọi **ODA File Converter** (chạy headless trên server Linux qua `xvfb-run` hoặc Docker container riêng) chuyển về định dạng `ACAD2018 DXF`.
2. **Đọc đơn vị & làm phẳng**:
   - Đọc header `$INSUNITS` của DXF (`4 = mm`, `5 = cm`, `6 = m`). Nếu `$INSUNITS = 0` (Unitless — rất hay gặp ở AutoCAD VN), tự động ước lượng dựa trên chiều dài cạnh lớn nhất của bản vẽ (VD: kích thước nhà ~`4000–30000` → suy ra `mm`; ~`4–30` → suy ra `m`) và cho phép KTS xác nhận lại ở UI.
   - Đưa mọi tọa độ về 2D (`z = 0`).
   - **Explode `INSERT` (Block) có chọn lọc**: Với các block chứa tường/cột thì explode về `LINE`/`LWPOLYLINE`; với các block nằm trên layer `DOOR`/`WINDOW` thì giữ lại bounding box + điểm chèn + góc xoay để nhận diện kích thước & chiều mở cửa chính xác hơn.

#### Giai đoạn 2: Trích xuất danh sách Layer & Gợi ý tự động (Inspect)
- Quét toàn bộ entities trong `ModelSpace`, thống kê theo từng Layer: tên layer, màu, số lượng entity, bounding box.
- **Tự động gợi ý Layer Mapping**:
  1. Ưu tiên khớp với `cad_layer_presets` đã lưu của công ty (`owner_company_id`).
  2. Nếu chưa có preset, áp dụng bộ từ khóa regex tiếng Việt & quốc tế:
     - Tường: `wall|tuong|xay|ket_cau|k_tuong|a-wall`
     - Cửa đi: `door|cua_di|cuadi|a-door`
     - Cửa sổ: `win|glaz|cua_so|cuaso|a-win`
     - Cầu thang: `stair|thang|cau_thang|a-stair`
     - Ranh đất / Sàn: `land|bound|dat|ranh|slab|san`
     - Chữ / Tên phòng: `text|anno|chu|phong|room|label`
- Trả về dữ liệu đường nét rút gọn (giới hạn tối đa ~15.000 đoạn thẳng đã lọc bỏ Hatch/Dim) để Frontend vẽ màn hình Preview 2D cho KTS khoanh tầng.

#### Giai đoạn 3: Tách từng tầng & Căn trục mốc (Multi-floor Alignment)
- Trong AutoCAD, các tầng thường vẽ dàn ngang trong cùng 1 file.
- Frontend gửi lên danh sách `floorRegions[]`:
  ```json
  [
    { "floor": 1, "floorName": "Tầng 1", "floorHeight": 3.6, "bbox": [minX, minY, maxX, maxY], "anchor": [ax1, ay1] },
    { "floor": 2, "floorName": "Tầng 2", "floorHeight": 3.3, "bbox": [minX2, minY2, maxX2, maxY2], "anchor": [ax2, ay2] }
  ]
  ```
- Backend lọc entities nằm trong `bbox` của từng tầng và tịnh tiến theo `anchor` của tầng đó sao cho các điểm mốc trùng khít về cùng gốc `(0, 0)` trong hệ tọa độ Three.js.

#### Giai đoạn 4: Tái tạo hình học (Geometric Reconstruction với `shapely`)
Đây là lõi kỹ thuật xử lý **đất méo, tường xéo, tường đôi**:

1. **Làm sạch & Gom nét tường (Wall Extraction)**:
   - Chuyển mọi `LINE`, `LWPOLYLINE`, `ARC` (xấp xỉ thành các đoạn thẳng với sai số dây cung `< 0.03m`) trên layer Tường thành danh sách đoạn thẳng.
   - **Snap đầu mút**: Gộp các đỉnh cách nhau `< 0.02m` (20mm) để vá các khe hở nhỏ do KTS vẽ thiếu bắt điểm (`OSNAP`).
   - **Nhận diện tường đôi (Double-line Wall → Centerline + Thickness)**:
     - Nhóm các cặp đoạn thẳng gần song song (góc lệch `< 3°`), có phần chiếu chồng lên nhau, và khoảng cách vuông góc `d` nằm trong `[0.08m, 0.35m]` (tường 100, 110, 200, 220, 300mm).
     - Với mỗi cặp: tính đường tâm (`centerline`) và độ dày `thickness = d`.
     - Với các nét tường đơn (nếu KTS vẽ 1 nét): gán `thickness` mặc định (`0.22m` cho tường bao, `0.11m` cho vách trong).
   - **Nối giao điểm (T-junction / L-junction)**: Kéo dài nhẹ các đường tâm tường (trong ngưỡng `thickness`) để cắt khít nhau thành đồ thị tường liên thông.

2. **Tách đa giác phòng bất kỳ (Room Polygonization — xử lý triệt để đất méo)**:
   - Dùng `shapely.ops.polygonize` trên tập các đường tâm tường (kết hợp với đường khép kín lỗ cửa để đóng kín biên phòng).
   - Loại bỏ các đa giác quá nhỏ (diện tích `< 0.6 m²` như hộp kỹ thuật/cột) và tính diện tích `areaM2`, tâm `centroid`.
   - Phần hợp nhất (`unary_union`) của toàn bộ đa giác phòng + tường tạo thành `slabPolygon` (biên dạng sàn tầng, kể cả hình thang, đất xéo, chữ L).
   - **Phân loại tường ngoài vs tường trong**: Đoạn tường nằm trên đường biên ngoài của `slabPolygon` được gán `role = 'exterior'`, còn lại là `role = 'interior'`.

3. **Nhận diện Tên phòng & Loại phòng (`RoomType`)**:
   - Lấy toàn bộ `TEXT` / `MTEXT` trong vùng tầng (ưu tiên layer `text`).
   - Kiểm tra điểm đặt text nằm trong đa giác phòng nào (`polygon.contains(Point(tx, ty))`).
   - Ánh xạ từ khóa sang `RoomType`:
     - `khách | pk | living` → `living`
     - `bếp | ăn | kitchen | dining` → `kitchen`
     - `ngủ | pn | master | bed` → `bedroom`
     - `wc | vs | vệ sinh | tắm | bath` → `bathroom`
     - `thờ | altar` → `altar`
     - `ban công | logia | sân | terrace` → `balcony`
     - `sảnh | hành lang | giao thông` → `hallway`
     - `gara | xe` → `garage-room`

4. **Phát hiện Cửa đi & Cửa sổ (Opening Detection)**:
   - **Cách 1 (Layer Cửa riêng)**: Lấy bounding box của mỗi block hoặc cụm nét trên layer `door` / `window`. Chiếu tâm bounding box lên đoạn tường gần nhất (khoảng cách `< 0.35m`). Chiều dài hình chiếu lên tường = `width` của cửa; vị trí dọc tường = `offsetAlongWall`. Nếu có cung `ARC`, xác định chiều mở `swingDir`.
   - **Cách 2 (Khoảng trống tường — Fallback)**: Nếu file không có layer cửa rõ ràng, các khe hở trên đoạn tường nằm trong khoảng `[0.65m, 3.6m]` sẽ được đề xuất thành `arch-opening` hoặc `door-single` để KTS xác nhận nhanh ở bước Review 2D.

5. **Phát hiện Cầu thang**:
   - Gom cụm các nét trên layer `stair` (thường là các đoạn thẳng song song cách đều nhau `0.24m–0.32m`), tính đa giác bao (`minimum_rotated_rectangle`), tạo lỗ mở sàn `slabHoles` ở tầng phía trên tương ứng.

#### Giai đoạn 5: Đóng gói & Validate
- Kiểm tra toàn vẹn: mọi `CadOpening` không vượt quá chiều dài tường, không chồng lấn nhau; tổng diện tích sàn hợp lệ.
- Trả về JSON `ImportedCadGeometry` kèm danh sách `warnings[]` (VD: *"Phát hiện 1 phòng chưa có tên ở Tầng 2"*, *"2 đoạn tường bị hở đã tự động nối"*).

### 4.3. API Contract — Import CAD

| Endpoint | Method | Mô tả |
| :--- | :--- | :--- |
| `/api/v1/cad/import/inspect` | `POST` | Upload `.dwg`/`.dxf` (`multipart/form-data`), lưu tạm (TTL 1 giờ), trả về `job_id`, danh sách `layers[]`, `detected_unit`, `suggested_mapping`, và dữ liệu preview 2D nhẹ. |
| `/api/v1/cad/import/parse` | `POST` | Nhận `job_id`, `unit`, `layer_mapping`, `floor_regions[]`, `save_preset_name?`; chạy pipeline dựng hình học và trả về `ImportedCadGeometry` + `warnings[]`. |
| `/api/v1/cad/presets` | `GET` | Lấy danh sách preset Layer Mapping của công ty hiện tại (`owner_company_id`) + preset mặc định. |
| `/api/v1/cad/presets` | `POST` | Tạo / cập nhật preset Layer Mapping cho công ty. |

---

## 5. Nâng Cấp Frontend (2D Viewer, 3D Viewer & Dự Toán)

### 5.1. Nâng cấp `House3DViewer.tsx` (Dựng 3D cho đất méo & tường xéo)
Khi `config.geometryMode === 'imported_cad'` và có `config.importedCad`:

1. **Sàn & Trần đa giác bất kỳ**:
   - Dùng `THREE.Shape` từ `floor.slabPolygon` (và `room.polygon` để lát gạch riêng từng phòng), thêm `shape.holes` cho lỗ cầu thang/thông tầng (`slabHoles`), rồi dùng `THREE.ExtrudeGeometry` (độ dày sàn `0.15m`).
   - Áp texture gạch/gỗ hiện có từ [interiorTextures.ts](ai-house-demo/src/utils/interiorTextures.ts) theo `room.type` / `room.floorTile`.
2. **Tường 3D mọi góc độ có đục lỗ cửa (Không cần CSG nặng)**:
   - Với mỗi `CadWallSegment` dài `L`, cao `H`, dày `T`, có góc xoay `angle = Math.atan2(dz, dx)`:
     - Tạo một `THREE.Shape` hình chữ nhật `(0, 0) → (L, H)` trong mặt phẳng cục bộ của tường.
     - Với mỗi `opening` trong `wall.openings`, thêm một lỗ hình chữ nhật (`THREE.Path`) vào `wallShape.holes` theo `(offsetAlongWall - width/2, sillHeight)` đến `(offsetAlongWall + width/2, sillHeight + height)`.
     - Extrude với `depth = T`, dịch về tâm `-T/2`, rồi đặt vị trí tại `wall.start` và xoay `rotation.y = -angle`.
   - **Ưu điểm**: Nhanh gấp nhiều lần CSG, mesh sạch, UV map phẳng đẹp để sơn màu (`PaintConfig`) hoặc dán giấy dán tường (`WallpaperPattern`), hỗ trợ **mọi góc tường xéo/đất méo** không giới hạn trục X/Z.
3. **Cửa đi, Cửa sổ & Cầu thang**:
   - Đặt bộ khung/cánh cửa 3D sẵn có của `House3DViewer` tại đúng tọa độ tâm `opening` và xoay theo góc của bức tường chứa nó.
4. **Mái & Tương tác sẵn có**:
   - Mái mặc định: mái bằng / sân thượng lan can bao theo `slabPolygon` của tầng trên cùng (có thể chọn thêm kiểu mái cơ bản).
   - Toàn bộ tính năng sẵn có tiếp tục hoạt động bình thường:
     - Chế độ camera `exterior` / `cutaway` (cắt ngang theo tầng đang chọn) / `inside` (đi vào trong từng phòng theo `room.centroid`).
     - Đặt và kéo thả đồ nội thất 3D (`placedItems`), bật/tắt đèn, chuyển ánh sáng `day` / `sunset` / `night`.
     - **Lưu & Share Public Link** qua `DesignDetailPage` cho chủ nhà xem trên điện thoại/desktop.

### 5.2. Nâng cấp `Floorplan2DViewer.tsx` (2D Clean-up & Interactive Editor)
- Thêm nhánh render SVG từ `config.importedCad.floors`:
  - Vẽ `room.polygon` (`<polygon>`), tô màu theo `ROOM_FILLS[room.type]`, hiển thị tên phòng + diện tích `areaM2`.
  - Vẽ `wall` theo đoạn thẳng có độ dày `strokeWidth = wall.thickness * pxPerM`, vẽ ký hiệu cửa/cầu thang.
  - **Công cụ chỉnh nhanh sau khi import (Clean-up tools)**:
    - Click vào phòng để đổi `RoomType` / tên phòng.
    - Click vào đoạn tường để chỉnh chiều cao (tường lửng), đổi màu sơn, xóa tường, hoặc thêm nhanh 1 cửa đi / cửa sổ lên đoạn tường đó.
    - Chỉnh chiều cao tầng (`floorHeight`) ngay trên thanh công cụ tầng.

### 5.3. Cập nhật Dự toán (`calculations.ts`)
- Khi `geometryMode === 'imported_cad'`, [calculations.ts](ai-house-demo/src/utils/calculations.ts) tính chính xác hơn nữa nhờ hình học thật:
  - **Diện tích tường sơn ngoài/trong**: `Σ (length(wall) * wall.height) - Σ (opening.width * opening.height)`.
  - **Diện tích sàn ốp lát**: `Σ room.areaM2` theo từng loại phòng.
  - Từ đó xuất ra ước lượng số thùng sơn (18L/5L) và chi phí hoàn thiện sát thực tế bản vẽ CAD.

---

## 6. Hạ Tầng, Thư Viện & Bảo Mật

### 6.1. Thư viện cần bổ sung

**Backend (`ai-house-api/requirements.txt`):**
```txt
ezdxf>=1.3.0
shapely>=2.0.0
numpy>=1.26.0
ifcopenshell>=0.8.0   # Phase 2: Export/Import BIM IFC
```

**System binary trong Docker Backend (để đọc `.dwg`):**
- Cài đặt **ODA File Converter** (Linux x64 headless) hoặc fallback `LibreDWG` (`dwg2dxf`) trong `ai-house-api/Dockerfile`.
- Chạy qua subprocess với giới hạn tài nguyên (`timeout=30s`, giới hạn RAM).

**Frontend (`ai-house-demo`):**
- Không cần cài thêm thư viện ngoài cho Export 3D (đã có sẵn `three` `0.170.0` bao gồm `GLTFExporter` và `OBJExporter`).

### 6.2. Bảo mật & Hiệu năng
- **Giới hạn file upload**: tối đa `25 MB` mỗi file `.dwg`/`.dxf`; kiểm tra magic bytes (`.dwg` bắt đầu bằng `AC10xx`, `.dxf` là text ASCII/UTF-8 hợp lệ).
- **Cách ly tiến trình convert `.dwg`**: chạy trong thư mục tạm riêng mỗi `job_id`, không cấp quyền mạng, tự động dọn rác sau 1 giờ.
- **Giới hạn số thực thể**: nếu file CAD chứa quá `100.000` entities (VD: file tổng mặt bằng khu đô thị), trả về cảnh báo yêu cầu KTS lọc layer hoặc khoanh vùng nhỏ hơn trước khi parse.

---

## 7. Các Trường Hợp Thực Tế (Edge Cases) & Giới Hạn Cần Lưu Ý

| Tình huống thực tế trong file AutoCAD | Cách hệ thống xử lý |
| :--- | :--- |
| **Đất méo, tường xéo, góc không vuông 90°** | Xử lý hoàn toàn tự nhiên nhờ `CadWallSegment` (vector tự do) + `CadRoomPolygon` (`shapely.polygonize`) + `THREE.Shape` Extrude. |
| **Tường vẽ bằng nét đứt đoạn, không khép góc** | Thuật toán snap đỉnh (tolerance `20mm`) + kéo dài đường tâm tại giao điểm chữ L/T. |
| **Bản vẽ dùng Block lồng nhau hoặc XREF** | Explode `INSERT` đệ quy (tối đa 5 cấp); cảnh báo người dùng nếu phát hiện XREF ngoài chưa được Bind vào file. |
| **File không tách Layer (vẽ chung vào Layer `0`)** | Cho phép lọc theo **màu nét (ACI Color)** như 1 tiêu chí mapping bổ sung, hoặc dùng AI/Vision nhận diện từ ảnh raster ở Phase 3. |
| **Mặt tiền phức tạp (phào chỉ, mái Thái nhiều lớp)** | Bản vẽ mặt bằng 2D không chứa hình học mặt đứng; giai đoạn đầu dựng khối hiện đại sạch đẹp + mái cơ bản, tập trung vào **trải nghiệm không gian, công năng, sơn & nội thất 3D**. |

---

## 8. Lộ Trình Triển Khai Đề Xuất

### Phase 1 — Export CAD & Nền tảng Freeform 3D (2 tuần)
- [ ] Xây dựng `POST /api/v1/cad/export/dxf` (xuất DXF 2D chuẩn Layer + Dim + nhãn phòng từ thiết kế hiện tại).
- [ ] Thêm nút xuất **3D `.glb`** trên Frontend bằng `GLTFExporter`.
- [ ] Mở rộng `HouseConfig` với `geometryMode: 'imported_cad'` và cập nhật `House3DViewer` + `Floorplan2DViewer` dựng được tường xéo đục lỗ cửa & sàn đa giác méo.

### Phase 2 — Import AutoCAD B2B Hoàn Chỉnh (3–4 tuần)
- [ ] Tích hợp ODA File Converter trên Backend (`.dwg → .dxf`) + API `inspect` và `parse`.
- [ ] Xây dựng bảng `cad_layer_presets` (lưu theo `owner_company_id`).
- [ ] Xây dựng thuật toán `ezdxf + shapely`: Wall Extraction (tường đôi), Room Polygonization, Door/Window/Stair detection, Text-to-RoomType.
- [ ] Xây dựng **Import Wizard UI** trên Frontend: Upload → Map Layer (chọn Preset) → Khoanh tầng & chấm mốc trục → Màn hình 2D Clean-up → Dựng 3D & Share Link.
- [ ] Nối `calculations.ts` để tự động bóc tách diện tích sơn & sàn từ thiết kế CAD đã import.

### Phase 3 — Tự Động Hóa AI & Mở Rộng BIM (Tùy chọn sau MVP)
- [ ] Tự động phát hiện vùng từng tầng (Auto-detect floor clusters) và dùng LLM/Vision hỗ trợ đọc các file CAD không chuẩn Layer (hoặc file PDF/ảnh mặt bằng).
- [ ] Hỗ trợ Export & Import chuẩn **BIM IFC 4** (`ifcopenshell`) cho các đơn vị dùng Revit / Archicad.
