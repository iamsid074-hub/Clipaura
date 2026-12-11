from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, verify_project_access
from app.db.database import get_db
from app.db.models import Clip, Profile, SourceVideo, Transcript
from app.schemas.api import AssistantRequest
from app.services.ai_service import AIProviderUnavailableError, ai_service

router = APIRouter(prefix="/api/assistant", tags=["AI Content Assistant"])


@router.post("/generate")
def generate_content(req: AssistantRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    context = req.context_text.strip()
    if not context and req.project_id:
        verify_project_access(db, req.project_id, user.id)
        if req.clip_id:
            clip = db.query(Clip).filter(Clip.id == req.clip_id, Clip.project_id == req.project_id).first()
            if clip:
                context = f"Clip Title: {clip.title}\nDescription: {clip.description}\n"
        tr = db.query(Transcript).filter(Transcript.project_id == req.project_id).order_by(Transcript.created_at.desc()).first()
        if tr and tr.full_text:
            context += tr.full_text
        elif not context:
            sv = db.query(SourceVideo).filter(SourceVideo.project_id == req.project_id).first()
            if sv and sv.source_url:
                context = f"YouTube Video URL: {sv.source_url}"

    if not context:
        raise HTTPException(status_code=400, detail="Provide context text or select a project with a transcript.")

    try:
        result = ai_service.generate_content_assistant(
            action=req.action,
            context_text=context,
            platform=req.platform,
            tone=req.tone,
            target_language=req.target_language,
        )
        return {"result": result}
    except AIProviderUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
