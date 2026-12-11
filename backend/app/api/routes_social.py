from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.db.database import get_db
from app.db.models import ConnectedAccount, Profile
from app.schemas.api import SocialConnectRequest

router = APIRouter(prefix="/api/social", tags=["Social Media"])

PLATFORM_PRESETS = {
    "youtube": {"label": "YouTube Shorts", "aspect_ratio": "9:16", "max_duration": 60, "resolution": "1080p", "fps": 30},
    "instagram": {"label": "Instagram Reels", "aspect_ratio": "9:16", "max_duration": 90, "resolution": "1080p", "fps": 30},
    "tiktok": {"label": "TikTok", "aspect_ratio": "9:16", "max_duration": 180, "resolution": "1080p", "fps": 30},
    "facebook": {"label": "Facebook Reels", "aspect_ratio": "9:16", "max_duration": 90, "resolution": "1080p", "fps": 30},
    "linkedin": {"label": "LinkedIn Video", "aspect_ratio": "1:1", "max_duration": 600, "resolution": "1080p", "fps": 30},
}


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
def connect_social_account(req: SocialConnectRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    platform = req.platform.lower()
    if platform not in PLATFORM_PRESETS:
        raise HTTPException(status_code=400, detail="Unsupported social platform.")
    oauth_status = get_settings().integration_status()["social_oauth"]
    if not oauth_status.get(platform, False):
        raise HTTPException(
            status_code=503,
            detail=f"{platform.capitalize()} OAuth client credentials are not configured in backend/.env. Direct publishing requires official OAuth approval; use platform export presets to download and post.",
        )
    return {"ok": True, "platform": platform, "message": "OAuth configured."}


@router.delete("/accounts/{platform}")
def disconnect_social_account(platform: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    rec = db.query(ConnectedAccount).filter(ConnectedAccount.user_id == user.id, ConnectedAccount.platform == platform).first()
    if rec:
        rec.status = "disconnected"
        db.commit()
    return {"ok": True}
