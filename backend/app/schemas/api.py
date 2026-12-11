from typing import Any, Dict, List, Optional
from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    full_name: Optional[str] = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    new_password: Optional[str] = Field(default=None, min_length=6)


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    avatar_url: Optional[str] = None
    preferences: Optional[Dict[str, Any]] = None


class ProjectCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    folder: str = "All Projects"
    aspect_ratio: str = "9:16"
    workspace_id: Optional[str] = None


class ProjectUpdateRequest(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    folder: Optional[str] = None
    is_favorite: Optional[bool] = None
    aspect_ratio: Optional[str] = None
    status: Optional[str] = None


class UrlImportRequest(BaseModel):
    url: str
    title: Optional[str] = None
    folder: str = "All Projects"
    aspect_ratio: str = "9:16"
    authorized_confirmed: bool = False


class AnalyzeVideoRequest(BaseModel):
    clip_length: str = "medium"
    min_score: int = Field(default=0, ge=0, le=100)
    category: str = "all"
    max_clips: int = Field(default=6, ge=1, le=20)
    language: str = "auto"
    aspect_ratio: str = "9:16"
    retranscribe: bool = False
    mode: str = "automatic"
    burn_subtitles: bool = False
    subtitle_style: Dict[str, Any] = Field(default_factory=dict)


class ManualClipRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    start_time: float = Field(ge=0.0)
    end_time: float = Field(gt=0.0)
    aspect_ratio: str = "9:16"
    description: str = ""


class SaveEdlRequest(BaseModel):
    clip_id: Optional[str] = None
    edl: Dict[str, Any] = Field(default_factory=dict)
    enhancements: Dict[str, Any] = Field(default_factory=dict)
    reframe_config: Dict[str, Any] = Field(default_factory=dict)
    captions_override: List[Dict[str, Any]] = Field(default_factory=list)


class AutoReframeRequest(BaseModel):
    aspect_ratio: str = "9:16"
    clip_id: Optional[str] = None


class CaptionStyleCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    config: Dict[str, Any]


class TranscriptSegmentUpdateRequest(BaseModel):
    segments: List[Dict[str, Any]]


class TranslateTranscriptRequest(BaseModel):
    target_language: str = Field(min_length=2, max_length=40)


class ImportSubtitlesRequest(BaseModel):
    content: str
    language: str = "en"


class TemplateCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category: str
    description: str = ""
    aspect_ratio: str = "9:16"
    caption_style_key: str = "bold_creator"
    animation_style: str = "pop"
    config: Dict[str, Any] = Field(default_factory=dict)


class ApplyTemplateRequest(BaseModel):
    project_id: str
    clip_id: Optional[str] = None


class ThumbnailSaveRequest(BaseModel):
    project_id: str
    title: str = "Thumbnail"
    preset: str = "youtube_16_9"
    format: str = "png"
    canvas_state: Dict[str, Any] = Field(default_factory=dict)
    image_data_url: str


class AssistantRequest(BaseModel):
    action: str = "full_kit"
    project_id: Optional[str] = None
    clip_id: Optional[str] = None
    context_text: str = ""
    platform: str = "YouTube Shorts"
    tone: str = "engaging"
    target_language: str = "en"


class ExportRequest(BaseModel):
    project_id: str
    clip_ids: List[str] = Field(default_factory=list)
    format: str = "mp4"
    resolution: str = "1080p"
    fps: int = 30
    codec: str = "h264"
    aspect_ratio: str = "9:16"
    bitrate: Optional[str] = None
    watermark: bool = False
    burnCaptions: bool = True
    captionStyleConfig: Optional[Dict[str, Any]] = None


class WorkspaceCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class WorkspaceInviteRequest(BaseModel):
    email: EmailStr
    role: str = "editor"


class SocialConnectRequest(BaseModel):
    platform: str
    account_name: Optional[str] = None
    account_handle: Optional[str] = None
