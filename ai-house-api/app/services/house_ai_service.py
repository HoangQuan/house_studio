"""
Unified House AI Orchestrator:
- Điều phối giữa Muse AI (đa node failover) và Gemini API theo biến AI_PROVIDER ("auto" | "muse" | "gemini").
- Tự động ghi toàn bộ lịch sử gọi AI vào bảng PostgreSQL `ai_call_logs` (prompt, JSON, token, latency, lỗi chi tiết).
- Trả thông báo lỗi chung chung, an toàn về frontend trong khi ghi log chi tiết trên server.
"""

import base64
import json
import logging
from pathlib import Path
import re
import time
from typing import Any, Dict, Optional
from uuid import UUID, uuid4

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.ai_call_log import AICallLog
from app.services.gemini_ai_service import (
    generate_composite_with_gemini,
    generate_json_with_gemini,
)
from app.services.muse_ai_service import ask_muse, has_configured_muse_accounts

logger = logging.getLogger(__name__)

COMPOSITE_UPLOADS_DIR = Path(__file__).resolve().parents[2] / "static" / "uploads" / "composites"


async def _persist_composite_image_locally(
    raw_url: str,
    *,
    bearer_token: Optional[str] = None,
    base_url: Optional[str] = None,
) -> str:
    """
    Tải ảnh phối cảnh từ Muse AI (hoặc decode data:image base64) và lưu trực tiếp về
    `/static/uploads/composites/<uuid>.<ext>` trên server Ngôi Nhà Số để trình duyệt luôn load được
    và không lộ domain nội bộ bên thứ 3.
    """
    url = (raw_url or "").strip()
    if not url:
        return url
    if url.startswith("/static/"):
        return url

    COMPOSITE_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

    # Case 1: data:image/...;base64,...
    if url.startswith("data:image/"):
        m = re.match(r"^data:image/([a-zA-Z0-9.+-]+);base64,(.+)$", url, flags=re.DOTALL)
        if m:
            subtype = m.group(1).lower()
            ext = "jpg" if subtype in ("jpeg", "jpg") else ("webp" if subtype == "webp" else "png")
            data_bytes = base64.b64decode(m.group(2))
            fname = f"comp-{uuid4().hex[:16]}.{ext}"
            (COMPOSITE_UPLOADS_DIR / fname).write_bytes(data_bytes)
            return f"/static/uploads/composites/{fname}"
        return url

    # Case 2: Relative path from Muse node (e.g. /media/...)
    fetch_url = url
    if url.startswith("/") and base_url:
        fetch_url = f"{base_url.rstrip('/')}{url}"

    # Case 3: Remote http(s) URL -> download server-side & save locally
    if fetch_url.startswith(("http://", "https://")):
        headers: Dict[str, str] = {}
        if bearer_token:
            headers["Authorization"] = f"Bearer {bearer_token}"
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(timeout=45.0, connect=15.0),
            follow_redirects=True,
            verify=False,
        ) as client:
            resp = await client.get(fetch_url, headers=headers)
            if resp.status_code == 401 and headers:
                # Retry without auth header in case media CDN rejects Bearer
                resp = await client.get(fetch_url)
            if resp.status_code != 200 or not resp.content:
                raise RuntimeError(f"Không tải được ảnh phối cảnh về server (HTTP {resp.status_code})")

            ct = (resp.headers.get("content-type") or "").lower()
            if "webp" in ct or fetch_url.lower().endswith(".webp"):
                ext = "webp"
            elif "jpeg" in ct or "jpg" in ct or fetch_url.lower().endswith((".jpg", ".jpeg")):
                ext = "jpg"
            else:
                ext = "png"

            fname = f"comp-{uuid4().hex[:16]}.{ext}"
            (COMPOSITE_UPLOADS_DIR / fname).write_bytes(resp.content)
            return f"/static/uploads/composites/{fname}"

    return url

# Chính sách phạm vi hỗ trợ (tham khảo chuẩn LMS-ICI scope_policy_block)
CONSTRUCTION_SCOPE_POLICY_BLOCK = (
    "CHÍNH SÁCH PHẠM VI HỖ TRỢ CỦA NGÔI NHÀ SỐ (BẮT BUỘC TUÂN THỦ TUYỆT ĐỐI):\n"
    "- Trợ lý Kiến trúc AI của Ngôi Nhà Số CHỈ hỗ trợ các nội dung thuộc lĩnh vực xây dựng, kiến trúc & nhà ở: "
    "(1) Thiết kế kiến trúc, bố trí mặt bằng công năng, số tầng, cầu thang, thang máy, cửa, mái, sân vườn, nội thất 3D; "
    "(2) Phối màu sơn (Dulux, Jotun, Nippon), vật liệu hoàn thiện, ánh sáng, thông gió, điện nước cơ bản, phong thủy nhà ở; "
    "(3) Dự toán sơ bộ xây dựng & vật tư, hướng dẫn sử dụng nền tảng Ngôi Nhà Số.\n"
    "- BẮT BUỘC TỪ CHỐI LỊCH SỰ mọi yêu cầu NGOÀI PHẠM VI, bao gồm nhưng không giới hạn: "
    "lập trình phần mềm/viết code/debug (React, Python, Node.js, SQL, Docker...), tài chính/đầu tư/chứng khoán/crypto, "
    "y tế/chẩn đoán bệnh, pháp luật ngoài xây dựng, chính trị, tin tức thời sự, làm bài tập phổ thông, "
    "viết văn/thơ, nấu ăn, du lịch, tư vấn tình cảm hoặc giải trí không liên quan nhà ở & xây dựng.\n"
    "- Khi gặp yêu cầu ngoài phạm vi: chỉ từ chối ngắn gọn 2–3 câu thật lịch sự trong trường `reply`, "
    "để `patch: {}` và `appliedChanges: []` (TUYỆT ĐỐI KHÔNG chỉnh sửa ngôi nhà và KHÔNG giải đáp chi tiết hay trả lời kiểu 'nhân tiện giải thích luôn'), "
    "đồng thời gợi ý người dùng quay lại các câu hỏi về thiết kế nhà, mặt bằng, màu sơn hoặc vật liệu xây dựng.\n\n"
)


def _apply_scope_policy(prompt: str) -> str:
    if "CHÍNH SÁCH PHẠM VI HỖ TRỢ CỦA NGÔI NHÀ SỐ" in (prompt or ""):
        return prompt
    return f"{CONSTRUCTION_SCOPE_POLICY_BLOCK}{prompt}"


def parse_strict_json(raw_text: str) -> Dict[str, Any]:
    cleaned = (raw_text or "").strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    try:
        return json.loads(cleaned)
    except Exception:
        first = cleaned.find("{")
        last = cleaned.rfind("}")
        if first != -1 and last > first:
            return json.loads(cleaned[first : last + 1])
        raise ValueError("Phản hồi AI không phải JSON hợp lệ")


def _extract_raw_base64(data_url: Optional[str]) -> Optional[str]:
    if not data_url:
        return None
    match = re.match(r"^data:image/[a-zA-Z0-9.+-]+;base64,(.+)$", data_url)
    return match.group(1) if match else None


def _save_ai_log(
    db: Session,
    *,
    stage: str,
    provider: str,
    prompt_text: str,
    status: str,
    used_model: Optional[str] = None,
    node_base_url: Optional[str] = None,
    muse_job_id: Optional[str] = None,
    response_text: Optional[str] = None,
    response_json: Optional[Dict[str, Any]] = None,
    input_token: Optional[int] = None,
    output_token: Optional[int] = None,
    latency_ms: Optional[float] = None,
    http_status: Optional[int] = None,
    error_detail: Optional[str] = None,
    user_id: Optional[str] = None,
    guest_session_id: Optional[str] = None,
    client_ip: Optional[str] = None,
    design_id: Optional[UUID] = None,
) -> AICallLog:
    row = AICallLog(
        user_id=user_id,
        guest_session_id=guest_session_id,
        client_ip=client_ip,
        design_id=design_id,
        stage=stage,
        provider=provider,
        used_model=used_model,
        node_base_url=node_base_url,
        muse_job_id=muse_job_id,
        prompt_text=prompt_text,
        response_text=response_text[:20000] if response_text else None,
        response_json=response_json,
        input_token=input_token,
        output_token=output_token,
        latency_ms=round(latency_ms, 1) if latency_ms is not None else None,
        status=status,
        http_status=http_status,
        error_detail=error_detail[:4000] if error_detail else None,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


async def run_json_ai_task(
    db: Session,
    *,
    stage: str,
    prompt: str,
    gemini_model: str,
    land_photo_url: Optional[str] = None,
    design_id: Optional[UUID] = None,
    user_id: Optional[str] = None,
    guest_session_id: Optional[str] = None,
    client_ip: Optional[str] = None,
) -> Dict[str, Any]:
    pref = (settings.AI_PROVIDER or "auto").strip().lower()
    # Luôn ưu tiên gọi Muse AI trước (nếu đã cấu hình node Muse), lỗi thì tự động fallback sang Gemini Flash-Lite
    use_muse_first = pref == "muse" or (pref == "auto" and has_configured_muse_accounts())
    allow_gemini_fallback = pref in ("auto", "gemini") or (pref == "muse" and bool(settings.GOOGLE_API_KEY))
    effective_prompt = _apply_scope_policy(prompt)

    # 1. Ưu tiên Muse AI nếu cấu hình (theo cơ cấu LMS-ICI)
    logger.info(
        "[AI-SERVER][%s] Routing: pref=%s, use_muse_first=%s, allow_gemini_fallback=%s",
        stage,
        pref,
        use_muse_first,
        allow_gemini_fallback,
    )
    if use_muse_first:
        started = time.time()
        try:
            muse_res = await ask_muse(
                prompt=effective_prompt,
                image_base64=_extract_raw_base64(land_photo_url),
                action="chat",
                timeout=90.0,
                db=db,
                user_id=user_id,
                design_id=str(design_id) if design_id else None,
            )
            parsed = parse_strict_json(muse_res.get("text", ""))
            elapsed_ms = (time.time() - started) * 1000
            logger.info(
                "[AI-SERVER][%s][muse] Success (%sms) via %s",
                stage,
                round(elapsed_ms),
                muse_res.get("base_url"),
            )
            log_row = _save_ai_log(
                db,
                stage=stage,
                provider="muse",
                used_model="muse-ai",
                node_base_url=muse_res.get("base_url"),
                muse_job_id=muse_res.get("job_id"),
                prompt_text=prompt,
                response_text=muse_res.get("text"),
                response_json=parsed,
                latency_ms=elapsed_ms,
                status="success",
                http_status=200,
                user_id=user_id,
                guest_session_id=guest_session_id,
                client_ip=client_ip,
                design_id=design_id,
            )
            return {
                "ok": True,
                "provider": "muse",
                "used_model": "muse-ai",
                "parsed_json": parsed,
                "raw_text": muse_res.get("text"),
                "log_id": log_row.id,
            }
        except Exception as exc:
            elapsed_ms = (time.time() - started) * 1000
            logger.error("[AI-SERVER][%s][muse] Failed (%sms): %s", stage, round(elapsed_ms), exc)
            _save_ai_log(
                db,
                stage=stage,
                provider="muse",
                used_model="muse-ai",
                prompt_text=prompt,
                latency_ms=elapsed_ms,
                status="fallback" if allow_gemini_fallback else "failed",
                error_detail=str(exc),
                user_id=user_id,
                guest_session_id=guest_session_id,
                client_ip=client_ip,
                design_id=design_id,
            )
            if not allow_gemini_fallback:
                return {
                    "ok": False,
                    "provider": "muse",
                    "error_notice": "Chưa thể kết nối tới dịch vụ AI lúc này. Vui lòng thử lại sau.",
                }

    # 2. Gọi Gemini API trên server (hoặc fallback từ Muse)
    started = time.time()
    try:
        gem_res = await generate_json_with_gemini(
            prompt=effective_prompt,
            model_name=gemini_model,
            image_data_url=land_photo_url,
            temperature=0.45 if stage == "step1_analyze" else 0.4,
        )
        parsed = parse_strict_json(gem_res.get("text", ""))
        elapsed_ms = (time.time() - started) * 1000
        log_row = _save_ai_log(
            db,
            stage=stage,
            provider="gemini",
            used_model=gem_res.get("used_model"),
            prompt_text=prompt,
            response_text=gem_res.get("text"),
            response_json=parsed,
            input_token=gem_res.get("input_token"),
            output_token=gem_res.get("output_token"),
            latency_ms=elapsed_ms,
            status="success",
            http_status=200,
            user_id=user_id,
            guest_session_id=guest_session_id,
            client_ip=client_ip,
            design_id=design_id,
        )
        return {
            "ok": True,
            "provider": "gemini",
            "used_model": gem_res.get("used_model"),
            "parsed_json": parsed,
            "raw_text": gem_res.get("text"),
            "log_id": log_row.id,
        }
    except Exception as exc:
        elapsed_ms = (time.time() - started) * 1000
        logger.error("[AI-SERVER][%s][gemini] Failed (%sms): %s", stage, round(elapsed_ms), exc)
        log_row = _save_ai_log(
            db,
            stage=stage,
            provider="gemini",
            used_model=gemini_model,
            prompt_text=prompt,
            latency_ms=elapsed_ms,
            status="failed",
            error_detail=str(exc),
            user_id=user_id,
            guest_session_id=guest_session_id,
            client_ip=client_ip,
            design_id=design_id,
        )
        return {
            "ok": False,
            "provider": "gemini",
            "used_model": gemini_model,
            "log_id": log_row.id,
            "error_notice": "Chưa thể kết nối tới dịch vụ AI lúc này. Vui lòng thử lại sau.",
        }


async def run_composite_ai_task(
    db: Session,
    *,
    prompt: str,
    land_photo_url: str,
    house_snapshot_url: Optional[str] = None,
    pre_composite_url: Optional[str] = None,
    design_id: Optional[UUID] = None,
    user_id: Optional[str] = None,
    guest_session_id: Optional[str] = None,
    client_ip: Optional[str] = None,
) -> Dict[str, Any]:
    pref = (settings.AI_PROVIDER or "auto").strip().lower()
    use_muse_first = pref == "muse" or (pref == "auto" and has_configured_muse_accounts())
    allow_gemini_fallback = pref in ("auto", "gemini") or (pref == "muse" and bool(settings.GOOGLE_API_KEY))

    # 1. Ưu tiên Muse AI tạo ảnh ghép vào khu đất trước (nếu có cấu hình Muse)
    logger.info(
        "[AI-SERVER][image_composite] Routing: pref=%s, use_muse_first=%s, allow_gemini_fallback=%s",
        pref,
        use_muse_first,
        allow_gemini_fallback,
    )
    if use_muse_first:
        started = time.time()
        try:
            land_b64 = _extract_raw_base64(land_photo_url)
            house_b64 = _extract_raw_base64(house_snapshot_url)
            pre_b64 = _extract_raw_base64(pre_composite_url)
            # Muse AI (/ask) primarily conditions on the single `image_base64` input.
            # If we pass only empty `land_b64`, Muse cannot see the 3D house geometry and hallucinates an unrelated villa!
            # Passing the clean watermark-free `pre_b64` (3D-on-land placement guide) as `image_base64` ensures Muse sees BOTH
            # the exact house geometry (width, floor count, arches, roof/Tum, gate, colors) AND the exact real land plot,
            # while the directive below forces 100% real-life DSLR re-rendering (zero CGI/SketchUp/pasted look).
            if pre_b64:
                primary_b64 = pre_b64
                muse_prompt = (
                    "SINGLE-IMAGE ARCHITECTURAL PHOTOGRAPH RE-RENDERING MODE:\n"
                    "The attached input image is a rough 3D SketchUp-style placement guide showing the homeowner's EXACT house design "
                    "(exact narrow/wide proportions, floor count, arches/balconies, roof/Tum, gate, and paint colors) placed on their real Vietnamese land plot.\n"
                    "STRICT MANDATE: Keep 100% of the EXACT building geometry, width-to-height ratio, facade shape, arches/openings, roof/Tum, gate position, "
                    "and surrounding real street/trees/sky from this input image — DO NOT replace the house with a different or wider villa! "
                    "At the same time, COMPLETELY transform every flat/CGI/3D surface of the house into a 100% REAL-LIFE DSLR architectural photograph "
                    "(real textured stucco plaster, real sky-reflecting glass windows with interior depth, real metal railings, real wood/stone/concrete driveway, "
                    "natural daylight shadows and ambient occlusion grounded on the grass/sidewalk; ZERO 3D/CGI/plastic/pasted look).\n\n"
                    + prompt
                )
                imgs_list = [b for b in (pre_b64, house_b64) if b]
            else:
                primary_b64 = land_b64
                muse_prompt = prompt
                imgs_list = [b for b in (land_b64, house_b64) if b]
            muse_res = await ask_muse(
                prompt=muse_prompt,
                image_base64=primary_b64,
                images_base64=imgs_list if len(imgs_list) > 1 else None,
                action="image",
                timeout=90.0,
                db=db,
                user_id=user_id,
                design_id=str(design_id) if design_id else None,
            )
            elapsed_ms = (time.time() - started) * 1000
            raw_image_url = muse_res.get("image_url")
            if not raw_image_url:
                raise RuntimeError("Muse AI không trả về dữ liệu ảnh (image_url trống)")
            image_url = await _persist_composite_image_locally(
                raw_image_url,
                bearer_token=muse_res.get("api_token"),
                base_url=muse_res.get("base_url"),
            )
            log_row = _save_ai_log(
                db,
                stage="image_composite",
                provider="muse",
                used_model="muse-image",
                node_base_url=muse_res.get("base_url"),
                muse_job_id=muse_res.get("job_id"),
                prompt_text=prompt,
                latency_ms=elapsed_ms,
                status="success",
                http_status=200,
                user_id=user_id,
                guest_session_id=guest_session_id,
                client_ip=client_ip,
                design_id=design_id,
            )
            return {
                "ok": True,
                "provider": "muse",
                "used_model": "muse-image",
                "image_url": image_url,
                "log_id": log_row.id,
            }
        except Exception as exc:
            elapsed_ms = (time.time() - started) * 1000
            logger.error("[AI-SERVER][image_composite][muse] Failed (%sms): %s", round(elapsed_ms), exc)
            _save_ai_log(
                db,
                stage="image_composite",
                provider="muse",
                used_model="muse-image",
                prompt_text=prompt,
                latency_ms=elapsed_ms,
                status="fallback" if allow_gemini_fallback else "failed",
                error_detail=str(exc),
                user_id=user_id,
                guest_session_id=guest_session_id,
                client_ip=client_ip,
                design_id=design_id,
            )
            if not allow_gemini_fallback:
                return {
                    "ok": False,
                    "provider": "muse",
                    "used_model": "muse-image",
                    "error_notice": "Chưa thể tạo ảnh phối cảnh AI lúc này — đang tạm hiển thị bản ghép 3D. Vui lòng thử lại sau.",
                }

    # 2. Fallback sang Gemini Image API
    started = time.time()
    try:
        res = await generate_composite_with_gemini(
            prompt=prompt,
            land_photo_url=land_photo_url,
            house_snapshot_url=house_snapshot_url,
            pre_composite_url=None,
        )
        elapsed_ms = (time.time() - started) * 1000
        raw_image_url = res.get("image_url")
        if not raw_image_url:
            raise RuntimeError("Gemini Image API không trả về dữ liệu ảnh")
        image_url = await _persist_composite_image_locally(raw_image_url)
        log_row = _save_ai_log(
            db,
            stage="image_composite",
            provider="gemini",
            used_model=res.get("used_model"),
            prompt_text=prompt,
            input_token=res.get("input_token"),
            output_token=res.get("output_token"),
            latency_ms=elapsed_ms,
            status="success",
            http_status=200,
            user_id=user_id,
            guest_session_id=guest_session_id,
            client_ip=client_ip,
            design_id=design_id,
        )
        return {
            "ok": True,
            "provider": "gemini",
            "used_model": res.get("used_model"),
            "image_url": image_url,
            "log_id": log_row.id,
        }
    except Exception as exc:
        elapsed_ms = (time.time() - started) * 1000
        logger.error("[AI-SERVER][image_composite][gemini] Failed (%sms): %s", round(elapsed_ms), exc)
        log_row = _save_ai_log(
            db,
            stage="image_composite",
            provider="gemini",
            used_model=settings.GEMINI_IMAGE_MODEL,
            prompt_text=prompt,
            latency_ms=elapsed_ms,
            status="failed",
            error_detail=str(exc),
            user_id=user_id,
            guest_session_id=guest_session_id,
            client_ip=client_ip,
            design_id=design_id,
        )
        return {
            "ok": False,
            "provider": "gemini",
            "used_model": settings.GEMINI_IMAGE_MODEL,
            "log_id": log_row.id,
            "error_notice": "Chưa thể tạo ảnh phối cảnh AI lúc này — đang tạm hiển thị bản ghép 3D. Vui lòng thử lại sau.",
        }
