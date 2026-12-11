"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Download, Film, Image as ImageIcon, Layers, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { apiRequest, mediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { toast } from "@/components/ui/toast";

const PRESETS: Record<string, { label: string; w: number; h: number }> = {
  youtube_16_9: { label: "YouTube 16:9 (1280×720)", w: 1280, h: 720 },
  shorts_9_16: { label: "Shorts / Reels 9:16 (720×1280)", w: 720, h: 1280 },
  social_1_1: { label: "Social Square 1:1 (1080×1080)", w: 1080, h: 1080 },
};

function ThumbnailStudioInner() {
  const params = useSearchParams();
  const { user } = useAuthStore();
  const [projectIdDraft, setProjectIdDraft] = React.useState(params.get("projectId") || "");
  const [preset, setPreset] = React.useState<string>("youtube_16_9");
  const [frames, setFrames] = React.useState<any[]>([]);
  const [selectedFrameUrl, setSelectedFrameUrl] = React.useState<string | null>(null);
  const [headline, setHeadline] = React.useState("THIS CHANGED EVERYTHING");
  const [subline, setSubline] = React.useState("WATCH BEFORE YOU POST");
  const [textColor, setTextColor] = React.useState("#FFFFFF");
  const [accentColor, setAccentColor] = React.useState("#3B82F6");
  const [bgColor, setBgColor] = React.useState("#0F172A");
  const [fontSize, setFontSize] = React.useState(74);
  const [textX, setTextX] = React.useState(50);
  const [textY, setTextY] = React.useState(52);
  const [sticker, setSticker] = React.useState("🔥 VIRAL");
  const [showShape, setShowShape] = React.useState(true);
  const [brightness, setBrightness] = React.useState(100);
  const [contrast, setContrast] = React.useState(110);
  const [saving, setSaving] = React.useState(false);

  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const loadedImageRef = React.useRef<HTMLImageElement | null>(null);

  const { data: projectsData } = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiRequest<{ projects: any[] }>("/api/projects"),
    enabled: Boolean(user),
  });
  const projects = projectsData?.projects || [];
  const projectId = projectIdDraft || projects[0]?.id || "";

  const { data: savedThumbs, refetch: refetchThumbs } = useQuery({
    queryKey: ["thumbnails", projectId],
    queryFn: () => apiRequest<{ thumbnails: any[] }>(`/api/thumbnails/projects/${projectId}`),
    enabled: Boolean(projectId && user),
  });

  const drawCanvas = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { w, h } = PRESETS[preset];
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Background
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, bgColor);
    grad.addColorStop(1, "#050608");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Selected frame image
    if (loadedImageRef.current) {
      const img = loadedImageRef.current;
      const scale = Math.max(w / img.width, h / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.save();
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.restore();
    }

    // Dark cinematic gradient overlay
    const shade = ctx.createLinearGradient(0, h * 0.2, 0, h);
    shade.addColorStop(0, "rgba(0,0,0,0.15)");
    shade.addColorStop(1, "rgba(0,0,0,0.78)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);

    // Accent bar / shape
    if (showShape) {
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.roundRect(w * 0.06, h * 0.08, 220, 48, 12);
      ctx.fill();
      if (sticker) {
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "800 24px Inter, Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(sticker, w * 0.06 + 110, h * 0.08 + 24);
      }
    }

    // Main Headline
    const cx = (w * textX) / 100;
    const cy = (h * textY) / 100;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${fontSize}px Inter, Arial, sans-serif`;
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(0,0,0,0.9)";
    ctx.strokeText(headline, cx, cy, w * 0.88);
    ctx.fillStyle = textColor;
    ctx.fillText(headline, cx, cy, w * 0.88);

    // Subline
    if (subline.trim()) {
      ctx.font = `700 ${Math.round(fontSize * 0.42)}px Inter, Arial, sans-serif`;
      ctx.fillStyle = accentColor;
      ctx.strokeText(subline, cx, cy + fontSize * 0.9, w * 0.85);
      ctx.fillText(subline, cx, cy + fontSize * 0.9, w * 0.85);
    }
  }, [preset, bgColor, brightness, contrast, showShape, accentColor, sticker, textX, textY, fontSize, headline, textColor, subline]);

  React.useEffect(() => {
    if (!selectedFrameUrl) {
      loadedImageRef.current = null;
      drawCanvas();
      return;
    }
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      loadedImageRef.current = img;
      drawCanvas();
    };
    img.src = mediaUrl(selectedFrameUrl);
  }, [selectedFrameUrl, drawCanvas]);

  React.useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  const extractFrames = async () => {
    if (!projectId) return;
    try {
      const res = await apiRequest<{ frames: any[] }>(
        `/api/thumbnails/projects/${projectId}/extract-frames?count=6`,
        { method: "POST" }
      );
      setFrames(res.frames || []);
      if (res.frames?.[0]) setSelectedFrameUrl(res.frames[0].url);
      toast("Extracted frames from video", "success");
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const exportImage = async (fmt: "png" | "jpg") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const mime = fmt === "jpg" ? "image/jpeg" : "image/png";
    const dataUrl = canvas.toDataURL(mime, 0.92);

    // Trigger immediate local browser download
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `clipforge_thumbnail.${fmt}`;
    a.click();

    if (projectId) {
      setSaving(true);
      try {
        await apiRequest("/api/thumbnails", {
          method: "POST",
          body: JSON.stringify({
            project_id: projectId,
            title: headline.slice(0, 40) || "Thumbnail",
            preset,
            format: fmt,
            canvas_state: { headline, subline, textColor, accentColor, fontSize, textX, textY },
            image_data_url: dataUrl,
          }),
        });
        refetchThumbs();
        toast(`Saved & exported ${fmt.toUpperCase()} thumbnail`, "success");
      } catch (err: any) {
        toast(err.message, "error");
      } finally {
        setSaving(false);
      }
    }
  };

  return (
    <AppShell
      title="Thumbnail Studio"
      breadcrumbs={[{ label: "Studio", href: "/dashboard" }, { label: "Thumbnails" }]}
      actions={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => exportImage("jpg")} disabled={saving}>
            <Download className="w-3.5 h-3.5" /> Export JPG
          </Button>
          <Button size="sm" onClick={() => exportImage("png")} disabled={saving}>
            <Download className="w-3.5 h-3.5" /> Export PNG
          </Button>
        </div>
      }
    >
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-4">
          <Card>
            <CardHeader className="py-3">
              <span className="text-xs font-semibold">Source & Frame Extraction</span>
            </CardHeader>
            <CardContent className="space-y-3">
              <Select value={projectId} onChange={(e) => setProjectIdDraft(e.target.value)}>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </Select>
              <Button size="sm" variant="secondary" className="w-full" onClick={extractFrames} disabled={!projectId}>
                <Film className="w-3.5 h-3.5" /> Extract Video Frames
              </Button>
              {frames.length > 0 && (
                <div className="grid grid-cols-3 gap-1.5">
                  {frames.map((f, idx) => (
                    <button
                      key={idx}
                      onClick={() => setSelectedFrameUrl(f.url)}
                      className={`rounded-lg overflow-hidden border cursor-pointer ${
                        selectedFrameUrl === f.url ? "border-blue-500 ring-2 ring-blue-500/30" : "border-white/10"
                      }`}
                    >
                      <img src={mediaUrl(f.url)} alt={`Frame ${idx}`} className="w-full h-14 object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="py-3">
              <span className="text-xs font-semibold">Design Controls</span>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Preset Size</label>
                <Select value={preset} onChange={(e) => setPreset(e.target.value)}>
                  {Object.entries(PRESETS).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Headline Text</label>
                <Input value={headline} onChange={(e) => setHeadline(e.target.value)} />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Subline</label>
                <Input value={subline} onChange={(e) => setSubline(e.target.value)} />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Badge Sticker</label>
                <Input value={sticker} onChange={(e) => setSticker(e.target.value)} />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)]">Text</label>
                  <input type="color" value={textColor} onChange={(e) => setTextColor(e.target.value)} className="w-full h-8 rounded cursor-pointer" />
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)]">Accent</label>
                  <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="w-full h-8 rounded cursor-pointer" />
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)]">Bg</label>
                  <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="w-full h-8 rounded cursor-pointer" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)]">Font ({fontSize}px)</label>
                  <input type="range" min={28} max={120} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-full accent-blue-500" />
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)]">Y Position ({textY}%)</label>
                  <input type="range" min={15} max={88} value={textY} onChange={(e) => setTextY(Number(e.target.value))} className="w-full accent-blue-500" />
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)]">Brightness ({brightness}%)</label>
                  <input type="range" min={60} max={150} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} className="w-full accent-blue-500" />
                </div>
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)]">Contrast ({contrast}%)</label>
                  <input type="range" min={70} max={170} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} className="w-full accent-blue-500" />
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={showShape} onChange={(e) => setShowShape(e.target.checked)} className="accent-blue-500" />
                Show accent badge shape
              </label>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-8 space-y-4">
          <Card>
            <CardHeader className="py-3 flex flex-row items-center justify-between">
              <span className="text-xs font-semibold flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-blue-400" /> Thumbnail Canvas
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {PRESETS[preset].w} × {PRESETS[preset].h}px
              </span>
            </CardHeader>
            <CardContent className="bg-black/40 flex items-center justify-center p-6">
              <canvas
                ref={canvasRef}
                className="max-w-full max-h-[460px] rounded-xl border border-white/10 shadow-2xl"
              />
            </CardContent>
          </Card>

          {(savedThumbs?.thumbnails || []).length > 0 && (
            <Card>
              <CardHeader className="py-3">
                <span className="text-xs font-semibold">Saved Project Thumbnails</span>
              </CardHeader>
              <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(savedThumbs?.thumbnails || []).map((t: any) => (
                  <div key={t.id} className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
                    <img src={mediaUrl(t.url)} alt={t.title} className="w-full h-24 object-cover" />
                    <div className="p-2 flex items-center justify-between text-[11px]">
                      <span className="truncate">{t.title}</span>
                      <a href={mediaUrl(`/api/thumbnails/${t.id}/download`)} download className="text-blue-400 hover:underline">
                        {t.format.toUpperCase()}
                      </a>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export default function ThumbnailsPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-[#09090b]" />}>
      <ThumbnailStudioInner />
    </React.Suspense>
  );
}
