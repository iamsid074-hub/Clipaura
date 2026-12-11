from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_plan_and_usage
from app.core.config import get_settings
from app.core.plans import PLAN_LIMITS
from app.db.database import get_db
from app.db.models import Profile

router = APIRouter(prefix="/api/billing", tags=["Subscription & Billing"])


@router.get("/status")
def billing_status(user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    settings = get_settings()
    current = get_user_plan_and_usage(db, user.id)
    return {
        "current": current,
        "plans": PLAN_LIMITS,
        "stripe": {
            "configured": settings.stripe_configured,
            "message": (
                "Stripe checkout configured and ready."
                if settings.stripe_configured
                else "Stripe is not configured (STRIPE_SECRET_KEY missing). Paid upgrades require configuring Stripe credentials; no fake charges are processed."
            ),
        },
    }


@router.post("/checkout")
def create_checkout_session(plan_id: str, user: Profile = Depends(get_current_user)):
    settings = get_settings()
    if plan_id not in PLAN_LIMITS or plan_id == "free":
        raise HTTPException(status_code=400, detail="Select a valid paid plan (creator, pro, team).")
    if not settings.stripe_configured:
        raise HTTPException(
            status_code=503,
            detail="Payment gateway (STRIPE_SECRET_KEY) is not configured. Configure Stripe keys in backend/.env to enable real checkout sessions.",
        )
    price_map = {
        "creator": settings.STRIPE_PRICE_CREATOR,
        "pro": settings.STRIPE_PRICE_PRO,
        "team": settings.STRIPE_PRICE_TEAM,
    }
    price_id = price_map.get(plan_id)
    if not price_id:
        raise HTTPException(
            status_code=503,
            detail=f"STRIPE_PRICE_{plan_id.upper()} is not configured in backend/.env.",
        )
    return {
        "configured": True,
        "plan": plan_id,
        "price_id": price_id,
        "message": "Stripe configuration validated. Wire Stripe Python SDK Session.create with your live redirect URLs.",
    }
