# ĐẶC TẢ HỆ THỐNG QUẢN LÝ CÔNG TRÌNH NHÀ THẦU & MA TRẬN PHÂN QUYỀN (TỔNG HỢP ĐỢT 1 – 2 – 3)

**Dự án:** Ngôi Nhà Số (`house_studio`: `ai-house-api` + `ai-house-demo`)  
**Ngày cập nhật:** 29/12/2026  
**Phạm vi:** Toàn bộ phân hệ Quản lý Công trình (`/company`), Trang Tiến độ Chủ nhà (`/tien-do/:token`), Cổng Quản trị Gói & Phân quyền (`/admin`), và đồng bộ khép kín với Studio 3D (`/studio`).

---

## 1. Tổng quan Luồng Nghiệp vụ Khép kín

Hệ thống xây dựng một quy trình khép kín **4 bước** dành cho Công ty xây dựng / Nhà thầu, tách biệt hoàn toàn quyền hạn với Quản trị hệ thống và Chủ nhà:

```mermaid
flowchart LR
    S1["1. Thiết kế 3D & AI\n(/studio)\nDùng Đơn giá + Vật phẩm riêng"] --> S2["2. Khai báo Công trình\n(/company)\nTự tính dự toán & tích chọn mốc chuẩn"]
    S2 --> S3["3. Thi công & Kiểm soát\nTiến độ · Kéo thả mốc · Ảnh nghiệm thu\nSổ Thu-Chi · Phát sinh (+/-)"]
    S3 --> S4["4. Minh bạch & Quyết toán\nLink Chủ nhà (chỉ xem)\nIn Phiếu Quyết toán & Báo cáo Lãi/Lỗ"]
```

---

## 2. Tổng hợp Đầy đủ 3 Đợt Triển khai

### 2.1. Đợt 1 — Nền tảng Quản lý Công trình, Danh bạ, Tài chính & Ma trận Phân quyền
1. **Cổng Quản lý Công trình (`/company`)** tách biệt cho Nhà thầu và Quản trị viên:
   - **Tổng quan (Dashboard)**: 4 thẻ KPI (Công trình đang làm, Tổng tiền vào, Tổng tiền ra & dòng tiền ròng, Công nợ cần thu), nhắc việc mốc trễ/sắp tới trong 7 ngày, hiển thị thanh hạn mức gói dịch vụ.
   - **Quản lý Công trình**: tạo nhiều công trình song song, chọn hình thức thi công (*Xây nhà trọn gói*, *Thi công phần thô*, *Hoàn thiện nội thất*, *Sửa chữa / Cải tạo*), ngày khởi công – hoàn thiện dự kiến, giá trị hợp đồng, dự chi vốn, chỉ huy trưởng, gắn link thiết kế 3D hoặc link hồ sơ bản vẽ.
   - **Khai báo nhiều Nhà cung cấp & Đội thợ**: chọn 1 hoặc nhiều nhà cung cấp VLXD / đội thợ ngay khi tạo công trình, có nút **Thêm nhanh Khách hàng / Nhà cung cấp** ngay trong form mà không cần rời trang.
2. **Bộ mốc thi công chuẩn ngành xây dựng Việt Nam**:
   - Tự động sinh đủ mốc theo đúng **Hình thức thi công** và **Số tầng** (`1..10` tầng) và tự nội suy ngày dự kiến (động thổ, đổ móng, đổ sàn/mái từng tầng, cất nóc, xây tô, điện nước, hoàn thiện, bàn giao).
   - **Tích chọn danh sách mốc ngay khi khai báo công trình mới** (mặc định tích chọn tất cả, có nút *Chọn tất cả / Bỏ chọn hết*, hiển thị nhãn giai đoạn và % thu tiền gợi ý).
   - **Lịch trình thông minh (Dự kiến vs Thực tế)**: tự động tính lệch ngày (`Trễ X ngày` / `Sớm X ngày`), hỗ trợ **dịch chuyển dây chuyền (Cascade Shift)** khi 1 mốc bị chậm, và tách bạch rõ **Trạng thái thi công** với **Trạng thái thu tiền** (`Chưa thu` / `Mới thu 1 phần` / `Đã thu đủ`).
   - **Kéo thả đổi thứ tự các mốc thi công** (trên máy tính kéo tay cầm `⠿`, trên điện thoại bấm nút `▲` / `▼`) và đồng bộ tức thì thứ tự sang trang gửi chủ nhà.
3. **Danh bạ Khách hàng & Đối tác (`my_contacts`)**:
   - Phân 3 vai trò: *Khách hàng*, *Nhà cung cấp*, *Đội thợ / Thầu phụ*.
   - Hỗ trợ lưu khách ngoài (`guest`) hoặc tìm kiếm & liên kết với tài khoản Chủ nhà đã đăng ký (`linked_user` — chỉ tìm trong nhóm `USER`, tuyệt đối không lộ danh sách tài khoản quản trị hay công ty khác).
4. **Sổ sách Thu – Chi & Dòng tiền**:
   - Hai nút lớn dễ thao tác: **+ GHI TIỀN VÀO** và **− GHI TIỀN RA**; đọc số tiền thành chữ tiếng Việt tự động.
   - Biểu đồ tỷ trọng chi phí theo hạng mục, cảnh báo âm dòng tiền / vượt ngân sách dự chi, xuất bảng tính Excel/CSV.
   - **Phiếu thu 1 chạm theo mốc**: hoàn thành mốc có gắn đợt thanh toán sẽ tự gợi ý lập phiếu thu đúng số tiền theo % hợp đồng.
5. **Hệ thống Gói dịch vụ & Ma trận Phân quyền (chuẩn LMS-AI)**:
   - Tạo 2 bảng `plans` và `subscriptions`, seed sẵn 5 gói mặc định, kèm tab **Gói & Phân quyền** trong `/admin` (chỉ hiển thị với `ADMIN` tổng).

---

### 2.2. Đợt 2 — Nghiệm thu Hiện trường, Phụ lục Phát sinh & Cổng Chủ nhà (Chỉ xem)
1. **Ảnh nghiệm thu hiện trường & Ảnh hóa đơn**:
   - Tải trực tiếp nhiều ảnh hiện trường cho từng mốc thi công (đổ móng, nghiệm thu thép, đổ mái, điện nước...), xem phóng to (Lightbox), xóa ảnh.
   - Đính kèm ảnh hóa đơn / ủy nhiệm chi vào từng khoản Thu – Chi.
2. **Phụ lục Phát sinh Tăng / Giảm (`project_variations`)**:
   - Ghi nhận chi tiết từng hạng mục phát sinh tăng (`+`) hoặc giảm trừ (`−`), trạng thái (*Chờ duyệt* / *Đã duyệt* / *Từ chối*), duyệt nhanh 1 chạm.
   - Tự động cộng dồn vào **Tổng giá trị Hợp đồng sau điều chỉnh** và **Công nợ Chủ nhà còn phải đóng**.
3. **Cổng Chủ nhà theo dõi tiến độ (`/tien-do/:token` & trong `/profile`)**:
   - Mỗi công trình có `client_share_token` riêng để nhà thầu bấm **Gửi link Chủ nhà**.
   - Nếu chủ nhà được liên kết tài khoản qua `my_contacts.user_id`, vào trang cá nhân `/profile` sẽ tự thấy mục **Tiến độ xây nhà của tôi**.
   - **Bảo mật tuyệt đối**: chỉ hiển thị tiến độ các mốc, ảnh nghiệm thu, phụ lục phát sinh đã duyệt và lịch sử chủ nhà đã đóng tiền; **ẩn hoàn toàn** sổ chi nội bộ, giá vốn, nhà cung cấp và biên lợi nhuận nhà thầu.

---

### 2.3. Đợt 3 — Đơn giá riêng, Kho Vật phẩm & Mặt tiền riêng, Khép kín Báo giá – Quyết toán
1. **Bảng Đơn giá dự toán riêng của Công ty**:
   - Gộp thành **1 bảng duy nhất** thân thiện: sửa mục bất kỳ tự động lưu thành đơn giá riêng của công ty (`owner_company_id`), chưa sửa sẽ tự động dùng đơn giá chuẩn hệ thống; có nút **Mặc định** để quay lại giá gốc.
   - Tự động áp dụng ngay vào công thức tính dự toán trên **Studio 3D** và trang **Chi tiết thiết kế**.
2. **Kho Vật phẩm, Vật liệu & Mặt tiền riêng (`/api/v1/company/catalog`)**:
   - Tab **`Vật phẩm & Mặt tiền`** ngay trong `/company`: cho phép tạo mới hoặc tùy chỉnh đồ nội thất 3D, vật liệu (giấy dán, gạch sàn, trần, mái, cầu thang) và **Mẫu Mặt tiền riêng** bằng bộ chọn tiếng Việt trực quan (không cần gõ JSON).
   - Hỗ trợ tải ảnh đại diện, file mô hình 3D (`.glb`/`.gltf`), gắn **Đơn giá dự toán** trực tiếp hoặc liên kết mục trong Bảng Đơn giá, và nút **`Xem 3D`** trực tiếp bằng `AdminAsset3DPreviewModal`.
   - Đồng bộ tức thì sang `GET /api/v1/catalog?company_id=...` (ưu tiên bản tùy chỉnh của công ty, không hiển thị trùng lặp) và tự động nạp vào Studio 3D.
3. **Khép kín Thiết kế 3D → Báo giá Công trình → In Quyết toán**:
   - Khi chọn bản thiết kế 3D lúc khai báo công trình mới (`GET /api/v1/company/designs-picker`), hệ thống tự tính **tổng diện tích sàn** và **dự toán Trọn gói / Phần thô** theo đúng bảng đơn giá hiệu lực của công ty, cho phép bấm **Áp dụng vào giá hợp đồng** 1 chạm.
   - Bổ sung nút **`In Quyết toán`** trong chi tiết công trình với 2 mẫu in/lưu PDF tách biệt:
     - **Phiếu Quyết toán gửi Chủ nhà** (hợp đồng, phát sinh đã duyệt, lịch sử đóng tiền, tiến độ mốc, khung ký xác nhận — không chứa chi phí nội bộ).
     - **Báo cáo Thu – Chi & Lãi/Lỗ nội bộ** (đầy đủ cơ cấu vốn đã chi, dòng tiền ròng và biên lợi nhuận gộp).

---

### 2.4. Tối ưu Giao diện Mobile & Trải nghiệm Thực chiến
- **Bottom Navigation Bar** cố định đáy màn hình trên điện thoại (`Tổng quan` · `Công trình` · `Danh bạ` · `Đơn giá` · `Vật phẩm`), rút gọn header trên cùng thành 1 dòng gọn gàng.
- **Chuyển bảng sang dạng Thẻ dọc (Mobile Cards)** ở màn hình **Đơn giá dự toán** và **Sổ Thu – Chi** để không bị bóp hẹp chữ và không bị khuất nút Sửa/Xóa.
- **Lối vào nổi bật nhẹ `Quản lý công trình`** trên trang cá nhân `/profile` dành riêng cho tài khoản chủ công trình / nhà thầu.
- **Ngôn ngữ thuần xây dựng tiếng Việt**: loại bỏ toàn bộ thuật ngữ kỹ thuật, tên bảng DB hay mã vai trò khỏi giao diện người dùng cuối.

---

## 3. Kiến trúc Cơ sở dữ liệu (PostgreSQL)

### 3.1. Các bảng mới đã tạo
| Bảng | Vai trò chính | Cô lập dữ liệu |
| :--- | :--- | :--- |
| `plans` | Danh mục gói dịch vụ, mảng `features` (JSONB), hạn mức `quotas` (JSONB) | Toàn hệ thống (chỉ `ADMIN` sửa) |
| `subscriptions` | Gán gói cho từng tài khoản + ghi đè `extra_features`, `blocked_features`, `custom_quotas` | Theo `user_id` |
| `my_contacts` | Danh bạ Khách hàng, Nhà cung cấp, Đội thợ (`contact_type`: `guest`/`linked_user`, `user_id` tùy chọn) | Theo `owner_company_id` |
| `construction_projects` | Hồ sơ Công trình, `design_id`, `design_url`, `client_share_token`, hợp đồng & dự chi | Theo `owner_company_id` |
| `project_suppliers` | Liên kết nhiều-nhiều giữa Công trình và Nhà cung cấp / Đội thợ (`supply_scope`) | Theo `project_id` |
| `project_milestones` | Các mốc thi công (ngày dự kiến/thực tế, `payment_trigger_percent`, `payment_status`, `evidence_photos`, `sort_order`) | Theo `project_id` |
| `project_transactions` | Sổ sách Thu – Chi (`income`/`expense`, danh mục, `milestone_id`, `counterparty_contact_id`, `receipt_url`) | Theo `owner_company_id` |
| `project_variations` | Phụ lục phát sinh tăng/giảm (`addition`/`deduction`, `status`: `pending`/`approved`/`rejected`) | Theo `owner_company_id` |

### 3.2. Các cột & Index mở rộng trên bảng có sẵn
- `pricing_materials`: bổ sung `owner_company_id`; bỏ ràng buộc unique toàn cục trên `code`, thay bằng unique index tổ hợp `uq_pricing_materials_code_company (code, COALESCE(owner_company_id, ''))` để mỗi công ty được ghi đè đơn giá theo cùng mã chuẩn.
- `catalog_assets`: bổ sung `pricing_material_id`, `unit_price`, `owner_company_id`; lưu `metadata_json.override_slug` khi công ty tùy chỉnh một vật phẩm chuẩn để deduplicate sạch trên Studio 3D.

---

## 4. Đặc tả Bảng Phân quyền, Ma trận Tính năng & Những Thay đổi Cần thiết

### 4.1. Phân tầng 3 Vai trò (RBAC — Bắt buộc khóa cứng 2 lớp Backend & Frontend)

| Khu vực / Quyền | `ADMIN` (Quản trị tổng) | `COMPANY_ADMIN` (Công ty / Nhà thầu) | `USER` (Chủ nhà cá nhân) |
| :--- | :---: | :---: | :---: |
| Trang Quản trị Hệ thống (`/admin`, `/api/v1/admin/*`) | ✅ Toàn quyền | ❌ **Bị chặn 403** | ❌ **Bị chặn 403** |
| Cấu hình Gói & Ma trận Phân quyền (`/api/v1/plans/*` CRUD) | ✅ Toàn quyền | ❌ **Bị chặn 403** | ❌ **Bị chặn 403** |
| Cổng Quản lý Công trình (`/company`, `/api/v1/company/*`) | ✅ Xem/quản lý toàn hệ thống | ✅ **Chỉ dữ liệu công ty mình** | ❌ **Bị chặn 403** |
| Đơn giá & Vật phẩm gốc hệ thống | ✅ Sửa / Xóa | ❌ Chỉ đọc (sửa sẽ tạo bản riêng) | ❌ Chỉ đọc |
| Đơn giá & Vật phẩm riêng của công ty | ✅ Xem / Quản lý | ✅ Theo cờ gói & hạn mức | ❌ Không có |
| Trang Tiến độ Chủ nhà (`/tien-do/:token`, `/my-home-projects`) | ✅ Xem được | ✅ Gửi link cho chủ nhà | ✅ Chỉ xem tiến độ nhà mình (ẩn chi phí nội bộ) |
| Giới hạn AI & Quota | ✅ Không giới hạn (`-1`) | ⚠️ Theo `Subscription` hiệu lực | ⚠️ Theo `Subscription` hiệu lực |

> [!IMPORTANT]
> **Nguyên tắc tính quyền hiệu lực (`get_user_effective_permissions`):**
> - `effective_features = (plan.features ∪ subscription.extra_features) \ subscription.blocked_features`
> - `effective_quotas = { ...plan.quotas, ...subscription.custom_quotas }` (`-1` = không giới hạn)
> - Nếu tài khoản chưa được gán `subscription` đang `ACTIVE` → tự động fallback về gói mặc định theo vai trò (`COMPANY_STARTER` cho `COMPANY_ADMIN`, `USER_FREE` cho `USER`).

---

### 4.2. Ma trận 18 Tính năng & 6 Hạn mức Hiện có (`plan_service.py`)

| Nhóm | Key | Mô tả ngắn | `USER_FREE` | `USER_PRO` | `COMPANY_STARTER` | `COMPANY_PRO` | `COMPANY_ENTERPRISE` |
| :--- | :--- | :--- | :-: | :-: | :-: | :-: | :-: |
| **Studio 3D & AI** | `ai_house_generator` | Tạo phương án 3D bằng AI | ✅ | ✅ | ✅ | ✅ | ✅ |
| | `ai_chat_architect` | Chat chỉnh 3D với Kiến trúc sư AI | ✅ | ✅ | ✅ | ✅ | ✅ |
| | `ai_land_composite` | Ghép ảnh 3D vào đất thật AI | ✅ | ✅ | ✅ | ✅ | ✅ |
| | `irregular_lot_solver` | Thiết kế thông minh đất méo | — | ✅ | ✅ | ✅ | ✅ |
| | `premium_catalog_assets` | Vật phẩm & mặt tiền PRO | — | ✅ | ✅ | ✅ | ✅ |
| **Công trình** | `project_management` | Tạo & quản lý Công trình | — | — | ✅ | ✅ | ✅ |
| | `milestone_smart_timeline` | Lịch trình mốc thông minh | — | — | ✅ | ✅ | ✅ |
| | `project_3d_link` | Gắn thiết kế 3D vào công trình | — | — | ✅ | ✅ | ✅ |
| | `project_multi_suppliers` | Gắn nhiều Nhà cung cấp / Đội thợ | — | — | ✅ | ✅ | ✅ |
| | `milestone_evidence_photos` | Ảnh nghiệm thu hiện trường & hóa đơn | — | — | ✅ | ✅ | ✅ |
| | `client_progress_portal` | Chia sẻ tiến độ Chủ nhà (chỉ xem) | — | — | ✅ | ✅ | ✅ |
| **Tài chính & CRM** | `my_contacts_crm` | Danh bạ Khách hàng & Đối tác | — | — | ✅ | ✅ | ✅ |
| | `project_finance_ledger` | Sổ Thu – Chi & Dòng tiền | — | — | ✅ | ✅ | ✅ |
| | `milestone_payment_trigger` | Gợi ý phiếu thu 1 chạm theo mốc | — | — | — | ✅ | ✅ |
| | `project_variations` | Phụ lục phát sinh tăng/giảm (+/-) | — | — | ✅ | ✅ | ✅ |
| | `export_finance_csv` | Xuất bảng tính Sổ Thu – Chi Excel | — | — | — | ✅ | ✅ |
| **Kho riêng Công ty** | `custom_company_pricing` | Bảng đơn giá dự toán riêng | — | — | ✅ | ✅ | ✅ |
| | `custom_company_catalog` | Kho vật phẩm & mặt tiền riêng | — | — | — | ✅ | ✅ |
| **Hạn mức (Quotas)** | `max_designs` | Thiết kế 3D tối đa được lưu | `5` | `30` | `20` | `100` | `∞ (-1)` |
| | `max_projects` | Công trình thi công tối đa | `0` | `0` | `5` | `25` | `∞ (-1)` |
| | `max_contacts` | Liên hệ trong Danh bạ | `0` | `0` | `80` | `500` | `∞ (-1)` |
| | `daily_ai_renders` | Lượt AI ghép ảnh đất thật / ngày | `3` | `15` | `10` | `30` | `∞ (-1)` |
| | `max_custom_pricing_items` | Hạng mục đơn giá riêng | `0` | `0` | `20` | `80` | `∞ (-1)` |
| | `max_custom_catalog_items` | Vật phẩm & mặt tiền riêng | `0` | `0` | `5` | `60` | `∞ (-1)` |

---

### 4.3. Những Thay đổi Cần thiết / Khuyến nghị Bổ sung cho Bảng Phân quyền

Để bảng phân quyền vận hành chặt chẽ 100% ở cả Backend lẫn Frontend cho toàn bộ tính năng Đợt 1–2–3 (tránh hở cổng API khi Admin tắt cờ tính năng trên `/admin`), cần lưu ý và áp dụng đầy đủ các thay đổi sau:

#### A. Đã khóa cứng ở Backend (`require_feature` / `require_quota`)
- `POST /api/v1/company/projects` → kiểm tra `project_management` + quota `max_projects`.
- `POST /api/v1/company/contacts` → kiểm tra `my_contacts_crm` + quota `max_contacts`.
- `POST /api/v1/company/projects/{id}/transactions` → kiểm tra `project_finance_ledger`.
- `POST /api/v1/company/pricing`, `PUT /api/v1/company/pricing/{id}` → kiểm tra `custom_company_pricing` + quota `max_custom_pricing_items`.
- `POST /api/v1/company/catalog`, `PUT /api/v1/company/catalog/{id}`, `POST /api/v1/company/upload-asset` → kiểm tra `custom_company_catalog` + quota `max_custom_catalog_items`.
- `POST /api/v1/designs` (khi `status == "saved"`) → kiểm tra quota `max_designs`.

#### B. Các điểm cần bổ sung kiểm tra cờ tính năng ở Backend (để Admin tắt cờ là chặn ngay lập tức)
| Endpoint / Tính năng | Feature Key tương ứng | Trạng thái hiện tại | Thay đổi cần thực hiện |
| :--- | :--- | :--- | :--- |
| `POST /company/upload-image` & `POST .../milestones/{id}/photos` | `milestone_evidence_photos` | Chưa gọi `require_feature` ở Backend | Bổ sung `require_feature(db, current_user, "milestone_evidence_photos", ...)` trước khi lưu file |
| `POST/PUT /company/projects/{id}/variations` | `project_variations` | Chưa gọi `require_feature` ở Backend | Bổ sung `require_feature(db, current_user, "project_variations", ...)` |
| `GET /company/client-progress/{share_token}` | `client_progress_portal` | Đang mở mặc định theo token | Kiểm tra chủ công trình (`owner_company_id`) có cờ `client_progress_portal` hay không; nếu bị tắt trả `403` thông báo nhẹ nhàng |
| `POST /company/projects/{id}/suppliers` | `project_multi_suppliers` | Chưa gọi `require_feature` ở Backend | Bổ sung `require_feature(db, current_user, "project_multi_suppliers", ...)` |
| `POST /api/v1/ai/land-composite` | `ai_land_composite` + `daily_ai_renders` | Hiện dùng biến môi trường chung | Nối sang `require_feature` + `require_quota(..., "daily_ai_renders")` để hạn mức AI ghép đất đi theo đúng gói |
| Tính năng mới Đợt 3: **In Phiếu Quyết toán & Báo cáo Lãi/Lỗ** | *(Đề xuất thêm key mới)* `project_settlement_print` | Đang mở cho mọi gói công ty | Nếu muốn bán theo gói Pro/Enterprise: thêm key `project_settlement_print` vào `MASTER_FEATURE_CATALOG` và ẩn/khóa nút `In Quyết toán` trên UI theo cờ này |
| Đồng bộ `COMPANY_STARTER` với `custom_company_catalog` | `custom_company_catalog` vs `max_custom_catalog_items: 5` | Trong seed `COMPANY_STARTER`, quota đang đặt `5` nhưng mảng `features` chưa bật `custom_company_catalog` | Thống nhất lại: đặt `max_custom_catalog_items: 0` cho `COMPANY_STARTER` (để đúng thiết kế chỉ Pro/Enterprise mới tạo vật phẩm riêng), hoặc bật cờ `custom_company_catalog` nếu muốn cho Starter dùng thử 5 vật phẩm |

#### C. Đề xuất mở rộng Phân quyền Đội ngũ trong Công ty (Giai đoạn tiếp theo — Multi-user Company)
Hiện tại mỗi công ty dùng 1 tài khoản `COMPANY_ADMIN` (Chủ thầu). Khi công ty lớn lên có thêm **Kỹ sư hiện trường** và **Kế toán**, có thể mở rộng thêm bảng `company_members` (liên kết `company_owner_id` → `member_user_id` với sub-role):
- **Chủ thầu (`OWNER`)**: toàn quyền công trình, tài chính, đơn giá, kho vật phẩm, in báo cáo lãi/lỗ.
- **Kỹ sư công trường (`SITE_ENGINEER`)**: chỉ xem & cập nhật mốc thi công, tải ảnh nghiệm thu, ghi nhận phát sinh chờ duyệt (**ẩn sổ thu chi, hợp đồng và biên lợi nhuận**).
- **Kế toán (`ACCOUNTANT`)**: quản lý sổ thu chi, đối soát công nợ, xuất Excel, in phiếu quyết toán (**không xóa công trình**).

---

## 5. Danh mục Toàn bộ API Endpoints (78 OpenAPI Routes)

### 5.1. Nhóm Gói dịch vụ & Phân quyền (`/api/v1/plans`)
- `GET /api/v1/plans/me/permissions` — Quyền hiệu lực, hạn mức & số đã dùng của tài khoản hiện tại.
- `GET /api/v1/plans/public` — Danh sách gói dịch vụ công khai.
- `GET /api/v1/plans/admin/matrix` *(ADMIN)* — Toàn bộ danh mục tính năng, hạn mức, gói và danh sách tài khoản đang gán gói.
- `POST /api/v1/plans/admin/plans`, `PUT /api/v1/plans/admin/plans/{plan_id}`, `DELETE /api/v1/plans/admin/plans/{plan_id}` *(ADMIN)* — Quản lý gói.
- `POST /api/v1/plans/admin/subscriptions/assign` *(ADMIN)* — Gán gói & cấu hình ghi đè (`extra_features`, `blocked_features`, `custom_quotas`, `end_date`) cho từng tài khoản.

### 5.2. Nhóm Quản lý Công trình (`/api/v1/company`)
- **Tổng quan & Trợ giúp**: `GET /dashboard`, `GET /designs-picker`, `GET /users-search`, `POST /upload-image`, `POST /upload-asset`
- **Danh bạ**: `GET/POST /contacts`, `PUT/DELETE /contacts/{contact_id}`
- **Công trình & Nhà cung cấp**: `GET/POST /projects`, `GET/PUT/DELETE /projects/{project_id}`, `POST /projects/{project_id}/suppliers`, `DELETE /projects/{project_id}/suppliers/{link_id}`
- **Mốc thi công**: `POST /projects/{project_id}/milestones`, `PUT /projects/{project_id}/milestones/reorder`, `PUT/DELETE /projects/{project_id}/milestones/{milestone_id}`, `POST /projects/{project_id}/milestones/{milestone_id}/photos`
- **Sổ Thu – Chi**: `POST /projects/{project_id}/transactions`, `PUT/DELETE /projects/{project_id}/transactions/{tx_id}`
- **Phụ lục Phát sinh**: `POST /projects/{project_id}/variations`, `PUT/DELETE /projects/{project_id}/variations/{variation_id}`
- **Đơn giá & Vật phẩm riêng**: `GET/POST /pricing`, `PUT/DELETE /pricing/{item_id}`, `GET/POST /catalog`, `PUT/DELETE /catalog/{asset_id}`
- **Cổng Chủ nhà (Chỉ xem)**: `GET /client-progress/{share_token}`, `GET /my-home-projects`

---

## 6. Checklist Nghiệm thu (QA) & Lưu ý Triển khai

1. **Bảo mật & Phân quyền**:
   - Đăng nhập `COMPANY_ADMIN` thử vào trực tiếp `/admin` hoặc gọi `/api/v1/admin/*` → phải bị chặn **403** và không thấy nút `Admin`.
   - Đăng nhập 2 tài khoản `COMPANY_ADMIN` khác nhau → dữ liệu công trình, danh bạ, sổ thu chi, đơn giá, vật phẩm cô lập 100%.
   - Mở link `/tien-do/:token` ở trình duyệt ẩn danh → tuyệt đối không xuất hiện bất kỳ khoản chi nội bộ, nhà cung cấp hay lợi nhuận nào.
2. **Nghiệp vụ 3 Đợt**:
   - Tạo công trình mới: chọn bản thiết kế 3D → bấm áp dụng dự toán theo đơn giá công ty → bỏ tích 2 mốc trong danh sách mốc chuẩn → xác nhận tạo ra đúng số mốc đã tích.
   - Kéo thả đổi vị trí mốc trên máy tính và bấm `▲`/`▼` trên điện thoại → tải lại trang giữ nguyên thứ tự mới và đồng bộ sang link Chủ nhà.
   - Đánh dấu hoàn thành mốc có đợt thu → kiểm tra trạng thái thi công (`Hoàn thành`) tách biệt với trạng thái thu tiền (`Chưa thu` → `Mới thu 1 phần` → `Đã thu đủ`).
   - Thêm phát sinh tăng/giảm & bấm Duyệt → kiểm tra Tổng hợp đồng và Công nợ chủ nhà cập nhật ngay; bấm **In Quyết toán** kiểm tra cả 2 bản in Chủ nhà & Nội bộ.
   - Sửa 1 đơn giá & tạo 1 mẫu mặt tiền riêng trong `/company` → chuyển sang `/studio` kiểm tra mẫu mặt tiền xuất hiện ngay và bảng dự toán tính đúng theo đơn giá mới.
3. **Giao diện Mobile**:
   - Kiểm tra Bottom Bar 5 tab, danh sách Đơn giá dạng thẻ dọc, danh sách Thu – Chi dạng thẻ dọc không bị tràn ngang hay vỡ chữ.
4. **Triển khai Backend**:
   - Chỉ cần khởi động lại `ai-house-api`: hệ thống tự động chạy `create_all`, bổ sung cột/index idempotent trong `_ensure_incremental_columns()` và seed 5 gói dịch vụ mặc định (không ghi đè gói Admin đã chỉnh sửa).
