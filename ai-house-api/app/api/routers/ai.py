from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_optional_current_user
from app.core.config import settings
from app.db.session import get_db
from app.models.ai_call_log import AICallLog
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


@router.post("/analyze", response_model=AIJsonResponse)
async def ai_analyze_initial(
    payload: AIAnalyzeRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    return await run_json_ai_task(
        db,
        stage="step1_analyze",
        prompt=payload.prompt,
        gemini_model=settings.GEMINI_PLANNER_MODEL,
        land_photo_url=payload.land_photo_url,
        design_id=payload.design_id,
        user_id=str(current_user.id) if current_user else payload.user_id,
        guest_session_id=payload.guest_session_id,
    )


@router.post("/chat", response_model=AIJsonResponse)
async def ai_chat_patch(
    payload: AIChatRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    return await run_json_ai_task(
        db,
        stage="step2_chat",
        prompt=payload.prompt,
        gemini_model=settings.GEMINI_CHAT_MODEL,
        design_id=payload.design_id,
        user_id=str(current_user.id) if current_user else payload.user_id,
        guest_session_id=payload.guest_session_id,
    )


@router.post("/composite", response_model=AICompositeResponse)
async def ai_generate_composite(
    payload: AICompositeRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    return await run_composite_ai_task(
        db,
        prompt=payload.prompt,
        land_photo_url=payload.land_photo_url,
        house_snapshot_url=payload.house_snapshot_url,
        design_id=payload.design_id,
        user_id=str(current_user.id) if current_user else payload.user_id,
        guest_session_id=payload.guest_session_id,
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
