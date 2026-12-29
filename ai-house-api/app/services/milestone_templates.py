"""
Bộ sinh mốc tiến độ thi công chuẩn ngành xây dựng dân dụng Việt Nam.
Tự động nội suy ngày dự kiến (planned_date) theo ngày khởi công & ngày hoàn thiện dự kiến,
đồng thời tự động sinh đủ các mốc đổ sàn / đổ mái theo đúng số tầng của công trình.
"""

import datetime
from typing import List, Optional, Tuple
from uuid import UUID

from app.models.company_project import ProjectMilestone


def _interpolate_date(start_date: datetime.date, end_date: datetime.date, ratio: float) -> datetime.date:
    total_days = max(1, (end_date - start_date).days)
    offset = round(total_days * max(0.0, min(1.0, ratio)))
    return start_date + datetime.timedelta(days=offset)


def build_default_milestones(
    project_id: UUID,
    start_date: datetime.date,
    expected_end_date: datetime.date,
    floors: int = 2,
    contract_type: str = "turnkey",
    selected_codes: Optional[List[str]] = None,
) -> List[ProjectMilestone]:
    safe_floors = max(1, min(10, int(floors or 2)))
    if expected_end_date < start_date:
        expected_end_date = start_date + datetime.timedelta(days=120)

    # Tuple: (phase, code, title, description, time_ratio, weight_percent, payment_trigger_percent)
    specs: List[Tuple[str, str, str, str, float, float, Optional[float]]] = []

    if contract_type == "interior":
        specs = [
            ("prep", "site_handover", "Nhận mặt bằng & Đo đạc thực tế", "Kiểm tra hiện trạng tường, trần, đường điện nước trước khi sản xuất nội thất", 0.0, 5.0, 30.0),
            ("mep", "mep_adjust", "Chỉnh sửa điện nước & Trần thạch cao", "Đi bổ sung ổ cắm, đèn chiếu sáng, đóng trần thạch cao theo thiết kế 3D", 0.22, 15.0, None),
            ("finishing", "paint_floor", "Sơn tường, ốp vách & Lát sàn gỗ", "Hoàn thiện bề mặt tường, vách lam trang trí và sàn gỗ các phòng", 0.48, 20.0, 30.0),
            ("finishing", "cabinet_install", "Lắp đặt tủ bếp, tủ áo & đồ gỗ cố định", "Lắp đặt đồ gỗ sản xuất tại xưởng khớp kích thước thực tế", 0.75, 35.0, 25.0),
            ("finishing", "loose_furniture", "Bố trí sofa, bàn ăn, rèm & thiết bị", "Lắp đặt thiết bị bếp, đèn trang trí, rèm cửa và nội thất rời", 0.90, 15.0, None),
            ("handover", "handover", "Vệ sinh, nghiệm thu & Bàn giao", "Kiểm tra toàn bộ bản lề, ánh sáng, vệ sinh công nghiệp và bàn giao cho chủ nhà", 1.0, 10.0, 15.0),
        ]
    elif contract_type == "renovation":
        specs = [
            ("prep", "groundbreaking", "Khởi công & Phá dỡ hiện trạng", "Che chắn bảo vệ xung quanh, tháo dỡ các hạng mục cũ và vận chuyển xà bần", 0.0, 10.0, 20.0),
            ("structure", "structural_reinforce", "Gia cố kết cấu & Xây tường mới", "Gia cố dầm/cột (nếu có), xây tường ngăn phòng mới theo mặt bằng cải tạo", 0.25, 22.0, 25.0),
            ("mep", "mep_rough", "Đi lại hệ thống điện – nước âm tường", "Thay mới đường ống cấp thoát nước, dây điện, ống đồng máy lạnh", 0.45, 16.0, None),
            ("finishing", "plaster_waterproof", "Tô trát & Chống thấm WC, ban công", "Tô phẳng tường, chống thấm sàn ướt kỹ và thử nước 48 giờ", 0.62, 16.0, 25.0),
            ("finishing", "tiling_ceiling", "Ốp lát gạch & Đóng trần thạch cao", "Ốp lát gạch nền, gạch WC, đá cầu thang và hoàn thiện trần", 0.78, 16.0, None),
            ("finishing", "paint_fixtures", "Sơn nước & Lắp đặt thiết bị, cửa", "Sơn lót, sơn phủ 2 nước, lắp cửa, thiết bị vệ sinh và đèn chiếu sáng", 0.92, 12.0, 15.0),
            ("handover", "handover", "Nghiệm thu & Bàn giao công trình", "Vệ sinh sạch sẽ, chạy thử điện nước và bàn giao đưa vào sử dụng", 1.0, 8.0, 15.0),
        ]
    elif contract_type == "rough_only":
        specs.append(("prep", "site_prep", "Bàn giao mặt bằng & Xin phép xây dựng", "Định vị tim mốc ranh đất, tập kết vật tư và hoàn tất thông báo khởi công", 0.0, 5.0, 15.0))
        specs.append(("prep", "groundbreaking", "Lễ động thổ / Khởi công", "Tổ chức lễ động thổ khởi công chính thức cùng chủ nhà", 0.04, 3.0, None))
        specs.append(("foundation", "foundation_pour", "Đào đất, ép cọc & Đổ bê tông móng", "Thi công đài móng, giằng móng, bể phốt, bể nước ngầm và đổ bê tông móng", 0.22, 20.0, 20.0))

        # Sinh mốc đổ sàn/mái theo số tầng
        slab_weight = round(34.0 / safe_floors, 1)
        for fl in range(1, safe_floors + 1):
            ratio = 0.22 + (0.40 * fl / safe_floors)
            is_top = fl == safe_floors
            title = (
                f"Cất nóc / Đổ mái hoàn thiện (Tầng {fl})"
                if is_top
                else f"Đổ bê tông sàn / mái Tầng {fl}"
            )
            pay = 20.0 if is_top else (15.0 if fl == 1 else None)
            specs.append((
                "structure",
                f"floor_{fl}_slab" if not is_top else "roof_pour",
                title,
                "Gia công cốp pha, lắp dựng cốt thép, kiểm tra nghiệm thu thép và đổ bê tông",
                ratio,
                slab_weight,
                pay,
            ))

        specs.append(("structure", "brick_walls", "Xây tường bao & Tường ngăn phòng", "Xây tường gạch toàn bộ các tầng, đổ lanh tô cửa và xây cầu thang", 0.74, 15.0, 15.0))
        specs.append(("mep", "mep_rough", "Đi ống điện, nước & Chờ điều hòa âm tường", "Đục rãnh, luồn ống gen điện, ống cấp thoát nước và thử áp đường ống", 0.85, 10.0, None))
        specs.append(("finishing", "plaster_waterproof", "Tô trát trong ngoài & Chống thấm", "Tô phẳng toàn bộ tường trong/ngoài và chống thấm sàn WC, ban công, mái", 0.94, 8.0, None))
        specs.append(("handover", "handover_rough", "Nghiệm thu & Bàn giao phần thô", "Kiểm tra độ phẳng, chống thấm, bản vẽ hoàn công điện nước và quyết toán", 1.0, 5.0, 15.0))
    else:
        # Mặc định: 'turnkey' (Xây nhà trọn gói / Chìa khóa trao tay)
        specs.append(("prep", "site_prep", "Khảo sát, Ký HĐ & Bàn giao mặt bằng", "Đo đạc ranh đất thực tế, thống nhất bản vẽ thi công và bàn giao mặt bằng", 0.0, 3.0, 15.0))
        specs.append(("prep", "permit_notice", "Hoàn tất GPXD & Thông báo khởi công", "Nộp hồ sơ xin phép xây dựng, chụp ảnh hiện trạng nhà liền kề", 0.03, 3.0, None))
        specs.append(("prep", "groundbreaking", "Lễ động thổ / Khởi công công trình", "Động thổ khởi công đúng ngày đẹp đã thống nhất với chủ nhà", 0.06, 2.0, None))
        specs.append(("foundation", "foundation_pour", "Ép cọc, làm thép & Đổ bê tông móng", "Đào móng, gia công cốt thép đài/giằng móng, hầm tự hoại và đổ bê tông móng", 0.18, 13.0, 15.0))

        # Sinh mốc đổ mái / sàn từng tầng linh hoạt theo số tầng
        slab_total_weight = 24.0
        slab_each = round(slab_total_weight / safe_floors, 1)
        for fl in range(1, safe_floors + 1):
            ratio = 0.18 + (0.28 * fl / safe_floors)
            is_top = fl == safe_floors
            if is_top:
                specs.append((
                    "structure",
                    "roof_pour",
                    f"Cất nóc / Đổ mái hoàn thiện (Tầng {fl})",
                    "Nghiệm thu cốt thép sàn mái, lễ cất nóc và đổ bê tông mái chống nứt",
                    ratio,
                    slab_each,
                    20.0,
                ))
            else:
                specs.append((
                    "structure",
                    f"floor_{fl}_slab",
                    f"Đổ bê tông sàn / mái Tầng {fl}",
                    f"Lắp dựng cốp pha, nghiệm thu sắt sàn dầm Tầng {fl} và đổ bê tông tươi",
                    ratio,
                    slab_each,
                    15.0 if fl == 1 else None,
                ))

        specs.append(("structure", "brick_walls", "Xây tường bao & Tường ngăn phòng", "Xây tường gạch toàn bộ các tầng theo đúng kích thước mặt bằng 2D/3D", 0.56, 10.0, None))
        specs.append(("mep", "mep_rough", "Thi công điện – nước & Điều hòa âm tường", "Đi ống điện, mạng, ống cấp thoát nước, ống đồng máy lạnh và thử áp lực", 0.65, 8.0, None))
        specs.append(("finishing", "plaster_waterproof", "Tô trát trong ngoài & Chống thấm", "Tô tường trong ngoài, chống thấm kỹ sàn WC, sân thượng, ban công và mái", 0.74, 9.0, 15.0))
        specs.append(("finishing", "tiling_ceiling", "Ốp lát gạch, đá cầu thang & Trần thạch cao", "Cán nền, ốp lát gạch phòng khách/ngủ/WC, ốp đá cầu thang, đóng trần thạch cao", 0.83, 9.0, None))
        specs.append(("finishing", "painting", "Bả matit & Sơn hoàn thiện nội – ngoại thất", "Xả nhám, sơn chống thấm ngoài trời, sơn lót kháng kiềm và 2 lớp sơn phủ màu", 0.90, 7.0, 10.0))
        specs.append(("finishing", "doors_fixtures", "Lắp đặt cửa, lan can, thiết bị WC & đèn", "Lắp cửa chính, cửa phòng, nhôm kính, lan can cầu thang, thiết bị vệ sinh và đèn", 0.95, 7.0, None))
        specs.append(("handover", "handover", "Vệ sinh, Nghiệm thu & Bàn giao chìa khóa", "Vệ sinh công nghiệp, kiểm tra điện nước tổng thể, bàn giao nhà & sổ bảo hành", 1.0, 5.0, 10.0))

    selected_set = set(selected_codes) if selected_codes is not None else None
    milestones: List[ProjectMilestone] = []
    order_idx = 0
    for phase, code, title, desc, ratio, weight, pay_pct in specs:
        if selected_set is not None and code not in selected_set:
            continue
        order_idx += 1
        milestones.append(
            ProjectMilestone(
                project_id=project_id,
                phase=phase,
                code=code,
                title=title,
                description=desc,
                planned_date=_interpolate_date(start_date, expected_end_date, ratio),
                actual_date=None,
                status="pending",
                weight_percent=weight,
                payment_trigger_percent=pay_pct,
                sort_order=order_idx * 10,
                is_custom=False,
                evidence_photos=[],
                notes="",
            )
        )
    return milestones
