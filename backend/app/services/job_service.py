from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
import threading

from app.core.config import get_settings
from app.db.database import SessionLocal
from app.db.models import (
    CaptionStyle,
    Clip,
    ClipEdit,
    DetectedMoment,
    ExportJob,
    ExportRecord,
    Notification,
    ProcessingJob,
    Project,
    SourceVideo,
    Transcript,
    TranscriptSegment,
    UsageRecord,
    VideoMetadata,
)
from app.db.storage import storage_service
from app.services.ai_service import AIProviderUnavailableError, ai_service
from app.services.ffmpeg_service import ffmpeg_service
from app.services.transcription_service import TranscriptionUnavailableError, transcription_service
from app.services.vision_service import vision_service


_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="clipforge-worker")
_cancelled_jobs: set[str] = set()
_cancel_lock = threading.Lock()


def mark_job_cancelled(job_id: str) -> None:
    with _cancel_lock:
        _cancelled_jobs.add(job_id)


def is_job_cancelled(job_id: str) -> bool:
    with _cancel_lock:
        return job_id in _cancelled_jobs


def _record_usage(db, user_id: str, workspace_id: Optional[str], metric: str, quantity: float, metadata: Dict[str, Any] = None) -> None:
    period_month = datetime.now(timezone.utc).strftime("%Y-%m")
    db.add(UsageRecord(
        user_id=user_id,
        workspace_id=workspace_id,
        metric=metric,
        quantity=quantity,
        period_month=period_month,
        extra_data=metadata or {},
    ))


def enqueue_analysis_job(job_id: str) -> None:
    settings = get_settings()
    if settings.USE_CELERY:
        try:
            from app.workers.celery_app import celery_run_analysis_job
            celery_run_analysis_job.delay(job_id)
            return
        except Exception:
            pass
    _executor.submit(execute_analysis_job, job_id)


def enqueue_export_job(export_job_id: str) -> None:
    settings = get_settings()
    if settings.USE_CELERY:
        try:
            from app.workers.celery_app import celery_run_export_job
            celery_run_export_job.delay(export_job_id)
            return
        except Exception:
            pass
    _executor.submit(execute_export_job, export_job_id)


def _update_job(db, job: ProcessingJob, status: str, progress: int, stage: str, error: Optional[str] = None, result: Optional[Dict[str, Any]] = None) -> None:
    job.status = status
    job.progress = progress
    job.current_stage = stage
    if error is not None:
        job.error_message = error
    if result is not None:
        job.result = result
    if status in ("completed", "failed", "cancelled"):
        job.completed_at = datetime.now(timezone.utc)
    db.commit()


def execute_analysis_job(job_id: str) -> None:
    db = SessionLocal()
    try:
        job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
        if not job:
            return
        project = db.query(Project).filter(Project.id == job.project_id).first()
        source = db.query(SourceVideo).filter(SourceVideo.project_id == job.project_id).order_by(SourceVideo.created_at.desc()).first()
        if not project or not source:
            _update_job(db, job, "failed", 0, "validation_failed", "Project or source video not found.")
            return

        params = job.params or {}

        # Official YouTube Embed + Gemini Link Analysis branch (no local file download/bypass)
        if source.mime_type == "video/youtube-embed" and source.source_url:
            project.status = "processing"
            db.commit()
            _update_job(db, job, "running", 35, "analyzing_with_ai")
            moments_data = ai_service.analyze_youtube_url_for_moments(
                youtube_url=source.source_url,
                clip_length=params.get("clip_length", "medium"),
                min_score=int(params.get("min_score", 65)),
                category=params.get("category", "all"),
                max_clips=int(params.get("max_clips", 6)),
                language=params.get("language", "en"),
            )
            _update_job(db, job, "running", 80, "generating_preview_clips")
            created_clips: List[str] = []
            aspect_ratio = params.get("aspect_ratio") or project.aspect_ratio or "9:16"
            for m in moments_data:
                moment_rec = DetectedMoment(
                    project_id=project.id,
                    job_id=job.id,
                    title=m["title"],
                    description=m["description"],
                    category=m["category"],
                    start_time=m["start_time"],
                    end_time=m["end_time"],
                    duration=m["duration"],
                    overall_score=m["overall_score"],
                    score_breakdown=m["score_breakdown"],
                    reason=m["reason"],
                    suggested_platform=m["suggested_platform"],
                    hook_suggestion=m.get("hook_suggestion", ""),
                    is_selected=True,
                )
                db.add(moment_rec)
                db.flush()
                clip_rec = Clip(
                    project_id=project.id,
                    moment_id=moment_rec.id,
                    user_id=job.user_id,
                    title=m["title"],
                    description=m["description"],
                    start_time=m["start_time"],
                    end_time=m["end_time"],
                    duration=m["duration"],
                    aspect_ratio=aspect_ratio,
                    preview_path=None,
                    thumbnail_path=None,
                    viral_score=m["overall_score"],
                    suggested_platform=m["suggested_platform"],
                    status="ready",
                )
                db.add(clip_rec)
                db.flush()
                fx = float(m.get("focus_x", 0.5))
                db.add(ClipEdit(
                    project_id=project.id,
                    clip_id=clip_rec.id,
                    user_id=job.user_id,
                    edl={
                        "aspectRatio": aspect_ratio,
                        "startTime": m["start_time"],
                        "endTime": m["end_time"],
                        "tracks": {
                            "video": [{"id": "v1", "label": m["title"], "sourceStart": m["start_time"], "sourceEnd": m["end_time"], "speed": 1.0}],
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
                    reframe_config={"aspectRatio": aspect_ratio, "focusX": fx, "focusY": 0.5, "zoom": 1.0, "mode": "ai_gemini_focus"},
                    captions_override=[],
                ))
                created_clips.append(clip_rec.id)
            project.clips_count = db.query(Clip).filter(Clip.project_id == project.id).count()
            pct = 80 + int(18 * ((idx + 1) / total_moments))
            _update_job(db, job, "running", min(98, pct), "generating_preview_clips")

            project.clips_count = db.query(Clip).filter(Clip.project_id == project.id).count()
            detected_dur = next((m.get("total_duration_seconds") for m in moments_data if m.get("total_duration_seconds")), 0.0)
            if detected_dur and detected_dur > 0:
                project.duration_seconds = float(detected_dur)
            project.status = "ready"
            _record_usage(db, job.user_id, project.workspace_id, "clip_count", len(created_clips), {"project_id": project.id, "mode": "youtube_link_analysis"})
            db.add(Notification(
                user_id=job.user_id,
                title="YouTube Link Analysis Complete",
                message=f"Gemini identified {len(created_clips)} highlight moments for '{project.title}'.",
                type="success",
                action_url=f"/clipping?projectId={project.id}",
            ))
            _update_job(db, job, "completed", 100, "completed", result={"moments_count": len(moments_data), "clip_ids": created_clips, "mode": "youtube_embed"})
            return

        video_path = storage_service.resolve_local_path(source.storage_path)
        if not video_path.exists():
            _update_job(db, job, "failed", 0, "file_missing", "Source video file is missing from storage.")
            return

        project.status = "processing"
        db.commit()

        # Step 1: Extract audio
        if is_job_cancelled(job_id):
            _update_job(db, job, "cancelled", job.progress, "cancelled")
            return
        _update_job(db, job, "running", 15, "extracting_audio")
        audio_rel = f"projects/{project.id}/audio/{source.id}.mp3"
        audio_path = storage_service.resolve_local_path(audio_rel)
        meta = db.query(VideoMetadata).filter(VideoMetadata.source_video_id == source.id).first()
        duration_sec = meta.duration_seconds if meta else project.duration_seconds or 0.0

        if meta and not meta.has_audio:
            _update_job(db, job, "failed", 20, "no_audio_track", "This video has no audio track to transcribe. You can still create manual clips in the Video Editor.")
            project.status = "ready"
            db.commit()
            return

        ffmpeg_service.extract_audio(video_path, audio_path)

        # Step 2: Fast 1-pass direct audio analysis for clipping when no transcript exists yet
        if is_job_cancelled(job_id):
            _update_job(db, job, "cancelled", job.progress, "cancelled")
            return
        _update_job(db, job, "running", 35, "transcribing_speech")
        existing_transcript = db.query(Transcript).filter(Transcript.project_id == project.id).order_by(Transcript.created_at.desc()).first()
        moments_data: List[Dict[str, Any]] = []
        transcript_segments: List[Dict[str, Any]] = []
        used_fast_audio_pass = False

        if (
            job.job_type != "transcribe"
            and not existing_transcript
            and not params.get("retranscribe", False)
            and get_settings().gemini_configured
        ):
            _update_job(db, job, "running", 60, "analyzing_with_ai")
            moments_data = ai_service.analyze_audio_for_moments(
                audio_path=audio_path,
                duration_seconds=duration_sec,
                clip_length=params.get("clip_length", "medium"),
                min_score=int(params.get("min_score", 65)),
                category=params.get("category", "all"),
                max_clips=int(params.get("max_clips", 6)),
                language=params.get("language", "en"),
                video_title=project.title or "",
            )
            used_fast_audio_pass = True

        if not used_fast_audio_pass:
            if existing_transcript and not params.get("retranscribe", False):
                segs = db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id == existing_transcript.id).order_by(TranscriptSegment.segment_index.asc()).all()
                transcript_segments = [
                    {
                        "segment_index": s.segment_index,
                        "speaker": s.speaker,
                        "start_time": s.start_time,
                        "end_time": s.end_time,
                        "text": s.text,
                        "words": s.words,
                    }
                    for s in segs
                ]
            else:
                def _on_tr_progress(done: int, total: int) -> None:
                    if total > 0:
                        pct = 35 + int(19 * (done / total))
                        _update_job(db, job, "running", pct, "transcribing_speech")

                tr_data = transcription_service.transcribe(
                    audio_path,
                    language=params.get("language", "auto"),
                    progress_cb=_on_tr_progress,
                )
                tr = Transcript(
                    project_id=project.id,
                    source_video_id=source.id,
                    language=tr_data["language"],
                    provider=tr_data["provider"],
                    full_text=tr_data["full_text"],
                    word_count=tr_data["word_count"],
                )
                db.add(tr)
                db.flush()
                transcript_segments = tr_data["segments"]
                for s in transcript_segments:
                    db.add(TranscriptSegment(
                        transcript_id=tr.id,
                        segment_index=s["segment_index"],
                        speaker=s.get("speaker", "Speaker 1"),
                        start_time=s["start_time"],
                        end_time=s["end_time"],
                        text=s["text"],
                        words=s.get("words", []),
                    ))
                db.commit()

            if job.job_type == "transcribe":
                _update_job(db, job, "completed", 100, "completed", result={"segments_count": len(transcript_segments)})
                project.status = "ready"
                db.commit()
                return

            # Step 3-6: Analyze transcript with Gemini & score moments
            if is_job_cancelled(job_id):
                _update_job(db, job, "cancelled", job.progress, "cancelled")
                return
            _update_job(db, job, "running", 60, "analyzing_with_ai")
            moments_data = ai_service.analyze_transcript_for_moments(
                segments=transcript_segments,
                duration_seconds=duration_sec,
                clip_length=params.get("clip_length", "medium"),
                min_score=int(params.get("min_score", 65)),
                category=params.get("category", "all"),
                max_clips=int(params.get("max_clips", 6)),
                language=params.get("language", "en"),
                video_title=project.title or "",
            )

        # Step 7-9: Per-clip face tracking + 1080x1920 FFmpeg clip generation & validation
        _update_job(db, job, "running", 80, "generating_preview_clips")
        created_clips: List[str] = []
        aspect_ratio = params.get("aspect_ratio") or project.aspect_ratio or "9:16"
        exp_w, exp_h = ffmpeg_service.resolve_dimensions(aspect_ratio, "720p")
        total_moments = max(1, len(moments_data))
        for idx, m in enumerate(moments_data):
            if is_job_cancelled(job_id):
                _update_job(db, job, "cancelled", job.progress, "cancelled")
                return

            clip_focus = vision_service.detect_faces_for_range(
                video_path, start_time=m["start_time"], end_time=m["end_time"], max_samples=6
            )
            c_fx = float(clip_focus.get("focusX", 0.5))
            c_fy = float(clip_focus.get("focusY", 0.42))
            c_kf = clip_focus.get("keyframes", [])

            moment_rec = DetectedMoment(
                project_id=project.id,
                job_id=job.id,
                title=m["title"],
                description=m["description"],
                category=m["category"],
                start_time=m["start_time"],
                end_time=m["end_time"],
                duration=m["duration"],
                overall_score=m["overall_score"],
                score_breakdown=m["score_breakdown"],
                reason=m["reason"],
                suggested_platform=m["suggested_platform"],
                hook_suggestion=m.get("hook_suggestion", ""),
                is_selected=True,
            )
            db.add(moment_rec)
            db.flush()

            clip_id_preview = f"projects/{project.id}/clips/clip_{moment_rec.id}.mp4"
            clip_out_path = storage_service.resolve_local_path(clip_id_preview)
            burn_subs = bool(params.get("burn_subtitles", False))
            sub_style = params.get("subtitle_style") or {}
            ffmpeg_service.cut_clip(
                video_path,
                clip_out_path,
                start_time=m["start_time"],
                end_time=m["end_time"],
                aspect_ratio=aspect_ratio,
                focus_x=c_fx,
                focus_y=c_fy,
                resolution="720p",
                keyframes=c_kf,
                caption_segments=transcript_segments if burn_subs else None,
                caption_style=sub_style if burn_subs else None,
            )
            ffmpeg_service.validate_rendered_video(
                clip_out_path,
                expected_width=exp_w,
                expected_height=exp_h,
                expected_duration=m["duration"],
                expect_audio=meta.has_audio if meta else False,
            )
            thumb_rel = f"projects/{project.id}/clips/thumb_{moment_rec.id}.jpg"
            thumb_out = storage_service.resolve_local_path(thumb_rel)
            ffmpeg_service.generate_thumbnail(clip_out_path, thumb_out, timestamp=min(1.0, m["duration"] / 2))

            clip_rec = Clip(
                project_id=project.id,
                moment_id=moment_rec.id,
                user_id=job.user_id,
                title=m["title"],
                description=m["description"],
                start_time=m["start_time"],
                end_time=m["end_time"],
                duration=m["duration"],
                aspect_ratio=aspect_ratio,
                preview_path=clip_id_preview,
                thumbnail_path=thumb_rel,
                viral_score=m["overall_score"],
                suggested_platform=m["suggested_platform"],
                status="ready",
            )
            db.add(clip_rec)
            db.flush()
            db.add(ClipEdit(
                project_id=project.id,
                clip_id=clip_rec.id,
                user_id=job.user_id,
                edl={
                    "aspectRatio": aspect_ratio,
                    "startTime": m["start_time"],
                    "endTime": m["end_time"],
                    "tags": m.get("tags", []),
                    "tracks": {
                        "video": [{"id": "v1", "label": m["title"], "sourceStart": m["start_time"], "sourceEnd": m["end_time"], "speed": 1.0}],
                        "audio": [{"id": "a1", "label": "Main Audio", "volume": 1.0}],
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
                reframe_config={
                    "aspectRatio": aspect_ratio,
                    "focusX": c_fx,
                    "focusY": c_fy,
                    "zoom": 1.0,
                    "mode": clip_focus.get("method", "manual"),
                    "keyframes": c_kf,
                },
                captions_override=[],
            ))
            created_clips.append(clip_rec.id)
            project.clips_count = db.query(Clip).filter(Clip.project_id == project.id).count()
            pct = 80 + int(18 * ((idx + 1) / total_moments))
            _update_job(db, job, "running", min(98, pct), "generating_preview_clips")

        project.clips_count = db.query(Clip).filter(Clip.project_id == project.id).count()
        project.status = "ready"
        _record_usage(db, job.user_id, project.workspace_id, "ai_minutes", round(duration_sec / 60.0, 2), {"project_id": project.id})
        _record_usage(db, job.user_id, project.workspace_id, "clip_count", len(created_clips), {"project_id": project.id})
        db.add(Notification(
            user_id=job.user_id,
            title="AI Clipping Complete",
            message=f"Generated {len(created_clips)} clips for '{project.title}'.",
            type="success",
            action_url=f"/clipping?projectId={project.id}",
        ))
        _update_job(db, job, "completed", 100, "completed", result={"moments_count": len(moments_data), "clip_ids": created_clips})
    except (AIProviderUnavailableError, TranscriptionUnavailableError) as exc:
        job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
        if job:
            _update_job(db, job, "failed", job.progress, "integration_unavailable", str(exc))
            proj = db.query(Project).filter(Project.id == job.project_id).first()
            if proj:
                proj.status = "ready"
                db.commit()
    except Exception as exc:
        job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first()
        if job:
            _update_job(db, job, "failed", job.progress, "failed", str(exc))
            proj = db.query(Project).filter(Project.id == job.project_id).first()
            if proj:
                proj.status = "failed"
                db.commit()
    finally:
        db.close()


def execute_export_job(export_job_id: str) -> None:
    db = SessionLocal()
    try:
        ej = db.query(ExportJob).filter(ExportJob.id == export_job_id).first()
        if not ej:
            return
        project = db.query(Project).filter(Project.id == ej.project_id).first()
        source = db.query(SourceVideo).filter(SourceVideo.project_id == ej.project_id).order_by(SourceVideo.created_at.desc()).first()
        if not project or not source:
            ej.status = "failed"
            ej.error_message = "Project or source video missing."
            db.commit()
            return

        video_path = storage_service.resolve_local_path(source.storage_path)
        meta = db.query(VideoMetadata).filter(VideoMetadata.source_video_id == source.id).first()
        has_audio = meta.has_audio if meta else True

        settings = ej.settings or {}
        clip_ids: List[str] = settings.get("clip_ids") or []
        fmt = (settings.get("format") or "mp4").lower()
        if fmt not in ("mp4", "mov"):
            fmt = "mp4"
        resolution = settings.get("resolution") or "1080p"
        fps = int(settings.get("fps") or 30)
        codec = (settings.get("codec") or "h264").lower()

        ej.status = "running"
        ej.progress = 10
        db.commit()

        # Gather caption segments if available
        tr = db.query(Transcript).filter(Transcript.project_id == project.id).order_by(Transcript.created_at.desc()).first()
        caption_segments: List[Dict[str, Any]] = []
        if tr:
            segs = db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id == tr.id).order_by(TranscriptSegment.segment_index.asc()).all()
            caption_segments = [
                {"start_time": s.start_time, "end_time": s.end_time, "text": s.translated_text or s.text}
                for s in segs
            ]

        targets: List[Optional[Clip]] = []
        if clip_ids:
            targets = db.query(Clip).filter(Clip.project_id == project.id, Clip.id.in_(clip_ids)).all()
        if not targets:
            targets = [None]

        rendered_paths: List[Path] = []
        for idx, clip in enumerate(targets):
            if is_job_cancelled(ej.id):
                ej.status = "cancelled"
                db.commit()
                return

            clip_edit = None
            if clip:
                clip_edit = db.query(ClipEdit).filter(ClipEdit.project_id == project.id, ClipEdit.clip_id == clip.id).order_by(ClipEdit.updated_at.desc()).first()
            if not clip_edit:
                clip_edit = db.query(ClipEdit).filter(ClipEdit.project_id == project.id).order_by(ClipEdit.updated_at.desc()).first()

            edl = (clip_edit.edl if clip_edit else {}) or {}
            if clip and not edl.get("tracks"):
                edl = {
                    "aspectRatio": clip.aspect_ratio,
                    "startTime": clip.start_time,
                    "endTime": clip.end_time,
                    "tracks": {"video": [{"sourceStart": clip.start_time, "sourceEnd": clip.end_time, "speed": 1.0}], "text": []},
                    "properties": {},
                }
            elif not edl.get("tracks"):
                dur = meta.duration_seconds if meta else 15.0
                edl = {
                    "aspectRatio": settings.get("aspect_ratio") or project.aspect_ratio or "9:16",
                    "startTime": 0.0,
                    "endTime": dur,
                    "tracks": {"video": [{"sourceStart": 0.0, "sourceEnd": dur, "speed": 1.0}], "text": []},
                    "properties": {},
                }

            enhancements = (clip_edit.enhancements if clip_edit else {}) or {}
            reframe_cfg = (clip_edit.reframe_config if clip_edit else {}) or {}
            video_clips = edl.get("tracks", {}).get("video", [])
            clip_start = float(video_clips[0].get("sourceStart", 0.0)) if video_clips else 0.0
            clip_end = float(video_clips[-1].get("sourceEnd") or 1e9) if video_clips else 1e9
            raw_caps = (clip_edit.captions_override if clip_edit else None) or caption_segments
            cap_override = [
                c for c in raw_caps
                if float(c.get("end_time", 0)) > clip_start and float(c.get("start_time", 0)) < clip_end
            ]

            style_cfg = settings.get("captionStyleConfig") or {}
            if not style_cfg and clip and clip.caption_style_id:
                st = db.query(CaptionStyle).filter(CaptionStyle.id == clip.caption_style_id).first()
                if st:
                    style_cfg = st.config

            title = clip.title if clip else project.title
            safe_name = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in title)[:40] or "export"
            out_rel = f"projects/{project.id}/exports/{ej.id}_{idx}_{safe_name}.{fmt}"
            out_path = storage_service.resolve_local_path(out_rel)

            ffmpeg_service.render_edl(
                source_path=video_path,
                output_path=out_path,
                edl=edl,
                enhancements=enhancements,
                reframe_config=reframe_cfg,
                export_settings=settings,
                caption_segments=cap_override,
                caption_style=style_cfg,
                has_audio=has_audio,
            )
            storage_service.save_file(out_rel, out_path, f"video/{fmt}")

            target_ar = settings.get("aspect_ratio") or reframe_cfg.get("aspectRatio") or project.aspect_ratio or "9:16"
            exp_w, exp_h = ffmpeg_service.resolve_dimensions(target_ar, resolution)
            out_meta = ffmpeg_service.validate_rendered_video(
                out_path,
                expected_width=exp_w,
                expected_height=exp_h,
                expect_audio=has_audio,
            )
            size_bytes = out_path.stat().st_size if out_path.exists() else 0
            rec = ExportRecord(
                export_job_id=ej.id,
                user_id=ej.user_id,
                project_id=project.id,
                clip_id=clip.id if clip else None,
                title=title,
                format=fmt,
                resolution=resolution,
                fps=fps,
                codec=codec,
                aspect_ratio=settings.get("aspect_ratio") or reframe_cfg.get("aspectRatio") or project.aspect_ratio,
                file_path=out_rel,
                file_size_bytes=size_bytes,
                duration_seconds=out_meta.get("duration_seconds", 0.0),
            )
            db.add(rec)
            rendered_paths.append(out_path)
            ej.progress = int(15 + (80 * (idx + 1) / len(targets)))
            db.commit()

        if len(rendered_paths) > 1 or ej.is_batch:
            zip_rel = f"projects/{project.id}/exports/{ej.id}_batch.zip"
            zip_path = storage_service.resolve_local_path(zip_rel)
            ffmpeg_service.create_zip_archive(rendered_paths, zip_path)
            ej.zip_path = zip_rel

        _record_usage(db, ej.user_id, project.workspace_id, "export_count", len(rendered_paths), {"export_job_id": ej.id})
        db.add(Notification(
            user_id=ej.user_id,
            title="Export Ready",
            message=f"{len(rendered_paths)} exported video(s) ready to download for '{project.title}'.",
            type="success",
            action_url=f"/editor?projectId={project.id}",
        ))
        ej.status = "completed"
        ej.progress = 100
        ej.completed_at = datetime.now(timezone.utc)
        db.commit()
    except Exception as exc:
        ej = db.query(ExportJob).filter(ExportJob.id == export_job_id).first()
        if ej:
            ej.status = "failed"
            ej.error_message = str(exc)
            ej.completed_at = datetime.now(timezone.utc)
            db.commit()
    finally:
        db.close()
