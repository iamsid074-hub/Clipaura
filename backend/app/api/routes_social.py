import time
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, verify_project_access
from app.core.config import get_settings
from app.db.database import get_db
from app.db.models import Clip, ClipEdit, ConnectedAccount, ExportRecord, Profile
from app.db.storage import storage_service
from app.schemas.api import SocialConnectRequest

router = APIRouter(prefix="/api/social", tags=["Social Media"])

PLATFORM_PRESETS = {
    "youtube": {"label": "YouTube Shorts", "aspect_ratio": "9:16", "max_duration": 60, "resolution": "1080p", "fps": 30},
    "instagram": {"label": "Instagram Reels", "aspect_ratio": "9:16", "max_duration": 90, "resolution": "1080p", "fps": 30},
    "tiktok": {"label": "TikTok", "aspect_ratio": "9:16", "max_duration": 180, "resolution": "1080p", "fps": 30},
    "facebook": {"label": "Facebook Reels", "aspect_ratio": "9:16", "max_duration": 90, "resolution": "1080p", "fps": 30},
    "linkedin": {"label": "LinkedIn Video", "aspect_ratio": "1:1", "max_duration": 600, "resolution": "1080p", "fps": 30},
}

YOUTUBE_SCOPES = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
]


class YouTubePublishRequest(BaseModel):
    export_id: str | None = None
    clip_id: str | None = None
    title: str | None = None
    description: str | None = None
    tags: list[str] = []
    privacy_status: str = "unlisted"


def _format_youtube_upload_error(resp_text: str) -> str:
    if "uploadLimitExceeded" in resp_text:
        return (
            "YouTube daily upload limit reached for this channel. "
            "Wait up to 24 hours, or enable Intermediate/Advanced features in YouTube Studio → Settings → Channel → Feature eligibility."
        )
    if "quotaExceeded" in resp_text:
        return "YouTube API daily quota exceeded for your Google Cloud project. Quota resets at midnight Pacific Time."
    return f"YouTube upload initialization failed: {resp_text}"


def _youtube_redirect_uri(request: Request) -> str:
    base = str(request.base_url).rstrip("/")
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    if (proto == "https" or "onrender.com" in base) and base.startswith("http://"):
        base = "https://" + base[len("http://"):]
    # Keep 127.0.0.1 / localhost consistent with Google Cloud Console redirect URI
    if "localhost:8000" in base:
        base = base.replace("localhost:8000", "127.0.0.1:8000")
    return f"{base}/api/social/youtube/callback"


def _build_youtube_auth_url(request: Request, user_id: str, frontend_redirect: str) -> str:
    settings = get_settings()
    if not (settings.YOUTUBE_CLIENT_ID and settings.YOUTUBE_CLIENT_SECRET):
        raise HTTPException(
            status_code=503,
            detail="YouTube OAuth client credentials are not configured in backend/.env.",
        )
    state_token = jwt.encode(
        {
            "sub": user_id,
            "redirect": frontend_redirect,
            "exp": int(time.time()) + 600,
        },
        settings.JWT_SECRET,
        algorithm="HS256",
    )
    params = {
        "client_id": settings.YOUTUBE_CLIENT_ID,
        "redirect_uri": _youtube_redirect_uri(request),
        "response_type": "code",
        "scope": " ".join(YOUTUBE_SCOPES),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state_token,
    }
    return f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"


def _get_valid_youtube_token(db: Session, rec: ConnectedAccount) -> str:
    settings = get_settings()
    meta = dict(rec.extra_data or {})
    access_token = meta.get("access_token")
    refresh_token = meta.get("refresh_token")
    expires_at = float(meta.get("expires_at") or 0)

    if access_token and time.time() < expires_at - 60:
        return access_token

    if not refresh_token:
        raise HTTPException(
            status_code=401,
            detail="YouTube session expired. Please reconnect YouTube in Settings.",
        )

    resp = httpx.post(
        "https://oauth2.googleapis.com/token",
        data={
            "client_id": settings.YOUTUBE_CLIENT_ID,
            "client_secret": settings.YOUTUBE_CLIENT_SECRET,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        },
        timeout=20.0,
    )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=401,
            detail=f"Failed to refresh YouTube token: {resp.text}",
        )
    token_data = resp.json()
    meta["access_token"] = token_data["access_token"]
    meta["expires_at"] = time.time() + float(token_data.get("expires_in", 3600))
    rec.extra_data = meta
    db.commit()
    return meta["access_token"]


@router.get("/accounts")
def list_social_accounts(user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    settings = get_settings()
    oauth_status = settings.integration_status()["social_oauth"]
    rows = db.query(ConnectedAccount).filter(ConnectedAccount.user_id == user.id).all()
    by_platform = {r.platform: r for r in rows}

    accounts = []
    for platform, preset in PLATFORM_PRESETS.items():
        rec = by_platform.get(platform)
        accounts.append({
            "platform": platform,
            "label": preset["label"],
            "preset": preset,
            "oauth_configured": oauth_status.get(platform, False),
            "status": rec.status if rec else "disconnected",
            "account_name": rec.account_name if rec else None,
            "account_handle": rec.account_handle if rec else None,
        })
    return {"accounts": accounts}


@router.post("/connect")
def connect_social_account(
    req: SocialConnectRequest,
    request: Request,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    platform = req.platform.lower()
    if platform not in PLATFORM_PRESETS:
        raise HTTPException(status_code=400, detail="Unsupported social platform.")
    oauth_status = get_settings().integration_status()["social_oauth"]
    if not oauth_status.get(platform, False):
        raise HTTPException(
            status_code=503,
            detail=f"{platform.capitalize()} OAuth client credentials are not configured in backend/.env. Direct publishing requires official OAuth approval; use platform export presets to download and post.",
        )

    if platform == "youtube":
        origin = request.headers.get("origin") or "http://localhost:3000"
        frontend_redirect = f"{origin.rstrip('/')}/settings"
        auth_url = _build_youtube_auth_url(request, user.id, frontend_redirect)
        return {"ok": True, "platform": "youtube", "auth_url": auth_url}

    return {"ok": True, "platform": platform, "message": "OAuth configured."}


@router.get("/youtube/callback")
def youtube_oauth_callback(
    request: Request,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    frontend_redirect = "http://localhost:3000/settings"
    user_id = None

    if state:
        try:
            decoded = jwt.decode(state, settings.JWT_SECRET, algorithms=["HS256"])
            user_id = decoded.get("sub")
            frontend_redirect = decoded.get("redirect") or frontend_redirect
        except Exception:
            return RedirectResponse(f"{frontend_redirect}?youtube=error&reason=invalid_state")

    if error or not code or not user_id:
        reason = error or "missing_code"
        return RedirectResponse(f"{frontend_redirect}?youtube=error&reason={reason}")

    token_resp = httpx.post(
        "https://oauth2.googleapis.com/token",
        data={
            "code": code,
            "client_id": settings.YOUTUBE_CLIENT_ID,
            "client_secret": settings.YOUTUBE_CLIENT_SECRET,
            "redirect_uri": _youtube_redirect_uri(request),
            "grant_type": "authorization_code",
        },
        timeout=20.0,
    )
    if token_resp.status_code >= 400:
        return RedirectResponse(f"{frontend_redirect}?youtube=error&reason=token_exchange_failed")

    token_data = token_resp.json()
    access_token = token_data.get("access_token", "")
    refresh_token = token_data.get("refresh_token", "")
    expires_at = time.time() + float(token_data.get("expires_in", 3600))

    channel_name = "YouTube Channel"
    channel_handle = None
    try:
        ch_resp = httpx.get(
            "https://www.googleapis.com/youtube/v3/channels",
            params={"part": "snippet", "mine": "true"},
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=15.0,
        )
        if ch_resp.status_code == 200:
            items = ch_resp.json().get("items") or []
            if items:
                snippet = items[0].get("snippet") or {}
                channel_name = snippet.get("title") or channel_name
                channel_handle = snippet.get("customUrl")
    except Exception:
        pass

    rec = (
        db.query(ConnectedAccount)
        .filter(ConnectedAccount.user_id == user_id, ConnectedAccount.platform == "youtube")
        .first()
    )
    if not rec:
        rec = ConnectedAccount(user_id=user_id, platform="youtube")
        db.add(rec)

    prev_meta = dict(rec.extra_data or {})
    rec.status = "connected"
    rec.account_name = channel_name
    rec.account_handle = channel_handle
    rec.scopes = YOUTUBE_SCOPES
    rec.extra_data = {
        "access_token": access_token,
        "refresh_token": refresh_token or prev_meta.get("refresh_token", ""),
        "expires_at": expires_at,
    }
    db.commit()

    return RedirectResponse(f"{frontend_redirect}?youtube=connected")


@router.post("/youtube/publish")
def publish_to_youtube(
    req: YouTubePublishRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    file_rel: str | None = None
    default_title: str = "ClipAura Short"
    default_description: str = "Created with ClipAura"
    default_tags: list[str] = []
    aspect_ratio: str = "9:16"

    if req.export_id:
        export = (
            db.query(ExportRecord)
            .filter(ExportRecord.id == req.export_id, ExportRecord.user_id == user.id)
            .first()
        )
        if not export:
            raise HTTPException(status_code=404, detail="Exported video not found.")
        file_rel = export.file_path
        default_title = export.title or default_title
        aspect_ratio = export.aspect_ratio or aspect_ratio
    elif req.clip_id:
        clip = db.query(Clip).filter(Clip.id == req.clip_id).first()
        if not clip:
            raise HTTPException(status_code=404, detail="Clip not found.")
        verify_project_access(db, clip.project_id, user.id)
        if not clip.preview_path:
            raise HTTPException(
                status_code=400,
                detail="This clip has no rendered MP4 yet. Export or regenerate the clip first.",
            )
        file_rel = clip.preview_path
        default_title = clip.title or default_title
        default_description = clip.description or default_description
        edit_rec = db.query(ClipEdit).filter(ClipEdit.clip_id == clip.id).first()
        if edit_rec:
            default_tags = list((edit_rec.edl or {}).get("tags", []))
        aspect_ratio = clip.aspect_ratio or aspect_ratio
    else:
        raise HTTPException(status_code=400, detail="Provide export_id or clip_id.")

    rec = (
        db.query(ConnectedAccount)
        .filter(
            ConnectedAccount.user_id == user.id,
            ConnectedAccount.platform == "youtube",
            ConnectedAccount.status == "connected",
        )
        .first()
    )
    if not rec:
        raise HTTPException(status_code=400, detail="YouTube is not connected. Connect it in Settings first.")

    video_path = storage_service.resolve_local_path(file_rel)
    if not video_path.exists():
        raise HTTPException(status_code=404, detail="MP4 file missing on server.")

    access_token = _get_valid_youtube_token(db, rec)
    privacy = req.privacy_status if req.privacy_status in ("public", "unlisted", "private") else "unlisted"
    title = (req.title or default_title)[:100]
    description = (req.description if req.description is not None else default_description)[:5000]
    if "#Shorts" not in description and aspect_ratio == "9:16":
        description = f"{description}\n\n#Shorts".strip()
    tags_list = [str(t).strip().lstrip("#") for t in (req.tags or default_tags) if str(t).strip()][:15]

    file_size = video_path.stat().st_size
    init_resp = httpx.post(
        "https://www.googleapis.com/upload/youtube/v3/videos",
        params={"uploadType": "resumable", "part": "snippet,status"},
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": str(file_size),
            "X-Upload-Content-Type": "video/mp4",
        },
        json={
            "snippet": {
                "title": title,
                "description": description,
                "tags": tags_list,
                "categoryId": "22",
            },
            "status": {
                "privacyStatus": privacy,
                "selfDeclaredMadeForKids": False,
            },
        },
        timeout=30.0,
    )
    if init_resp.status_code >= 400:
        raise HTTPException(
            status_code=502,
            detail=_format_youtube_upload_error(init_resp.text),
        )

    upload_url = init_resp.headers.get("Location")
    if not upload_url:
        raise HTTPException(status_code=502, detail="YouTube did not return an upload URL.")

    with video_path.open("rb") as f:
        upload_resp = httpx.put(
            upload_url,
            content=f.read(),
            headers={
                "Content-Type": "video/mp4",
                "Content-Length": str(file_size),
            },
            timeout=300.0,
        )
    if upload_resp.status_code >= 400:
        raise HTTPException(
            status_code=502,
            detail=f"YouTube video upload failed: {upload_resp.text}",
        )

    video_id = upload_resp.json().get("id")
    if not video_id:
        raise HTTPException(status_code=502, detail="YouTube upload succeeded without a video ID.")

    yt_url = (
        f"https://www.youtube.com/shorts/{video_id}"
        if aspect_ratio == "9:16"
        else f"https://www.youtube.com/watch?v={video_id}"
    )
    return {
        "ok": True,
        "video_id": video_id,
        "url": yt_url,
        "privacy_status": privacy,
        "channel_name": rec.account_name,
    }


@router.post("/youtube/generate-seo")
def generate_upload_seo(
    payload: dict,
    user: Profile = Depends(get_current_user),
):
    from app.services.ai_service import ai_service

    filename = str(payload.get("filename") or "").strip()
    title = str(payload.get("title") or filename or "YouTube Short").strip()
    topic = str(payload.get("topic") or title).strip()
    seo = ai_service.generate_clip_seo(
        clip_title=title,
        transcript_excerpt=topic,
        video_title=filename or title,
        language="en",
    )
    return {"seo": seo}


@router.post("/youtube/publish-file")
async def publish_file_to_youtube(
    file: UploadFile = File(...),
    title: str = Form("ClipAura Short"),
    description: str = Form("Created with ClipAura"),
    tags: str = Form(""),
    privacy_status: str = Form("unlisted"),
    is_short: bool = Form(True),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = (
        db.query(ConnectedAccount)
        .filter(
            ConnectedAccount.user_id == user.id,
            ConnectedAccount.platform == "youtube",
            ConnectedAccount.status == "connected",
        )
        .first()
    )
    if not rec:
        raise HTTPException(status_code=400, detail="YouTube is not connected. Connect it in Settings first.")

    access_token = _get_valid_youtube_token(db, rec)
    privacy = privacy_status if privacy_status in ("public", "unlisted", "private") else "unlisted"
    clean_title = (title or "ClipAura Short").strip()[:100]
    clean_desc = (description or "Created with ClipAura").strip()[:5000]
    if is_short and "#Shorts" not in clean_desc:
        clean_desc = f"{clean_desc}\n\n#Shorts".strip()
    tags_list = [t.strip().lstrip("#") for t in tags.split(",") if t.strip()][:15]

    raw_bytes = await file.read()
    file_size = len(raw_bytes)
    if file_size <= 0:
        raise HTTPException(status_code=400, detail="Uploaded video file is empty.")

    content_type = file.content_type or "video/mp4"
    init_resp = httpx.post(
        "https://www.googleapis.com/upload/youtube/v3/videos",
        params={"uploadType": "resumable", "part": "snippet,status"},
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": str(file_size),
            "X-Upload-Content-Type": content_type,
        },
        json={
            "snippet": {
                "title": clean_title,
                "description": clean_desc,
                "tags": tags_list,
                "categoryId": "22",
            },
            "status": {
                "privacyStatus": privacy,
                "selfDeclaredMadeForKids": False,
            },
        },
        timeout=30.0,
    )
    if init_resp.status_code >= 400:
        raise HTTPException(status_code=502, detail=_format_youtube_upload_error(init_resp.text))

    upload_url = init_resp.headers.get("Location")
    if not upload_url:
        raise HTTPException(status_code=502, detail="YouTube did not return an upload URL.")

    upload_resp = httpx.put(
        upload_url,
        content=raw_bytes,
        headers={
            "Content-Type": content_type,
            "Content-Length": str(file_size),
        },
        timeout=300.0,
    )
    if upload_resp.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"YouTube video upload failed: {upload_resp.text}")

    video_id = upload_resp.json().get("id")
    if not video_id:
        raise HTTPException(status_code=502, detail="YouTube upload succeeded without a video ID.")

    yt_url = (
        f"https://www.youtube.com/shorts/{video_id}"
        if is_short
        else f"https://www.youtube.com/watch?v={video_id}"
    )
    return {
        "ok": True,
        "video_id": video_id,
        "url": yt_url,
        "privacy_status": privacy,
        "channel_name": rec.account_name,
    }


@router.delete("/accounts/{platform}")
def disconnect_social_account(platform: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    rec = db.query(ConnectedAccount).filter(ConnectedAccount.user_id == user.id, ConnectedAccount.platform == platform).first()
    if rec:
        rec.status = "disconnected"
        rec.extra_data = {}
        db.commit()
    return {"ok": True}
