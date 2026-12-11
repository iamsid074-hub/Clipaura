import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    BigInteger,
    String,
    Text,
    JSON,
)
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def gen_uuid() -> str:
    return str(uuid.uuid4())


class Profile(Base):
    __tablename__ = "profiles"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=True)
    full_name = Column(String(255), nullable=True)
    avatar_url = Column(Text, nullable=True)
    role = Column(String(64), nullable=False, default="creator")
    email_verified = Column(Boolean, nullable=False, default=True)
    preferences = Column(JSON, nullable=False, default=lambda: {"theme": "dark", "default_aspect_ratio": "9:16"})
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Workspace(Base):
    __tablename__ = "workspaces"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    owner_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    slug = Column(String(255), unique=True, nullable=False)
    type = Column(String(32), nullable=False, default="personal")
    settings = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class WorkspaceMember(Base):
    __tablename__ = "workspace_members"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    workspace_id = Column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=True, index=True)
    invited_email = Column(String(255), nullable=True)
    role = Column(String(32), nullable=False, default="editor")
    status = Column(String(32), nullable=False, default="active")
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Project(Base):
    __tablename__ = "projects"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace_id = Column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, default="")
    folder = Column(String(128), nullable=False, default="All Projects")
    status = Column(String(32), nullable=False, default="draft")
    is_favorite = Column(Boolean, nullable=False, default=False)
    aspect_ratio = Column(String(16), nullable=False, default="9:16")
    thumbnail_url = Column(Text, nullable=True)
    duration_seconds = Column(Float, nullable=False, default=0.0)
    clips_count = Column(Integer, nullable=False, default=0)
    applied_template_id = Column(String(64), nullable=True)
    permissions = Column(JSON, nullable=False, default=lambda: {"visibility": "workspace"})
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class SourceVideo(Base):
    __tablename__ = "source_videos"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename = Column(String(512), nullable=False)
    storage_path = Column(Text, nullable=False)
    storage_bucket = Column(String(128), nullable=False, default="clipforge-media")
    source_url = Column(Text, nullable=True)
    mime_type = Column(String(128), nullable=False, default="video/mp4")
    file_size_bytes = Column(BigInteger, nullable=False, default=0)
    checksum = Column(String(128), nullable=True)
    upload_status = Column(String(32), nullable=False, default="completed")
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class VideoMetadata(Base):
    __tablename__ = "video_metadata"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    source_video_id = Column(String(64), ForeignKey("source_videos.id", ondelete="CASCADE"), unique=True, nullable=False)
    duration_seconds = Column(Float, nullable=False, default=0.0)
    width = Column(Integer, nullable=False, default=0)
    height = Column(Integer, nullable=False, default=0)
    fps = Column(Float, nullable=False, default=0.0)
    video_codec = Column(String(64), nullable=True)
    audio_codec = Column(String(64), nullable=True)
    bitrate = Column(BigInteger, nullable=False, default=0)
    has_audio = Column(Boolean, nullable=False, default=True)
    sample_rate = Column(Integer, nullable=False, default=44100)
    channels = Column(Integer, nullable=False, default=2)
    raw_probe = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class ProcessingJob(Base):
    __tablename__ = "processing_jobs"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    job_type = Column(String(32), nullable=False)
    status = Column(String(32), nullable=False, default="queued", index=True)
    progress = Column(Integer, nullable=False, default=0)
    current_stage = Column(String(128), nullable=False, default="queued")
    error_message = Column(Text, nullable=True)
    retry_count = Column(Integer, nullable=False, default=0)
    max_retries = Column(Integer, nullable=False, default=3)
    params = Column(JSON, nullable=False, default=dict)
    result = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Transcript(Base):
    __tablename__ = "transcripts"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    source_video_id = Column(String(64), ForeignKey("source_videos.id", ondelete="CASCADE"), nullable=False)
    language = Column(String(32), nullable=False, default="en")
    provider = Column(String(64), nullable=False, default="whisper")
    full_text = Column(Text, nullable=False, default="")
    word_count = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class TranscriptSegment(Base):
    __tablename__ = "transcript_segments"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    transcript_id = Column(String(64), ForeignKey("transcripts.id", ondelete="CASCADE"), nullable=False, index=True)
    segment_index = Column(Integer, nullable=False)
    speaker = Column(String(64), nullable=False, default="Speaker 1")
    start_time = Column(Float, nullable=False)
    end_time = Column(Float, nullable=False)
    text = Column(Text, nullable=False)
    words = Column(JSON, nullable=False, default=list)
    translated_text = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class DetectedMoment(Base):
    __tablename__ = "detected_moments"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    job_id = Column(String(64), ForeignKey("processing_jobs.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False, default="")
    category = Column(String(64), nullable=False, default="podcast_highlights")
    start_time = Column(Float, nullable=False)
    end_time = Column(Float, nullable=False)
    duration = Column(Float, nullable=False)
    overall_score = Column(Integer, nullable=False, default=0)
    score_breakdown = Column(JSON, nullable=False, default=dict)
    reason = Column(Text, nullable=False, default="")
    suggested_platform = Column(String(64), nullable=False, default="YouTube Shorts")
    hook_suggestion = Column(Text, default="")
    is_selected = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class CaptionStyle(Base):
    __tablename__ = "caption_styles"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=True)
    workspace_id = Column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=True)
    name = Column(String(128), nullable=False)
    preset_key = Column(String(64), nullable=True)
    is_system = Column(Boolean, nullable=False, default=False)
    config = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Clip(Base):
    __tablename__ = "clips"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    moment_id = Column(String(64), ForeignKey("detected_moments.id", ondelete="SET NULL"), nullable=True)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, default="")
    start_time = Column(Float, nullable=False, default=0.0)
    end_time = Column(Float, nullable=False, default=0.0)
    duration = Column(Float, nullable=False, default=0.0)
    aspect_ratio = Column(String(16), nullable=False, default="9:16")
    preview_path = Column(Text, nullable=True)
    thumbnail_path = Column(Text, nullable=True)
    viral_score = Column(Integer, nullable=False, default=0)
    suggested_platform = Column(String(64), default="YouTube Shorts")
    caption_style_id = Column(String(64), ForeignKey("caption_styles.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(32), nullable=False, default="ready")
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class ClipEdit(Base):
    __tablename__ = "clip_edits"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    clip_id = Column(String(64), ForeignKey("clips.id", ondelete="CASCADE"), nullable=True, index=True)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    version = Column(Integer, nullable=False, default=1)
    edl = Column(JSON, nullable=False, default=dict)
    enhancements = Column(JSON, nullable=False, default=dict)
    reframe_config = Column(JSON, nullable=False, default=dict)
    captions_override = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Template(Base):
    __tablename__ = "templates"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=True)
    workspace_id = Column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=True)
    name = Column(String(128), nullable=False)
    category = Column(String(64), nullable=False)
    description = Column(Text, default="")
    aspect_ratio = Column(String(16), nullable=False, default="9:16")
    caption_style_key = Column(String(64), nullable=False, default="bold_creator")
    animation_style = Column(String(64), nullable=False, default="pop")
    preview_image_url = Column(Text, nullable=True)
    config = Column(JSON, nullable=False, default=dict)
    is_system = Column(Boolean, nullable=False, default=False)
    usage_count = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class ExportJob(Base):
    __tablename__ = "export_jobs"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(32), nullable=False, default="queued")
    progress = Column(Integer, nullable=False, default=0)
    settings = Column(JSON, nullable=False, default=dict)
    is_batch = Column(Boolean, nullable=False, default=False)
    zip_path = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class ExportRecord(Base):
    __tablename__ = "exports"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    export_job_id = Column(String(64), ForeignKey("export_jobs.id", ondelete="SET NULL"), nullable=True)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    clip_id = Column(String(64), ForeignKey("clips.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False)
    format = Column(String(16), nullable=False, default="mp4")
    resolution = Column(String(16), nullable=False, default="1080p")
    fps = Column(Integer, nullable=False, default=30)
    codec = Column(String(16), nullable=False, default="h264")
    aspect_ratio = Column(String(16), nullable=False, default="9:16")
    file_path = Column(Text, nullable=False)
    file_size_bytes = Column(BigInteger, nullable=False, default=0)
    duration_seconds = Column(Float, nullable=False, default=0.0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class ThumbnailRecord(Base):
    __tablename__ = "thumbnails"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False, default="Untitled Thumbnail")
    preset = Column(String(64), nullable=False, default="youtube_16_9")
    format = Column(String(16), nullable=False, default="png")
    canvas_state = Column(JSON, nullable=False, default=dict)
    file_path = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Subscription(Base):
    __tablename__ = "subscriptions"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace_id = Column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=True)
    plan = Column(String(32), nullable=False, default="free")
    status = Column(String(32), nullable=False, default="active")
    stripe_customer_id = Column(String(128), nullable=True)
    stripe_subscription_id = Column(String(128), nullable=True)
    current_period_start = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    current_period_end = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class UsageRecord(Base):
    __tablename__ = "usage_records"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace_id = Column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=True)
    metric = Column(String(64), nullable=False, index=True)
    quantity = Column(Float, nullable=False, default=0.0)
    period_month = Column(String(16), nullable=False, index=True)
    extra_data = Column("metadata", JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class ConnectedAccount(Base):
    __tablename__ = "connected_accounts"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace_id = Column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=True)
    platform = Column(String(32), nullable=False)
    account_name = Column(String(255), nullable=True)
    account_handle = Column(String(255), nullable=True)
    status = Column(String(32), nullable=False, default="disconnected")
    scopes = Column(JSON, nullable=False, default=list)
    extra_data = Column("metadata", JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(String(64), primary_key=True, default=gen_uuid)
    user_id = Column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    type = Column(String(32), nullable=False, default="info")
    is_read = Column(Boolean, nullable=False, default=False)
    action_url = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
