"""Seed 10 mẫu nhà đẹp chuẩn Việt Nam vào bảng PostgreSQL `house_templates` nếu chưa tồn tại."""

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

DEFAULT_TEMPLATES = [
    {
        "slug": "tropical-curved-3f",
        "name": "Nhà phố Nhiệt đới Bo cong 3 tầng",
        "category": "curved",
        "tag": "Xu hướng 2026",
        "summary": "Mảng chắn nắng bo cong khoét 3 ô thoáng hình lá, tầng 3 lùi sân thượng có giàn lam pergola, sân để ô tô.",
        "specs_label": "5.5×18m • 3 tầng • 3 PN",
        "main_hex": "#F3EFE6",
        "accent_hex": "#4A3F38",
        "roof_hex": "#6B7278",
        "thumbnail_url": "/static/previews/templates/tropical-curved-3f.jpg",
        "sample_prompt": "Nhà phố 3 tầng phong cách nhiệt đới bo cong, mặt tiền trắng kem có mảng chắn nắng bo cong và ô thoáng hình lá, tầng 3 lùi lại 2.5m làm sân thượng có giàn lam pergola, sân trước để ô tô, 3 phòng ngủ, 3 WC, cầu thang bê tông.",
        "preset_json": {
            "landWidth": 5.5, "landDepth": 18, "frontSetback": 4.5, "floors": 3, "bedrooms": 3, "bathrooms": 3,
            "style": "tropical", "facadeStyle": "tropical-curved", "roofType": "flat", "houseShape": "rectangle",
            "hasBalcony": True, "hasWoodSlats": True, "hasGate": True, "hasGarden": True, "hasCar": True,
            "stairMaterial": "concrete", "stairRailing": "glass", "sideWindowCount": 0,
            "floorOverrides": {"3": {"frontDelta": -2.2, "backDelta": 0, "leftDelta": 0, "rightDelta": 0}},
        },
        "sort_order": 1,
    },
    {
        "slug": "modern-townhouse-3f",
        "name": "Nhà ống Hiện đại Tối giản 3 tầng",
        "category": "townhouse",
        "tag": "Phổ biến nhất",
        "summary": "Tối ưu đất phố kẹp 2 bên 5×15m, mặt tiền kính rộng, tầng 2 đua ban công 1m tạo khối hiện đại.",
        "specs_label": "5×15m • 3 tầng • 3 PN",
        "main_hex": "#F4F3EE",
        "accent_hex": "#B8895C",
        "roof_hex": "#546873",
        "thumbnail_url": "/static/previews/templates/modern-townhouse-3f.jpg",
        "sample_prompt": "Nhà ống phố hiện đại 3 tầng trên đất 5x15m kẹp giữa 2 nhà, không mở cửa sổ 2 bên hông, tầng 2 văng mặt trước 1m, 3 phòng ngủ, 2 WC, cầu thang bê tông.",
        "preset_json": {
            "landWidth": 5, "landDepth": 15, "frontSetback": 2.2, "floors": 3, "bedrooms": 3, "bathrooms": 2,
            "style": "modern", "facadeStyle": "modern-box", "roofType": "flat", "houseShape": "rectangle",
            "hasBalcony": True, "hasWoodSlats": True, "hasGate": True, "hasGarden": True,
            "stairMaterial": "concrete", "stairRailing": "glass", "sideWindowCount": 0,
            "floorOverrides": {"2": {"frontDelta": 1.0, "backDelta": 0, "leftDelta": 0, "rightDelta": 0}},
        },
        "sort_order": 2,
    },
    {
        "slug": "mediterranean-arch-3f",
        "name": "Nhà phố Vòm Địa Trung Hải 3 tầng",
        "category": "curved",
        "tag": "Tinh tế",
        "summary": "Hệ vòm cong mềm mại sơn kem ấm, lan can nan sắt mảnh nghệ thuật và cổng vòm thanh lịch.",
        "specs_label": "5.5×16m • 3 tầng • 3 PN",
        "main_hex": "#EFE6D5",
        "accent_hex": "#C7A98B",
        "roof_hex": "#8C3B2B",
        "thumbnail_url": "/static/previews/templates/mediterranean-arch-3f.jpg",
        "sample_prompt": "Nhà phố 3 tầng phong cách Địa Trung Hải có ban công vòm cong, tông sơn kem ấm, 3 phòng ngủ, 3 WC, tầng 3 có phòng thờ và sân phơi.",
        "preset_json": {
            "landWidth": 5.5, "landDepth": 16, "frontSetback": 3, "floors": 3, "bedrooms": 3, "bathrooms": 3,
            "style": "neoclassical", "facadeStyle": "arch-classic", "roofType": "flat", "houseShape": "rectangle",
            "hasBalcony": True, "hasGate": True, "hasGarden": True, "stairMaterial": "concrete", "sideWindowCount": 0,
        },
        "sort_order": 3,
    },
    {
        "slug": "breeze-block-mezzanine",
        "name": "Nhà phố Gạch Bông Gió 3 tầng + Lửng",
        "category": "townhouse",
        "tag": "Thông gió tự nhiên",
        "summary": "Mặt tiền gạch bông gió cản nắng hướng Tây, có tầng lửng thông tầng sang trọng và thang máy gia đình.",
        "specs_label": "5×18m • 3 tầng + Lửng • 4 PN",
        "main_hex": "#F4F1EA",
        "accent_hex": "#C87D55",
        "roof_hex": "#546873",
        "thumbnail_url": "/static/previews/templates/breeze-block-mezzanine.jpg",
        "sample_prompt": "Nhà phố 3 tầng có tầng lửng và thang máy gia đình, mặt tiền gạch bông gió chắn nắng hướng Tây, 4 phòng ngủ, 3 WC.",
        "preset_json": {
            "landWidth": 5, "landDepth": 18, "frontSetback": 2.5, "floors": 3, "hasMezzanine": True, "hasElevator": True,
            "bedrooms": 4, "bathrooms": 3, "style": "tropical", "facadeStyle": "breeze-block", "roofType": "flat",
            "stairMaterial": "concrete", "sideWindowCount": 0,
        },
        "sort_order": 4,
    },
    {
        "slug": "townhouse-4f-elevator-basement",
        "name": "Nhà phố 4 tầng Thang máy & Bán hầm",
        "category": "townhouse",
        "tag": "Cao cấp",
        "summary": "Đầy đủ tầng bán hầm để ô tô, thang máy kính xuyên tầng và tầng tum sân thượng thư giãn.",
        "specs_label": "5.5×17m • 4 tầng + Hầm • 4 PN",
        "main_hex": "#F5F4F0",
        "accent_hex": "#7A868E",
        "roof_hex": "#52626D",
        "thumbnail_url": "/static/previews/templates/townhouse-4f-elevator-basement.jpg",
        "sample_prompt": "Nhà phố cao cấp 4 tầng có tầng bán hầm để ô tô, lắp thang máy gia đình xuyên tầng, tầng tum sân thượng, 4 phòng ngủ, 4 WC.",
        "preset_json": {
            "landWidth": 5.5, "landDepth": 17, "frontSetback": 2.5, "floors": 4, "hasBasement": True, "hasElevator": True,
            "bedrooms": 4, "bathrooms": 4, "style": "modern", "facadeStyle": "modern-box", "roofType": "tum-terrace",
            "stairMaterial": "concrete", "sideWindowCount": 0,
        },
        "sort_order": 5,
    },
    {
        "slug": "japanese-villa-2f",
        "name": "Biệt thự Mái Nhật 2 tầng Sân vườn",
        "category": "villa",
        "tag": "Biệt thự đẹp",
        "summary": "Mái Nhật 4 dốc thanh thoát, sân trước rộng 5m để ô tô & tiểu cảnh, 4 phòng ngủ đón nắng 4 phía.",
        "specs_label": "10×18m • 2 tầng • 4 PN",
        "main_hex": "#F4F3EE",
        "accent_hex": "#A68A6E",
        "roof_hex": "#4E626E",
        "thumbnail_url": "/static/previews/templates/japanese-villa-2f.jpg",
        "sample_prompt": "Biệt thự 2 tầng mái Nhật trên đất rộng 10x18m, sân trước 5m để ô tô và vườn cây xanh, 4 phòng ngủ, 3 WC.",
        "preset_json": {
            "landWidth": 10, "landDepth": 18, "frontSetback": 5, "floors": 2, "bedrooms": 4, "bathrooms": 3,
            "style": "japanese", "facadeStyle": "modern-box", "roofType": "japanese", "hasCar": True, "hasGarage": True,
            "stairMaterial": "concrete", "sideWindowCount": 3,
        },
        "sort_order": 6,
    },
    {
        "slug": "l-shape-thai-2f",
        "name": "Biệt thự Chữ L Mái Thái 2 tầng",
        "category": "villa",
        "tag": "Truyền thống mới",
        "summary": "Dáng nhà chữ L ôm trọn sân vườn góc, mái Thái cao ráo chống nóng tốt, ban công vòm sang trọng.",
        "specs_label": "9×18m • 2 tầng Chữ L • 4 PN",
        "main_hex": "#F5EFE2",
        "accent_hex": "#D4BE9E",
        "roof_hex": "#8C3B2B",
        "sample_prompt": "Biệt thự chữ L 2 tầng mái Thái đỏ ngói trên đất 9x18m, ban công vòm cong, 4 phòng ngủ, 3 WC.",
        "preset_json": {
            "landWidth": 9, "landDepth": 18, "frontSetback": 4.5, "floors": 2, "bedrooms": 4, "bathrooms": 3,
            "style": "neoclassical", "facadeStyle": "arch-classic", "roofType": "thai", "houseShape": "l-shape",
            "hasCar": True, "stairMaterial": "concrete", "sideWindowCount": 2,
        },
        "sort_order": 7,
    },
    {
        "slug": "garden-villa-1f",
        "name": "Nhà vườn Cấp 4 Mái Nhật 1 tầng",
        "category": "villa",
        "tag": "Nghỉ dưỡng",
        "summary": "Không gian 1 tầng tiện nghi cho gia đình đa thế hệ, kết nối trực tiếp hồ bơi sân vườn.",
        "specs_label": "12×16m • 1 tầng • 3 PN",
        "main_hex": "#F4F3EE",
        "accent_hex": "#94A696",
        "roof_hex": "#546873",
        "sample_prompt": "Nhà vườn cấp 4 mái Nhật 1 tầng trên đất 12x16m, có hồ bơi nhỏ sân trước, 3 phòng ngủ, 2 WC.",
        "preset_json": {
            "landWidth": 12, "landDepth": 16, "frontSetback": 4.5, "floors": 1, "bedrooms": 3, "bathrooms": 2,
            "style": "japanese", "facadeStyle": "modern-box", "roofType": "japanese", "hasPool": True, "sideWindowCount": 3,
        },
        "sort_order": 8,
    },
    {
        "slug": "half-terrace-curved-3f",
        "name": "Nhà phố Mái Lửng Sân Phơi 3 tầng",
        "category": "curved",
        "tag": "Thực dụng",
        "summary": "Mặt tiền bo cong tinh tế kết hợp mái lửng nửa mái che – nửa sân phơi đón nắng gió thực tế.",
        "specs_label": "5×14m • 3 tầng • 3 PN",
        "main_hex": "#F3EFE8",
        "accent_hex": "#9D8570",
        "roof_hex": "#546873",
        "sample_prompt": "Nhà phố 3 tầng 5x14m mặt tiền bo cong, mái lửng có khoảng sân phơi thoáng trên cùng, 3 phòng ngủ, 3 WC.",
        "preset_json": {
            "landWidth": 5, "landDepth": 14, "frontSetback": 2, "floors": 3, "bedrooms": 3, "bathrooms": 3,
            "style": "tropical", "facadeStyle": "tropical-curved", "roofType": "half-terrace",
            "stairMaterial": "concrete", "sideWindowCount": 0,
        },
        "sort_order": 9,
    },
    {
        "slug": "resort-tropical-3f-pool",
        "name": "Biệt thự Nhiệt đới 3 tầng Hồ bơi & Tum",
        "category": "villa",
        "tag": "Luxury Resort",
        "summary": "Biệt thự nghỉ dưỡng 3 tầng bo cong hiện đại có hồ bơi sân trước, thang máy và sân thượng xanh.",
        "specs_label": "8.5×20m • 3 tầng • 4 PN",
        "main_hex": "#F2EEE5",
        "accent_hex": "#6A5B4E",
        "roof_hex": "#5C6B73",
        "thumbnail_url": "/static/previews/templates/resort-tropical-3f-pool.jpg",
        "sample_prompt": "Biệt thự nhiệt đới 3 tầng bo cong trên đất 8.5x20m, có hồ bơi sân trước, thang máy gia đình, 4 phòng ngủ, 4 WC, tầng tum sân thượng.",
        "preset_json": {
            "landWidth": 8.5, "landDepth": 20, "frontSetback": 5, "floors": 3, "hasElevator": True,
            "bedrooms": 4, "bathrooms": 4, "style": "tropical", "facadeStyle": "tropical-curved",
            "roofType": "tum-terrace", "hasCar": True, "hasPool": True, "hasRooftopGarden": True,
            "stairMaterial": "concrete", "sideWindowCount": 2,
        },
        "sort_order": 10,
    },
]


def seed_default_templates(db: "Session", overwrite: bool = False) -> int:
    from app.models.house_template import HouseTemplate
    inserted = 0
    for item in DEFAULT_TEMPLATES:
        data = {
            **item,
            "thumbnail_url": item.get("thumbnail_url") or f"/static/previews/templates/{item['slug']}.svg",
        }
        exists = db.query(HouseTemplate).filter(HouseTemplate.slug == item["slug"]).first()
        if not exists:
            db.add(HouseTemplate(**data))
            inserted += 1
        elif overwrite or not exists.thumbnail_url or (
            item.get("thumbnail_url", "").endswith(".jpg") and (exists.thumbnail_url or "").endswith(".svg")
        ):
            for k, v in data.items():
                setattr(exists, k, v)
            inserted += 1
    if inserted:
        db.commit()
    return inserted
