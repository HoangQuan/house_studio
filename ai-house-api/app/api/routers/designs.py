import base64
import datetime
import html as html_lib
from pathlib import Path
import re
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_optional_current_user
from app.db.session import get_db
from app.models.design_engagement import DesignComment, DesignLike
from app.models.house_design import HouseDesign
from app.models.house_revision import HouseRevision
from app.models.house_template import HouseTemplate
from app.models.user import User
from app.services.plan_service import require_quota
from app.services.telegram_notify import notify_new_design_created
from app.schemas.house import (
    DesignCommentCreateRequest,
    DesignCommentOut,
    DesignEngagementOut,
    HouseDesignOut,
    HouseDesignUpsertRequest,
    HouseRevisionOut,
)

router = APIRouter(prefix="/designs", tags=["House Designs & Drafts"])
DESIGN_THUMBS_DIR = Path(__file__).resolve().parents[3] / "static" / "uploads" / "designs"


def _persist_data_url_thumbnail(raw_url: Optional[str], design_id: UUID) -> Optional[str]:
    """Chuyển thumbnail base64 (data:image/...) thành file ảnh thật để Facebook/Zalo đọc được og:image."""
    if not raw_url or not raw_url.startswith("data:image/"):
        return raw_url
    m = re.match(r"^data:image/(jpeg|jpg|png|webp);base64,(.+)$", raw_url, re.IGNORECASE | re.DOTALL)
    if not m:
        return raw_url
    ext = "jpg" if m.group(1).lower() in ("jpeg", "jpg") else m.group(1).lower()
    try:
        raw_bytes = base64.b64decode(m.group(2))
        DESIGN_THUMBS_DIR.mkdir(parents=True, exist_ok=True)
        filename = f"{design_id}.{ext}"
        (DESIGN_THUMBS_DIR / filename).write_bytes(raw_bytes)
        return f"/static/uploads/designs/{filename}"
    except Exception:
        return raw_url


@router.get("/og-meta/{slug_or_id}", response_class=HTMLResponse)
def get_design_og_meta_html(slug_or_id: str, request: Request, db: Session = Depends(get_db)):
    """Trả về HTML OpenGraph (og:title, og:description, og:image) cho bot Facebook / Zalo / Telegram."""
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "https"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or "ngoinhaso.quanhv.com"
    base_url = f"{proto}://{host}".rstrip("/")

    title = "Thiết kế nhà 3D — Ngôi Nhà Số"
    description = "Khám phá mô hình nhà 3D, mặt bằng 2D, bảng màu sơn và dự toán tham khảo trên Ngôi Nhà Số."
    image_path = "/static/previews/templates/tropical-curved-3f.jpg"

    clean_key = slug_or_id.strip().strip("/")
    if clean_key.startswith("tpl-"):
        tpl_slug = clean_key[4:]
        tpl = db.query(HouseTemplate).filter(HouseTemplate.slug == tpl_slug).first()
        if tpl:
            title = f"{tpl.name} ({tpl.specs_label}) — Tham quan 3D | Ngôi Nhà Số"
            description = tpl.summary or description
            if tpl.thumbnail_url and not tpl.thumbnail_url.startswith("data:"):
                image_path = tpl.thumbnail_url
    else:
        uid = _try_parse_uuid(clean_key)
        design = db.query(HouseDesign).filter(HouseDesign.id == uid).first() if uid else None
        if design:
            cfg = design.config_json or {}
            w = cfg.get("landWidth", 5)
            d = cfg.get("landDepth", 16)
            floors = cfg.get("floors", 3)
            beds = cfg.get("bedrooms", 3)
            baths = cfg.get("bathrooms", 2)
            author = f" • Thiết kế bởi {design.author_name}" if design.author_name else ""
            title = f"{design.name} ({w}×{d}m, {floors} tầng) — Tham quan 3D | Ngôi Nhà Số"
            description = (
                f"Tham quan ngôi nhà 3D {design.name}: diện tích {w}×{d}m, {floors} tầng, "
                f"{beds} phòng ngủ, {baths} WC{author}. Xem mặt cắt từng tầng, đi dạo 3D & bảng màu sơn."
            )
            thumb = design.thumbnail_url
            if thumb and thumb.startswith("data:image/"):
                persisted = _persist_data_url_thumbnail(thumb, design.id)
                if persisted and not persisted.startswith("data:"):
                    design.thumbnail_url = persisted
                    db.commit()
                    thumb = persisted
            if thumb and not thumb.startswith("data:"):
                image_path = thumb
            elif design.template_slug:
                tpl = db.query(HouseTemplate).filter(HouseTemplate.slug == design.template_slug).first()
                if tpl and tpl.thumbnail_url and not tpl.thumbnail_url.startswith("data:"):
                    image_path = tpl.thumbnail_url

    # Facebook crawler does not render SVG og:image well -> fallback to real jpg if still .svg
    if image_path.lower().endswith(".svg"):
        image_path = "/static/previews/templates/tropical-curved-3f.jpg"

    og_image = image_path if image_path.startswith("http") else f"{base_url}{image_path if image_path.startswith('/') else '/' + image_path}"
    canonical_url = f"{base_url}/design/{clean_key}"

    e_title = html_lib.escape(title)
    e_desc = html_lib.escape(description)
    e_img = html_lib.escape(og_image)
    e_url = html_lib.escape(canonical_url)

    html_doc = f"""<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>{e_title}</title>
  <meta name="description" content="{e_desc}" />
  <link rel="canonical" href="{e_url}" />
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="vi_VN" />
  <meta property="og:site_name" content="Ngôi Nhà Số" />
  <meta property="og:url" content="{e_url}" />
  <meta property="og:title" content="{e_title}" />
  <meta property="og:description" content="{e_desc}" />
  <meta property="og:image" content="{e_img}" />
  <meta property="og:image:width" content="900" />
  <meta property="og:image:height" content="506" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{e_title}" />
  <meta name="twitter:description" content="{e_desc}" />
  <meta name="twitter:image" content="{e_img}" />
</head>
<body>
  <h1>{e_title}</h1>
  <p>{e_desc}</p>
  <img src="{e_img}" alt="{e_title}" />
</body>
</html>"""
    return HTMLResponse(content=html_doc, status_code=200)


@router.get("", response_model=List[HouseDesignOut])
def list_designs(
    user_id: Optional[str] = Query(default=None),
    guest_session_id: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    q = db.query(HouseDesign)
    if user_id:
        q = q.filter(HouseDesign.user_id == user_id)
    elif guest_session_id:
        q = q.filter(HouseDesign.guest_session_id == guest_session_id, HouseDesign.user_id.is_(None))
    else:
        return []
    if status:
        q = q.filter(HouseDesign.status == status)
    return q.order_by(HouseDesign.updated_at.desc()).limit(limit).all()


@router.get("/public/leaderboard", response_model=List[HouseDesignOut])
def list_public_leaderboard(
    period: str = Query(default="week", description="day | week | month | all"),
    limit: int = Query(default=12, ge=1, le=50),
    db: Session = Depends(get_db),
):
    """Bảng xếp hạng các thiết kế công khai theo lượt thích & lượt xem nhiều nhất (ngày / tuần / tháng / tất cả)."""
    q = db.query(HouseDesign).filter(HouseDesign.is_public.is_(True))
    now = datetime.datetime.utcnow()
    if period == "day":
        q = q.filter(HouseDesign.updated_at >= now - datetime.timedelta(days=1))
    elif period == "week":
        q = q.filter(HouseDesign.updated_at >= now - datetime.timedelta(days=7))
    elif period == "month":
        q = q.filter(HouseDesign.updated_at >= now - datetime.timedelta(days=30))

    # Rank primarily by combined engagement score (likes weighted 3x + views), then likes, then views
    rows = (
        q.order_by(
            (HouseDesign.like_count * 3 + HouseDesign.view_count).desc(),
            HouseDesign.like_count.desc(),
            HouseDesign.view_count.desc(),
            HouseDesign.updated_at.desc(),
        )
        .limit(limit)
        .all()
    )
    return rows


@router.patch("/{design_id}/visibility", response_model=HouseDesignOut)
def update_design_visibility(
    design_id: UUID,
    is_public: bool = Query(...),
    db: Session = Depends(get_db),
):
    """Bật/tắt chế độ công khai cho 1 thiết kế."""
    design = db.query(HouseDesign).filter(HouseDesign.id == design_id).first()
    if not design:
        raise HTTPException(status_code=404, detail="Không tìm thấy thiết kế")
    design.is_public = is_public
    design.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(design)
    return design


class DesignRenameRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)


@router.patch("/{design_id}/rename", response_model=HouseDesignOut)
def rename_design(
    design_id: UUID,
    payload: DesignRenameRequest,
    session_id: Optional[str] = Query(None),
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    """Đổi tên thiết kế (chủ sở hữu theo tài khoản hoặc session_id, hoặc Admin)."""
    design = db.query(HouseDesign).filter(HouseDesign.id == design_id).first()
    if not design:
        raise HTTPException(status_code=404, detail="Không tìm thấy thiết kế")

    is_admin = bool(current_user and str(current_user.role or "").lower() in ("admin", "company_admin"))
    is_user_owner = bool(current_user and design.user_id and design.user_id == current_user.id)
    is_session_owner = bool(session_id and design.guest_session_id and design.guest_session_id == session_id)
    if not (is_admin or is_user_owner or is_session_owner):
        raise HTTPException(status_code=403, detail="Bạn không có quyền đổi tên thiết kế này")

    cleaned = payload.name.strip()[:160]
    if not cleaned:
        raise HTTPException(status_code=400, detail="Tên thiết kế không được để trống")

    design.name = cleaned
    design.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(design)
    return design


def _try_parse_uuid(val: str) -> Optional[UUID]:
    try:
        return UUID(val)
    except Exception:
        return None


@router.get("/{design_key}/engagement", response_model=DesignEngagementOut)
def get_design_engagement(
    design_key: str,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    uid = _try_parse_uuid(design_key)
    design = db.query(HouseDesign).filter(HouseDesign.id == uid).first() if uid else None
    tpl = None
    if not design and design_key.startswith("tpl-"):
        tpl = db.query(HouseTemplate).filter(HouseTemplate.slug == design_key[4:]).first()
    like_count = db.query(DesignLike).filter(DesignLike.design_key == design_key).count()
    liked_by_me = False
    if current_user:
        liked_by_me = (
            db.query(DesignLike)
            .filter(DesignLike.design_key == design_key, DesignLike.user_id == current_user.id)
            .first()
            is not None
        )
    comments = (
        db.query(DesignComment)
        .filter(DesignComment.design_key == design_key)
        .order_by(DesignComment.created_at.desc())
        .limit(100)
        .all()
    )
    resolved_views = design.view_count if design else (tpl.view_count if tpl else 0)
    return DesignEngagementOut(
        design_key=design_key,
        view_count=resolved_views or 0,
        like_count=like_count,
        liked_by_me=liked_by_me,
        comments=[DesignCommentOut.model_validate(c) for c in comments],
    )


@router.post("/{design_key}/view")
def increment_design_view(design_key: str, db: Session = Depends(get_db)):
    """Mỗi lần có người mở link thiết kế hoặc mẫu nhà, tăng view_count lên 1 (không yêu cầu đăng nhập)."""
    uid = _try_parse_uuid(design_key)
    design = db.query(HouseDesign).filter(HouseDesign.id == uid).first() if uid else None
    view_count = 1
    if design:
        design.view_count = (design.view_count or 0) + 1
        db.commit()
        db.refresh(design)
        view_count = design.view_count
    elif design_key.startswith("tpl-"):
        tpl = db.query(HouseTemplate).filter(HouseTemplate.slug == design_key[4:]).first()
        if tpl:
            tpl.view_count = (tpl.view_count or 0) + 1
            db.commit()
            db.refresh(tpl)
            view_count = tpl.view_count
    like_count = db.query(DesignLike).filter(DesignLike.design_key == design_key).count()
    return {"view_count": view_count, "like_count": like_count}


@router.post("/{design_key}/like")
def toggle_design_like(
    design_key: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Yêu cầu đăng nhập: thêm hoặc bỏ lượt thích trong bảng design_likes."""
    existing = (
        db.query(DesignLike)
        .filter(DesignLike.design_key == design_key, DesignLike.user_id == current_user.id)
        .first()
    )
    if existing:
        db.delete(existing)
        liked = False
    else:
        db.add(DesignLike(design_key=design_key, user_id=current_user.id))
        liked = True
    db.flush()

    like_count = db.query(DesignLike).filter(DesignLike.design_key == design_key).count()
    uid = _try_parse_uuid(design_key)
    design = db.query(HouseDesign).filter(HouseDesign.id == uid).first() if uid else None
    if design:
        design.like_count = like_count
    db.commit()
    return {"liked_by_me": liked, "like_count": like_count}


@router.post("/{design_key}/comments", response_model=DesignCommentOut)
def create_design_comment(
    design_key: str,
    payload: DesignCommentCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Yêu cầu đăng nhập: gửi nhận xét cho căn nhà."""
    comment = DesignComment(
        design_key=design_key,
        user_id=current_user.id,
        author_name=current_user.full_name,
        content=payload.content.strip(),
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return comment


@router.delete("/{design_key}/comments/{comment_id}")
def delete_design_comment(
    design_key: str,
    comment_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    comment = (
        db.query(DesignComment)
        .filter(DesignComment.id == comment_id, DesignComment.design_key == design_key)
        .first()
    )
    if not comment:
        raise HTTPException(status_code=404, detail="Không tìm thấy nhận xét")
    if comment.user_id != current_user.id and current_user.role != "ADMIN":
        raise HTTPException(status_code=403, detail="Bạn không có quyền xóa nhận xét này")
    db.delete(comment)
    db.commit()
    return {"ok": True}


@router.get("/{design_id}", response_model=HouseDesignOut)
def get_design_detail(design_id: UUID, db: Session = Depends(get_db)):
    """Lấy chi tiết 1 thiết kế nhà để hiển thị trên trang chia sẻ tham quan 3D."""
    design = db.query(HouseDesign).filter(HouseDesign.id == design_id).first()
    if not design:
        raise HTTPException(status_code=404, detail="Không tìm thấy thiết kế")
    return design


def _extract_client_ip(request: Request) -> Optional[str]:
    """Lấy IP thực của người dùng (hỗ trợ chạy sau Nginx / Cloudflare / Reverse Proxy)."""
    for header in ("cf-connecting-ip", "x-forwarded-for", "x-real-ip"):
        val = request.headers.get(header)
        if val:
            first_ip = val.split(",")[0].strip()
            if first_ip:
                return first_ip[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return None


@router.post("/upsert", response_model=HouseDesignOut)
def upsert_design_and_draft(
    payload: HouseDesignUpsertRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Tạo mới hoặc cập nhật thiết kế (kể cả bản nháp auto-save).
    Mỗi lần lưu sẽ tăng `current_version` và ghi thêm 1 bản ghi snapshot vào `house_revisions`.
    """
    client_ip = _extract_client_ip(request)
    design: Optional[HouseDesign] = None
    if payload.design_id:
        design = db.query(HouseDesign).filter(HouseDesign.id == payload.design_id).first()

    now = datetime.datetime.utcnow()
    if design is None and payload.status == "draft":
        # Reuse existing draft for the same user or browser fingerprint so auto-save never spams duplicate drafts!
        if payload.user_id:
            design = (
                db.query(HouseDesign)
                .filter(HouseDesign.user_id == payload.user_id, HouseDesign.status == "draft")
                .order_by(HouseDesign.updated_at.desc())
                .first()
            )
        elif payload.guest_session_id:
            design = (
                db.query(HouseDesign)
                .filter(
                    HouseDesign.guest_session_id == payload.guest_session_id,
                    HouseDesign.user_id.is_(None),
                    HouseDesign.status == "draft",
                )
                .order_by(HouseDesign.updated_at.desc())
                .first()
            )

    prev_status = design.status if design is not None else None
    is_newly_created = design is None

    # Kiểm tra hạn mức max_designs theo Gói dịch vụ khi lưu mới 1 thiết kế chính thức
    if payload.status == "saved" and (is_newly_created or prev_status == "draft") and payload.user_id:
        uid_parsed = _try_parse_uuid(payload.user_id)
        if uid_parsed:
            owner_u = db.query(User).filter(User.id == uid_parsed, User.deleted_at.is_(None)).first()
            if owner_u:
                require_quota(db, owner_u, "max_designs", "thiết kế 3D đã lưu")

    if design is None:
        design = HouseDesign(
            user_id=payload.user_id,
            guest_session_id=payload.guest_session_id,
            client_ip=client_ip,
            template_slug=payload.template_slug,
            name=payload.name,
            author_name=payload.author_name,
            status=payload.status,
            is_public=bool(payload.is_public) if payload.is_public is not None else False,
            current_version=1,
            config_json=payload.config_json,
            concept_json=payload.concept_json,
            land_photo_url=payload.land_photo_url,
            composite_image_url=payload.composite_image_url,
            thumbnail_url=payload.thumbnail_url,
            created_at=now,
            updated_at=now,
        )
        db.add(design)
        db.flush()
        persisted_thumb = _persist_data_url_thumbnail(payload.thumbnail_url, design.id)
        if persisted_thumb != design.thumbnail_url:
            design.thumbnail_url = persisted_thumb
        db.add(
            HouseRevision(
                design_id=design.id,
                version=1,
                source=payload.source,
                note=payload.revision_note or "Khởi tạo thiết kế",
                config_json=payload.config_json,
                concept_json=payload.concept_json,
                thumbnail_url=persisted_thumb,
                created_at=now,
            )
        )
    else:
        design.name = payload.name or design.name
        if payload.author_name is not None:
            design.author_name = payload.author_name
        design.status = payload.status or design.status
        if payload.is_public is not None:
            design.is_public = payload.is_public
        design.config_json = payload.config_json
        if payload.concept_json is not None:
            design.concept_json = payload.concept_json
        if payload.land_photo_url is not None:
            design.land_photo_url = payload.land_photo_url
        if payload.composite_image_url is not None:
            design.composite_image_url = payload.composite_image_url
        persisted_thumb = _persist_data_url_thumbnail(payload.thumbnail_url, design.id)
        if persisted_thumb is not None:
            design.thumbnail_url = persisted_thumb
        if client_ip:
            design.client_ip = client_ip
        design.updated_at = now

        if payload.create_revision:
            next_ver = (design.current_version or 0) + 1
            design.current_version = next_ver
            db.add(
                HouseRevision(
                    design_id=design.id,
                    version=next_ver,
                    source=payload.source,
                    note=payload.revision_note,
                    config_json=payload.config_json,
                    concept_json=payload.concept_json,
                    thumbnail_url=persisted_thumb,
                    created_at=now,
                )
            )

    db.commit()
    db.refresh(design)

    # Only notify Telegram ONCE when a real design is saved/published (NEVER spam on auto-save drafts!)
    should_notify_telegram = (
        (is_newly_created and design.status in ("saved", "published"))
        or (prev_status == "draft" and design.status in ("saved", "published"))
    )
    if should_notify_telegram:
        cfg = design.config_json or {}
        specs = f"{cfg.get('landWidth', 5)}×{cfg.get('landDepth', 16)}m • {cfg.get('floors', 3)} tầng • {cfg.get('bedrooms', 3)} PN • {cfg.get('bathrooms', 2)} WC"
        notify_new_design_created(
            design_id=str(design.id),
            name=design.name,
            author_name=design.author_name,
            specs_summary=specs,
            is_public=bool(design.is_public),
        )

    return design


@router.get("/{design_id}/revisions", response_model=List[HouseRevisionOut])
def list_design_revisions(
    design_id: UUID,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    design = db.query(HouseDesign).filter(HouseDesign.id == design_id).first()
    if not design:
        raise HTTPException(status_code=404, detail="Không tìm thấy thiết kế")
    return (
        db.query(HouseRevision)
        .filter(HouseRevision.design_id == design_id)
        .order_by(HouseRevision.version.desc())
        .limit(limit)
        .all()
    )


@router.post("/{design_id}/restore/{version}", response_model=HouseDesignOut)
def restore_design_version(
    design_id: UUID,
    version: int,
    db: Session = Depends(get_db),
):
    design = db.query(HouseDesign).filter(HouseDesign.id == design_id).first()
    if not design:
        raise HTTPException(status_code=404, detail="Không tìm thấy thiết kế")
    rev = (
        db.query(HouseRevision)
        .filter(HouseRevision.design_id == design_id, HouseRevision.version == version)
        .first()
    )
    if not rev:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy phiên bản v{version}")

    next_ver = (design.current_version or 0) + 1
    design.current_version = next_ver
    design.config_json = rev.config_json
    design.concept_json = rev.concept_json
    design.updated_at = datetime.datetime.utcnow()

    db.add(
        HouseRevision(
            design_id=design.id,
            version=next_ver,
            source="restore",
            note=f"Khôi phục từ phiên bản v{version}",
            config_json=rev.config_json,
            concept_json=rev.concept_json,
            thumbnail_url=rev.thumbnail_url,
        )
    )
    db.commit()
    db.refresh(design)
    return design


@router.delete("/{design_id}")
def delete_design(design_id: UUID, db: Session = Depends(get_db)):
    design = db.query(HouseDesign).filter(HouseDesign.id == design_id).first()
    if not design:
        raise HTTPException(status_code=404, detail="Không tìm thấy thiết kế")
    db.delete(design)
    db.commit()
    return {"ok": True}
