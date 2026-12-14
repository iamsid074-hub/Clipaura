from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_user_plan_and_usage
from app.core.config import get_settings
from app.core.security import create_access_token, hash_password, verify_password
from app.db.database import get_db
from app.db.models import Profile, Subscription, Workspace, WorkspaceMember
from app.schemas.api import LoginRequest, ProfileUpdateRequest, RegisterRequest, ResetPasswordRequest

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _serialize_user(user: Profile) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "avatar_url": user.avatar_url,
        "role": user.role,
        "email_verified": user.email_verified,
        "preferences": user.preferences,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(req: RegisterRequest, db: Session = Depends(get_db)):
    email = req.email.lower().strip()
    existing = db.query(Profile).filter(Profile.email == email).first()
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = Profile(
        email=email,
        password_hash=hash_password(req.password),
        full_name=(req.full_name or email.split("@")[0]).strip(),
        email_verified=True,
    )
    db.add(user)
    db.flush()

    ws = Workspace(
        owner_id=user.id,
        name="Personal Studio",
        slug=f"personal-{user.id[:8]}",
        type="personal",
    )
    db.add(ws)
    db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="owner", status="active"))
    db.add(Subscription(user_id=user.id, workspace_id=ws.id, plan="free", status="active"))
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.email)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _serialize_user(user),
        "workspace_id": ws.id,
    }


@router.post("/login")
def login(req: LoginRequest, db: Session = Depends(get_db)):
    email = req.email.lower().strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user or not user.password_hash or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    token = create_access_token(user.id, user.email)
    ws = db.query(Workspace).filter(Workspace.owner_id == user.id).first()
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _serialize_user(user),
        "workspace_id": ws.id if ws else None,
    }


@router.post("/logout")
def logout():
    return {"ok": True, "message": "Logged out."}


@router.post("/owner-session")
def owner_session(db: Session = Depends(get_db)):
    settings = get_settings()
    admin_emails = sorted(settings.admin_email_set)
    if not admin_emails:
        raise HTTPException(status_code=403, detail="Owner auto-login is not enabled.")
    email = admin_emails[0]
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user:
        user = Profile(
            email=email,
            password_hash=hash_password(f"owner-{email}-auto"),
            full_name="Sid",
            email_verified=True,
        )
        db.add(user)
        db.flush()
        ws = Workspace(
            owner_id=user.id,
            name="Personal Studio",
            slug=f"personal-{user.id[:8]}",
            type="personal",
        )
        db.add(ws)
        db.flush()
        db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="owner", status="active"))
        db.add(Subscription(user_id=user.id, workspace_id=ws.id, plan="team", status="active"))
        db.commit()
        db.refresh(user)
    else:
        ws = db.query(Workspace).filter(Workspace.owner_id == user.id).first()

    token = create_access_token(user.id, user.email)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _serialize_user(user),
        "workspace_id": ws.id if ws else None,
    }


@router.post("/forgot-password")
def forgot_password(req: ResetPasswordRequest, db: Session = Depends(get_db)):
    settings = get_settings()
    email = req.email.lower().strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if settings.APP_ENV == "development" and req.new_password and user:
        user.password_hash = hash_password(req.new_password)
        db.commit()
        return {"ok": True, "message": "Password updated in local development mode."}
    return {
        "ok": True,
        "message": "If an account exists for that email, password reset instructions are handled via Supabase Auth when configured.",
    }


@router.get("/me")
def get_me(user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    plan_info = get_user_plan_and_usage(db, user.id)
    workspaces = (
        db.query(Workspace)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .filter(WorkspaceMember.user_id == user.id, WorkspaceMember.status == "active")
        .all()
    )
    return {
        "user": _serialize_user(user),
        "plan": plan_info,
        "workspaces": [
            {"id": w.id, "name": w.name, "slug": w.slug, "type": w.type, "owner_id": w.owner_id}
            for w in workspaces
        ],
    }


@router.patch("/profile")
def update_profile(req: ProfileUpdateRequest, user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    if req.full_name is not None:
        user.full_name = req.full_name.strip()
    if req.avatar_url is not None:
        user.avatar_url = req.avatar_url
    if req.preferences is not None:
        merged = dict(user.preferences or {})
        merged.update(req.preferences)
        user.preferences = merged
    user.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    return {"user": _serialize_user(user)}
