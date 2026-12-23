"""Receiver cho giao thức Reply-To v2 của cụm node Muse AI (bê chuẩn từ lms_api)."""

import datetime
import hashlib
import hmac
from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.muse_job import MuseJob

router = APIRouter(prefix="/muse", tags=["Muse AI Callbacks"])


@router.post("/jobs/{job_id}/events")
def receive_muse_job_event(
    job_id: str,
    payload: Dict[str, Any],
    authorization: Optional[str] = Header(default=None),
    x_job_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    job = db.query(MuseJob).filter(MuseJob.job_id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Muse job not found")

    raw_token = x_job_token or ""
    if not raw_token and authorization and authorization.lower().startswith("bearer "):
        raw_token = authorization.split(" ", 1)[1].strip()
    if raw_token:
        incoming_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        if not hmac.compare_digest(incoming_hash, job.job_token_hash):
            raise HTTPException(status_code=401, detail="Invalid job token")

    now = datetime.datetime.utcnow()
    ev_type = str(payload.get("event") or payload.get("status") or "").lower()
    seq = int(payload.get("seq") or (job.last_seq + 1))

    events = list(job.events or [])
    events.append({"seq": seq, "event": ev_type, "at": now.isoformat()})
    job.events = events[-50:]
    job.last_seq = max(job.last_seq, seq)
    job.last_event_at = now
    job.updated_at = now

    if ev_type in ("completed", "done", "success"):
        job.status = "completed"
        job.text = payload.get("text") or (payload.get("result") or {}).get("text") or job.text
        job.image_url = payload.get("image_url") or (payload.get("result") or {}).get("image_url") or job.image_url
        job.result = payload.get("result") or payload
        job.finished_at = now
        if job.started_at:
            job.duration_seconds = round((now - job.started_at).total_seconds(), 2)
    elif ev_type in ("failed", "error"):
        job.status = "failed"
        job.error = str(payload.get("error") or payload.get("message") or "Unknown Muse error")
        job.finished_at = now
    elif ev_type in ("started", "running", "progress"):
        job.status = "running"
        if not job.started_at:
            job.started_at = now
        if payload.get("note"):
            job.note = str(payload.get("note"))

    db.commit()
    return {"ok": True, "job_id": job_id, "status": job.status}
