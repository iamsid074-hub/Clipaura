import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.database import get_db
from app.db.models import Notification, Profile, Project, Template, Workspace, WorkspaceMember
from app.schemas.api import WorkspaceCreateRequest, WorkspaceInviteRequest

router = APIRouter(prefix="/api/workspaces", tags=["Workspaces"])


@router.get("")
def list_workspaces(user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    memberships = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.user_id == user.id, WorkspaceMember.status == "active")
        .all()
    )
    ws_ids = [m.workspace_id for m in memberships]
    role_by_ws = {m.workspace_id: m.role for m in memberships}
    workspaces = db.query(Workspace).filter(Workspace.id.in_(ws_ids)).all() if ws_ids else []
    result = []
    for w in workspaces:
        members = db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == w.id).all()
        shared_projects = db.query(Project).filter(Project.workspace_id == w.id).count()
        shared_templates = db.query(Template).filter(Template.workspace_id == w.id).count()
        result.append({
            "id": w.id,
            "name": w.name,
            "slug": w.slug,
            "type": w.type,
            "owner_id": w.owner_id,
            "my_role": role_by_ws.get(w.id, "member"),
            "members_count": len(members),
            "projects_count": shared_projects,
            "templates_count": shared_templates,
            "created_at": w.created_at.isoformat() if w.created_at else None,
        })
    return {"workspaces": result}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_team_workspace(req: WorkspaceCreateRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    ws = Workspace(
        owner_id=user.id,
        name=req.name.strip(),
        slug=f"team-{uuid.uuid4().hex[:10]}",
        type="team",
    )
    db.add(ws)
    db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="owner", status="active"))
    db.commit()
    db.refresh(ws)
    return {"workspace": {"id": ws.id, "name": ws.name, "slug": ws.slug, "type": ws.type}}


@router.get("/{workspace_id}/members")
def list_workspace_members(workspace_id: str, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    me = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user.id, WorkspaceMember.status == "active")
        .first()
    )
    if not me:
        raise HTTPException(status_code=403, detail="Not a member of this workspace.")

    members = db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == workspace_id).all()
    items = []
    for m in members:
        prof = db.query(Profile).filter(Profile.id == m.user_id).first() if m.user_id else None
        items.append({
            "id": m.id,
            "user_id": m.user_id,
            "email": prof.email if prof else m.invited_email,
            "full_name": prof.full_name if prof else None,
            "role": m.role,
            "status": m.status,
            "created_at": m.created_at.isoformat() if m.created_at else None,
        })
    recent_projects = db.query(Project).filter(Project.workspace_id == workspace_id).order_by(Project.updated_at.desc()).limit(10).all()
    return {
        "members": items,
        "activity": [
            {"id": p.id, "title": p.title, "status": p.status, "updated_at": p.updated_at.isoformat() if p.updated_at else None}
            for p in recent_projects
        ],
    }


@router.post("/{workspace_id}/invite", status_code=status.HTTP_201_CREATED)
def invite_member(workspace_id: str, req: WorkspaceInviteRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    me = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user.id, WorkspaceMember.status == "active")
        .first()
    )
    if not me or me.role not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Only workspace owners or admins can invite members.")

    email = req.email.lower().strip()
    invited_prof = db.query(Profile).filter(Profile.email == email).first()
    member = WorkspaceMember(
        workspace_id=workspace_id,
        user_id=invited_prof.id if invited_prof else None,
        invited_email=email,
        role=req.role if req.role in ("admin", "editor", "viewer") else "editor",
        status="active" if invited_prof else "pending",
    )
    db.add(member)
    if invited_prof:
        db.add(Notification(
            user_id=invited_prof.id,
            title="Workspace Invitation",
            message=f"You were added to a CLIPFORGE team workspace as {member.role}.",
            type="info",
            action_url="/workspace",
        ))
    db.commit()
    db.refresh(member)
    return {"member": {"id": member.id, "email": email, "role": member.role, "status": member.status}}
