from datetime import datetime, timezone
from typing import Optional, Dict, Any
from fastapi import Depends, HTTPException, Header, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.core.config import get_settings
from app.core.plans import get_plan_limits
from app.core.security import decode_token, extract_bearer_token
from app.db.database import get_db
from app.db.models import Profile, Project, Subscription, UsageRecord, Workspace, WorkspaceMember


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    token_q: Optional[str] = Query(default=None, alias="token"),
    db: Session = Depends(get_db),
) -> Profile:
    token = extract_bearer_token(authorization) or token_q
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")

    payload = decode_token(token)
    user_id = payload.get("sub")
    email = payload.get("email") or f"{user_id}@clipforge.local"
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token missing subject.")

    user = db.query(Profile).filter(Profile.id == user_id).first()
    if not user:
        # Auto-provision local mirror profile when authenticated via external Supabase JWT
        user = Profile(
            id=user_id,
            email=email,
            full_name=payload.get("user_metadata", {}).get("full_name") or email.split("@")[0],
            email_verified=True,
        )
        db.add(user)
        db.flush()
        ws = Workspace(owner_id=user.id, name="Personal Studio", slug=f"personal-{user.id[:8]}", type="personal")
        db.add(ws)
        db.flush()
        db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="owner", status="active"))
        db.add(Subscription(user_id=user.id, workspace_id=ws.id, plan="free", status="active"))
        db.commit()
        db.refresh(user)
    return user


def get_user_workspace(db: Session, user_id: str, workspace_id: Optional[str] = None) -> Workspace:
    if workspace_id:
        member = (
            db.query(WorkspaceMember)
            .filter(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id, WorkspaceMember.status == "active")
            .first()
        )
        if member:
            ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
            if ws:
                return ws
    ws = db.query(Workspace).filter(Workspace.owner_id == user_id).order_by(Workspace.created_at.asc()).first()
    if ws:
        return ws
    ws = Workspace(owner_id=user_id, name="Personal Studio", slug=f"personal-{user_id[:8]}", type="personal")
    db.add(ws)
    db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user_id=user_id, role="owner", status="active"))
    db.commit()
    db.refresh(ws)
    return ws


def verify_project_access(db: Session, project_id: str, user_id: str) -> Project:
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    if project.user_id == user_id:
        return project
    member = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == project.workspace_id, WorkspaceMember.user_id == user_id, WorkspaceMember.status == "active")
        .first()
    )
    if not member:
        raise HTTPException(status_code=403, detail="You do not have access to this project.")
    return project


def get_user_plan_and_usage(db: Session, user_id: str) -> Dict[str, Any]:
    profile = db.query(Profile).filter(Profile.id == user_id).first()
    if profile and (profile.email or "").strip().lower() in get_settings().admin_email_set:
        plan_id = "unlimited"
        sub = None
    else:
        sub = db.query(Subscription).filter(Subscription.user_id == user_id).order_by(Subscription.created_at.desc()).first()
        plan_id = sub.plan if sub else "free"
    limits = get_plan_limits(plan_id)
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    rows = (
        db.query(UsageRecord.metric, func.sum(UsageRecord.quantity))
        .filter(UsageRecord.user_id == user_id, UsageRecord.period_month == month)
        .group_by(UsageRecord.metric)
        .all()
    )
    usage = {metric: float(total or 0.0) for metric, total in rows}
    return {
        "plan": plan_id,
        "status": sub.status if sub else "active",
        "limits": limits,
        "period_month": month,
        "usage": {
            "upload_bytes": usage.get("upload_bytes", 0.0),
            "ai_minutes": usage.get("ai_minutes", 0.0),
            "clip_count": usage.get("clip_count", 0.0),
            "export_count": usage.get("export_count", 0.0),
            "storage_bytes": usage.get("storage_bytes", 0.0),
        },
    }
