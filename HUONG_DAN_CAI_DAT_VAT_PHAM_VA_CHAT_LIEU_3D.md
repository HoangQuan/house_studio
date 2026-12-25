# Hướng Dẫn Cài Đặt Vật Phẩm & Chất Liệu 3D (Ngôi Nhà Số)

Tài liệu này hướng dẫn Admin cách thêm mới, chỉnh sửa, gắn **ảnh chất liệu thật (PBR)**, gắn **mô hình 3D thật (`.GLB`)**, cấu hình **kích thước / màu sắc**, và thiết lập **phân quyền (Miễn phí / Đăng nhập / Trả phí PRO)** trong trang **Quản trị → Vật phẩm & Vật liệu**.

---

## 1. Phân biệt nhanh: Loại nào cần `.GLB`, loại nào CHỈ CẦN ảnh thật?

Trong hệ thống **Ngôi Nhà Số**, vật phẩm và vật liệu được chia làm **2 nhóm bản chất hoàn toàn khác nhau**:

| Nhóm | Loại (`asset_type`) | Ví dụ cụ thể | Có cần file `.GLB` không? | Cách hệ thống render 3D |
| :--- | :--- | :--- | :--- | :--- |
| **A. Vật liệu bề mặt** *(Phẳng / Lặp vân)* | `wallpaper` *(Giấy dán / Ốp tường)* | Giấy dán lụa, Lam sóng gỗ, Tường gạch cổ điển, Đá ốp tường | **KHÔNG cần `.GLB`** | Chỉ cần tải **ảnh chụp thật (`.jpg` / `.png` / `.webp`)** vào ô `thumbnail_url` → 3D tự động lặp vân & tạo độ nổi khối PBR (`map + bumpMap`). |
| **A. Vật liệu bề mặt** | `floor_tile` *(Đá hoa & Sàn gỗ)* | Đá Marble trắng/xám, Sàn gỗ sồi, Đá mài Terrazzo, Gạch bông | **KHÔNG cần `.GLB`** | Chỉ cần tải **ảnh vân đá/gỗ thật (`.jpg` / `.png` / `.webp`)** vào `thumbnail_url` → 3D tự động lát kín toàn bộ sàn nhà. |
| **A. Vật liệu bề mặt** | `furniture` với `kind = partition-brick` *(Vách tường gạch)* | Vách gạch mộc ngăn phòng | **KHÔNG cần `.GLB`** | Chỉ cần tải **ảnh bức tường gạch thật (`.jpg` / `.png` / `.webp`)** vào `thumbnail_url` → 3D tự động ốp vân gạch thật lên vách ngăn. |
| **A. Kết cấu / Trang trí sẵn** | `staircase` *(Cầu thang)*, `ceiling` *(Trần nhà)*, `wall_art` *(Tranh treo tường)* | Cầu thang gỗ/kính/đá, Trần giật cấp LED, Tranh sơn thủy | **KHÔNG cần `.GLB`** | Dùng cấu trúc 3D chuẩn của hệ thống + ảnh minh họa (`thumbnail_url`). |
| **B. Đồ nội thất 3D khối** *(Vật thể đặt trong phòng)* | `furniture` *(Đồ nội thất 3D)* | Sofa, Giường ngủ, Bàn ăn, Bồn tắm, Lavabo, Bồn cầu, Tủ quần áo, Tủ thờ, Tủ rượu, Cây xanh 3D, TV, Tủ lạnh... | **CÓ (Tùy chọn)**<br>• **Bản thường (Free):** Không cần `.GLB` (dùng khối 3D dựng sẵn).<br>• **Bản thật (Login/PRO):** Tải file **`.GLB`** để đẹp như thật. | Nếu có `model_url` (`.glb`) → 3D tải mô hình thật, tự căn kích thước, đặt sát sàn, hỗ trợ kéo thả / xoay / phóng to thu nhỏ / đổi màu.<br>Nếu bỏ trống → dùng khối 3D mặc định. |

> **Tóm tắt 1 câu cho Admin dễ nhớ:**
> - **Tường, sàn, gạch, giấy dán tường, trần, cầu thang** → **CHỈ TẢI ẢNH CHỤP THẬT (`.jpg` / `.png` / `.webp`)**, KHÔNG cần `.GLB`.
> - **Đồ đạc có hình khối đứng trong phòng (Sofa, Giường, Bồn tắm, Cây cảnh, Bàn ghế...)** → Muốn đẹp như thật thì tải thêm file **`.GLB`**.

---

## 2. Cách tạo & cài đặt từng loại trong Admin

Vào **Quản trị (`/admin`) → Tab "Vật phẩm & Vật liệu" → Bấm nút `+ Thêm vật phẩm`** (hoặc bấm biểu tượng ✏️ để sửa vật phẩm có sẵn).

### Trường hợp 1: Thêm/Sửa vật liệu bề mặt thật (Giấy dán tường, Ốp tường, Đá/Gỗ lát sàn, Vách gạch)

1. Chọn **Loại (`asset_type`)**:
   - `wallpaper` (Giấy dán / Ốp tường) — hoặc `floor_tile` (Đá hoa & Sàn gỗ).
   - *(Riêng vách tường gạch mộc đã có sẵn mã `partition-brick` trong nhóm `furniture`, chỉ cần bấm ✏️ Sửa và đổi ảnh).*
2. Chọn **Nhóm hiển thị (`category`)**: `Vật liệu bề mặt (material)`.
3. Nhập **Tên hiển thị** (VD: `Đá Marble Đen Vân Vàng Ý` hoặc `Sàn Gỗ Xương Cá Óc Chó`).
   - Hệ thống tự động sinh **Mã 3D (`kind`)** và **Slug** chuẩn (VD: `tile-da-marble-den-van-vang-y`).
4. Chọn **Quyền sử dụng**:
   - `🟢 Miễn phí`: Mọi khách dùng thử đều dùng được.
   - `🔒 Đăng nhập`: Khách phải đăng nhập (miễn phí) mới áp dụng được.
   - `👑 Trả phí PRO`: Chỉ tài khoản gói PRO/VIP (và Admin) mới dùng được.
5. **Tải Ảnh đại diện (`thumbnail_url`) & Ảnh Texture đơn vị (`texture_url`)**:
   - **Ảnh đại diện (`thumbnail_url`)**: Dùng để hiển thị bắt mắt trong danh sách Thư viện (có thể là ảnh phối cảnh đẹp của bức tường/sàn).
   - **Ảnh Texture đơn vị 3D (`texture_url` — Seamless Texture)**: Nên là **ảnh bề mặt chụp thẳng góc, không dính góc phòng/đồ đạc** để khi 3D lặp vân trên tường/sàn lớn hoàn toàn liền mạch, sắc nét (`512×512`–`1024×1024` px, `< 300 KB`).
   - Nếu bỏ trống `texture_url`, hệ thống sẽ tự lấy `thumbnail_url` (khi là ảnh `.jpg`/`.png`/`.webp`, bỏ qua `.svg`) làm texture PBR.
6. Bấm **Lưu vật phẩm**.

---

### Trường hợp 2: Thêm/Sửa đồ nội thất 3D thật (có file `.GLB`)

1. Chọn **Loại (`asset_type`)**: `Đồ nội thất 3D (furniture)`.
2. Chọn **Nhóm hiển thị (`category`)**:
   - `living` (Phòng khách & Bếp)
   - `bedroom` (Phòng ngủ)
   - `bathroom` (Nhà vệ sinh)
   - `door` (Tường, Vách & Cửa)
3. Nhập **Emoji + Tên hiển thị** (VD: `🛋️ Sofa Da Bò Ý Thật`).
   - Hệ thống tự động sinh `kind` và `slug` (nếu tạo mới), hoặc giữ nguyên `kind` nếu đang nâng cấp từ đồ có sẵn.
4. Chọn **Quyền sử dụng**: Khuyến nghị đặt `🔒 Đăng nhập` hoặc `👑 Trả phí PRO` cho các mẫu `.GLB` cao cấp, giữ `🟢 Miễn phí` cho các mẫu cơ bản.
5. **Ảnh xem trước (`thumbnail_url`)**:
   - Bấm **Tải ảnh lên** ảnh chụp đẹp của món đồ (`.jpg` / `.webp`) để hiển thị bắt mắt trong danh sách Thư viện 3D.
6. **Mô hình 3D thật (`.GLB` / `.GLTF`)**:
   - Bấm **Tải .GLB** (tối đa **25 MB**, khuyến nghị tối ưu dưới **3–5 MB** để điện thoại load nhanh).
   - **Cấu hình kích thước & màu sắc cho người dùng:**
     - **Chiều rộng chuẩn (m)** (`target_width_m`): Kích thước thực tế của đồ khi đặt ở mức `100%`. Ví dụ tham khảo:
       - Sofa băng / Sofa chữ L: `2.0` – `2.4` m
       - Giường đôi Master: `1.8` – `2.0` m
       - Bàn ăn 6 ghế: `1.6` – `1.8` m
       - Bồn tắm nằm: `1.6` – `1.8` m
       - Tủ quần áo: `1.4` – `1.8` m
       - Lavabo / Bàn trang điểm: `0.8` – `1.0` m
       - Bồn cầu: `0.6` – `0.7` m
       - Cây xanh trang trí: `0.5` – `0.8` m
     - **Tỷ lệ nhỏ nhất / lớn nhất** (`min_scale` / `max_scale`): Mặc định `0.5` (50%) đến `2.2` (220%).
     - **Cho người dùng chỉnh kích thước**: Tick bật để hiện thanh trượt đổi kích thước trong 3D.
     - **Cho người dùng đổi màu `.GLB`**: Tick bật để người dùng có thể phối màu lên bề mặt `.GLB` (luôn có nút `↺ Màu gốc` để quay về màu nguyên bản).
     - **Bảng màu gợi ý**: Nhập mã hex cách nhau bởi dấu phẩy (VD: `#E5DDD0, #A38F78, #6E7B85, #5B8A72, #9C663B, #334155`), để trống sẽ dùng bảng màu mặc định.
7. Bấm **Lưu vật phẩm**.

---

## 2.5. Quy ước đặt tên vật liệu trong file `.GLB` để đổi màu chọn lọc (KHÔNG bị đồng màu)

Khi dựng hoặc xuất file `.GLB` (Blender / 3ds Max / SketchUp), hãy đặt tên vật liệu (Material Name) theo quy ước sau để hệ thống chỉ đổi màu đúng bộ phận mong muốn và giữ nguyên các chi tiết phụ:

| Hậu tố tên Material | Tác dụng trong 3D Viewer | Ví dụ thực tế |
| :--- | :--- | :--- |
| **`_MAIN`** | **Đổi màu chính** (gắn với ô chọn màu 1 của người dùng) | • Bàn ăn: `WOOD_MAIN` (phần gỗ bàn & khung ghế)<br>• Sofa: `FABRIC_MAIN` (vải bọc sofa)<br>• Tủ thờ: `WOOD_MAIN` (thân tủ gỗ) |
| **`_MAIN2`** *(tùy chọn)* | **Đổi màu phụ độc lập** (3D Viewer tự động hiện thêm ô chọn màu thứ 2 khi phát hiện có `_MAIN2`) | • Bàn ăn: `FABRIC_MAIN2` (đệm ghế đổi riêng với gỗ)<br>• Sofa: `CUSHION_MAIN2` (gối tựa đổi riêng với thân sofa) |
| **`_KEEP`** | **Giữ nguyên 100% màu & chất liệu gốc** | • `FABRIC_KEEP` (vải ghế), `CERAMIC_KEEP` (bát đĩa, lọ hoa), `LEG_KEEP` (chân sắt/inox), `METAL_KEEP` (tay nắm đồng) |

> **Lưu ý:**
> - Hệ thống tự động bỏ qua hậu tố trùng lặp của Blender như `.001`, `.002` (VD: `WOOD_MAIN.001` vẫn nhận chuẩn là `_MAIN`).
> - Tiền tố (`WOOD_`, `FABRIC_`, `LEATHER_`, `METAL_`, `STONE_`, `CUSHION_`...) sẽ được hệ thống tự dịch thành nhãn tiếng Việt đẹp trong thanh chỉnh màu (VD: `Màu chính (Gỗ)`, `Màu phụ 2 (Vải / Đệm)`).
> - Nếu một file `.GLB` cũ chưa đặt bất kỳ tên `_MAIN` / `_MAIN2` / `_KEEP` nào, hệ thống vẫn tự fallback sang đổi màu toàn khối như cũ.

---

## 3. Chiến lược phân cấp Free / Đăng nhập / Trả phí (PRO)

Admin có thể đổi quyền **bất cứ lúc nào** ngay tại cột **Quyền sử dụng** trong bảng danh sách Admin (không cần mở form sửa):

| Cờ quyền (`access_tier`) | Hiển thị trong 3D | Ai được dùng? | Hành vi khi bị khóa |
| :--- | :--- | :--- | :--- |
| **`free`** (🟢 Miễn phí) | Không gắn huy hiệu | Tất cả mọi người (kể cả khách chưa đăng nhập) | Mở dùng trực tiếp |
| **`login`** (🔒 Đăng nhập) | Huy hiệu **`🔒 Login`** | Mọi tài khoản đã đăng nhập (Free, PRO, Admin) | Hiện hộp thoại mời **Đăng nhập / Đăng ký miễn phí** (giữ nguyên bản thiết kế 3D đang làm) |
| **`paid`** (👑 Trả phí PRO) | Huy hiệu **`👑 PRO`** | Tài khoản có gói `plan ≠ free` (VD: `pro`, `vip`, `enterprise`) và `ADMIN` | Hiện hộp thoại giới thiệu gói **PRO** kèm nút đăng nhập & liên hệ Zalo nâng cấp |

> **Cách cấp quyền PRO cho một khách hàng:**
> Vào **Quản trị → Tab Người dùng → Bấm `Sửa / Đổi MK`** trên tài khoản khách → Đổi trường **Gói (`plan`)** từ `free` sang `pro` → **Lưu**. Khách tải lại trang là mở khóa ngay toàn bộ vật liệu & mô hình `.GLB` PRO.

---

## 4. Nguồn tải & tạo file `.GLB` / Ảnh PBR miễn phí & chuẩn đẹp

### A. Ảnh chất liệu bề mặt thật (Seamless PBR Texture — cho Tường, Sàn, Gạch, Gỗ)
- **Poly Haven** ([polyhaven.com/textures](https://polyhaven.com/textures)): 100% miễn phí thương mại (CC0), tải bản `1K` file `Diffuse/Albedo (.jpg)` là đẹp sắc nét và rất nhẹ.
- **AmbientCG** ([ambientcg.com](https://ambientcg.com)): Kho đá Marble, gỗ sồi, gạch thẻ, terrazzo khổng lồ, miễn phí CC0.

### B. Mô hình 3D thật (`.GLB` — cho Sofa, Giường, Bồn tắm, Cây cảnh, Bàn ghế)
- **Tạo `.GLB` từ ảnh thật bằng AI (nhanh nhất, đúng mẫu anh muốn):**
  - **Tripo3D** ([tripo3d.ai](https://www.tripo3d.ai)) hoặc **Meshy AI** ([meshy.ai](https://www.meshy.ai)): Tải 1 ảnh chụp nội thất đẹp lên → AI tự dựng thành file `.GLB` trong 30 giây → tải về và upload thẳng vào Admin.
- **Kho `.GLB` dựng sẵn miễn phí:**
  - **Poly Haven Models** ([polyhaven.com/models](https://polyhaven.com/models)) — chọn định dạng `GLTF/GLB` bản `1K`.
  - **Sketchfab** ([sketchfab.com](https://sketchfab.com)) — lọc `Downloadable` + `Free` + `CC Attribution`, tải định dạng `.glb`.

### C. Lưu ý tối ưu dung lượng `.GLB` để web chạy mượt
- File `.GLB` lý tưởng: **0.5 MB – 4 MB** (dưới 50.000 tam giác / polygons).
- Tránh tải file `.GLB` quá nặng (`> 10 MB`) vì điện thoại có thể load chậm hoặc tốn RAM WebGL.
- Có thể nén nhanh file `.GLB` bằng công cụ miễn phí online **glTF Report** ([gltf.report](https://gltf.report)) hoặc `gltf-transform` trước khi upload lên Admin.

---

## 5. Tạo & Tùy biến Mái / Tầng Tum cấu trúc mới bằng Parametric Blocks JSON

Khác với đồ nội thất rời (dùng `.GLB`), **Mái nhà (`roof`)** và **Tầng Tum (`tum`)** sử dụng **Parametric JSON** trong ô **`metadata_json`** để:
- Tự co giãn chuẩn xác theo mọi kích thước đất (`4×12m`, `5×15m`, `8×15m`, nhà chữ L...) mà không bị méo hay sai tỷ lệ.
- Giữ trọn khả năng tương tác cho người dùng: **đi vào trong tầng tum, kéo vách 2D, thêm/xóa phòng, đặt máy giặt / bồn nước / giàn phơi / cây xanh**.
- **An toàn 100% với mẫu cũ:** Các mẫu Mái/Tum hiện có không khai báo `blocks` vẫn chạy nguyên bản theo cấu hình tham số cũ (`open_only`, `has_pergola`, `roof_style`...), không ảnh hưởng thiết kế đã lưu.

### A. Cách thao tác nhanh trong Admin

1. Vào **Quản trị (`/admin`) → Tab "Vật phẩm & Vật liệu"** → lọc hoặc chọn `+ Thêm vật phẩm` với Loại = **`Tầng Tum (tum)`** hoặc **`Mái nhà (roof)`**.
2. Tại mục **Cấu trúc Mái / Tum (JSON)**, bấm một trong **4 nút mẫu khởi tạo nhanh**:
   - **Tum mái lệch + Pergola** (`shed-pergola`)
   - **2 khối Tum + Sân giữa** (`twin-courtyard`)
   - **Tum vòm Địa Trung Hải** (`arch-med`)
   - **Sân thượng mở + Giàn lam** (`open-pergola`)
3. Quan sát **Bản vẽ xem trước 2D trực tiếp** ngay bên dưới để kiểm tra vị trí từng khối (màu xanh dương: khối phòng kín; xanh lá: bồn cây; vàng: giàn lam; xám: bồn nước).
4. Chỉnh tọa độ trong ô JSON nếu muốn → bấm **Lưu**. Nếu có lỗi tọa độ hoặc vượt giới hạn, hệ thống sẽ báo chi tiết từng dòng và **chặn lưu** để bảo vệ bản vẽ 3D.

### B. Hệ tọa độ chuẩn hóa (`0.0 → 1.0`)

Mọi tọa độ khối được nhập theo **tỷ lệ của mặt bằng tầng tum** (tự động nhân theo chiều rộng & chiều sâu thật của ngôi nhà):
- **`x1`, `x2`** (Trục ngang): `0.0` = mép **trái**, `1.0` = mép **phải**.
- **`z1`, `z2`** (Trục sâu): `0.0` = mép **sau nhà**, `1.0` = mép **mặt tiền (trước nhà)**.

### C. Các loại khối (`kind`) & kiểu mái (`roof`) hỗ trợ

| `kind` | Ý nghĩa trong 3D | Thuộc tính tùy chọn |
| :--- | :--- | :--- |
| **`enclosure`** | Khối phòng Tum kín (có tường, cửa kính mở ra sân, mái riêng) | `roof`: `flat` (mái bằng), `shed-left` / `shed-right` / `shed-front` / `shed-back` (mái lệch 1 mái theo hướng), `japanese` (mái Nhật), `thai` (mái Thái), `arch` (mái vòm cong)<br>`height_m`: chiều cao `2.2` – `4.2` m (mặc định `3.0`)<br>`overhang_m`: độ đua mái `0.0` – `1.2` m (mặc định `0.35`)<br>`door_side`: `auto` \| `front` \| `back` \| `left` \| `right` \| `none`<br>`wall_color` / `roof_color`: mã màu hex (VD: `#334155`) |
| **`pergola`** | Giàn lam che nắng (gỗ / nhôm) có trụ đỡ, không che kín bầu trời | `height_m`: cao độ giàn lam (`2.2` – `4.2` m)<br>`slats`: số thanh lam (`3` – `16`)<br>`color`: mã màu hex (VD: `#92400e`) |
| **`planter`** | Bồn cây sân thượng xây gạch/bê tông kèm cây xanh | `height_m`: chiều cao bồn (`0.3` – `1.2` m, mặc định `0.55`)<br>`color`: màu thành bồn |
| **`water_tank`** | Bồn nước inox đặt trên khung chân kỹ thuật | `color`: màu thân bồn (mặc định inox `#cbd5e1`) |

### D. Ràng buộc an toàn hệ thống tự kiểm tra khi Lưu

- Tối đa **6 khối (`blocks`)** cho một mẫu Tum/Mái.
- Tọa độ hợp lệ: `0.0 ≤ x1 < x2 ≤ 1.0` và `0.0 ≤ z1 < z2 ≤ 1.0` (không tràn ra ngoài lô đất).
- Khối phòng kín (`enclosure`) phải rộng và sâu tối thiểu **`0.18`** (18% sàn) để đảm bảo không gian đi lại bên trong.
- Chiều cao `height_m` nằm trong **`2.2` – `4.2` m** (riêng `planter` là `0.3` – `1.2` m); độ đua mái `overhang_m` trong **`0.0` – `1.2` m**.

### E. Ví dụ JSON đầy đủ (Tum mái lệch + Giàn lam + Bồn cây)

```json
{
  "open_only": false,
  "has_pergola": true,
  "roof_style": "shed-right",
  "blocks": [
    {
      "kind": "enclosure",
      "label": "Tum mái lệch",
      "x1": 0.04, "x2": 0.96, "z1": 0.04, "z2": 0.44,
      "height_m": 3.1,
      "roof": "shed-right",
      "overhang_m": 0.45,
      "door_side": "front"
    },
    {
      "kind": "pergola",
      "label": "Giàn lam sân trước",
      "x1": 0.06, "x2": 0.94, "z1": 0.48, "z2": 0.78,
      "height_m": 2.9,
      "slats": 8
    },
    {
      "kind": "planter",
      "label": "Bồn cây mặt tiền",
      "x1": 0.06, "x2": 0.94, "z1": 0.86, "z2": 0.96,
      "height_m": 0.55
    }
  ]
}
```
