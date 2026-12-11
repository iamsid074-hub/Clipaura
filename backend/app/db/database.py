from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Generator
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker, Session

from app.core.config import get_settings
from app.db.models import Base, CaptionStyle, Template

settings = get_settings()

db_url = settings.LOCAL_DATABASE_URL
if db_url.startswith("sqlite:///"):
    rel = db_url.replace("sqlite:///", "", 1)
    if not Path(rel).is_absolute():
        backend_root = Path(__file__).resolve().parents[2]
        db_url = f"sqlite:///{(backend_root / rel).as_posix()}"

connect_args = {"check_same_thread": False} if db_url.startswith("sqlite") else {}
engine = create_engine(db_url, connect_args=connect_args, future=True)

if db_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


SYSTEM_CAPTION_STYLES = [
    {
        "id": "11111111-1111-1111-1111-111111111101",
        "name": "Bold Creator",
        "preset_key": "bold_creator",
        "config": {
            "fontFamily": "Inter", "fontSize": 42, "fontWeight": 800,
            "textColor": "#FFFFFF", "highlightColor": "#3B82F6",
            "backgroundColor": "rgba(0,0,0,0.0)", "strokeColor": "#000000",
            "strokeWidth": 4, "shadowColor": "rgba(0,0,0,0.85)",
            "position": "bottom", "lineSpacing": 1.15, "animation": "pop",
            "wordByWord": True, "uppercase": True,
        },
    },
    {
        "id": "11111111-1111-1111-1111-111111111102",
        "name": "Minimal White",
        "preset_key": "minimal_white",
        "config": {
            "fontFamily": "Inter", "fontSize": 32, "fontWeight": 500,
            "textColor": "#F8FAFC", "highlightColor": "#93C5FD",
            "backgroundColor": "rgba(15,23,42,0.55)", "strokeColor": "#000000",
            "strokeWidth": 0, "shadowColor": "rgba(0,0,0,0.4)",
            "position": "bottom", "lineSpacing": 1.25, "animation": "fade",
            "wordByWord": False, "uppercase": False,
        },
    },
    {
        "id": "11111111-1111-1111-1111-111111111103",
        "name": "Karaoke",
        "preset_key": "karaoke",
        "config": {
            "fontFamily": "Montserrat", "fontSize": 40, "fontWeight": 800,
            "textColor": "#E2E8F0", "highlightColor": "#FACC15",
            "backgroundColor": "rgba(0,0,0,0.45)", "strokeColor": "#000000",
            "strokeWidth": 3, "shadowColor": "rgba(0,0,0,0.8)",
            "position": "center", "lineSpacing": 1.2, "animation": "karaoke",
            "wordByWord": True, "uppercase": False,
        },
    },
    {
        "id": "11111111-1111-1111-1111-111111111104",
        "name": "Neon",
        "preset_key": "neon",
        "config": {
            "fontFamily": "Space Grotesk", "fontSize": 40, "fontWeight": 700,
            "textColor": "#E0F2FE", "highlightColor": "#38BDF8",
            "backgroundColor": "rgba(2,6,23,0.4)", "strokeColor": "#0284C7",
            "strokeWidth": 2, "shadowColor": "rgba(56,189,248,0.8)",
            "position": "bottom", "lineSpacing": 1.2, "animation": "glow",
            "wordByWord": True, "uppercase": True,
        },
    },
    {
        "id": "11111111-1111-1111-1111-111111111105",
        "name": "Podcast Pro",
        "preset_key": "podcast_pro",
        "config": {
            "fontFamily": "Plus Jakarta Sans", "fontSize": 36, "fontWeight": 700,
            "textColor": "#FFFFFF", "highlightColor": "#60A5FA",
            "backgroundColor": "rgba(10,10,12,0.72)", "strokeColor": "#000000",
            "strokeWidth": 2, "shadowColor": "rgba(0,0,0,0.7)",
            "position": "bottom", "lineSpacing": 1.2, "animation": "slide_up",
            "wordByWord": True, "uppercase": False,
        },
    },
    {
        "id": "11111111-1111-1111-1111-111111111106",
        "name": "Gaming",
        "preset_key": "gaming",
        "config": {
            "fontFamily": "Rubik", "fontSize": 44, "fontWeight": 900,
            "textColor": "#FFFFFF", "highlightColor": "#22C55E",
            "backgroundColor": "rgba(0,0,0,0.0)", "strokeColor": "#052E16",
            "strokeWidth": 5, "shadowColor": "rgba(0,0,0,0.95)",
            "position": "top", "lineSpacing": 1.1, "animation": "bounce",
            "wordByWord": True, "uppercase": True,
        },
    },
    {
        "id": "11111111-1111-1111-1111-111111111107",
        "name": "Cinematic",
        "preset_key": "cinematic",
        "config": {
            "fontFamily": "Georgia", "fontSize": 30, "fontWeight": 400,
            "textColor": "#F1F5F9", "highlightColor": "#E2E8F0",
            "backgroundColor": "rgba(0,0,0,0.0)", "strokeColor": "#000000",
            "strokeWidth": 1, "shadowColor": "rgba(0,0,0,0.9)",
            "position": "bottom", "lineSpacing": 1.35, "animation": "fade",
            "wordByWord": False, "uppercase": False,
        },
    },
    {
        "id": "11111111-1111-1111-1111-111111111108",
        "name": "Educational",
        "preset_key": "educational",
        "config": {
            "fontFamily": "Inter", "fontSize": 34, "fontWeight": 600,
            "textColor": "#FFFFFF", "highlightColor": "#38BDF8",
            "backgroundColor": "rgba(15,23,42,0.85)", "strokeColor": "#0F172A",
            "strokeWidth": 1, "shadowColor": "rgba(0,0,0,0.5)",
            "position": "bottom", "lineSpacing": 1.25, "animation": "slide_up",
            "wordByWord": False, "uppercase": False,
        },
    },
]

SYSTEM_TEMPLATES = [
    {
        "id": "22222222-2222-2222-2222-222222222201",
        "name": "Studio Podcast Vertical",
        "category": "Podcast",
        "description": "Clean active-speaker framing with Podcast Pro captions and subtle audio normalization.",
        "aspect_ratio": "9:16",
        "caption_style_key": "podcast_pro",
        "animation_style": "slide_up",
        "config": {"aspectRatio": "9:16", "captionStyle": "podcast_pro", "enhancements": {"audioNormalize": True, "noiseReduction": True, "voiceEnhance": True}, "color": {"contrast": 1.05, "saturation": 1.05}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222202",
        "name": "High-Energy Stream Highlight",
        "category": "Gaming",
        "description": "Punchy contrast, green word-by-word captions, top-third placement.",
        "aspect_ratio": "9:16",
        "caption_style_key": "gaming",
        "animation_style": "bounce",
        "config": {"aspectRatio": "9:16", "captionStyle": "gaming", "enhancements": {"audioNormalize": True}, "color": {"contrast": 1.1, "saturation": 1.15}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222203",
        "name": "Clean Explainer Reel",
        "category": "Educational",
        "description": "Readable pill-backed captions with voice clarity enhancement.",
        "aspect_ratio": "9:16",
        "caption_style_key": "educational",
        "animation_style": "slide_up",
        "config": {"aspectRatio": "9:16", "captionStyle": "educational", "enhancements": {"voiceEnhance": True, "silenceTrim": True}, "color": {"brightness": 0.02, "contrast": 1.04}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222204",
        "name": "Keynote Motivation Cut",
        "category": "Motivation",
        "description": "Dramatic contrast with bold uppercase pop captions.",
        "aspect_ratio": "9:16",
        "caption_style_key": "bold_creator",
        "animation_style": "pop",
        "config": {"aspectRatio": "9:16", "captionStyle": "bold_creator", "enhancements": {"audioNormalize": True}, "color": {"contrast": 1.12, "saturation": 0.95}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222205",
        "name": "LinkedIn Executive Insight",
        "category": "Business",
        "description": "Square 1:1 framing tailored for LinkedIn feeds with minimal white captions.",
        "aspect_ratio": "1:1",
        "caption_style_key": "minimal_white",
        "animation_style": "fade",
        "config": {"aspectRatio": "1:1", "captionStyle": "minimal_white", "enhancements": {"noiseReduction": True, "voiceEnhance": True}, "color": {"contrast": 1.03}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222206",
        "name": "Two-Shot Interview Cut",
        "category": "Interview",
        "description": "4:5 portrait framing ideal for Instagram & LinkedIn interview clips.",
        "aspect_ratio": "4:5",
        "caption_style_key": "podcast_pro",
        "animation_style": "slide_up",
        "config": {"aspectRatio": "4:5", "captionStyle": "podcast_pro", "enhancements": {"audioNormalize": True}, "color": {"contrast": 1.04}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222207",
        "name": "Reaction Split Punch",
        "category": "Reaction",
        "description": "Fast-paced karaoke captions with high-visibility yellow highlights.",
        "aspect_ratio": "9:16",
        "caption_style_key": "karaoke",
        "animation_style": "karaoke",
        "config": {"aspectRatio": "9:16", "captionStyle": "karaoke", "enhancements": {"audioNormalize": True}, "color": {"saturation": 1.1}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222208",
        "name": "Gym & Coaching Short",
        "category": "Fitness",
        "description": "Crisp bold typography and energetic color boost.",
        "aspect_ratio": "9:16",
        "caption_style_key": "bold_creator",
        "animation_style": "pop",
        "config": {"aspectRatio": "9:16", "captionStyle": "bold_creator", "enhancements": {"audioNormalize": True, "brightnessBoost": True}, "color": {"contrast": 1.08, "saturation": 1.12}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222209",
        "name": "Widescreen Film Trailer",
        "category": "Cinematic",
        "description": "16:9 widescreen feel with serif cinematic subtitles.",
        "aspect_ratio": "16:9",
        "caption_style_key": "cinematic",
        "animation_style": "fade",
        "config": {"aspectRatio": "16:9", "captionStyle": "cinematic", "enhancements": {"stabilize": False}, "color": {"contrast": 1.08, "saturation": 0.92}},
    },
    {
        "id": "22222222-2222-2222-2222-222222222210",
        "name": "Breaking Briefing Clip",
        "category": "News",
        "description": "High-contrast neon accent captions for rapid commentary clips.",
        "aspect_ratio": "9:16",
        "caption_style_key": "neon",
        "animation_style": "glow",
        "config": {"aspectRatio": "9:16", "captionStyle": "neon", "enhancements": {"voiceEnhance": True, "audioNormalize": True}, "color": {"contrast": 1.06}},
    },
]


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        for style in SYSTEM_CAPTION_STYLES:
            existing = db.query(CaptionStyle).filter(CaptionStyle.id == style["id"]).first()
            if not existing:
                db.add(
                    CaptionStyle(
                        id=style["id"],
                        name=style["name"],
                        preset_key=style["preset_key"],
                        is_system=True,
                        config=style["config"],
                    )
                )
        for tpl in SYSTEM_TEMPLATES:
            existing = db.query(Template).filter(Template.id == tpl["id"]).first()
            if not existing:
                db.add(
                    Template(
                        id=tpl["id"],
                        name=tpl["name"],
                        category=tpl["category"],
                        description=tpl["description"],
                        aspect_ratio=tpl["aspect_ratio"],
                        caption_style_key=tpl["caption_style_key"],
                        animation_style=tpl["animation_style"],
                        is_system=True,
                        config=tpl["config"],
                    )
                )
        db.commit()
    finally:
        db.close()
