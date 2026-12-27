import urllib.parse
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_NAME: str = "Ngôi Nhà Số API"
    API_V1_STR: str = "/api/v1"
    MODE: str = "development"
    SECRET_KEY: str = "AI-HOME-STUDIO-CHANGE-THIS-SECRET-KEY-IN-PROD"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"

    # PostgreSQL
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: str = "5432"
    POSTGRES_USER: str = "postgres"
    POSTGRES_PASSWORD: str = "postgres"
    POSTGRES_DB: str = "ai_house_db"

    # AI Provider Routing: "auto" (ưu tiên Muse nếu có cấu hình, fallback Gemini), "muse", "gemini"
    AI_PROVIDER: str = "auto"

    # Gemini API (Server-side only — never exposed to browser)
    GOOGLE_API_KEY: str = ""
    GEMINI_PLANNER_MODEL: str = "gemini-2.5-flash-lite"
    GEMINI_CHAT_MODEL: str = "gemini-2.5-flash-lite"
    GEMINI_IMAGE_MODEL: str = "gemini-2.5-flash-image"

    # Muse AI Multi-node settings (ported from lms_api)
    MUSE_ACCOUNTS: str = ""
    MUSE_BASE_URL: str = "https://muse-001-api.trogiang.online"
    MUSE_API_TOKEN: str = ""
    MUSE_JOB_REPLY_TO_BASE_URL: str = ""

    # Google OAuth (Gmail Sign-In / Sign-Up)
    GOOGLE_CLIENT_ID: str = ""

    # Telegram Bot Notifications (New User Registration Alert)
    TELEGRAM_BOT_TOKEN: str = ""
    TELEGRAM_CHAT_ID: str = ""

    @property
    def SQLALCHEMY_DATABASE_URI(self) -> str:
        encoded_password = urllib.parse.quote_plus(self.POSTGRES_PASSWORD)
        return (
            f"postgresql+psycopg2://{self.POSTGRES_USER}:{encoded_password}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=True, extra="ignore")


settings = Settings()
