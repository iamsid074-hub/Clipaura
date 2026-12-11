from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, verify_project_access
from app.db.database import get_db
from app.db.models import Clip, ClipEdit, Profile, SourceVideo, Transcript, TranscriptSegment
from app.db.storage import storage_service
from app.schemas.api import AutoReframeRequest, SaveEdlRequest
from app.services.ffmpeg_service import ffmpeg_service
from app.services.transcription_service import transcription_service
from app.services.vision_service import vision_service

router = APIRouter(prefix="/api/editor", tags=["Video Editor"])


@router.get("/projects/{project_id}")
def get_editor_state(
    project_id: str,
    clip_id: Optional[str] = Query(default=None),
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).order_by(SourceVideo.created_at.desc()).first()
    clips = db.query(Clip).filter(Clip.project_id == project.id).order_by(Clip.created_at.desc()).all()

    q = db.query(ClipEdit).filter(ClipEdit.project_id == project.id)
    if clip_id:
        q = q.filter(ClipEdit.clip_id == clip_id)
    edit = q.order_by(ClipEdit.updated_at.desc()).first()

    tr = db.query(Transcript).filter(Transcript.project_id == project.id).order_by(Transcript.created_at.desc()).first()
    segments = []
    if tr:
        segs = db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id == tr.id).order_by(TranscriptSegment.segment_index.asc()).all()
        segments = [
            {
                "id": s.id,
                "segment_index": s.segment_index,
                "speaker": s.speaker,
                "start_time": s.start_time,
                "end_time": s.end_time,
                "text": s.text,
                "words": s.words,
                "translated_text": s.translated_text,
            }
            for s in segs
        ]

    is_yt = bool(source and source.mime_type == "video/youtube-embed")
    yt_id = source.storage_path.replace("youtube:", "", 1) if (is_yt and source) else None
    max_clip_end = max([c.end_time for c in clips], default=0.0)
    eff_duration = project.duration_seconds or max_clip_end or 60.0

    return {
        "project": {
            "id": project.id,
            "title": project.title,
            "aspect_ratio": project.aspect_ratio,
            "duration_seconds": eff_duration,
            "source_video_url": None if is_yt else (f"/api/media/{source.storage_path}" if source else None),
            "source_mime_type": source.mime_type if source else None,
            "youtube_video_id": yt_id,
        },
        "clips": [
            {
                "id": c.id,
                "title": c.title,
                "start_time": c.start_time,
                "end_time": c.end_time,
                "duration": c.duration,
                "aspect_ratio": c.aspect_ratio,
                "preview_url": f"/api/media/{c.preview_path}" if c.preview_path else None,
            }
            for c in clips
        ],
        "edit": {
            "id": edit.id,
            "clip_id": edit.clip_id,
            "version": edit.version,
            "edl": edit.edl,
            "enhancements": edit.enhancements,
            "reframe_config": edit.reframe_config,
            "captions_override": edit.captions_override,
        } if edit else None,
        "transcript_segments": segments,
    }


@router.put("/projects/{project_id}")
def save_editor_state(
    project_id: str,
    req: SaveEdlRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    q = db.query(ClipEdit).filter(ClipEdit.project_id == project.id)
    if req.clip_id:
        q = q.filter(ClipEdit.clip_id == req.clip_id)
    else:
        q = q.filter(ClipEdit.clip_id.is_(None))
    edit = q.first()

    if edit:
        edit.version += 1
        edit.edl = req.edl
        edit.enhancements = req.enhancements
        edit.reframe_config = req.reframe_config
        edit.captions_override = req.captions_override
        edit.updated_at = datetime.now(timezone.utc)
    else:
        edit = ClipEdit(
            project_id=project.id,
            clip_id=req.clip_id,
            user_id=user.id,
            edl=req.edl,
            enhancements=req.enhancements,
            reframe_config=req.reframe_config,
            captions_override=req.captions_override,
        )
        db.add(edit)

    if req.reframe_config.get("aspectRatio"):
        project.aspect_ratio = req.reframe_config["aspectRatio"]
    project.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(edit)
    return {
        "edit": {
            "id": edit.id,
            "clip_id": edit.clip_id,
            "version": edit.version,
            "edl": edit.edl,
            "enhancements": edit.enhancements,
            "reframe_config": edit.reframe_config,
            "captions_override": edit.captions_override,
        }
    }


@router.post("/projects/{project_id}/auto-reframe")
def run_auto_reframe(
    project_id: str,
    req: AutoReframeRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).order_by(SourceVideo.created_at.desc()).first()
    if not source:
        raise HTTPException(status_code=400, detail="Source video missing.")
    video_path = storage_service.resolve_local_path(source.storage_path)
    result = vision_service.detect_faces_and_focus(video_path)
    reframe_cfg = {
        "aspectRatio": req.aspect_ratio,
        "focusX": result["focusX"],
        "focusY": result["focusY"],
        "zoom": 1.0,
        "mode": result["method"],
        "keyframes": result.get("keyframes", []),
    }
    return {"reframe": reframe_cfg, "vision": result}


@router.post("/projects/{project_id}/analyze-enhancements")
def analyze_enhancements(
    project_id: str,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).order_by(SourceVideo.created_at.desc()).first()
    if not source:
        raise HTTPException(status_code=400, detail="Source video missing.")
    video_path = storage_service.resolve_local_path(source.storage_path)
    silences = ffmpeg_service.detect_silences(video_path)

    tr = db.query(Transcript).filter(Transcript.project_id == project.id).order_by(Transcript.created_at.desc()).first()
    fillers = []
    if tr:
        segs = db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id == tr.id).all()
        fillers = transcription_service.detect_filler_words([
            {"segment_index": s.segment_index, "start_time": s.start_time, "end_time": s.end_time, "text": s.text}
            for s in segs
        ])

    return {
        "silences": silences,
        "silence_total_seconds": round(sum(s["duration"] for s in silences), 2),
        "filler_words": fillers,
        "filler_count": len(fillers),
    }
