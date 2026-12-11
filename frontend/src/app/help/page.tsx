"use client";

import * as React from "react";
import { HelpCircle, Keyboard, Terminal, Video } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

export default function HelpCenterPage() {
  return (
    <AppShell
      title="Help Center"
      breadcrumbs={[{ label: "Workspace" }, { label: "Help Center" }]}
    >
      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader className="py-3.5">
            <span className="text-xs font-semibold flex items-center gap-2">
              <Video className="w-4 h-4 text-blue-400" /> End-to-End Creator Workflow
            </span>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-[var(--text-secondary)] leading-relaxed">
            <p><strong className="text-[var(--text-primary)]">1. Upload Video:</strong> Drag and drop MP4, MOV, MKV, WebM, or AVI files. CLIPFORGE probes resolution, FPS, audio streams, and generates a thumbnail via FFmpeg.</p>
            <p><strong className="text-[var(--text-primary)]">2. AI Clipping Studio:</strong> Choose duration, minimum score, category, and language. Gemini analyzes the timestamped transcript and generates candidate clips with FFmpeg.</p>
            <p><strong className="text-[var(--text-primary)]">3. Video Editor:</strong> Trim, split at playhead, reorder clips, adjust color & audio, apply Auto Reframing (9:16, 16:9, 1:1, 4:5), and add text overlays.</p>
            <p><strong className="text-[var(--text-primary)]">4. Caption & Thumbnail Studios:</strong> Customize word-by-word styles, import/export SRT & VTT, and render custom PNG/JPG thumbnails from extracted video frames.</p>
            <p><strong className="text-[var(--text-primary)]">5. Export:</strong> Render real downloadable MP4/MOV clips or batch ZIP archives.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="py-3.5">
            <span className="text-xs font-semibold flex items-center gap-2">
              <Terminal className="w-4 h-4 text-blue-400" /> Environment & API Key Setup
            </span>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-[var(--text-secondary)]">
            <p>Never place secret keys in <code className="text-blue-300">frontend/.env.local</code>. Configure backend secrets in <code className="text-blue-300">backend/.env</code>:</p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li><code className="text-[var(--text-primary)]">GEMINI_API_KEY</code> — Enables AI viral moment detection, Gemini Audio transcription, translation, and Content Assistant.</li>
              <li><code className="text-[var(--text-primary)]">SUPABASE_URL</code>, <code className="text-[var(--text-primary)]">SUPABASE_ANON_KEY</code>, <code className="text-[var(--text-primary)]">SUPABASE_SERVICE_ROLE_KEY</code> — Connects production PostgreSQL, Auth, and Storage.</li>
              <li><code className="text-[var(--text-primary)]">STRIPE_SECRET_KEY</code> — Enables real paid subscription checkout sessions.</li>
              <li><code className="text-[var(--text-primary)]">USE_CELERY=true</code> + <code className="text-[var(--text-primary)]">REDIS_URL</code> — Offloads FFmpeg & AI jobs to Celery workers.</li>
            </ul>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="py-3.5">
            <span className="text-xs font-semibold flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-blue-400" /> Studio Tips & Troubleshooting
            </span>
          </CardHeader>
          <CardContent className="grid sm:grid-cols-3 gap-4 text-xs text-[var(--text-secondary)]">
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
              <p className="font-semibold text-[var(--text-primary)] mb-1">Missing GEMINI_API_KEY?</p>
              <p>Manual Timestamp Clipping, Multi-track Video Editing, SRT/VTT Captions, Thumbnail Studio, and FFmpeg Exports all continue working offline without an AI key.</p>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
              <p className="font-semibold text-[var(--text-primary)] mb-1">Check System Health</p>
              <p>Visit Settings → System & AI Integration Status to verify FFmpeg, Gemini, Whisper, OpenCV, and Supabase connectivity at any time.</p>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
              <p className="font-semibold text-[var(--text-primary)] mb-1">Platform Limits</p>
              <p>Free plan includes 5 uploads/month, 30 AI minutes, 10 exports/month, and 1 GB storage. Check Billing & Plan for real-time usage.</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
