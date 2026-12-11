# CLIPFORGE — AI-Powered Video Clipping & Editing Platform

**Tagline:** *One Long Video. Endless Viral Moments.*

CLIPFORGE is a full-stack AI video clipping, auto-reframing, captioning, and non-destructive multi-track editing platform.

## Architecture

- **Frontend (`/frontend`):** Next.js App Router, TypeScript, Tailwind CSS, Framer Motion, Lucide Icons, Zustand, TanStack Query, HTML5 Video & Canvas Studios.
- **Backend (`/backend`):** Python FastAPI REST API, Celery + Redis asynchronous task workers (with local thread-pool worker fallback), FFmpeg/FFprobe processing, Gemini AI (`google-genai`), Whisper transcription abstraction, and OpenCV vision/face detection.
- **Database & Auth (`/supabase`):** 21 normalized PostgreSQL tables, RLS policies, auth onboarding triggers, storage bucket policies, and system presets/templates. Automatically runs against local SQLite + local filesystem storage in development when Supabase keys are not yet configured.

## Pages Included (14 Routes)

1. `/` — Marketing Landing Page with interactive product studio preview
2. `/auth` — Registration, Login, Google OAuth (via Supabase), Forgot/Reset Password
3. `/dashboard` — Overview metrics, recent projects, processing activity, recent exports, folders, grid/list toggle
4. `/projects` — Project library with search, status/folder filters, favorites, and quick studio links
5. `/clipping` — AI Clipping Studio (9-stage pipeline, Gemini 8-criteria scoring, manual FFmpeg timestamp clipping, preview, batch selection)
6. `/editor` — Non-destructive multi-track Video Editor (split, trim, merge, duplicate, reorder, undo/redo, color grading, audio fade/volume, text overlays, Auto Reframe, AI Enhancements)
7. `/captions` — Caption & Subtitle Studio (8 presets, custom style builder, word/sentence editing, Hindi/English/Hinglish & Gemini translation, SRT/VTT import & export)
8. `/templates` — Template Library across 10 categories with real project application & custom template saving
9. `/thumbnails` — Thumbnail Studio with FFmpeg frame extraction, HTML5 Canvas editor, and PNG/JPG export
10. `/analytics` — Date-filtered studio analytics, daily activity chart, template usage, storage consumption, export history
11. `/workspace` — Personal & Team workspaces, member invitations, roles, shared activity
12. `/settings` — Profile preferences, Dark/Light theme, social OAuth status, live backend integration diagnostics
13. `/billing` — Subscription plans (FREE, CREATOR, PRO, TEAM), real backend usage tracking & plan limits, Stripe config status
14. `/help` — Creator workflow guide & environment setup checklist

## Security Notes

- **Never expose `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `STRIPE_SECRET_KEY` in `frontend/.env.local`.**
- Only `NEXT_PUBLIC_*` keys are read by the Next.js frontend. All AI, FFmpeg, storage, and plan-limit enforcement execute server-side in FastAPI.

## Setup & Running Locally

### 1. Environment Variables
Copy `.env.example` to `backend/.env` and `frontend/.env.local` (set `NEXT_PUBLIC_API_URL=http://localhost:8000`).

### 2. Apply Supabase Migrations (Optional for Production Cloud DB)
Run the SQL files in order inside your Supabase SQL Editor:
1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_rls_and_triggers.sql`
3. `supabase/migrations/003_seed_templates_and_captions.sql`

### 3. Run Backend (FastAPI)
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

### 4. Run Frontend (Next.js)
```powershell
cd frontend
npm run dev
```

### 5. Run Full Stack with Docker + Redis + Celery
```powershell
docker compose up --build
```

## Verification Tests
Run the backend end-to-end FFmpeg + API integration suite:
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```
