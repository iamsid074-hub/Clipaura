from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_plan_and_usage, verify_project_access
from app.db.database import get_db
from app.db.models import Clip, ClipEdit, DetectedMoment, ProcessingJob, Profile, SourceVideo, Transcript, TranscriptSegment
from app.db.storage import storage_service
from app.schemas.api import AnalyzeVideoRequest, ManualClipRequest
from app.services.ffmpeg_service import ffmpeg_service
from app.services.job_service import enqueue_analysis_job, mark_job_cancelled

router = APIRouter(prefix="/api/clipping", tags=["AI Clipping"])


def _serialize_job(j: ProcessingJob) -> dict:
    return {
        "id": j.id,
        "project_id": j.project_id,
        "job_type": j.job_type,
        "status": j.status,
        "progress": j.progress,
        "current_stage": j.current_stage,
        "error_message": j.error_message,
        "retry_count": j.retry_count,
        "params": j.params,
        "result": j.result,
        "created_at": j.created_at.isoformat() if j.created_at else None,
        "completed_at": j.completed_at.isoformat() if j.completed_at else None,
    }


def _serialize_clip(c: Clip, focus_x: float = 0.5, tags: list | None = None) -> dict:
    return {
        "id": c.id,
        "project_id": c.project_id,
        "moment_id": c.moment_id,
        "title": c.title,
        "description": c.description or "",
        "tags": tags or [],
        "start_time": c.start_time,
        "end_time": c.end_time,
        "duration": c.duration,
        "aspect_ratio": c.aspect_ratio,
        "focus_x": focus_x,
        "preview_url": f"/api/media/{c.preview_path}" if c.preview_path else None,
        "thumbnail_url": f"/api/media/{c.thumbnail_path}" if c.thumbnail_path else None,
        "viral_score": c.viral_score,
        "suggested_platform": c.suggested_platform,
        "caption_style_id": c.caption_style_id,
        "status": c.status,
        "created_at": c.created_at.isoformat() if c.created_at else None,
    }


@router.post("/projects/{project_id}/analyze", status_code=status.HTTP_202_ACCEPTED)
def start_analysis(
    project_id: str,
    req: AnalyzeVideoRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).first()
    if not source:
        raise HTTPException(status_code=400, detail="Upload a video to this project before running AI analysis.")

    plan = get_user_plan_and_usage(db, user.id)
    if plan["usage"]["ai_minutes"] >= plan["limits"]["max_ai_minutes_per_month"]:
        raise HTTPException(
            status_code=402,
            detail=f"Monthly AI processing limit ({plan['limits']['max_ai_minutes_per_month']} min) reached on the {plan['limits']['name']} plan.",
        )

    job = ProcessingJob(
        user_id=user.id,
        project_id=project.id,
        job_type="ai_analyze",
        status="queued",
        progress=0,
        current_stage="queued",
        params=req.model_dump(),
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    enqueue_analysis_job(job.id)
    return {"job": _serialize_job(job)}


@router.post("/projects/{project_id}/transcribe", status_code=status.HTTP_202_ACCEPTED)
def start_transcription(
    project_id: str,
    language: str = "auto",
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).first()
    if not source:
        raise HTTPException(status_code=400, detail="Upload a video first.")

    job = ProcessingJob(
        user_id=user.id,
        project_id=project.id,
        job_type="transcribe",
        status="queued",
        progress=0,
        current_stage="queued",
        params={"language": language, "retranscribe": True},
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    enqueue_analysis_job(job.id)
    return {"job": _serialize_job(job)}


@router.get("/projects/{project_id}/results")
def get_clipping_results(
    project_id: str,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    jobs = db.query(ProcessingJob).filter(ProcessingJob.project_id == project.id).order_by(ProcessingJob.created_at.desc()).limit(10).all()
    moments = db.query(DetectedMoment).filter(DetectedMoment.project_id == project.id).order_by(DetectedMoment.overall_score.desc()).all()
    clips = db.query(Clip).filter(Clip.project_id == project.id).order_by(Clip.created_at.desc()).all()
    edits = db.query(ClipEdit).filter(ClipEdit.project_id == project.id).all()
    focus_by_clip = {e.clip_id: float((e.reframe_config or {}).get("focusX", 0.5)) for e in edits if e.clip_id}
    tags_by_clip = {e.clip_id: list((e.edl or {}).get("tags", [])) for e in edits if e.clip_id}
    moment_tags = {m.id: list((m.score_breakdown or {}).get("tags", [])) for m in moments}
    sv = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).order_by(SourceVideo.created_at.desc()).first()
    return {
        "project": {
            "id": project.id,
            "title": project.title,
            "duration_seconds": project.duration_seconds,
            "aspect_ratio": project.aspect_ratio,
            "source_video": {
                "id": sv.id,
                "original_filename": sv.original_filename,
                "storage_path": sv.storage_path,
                "source_url": sv.source_url,
                "mime_type": sv.mime_type,
                "file_size_bytes": sv.file_size_bytes,
            } if sv else None,
        },
        "jobs": [_serialize_job(j) for j in jobs],
        "moments": [
            {
                "id": m.id,
                "title": m.title,
                "description": m.description,
                "category": m.category,
                "start_time": m.start_time,
                "end_time": m.end_time,
                "duration": m.duration,
                "overall_score": m.overall_score,
                "score_breakdown": m.score_breakdown,
                "reason": m.reason,
                "suggested_platform": m.suggested_platform,
                "hook_suggestion": m.hook_suggestion,
                "is_selected": m.is_selected,
            }
            for m in moments
        ],
        "clips": [
            _serialize_clip(
                c,
                focus_by_clip.get(c.id, 0.5),
                tags_by_clip.get(c.id) or moment_tags.get(c.moment_id, []),
            )
            for c in clips
        ],
    }


@router.get("/jobs/{job_id}")
def get_job_status(job_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id, ProcessingJob.user_id == user.id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return {"job": _serialize_job(job)}


@router.post("/jobs/{job_id}/cancel")
def cancel_job(job_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id, ProcessingJob.user_id == user.id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    mark_job_cancelled(job_id)
    if job.status in ("queued", "running"):
        job.status = "cancelled"
        job.current_stage = "cancelled"
        db.commit()
    return {"job": _serialize_job(job)}


@router.post("/jobs/{job_id}/retry")
def retry_job(job_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id, ProcessingJob.user_id == user.id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    job.retry_count += 1
    job.status = "queued"
    job.progress = 0
    job.current_stage = "queued"
    job.error_message = None
    db.commit()
    enqueue_analysis_job(job.id)
    return {"job": _serialize_job(job)}


@router.post("/projects/{project_id}/manual-clip", status_code=status.HTTP_201_CREATED)
def create_manual_clip(
    project_id: str,
    req: ManualClipRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).order_by(SourceVideo.created_at.desc()).first()
    if not source:
        raise HTTPException(status_code=400, detail="Source video missing.")
    if req.end_time <= req.start_time:
        raise HTTPException(status_code=400, detail="End time must be greater than start time.")

    clip = Clip(
        project_id=project.id,
        user_id=user.id,
        title=req.title.strip(),
        description=req.description,
        start_time=req.start_time,
        end_time=req.end_time,
        duration=round(req.end_time - req.start_time, 2),
        aspect_ratio=req.aspect_ratio,
        status="ready" if source.mime_type == "video/youtube-embed" else "generating",
    )
    db.add(clip)
    db.flush()

    if source.mime_type != "video/youtube-embed":
        video_path = storage_service.resolve_local_path(source.storage_path)
        preview_rel = f"projects/{project.id}/clips/manual_{clip.id}.mp4"
        preview_path = storage_service.resolve_local_path(preview_rel)
        thumb_rel = f"projects/{project.id}/clips/manual_{clip.id}.jpg"
        thumb_path = storage_service.resolve_local_path(thumb_rel)

        ffmpeg_service.cut_clip(video_path, preview_path, req.start_time, req.end_time, aspect_ratio=req.aspect_ratio)
        ffmpeg_service.generate_thumbnail(preview_path, thumb_path, timestamp=min(1.0, clip.duration / 2))

        clip.preview_path = preview_rel
        clip.thumbnail_path = thumb_rel
        clip.status = "ready"
    db.add(ClipEdit(
        project_id=project.id,
        clip_id=clip.id,
        user_id=user.id,
        edl={
            "aspectRatio": req.aspect_ratio,
            "startTime": req.start_time,
            "endTime": req.end_time,
            "tracks": {
                "video": [{"id": "v1", "label": clip.title, "sourceStart": req.start_time, "sourceEnd": req.end_time, "speed": 1.0}],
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
        reframe_config={"aspectRatio": req.aspect_ratio, "focusX": 0.5, "focusY": 0.5, "zoom": 1.0, "mode": "manual"},
        captions_override=[],
    ))
    project.clips_count = db.query(Clip).filter(Clip.project_id == project.id).count()
    db.commit()
    db.refresh(clip)
    return {"clip": _serialize_clip(clip)}


@router.patch("/clips/{clip_id}")
def update_clip_title(
    clip_id: str,
    payload: dict,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    verify_project_access(db, clip.project_id, user.id)
    if "title" in payload:
        new_title = str(payload.get("title", "")).strip()
        if not new_title:
            raise HTTPException(status_code=400, detail="Title cannot be empty.")
        clip.title = new_title[:200]
    if "description" in payload:
        clip.description = str(payload.get("description") or "").strip()[:5000]
    edit_rec = db.query(ClipEdit).filter(ClipEdit.clip_id == clip.id).first()
    if "tags" in payload:
        raw_tags = payload.get("tags") or []
        if isinstance(raw_tags, str):
            raw_tags = [t.strip() for t in raw_tags.split(",")]
        clean_tags = [str(t).strip().lstrip("#") for t in raw_tags if str(t).strip()][:15]
        if edit_rec:
            edl = dict(edit_rec.edl or {})
            edl["tags"] = clean_tags
            edit_rec.edl = edl
    db.commit()
    db.refresh(clip)
    saved_tags = list((edit_rec.edl or {}).get("tags", [])) if edit_rec else []
    return {"clip": _serialize_clip(clip, tags=saved_tags)}


@router.post("/clips/{clip_id}/generate-seo")
def generate_clip_seo_endpoint(
    clip_id: str,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.db.models import TranscriptSegment
    from app.services.ai_service import ai_service

    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    project = verify_project_access(db, clip.project_id, user.id)
    tr = db.query(Transcript).filter(Transcript.project_id == project.id).order_by(Transcript.created_at.desc()).first()
    excerpt = clip.description or clip.title
    if tr:
        segs = (
            db.query(TranscriptSegment)
            .filter(
                TranscriptSegment.transcript_id == tr.id,
                TranscriptSegment.end_time >= clip.start_time,
                TranscriptSegment.start_time <= clip.end_time,
            )
            .order_by(TranscriptSegment.segment_index.asc())
            .all()
        )
        if segs:
            excerpt = " ".join(s.text for s in segs)

    seo = ai_service.generate_clip_seo(
        clip_title=clip.title,
        transcript_excerpt=excerpt,
        video_title=project.title or "",
        language=tr.language if tr else "en",
    )
    clip.title = seo["title"]
    clip.description = seo["description"]
    edit_rec = db.query(ClipEdit).filter(ClipEdit.clip_id == clip.id).first()
    if edit_rec:
        edl = dict(edit_rec.edl or {})
        edl["tags"] = seo["tags"]
        edit_rec.edl = edl
    db.commit()
    db.refresh(clip)
    return {"clip": _serialize_clip(clip, tags=seo["tags"])}


@router.post("/clips/{clip_id}/subtitles")
def apply_clip_subtitles(
    clip_id: str,
    payload: dict,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.db.models import TranscriptSegment

    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    verify_project_access(db, clip.project_id, user.id)
    sv = db.query(SourceVideo).filter(SourceVideo.project_id == clip.project_id).order_by(SourceVideo.created_at.desc()).first()
    if not sv or not sv.storage_path:
        raise HTTPException(status_code=400, detail="Local source video required to render subtitles.")
    src_path = storage_service.resolve_local_path(sv.storage_path)
    if not src_path.exists():
        raise HTTPException(status_code=404, detail="Source video file missing on server.")

    enabled = bool(payload.get("enabled", True))
    style_config = dict(payload.get("style_config") or {})
    if payload.get("use_translated"):
        style_config["useTranslated"] = True

    edit_rec = db.query(ClipEdit).filter(ClipEdit.clip_id == clip.id).first()
    reframe = (edit_rec.reframe_config or {}) if edit_rec else {}
    fx = float(reframe.get("focusX", 0.5))
    fy = float(reframe.get("focusY", 0.42))
    kf = reframe.get("keyframes") or []

    cap_segs: list = []
    if enabled:
        tr = db.query(Transcript).filter(Transcript.project_id == clip.project_id).order_by(Transcript.created_at.desc()).first()
        if not tr:
            raise HTTPException(status_code=400, detail="No transcript found for this video. Run AI analysis first.")
        segs = (
            db.query(TranscriptSegment)
            .filter(
                TranscriptSegment.transcript_id == tr.id,
                TranscriptSegment.end_time >= clip.start_time,
                TranscriptSegment.start_time <= clip.end_time,
            )
            .order_by(TranscriptSegment.segment_index.asc())
            .all()
        )
        cap_segs = [
            {
                "start_time": s.start_time,
                "end_time": s.end_time,
                "text": s.text,
                "translated_text": s.translated_text,
            }
            for s in segs
        ]

    if not clip.preview_path:
        clip.preview_path = f"projects/{clip.project_id}/clips/clip_{clip.id}.mp4"
    out_path = storage_service.resolve_local_path(clip.preview_path)
    ffmpeg_service.cut_clip(
        src_path,
        out_path,
        start_time=clip.start_time,
        end_time=clip.end_time,
        aspect_ratio=clip.aspect_ratio or "9:16",
        focus_x=fx,
        focus_y=fy,
        resolution="1080p",
        keyframes=kf,
        caption_segments=cap_segs if enabled else None,
        caption_style=style_config if enabled else None,
    )
    if edit_rec:
        edl = dict(edit_rec.edl or {})
        edl["subtitleEnabled"] = enabled
        edl["subtitleStyle"] = style_config
        edit_rec.edl = edl
    db.commit()
    db.refresh(clip)
    saved_tags = list((edit_rec.edl or {}).get("tags", [])) if edit_rec else []
    return {"clip": _serialize_clip(clip, focus_x=fx, tags=saved_tags)}


@router.delete("/clips/{clip_id}")
def delete_clip(clip_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    project = verify_project_access(db, clip.project_id, user.id)
    if clip.preview_path:
        storage_service.delete(clip.preview_path)
    if clip.thumbnail_path:
        storage_service.delete(clip.thumbnail_path)
    db.delete(clip)
    db.flush()
    project.clips_count = db.query(Clip).filter(Clip.project_id == project.id).count()
    db.commit()
    return {"ok": True}


@router.post("/clips/{clip_id}/regenerate")
def regenerate_clip(clip_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    clip = db.query(Clip).filter(Clip.id == clip_id).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    project = verify_project_access(db, clip.project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).order_by(SourceVideo.created_at.desc()).first()
    if not source or source.mime_type == "video/youtube-embed":
        raise HTTPException(status_code=400, detail="Regenerating FFmpeg video requires a local/uploaded video file.")

    from app.services.vision_service import vision_service
    video_path = storage_service.resolve_local_path(source.storage_path)
    focus = vision_service.detect_faces_for_range(video_path, start_time=clip.start_time, end_time=clip.end_time)
    preview_rel = clip.preview_path or f"projects/{project.id}/clips/regen_{clip.id}.mp4"
    preview_path = storage_service.resolve_local_path(preview_rel)
    ffmpeg_service.cut_clip(
        video_path,
        preview_path,
        start_time=clip.start_time,
        end_time=clip.end_time,
        aspect_ratio=clip.aspect_ratio,
        focus_x=float(focus.get("focusX", 0.5)),
        focus_y=float(focus.get("focusY", 0.42)),
        resolution="1080p",
        keyframes=focus.get("keyframes", []),
    )
    clip.preview_path = preview_rel
    clip.status = "ready"
    db.commit()
    db.refresh(clip)
    return {"clip": _serialize_clip(clip, float(focus.get("focusX", 0.5)))}


@router.post("/projects/{project_id}/deduplicate")
def deduplicate_clips(project_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    project = verify_project_access(db, project_id, user.id)
    clips = db.query(Clip).filter(Clip.project_id == project.id).order_by(Clip.viral_score.desc(), Clip.created_at.asc()).all()
    kept: list[Clip] = []
    removed = 0
    for c in clips:
        is_dup = False
        for k in kept:
            inter = max(0.0, min(c.end_time, k.end_time) - max(c.start_time, k.start_time))
            min_len = max(1.0, min(c.duration, k.duration))
            if inter / min_len > 0.45:
                is_dup = True
                break
        if is_dup:
            if c.preview_path:
                storage_service.delete(c.preview_path)
            if c.thumbnail_path:
                storage_service.delete(c.thumbnail_path)
            db.delete(c)
            removed += 1
        else:
            kept.append(c)
    db.flush()
    project.clips_count = len(kept)
    db.commit()
    return {"removed": removed, "remaining": len(kept)}
