from typing import Dict, Any

PLAN_LIMITS: Dict[str, Dict[str, Any]] = {
    "free": {
        "name": "Free",
        "price_monthly_usd": 0,
        "max_upload_size_mb": 250,
        "max_uploads_per_month": 5,
        "max_ai_minutes_per_month": 30,
        "max_exports_per_month": 10,
        "max_storage_mb": 1024,
        "max_resolution": "1080p",
        "batch_export": False,
        "watermark": True,
        "team_seats": 1,
        "priority": "standard",
    },
    "creator": {
        "name": "Creator",
        "price_monthly_usd": 19,
        "max_upload_size_mb": 1024,
        "max_uploads_per_month": 30,
        "max_ai_minutes_per_month": 180,
        "max_exports_per_month": 100,
        "max_storage_mb": 10240,
        "max_resolution": "1080p",
        "batch_export": True,
        "watermark": False,
        "team_seats": 1,
        "priority": "standard",
    },
    "pro": {
        "name": "Pro",
        "price_monthly_usd": 49,
        "max_upload_size_mb": 2048,
        "max_uploads_per_month": 150,
        "max_ai_minutes_per_month": 600,
        "max_exports_per_month": 500,
        "max_storage_mb": 51200,
        "max_resolution": "4k",
        "batch_export": True,
        "watermark": False,
        "team_seats": 3,
        "priority": "high",
    },
    "team": {
        "name": "Team",
        "price_monthly_usd": 129,
        "max_upload_size_mb": 4096,
        "max_uploads_per_month": 500,
        "max_ai_minutes_per_month": 2000,
        "max_exports_per_month": 2000,
        "max_storage_mb": 204800,
        "max_resolution": "4k",
        "batch_export": True,
        "watermark": False,
        "team_seats": 15,
        "priority": "highest",
    },
}


UNLIMITED_PLAN: Dict[str, Any] = {
    "name": "Owner Unlimited",
    "price_monthly_usd": 0,
    "max_upload_size_mb": 10240,
    "max_uploads_per_month": 999999,
    "max_ai_minutes_per_month": 999999,
    "max_exports_per_month": 999999,
    "max_storage_mb": 1048576,
    "max_resolution": "4k",
    "batch_export": True,
    "watermark": False,
    "team_seats": 999,
    "priority": "highest",
}


def get_plan_limits(plan_id: str) -> Dict[str, Any]:
    key = (plan_id or "free").lower()
    if key == "unlimited":
        return UNLIMITED_PLAN
    return PLAN_LIMITS.get(key, PLAN_LIMITS["free"])
