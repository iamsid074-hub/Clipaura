from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.api.deps import get_current_user, get_user_plan_and_usage
from app.db.database import get_db
from app.db.models import (
    Clip,
    ExportRecord,
    ProcessingJob,
    Profile,
    Project,
    SourceVideo,
    Template,
)

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("")
def get_analytics(
    days: int = Query(default=30, ge=1, le=365),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    since = datetime.now(timezone.utc) - timedelta(days=days)

    total_videos = db.query(SourceVideo).filter(SourceVideo.user_id == user.id, SourceVideo.created_at >= since).count()
    total_clips = db.query(Clip).filter(Clip.user_id == user.id, Clip.created_at >= since).count()
    total_exports = db.query(ExportRecord).filter(ExportRecord.user_id == user.id, ExportRecord.created_at >= since).count()
    total_projects = db.query(Project).filter(Project.user_id == user.id).count()

    storage_bytes = (
        db.query(func.sum(SourceVideo.file_size_bytes))
        .filter(SourceVideo.user_id == user.id)
        .scalar()
        or 0
    ) + (
        db.query(func.sum(ExportRecord.file_size_bytes))
        .filter(ExportRecord.user_id == user.id)
        .scalar()
        or 0
    )

    jobs = db.query(ProcessingJob).filter(ProcessingJob.user_id == user.id, ProcessingJob.created_at >= since).all()
    completed_jobs = [j for j in jobs if j.status == "completed" and j.completed_at and j.created_at]
    avg_proc_sec = 0.0
    if completed_jobs:
        durations = [(j.completed_at - j.created_at).total_seconds() for j in completed_jobs]
        avg_proc_sec = round(sum(durations) / len(durations), 2)

    top_templates = db.query(Template).order_by(Template.usage_count.desc()).limit(5).all()
    recent_exports = (
        db.query(ExportRecord)
        .filter(ExportRecord.user_id == user.id)
        .order_by(ExportRecord.created_at.desc())
        .limit(10)
        .all()
    )
    recent_jobs = (
        db.query(ProcessingJob)
        .filter(ProcessingJob.user_id == user.id)
        .order_by(ProcessingJob.created_at.desc())
        .limit(10)
        .all()
    )

    # Daily activity series
    daily = {}
    for offset in range(min(days, 14), -1, -1):
        d = (datetime.now(timezone.utc) - timedelta(days=offset)).strftime("%Y-%m-%d")
        daily[d] = {"date": d, "videos": 0, "clips": 0, "exports": 0}

    for sv in db.query(SourceVideo).filter(SourceVideo.user_id == user.id, SourceVideo.created_at >= since).all():
        key = sv.created_at.strftime("%Y-%m-%d") if sv.created_at else None
        if key in daily:
            daily[key]["videos"] += 1
    for c in db.query(Clip).filter(Clip.user_id == user.id, Clip.created_at >= since).all():
        key = c.created_at.strftime("%Y-%m-%d") if c.created_at else None
        if key in daily:
            daily[key]["clips"] += 1
    for ex in db.query(ExportRecord).filter(ExportRecord.user_id == user.id, ExportRecord.created_at >= since).all():
        key = ex.created_at.strftime("%Y-%m-%d") if ex.created_at else None
        if key in daily:
            daily[key]["exports"] += 1

    plan = get_user_plan_and_usage(db, user.id)

    return {
        "summary": {
            "total_projects": total_projects,
            "total_videos_uploaded": total_videos,
            "total_clips_generated": total_clips,
            "total_exports": total_exports,
            "storage_used_bytes": int(storage_bytes),
            "storage_limit_mb": plan["limits"]["max_storage_mb"],
            "avg_processing_seconds": avg_proc_sec,
        },
        "activity_series": list(daily.values()),
        "top_templates": [
            {"id": t.id, "name": t.name, "category": t.category, "usage_count": t.usage_count}
            for t in top_templates
        ],
        "recent_exports": [
            {
                "id": e.id,
                "title": e.title,
                "format": e.format,
                "resolution": e.resolution,
                "aspect_ratio": e.aspect_ratio,
                "file_size_bytes": e.file_size_bytes,
                "download_url": f"/api/exports/{e.id}/download",
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in recent_exports
        ],
        "recent_jobs": [
            {
                "id": j.id,
                "project_id": j.project_id,
                "job_type": j.job_type,
                "status": j.status,
                "progress": j.progress,
                "current_stage": j.current_stage,
                "created_at": j.created_at.isoformat() if j.created_at else None,
            }
            for j in recent_jobs
        ],
    }
