from fastapi import APIRouter
from app.core.config import get_settings

router = APIRouter(tags=["System"])


@router.get("/api/health")
def health_check():
    settings = get_settings()
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "env": settings.APP_ENV,
        "integrations": settings.integration_status(),
    }


@router.get("/api/system/integrations")
def get_integrations():
    return get_settings().integration_status()
