import hashlib
import hmac
import shutil
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional, Dict, Any
import httpx

from app.core.config import get_settings


class StorageService:
    """Unified media storage service supporting local disk and Supabase Storage with signed URLs."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self.root = self.settings.storage_root

    def resolve_local_path(self, relative_path: str) -> Path:
        clean = relative_path.lstrip("/\\")
        full = (self.root / clean).resolve()
        if not str(full).startswith(str(self.root.resolve())):
            raise ValueError("Invalid storage path traversal")
        full.parent.mkdir(parents=True, exist_ok=True)
        return full

    def save_bytes(self, relative_path: str, content: bytes, content_type: str = "application/octet-stream") -> Path:
        local_path = self.resolve_local_path(relative_path)
        local_path.write_bytes(content)
        self._sync_to_supabase_if_configured(relative_path, local_path, content_type)
        return local_path

    def save_file(self, relative_path: str, source_file: Path, content_type: str = "application/octet-stream") -> Path:
        local_path = self.resolve_local_path(relative_path)
        if source_file.resolve() != local_path:
            shutil.copy2(source_file, local_path)
        self._sync_to_supabase_if_configured(relative_path, local_path, content_type)
        return local_path

    def delete(self, relative_path: str) -> None:
        local_path = self.resolve_local_path(relative_path)
        if local_path.exists():
            local_path.unlink()

    def exists(self, relative_path: str) -> bool:
        try:
            return self.resolve_local_path(relative_path).exists()
        except Exception:
            return False

    def _sync_to_supabase_if_configured(self, relative_path: str, local_path: Path, content_type: str, retries: int = 3) -> bool:
        if not (self.settings.supabase_configured and self.settings.SUPABASE_SERVICE_ROLE_KEY):
            return False
        url = f"{self.settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/{self.settings.SUPABASE_STORAGE_BUCKET}/{relative_path.lstrip('/')}"
        headers = {
            "Authorization": f"Bearer {self.settings.SUPABASE_SERVICE_ROLE_KEY}",
            "apikey": self.settings.SUPABASE_SERVICE_ROLE_KEY,
            "Content-Type": content_type,
            "x-upsert": "true",
        }
        data = local_path.read_bytes()
        for attempt in range(retries):
            try:
                resp = httpx.post(url, headers=headers, content=data, timeout=60.0)
                if resp.status_code < 400:
                    return True
            except Exception:
                pass
            time.sleep(0.5 * (attempt + 1))
        return False

    def sign_local_export_token(self, export_id: str, exp_ts: int, is_public: bool = False) -> str:
        msg = f"{export_id}:{exp_ts}:{1 if is_public else 0}".encode("utf-8")
        return hmac.new(self.settings.JWT_SECRET.encode("utf-8"), msg, hashlib.sha256).hexdigest()

    def verify_local_export_token(self, export_id: str, exp_ts: int, sig: str, is_public: bool = False) -> bool:
        if not is_public and exp_ts < int(time.time()):
            return False
        expected = self.sign_local_export_token(export_id, exp_ts, is_public=is_public)
        return hmac.compare_digest(expected, sig)

    def create_export_direct_link(
        self,
        export_id: str,
        relative_path: str,
        expires_in_seconds: int = 86400,
        make_public: bool = False,
    ) -> Dict[str, Any]:
        """
        Generates a direct playable MP4 URL. Uses Supabase Storage signed/public URLs when configured,
        or an HMAC-signed direct FastAPI streaming URL when running locally.
        """
        if self.settings.supabase_configured and self.settings.SUPABASE_SERVICE_ROLE_KEY:
            base = self.settings.SUPABASE_URL.rstrip("/")
            bucket = self.settings.SUPABASE_STORAGE_BUCKET
            clean_rel = relative_path.lstrip("/")
            if make_public:
                pub_url = f"{base}/storage/v1/object/public/{bucket}/{clean_rel}"
                return {
                    "direct_url": pub_url,
                    "is_permanent": True,
                    "expires_at": None,
                    "storage_provider": "supabase",
                }
            try:
                sign_ep = f"{base}/storage/v1/object/sign/{bucket}/{clean_rel}"
                headers = {
                    "Authorization": f"Bearer {self.settings.SUPABASE_SERVICE_ROLE_KEY}",
                    "apikey": self.settings.SUPABASE_SERVICE_ROLE_KEY,
                    "Content-Type": "application/json",
                }
                resp = httpx.post(sign_ep, headers=headers, json={"expiresIn": expires_in_seconds}, timeout=15.0)
                if resp.status_code == 200:
                    signed_path = resp.json().get("signedURL") or ""
                    full_url = f"{base}/storage/v1{signed_path}" if signed_path.startswith("/") else signed_path
                    if full_url:
                        exp_dt = datetime.now(timezone.utc) + timedelta(seconds=expires_in_seconds)
                        return {
                            "direct_url": full_url,
                            "is_permanent": False,
                            "expires_at": exp_dt.isoformat(),
                            "storage_provider": "supabase",
                        }
            except Exception:
                pass

        exp_ts = int(time.time()) + (0 if make_public else max(60, expires_in_seconds))
        sig = self.sign_local_export_token(export_id, exp_ts, is_public=make_public)
        exp_dt = None if make_public else datetime.fromtimestamp(exp_ts, tz=timezone.utc).isoformat()
        pub_q = "&pub=1" if make_public else ""
        return {
            "direct_url": f"/api/exports/s/{export_id}?exp={exp_ts}&sig={sig}{pub_q}",
            "is_permanent": make_public,
            "expires_at": exp_dt,
            "storage_provider": "local_signed",
        }


storage_service = StorageService()
