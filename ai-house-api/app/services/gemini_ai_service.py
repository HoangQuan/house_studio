"""
Gemini AI Server-Side Service — sử dụng SDK chính chủ `google-genai` & cơ chế retry chuẩn từ lms_api.
"""

import asyncio
import base64
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

from google import genai
from google.genai import types

from app.core.config import settings

logger = logging.getLogger(__name__)

_client: Optional[genai.Client] = None


def get_gemini_client() -> Optional[genai.Client]:
    global _client
    api_key = (settings.GOOGLE_API_KEY or "").strip()
    if not api_key:
        return None
    if _client is None:
        _client = genai.Client(
            api_key=api_key,
            http_options={"api_version": "v1beta", "timeout": 90000},
        )
    return _client


def _decode_data_url(data_url: str) -> Optional[Tuple[str, bytes]]:
    match = re.match(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", data_url or "")
    if not match:
        return None
    return match.group(1), base64.b64decode(match.group(2))


async def _generate_with_retry(
    client: genai.Client,
    model_name: str,
    contents: Any,
    config: Optional[types.GenerateContentConfig] = None,
    max_retries: int = 3,
):
    retries = 0
    while retries < max_retries:
        try:
            return await client.aio.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
        except Exception as exc:
            err_lower = f"{exc} {repr(exc)}".lower()
            retryable = any(
                k in err_lower
                for k in ("500", "502", "503", "504", "429", "timeout", "connection", "resource exhausted", "unavailable")
            )
            if retryable and retries < max_retries - 1:
                retries += 1
                wait_s = (2**retries) * (2 if "429" in err_lower or "quota" in err_lower else 1)
                logger.warning("[Gemini] Retry %s/%s sau %ss: %s", retries, max_retries, wait_s, exc)
                await asyncio.sleep(wait_s)
            else:
                raise


async def generate_json_with_gemini(
    prompt: str,
    model_name: str,
    image_data_url: Optional[str] = None,
    temperature: float = 0.4,
) -> Dict[str, Any]:
    client = get_gemini_client()
    if client is None:
        raise RuntimeError("GOOGLE_API_KEY chưa được cấu hình trên server.")

    parts: List[Any] = [types.Part.from_text(text=prompt)]
    if image_data_url:
        decoded = _decode_data_url(image_data_url)
        if decoded:
            mime_type, img_bytes = decoded
            parts.append(types.Part.from_bytes(data=img_bytes, mime_type=mime_type))

    cfg = types.GenerateContentConfig(
        temperature=temperature,
        response_mime_type="application/json",
    )

    resp = await _generate_with_retry(client, model_name, [types.Content(role="user", parts=parts)], cfg)
    text = resp.text or ""
    usage = getattr(resp, "usage_metadata", None)
    return {
        "text": text,
        "used_model": model_name,
        "input_token": getattr(usage, "prompt_token_count", None) if usage else None,
        "output_token": getattr(usage, "candidates_token_count", None) if usage else None,
    }


async def generate_composite_with_gemini(
    prompt: str,
    land_photo_url: str,
    house_snapshot_url: Optional[str] = None,
    pre_composite_url: Optional[str] = None,
) -> Dict[str, Any]:
    client = get_gemini_client()
    if client is None:
        raise RuntimeError("GOOGLE_API_KEY chưa được cấu hình trên server.")

    parts: List[Any] = [types.Part.from_text(text=prompt)]
    if pre_composite_url:
        pre_decoded = _decode_data_url(pre_composite_url)
        if pre_decoded:
            parts.append(types.Part.from_bytes(data=pre_decoded[1], mime_type=pre_decoded[0]))

    land_decoded = _decode_data_url(land_photo_url)
    if not land_decoded:
        raise ValueError("land_photo_url phải là ảnh data:image/...;base64,...")
    parts.append(types.Part.from_bytes(data=land_decoded[1], mime_type=land_decoded[0]))

    if house_snapshot_url:
        snap_decoded = _decode_data_url(house_snapshot_url)
        if snap_decoded:
            parts.append(types.Part.from_bytes(data=snap_decoded[1], mime_type=snap_decoded[0]))

    model_name = settings.GEMINI_IMAGE_MODEL
    cfg = types.GenerateContentConfig(response_modalities=["IMAGE", "TEXT"])
    resp = await _generate_with_retry(client, model_name, [types.Content(role="user", parts=parts)], cfg)

    image_data_url: Optional[str] = None
    candidates = getattr(resp, "candidates", None) or []
    for cand in candidates:
        content = getattr(cand, "content", None)
        for part in getattr(content, "parts", None) or []:
            inline = getattr(part, "inline_data", None)
            if inline and getattr(inline, "data", None):
                b64 = base64.b64encode(inline.data).decode("ascii")
                mime = getattr(inline, "mime_type", None) or "image/png"
                image_data_url = f"data:{mime};base64,{b64}"
                break
        if image_data_url:
            break

    usage = getattr(resp, "usage_metadata", None)
    return {
        "image_url": image_data_url,
        "used_model": model_name,
        "input_token": getattr(usage, "prompt_token_count", None) if usage else None,
        "output_token": getattr(usage, "candidates_token_count", None) if usage else None,
    }
