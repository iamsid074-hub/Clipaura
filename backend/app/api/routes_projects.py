from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from urllib.parse import parse_qs, urlparse
import mimetypes
import re
import uuid

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_plan_and_usage, get_user_workspace, verify_project_access
from app.core.config import get_settings
from app.db.database import get_db
from app.db.models import (
    Clip,
    ClipEdit,
    DetectedMoment,
    ExportRecord,
    Notification,
    ProcessingJob,
    Profile,
    Project,
    SourceVideo,
    Transcript,
    UsageRecord,
    VideoMetadata,
    WorkspaceMember,
)
from app.db.storage import storage_service
from app.schemas.api import ProjectCreateRequest, ProjectUpdateRequest, UrlImportRequest
from app.services.ffmpeg_service import FFmpegError, ffmpeg_service

router = APIRouter(tags=["Projects & Media"])

ALLOWED_EXTENSIONS = {".mp4", ".mov", ".mkv", ".webm", ".avi"}
ALLOWED_MIME_PREFIXES = ("video/", "application/octet-stream")


def _serialize_project(db: Session, p: Project) -> dict:
    sv = db.query(SourceVideo).filter(SourceVideo.project_id == p.id).order_by(SourceVideo.created_at.desc()).first()
    meta = db.query(VideoMetadata).filter(VideoMetadata.source_video_id == sv.id).first() if sv else None
    latest_job = db.query(ProcessingJob).filter(ProcessingJob.project_id == p.id).order_by(ProcessingJob.created_at.desc()).first()
    return {
        "id": p.id,
        "user_id": p.user_id,
        "workspace_id": p.workspace_id,
        "title": p.title,
        "description": p.description,
        "folder": p.folder,
        "status": p.status,
        "is_favorite": p.is_favorite,
        "aspect_ratio": p.aspect_ratio,
        "thumbnail_url": p.thumbnail_url,
        "duration_seconds": p.duration_seconds,
        "clips_count": p.clips_count,
        "applied_template_id": p.applied_template_id,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
        "source_video": {
            "id": sv.id,
            "original_filename": sv.original_filename,
            "storage_path": sv.storage_path,
            "source_url": sv.source_url,
            "file_size_bytes": sv.file_size_bytes,
            "mime_type": sv.mime_type,
        } if sv else None,
        "metadata": {
            "duration_seconds": meta.duration_seconds,
            "width": meta.width,
            "height": meta.height,
            "fps": meta.fps,
            "video_codec": meta.video_codec,
            "audio_codec": meta.audio_codec,
            "bitrate": meta.bitrate,
            "has_audio": meta.has_audio,
        } if meta else None,
        "latest_job": {
            "id": latest_job.id,
            "job_type": latest_job.job_type,
            "status": latest_job.status,
            "progress": latest_job.progress,
            "current_stage": latest_job.current_stage,
            "error_message": latest_job.error_message,
        } if latest_job else None,
    }


@router.get("/api/projects")
def list_projects(
    search: Optional[str] = Query(default=None),
    folder: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    favorites_only: bool = Query(default=False),
    workspace_id: Optional[str] = Query(default=None),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Project)
    if workspace_id:
        q = q.filter(Project.workspace_id == workspace_id)
    else:
        member_ws_ids = [
            m.workspace_id
            for m in db.query(WorkspaceMember).filter(WorkspaceMember.user_id == user.id, WorkspaceMember.status == "active").all()
        ]
        if member_ws_ids:
            q = q.filter((Project.user_id == user.id) | (Project.workspace_id.in_(member_ws_ids)))
        else:
            q = q.filter(Project.user_id == user.id)

    if folder and folder != "All Projects":
        q = q.filter(Project.folder == folder)
    if status_filter and status_filter != "all":
        q = q.filter(Project.status == status_filter)
    if favorites_only:
        q = q.filter(Project.is_favorite == True)  # noqa: E712
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(Project.title.ilike(term))

    projects = q.order_by(Project.updated_at.desc()).all()
    folders = sorted({p.folder for p in db.query(Project).filter(Project.user_id == user.id).all()} | {"All Projects", "Podcasts", "YouTube", "Client Work"})
    return {
        "projects": [_serialize_project(db, p) for p in projects],
        "folders": folders,
    }


@router.post("/api/projects", status_code=status.HTTP_201_CREATED)
def create_project(req: ProjectCreateRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    ws = get_user_workspace(db, user.id, req.workspace_id)
    p = Project(
        user_id=user.id,
        workspace_id=ws.id,
        title=req.title.strip(),
        description=req.description,
        folder=req.folder or "All Projects",
        aspect_ratio=req.aspect_ratio or "9:16",
        status="draft",
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return {"project": _serialize_project(db, p)}


@router.get("/api/projects/{project_id}")
def get_project(project_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    p = verify_project_access(db, project_id, user.id)
    return {"project": _serialize_project(db, p)}


@router.patch("/api/projects/{project_id}")
def update_project(project_id: str, req: ProjectUpdateRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    p = verify_project_access(db, project_id, user.id)
    if req.title is not None:
        p.title = req.title.strip()
    if req.description is not None:
        p.description = req.description
    if req.folder is not None:
        p.folder = req.folder
    if req.is_favorite is not None:
        p.is_favorite = req.is_favorite
    if req.aspect_ratio is not None:
        p.aspect_ratio = req.aspect_ratio
    if req.status is not None:
        p.status = req.status
    p.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(p)
    return {"project": _serialize_project(db, p)}


@router.delete("/api/projects/{project_id}")
def delete_project(project_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    p = verify_project_access(db, project_id, user.id)
    sources = db.query(SourceVideo).filter(SourceVideo.project_id == p.id).all()
    for sv in sources:
        storage_service.delete(sv.storage_path)
    db.delete(p)
    db.commit()
    return {"ok": True}


def _ingest_saved_video(
    db: Session,
    user: Profile,
    project: Project,
    original_filename: str,
    storage_rel: str,
    mime_type: str,
    file_size_bytes: int,
    source_url: Optional[str] = None,
) -> dict:
    local_path = storage_service.resolve_local_path(storage_rel)
    try:
        probe = ffmpeg_service.probe_video(local_path)
    except FFmpegError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid or unreadable video file: {exc}")

    if probe.get("duration_seconds", 0) <= 0 and probe.get("width", 0) <= 0:
        raise HTTPException(status_code=422, detail="Uploaded file does not contain a valid video stream.")

    sv = SourceVideo(
        project_id=project.id,
        user_id=user.id,
        original_filename=original_filename,
        storage_path=storage_rel,
        mime_type=mime_type,
        file_size_bytes=file_size_bytes,
        source_url=source_url,
        upload_status="completed",
    )
    db.add(sv)
    db.flush()

    meta = VideoMetadata(
        source_video_id=sv.id,
        duration_seconds=probe["duration_seconds"],
        width=probe["width"],
        height=probe["height"],
        fps=probe["fps"],
        video_codec=probe.get("video_codec"),
        audio_codec=probe.get("audio_codec"),
        bitrate=probe.get("bitrate", 0),
        has_audio=probe.get("has_audio", True),
        sample_rate=probe.get("sample_rate", 44100),
        channels=probe.get("channels", 2),
        raw_probe=probe.get("raw_probe", {}),
    )
    db.add(meta)

    thumb_rel = f"projects/{project.id}/thumbnail.jpg"
    thumb_path = storage_service.resolve_local_path(thumb_rel)
    thumb_ts = min(2.0, max(0.2, probe["duration_seconds"] * 0.15))
    try:
        ffmpeg_service.generate_thumbnail(local_path, thumb_path, timestamp=thumb_ts)
        storage_service.save_file(thumb_rel, thumb_path, "image/jpeg")
        project.thumbnail_url = f"/api/media/{thumb_rel}"
    except Exception:
        pass

    project.duration_seconds = probe["duration_seconds"]
    project.status = "ready"

    # Seed default ClipEdit EDL
    existing_edit = db.query(ClipEdit).filter(ClipEdit.project_id == project.id).first()
    if not existing_edit:
        db.add(ClipEdit(
            project_id=project.id,
            user_id=user.id,
            edl={
                "aspectRatio": project.aspect_ratio,
                "startTime": 0.0,
                "endTime": probe["duration_seconds"],
                "tracks": {
                    "video": [{"id": "v1", "label": original_filename, "sourceStart": 0.0, "sourceEnd": probe["duration_seconds"], "speed": 1.0}],
                    "audio": [{"id": "a1", "label": "Source Audio", "volume": 1.0}],
                    "text": [],
                    "captions": [],
                },
                "properties": {
                    "rotation": 0, "flipH": False, "flipV": False, "opacity": 1.0, "blur": 0,
                    "fadeIn": 0, "fadeOut": 0,
                    "color": {"brightness": 0, "contrast": 1.0, "saturation": 1.0, "exposure": 0},
                    "audio": {"volume": 1.0, "fadeIn": 0, "fadeOut": 0},
                },
            },
            enhancements={},
            reframe_config={"aspectRatio": project.aspect_ratio, "focusX": 0.5, "focusY": 0.5, "zoom": 1.0, "mode": "manual"},
            captions_override=[],
        ))

    period_month = datetime.now(timezone.utc).strftime("%Y-%m")
    db.add(UsageRecord(
        user_id=user.id,
        workspace_id=project.workspace_id,
        metric="upload_bytes",
        quantity=float(file_size_bytes),
        period_month=period_month,
        extra_data={"project_id": project.id},
    ))
    db.add(UsageRecord(
        user_id=user.id,
        workspace_id=project.workspace_id,
        metric="storage_bytes",
        quantity=float(file_size_bytes),
        period_month=period_month,
        extra_data={"project_id": project.id},
    ))
    db.add(Notification(
        user_id=user.id,
        title="Video Uploaded",
        message=f"'{project.title}' is ready ({probe['width']}x{probe['height']}, {probe['duration_seconds']:.1f}s).",
        type="success",
        action_url=f"/clipping?projectId={project.id}",
    ))
    db.commit()
    db.refresh(project)
    return _serialize_project(db, project)


@router.post("/api/projects/upload", status_code=status.HTTP_201_CREATED)
async def upload_video(
    file: UploadFile = File(...),
    title: Optional[str] = Form(default=None),
    folder: str = Form(default="All Projects"),
    aspect_ratio: str = Form(default="9:16"),
    project_id: Optional[str] = Form(default=None),
    workspace_id: Optional[str] = Form(default=None),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    filename = file.filename or "upload.mp4"
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported video format '{ext}'. Allowed formats: MP4, MOV, MKV, WebM, AVI.",
        )

    plan_info = get_user_plan_and_usage(db, user.id)
    max_mb = min(get_settings().MAX_UPLOAD_SIZE_MB, plan_info["limits"]["max_upload_size_mb"])

    if project_id:
        project = verify_project_access(db, project_id, user.id)
    else:
        ws = get_user_workspace(db, user.id, workspace_id)
        project = Project(
            user_id=user.id,
            workspace_id=ws.id,
            title=(title or Path(filename).stem).strip()[:200],
            folder=folder,
            aspect_ratio=aspect_ratio,
            status="uploading",
        )
        db.add(project)
        db.commit()
        db.refresh(project)

    storage_rel = f"projects/{project.id}/source/{uuid.uuid4().hex}{ext}"
    dest_path = storage_service.resolve_local_path(storage_rel)

    total_bytes = 0
    max_bytes = max_mb * 1024 * 1024
    try:
        with dest_path.open("wb") as out_f:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    out_f.close()
                    dest_path.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds your {plan_info['limits']['name']} plan limit of {max_mb} MB.",
                    )
                out_f.write(chunk)
    except HTTPException:
        if not project_id:
            db.delete(project)
            db.commit()
        raise

    if total_bytes == 0:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    mime = file.content_type or mimetypes.guess_type(filename)[0] or "video/mp4"
    storage_service.save_file(storage_rel, dest_path, mime)

    try:
        serialized = _ingest_saved_video(db, user, project, filename, storage_rel, mime, total_bytes)
    except Exception:
        dest_path.unlink(missing_ok=True)
        if not project_id:
            db.delete(project)
            db.commit()
        raise

    return {"project": serialized}


def _extract_youtube_id(url: str) -> Optional[str]:
    parsed = urlparse(url)
    host = parsed.netloc.lower()
    if "youtu.be" in host:
        vid = parsed.path.strip("/").split("/")[0]
        return vid if re.match(r"^[A-Za-z0-9_-]{6,20}$", vid) else None
    if "youtube.com" in host:
        if parsed.path.startswith("/shorts/") or parsed.path.startswith("/live/") or parsed.path.startswith("/embed/"):
            parts = [p for p in parsed.path.split("/") if p]
            if len(parts) >= 2:
                return parts[1]
        qs = parse_qs(parsed.query)
        v = qs.get("v", [None])[0]
        return v if v and re.match(r"^[A-Za-z0-9_-]{6,20}$", v) else None
    return None


@router.post("/api/projects/import-url", status_code=status.HTTP_201_CREATED)
async def import_video_from_url(
    req: UrlImportRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not req.authorized_confirmed:
        raise HTTPException(
            status_code=400,
            detail="You must confirm you own or have authorization to import or analyze this media URL.",
        )
    clean_url = req.url.strip()
    parsed = urlparse(clean_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=400, detail="Provide a valid HTTP/HTTPS URL.")

    host = parsed.netloc.lower()

    # Official YouTube Embed + Gemini Link Analysis Mode (does NOT download or bypass YouTube streams)
    yt_id = _extract_youtube_id(clean_url)
    if yt_id:
        canonical_url = f"https://www.youtube.com/watch?v={yt_id}"
        oembed_title = None
        oembed_thumb = f"https://i.ytimg.com/vi/{yt_id}/hqdefault.jpg"
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                r = await client.get(f"https://www.youtube.com/oembed?url={canonical_url}&format=json")
                if r.status_code == 200:
                    oj = r.json()
                    oembed_title = oj.get("title")
                    oembed_thumb = oj.get("thumbnail_url") or oembed_thumb
        except Exception:
            pass

        ws = get_user_workspace(db, user.id)
        project = Project(
            user_id=user.id,
            workspace_id=ws.id,
            title=(req.title or oembed_title or f"YouTube Video ({yt_id})")[:200],
            description=f"YouTube link analysis project ({canonical_url})",
            folder=req.folder,
            aspect_ratio=req.aspect_ratio,
            thumbnail_url=oembed_thumb,
            duration_seconds=0.0,
            status="ready",
        )
        db.add(project)
        db.flush()

        sv = SourceVideo(
            project_id=project.id,
            user_id=user.id,
            original_filename=f"youtube_{yt_id}",
            storage_path=f"youtube:{yt_id}",
            source_url=canonical_url,
            mime_type="video/youtube-embed",
            file_size_bytes=0,
            upload_status="completed",
        )
        db.add(sv)
        db.add(Notification(
            user_id=user.id,
            title="YouTube Link Added",
            message=f"'{project.title}' is ready for Gemini AI clipping analysis.",
            type="success",
            action_url=f"/clipping?projectId={project.id}",
        ))
        db.commit()
        db.refresh(project)
        return {"project": _serialize_project(db, project)}

    blocked_domains = ("instagram.com", "tiktok.com", "netflix.com", "facebook.com")
    if any(d in host for d in blocked_domains):
        raise HTTPException(
            status_code=400,
            detail="Direct downloading from third-party streaming platforms is not supported here to respect platform restrictions. Please upload your authorized MP4/MOV/MKV/WebM/AVI file directly.",
        )

    ext = Path(parsed.path).suffix.lower() or ".mp4"
    if ext not in ALLOWED_EXTENSIONS:
        ext = ".mp4"

    ws = get_user_workspace(db, user.id)
    project = Project(
        user_id=user.id,
        workspace_id=ws.id,
        title=(req.title or Path(parsed.path).stem or "Imported Video")[:200],
        folder=req.folder,
        aspect_ratio=req.aspect_ratio,
        status="uploading",
    )
    db.add(project)
    db.commit()
    db.refresh(project)

    storage_rel = f"projects/{project.id}/source/{uuid.uuid4().hex}{ext}"
    dest_path = storage_service.resolve_local_path(storage_rel)
    max_bytes = get_user_plan_and_usage(db, user.id)["limits"]["max_upload_size_mb"] * 1024 * 1024

    total = 0
    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=60.0) as client:
            async with client.stream("GET", req.url.strip()) as resp:
                if resp.status_code >= 400:
                    raise HTTPException(status_code=400, detail=f"Remote URL returned HTTP {resp.status_code}.")
                ctype = resp.headers.get("content-type", "video/mp4")
                if not any(ctype.startswith(p) for p in ALLOWED_MIME_PREFIXES):
                    raise HTTPException(status_code=400, detail=f"URL did not return a direct video file (content-type: {ctype}).")
                with dest_path.open("wb") as f:
                    async for chunk in resp.aiter_bytes(1024 * 512):
                        total += len(chunk)
                        if total > max_bytes:
                            raise HTTPException(status_code=413, detail="Remote file exceeds plan upload size limit.")
                        f.write(chunk)
        storage_service.save_file(storage_rel, dest_path, ctype)
        serialized = _ingest_saved_video(db, user, project, Path(parsed.path).name or f"import{ext}", storage_rel, ctype, total, source_url=req.url.strip())
        return {"project": serialized}
    except HTTPException:
        dest_path.unlink(missing_ok=True)
        db.delete(project)
        db.commit()
        raise
    except Exception as exc:
        dest_path.unlink(missing_ok=True)
        db.delete(project)
        db.commit()
        raise HTTPException(status_code=400, detail=f"Failed to import URL: {exc}")


@router.get("/api/media/{relative_path:path}")
def serve_media(
    relative_path: str,
    user: Profile = Depends(get_current_user),
):
    try:
        full_path = storage_service.resolve_local_path(relative_path)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid path.")
    if not full_path.exists() or not full_path.is_file():
        raise HTTPException(status_code=404, detail="Media file not found.")
    media_type = mimetypes.guess_type(str(full_path))[0] or "application/octet-stream"
    return FileResponse(path=full_path, media_type=media_type)
