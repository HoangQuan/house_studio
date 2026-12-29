import datetime
import html
import logging
import threading
from typing import Optional
import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)


def _send_telegram_text(text: str) -> None:
    token = (settings.TELEGRAM_BOT_TOKEN or "").strip()
    raw_chats = (settings.TELEGRAM_CHAT_ID or "").strip()
    if not token or not raw_chats:
        return

    chat_ids = [c.strip() for c in raw_chats.split(",") if c.strip()]
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    for chat_id in chat_ids:
        try:
            resp = httpx.post(
                url,
                json={
                    "chat_id": chat_id,
                    "text": text,
                    "parse_mode": "HTML",
                    "disable_web_page_preview": True,
                },
                timeout=8.0,
            )
            if resp.status_code >= 400:
                logger.warning("[Telegram] Gửi thông báo thất bại (%s): %s", resp.status_code, resp.text[:300])
        except Exception as exc:
            logger.warning("[Telegram] Lỗi kết nối khi gửi thông báo: %s", exc)


def notify_new_user_registration(
    full_name: str,
    email: str,
    phone_number: Optional[str] = None,
    method: str = "Email & Mật khẩu",
    account_type: str = "user",
    company_name: Optional[str] = None,
    trial_summary: Optional[str] = None,
) -> None:
    """Bắn thông báo Telegram bất đồng bộ (background thread) mỗi khi có người dùng mới đăng ký."""
    if not (settings.TELEGRAM_BOT_TOKEN or "").strip() or not (settings.TELEGRAM_CHAT_ID or "").strip():
        return

    now_vn = (datetime.datetime.utcnow() + datetime.timedelta(hours=7)).strftime("%H:%M:%S %d/%m/%Y")
    is_contractor = account_type == "contractor"
    header = (
        "🏗️ <b>NHÀ THẦU MỚI ĐĂNG KÝ QUẢN LÝ CÔNG TRÌNH!</b>"
        if is_contractor
        else "🎉 <b>Người dùng mới đăng ký Ngôi Nhà Số!</b>"
    )
    lines = [
        header,
        f"👤 <b>Họ tên:</b> {html.escape(full_name or '—')}",
    ]
    if company_name:
        lines.append(f"🏢 <b>Đơn vị / Công ty:</b> {html.escape(company_name)}")
    lines.append(f"📧 <b>Email:</b> {html.escape(email)}")
    if phone_number:
        lines.append(f"📱 <b>SĐT:</b> {html.escape(phone_number)}")
    lines.append(f"🏷️ <b>Loại tài khoản:</b> {'Nhà thầu / Quản lý công trình' if is_contractor else 'Chủ nhà cá nhân'}")
    if trial_summary:
        lines.append(f"🎁 <b>Ưu đãi kích hoạt:</b> {html.escape(trial_summary)}")
    lines.append(f"🔐 <b>Phương thức:</b> {html.escape(method)}")
    lines.append(f"🕒 <b>Thời gian:</b> {now_vn} (GMT+7)")

    msg = "\n".join(lines)
    threading.Thread(target=_send_telegram_text, args=(msg,), daemon=True).start()


def notify_new_design_created(
    design_id: str,
    name: str,
    author_name: Optional[str] = None,
    specs_summary: str = "",
    is_public: bool = False,
    share_url: Optional[str] = None,
) -> None:
    """Bắn thông báo Telegram bất đồng bộ mỗi khi có 1 thiết kế nhà mới được lưu vào hệ thống."""
    if not (settings.TELEGRAM_BOT_TOKEN or "").strip() or not (settings.TELEGRAM_CHAT_ID or "").strip():
        return

    now_vn = (datetime.datetime.utcnow() + datetime.timedelta(hours=7)).strftime("%H:%M:%S %d/%m/%Y")
    link = share_url or f"https://ngoinhaso.quanhv.com/design/{design_id}"
    lines = [
        "🏡 <b>Thiết kế nhà mới trên Ngôi Nhà Số!</b>",
        f"📌 <b>Tên:</b> {html.escape(name or 'Thiết kế mới')}",
        f"👤 <b>Tác giả:</b> {html.escape(author_name or 'Khách trải nghiệm')}",
    ]
    if specs_summary:
        lines.append(f"📐 <b>Thông số:</b> {html.escape(specs_summary)}")
    lines.append(f"🌐 <b>Chế độ:</b> {'Công khai (Bảng xếp hạng)' if is_public else 'Riêng tư (xem qua link)'}")
    lines.append(f"🔗 <b>Link xem 3D:</b> {html.escape(link)}")
    lines.append(f"🕒 <b>Thời gian:</b> {now_vn} (GMT+7)")

    msg = "\n".join(lines)
    threading.Thread(target=_send_telegram_text, args=(msg,), daemon=True).start()
