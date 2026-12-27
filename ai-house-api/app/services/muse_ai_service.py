"""
Muse AI Multi-Node Client — ported cleanly from LMS-ICI/lms_api/app/services/muse_ai_service.py.
Hỗ trợ:
1. Cấu hình nhiều node qua MUSE_ACCOUNTS (JSON array hoặc comma-separated) hoặc MUSE_BASE_URL + MUSE_API_TOKEN.
2. Cooldown tự động & failover sang node dự phòng khi gặp 429 / 5xx / timeout.
3. Gọi trực tiếp POST {base_url}/ask (Bearer token) và hỗ trợ Reply-To v2 job callback lưu vào bảng muse_jobs.
"""

import asyncio
import datetime
import hashlib
import json
import logging
import os
import secrets
import time
import uuid
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.muse_job import MuseJob

logger = logging.getLogger(__name__)

_local_cooldown_accounts: Dict[str, float] = {}
_current_account_index: int = 0
_FAILOVER_NODE_TIMEOUT_SECONDS = 90.0


def _get_account_key_id(base_url: str, api_token: str = "") -> str:
    raw = (api_token or "").strip() or (base_url or "").strip().rstrip("/")
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def parse_muse_accounts(raw_config: Optional[str] = None) -> List[Dict[str, str]]:
    accounts: List[Dict[str, str]] = []
    config_str = (raw_config or settings.MUSE_ACCOUNTS or os.getenv("MUSE_ACCOUNTS", "")).strip()

    if config_str.startswith("[") and config_str.endswith("]"):
        try:
            parsed = json.loads(config_str)
            if isinstance(parsed, list):
                for item in parsed:
                    if isinstance(item, dict):
                        base_url = str(item.get("base_url") or item.get("url") or "").strip().rstrip("/")
                        token = str(item.get("api_token") or item.get("token") or item.get("key") or "").strip()
                        if base_url:
                            accounts.append({"base_url": base_url, "api_token": token})
                if accounts:
                    return accounts
        except Exception as exc:
            logger.warning("Không thể parse JSON MUSE_ACCOUNTS: %s", exc)

    if config_str and ":" in config_str:
        for pair in [p.strip() for p in config_str.split(",") if p.strip()]:
            if "://" in pair:
                scheme, rest = pair.split("://", 1)
                if ":" in rest:
                    host_part, token_part = rest.rsplit(":", 1)
                    accounts.append(
                        {
                            "base_url": f"{scheme}://{host_part.strip().rstrip('/')}",
                            "api_token": token_part.strip().strip("\"'"),
                        }
                    )
        if accounts:
            return accounts

    single_url = (settings.MUSE_BASE_URL or "").strip().rstrip("/")
    single_token = (settings.MUSE_API_TOKEN or "").strip()
    if single_url and single_token:
        accounts.append({"base_url": single_url, "api_token": single_token})

    return accounts


def has_configured_muse_accounts() -> bool:
    return any(acc.get("base_url") and acc.get("api_token") for acc in parse_muse_accounts())


def _is_cooldown(base_url: str, api_token: str) -> bool:
    key_id = _get_account_key_id(base_url, api_token)
    expiry = _local_cooldown_accounts.get(key_id)
    if not expiry:
        return False
    if time.time() < expiry:
        return True
    _local_cooldown_accounts.pop(key_id, None)
    return False


def _mark_cooldown(base_url: str, api_token: str, seconds: int = 60, reason: str = "") -> None:
    key_id = _get_account_key_id(base_url, api_token)
    _local_cooldown_accounts[key_id] = time.time() + seconds
    logger.warning("[Muse AI] Node %s vào cooldown %ss (%s)", base_url, seconds, reason)


def _select_candidates() -> List[Dict[str, str]]:
    global _current_account_index
    accounts = parse_muse_accounts()
    if not accounts:
        return []
    rotated = accounts[_current_account_index % len(accounts) :] + accounts[: _current_account_index % len(accounts)]
    _current_account_index = (_current_account_index + 1) % len(accounts)
    healthy = [a for a in rotated if not _is_cooldown(a["base_url"], a["api_token"])]
    cooling = [a for a in rotated if _is_cooldown(a["base_url"], a["api_token"])]
    return healthy + cooling


def _extract_text(data: Dict[str, Any]) -> str:
    for key in ("text", "reply", "response", "answer", "content", "output"):
        val = data.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    if isinstance(data.get("result"), dict):
        return _extract_text(data["result"])
    return ""


def _extract_image_url(data: Dict[str, Any]) -> Optional[str]:
    """Trích xuất URL hoặc data-URI ảnh từ phản hồi Muse AI (hỗ trợ cả image_url, image_base64, images[0], result.*)."""
    for key in ("image_url", "media_url", "image", "image_base64"):
        val = data.get(key)
        if isinstance(val, str) and val.strip():
            s = val.strip()
            if s.startswith(("http://", "https://", "data:image/", "/")):
                return s
            if len(s) > 100:
                return f"data:image/png;base64,{s}"
    imgs = data.get("images")
    if isinstance(imgs, list) and imgs:
        first = imgs[0]
        if isinstance(first, str) and first.strip():
            s = first.strip()
            return s if s.startswith(("http://", "https://", "data:image/", "/")) else f"data:image/png;base64,{s}"
        if isinstance(first, dict):
            nested = _extract_image_url(first)
            if nested:
                return nested
    if isinstance(data.get("result"), dict):
        return _extract_image_url(data["result"])
    return None


async def ask_muse(
    prompt: str,
    image_base64: Optional[str] = None,
    images_base64: Optional[List[str]] = None,
    action: str = "chat",
    timeout: float = 120.0,
    db: Optional[Session] = None,
    user_id: Optional[str] = None,
    design_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Gửi prompt tới cụm node Muse AI (POST {base_url}/ask).
    Nếu có cấu hình MUSE_JOB_REPLY_TO_BASE_URL và truyền db, tạo bản ghi MuseJob (Reply-To v2) để nhận callback event.
    """
    candidates = _select_candidates()
    if not candidates:
        raise RuntimeError("Chưa cấu hình tài khoản Muse AI (MUSE_ACCOUNTS / MUSE_API_TOKEN).")

    reply_to_base = (settings.MUSE_JOB_REPLY_TO_BASE_URL or "").strip().rstrip("/")
    use_reply_to = bool(reply_to_base and db is not None)

    job_id: Optional[str] = None
    job_token: Optional[str] = None
    if use_reply_to and db is not None:
        job_id = f"mh_{uuid.uuid4().hex[:20]}"
        job_token = secrets.token_urlsafe(24)
        token_hash = hashlib.sha256(job_token.encode("utf-8")).hexdigest()
        job = MuseJob(
            job_id=job_id,
            action=action,
            user_id=user_id,
            design_id=design_id,
            reply_to=reply_to_base,
            job_token_hash=token_hash,
            status="queued",
            created_at=datetime.datetime.utcnow(),
            updated_at=datetime.datetime.utcnow(),
        )
        db.add(job)
        db.commit()

    payload: Dict[str, Any] = {"prompt": prompt, "action": action}
    if image_base64:
        payload["image_base64"] = image_base64
    if images_base64:
        payload["images_base64"] = images_base64
    if use_reply_to and job_id and job_token:
        payload["job_id"] = job_id
        payload["reply_to"] = f"{reply_to_base}/jobs/{job_id}/events"
        payload["job_token"] = job_token

    last_error: Optional[Exception] = None

    for idx, acc in enumerate(candidates):
        base_url = acc["base_url"].rstrip("/")
        token = acc.get("api_token", "")
        ask_url = f"{base_url}/ask"
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"

        is_last = idx >= len(candidates) - 1
        node_timeout = timeout if (image_base64 or is_last) else min(timeout, _FAILOVER_NODE_TIMEOUT_SECONDS)
        started = time.time()

        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(timeout=node_timeout, connect=15.0, read=node_timeout, write=30.0),
                follow_redirects=True,
                verify=False,
            ) as client:
                resp = await client.post(ask_url, json=payload, headers=headers)

                if resp.status_code == 200:
                    duration = round(time.time() - started, 2)
                    try:
                        data = resp.json()
                    except Exception:
                        data = {"text": resp.text}

                    text = _extract_text(data)
                    img_url = _extract_image_url(data)
                    if use_reply_to and db is not None and job_id:
                        job_row = db.query(MuseJob).filter(MuseJob.job_id == job_id).first()
                        if job_row:
                            job_row.status = "completed"
                            job_row.node_base_url = base_url
                            job_row.text = text
                            job_row.image_url = img_url
                            job_row.result = data
                            job_row.duration_seconds = duration
                            job_row.finished_at = datetime.datetime.utcnow()
                            db.commit()

                    return {
                        "success": True,
                        "provider": "muse",
                        "job_id": job_id,
                        "base_url": base_url,
                        "api_token": token,
                        "text": text,
                        "image_url": img_url,
                        "raw": data,
                        "http_status": 200,
                        "duration_seconds": duration,
                    }

                # Reply-To v2 accepted (202): poll MuseJob row updated by POST /api/v1/muse/jobs/{job_id}/events
                if resp.status_code == 202 and use_reply_to and db is not None and job_id:
                    job_row = db.query(MuseJob).filter(MuseJob.job_id == job_id).first()
                    if job_row:
                        job_row.status = "running"
                        job_row.node_base_url = base_url
                        job_row.started_at = datetime.datetime.utcnow()
                        db.commit()

                    deadline = time.time() + max(timeout, 180.0)
                    while time.time() < deadline:
                        await asyncio.sleep(1.5)
                        db.expire_all()
                        job_row = db.query(MuseJob).filter(MuseJob.job_id == job_id).first()
                        if not job_row:
                            break
                        if job_row.status == "completed":
                            return {
                                "success": True,
                                "provider": "muse",
                                "job_id": job_id,
                                "base_url": base_url,
                                "text": job_row.text or "",
                                "image_url": job_row.image_url,
                                "raw": job_row.result or {},
                                "http_status": 200,
                                "duration_seconds": job_row.duration_seconds or round(time.time() - started, 2),
                            }
                        if job_row.status in ("failed", "error"):
                            raise RuntimeError(job_row.error or "Muse job failed via callback")
                    raise TimeoutError(f"Muse job {job_id} quá thời gian chờ callback")

                err_preview = resp.text[:400]
                if resp.status_code in (429, 500, 502, 503, 504):
                    _mark_cooldown(base_url, token, 120 if resp.status_code == 429 else 60, f"HTTP {resp.status_code}")
                last_error = RuntimeError(f"Muse node {base_url} HTTP {resp.status_code}: {err_preview}")

        except Exception as exc:
            _mark_cooldown(base_url, token, 60, str(exc)[:120])
            last_error = exc
            logger.warning("[Muse AI] Lỗi trên node %s, thử node kế tiếp: %s", base_url, exc)

    if use_reply_to and db is not None and job_id:
        job_row = db.query(MuseJob).filter(MuseJob.job_id == job_id).first()
        if job_row:
            job_row.status = "failed"
            job_row.error = str(last_error)
            job_row.finished_at = datetime.datetime.utcnow()
            db.commit()

    raise last_error or RuntimeError("Tất cả các node Muse AI đều thất bại.")
