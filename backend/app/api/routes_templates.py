from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_workspace, verify_project_access
from app.db.database import get_db
from app.db.models import ClipEdit, Profile, Template
from app.schemas.api import ApplyTemplateRequest, TemplateCreateRequest

router = APIRouter(prefix="/api/templates", tags=["Templates"])


def _serialize_template(t: Template) -> dict:
    return {
        "id": t.id,
        "name": t.name,
        "category": t.category,
        "description": t.description,
        "aspect_ratio": t.aspect_ratio,
        "caption_style_key": t.caption_style_key,
        "animation_style": t.animation_style,
        "preview_image_url": t.preview_image_url,
        "config": t.config,
        "is_system": t.is_system,
        "usage_count": t.usage_count,
    }


@router.get("")
def list_templates(category: str = "all", user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    q = db.query(Template).filter((Template.is_system == True) | (Template.user_id == user.id))  # noqa: E712
    if category and category.lower() != "all":
        q = q.filter(Template.category == category)
    items = q.order_by(Template.is_system.desc(), Template.usage_count.desc()).all()
    return {"templates": [_serialize_template(t) for t in items]}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_template(req: TemplateCreateRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    ws = get_user_workspace(db, user.id)
    tpl = Template(
        user_id=user.id,
        workspace_id=ws.id,
        name=req.name.strip(),
        category=req.category,
        description=req.description,
        aspect_ratio=req.aspect_ratio,
        caption_style_key=req.caption_style_key,
        animation_style=req.animation_style,
        config=req.config,
        is_system=False,
    )
    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    return {"template": _serialize_template(tpl)}


@router.post("/{template_id}/apply")
def apply_template(
    template_id: str,
    req: ApplyTemplateRequest,
    user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tpl = db.query(Template).filter(Template.id == template_id).first()
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found.")
    project = verify_project_access(db, req.project_id, user.id)

    project.applied_template_id = tpl.id
    project.aspect_ratio = tpl.aspect_ratio
    tpl.usage_count += 1

    q = db.query(ClipEdit).filter(ClipEdit.project_id == project.id)
    if req.clip_id:
        q = q.filter(ClipEdit.clip_id == req.clip_id)
    edit = q.order_by(ClipEdit.updated_at.desc()).first()
    cfg = tpl.config or {}

    if edit:
        edl = dict(edit.edl or {})
        edl["aspectRatio"] = tpl.aspect_ratio
        props = dict(edl.get("properties") or {})
        color = dict(props.get("color") or {})
        color.update(cfg.get("color", {}))
        props["color"] = color
        edl["properties"] = props
        edl["templateCaptionStyle"] = tpl.caption_style_key
        edl["templateAnimation"] = tpl.animation_style
        edit.edl = edl

        enh = dict(edit.enhancements or {})
        enh.update(cfg.get("enhancements", {}))
        edit.enhancements = enh

        ref = dict(edit.reframe_config or {})
        ref["aspectRatio"] = tpl.aspect_ratio
        edit.reframe_config = ref
        edit.updated_at = datetime.now(timezone.utc)

    db.commit()
    return {"ok": True, "project_id": project.id, "template": _serialize_template(tpl)}
