from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    routes_analytics,
    routes_assistant,
    routes_auth,
    routes_billing,
    routes_captions,
    routes_clipping,
    routes_editor,
    routes_exports,
    routes_health,
    routes_notifications,
    routes_projects,
    routes_social,
    routes_templates,
    routes_thumbnails,
    routes_workspaces,
)
from app.core.config import get_settings
from app.core.rate_limit import enforce_rate_limit
from app.db.database import SessionLocal, init_db
from app.db.models import ProcessingJob


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        stale = db.query(ProcessingJob).filter(ProcessingJob.status.in_(["queued", "running"])).all()
        for j in stale:
            j.status = "failed"
            j.current_stage = "interrupted"
            j.error_message = "Job interrupted by server restart. Click Retry Job to run again."
        if stale:
            db.commit()
    finally:
        db.close()
    yield


settings = get_settings()

app = FastAPI(
    title="ClipAura API",
    description="AI-Powered Video Clipping & Editing Platform Backend",
    version="1.0.0",
    lifespan=lifespan,
    dependencies=[Depends(enforce_rate_limit)],
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_private_network_header(request, call_next):
    origin = request.headers.get("origin", "")
    pna = request.headers.get("access-control-request-private-network") == "true"
    if request.method == "OPTIONS" and pna and origin in settings.cors_origin_list:
        return Response(
            status_code=200,
            headers={
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Credentials": "true",
                "Access-Control-Allow-Methods": "DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT, QUERY",
                "Access-Control-Allow-Headers": request.headers.get("access-control-request-headers", "*"),
                "Access-Control-Allow-Private-Network": "true",
                "Access-Control-Max-Age": "600",
            },
        )
    response = await call_next(request)
    if pna:
        response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response

app.include_router(routes_health.router)
app.include_router(routes_auth.router)
app.include_router(routes_projects.router)
app.include_router(routes_clipping.router)
app.include_router(routes_editor.router)
app.include_router(routes_captions.router)
app.include_router(routes_templates.router)
app.include_router(routes_thumbnails.router)
app.include_router(routes_assistant.router)
app.include_router(routes_exports.router)
app.include_router(routes_analytics.router)
app.include_router(routes_workspaces.router)
app.include_router(routes_billing.router)
app.include_router(routes_social.router)
app.include_router(routes_notifications.router)
