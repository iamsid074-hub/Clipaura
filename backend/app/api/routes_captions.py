from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, verify_project_access
from app.db.database import get_db
from app.db.models import CaptionStyle, Profile, SourceVideo, Transcript, TranscriptSegment
from app.schemas.api import (
    CaptionStyleCreateRequest,
    ImportSubtitlesRequest,
    TranscriptSegmentUpdateRequest,
    TranslateTranscriptRequest,
)
from app.services.ai_service import AIProviderUnavailableError, ai_service
from app.services.transcription_service import transcription_service

router = APIRouter(prefix="/api/captions", tags=["Captions & Subtitles"])


@router.get("/styles")
def list_caption_styles(user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    styles = (
        db.query(CaptionStyle)
        .filter((CaptionStyle.is_system == True) | (CaptionStyle.user_id == user.id))  # noqa: E712
        .order_by(CaptionStyle.is_system.desc(), CaptionStyle.created_at.asc())
        .all()
    )
    return {
        "styles": [
            {
                "id": s.id,
                "name": s.name,
                "preset_key": s.preset_key,
                "is_system": s.is_system,
                "config": s.config,
            }
            for s in styles
        ]
    }


@router.post("/styles", status_code=status.HTTP_201_CREATED)
def create_caption_style(req: CaptionStyleCreateRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    st = CaptionStyle(
        user_id=user.id,
        name=req.name.strip(),
        preset_key=None,
        is_system=False,
        config=req.config,
    )
    db.add(st)
    db.commit()
    db.refresh(st)
    return {"style": {"id": st.id, "name": st.name, "preset_key": st.preset_key, "is_system": st.is_system, "config": st.config}}


@router.get("/projects/{project_id}/transcript")
def get_project_transcript(project_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    verify_project_access(db, project_id, user.id)
    tr = db.query(Transcript).filter(Transcript.project_id == project_id).order_by(Transcript.created_at.desc()).first()
    if not tr:
        return {"transcript": None, "segments": []}
    segs = db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id == tr.id).order_by(TranscriptSegment.segment_index.asc()).all()
    return {
        "transcript": {
            "id": tr.id,
            "language": tr.language,
            "provider": tr.provider,
            "full_text": tr.full_text,
            "word_count": tr.word_count,
        },
        "segments": [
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
        ],
    }


@router.put("/projects/{project_id}/transcript")
def update_project_transcript(
    project_id: str,
    req: TranscriptSegmentUpdateRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).first()
    if not source:
        raise HTTPException(status_code=400, detail="Source video missing.")
    tr = db.query(Transcript).filter(Transcript.project_id == project_id).order_by(Transcript.created_at.desc()).first()
    if not tr:
        tr = Transcript(project_id=project.id, source_video_id=source.id, language="en", provider="manual", full_text="", word_count=0)
        db.add(tr)
        db.flush()

    db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id == tr.id).delete()
    full_parts = []
    for idx, seg in enumerate(req.segments):
        s_t = float(seg.get("start_time", 0.0))
        e_t = max(s_t + 0.2, float(seg.get("end_time", s_t + 2.0)))
        txt = str(seg.get("text", "")).strip()
        full_parts.append(txt)
        words = seg.get("words") or transcription_service.interpolate_word_timestamps(txt, s_t, e_t)
        db.add(TranscriptSegment(
            transcript_id=tr.id,
            segment_index=idx,
            speaker=seg.get("speaker", "Speaker 1"),
            start_time=s_t,
            end_time=e_t,
            text=txt,
            words=words,
            translated_text=seg.get("translated_text"),
        ))
    tr.full_text = " ".join(full_parts).strip()
    tr.word_count = len(tr.full_text.split())
    db.commit()
    return {"ok": True, "word_count": tr.word_count}


@router.post("/projects/{project_id}/translate")
def translate_project_transcript(
    project_id: str,
    req: TranslateTranscriptRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verify_project_access(db, project_id, user.id)
    tr = db.query(Transcript).filter(Transcript.project_id == project_id).order_by(Transcript.created_at.desc()).first()
    if not tr:
        raise HTTPException(status_code=404, detail="No transcript found to translate.")
    segs = db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id == tr.id).order_by(TranscriptSegment.segment_index.asc()).all()
    payload = [{"segment_index": s.segment_index, "text": s.text} for s in segs]
    try:
        translated = ai_service.translate_segments(payload, req.target_language)
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    by_idx = {t["segment_index"]: t.get("translated_text") for t in translated}
    for s in segs:
        s.translated_text = by_idx.get(s.segment_index)
    db.commit()
    return {"ok": True, "target_language": req.target_language}


@router.post("/projects/{project_id}/import")
def import_subtitles(
    project_id: str,
    req: ImportSubtitlesRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = verify_project_access(db, project_id, user.id)
    source = db.query(SourceVideo).filter(SourceVideo.project_id == project.id).first()
    if not source:
        raise HTTPException(status_code=400, detail="Source video missing.")
    parsed = transcription_service.parse_srt_or_vtt(req.content)
    if not parsed:
        raise HTTPException(status_code=400, detail="Could not parse any valid SRT or VTT subtitle cues.")

    tr = Transcript(
        project_id=project.id,
        source_video_id=source.id,
        language=req.language,
        provider="imported_subtitles",
        full_text=" ".join(s["text"] for s in parsed),
        word_count=sum(len(s["text"].split()) for s in parsed),
    )
    db.add(tr)
    db.flush()
    for s in parsed:
        db.add(TranscriptSegment(
            transcript_id=tr.id,
            segment_index=s["segment_index"],
            speaker=s["speaker"],
            start_time=s["start_time"],
            end_time=s["end_time"],
            text=s["text"],
            words=s["words"],
        ))
    db.commit()
    return {"ok": True, "segments_imported": len(parsed)}


@router.get("/projects/{project_id}/export/{fmt}")
def export_subtitles(
    project_id: str,
    fmt: str,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verify_project_access(db, project_id, user.id)
    tr = db.query(Transcript).filter(Transcript.project_id == project_id).order_by(Transcript.created_at.desc()).first()
    if not tr:
        raise HTTPException(status_code=404, detail="No transcript found.")
    segs = db.query(TranscriptSegment).filter(TranscriptSegment.transcript_id == tr.id).order_by(TranscriptSegment.segment_index.asc()).all()
    seg_dicts = [{"start_time": s.start_time, "end_time": s.end_time, "text": s.translated_text or s.text} for s in segs]
    if fmt.lower() == "vtt":
        body = transcription_service.export_vtt(seg_dicts)
        return Response(content=body, media_type="text/vtt", headers={"Content-Disposition": f'attachment; filename="captions_{project_id}.vtt"'})
    body = transcription_service.export_srt(seg_dicts)
    return Response(content=body, media_type="application/x-subrip", headers={"Content-Disposition": f'attachment; filename="captions_{project_id}.srt"'})
