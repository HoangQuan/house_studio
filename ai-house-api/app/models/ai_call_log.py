import datetime
import uuid
from sqlalchemy import Column, String, Text, Integer, Float, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from app.db.base import Base


class AICallLog(Base):
    """
    Lịch sử toàn bộ các lượt gọi AI (Muse AI & Gemini API) — bám sát cơ cấu tracking token của UserCredit trong lms_api,
    mở rộng thêm prompt, JSON kết quả, thời gian chạy và lỗi chi tiết để kiểm soát chất lượng & chi phí.
    """

    __tablename__ = "ai_call_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String(64), nullable=True, index=True)
    guest_session_id = Column(String(120), nullable=True, index=True)
    client_ip = Column(String(64), nullable=True, index=True)
    design_id = Column(UUID(as_uuid=True), ForeignKey("house_designs.id", ondelete="SET NULL"), nullable=True, index=True)

    stage = Column(String(48), nullable=False, index=True)       # step1_analyze | step2_chat | image_composite
    provider = Column(String(32), nullable=False, index=True)    # muse | gemini
    used_model = Column(String(120), nullable=True)
    node_base_url = Column(String(255), nullable=True)           # URL node Muse (nếu chạy qua Muse AI)
    muse_job_id = Column(String(64), nullable=True, index=True)

    prompt_text = Column(Text, nullable=False)
    response_text = Column(Text, nullable=True)
    response_json = Column(JSONB, nullable=True)

    input_token = Column(Integer, nullable=True)
    output_token = Column(Integer, nullable=True)
    latency_ms = Column(Float, nullable=True)

    status = Column(String(24), nullable=False, default="success", index=True)  # success | failed | fallback
    http_status = Column(Integer, nullable=True)
    error_detail = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)
