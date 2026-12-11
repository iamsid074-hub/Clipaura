from functools import lru_cache
import os
import shutil
from pathlib import Path
from typing import Dict, Any, List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "ClipAura"
    APP_ENV: str = "development"
    BACKEND_HOST: str = "0.0.0.0"
    BACKEND_PORT: int = 8000
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,https://clipauraa.vercel.app"
    JWT_SECRET: str = "clipforge-dev-secret-change-in-production-32bytes"
    ADMIN_EMAILS: str = ""
    MAX_UPLOAD_SIZE_MB: int = 10240
    LOCAL_STORAGE_DIR: str = "./storage"
    LOCAL_DATABASE_URL: str = "sqlite:///./clipforge.db"

    # Supabase
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""
    SUPABASE_STORAGE_BUCKET: str = "clipforge-media"

    # Redis / Celery
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/1"
    USE_CELERY: bool = False

    # AI & Transcription
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    WHISPER_MODEL: str = "base"
    TRANSCRIPTION_PROVIDER: str = "auto"

    # FFmpeg
    FFMPEG_PATH: str = ""
    FFPROBE_PATH: str = ""

    # Stripe
    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    STRIPE_PRICE_CREATOR: str = ""
    STRIPE_PRICE_PRO: str = ""
    STRIPE_PRICE_TEAM: str = ""

    # Social OAuth
    YOUTUBE_CLIENT_ID: str = ""
    YOUTUBE_CLIENT_SECRET: str = ""
    INSTAGRAM_CLIENT_ID: str = ""
    INSTAGRAM_CLIENT_SECRET: str = ""
    TIKTOK_CLIENT_KEY: str = ""
    TIKTOK_CLIENT_SECRET: str = ""
    LINKEDIN_CLIENT_ID: str = ""
    LINKEDIN_CLIENT_SECRET: str = ""
    FACEBOOK_APP_ID: str = ""
    FACEBOOK_APP_SECRET: str = ""

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def admin_email_set(self) -> set[str]:
        return {e.strip().lower() for e in self.ADMIN_EMAILS.split(",") if e.strip()}

    @property
    def storage_root(self) -> Path:
        p = Path(self.LOCAL_STORAGE_DIR)
        if not p.is_absolute():
            p = Path(__file__).resolve().parents[2] / p
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def supabase_configured(self) -> bool:
        return bool(self.SUPABASE_URL.strip() and self.SUPABASE_ANON_KEY.strip())

    @property
    def gemini_configured(self) -> bool:
        return bool(self.GEMINI_API_KEY.strip())

    @property
    def stripe_configured(self) -> bool:
        return bool(self.STRIPE_SECRET_KEY.strip())

    def resolve_ffmpeg(self) -> str | None:
        if self.FFMPEG_PATH and Path(self.FFMPEG_PATH).exists():
            return self.FFMPEG_PATH
        found = shutil.which("ffmpeg")
        if found:
            return found
        try:
            import imageio_ffmpeg
            return imageio_ffmpeg.get_ffmpeg_exe()
        except Exception:
            return None

    def resolve_ffprobe(self) -> str | None:
        if self.FFPROBE_PATH and Path(self.FFPROBE_PATH).exists():
            return self.FFPROBE_PATH
        found = shutil.which("ffprobe")
        if found:
            return found
        ffmpeg_exe = self.resolve_ffmpeg()
        if ffmpeg_exe:
            candidate = Path(ffmpeg_exe).with_name("ffprobe.exe" if os.name == "nt" else "ffprobe")
            if candidate.exists():
                return str(candidate)
        return None

    def integration_status(self) -> Dict[str, Any]:
        ffmpeg_exe = self.resolve_ffmpeg()
        ffprobe_exe = self.resolve_ffprobe()
        whisper_available = False
        for mod in ("faster_whisper", "whisper"):
            try:
                __import__(mod)
                whisper_available = True
                break
            except Exception:
                pass
        opencv_available = False
        try:
            __import__("cv2")
            opencv_available = True
        except Exception:
            pass

        return {
            "supabase": {
                "configured": self.supabase_configured,
                "mode": "supabase" if self.supabase_configured else "local_sqlite",
                "message": "Connected to Supabase Auth & Storage" if self.supabase_configured else "Running in local SQLite + local disk storage mode. Set SUPABASE_URL and SUPABASE_ANON_KEY to connect Supabase.",
            },
            "gemini": {
                "configured": self.gemini_configured,
                "model": self.GEMINI_MODEL,
                "message": f"Gemini API ready ({self.GEMINI_MODEL})" if self.gemini_configured else "GEMINI_API_KEY is not set. Set GEMINI_API_KEY in backend/.env to enable AI viral moment detection and content assistant.",
            },
            "whisper": {
                "local_whisper_installed": whisper_available,
                "gemini_fallback_available": self.gemini_configured,
                "configured": whisper_available or self.gemini_configured,
                "message": "Local Whisper ready" if whisper_available else ("Gemini Audio transcription ready" if self.gemini_configured else "No local Whisper package installed and GEMINI_API_KEY is unset. Install faster-whisper or set GEMINI_API_KEY for speech transcription."),
            },
            "ffmpeg": {
                "configured": bool(ffmpeg_exe),
                "ffmpeg_path": ffmpeg_exe,
                "ffprobe_path": ffprobe_exe,
                "message": f"FFmpeg available ({ffmpeg_exe})" if ffmpeg_exe else "FFmpeg not found in PATH or imageio-ffmpeg.",
            },
            "opencv": {
                "configured": opencv_available,
                "message": "OpenCV face & scene detection active" if opencv_available else "OpenCV not installed; using FFmpeg scene detection and manual crop controls.",
            },
            "queue": {
                "mode": "celery_redis" if self.USE_CELERY else "local_async_worker",
                "redis_url": self.REDIS_URL,
            },
            "stripe": {
                "configured": self.stripe_configured,
                "message": "Stripe billing configured" if self.stripe_configured else "STRIPE_SECRET_KEY not set. Billing operates in plan-tracking preview mode without fake charges.",
            },
            "social_oauth": {
                "youtube": bool(self.YOUTUBE_CLIENT_ID and self.YOUTUBE_CLIENT_SECRET),
                "instagram": bool(self.INSTAGRAM_CLIENT_ID and self.INSTAGRAM_CLIENT_SECRET),
                "tiktok": bool(self.TIKTOK_CLIENT_KEY and self.TIKTOK_CLIENT_SECRET),
                "linkedin": bool(self.LINKEDIN_CLIENT_ID and self.LINKEDIN_CLIENT_SECRET),
                "facebook": bool(self.FACEBOOK_APP_ID and self.FACEBOOK_APP_SECRET),
            },
        }


@lru_cache()
def get_settings() -> Settings:
    return Settings()
