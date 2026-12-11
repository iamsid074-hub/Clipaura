from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_plan_and_usage, verify_project_access
from app.db.database import get_db
from app.db.models import ExportJob, ExportRecord, Profile, SourceVideo
from app.db.storage import storage_service
from app.schemas.api import ExportRequest
from app.services.job_service import enqueue_export_job, mark_job_cancelled

router = APIRouter(prefix="/api/exports", tags=["Exports"])


def _serialize_export_job(ej: ExportJob) -> dict:
    return {
        "id": ej.id,
        "project_id": ej.project_id,
        "status": ej.status,
        "progress": ej.progress,
        "settings": ej.settings,
        "is_batch": ej.is_batch,
        "zip_download_url": f"/api/exports/jobs/{ej.id}/zip" if ej.zip_path else None,
        "error_message": ej.error_message,
        "created_at": ej.created_at.isoformat() if ej.created_at else None,
        "completed_at": ej.completed_at.isoformat() if ej.completed_at else None,
    }


def _serialize_export_record(r: ExportRecord, expires_in_seconds: int = 86400, make_public: bool = False) -> dict:
    link_info = storage_service.create_export_direct_link(
        export_id=r.id,
        relative_path=r.file_path,
        expires_in_seconds=expires_in_seconds,
        make_public=make_public,
    )
    return {
        "id": r.id,
        "export_job_id": r.export_job_id,
        "project_id": r.project_id,
        "clip_id": r.clip_id,
        "title": r.title,
        "format": r.format,
        "resolution": r.resolution,
        "fps": r.fps,
        "codec": r.codec,
        "aspect_ratio": r.aspect_ratio,
        "file_size_bytes": r.file_size_bytes,
        "duration_seconds": r.duration_seconds,
        "download_url": f"/api/exports/{r.id}/download",
        "stream_url": f"/api/media/{r.file_path}",
        "direct_url": link_info["direct_url"],
        "is_permanent": link_info["is_permanent"],
        "expires_at": link_info["expires_at"],
        "storage_provider": link_info["storage_provider"],
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


@router.post("", status_code=status.HTTP_202_ACCEPTED)
def start_export(req: ExportRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    project = verify_project_access(db, req.project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).first()
    if not source:
        raise HTTPException(status_code=400, detail="Project has no source video to export.")
    if source.mime_type == "video/youtube-embed":
        raise HTTPException(
            status_code=400,
            detail="This project uses a YouTube link preview without a local video file. Upload your authorized MP4/MOV/MKV/WebM/AVI file to render downloadable FFmpeg exports.",
        )

    plan = get_user_plan_and_usage(db, user.id)
    limits = plan["limits"]
    if plan["usage"]["export_count"] >= limits["max_exports_per_month"]:
        raise HTTPException(status_code=402, detail=f"Monthly export limit ({limits['max_exports_per_month']}) reached on the {limits['name']} plan.")

    is_batch = len(req.clip_ids) > 1
    if is_batch and not limits["batch_export"]:
        raise HTTPException(status_code=402, detail="Batch export requires Creator, Pro, or Team plan.")

    if req.resolution.lower() in ("1440p", "4k") and limits["max_resolution"] != "4k":
        raise HTTPException(status_code=402, detail=f"{req.resolution} export requires Pro or Team plan.")

    settings_dict = req.model_dump()
    # Clean exports by default; only apply watermark if user explicitly enabled it
    settings_dict["watermark"] = bool(req.watermark)

    ej = ExportJob(
        user_id=user.id,
        project_id=project.id,
        status="queued",
        progress=0,
        settings=settings_dict,
        is_batch=is_batch,
    )
    db.add(ej)
    db.commit()
    db.refresh(ej)

    enqueue_export_job(ej.id)
    return {"export_job": _serialize_export_job(ej)}


@router.get("")
def list_exports(project_id: Optional[str] = None, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    q_rec = db.query(ExportRecord).filter(ExportRecord.user_id == user.id)
    q_job = db.query(ExportJob).filter(ExportJob.user_id == user.id)
    if project_id:
        q_rec = q_rec.filter(ExportRecord.project_id == project_id)
        q_job = q_job.filter(ExportJob.project_id == project_id)
    records = q_rec.order_by(ExportRecord.created_at.desc()).limit(100).all()
    jobs = q_job.order_by(ExportJob.created_at.desc()).limit(30).all()
    return {
        "exports": [_serialize_export_record(r) for r in records],
        "jobs": [_serialize_export_job(j) for j in jobs],
    }


@router.get("/jobs/{job_id}")
def get_export_job(job_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    ej = db.query(ExportJob).filter(ExportJob.id == job_id, ExportJob.user_id == user.id).first()
    if not ej:
        raise HTTPException(status_code=404, detail="Export job not found.")
    records = db.query(ExportRecord).filter(ExportRecord.export_job_id == ej.id).all()
    return {
        "export_job": _serialize_export_job(ej),
        "exports": [_serialize_export_record(r) for r in records],
    }


@router.post("/jobs/{job_id}/cancel")
def cancel_export_job(job_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    ej = db.query(ExportJob).filter(ExportJob.id == job_id, ExportJob.user_id == user.id).first()
    if not ej:
        raise HTTPException(status_code=404, detail="Export job not found.")
    mark_job_cancelled(job_id)
    if ej.status in ("queued", "running"):
        ej.status = "cancelled"
        db.commit()
    return {"export_job": _serialize_export_job(ej)}


@router.post("/jobs/{job_id}/retry")
def retry_export_job(job_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    ej = db.query(ExportJob).filter(ExportJob.id == job_id, ExportJob.user_id == user.id).first()
    if not ej:
        raise HTTPException(status_code=404, detail="Export job not found.")
    ej.status = "queued"
    ej.progress = 0
    ej.error_message = None
    db.commit()
    enqueue_export_job(ej.id)
    return {"export_job": _serialize_export_job(ej)}


@router.post("/{export_id}/share")
def generate_share_link(
    export_id: str,
    expires_in_seconds: int = Query(default=86400, ge=60, le=2592000),
    make_public: bool = Query(default=False),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = db.query(ExportRecord).filter(ExportRecord.id == export_id, ExportRecord.user_id == user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Export record not found.")
    return {"export": _serialize_export_record(rec, expires_in_seconds=expires_in_seconds, make_public=make_public)}


@router.get("/s/{export_id}")
def stream_signed_export(
    export_id: str,
    exp: int = Query(...),
    sig: str = Query(...),
    pub: int = Query(default=0),
    db: Session = Depends(get_db),
):
    """Direct playable MP4/MOV endpoint authenticated by HMAC signature (for Copy Link / Open Video / Share)."""
    if not storage_service.verify_local_export_token(export_id, exp, sig, is_public=(pub == 1)):
        raise HTTPException(status_code=403, detail="Signed export link is invalid or expired.")
    rec = db.query(ExportRecord).filter(ExportRecord.id == export_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Exported video not found.")
    full = storage_service.resolve_local_path(rec.file_path)
    if not full.exists():
        raise HTTPException(status_code=404, detail="Exported video file missing.")
    return FileResponse(
        path=full,
        media_type=f"video/{'quicktime' if rec.format == 'mov' else 'mp4'}",
    )


@router.get("/{export_id}/download")
def download_export(export_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    rec = db.query(ExportRecord).filter(ExportRecord.id == export_id, ExportRecord.user_id == user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Export record not found.")
    full = storage_service.resolve_local_path(rec.file_path)
    if not full.exists():
        raise HTTPException(status_code=404, detail="Exported file missing on disk.")
    safe_title = "".join(c if c.isalnum() or c in ("-", "_", " ") else "_" for c in rec.title).strip() or "clipforge_export"
    return FileResponse(
        path=full,
        media_type=f"video/{'quicktime' if rec.format == 'mov' else 'mp4'}",
        filename=f"{safe_title}.{rec.format}",
    )


@router.get("/jobs/{job_id}/zip")
def download_export_zip(job_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    ej = db.query(ExportJob).filter(ExportJob.id == job_id, ExportJob.user_id == user.id).first()
    if not ej or not ej.zip_path:
        raise HTTPException(status_code=404, detail="Batch ZIP archive not found.")
    full = storage_service.resolve_local_path(ej.zip_path)
    if not full.exists():
        raise HTTPException(status_code=404, detail="ZIP archive missing on disk.")
    return FileResponse(path=full, media_type="application/zip", filename=f"clipforge_batch_{ej.id[:8]}.zip")
