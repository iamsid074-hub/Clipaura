import base64
import uuid
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, verify_project_access
from app.db.database import get_db
from app.db.models import Profile, SourceVideo, ThumbnailRecord, VideoMetadata
from app.db.storage import storage_service
from app.schemas.api import ThumbnailSaveRequest
from app.services.ffmpeg_service import ffmpeg_service

router = APIRouter(prefix="/api/thumbnails", tags=["Thumbnail Studio"])


@router.post("/projects/{project_id}/extract-frames")
def extract_video_frames(
    project_id: str,
    count: int = 6,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).order_by(SourceVideo.created_at.desc()).first()
    if not source:
        raise HTTPException(status_code=400, detail="Source video missing.")
    meta = db.query(VideoMetadata).filter(VideoMetadata.source_video_id == source.id).first()
    duration = (meta.duration_seconds if meta else project.duration_seconds) or 10.0
    n = max(1, min(12, count))
    timestamps = [round(duration * (i + 0.5) / n, 2) for i in range(n)]

    video_path = storage_service.resolve_local_path(source.storage_path)
    out_dir_rel = f"projects/{project.id}/frames"
    out_dir = storage_service.resolve_local_path(out_dir_rel)
    frames = ffmpeg_service.extract_frames(video_path, out_dir, timestamps)
    return {
        "frames": [
            {"timestamp": ts, "url": f"/api/media/{out_dir_rel}/{p.name}"}
            for ts, p in zip(timestamps, frames)
        ]
    }


@router.get("/projects/{project_id}")
def list_thumbnails(project_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    verify_project_access(db, project_id, user.id)
    items = db.query(ThumbnailRecord).filter(ThumbnailRecord.project_id == project_id).order_by(ThumbnailRecord.created_at.desc()).all()
    return {
        "thumbnails": [
            {
                "id": t.id,
                "title": t.title,
                "preset": t.preset,
                "format": t.format,
                "canvas_state": t.canvas_state,
                "url": f"/api/media/{t.file_path}",
                "created_at": t.created_at.isoformat() if t.created_at else None,
            }
            for t in items
        ]
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def save_thumbnail(req: ThumbnailSaveRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    project = verify_project_access(db, req.project_id, user.id)
    if "," not in req.image_data_url:
        raise HTTPException(status_code=400, detail="Invalid base64 image data URL.")
    header, b64_data = req.image_data_url.split(",", 1)
    try:
        raw = base64.b64decode(b64_data)
    except Exception:
        raise HTTPException(status_code=400, detail="Could not decode thumbnail image bytes.")

    fmt = "jpg" if req.format.lower() in ("jpg", "jpeg") else "png"
    rel_path = f"projects/{project.id}/thumbnails/{uuid.uuid4().hex}.{fmt}"
    storage_service.save_bytes(rel_path, raw, f"image/{'jpeg' if fmt == 'jpg' else 'png'}")

    rec = ThumbnailRecord(
        user_id=user.id,
        project_id=project.id,
        title=req.title.strip() or "Thumbnail",
        preset=req.preset,
        format=fmt,
        canvas_state=req.canvas_state,
        file_path=rel_path,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {
        "thumbnail": {
            "id": rec.id,
            "title": rec.title,
            "preset": rec.preset,
            "format": rec.format,
            "url": f"/api/media/{rec.file_path}",
            "download_url": f"/api/thumbnails/{rec.id}/download",
        }
    }


@router.get("/{thumbnail_id}/download")
def download_thumbnail(thumbnail_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    rec = db.query(ThumbnailRecord).filter(ThumbnailRecord.id == thumbnail_id, ThumbnailRecord.user_id == user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Thumbnail not found.")
    full = storage_service.resolve_local_path(rec.file_path)
    if not full.exists():
        raise HTTPException(status_code=404, detail="Thumbnail file missing.")
    mime = "image/jpeg" if rec.format == "jpg" else "image/png"
    return Response(
        content=full.read_bytes(),
        media_type=mime,
        headers={"Content-Disposition": f'attachment; filename="{rec.title}.{rec.format}"'},
    )
