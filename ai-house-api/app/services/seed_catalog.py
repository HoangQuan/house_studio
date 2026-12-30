"""
Full Architectural Catalog Seeder:
Lưu toàn bộ đồ vật nội thất, cầu thang, tranh treo tường, thang máy, cửa, rèm, giấy dán tường, đá hoa, trần, mái & mặt tiền
vào PostgreSQL (`catalog_assets`) kèm ảnh minh họa (`/static/previews/catalog/<slug>.svg`).
"""

from pathlib import Path
from typing import TYPE_CHECKING, Any, Dict, List

from app.services.preview_generator import generate_all_preview_svgs
from app.services.seed_templates import DEFAULT_TEMPLATES, seed_default_templates

if TYPE_CHECKING:
    from sqlalchemy.orm import Session


def _asset(
    slug: str,
    asset_type: str,
    category: str,
    kind: str,
    name: str,
    description: str,
    icon: str,
    default_color: str,
    sort_order: int,
    metadata: Dict[str, Any] | None = None,
    thumbnail_url: str | None = None,
) -> Dict[str, Any]:
    return {
        "slug": slug,
        "asset_type": asset_type,
        "category": category,
        "kind": kind,
        "name": name,
        "description": description,
        "icon": icon,
        "thumbnail_url": thumbnail_url or f"/static/previews/catalog/{slug}.svg",
        "default_color": default_color,
        "metadata_json": metadata or {},
        "sort_order": sort_order,
    }


DEFAULT_CATALOG_ASSETS: List[Dict[str, Any]] = [
    # ==================== 1. CẦU THANG (5 loại) ====================
    _asset("stair-concrete", "staircase", "structure", "concrete", "Cầu thang Bê tông đúc sẵn", "Bản thang bê tông nguyên khối ép sát tường, mặt bậc đá Granite", "🪜", "#D6D1C7", 1),
    _asset("stair-wood", "staircase", "structure", "wood", "Cầu thang Gỗ sồi hiện đại", "Bậc gỗ ấm áp kết hợp lan can kính/gỗ", "🪵", "#A97D52", 2),
    _asset("stair-stone", "staircase", "structure", "stone", "Cầu thang Đá Marble", "Bậc ốp đá cẩm thạch sang trọng", "🪨", "#DCD8D0", 3),
    _asset("stair-glass", "staircase", "structure", "glass", "Cầu thang Kính cường lực", "Bậc kính trong suốt lấy sáng giếng trời", "🪟", "#8CC4DE", 4),
    _asset("stair-steel", "staircase", "structure", "steel", "Cầu thang Xương cá sắt", "Khung thép sơn tĩnh điện hiện đại", "⚙️", "#4B5563", 5),

    # ==================== 2. TRANH TREO TƯỜNG (3 mẫu nghệ thuật) ====================
    _asset("wall-art-landscape", "wall_art", "living", "wall-art-landscape", "Tranh Sơn Thủy / Phong cảnh", "Tranh treo tường khung gỗ sẫm, cảnh núi non tối giản", "🖼️", "#64748B", 10, {"isWallMounted": True}),
    _asset("wall-art-botanical", "wall_art", "living", "wall-art-botanical", "Tranh Lá Nhiệt Đới", "Tranh vẽ lá xanh phong cách Tropical tươi mát", "🌿", "#5E8C61", 11, {"isWallMounted": True}),
    _asset("wall-art-abstract", "wall_art", "living", "wall-art-abstract", "Tranh Trừu Tượng Hiện Đại", "Tranh hình học tông cam đất & xanh than sang trọng", "🎨", "#D97706", 12, {"isWallMounted": True}),

    # ==================== 3. THANG MÁY & KẾT CẤU CỬA / TƯỜNG ====================
    _asset("item-elevator", "furniture", "structure", "elevator", "Thang máy gia đình", "Lồng thang kính cường lực khung inox, cửa lùa đóng/mở", "🛗", "#CBD5E1", 20, {"hasPower": True}),
    _asset("item-wall-custom", "furniture", "structure", "wall-custom", "Bức tường ngăn mới", "Dựng thêm tường, kéo dài và đục lối đi tự do", "🧱", "#F3EFE7", 21, {"hasPower": True}),
    _asset("item-partition-slat", "furniture", "structure", "partition-slat", "Vách lam gỗ CNC", "Vách ngăn trang trí thoáng sáng giữa khách & bếp", "🪵", "#A67C52", 22),
    _asset("item-partition-glass", "furniture", "structure", "partition-glass", "Vách kính cường lực", "Vách ngăn kính khung nhôm thoáng sáng hiện đại", "🪟", "#2B3038", 22),
    _asset("item-partition-gypsum", "furniture", "structure", "partition-gypsum", "Vách ngăn thạch cao", "Vách thạch cao phẳng mịn kèm len chân tường", "⬜", "#F5F3EE", 22),
    _asset("item-partition-brick", "furniture", "structure", "partition-brick", "Vách tường gạch", "Tường gạch xây mộc/gạch thẻ có mạch vữa nổi khối", "🧱", "#B35B3F", 22),
    _asset("item-door-single", "furniture", "structure", "door-single", "Cửa đi 1 cánh", "Tự bám tường, chọn 4 chất liệu, đóng/mở quay hoặc trượt", "🚪", "#8B6342", 23, {"isDoor": True, "isWallMounted": True}),
    _asset("item-door-double", "furniture", "structure", "door-double", "Cửa đôi 2 cánh", "Cửa mặt tiền hoặc cửa thông phòng rộng", "🚪", "#374151", 24, {"isDoor": True, "isWallMounted": True}),
    _asset("item-window-custom", "furniture", "structure", "window-custom", "Cửa sổ kính 2 cánh", "Kéo thả vị trí dọc tường, đóng/mở, đổi màu khung & kính", "🪟", "#64748B", 25, {"isWindow": True, "isWallMounted": True}),
    _asset("item-curtain-fabric", "furniture", "structure", "curtain-fabric", "Rèm vải 2 lớp", "Tự gắn lên cửa sổ đang chọn, vén mở hoặc kéo kín", "🪟", "#D6CFC3", 26, {"isCurtain": True, "isWallMounted": True}),
    _asset("item-curtain-blind", "furniture", "structure", "curtain-blind", "Rèm cuốn cầu vồng", "Rèm cuốn gọn hiện đại, kéo lên/xuống", "🪟", "#C4B9A8", 27, {"isCurtain": True, "isWallMounted": True}),

    # ==================== 4. PHÒNG KHÁCH & BẾP ====================
    _asset("item-sofa-set", "furniture", "living", "sofa-set", "Bộ Sofa & Bàn trà", "Sofa chữ L hiện đại có thể đổi màu bọc vải/da", "🛋️", "#6E7B85", 30),
    _asset("item-tv-wall", "furniture", "living", "tv-wall", "Smart TV Treo tường", "Tivi 75 inch treo tường gọn gàng, bật/tắt đổi kênh", "📺", "#1E293B", 31, {"hasPower": True}),
    _asset("item-tv-rolling", "furniture", "living", "tv-rolling", "TV Kệ bánh xe di động", "Tivi gắn giá đẩy di động linh hoạt mọi phòng", "📺", "#334155", 32, {"hasPower": True}),
    _asset("item-tv-set", "furniture", "living", "tv-set", "TV kèm Kệ tủ gỗ", "Combo Tivi và kệ tủ trang trí phòng khách", "📺", "#8F6B48", 33, {"hasPower": True}),
    _asset("item-dining-set", "furniture", "living", "dining-set", "Bộ Bàn ăn gia đình", "Bàn ăn 6 ghế đặt sát sàn phòng bếp", "🍽️", "#9C7551", 34),
    _asset("item-altar-cabinet", "furniture", "living", "altar-cabinet", "Tủ thờ gia tiên", "Án gian gỗ gụ kèm bàn cơm, lư hương đồng & đèn thờ", "🏮", "#6B3E26", 34, {"hasPower": True}),
    _asset("item-wine-cabinet", "furniture", "living", "wine-cabinet", "Tủ rượu cánh kính LED", "Tủ trưng bày rượu vang gỗ óc chó, cánh kính & đèn LED âm tủ", "🍷", "#4A2E1B", 34, {"hasPower": True}),
    _asset("item-bookshelf", "furniture", "living", "bookshelf", "Tủ sách gỗ nhiều tầng", "Kệ sách đứng chỉnh được chiều rộng", "📚", "#8F6A47", 35),
    _asset("item-fridge", "furniture", "living", "fridge", "Tủ lạnh 2 cánh", "Điều chỉnh cỡ từ mini đến Side-by-side", "🧊", "#CBD5E1", 36),
    _asset("item-ac-unit", "furniture", "living", "ac-unit", "Điều hòa Inverter", "Treo tường, bật/tắt hiển thị 24°C", "❄️", "#F8FAFC", 37, {"hasPower": True}),
    _asset("item-plant-pot", "furniture", "living", "plant-pot", "Chậu cây cảnh nội thất", "Tạo điểm nhấn xanh mát cho góc phòng", "🪴", "#5A8455", 38),

    # ==================== 5. PHÒNG NGỦ ====================
    _asset("item-double-bed", "furniture", "bedroom", "double-bed", "Giường đôi Master", "Giường hiện đại kèm tab đầu giường, đổi màu chăn ga", "🛏️", "#A38F78", 40),
    _asset("item-bunk-bed", "furniture", "bedroom", "bunk-bed", "Giường tầng trẻ em", "Giường 2 tầng gỗ sồi tối ưu diện tích", "🛏️", "#8B6342", 41),
    _asset("item-wardrobe", "furniture", "bedroom", "wardrobe", "Tủ quần áo gỗ", "Tủ đứng 3 cánh gọn gàng cho phòng ngủ", "🚪", "#B59776", 42),
    _asset("item-wardrobe-glass", "furniture", "bedroom", "wardrobe-glass", "Tủ áo cánh kính LED", "Tủ quần áo cao cấp cánh kính có đèn LED bên trong", "✨", "#52525B", 43, {"hasPower": True}),
    _asset("item-vanity-desk", "furniture", "bedroom", "vanity-desk", "Bàn trang điểm gương LED", "Bàn phấn kèm ghế đôn & đèn gương", "🪞", "#E7DDD0", 44, {"hasPower": True}),
    _asset("item-study-desk", "furniture", "bedroom", "study-desk", "Bàn làm việc / học tập", "Bàn gỗ kèm ghế văn phòng", "💻", "#9E7A56", 45),

    # ==================== 6. NHÀ VỆ SINH ====================
    _asset("item-toilet", "furniture", "bathroom", "toilet", "Bồn cầu liền khối", "Sứ trắng cao cấp, chỉnh được kích thước", "🚽", "#FFFFFF", 50),
    _asset("item-sink-vanity", "furniture", "bathroom", "sink-vanity", "Tủ Lavabo & Gương LED", "Bộ chậu rửa mặt kèm tủ gỗ & gương sáng", "🚰", "#B58A5E", 51, {"hasPower": True}),
    _asset("item-sink-only", "furniture", "bathroom", "sink-only", "Bồn rửa mặt treo tường", "Lavabo sứ nhỏ gọn tối ưu WC hẹp", "🚰", "#F8FAFC", 52),
    _asset("item-wall-mirror", "furniture", "bathroom", "wall-mirror", "Gương treo tường LED", "Gương tròn/oval có viền LED hắt sáng", "🪞", "#E0F2FE", 53, {"hasPower": True}),
    _asset("item-shower-head", "furniture", "bathroom", "shower-head", "Vòi hoa sen đứng", "Sen cây inox cao cấp, bật/tắt xả nước", "🚿", "#94A3B8", 54, {"hasPower": True}),
    _asset("item-shower-glass", "furniture", "bathroom", "shower-glass", "Vách kính phòng tắm", "Cabin tắm kính cường lực ngăn nước", "🚿", "#BAE6FD", 55, {"hasPower": True}),
    _asset("item-bathtub", "furniture", "bathroom", "bathtub", "Bồn tắm nằm", "Bồn tắm sứ thư giãn, kéo chỉnh kích thước lớn nhỏ", "🛁", "#FFFFFF", 56),
    _asset("item-washing-machine", "furniture", "bathroom", "washing-machine", "Máy giặt cửa trước", "Đặt trong phòng giặt hoặc sân thượng Tum, bật/tắt được", "🫧", "#E2E8F0", 57, {"hasPower": True}),
    _asset("item-water-tank", "furniture", "bathroom", "water-tank", "Bồn nước / Bể nước dự trữ", "Bồn inox hoặc bể nước đặt sân thượng / mái Tum", "🛢️", "#CBD5E1", 58),
    _asset("item-drying-rack", "furniture", "bathroom", "drying-rack", "Giàn phơi quần áo inox", "Giàn phơi 2 thanh đặt sân phơi / sân thượng mở", "👕", "#94A3B8", 59),
    _asset("item-terrace-table-set", "furniture", "living", "terrace-table-set", "Bộ bàn ghế sân thượng", "Bàn tròn gỗ ngoài trời kèm 2 ghế thư giãn đặt sân thượng / ban công", "🪑", "#92400E", 60),
    _asset("item-pool-indoor-lap", "furniture", "living", "pool-indoor-lap", "Bể bơi trong nhà gạch Mosaic", "Bể bơi chữ nhật ốp gạch mosaic xanh ngọc, có bậc bước xuống nước, đặt được trên tầng 2 hoặc sân vườn", "🏊", "#0EA5E9", 61),
    _asset("item-pool-glass-infinity", "furniture", "living", "pool-glass-infinity", "Bể bơi vách kính tràn viền", "Bể bơi hiện đại có thành kính cường lực trong suốt sang trọng cho biệt thự / nhà phố cao cấp", "🏊", "#06B6D4", 62),
    _asset("item-pool-jacuzzi-spa", "furniture", "living", "pool-jacuzzi-spa", "Bể sục Jacuzzi & Spa thư giãn", "Bồn sục thủy lực viền gỗ ấm áp kèm bậc bước, rất hợp phòng gym & sân thượng", "♨️", "#38BDF8", 63),
    _asset("item-pool-garden-mini", "furniture", "living", "pool-garden-mini", "Bể bơi sân vườn tiểu cảnh", "Hồ bơi mini viền đá tự nhiên kèm cây xanh cho sân trước hoặc sân thượng", "🌴", "#14B8A6", 64),
    _asset("item-wooden-pavilion", "furniture", "living", "wooden-pavilion-unit", "Nhà sàn gỗ cột lim & sập trà", "Không gian nhà sàn bằng gỗ truyền thống: sàn gỗ nâng có bậc bước, cột gỗ, lan can con tiện, mái ngói & bàn trà", "🏯", "#7C4A27", 65),

    # ==================== 7. KIỂU MÁI NHÀ & TẦNG TUM TƯƠNG TÁC (THAM SỐ CẤU TRÚC — KHÔNG DÙNG .GLB) ====================
    _asset(
        "roof-flat",
        "roof",
        "structure",
        "flat",
        "Mái bằng hiện đại",
        "Mái đổ bê tông phẳng có lan can bảo vệ 1,1m và giàn lam nhẹ",
        "🏢",
        "#E5E0D5",
        85,
        {"roof_style": "flat", "slope_ratio": 0.0, "overhang_m": 0.15},
    ),
    _asset(
        "roof-japanese",
        "roof",
        "structure",
        "japanese",
        "Mái Nhật 4 dốc",
        "Mái dốc nhẹ 4 phía văng rộng, sang trọng chuẩn biệt thự vườn",
        "🏯",
        "#3F4956",
        86,
        {"roof_style": "japanese", "slope_ratio": 0.24, "overhang_m": 0.65},
    ),
    _asset(
        "roof-thai",
        "roof",
        "structure",
        "thai",
        "Mái Thái chữ A dốc cao",
        "Mái dốc cao thoát nước nhanh, chống nóng tốt cho khí hậu Việt Nam",
        "🏡",
        "#7F3828",
        87,
        {"roof_style": "thai", "slope_ratio": 0.36, "overhang_m": 0.6},
    ),
    _asset(
        "roof-half-terrace",
        "roof",
        "structure",
        "half-terrace",
        "Mái lửng (Nửa mái + Sân phơi)",
        "Nửa trước mái dốc Nhật sang trọng, nửa sau sân phơi thoáng gió có lan can",
        "🌤️",
        "#4B5563",
        88,
        {"roof_style": "half-terrace", "slope_ratio": 0.24, "overhang_m": 0.55},
    ),
    _asset(
        "roof-tum-terrace",
        "roof",
        "structure",
        "tum-terrace",
        "Tầng Tum + Sân thượng mở rộng",
        "Tầng trên cùng dạng khối Tum gọn kết hợp sân thượng rộng trồng cây & phơi đồ",
        "🏠",
        "#F5F0E6",
        89,
        {"roof_style": "tum-terrace", "slope_ratio": 0.0, "overhang_m": 0.3},
    ),
    _asset(
        "tum-rear-open",
        "tum",
        "structure",
        "rear-open",
        "Tum sau + Sân trước rộng",
        "Tum gọn phía sau 38%, sân mở 62% trồng cây & phơi đồ (thêm/xóa phòng tự do)",
        "🏠",
        "#F5F0E6",
        90,
        {"tum_position": "rear", "tum_depth_ratio": 0.38, "tum_roof": "flat", "has_pergola": False, "has_water_tank": True},
    ),
    _asset(
        "tum-open-stairbox",
        "tum",
        "structure",
        "open-stairbox",
        "Sân thượng mở 100% (Chỉ hộp thang, không mái)",
        "Không gian sân thượng thoáng hoàn toàn để trồng cây, phơi đồ, đặt máy giặt & tự dựng vách",
        "☀️",
        "#E5E0D5",
        91,
        {"tum_position": "stair-only", "tum_depth_ratio": 0.24, "tum_roof": "none", "has_pergola": False, "has_water_tank": False},
    ),
    _asset(
        "tum-pergola-garden",
        "tum",
        "structure",
        "pergola-garden",
        "Tum + Giàn lam Pergola sân vườn",
        "Khối tum gọn kèm giàn lam gỗ che nắng bán phần trên sân thượng trước",
        "🌿",
        "#C8A680",
        92,
        {"tum_position": "rear", "tum_depth_ratio": 0.36, "tum_roof": "flat", "has_pergola": True, "has_water_tank": True},
    ),
    _asset(
        "tum-japanese",
        "tum",
        "structure",
        "japanese-tum",
        "Tum mái Nhật 4 dốc + Sân thoáng",
        "Khối tum lợp mái Nhật 4 dốc sang trọng + khoảng sân thượng trước trồng cây",
        "⛩️",
        "#475569",
        93,
        {"tum_position": "rear", "tum_depth_ratio": 0.38, "tum_roof": "japanese", "has_pergola": False, "has_water_tank": False},
    ),
    _asset(
        "tum-center-split",
        "tum",
        "structure",
        "center-split",
        "Tum giữa (Sân trà trước + Sân phơi sau)",
        "Khối tum đặt giữa nhà, tách sân vườn phía trước và sân giặt phơi phía sau",
        "↔️",
        "#F5F0E6",
        94,
        {"tum_position": "center", "tum_depth_ratio": 0.38, "tum_roof": "flat", "has_pergola": False, "has_water_tank": True},
    ),
    _asset(
        "tum-corner-l",
        "tum",
        "structure",
        "corner-l",
        "Tum góc chữ L siêu thoáng",
        "Khối tum gọn góc phải, mở rộng sân thượng hình chữ L cực rộng",
        "📐",
        "#F5F0E6",
        95,
        {"tum_position": "corner-l", "tum_depth_ratio": 0.36, "tum_roof": "flat", "has_pergola": False, "has_water_tank": True},
    ),
    _asset(
        "tum-wooden-stilt",
        "tum",
        "structure",
        "wooden-stilt-tum",
        "Tum + Nhà sàn bằng gỗ mái ngói",
        "Tầng thượng kết hợp gian thờ & nhà sàn gỗ truyền thống (sàn gỗ nâng, cột gỗ, lan can con tiện, mái ngói)",
        "🏯",
        "#7C4A27",
        96,
        {"tum_position": "rear", "tum_depth_ratio": 0.38, "tum_roof": "wooden-stilt", "has_pergola": False, "has_water_tank": False},
    ),
    _asset(
        "tum-wooden-tea-pavilion",
        "tum",
        "structure",
        "wooden-tea-pavilion",
        "Tum + Chòi trà gỗ sân thượng",
        "Khối tum gọn kết hợp chòi nhà gỗ thưởng trà thoáng mát trên tầng cao nhất",
        "🍵",
        "#8B5A2B",
        97,
        {"tum_position": "rear", "tum_depth_ratio": 0.36, "tum_roof": "wooden-tea", "has_pergola": True, "has_water_tank": False},
    ),

    # ==================== 7. GIẤY DÁN TƯỜNG, ĐÁ HOA & TRẦN NHÀ ====================
    _asset("wp-vertical-wood", "wallpaper", "finish", "vertical-wood", "Ốp lam gỗ sọc đứng", "Tạo chiều cao & vẻ ấm cúng sang trọng", "🪵", "#C8A680", 60),
    _asset("wp-botanical", "wallpaper", "finish", "botanical", "Giấy dán lá Nhiệt đới", "Họa tiết thiên nhiên dịu mắt cho phòng khách/ngủ", "🌿", "#DCE5D8", 61),
    _asset("wp-geometric-gold", "wallpaper", "finish", "geometric-gold", "Giấy dán Hình học Vàng kim", "Đường nét tân cổ điển nhẹ nhàng", "✨", "#EFE7D6", 62),
    _asset("wp-linen-weave", "wallpaper", "finish", "linen-weave", "Giấy dán Vải Linen kem", "Bề mặt dệt vải mịn tối giản", "🧵", "#EDE7DC", 63),
    _asset("wp-brick-white", "wallpaper", "finish", "brick-white", "Gạch thẻ trắng Scandinavian", "Phong cách Bắc Âu trẻ trung", "🧱", "#F2F0EC", 64),

    _asset("tile-marble-white", "floor_tile", "finish", "marble-white", "Đá Marble Trắng vân mây", "Sáng rộng & sang trọng cho phòng khách", "⬜", "#F3F2EE", 70),
    _asset("tile-ceramic-cream", "floor_tile", "finish", "ceramic-cream", "Gạch Ceramic Kem 60×60", "Tông kem ấm dễ phối nội thất", "🟨", "#EFE7D8", 71),
    _asset("tile-marble-grey", "floor_tile", "finish", "marble-grey", "Đá Marble Xám hiện đại", "Chống bám bẩn, vẻ đẹp tối giản", "⬛", "#CFD3D6", 72),
    _asset("tile-terrazzo", "floor_tile", "finish", "terrazzo", "Đá mài Terrazzo hạt", "Cá tính hiện đại kiểu quán café/resort", "🪨", "#E3DDD2", 73),
    _asset("tile-wood-oak", "floor_tile", "finish", "wood-oak", "Sàn gỗ Sồi tự nhiên", "Ấm chân, phù hợp phòng ngủ & sinh hoạt chung", "🪵", "#C49E72", 74),

    _asset("ceil-flat-gypsum", "ceiling", "finish", "flat-gypsum", "Trần thạch cao phẳng", "Gọn gàng, tối ưu chiều cao phòng", "⬜", "#F7F5F0", 80),
    _asset("ceil-tray-led", "ceiling", "finish", "tray-led", "Trần giật cấp hắt LED", "Ánh sáng hắt khe sang trọng", "💡", "#EFECE4", 81),
    _asset("ceil-wood-slat", "ceiling", "finish", "wood-slat", "Trần lam gỗ ấm áp", "Phong cách nhiệt đới / Japandi", "🪵", "#B68C5F", 82),
    _asset("ceil-coffered", "ceiling", "finish", "coffered", "Trần ô phào Tân cổ điển", "Tạo chiều sâu sang trọng cho phòng khách lớn", "🏛️", "#F2ECE1", 83),
    _asset("ceil-linear-magnetic", "ceiling", "finish", "linear-magnetic", "Trần Ray nam châm & LED tuyến tính", "Hệ ray nam châm đen mờ âm trần kết hợp dải LED & đèn rọi hiện đại", "⚡", "#181C22", 84, {"access_tier": "paid"}, "/static/previews/catalog/ceil-linear-magnetic.webp"),
    _asset("ceil-gold-trim-neoclassic", "ceiling", "finish", "gold-trim-neoclassic", "Trần Tân cổ điển chỉ vàng Luxury", "Giật cấp hắt LED viền chỉ kim loại mạ vàng đồng 2 lớp đẳng cấp", "👑", "#D4AF5A", 85, {"access_tier": "paid"}, "/static/previews/catalog/ceil-gold-trim-neoclassic.webp"),
    _asset("ceil-starry-sky", "ceiling", "finish", "starry-sky", "Trần sao băng hắt sáng", "Trần tối sâu điểm xuyết 48 điểm sợi quang ánh sao kết hợp khe hắt LED", "🌌", "#0B1324", 86, {"access_tier": "paid"}, "/static/previews/catalog/ceil-starry-sky.webp"),
    _asset("ceil-curved-wave-led", "ceiling", "finish", "curved-wave-led", "Trần vòm giật cấp LED uốn", "Vòng giật cấp elip mềm mại kèm dải LED halo & viền chỉ vàng champagne", "✨", "#EFECE4", 87, {"access_tier": "paid"}, "/static/previews/catalog/ceil-curved-wave-led.webp"),

    # ==================== 8. MẶT TIỀN NGHỆ THUẬT TƯƠNG TÁC (10 mẫu tham số) ====================
    _asset(
        "facade-modern-box",
        "facade",
        "exterior",
        "modern-box",
        "Mặt tiền Hiện đại Vuông vắn",
        "Hình khối sắc nét, cửa kính lớn & lan can kính cường lực tối giản",
        "🏢",
        "#F4F3EE",
        100,
        {
            "base_style": "modern-box",
            "short_label": "Hiện đại",
            "railing_style": "glass",
            "shading_type": "none",
            "cladding_material": "none",
            "column_style": "minimal",
            "has_led_trim": False,
            "has_planter_box": False,
            "accent_color": "#4A5568",
            "access_tier": "free",
        },
    ),
    _asset(
        "facade-tropical-curved",
        "facade",
        "exterior",
        "tropical-curved",
        "Mặt tiền Nhiệt đới Bo cong",
        "Mảng chắn nắng bo cong mềm mại, ô thoáng hình lá & giàn lam pergola",
        "🌿",
        "#F3EFE6",
        101,
        {
            "base_style": "tropical-curved",
            "short_label": "Bo cong",
            "railing_style": "iron",
            "shading_type": "none",
            "cladding_material": "wood",
            "column_style": "minimal",
            "has_led_trim": False,
            "has_planter_box": True,
            "accent_color": "#4A3F38",
            "access_tier": "free",
        },
    ),
    _asset(
        "facade-arch-classic",
        "facade",
        "exterior",
        "arch-classic",
        "Mặt tiền Vòm Địa Trung Hải",
        "Ban công vòm cong thanh lịch, lan can nan sắt mảnh & phào mái tinh tế",
        "🏛️",
        "#EFE6D5",
        102,
        {
            "base_style": "arch-classic",
            "short_label": "Vòm cong",
            "railing_style": "iron",
            "shading_type": "none",
            "cladding_material": "none",
            "column_style": "minimal",
            "has_led_trim": False,
            "has_planter_box": False,
            "accent_color": "#C7A98B",
            "access_tier": "free",
        },
    ),
    _asset(
        "facade-breeze-block",
        "facade",
        "exterior",
        "breeze-block",
        "Mặt tiền Gạch Bông Gió",
        "Mảng gạch bông gió cản nắng hướng Tây, đón gió tự nhiên kiểu nhiệt đới",
        "🧱",
        "#EAE5DA",
        103,
        {
            "base_style": "breeze-block",
            "short_label": "Bông gió",
            "railing_style": "glass",
            "shading_type": "breeze-block",
            "cladding_material": "none",
            "column_style": "minimal",
            "has_led_trim": False,
            "has_planter_box": False,
            "accent_color": "#C87D55",
            "access_tier": "free",
        },
    ),
    _asset(
        "facade-neoclassical-columns",
        "facade",
        "exterior",
        "neoclassical-columns",
        "Mặt tiền Tân Cổ Điển Cột & Phào",
        "Hệ cột trụ cổ điển có chân/đầu cột, phào chỉ nổi & lan can con tiện sang trọng",
        "👑",
        "#F3ECE0",
        104,
        {
            "base_style": "neoclassical-columns",
            "short_label": "Tân cổ điển",
            "railing_style": "baluster",
            "shading_type": "none",
            "cladding_material": "stone",
            "column_style": "classical",
            "has_led_trim": True,
            "has_planter_box": False,
            "accent_color": "#D8CBB8",
            "access_tier": "free",
        },
    ),
    _asset(
        "facade-indochine-louvers",
        "facade",
        "exterior",
        "indochine-louvers",
        "Mặt tiền Indochine Cửa Chớp",
        "Phong cách Đông Dương tinh tế với hệ cửa chớp gỗ ấm, viền phào & lan can sắt nghệ thuật",
        "🏮",
        "#EFE7D6",
        105,
        {
            "base_style": "indochine-louvers",
            "short_label": "Indochine",
            "railing_style": "iron",
            "shading_type": "horizontal-slat",
            "cladding_material": "wood",
            "column_style": "classical",
            "has_led_trim": False,
            "has_planter_box": True,
            "accent_color": "#7C5638",
            "access_tier": "login",
        },
    ),
    _asset(
        "facade-cantilever-box",
        "facade",
        "exterior",
        "cantilever-box",
        "Mặt tiền Giật Khối Hộp Bay",
        "Khối khung đua sole ấn tượng, viền khung thép đen & dải LED hắt trần ban công",
        "📦",
        "#E8E6E1",
        106,
        {
            "base_style": "cantilever-box",
            "short_label": "Hộp bay",
            "railing_style": "glass",
            "shading_type": "cnc-frame",
            "cladding_material": "dark-frame",
            "column_style": "framed",
            "has_led_trim": True,
            "has_planter_box": False,
            "accent_color": "#26292E",
            "access_tier": "login",
        },
    ),
    _asset(
        "facade-full-glass-luxury",
        "facade",
        "exterior",
        "full-glass-luxury",
        "Mặt tiền Kính Toàn Khối Luxury",
        "Vách kính lớn kịch trần khung nhôm đen kết hợp ốp đá tự nhiên & đèn LED kiến trúc",
        "✨",
        "#CBD5E1",
        107,
        {
            "base_style": "full-glass-luxury",
            "short_label": "Kính Luxury",
            "railing_style": "glass",
            "shading_type": "none",
            "cladding_material": "stone",
            "column_style": "framed",
            "has_led_trim": True,
            "has_planter_box": False,
            "accent_color": "#1E293B",
            "access_tier": "paid",
        },
    ),
    _asset(
        "facade-japanese-timber",
        "facade",
        "exterior",
        "japanese-timber",
        "Mặt tiền Lam Gỗ Nhật Japandi",
        "Hệ lam gỗ dọc chống nắng nhẹ nhàng, mảng ốp đá trung tính & ánh sáng ấm tối giản",
        "🪵",
        "#EDE6DA",
        108,
        {
            "base_style": "japanese-timber",
            "short_label": "Lam Nhật",
            "railing_style": "glass",
            "shading_type": "vertical-wood",
            "cladding_material": "wood",
            "column_style": "minimal",
            "has_led_trim": True,
            "has_planter_box": True,
            "accent_color": "#A67C52",
            "access_tier": "free",
        },
    ),
    _asset(
        "facade-green-terrace",
        "facade",
        "exterior",
        "green-terrace",
        "Mặt tiền Biệt Thự Xanh Bồn Cây",
        "Bồn cây bê tông chạy dài toàn mặt tiền, mảng xanh treo tầng & trần lam gỗ ấm",
        "🌳",
        "#E5ECE4",
        109,
        {
            "base_style": "green-terrace",
            "short_label": "Mặt tiền Xanh",
            "railing_style": "planter",
            "shading_type": "vertical-wood",
            "cladding_material": "concrete",
            "column_style": "minimal",
            "has_led_trim": True,
            "has_planter_box": True,
            "accent_color": "#4E7A51",
            "access_tier": "paid",
        },
    ),
]


DEFAULT_UNIT_TEXTURE_BACKFILL = {
    "item-partition-brick": ("/static/textures/unit/brick-red-unit-v1.jpg", 1.2),
    "wp-vertical-wood": ("/static/textures/unit/wood-slat-oak-unit-v1.jpg", 1.0),
    "wp-botanical": ("/static/textures/unit/wallpaper-botanical-unit-v1.jpg", 1.5),
    "wp-brick-white": ("/static/textures/unit/brick-white-unit-v1.jpg", 0.8),
    "tile-marble-white": ("/static/textures/unit/tile-marble-white-unit-v1.jpg", 1.2),
    "tile-marble-grey": ("/static/textures/unit/tile-marble-grey-unit-v1.jpg", 1.2),
    "tile-ceramic-cream": ("/static/textures/unit/tile-ceramic-cream-unit-v1.jpg", 1.2),
    "tile-terrazzo": ("/static/textures/unit/tile-terrazzo-unit-v1.jpg", 1.2),
    "tile-wood-oak": ("/static/textures/unit/floor-oak-unit-v1.jpg", 1.8),
}


def seed_default_catalog(db: "Session", overwrite: bool = False) -> int:
    from app.models.catalog_asset import CatalogAsset
    inserted_or_updated = 0
    for item in DEFAULT_CATALOG_ASSETS:
        unit_info = DEFAULT_UNIT_TEXTURE_BACKFILL.get(item["slug"])
        existing = db.query(CatalogAsset).filter(CatalogAsset.slug == item["slug"]).first()
        if not existing:
            meta = dict(item.get("metadata_json") or {})
            if unit_info:
                meta.setdefault("texture_url", unit_info[0])
                meta.setdefault("texture_repeat_m", unit_info[1])
            db.add(CatalogAsset(**{**item, "metadata_json": meta}))
            inserted_or_updated += 1
        elif overwrite:
            for k, v in item.items():
                setattr(existing, k, v)
            inserted_or_updated += 1
        else:
            # Non-destructively upgrade SVG placeholder thumbnail to real WebP/JPG photo when available
            if _is_raster_url(item.get("thumbnail_url")) and not _is_raster_url(existing.thumbnail_url):
                existing.thumbnail_url = item["thumbnail_url"]
                inserted_or_updated += 1
            if unit_info:
                # Non-destructively backfill seamless unit texture & real-world repeat meters if Admin hasn't set them yet
                meta = dict(existing.metadata_json or {})
                changed = False
                if not meta.get("texture_url"):
                    meta["texture_url"] = unit_info[0]
                    changed = True
                if not meta.get("texture_repeat_m"):
                    meta["texture_repeat_m"] = unit_info[1]
                    changed = True
                if changed:
                    existing.metadata_json = meta
                    inserted_or_updated += 1
    # Also ensure any custom surface materials (e.g. Admin-created "Mẫu mới" wallpapers/floor_tiles) have a clean 2-decimal texture_repeat_m
    surface_rows = (
        db.query(CatalogAsset)
        .filter(CatalogAsset.asset_type.in_(["wallpaper", "floor_tile"]))
        .all()
    )
    for row in surface_rows:
        meta = dict(row.metadata_json or {})
        raw_rep = meta.get("texture_repeat_m")
        if not raw_rep:
            meta["texture_repeat_m"] = 1.2
            row.metadata_json = meta
            inserted_or_updated += 1
        elif isinstance(raw_rep, (int, float)):
            rounded_rep = round(float(raw_rep), 2)
            if rounded_rep != raw_rep:
                meta["texture_repeat_m"] = rounded_rep
                row.metadata_json = meta
                inserted_or_updated += 1

    # Merge & deactivate duplicate surface materials (e.g. "[Mẫu mới] Ốp lam gỗ sồi đứng" vs "Ốp lam gỗ sọc đứng")
    # keeping the best thumbnail/texture/repeat/tier on the canonical slug and recording alias_kinds for old designs!
    inserted_or_updated += _deduplicate_surface_catalog_assets(db)
    if inserted_or_updated:
        db.commit()
    return inserted_or_updated


def _normalize_vi_ascii(text: str) -> str:
    import re
    import unicodedata

    s = (text or "").replace("đ", "d").replace("Đ", "D")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn").lower()
    s = re.sub(r"\[.*?\]|\(.*?\)", " ", s)
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return s


def _canonical_surface_slug(asset_type: str, slug: str, kind: str, name: str) -> str | None:
    norm = _normalize_vi_ascii(f"{name} {kind} {slug}")
    if asset_type == "wallpaper":
        if "lam go" in norm or "vertical wood" in norm or "wood slat" in norm:
            return "wp-vertical-wood"
        if "botanical" in norm or ("dan la" in norm) or ("la sage" in norm) or ("la nhiet doi" in norm):
            return "wp-botanical"
        if "gach the trang" in norm or "brick white" in norm:
            return "wp-brick-white"
    elif asset_type == "floor_tile":
        if "marble trang" in norm or "marble white" in norm:
            return "tile-marble-white"
        if "marble xam" in norm or "marble grey" in norm:
            return "tile-marble-grey"
        if "ceramic kem" in norm or "men kem" in norm or "ceramic cream" in norm:
            return "tile-ceramic-cream"
        if "terrazzo" in norm:
            return "tile-terrazzo"
        if "go soi" in norm or "wood oak" in norm:
            return "tile-wood-oak"
    return None


def _is_raster_url(url: str | None) -> bool:
    if not url:
        return False
    low = url.lower().split("?")[0]
    return low.endswith((".jpg", ".jpeg", ".png", ".webp"))


def _deduplicate_surface_catalog_assets(db: "Session") -> int:
    from app.models.catalog_asset import CatalogAsset

    changes = 0
    rows = (
        db.query(CatalogAsset)
        .filter(CatalogAsset.asset_type.in_(["wallpaper", "floor_tile"]), CatalogAsset.is_active == True)
        .all()
    )
    by_slug = {r.slug: r for r in rows}
    for row in rows:
        target_slug = _canonical_surface_slug(row.asset_type, row.slug, row.kind, row.name)
        if not target_slug or target_slug == row.slug:
            continue
        canonical = by_slug.get(target_slug)
        if not canonical:
            continue
        c_meta = dict(canonical.metadata_json or {})
        d_meta = dict(row.metadata_json or {})

        # Merge best real photo thumbnail
        if _is_raster_url(row.thumbnail_url) and not _is_raster_url(canonical.thumbnail_url):
            canonical.thumbnail_url = row.thumbnail_url
        # Merge best seamless unit texture & repeat meters
        if _is_raster_url(d_meta.get("texture_url")) and not _is_raster_url(c_meta.get("texture_url")):
            c_meta["texture_url"] = d_meta["texture_url"]
        if d_meta.get("texture_repeat_m") and not c_meta.get("texture_repeat_m"):
            c_meta["texture_repeat_m"] = round(float(d_meta["texture_repeat_m"]), 2)
        # Prefer free tier if either variant is free
        if d_meta.get("access_tier") == "free" or not c_meta.get("access_tier"):
            c_meta["access_tier"] = "free"
        # Record aliases so old saved designs referencing the deactivated duplicate still resolve seamlessly
        aliases = set(c_meta.get("alias_kinds") or [])
        if row.kind:
            aliases.add(row.kind)
        if row.slug:
            aliases.add(row.slug)
        c_meta["alias_kinds"] = sorted(aliases)

        canonical.metadata_json = c_meta
        row.is_active = False
        changes += 1
    return changes


def seed_default_users(db: "Session") -> int:
    from sqlalchemy import or_
    from app.core.security import get_password_hash
    from app.models.user import User

    defaults = [
        ("ADMIN", "Quản trị hệ thống", "admin", "admin@aihomestudio.vn", "Admin@123", "Ngôi Nhà Số", "pro"),
        ("COMPANY_ADMIN", "Quản trị Công ty", "company_admin", "company@aihomestudio.vn", "Company@123", "Kiến trúc Việt Demo", "pro"),
        ("USER", "Chủ nhà trải nghiệm", "user", "user@aihomestudio.vn", "User@123", None, "free"),
    ]
    inserted = 0
    for role, full_name, username, email, raw_pw, company_name, plan in defaults:
        exists = (
            db.query(User)
            .filter(or_(User.email == email, User.username == username))
            .first()
        )
        if not exists and role == "ADMIN":
            exists = db.query(User).filter(User.role == "ADMIN").first()
        if not exists:
            db.add(
                User(
                    role=role,
                    full_name=full_name,
                    username=username,
                    email=email,
                    password_hash=get_password_hash(raw_pw),
                    company_name=company_name,
                    plan=plan,
                    is_active=True,
                )
            )
            inserted += 1
    if inserted:
        try:
            db.commit()
        except Exception:
            db.rollback()
            return 0
    return inserted


DEFAULT_PRICING_MATERIALS: List[Dict[str, Any]] = [
    {
        "code": "paint_exterior_m2",
        "name": "Sơn ngoại thất trọn gói (vật tư + nhân công)",
        "category": "paint",
        "unit": "VNĐ/m²",
        "unit_price": 95000,
        "coverage_rate": 11.0,
        "description": "Đơn giá sơn ngoài trời chống thấm/bền màu trung bình tại Việt Nam (1 lót + 2 phủ).",
        "sort_order": 1,
    },
    {
        "code": "paint_interior_m2",
        "name": "Sơn nội thất trọn gói (vật tư + nhân công)",
        "category": "paint",
        "unit": "VNĐ/m²",
        "unit_price": 65000,
        "coverage_rate": 11.0,
        "description": "Đơn giá sơn tường & trần bên trong nhà (1 lót chống kiềm + 2 phủ mịn/lau chùi).",
        "sort_order": 2,
    },
    {
        "code": "paint_primer_coverage",
        "name": "Định mức sơn lót chống kiềm (1 lớp)",
        "category": "paint",
        "unit": "m²/lít",
        "unit_price": 10.0,
        "coverage_rate": 10.0,
        "description": "Số m² tường trung bình 1 lít sơn lót phủ được cho 1 lớp.",
        "sort_order": 3,
    },
    {
        "code": "paint_topcoat_coverage",
        "name": "Định mức sơn phủ màu (mỗi lớp)",
        "category": "paint",
        "unit": "m²/lít",
        "unit_price": 11.0,
        "coverage_rate": 11.0,
        "description": "Số m² tường trung bình 1 lít sơn phủ quét được 1 lớp (hệ thống tự nhân 2 lớp).",
        "sort_order": 4,
    },
    {
        "code": "build_turnkey_min_m2",
        "name": "Đơn giá xây dựng trọn gói — Gói Tiêu chuẩn",
        "category": "construction",
        "unit": "VNĐ/m²",
        "unit_price": 6000000,
        "coverage_rate": None,
        "description": "Mức đầu tư xây mới chìa khóa trao tay phổ thông tại Việt Nam.",
        "sort_order": 10,
    },
    {
        "code": "build_turnkey_max_m2",
        "name": "Đơn giá xây dựng trọn gói — Gói Khá / Cao cấp",
        "category": "construction",
        "unit": "VNĐ/m²",
        "unit_price": 7500000,
        "coverage_rate": None,
        "description": "Mức đầu tư vật tư hoàn thiện khá - cao cấp (cửa nhôm kính tốt, thiết bị vệ sinh thương hiệu).",
        "sort_order": 11,
    },
    {
        "code": "build_foundation_roof_factor",
        "name": "Hệ số quy đổi diện tích móng + mái",
        "category": "construction",
        "unit": "hệ số",
        "unit_price": 1.15,
        "coverage_rate": None,
        "description": "Hệ số nhân thêm vào tổng diện tích sàn để ước tính phần móng và mái.",
        "sort_order": 12,
    },
    {
        "code": "finish_floor_tile_m2",
        "name": "Gạch lát sàn & đá Marble hoàn thiện",
        "category": "finishing",
        "unit": "VNĐ/m²",
        "unit_price": 450000,
        "coverage_rate": None,
        "description": "Đơn giá tham khảo gạch ốp lát 60×60 / 80×80 hoặc sàn gỗ công nghiệp kèm nhân công.",
        "sort_order": 20,
    },
    {
        "code": "finish_ceiling_m2",
        "name": "Trần thạch cao khung chìm & đèn LED",
        "category": "finishing",
        "unit": "VNĐ/m²",
        "unit_price": 240000,
        "coverage_rate": None,
        "description": "Đơn giá thi công trần thạch cao phẳng/giật cấp tiêu chuẩn.",
        "sort_order": 21,
    },
    {
        "code": "addon_elevator",
        "name": "Hạng mục Thang máy gia đình (vách kính / inox)",
        "category": "addon",
        "unit": "VNĐ/bộ",
        "unit_price": 380000000,
        "coverage_rate": None,
        "description": "Chi phí dự kiến lắp đặt thang máy gia đình 350–450kg (tự cộng thêm khi bật thang máy).",
        "sort_order": 30,
    },
    {
        "code": "addon_solar_panels",
        "name": "Hệ thống Điện mặt trời áp mái (5–8 kWp)",
        "category": "addon",
        "unit": "VNĐ/hệ",
        "unit_price": 95000000,
        "coverage_rate": None,
        "description": "Chi phí dự kiến lắp đặt giàn pin mặt trời hòa lưới trên mái nhà.",
        "sort_order": 31,
    },
    {
        "code": "addon_pool",
        "name": "Hạng mục Hồ bơi sân vườn gia đình",
        "category": "addon",
        "unit": "VNĐ/hồ",
        "unit_price": 220000000,
        "coverage_rate": None,
        "description": "Chi phí xây dựng & thiết bị lọc cơ bản cho hồ bơi gia đình.",
        "sort_order": 32,
    },
]


def seed_default_pricing_materials(db: "Session", overwrite: bool = False) -> int:
    from app.models.pricing_material import PricingMaterial
    inserted = 0
    for item in DEFAULT_PRICING_MATERIALS:
        existing = db.query(PricingMaterial).filter(PricingMaterial.code == item["code"]).first()
        if not existing:
            db.add(PricingMaterial(**item))
            inserted += 1
        elif overwrite:
            for k, v in item.items():
                setattr(existing, k, v)
            inserted += 1
    if inserted:
        db.commit()
    return inserted


def seed_all_data(db: "Session", static_root: Path, overwrite: bool = False) -> Dict[str, int]:
    img_counts = generate_all_preview_svgs(static_root, DEFAULT_TEMPLATES, DEFAULT_CATALOG_ASSETS)
    tpl_count = seed_default_templates(db, overwrite=overwrite)
    cat_count = seed_default_catalog(db, overwrite=overwrite)
    user_count = seed_default_users(db)
    pricing_count = seed_default_pricing_materials(db, overwrite=overwrite)
    return {
        "preview_templates": img_counts["templates"],
        "preview_catalog": img_counts["catalog"],
        "db_templates_seeded": tpl_count,
        "db_catalog_seeded": cat_count,
        "db_users_seeded": user_count,
        "db_pricing_seeded": pricing_count,
    }
