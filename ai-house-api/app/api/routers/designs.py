import datetime
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_optional_current_user
from app.db.session import get_db
from app.models.design_engagement import DesignComment, DesignLike
from app.models.house_design import HouseDesign
from app.models.house_revision import HouseRevision
from app.models.user import User
from app.schemas.house import (
    DesignCommentCreateRequest,
    DesignCommentOut,
    DesignEngagementOut,
    HouseDesignOut,
    HouseDesignUpsertRequest,
    HouseRevisionOut,
)

router = APIRouter(prefix="/designs", tags=["House Designs & Drafts"])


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
        q = q.filter(HouseDesign.guest_session_id == guest_session_id)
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
    return DesignEngagementOut(
        design_key=design_key,
        view_count=design.view_count if design else 0,
        like_count=like_count,
        liked_by_me=liked_by_me,
        comments=[DesignCommentOut.model_validate(c) for c in comments],
    )


@router.post("/{design_key}/view")
def increment_design_view(design_key: str, db: Session = Depends(get_db)):
    uid = _try_parse_uuid(design_key)
    design = db.query(HouseDesign).filter(HouseDesign.id == uid).first() if uid else None
    if design:
        design.view_count = (design.view_count or 0) + 1
        db.commit()
    like_count = db.query(DesignLike).filter(DesignLike.design_key == design_key).count()
    return {"view_count": design.view_count if design else 1, "like_count": like_count}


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


@router.post("/upsert", response_model=HouseDesignOut)
def upsert_design_and_draft(
    payload: HouseDesignUpsertRequest,
    db: Session = Depends(get_db),
):
    """
    Tạo mới hoặc cập nhật thiết kế (kể cả bản nháp auto-save).
    Mỗi lần lưu sẽ tăng `current_version` và ghi thêm 1 bản ghi snapshot vào `house_revisions`.
    """
    design: Optional[HouseDesign] = None
    if payload.design_id:
        design = db.query(HouseDesign).filter(HouseDesign.id == payload.design_id).first()

    now = datetime.datetime.utcnow()
    if design is None:
        design = HouseDesign(
            user_id=payload.user_id,
            guest_session_id=payload.guest_session_id,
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
        db.add(
            HouseRevision(
                design_id=design.id,
                version=1,
                source=payload.source,
                note=payload.revision_note or "Khởi tạo thiết kế",
                config_json=payload.config_json,
                concept_json=payload.concept_json,
                thumbnail_url=payload.thumbnail_url,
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
        if payload.thumbnail_url is not None:
            design.thumbnail_url = payload.thumbnail_url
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
                    thumbnail_url=payload.thumbnail_url,
                    created_at=now,
                )
            )

    db.commit()
    db.refresh(design)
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
