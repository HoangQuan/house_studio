import datetime
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_optional_current_user
from app.core.config import settings
from app.db.session import get_db
from app.models.ai_call_log import AICallLog
from app.models.pricing_material import PricingMaterial
from app.models.user import User
from app.schemas.house import (
    AIAnalyzeRequest,
    AICallLogOut,
    AIChatRequest,
    AICompositeRequest,
    AICompositeResponse,
    AIJsonResponse,
)
from app.services.house_ai_service import run_composite_ai_task, run_json_ai_task

router = APIRouter(prefix="/ai", tags=["AI Architect (Server-side Secure)"])

AI_DAILY_LIMIT_CODE = "ai_daily_limit"


def _extract_client_ip(request: Request) -> Optional[str]:
    """Lấy IP thực của người dùng (hỗ trợ Nginx / Cloudflare / Reverse Proxy)."""
    for header in ("cf-connecting-ip", "x-forwarded-for", "x-real-ip"):
        val = request.headers.get(header)
        if val:
            first_ip = val.split(",")[0].strip()
            if first_ip:
                return first_ip[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return None


def _check_ai_daily_quota(
    db: Session,
    current_user: Optional[User],
    effective_user_id: Optional[str],
    guest_session_id: Optional[str],
    client_ip: Optional[str] = None,
) -> None:
    """Kiểm tra hạn mức gọi AI theo ngày (UTC+7). -1 = không giới hạn, Admin được miễn."""
    if current_user and str(current_user.role or "").upper() in ("ADMIN", "COMPANY_ADMIN"):
        return

    setting_row = db.query(PricingMaterial).filter(PricingMaterial.code == AI_DAILY_LIMIT_CODE).first()
    daily_limit = int(round(setting_row.unit_price)) if setting_row is not None else -1
    if daily_limit < 0:
        return  # -1 = Không giới hạn

    now_utc = datetime.datetime.utcnow()
    now_vn = now_utc + datetime.timedelta(hours=7)
    vn_midnight = datetime.datetime(now_vn.year, now_vn.month, now_vn.day)
    today_start_utc = vn_midnight - datetime.timedelta(hours=7)
    next_reset_vn = vn_midnight + datetime.timedelta(days=1)

    q = db.query(AICallLog).filter(
        AICallLog.created_at >= today_start_utc,
        AICallLog.status == "success",
    )
    if effective_user_id:
        q = q.filter(AICallLog.user_id == str(effective_user_id))
    elif guest_session_id:
        q = q.filter(AICallLog.guest_session_id == guest_session_id)
    elif client_ip:
        q = q.filter(AICallLog.client_ip == client_ip)
    else:
        return

    used_today = q.count()
    if used_today >= daily_limit:
        rem_secs = max(60, int((next_reset_vn - now_vn).total_seconds()))
        rem_h = rem_secs // 3600
        rem_m = (rem_secs % 3600) // 60
        reset_label = next_reset_vn.strftime("%H:%M ngày %d/%m/%Y")
        raise HTTPException(
            status_code=429,
            detail=(
                f"Bạn đã hết hạn mức gọi AI Ngôi Nhà Số hôm nay ({used_today}/{daily_limit} lượt). "
                f"Bạn vẫn có thể thực hiện yêu cầu thủ công trực tiếp trên bản thiết kế, "
                f"liên hệ Admin để nâng cấp hoặc chờ đến {reset_label} (còn {rem_h} giờ {rem_m} phút)."
            ),
        )


@router.post("/analyze", response_model=AIJsonResponse)
async def ai_analyze_initial(
    payload: AIAnalyzeRequest,
    request: Request,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    eff_uid = str(current_user.id) if current_user else payload.user_id
    client_ip = _extract_client_ip(request)
    _check_ai_daily_quota(db, current_user, eff_uid, payload.guest_session_id, client_ip)
    return await run_json_ai_task(
        db,
        stage="step1_analyze",
        prompt=payload.prompt,
        gemini_model=settings.GEMINI_PLANNER_MODEL,
        land_photo_url=payload.land_photo_url,
        design_id=payload.design_id,
        user_id=eff_uid,
        guest_session_id=payload.guest_session_id,
        client_ip=client_ip,
    )


@router.post("/chat", response_model=AIJsonResponse)
async def ai_chat_patch(
    payload: AIChatRequest,
    request: Request,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    eff_uid = str(current_user.id) if current_user else payload.user_id
    client_ip = _extract_client_ip(request)
    _check_ai_daily_quota(db, current_user, eff_uid, payload.guest_session_id, client_ip)
    return await run_json_ai_task(
        db,
        stage="step2_chat",
        prompt=payload.prompt,
        gemini_model=settings.GEMINI_CHAT_MODEL,
        design_id=payload.design_id,
        user_id=eff_uid,
        guest_session_id=payload.guest_session_id,
        client_ip=client_ip,
    )


@router.post("/composite", response_model=AICompositeResponse)
async def ai_generate_composite(
    payload: AICompositeRequest,
    request: Request,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    eff_uid = str(current_user.id) if current_user else payload.user_id
    client_ip = _extract_client_ip(request)
    _check_ai_daily_quota(db, current_user, eff_uid, payload.guest_session_id, client_ip)
    return await run_composite_ai_task(
        db,
        prompt=payload.prompt,
        land_photo_url=payload.land_photo_url,
        house_snapshot_url=payload.house_snapshot_url,
        pre_composite_url=payload.pre_composite_url,
        design_id=payload.design_id,
        user_id=eff_uid,
        guest_session_id=payload.guest_session_id,
        client_ip=client_ip,
    )


@router.get("/logs", response_model=List[AICallLogOut])
def list_ai_call_logs(
    design_id: Optional[UUID] = Query(default=None),
    stage: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    q = db.query(AICallLog)
    if design_id:
        q = q.filter(AICallLog.design_id == design_id)
    if stage:
        q = q.filter(AICallLog.stage == stage)
    return q.order_by(AICallLog.created_at.desc()).limit(limit).all()
