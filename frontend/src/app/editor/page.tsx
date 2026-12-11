"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Captions,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  Film,
  FlipHorizontal,
  FlipVertical,
  Layers,
  Maximize2,
  Merge,
  Music,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCw,
  Save,
  Scissors,
  Sliders,
  Sparkles,
  StepBack,
  StepForward,
  Trash2,
  Type,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { ExportModal } from "@/components/export/export-modal";
import { AIAssistantModal } from "@/components/assistant/ai-assistant-drawer";
import { apiRequest, mediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { useEditorStore } from "@/store/editor-store";
import { YouTubePlayer, type YouTubePlayerHandle } from "@/components/player/youtube-player";
import { formatTimestampPrecise } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

type LeftTab = "media" | "audio" | "text" | "captions" | "templates" | "effects" | "transitions" | "elements";
type RightTab = "properties" | "reframe" | "enhance";

const ASPECT_CLASSES: Record<string, string> = {
  "9:16": "aspect-[9/16] max-h-[420px]",
  "16:9": "aspect-video w-full max-w-[640px]",
  "1:1": "aspect-square max-h-[380px]",
  "4:5": "aspect-[4/5] max-h-[400px]",
  "4:3": "aspect-[4/3] max-h-[390px]",
};

function VideoEditorInner() {
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();

  const [projectIdDraft, setProjectIdDraft] = React.useState(params.get("projectId") || "");
  const [clipId, setClipId] = React.useState(params.get("clipId") || "");

  const [leftTab, setLeftTab] = React.useState<LeftTab>("media");
  const [rightTab, setRightTab] = React.useState<RightTab>("properties");
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState(1);
  const [previewRes, setPreviewRes] = React.useState("1080p");
  const [beforeAfterRaw, setBeforeAfterRaw] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [assistantOpen, setAssistantOpen] = React.useState(false);
  const [newOverlayText, setNewOverlayText] = React.useState("");
  const [enhanceAnalysis, setEnhanceAnalysis] = React.useState<any>(null);
  const [reframeNote, setReframeNote] = React.useState<string | null>(null);
  const [ytRealDuration, setYtRealDuration] = React.useState<number>(0);

  const videoRef = React.useRef<HTMLVideoElement>(null);
  const ytPlayerRef = React.useRef<YouTubePlayerHandle>(null);
  const previewContainerRef = React.useRef<HTMLDivElement>(null);

  const {
    doc,
    reframe,
    enhancements,
    past,
    future,
    selectedClipId,
    playhead,
    zoomLevel,
    dirty,
    loadState,
    updateDoc,
    updateReframe,
    updateEnhancements,
    setPlayhead,
    setZoomLevel,
    setSelectedClipId,
    splitAtPlayhead,
    duplicateClip,
    deleteClip,
    moveClip,
    mergeAdjacent,
    undo,
    redo,
    markSaved,
  } = useEditorStore();

  const { data: projectsData } = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiRequest<{ projects: any[] }>("/api/projects"),
    enabled: Boolean(user),
  });
  const projects = projectsData?.projects || [];
  const projectId = projectIdDraft || projects[0]?.id || "";

  const { data: editorData, refetch: refetchEditor } = useQuery({
    queryKey: ["editor-state", projectId, clipId],
    queryFn: () => {
      const qs = clipId ? `?clip_id=${clipId}` : "";
      return apiRequest<any>(`/api/editor/projects/${projectId}${qs}`);
    },
    enabled: Boolean(projectId && user),
  });

  const { data: templatesData } = useQuery({
    queryKey: ["templates"],
    queryFn: () => apiRequest<{ templates: any[] }>("/api/templates"),
    enabled: Boolean(user),
  });

  React.useEffect(() => {
    if (!editorData) return;
    if (editorData.edit) {
      loadState(editorData.edit.edl, editorData.edit.reframe_config, editorData.edit.enhancements);
    } else if (editorData.project) {
      const matchedClip = clipId
        ? (editorData.clips || []).find((c: { id: string }) => c.id === clipId)
        : null;
      const startT = matchedClip ? matchedClip.start_time : 0;
      const endT = matchedClip ? matchedClip.end_time : editorData.project.duration_seconds || 30;
      loadState({
        aspectRatio: matchedClip?.aspect_ratio || editorData.project.aspect_ratio || "9:16",
        tracks: {
          video: [
            {
              id: "v1",
              label: matchedClip?.title || editorData.project.title,
              sourceStart: startT,
              sourceEnd: endT,
              speed: 1,
            },
          ],
          audio: [{ id: "a1", label: "Source Audio", volume: 1 }],
          text: [],
          captions: [],
        },
      });
    }
  }, [editorData, clipId, loadState]);

  const totalDuration = Math.max(
    1,
    ytRealDuration ||
      editorData?.project?.duration_seconds ||
      doc.tracks.video.reduce((acc, c) => Math.max(acc, c.sourceEnd), 10)
  );

  const selectedTrackClip =
    doc.tracks.video.find((c) => c.id === selectedClipId) || doc.tracks.video[0];

  const activeCaption = (editorData?.transcript_segments || []).find(
    (s: any) => playhead >= s.start_time && playhead <= s.end_time
  );

  const activeOverlays = doc.tracks.text.filter(
    (t) => playhead >= t.start && playhead <= t.end
  );

  const togglePlay = () => {
    if (editorData?.project?.youtube_video_id && ytPlayerRef.current) {
      if (playing) {
        ytPlayerRef.current.pause();
      } else {
        ytPlayerRef.current.setPlaybackRate(speed);
        ytPlayerRef.current.play();
      }
      return;
    }
    const v = videoRef.current;
    if (!v || !v.currentSrc) return;
    if (v.paused) {
      v.playbackRate = speed;
      v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(totalDuration, t));
    setPlayhead(clamped);
    if (editorData?.project?.youtube_video_id && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(clamped);
    }
    if (videoRef.current) videoRef.current.currentTime = clamped;
  };

  const saveEdl = async () => {
    if (!projectId) return;
    setSaving(true);
    try {
      await apiRequest(`/api/editor/projects/${projectId}`, {
        method: "PUT",
        body: JSON.stringify({
          clip_id: clipId || null,
          edl: doc,
          enhancements,
          reframe_config: reframe,
          captions_override: [],
        }),
      });
      markSaved();
      toast("Project edits saved to database", "success");
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const runAutoReframe = async () => {
    if (!projectId) return;
    try {
      const res = await apiRequest<{ reframe: any; vision: any }>(
        `/api/editor/projects/${projectId}/auto-reframe`,
        {
          method: "POST",
          body: JSON.stringify({ aspect_ratio: reframe.aspectRatio, clip_id: clipId || null }),
        }
      );
      updateReframe(res.reframe);
      setReframeNote(res.vision?.message || "Reframe applied");
      toast(res.vision?.available ? "AI Auto-Reframe applied" : "Manual crop focus ready", "info");
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const runEnhancementScan = async () => {
    if (!projectId) return;
    try {
      const res = await apiRequest(`/api/editor/projects/${projectId}/analyze-enhancements`, {
        method: "POST",
      });
      setEnhanceAnalysis(res);
      toast("Audio & silence scan complete", "success");
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const color = doc.properties.color;
  const videoFilterCss = beforeAfterRaw
    ? "none"
    : `brightness(${1 + (color.brightness || 0) + (enhancements.brightnessBoost ? 0.08 : 0) + (color.exposure || 0) * 0.25}) contrast(${
        (color.contrast || 1) + (enhancements.colorCorrection ? 0.06 : 0)
      }) saturate(${(color.saturation || 1) + (enhancements.colorCorrection ? 0.08 : 0)}) blur(${
        doc.properties.blur || 0
      }px)`;

  const videoTransformCss = `scale(${reframe.zoom || 1}) rotate(${doc.properties.rotation || 0}deg) scaleX(${
    doc.properties.flipH ? -1 : 1
  }) scaleY(${doc.properties.flipV ? -1 : 1})`;

  const LEFT_TABS: Array<{ key: LeftTab; label: string; icon: any }> = [
    { key: "media", label: "Media", icon: Film },
    { key: "audio", label: "Audio", icon: Music },
    { key: "text", label: "Text", icon: Type },
    { key: "captions", label: "Captions", icon: Captions },
    { key: "templates", label: "Templates", icon: Layers },
    { key: "effects", label: "Effects", icon: Sparkles },
    { key: "transitions", label: "Transitions", icon: Sliders },
    { key: "elements", label: "Elements", icon: Plus },
  ];

  return (
    <AppShell
      title="Video Editor"
      fullBleed
      breadcrumbs={[{ label: "Studio", href: "/dashboard" }, { label: "Editor" }]}
      actions={
        <div className="flex items-center gap-2">
          <Select
            value={projectId}
            onChange={(e) => {
              setProjectIdDraft(e.target.value);
              setClipId("");
            }}
            className="w-44 h-8 text-xs hidden sm:block"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </Select>
          <Button size="sm" variant="ghost" onClick={undo} disabled={!past.length} title="Undo">
            <Undo2 className="w-3.5 h-3.5" />
          </Button>
          <Button size="sm" variant="ghost" onClick={redo} disabled={!future.length} title="Redo">
            <Redo2 className="w-3.5 h-3.5" />
          </Button>
          <Button size="sm" variant="secondary" onClick={saveEdl} disabled={saving || !projectId}>
            <Save className="w-3.5 h-3.5" /> {saving ? "Saving..." : dirty ? "Save*" : "Saved"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAssistantOpen(true)} disabled={!projectId}>
            <Wand2 className="w-3.5 h-3.5" />
          </Button>
          <Button
            size="sm"
            onClick={async () => {
              if (dirty) await saveEdl();
              setExportOpen(true);
            }}
            disabled={!projectId}
          >
            <Download className="w-3.5 h-3.5" /> Export
          </Button>
        </div>
      }
    >
      <div className="flex flex-col min-h-[calc(100vh-3.5rem)]">
        {/* Top 3-Column Studio Area */}
        <div className="flex-1 grid lg:grid-cols-12 border-b border-[var(--border-subtle)]">
          {/* LEFT SIDEBAR */}
          <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex flex-col">
            <div className="grid grid-cols-4 gap-1 p-2 border-b border-[var(--border-subtle)]">
              {LEFT_TABS.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.key}
                    onClick={() => setLeftTab(t.key)}
                    className={`py-2 px-1 rounded-lg flex flex-col items-center gap-1 text-[10px] font-medium cursor-pointer transition-colors ${
                      leftTab === t.key
                        ? "bg-blue-500/15 text-blue-400"
                        : "text-[var(--text-secondary)] hover:bg-white/5"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="p-3.5 flex-1 overflow-y-auto space-y-3 text-xs">
              {leftTab === "media" && (
                <div className="space-y-2.5">
                  <p className="font-semibold text-[var(--text-secondary)]">Project Clips</p>
                  <button
                    onClick={() => setClipId("")}
                    className={`w-full p-2.5 rounded-xl border text-left cursor-pointer ${
                      !clipId ? "bg-blue-500/15 border-blue-500/35" : "bg-[var(--bg-surface)] border-[var(--border-subtle)]"
                    }`}
                  >
                    <p className="font-medium truncate">Full Source Video</p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      {formatTimestampPrecise(editorData?.project?.duration_seconds || 0)}
                    </p>
                  </button>
                  {(editorData?.clips || []).map((c: any) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        setClipId(c.id);
                        setPlayhead(c.start_time || 0);
                        ytPlayerRef.current?.seekTo(c.start_time || 0);
                      }}
                      className={`w-full p-2.5 rounded-xl border text-left cursor-pointer ${
                        clipId === c.id ? "bg-blue-500/15 border-blue-500/35" : "bg-[var(--bg-surface)] border-[var(--border-subtle)]"
                      }`}
                    >
                      <p className="font-medium truncate">{c.title}</p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        {formatTimestampPrecise(c.start_time)} – {formatTimestampPrecise(c.end_time)} • {c.aspect_ratio}
                      </p>
                    </button>
                  ))}
                </div>
              )}

              {leftTab === "text" && (
                <div className="space-y-3">
                  <p className="font-semibold text-[var(--text-secondary)]">Add Text Overlay</p>
                  <Input
                    placeholder="Hook or callout text..."
                    value={newOverlayText}
                    onChange={(e) => setNewOverlayText(e.target.value)}
                  />
                  <Button
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      if (!newOverlayText.trim()) return;
                      updateDoc((d) => {
                        d.tracks.text.push({
                          id: `txt_${Date.now()}`,
                          text: newOverlayText.trim(),
                          start: Number(playhead.toFixed(1)),
                          end: Number((playhead + 4).toFixed(1)),
                          x: 0.5,
                          y: 0.2,
                          fontSize: 44,
                          color: "#FFFFFF",
                        });
                        return d;
                      });
                      setNewOverlayText("");
                      toast("Text overlay added at playhead", "success");
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add at Playhead
                  </Button>
                  <div className="space-y-2 pt-2">
                    {doc.tracks.text.map((txt) => (
                      <div key={txt.id} className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{txt.text}</p>
                          <p className="text-[10px] text-[var(--text-muted)]">
                            {txt.start}s – {txt.end}s
                          </p>
                        </div>
                        <button
                          onClick={() =>
                            updateDoc((d) => {
                              d.tracks.text = d.tracks.text.filter((x) => x.id !== txt.id);
                              return d;
                            })
                          }
                          className="text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {leftTab === "audio" && (
                <div className="space-y-3">
                  <p className="font-semibold text-[var(--text-secondary)]">Audio Track Controls</p>
                  <div>
                    <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                      Master Volume ({Math.round((doc.properties.audio.volume || 1) * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.05}
                      value={doc.properties.audio.volume}
                      onChange={(e) =>
                        updateDoc((d) => {
                          d.properties.audio.volume = Number(e.target.value);
                          return d;
                        })
                      }
                      className="w-full accent-blue-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Fade In (s)</label>
                      <Input
                        type="number"
                        step={0.2}
                        min={0}
                        max={5}
                        value={doc.properties.audio.fadeIn}
                        onChange={(e) =>
                          updateDoc((d) => {
                            d.properties.audio.fadeIn = Number(e.target.value);
                            return d;
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Fade Out (s)</label>
                      <Input
                        type="number"
                        step={0.2}
                        min={0}
                        max={5}
                        value={doc.properties.audio.fadeOut}
                        onChange={(e) =>
                          updateDoc((d) => {
                            d.properties.audio.fadeOut = Number(e.target.value);
                            return d;
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {leftTab === "captions" && (
                <div className="space-y-2">
                  <p className="font-semibold text-[var(--text-secondary)]">Synced Captions</p>
                  {(editorData?.transcript_segments || []).length === 0 ? (
                    <p className="text-[var(--text-muted)]">No transcript yet. Generate or import captions in Caption Studio.</p>
                  ) : (
                    (editorData?.transcript_segments || []).map((s: any) => (
                      <button
                        key={s.id}
                        onClick={() => seekTo(s.start_time)}
                        className="w-full p-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-left hover:border-blue-500/40 cursor-pointer"
                      >
                        <span className="text-[10px] font-mono text-blue-400">
                          {formatTimestampPrecise(s.start_time)}
                        </span>
                        <p className="mt-0.5 text-[11px]">{s.text}</p>
                      </button>
                    ))
                  )}
                </div>
              )}

              {leftTab === "templates" && (
                <div className="space-y-2">
                  <p className="font-semibold text-[var(--text-secondary)]">Apply Studio Template</p>
                  {(templatesData?.templates || []).map((tpl: any) => (
                    <div key={tpl.id} className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{tpl.name}</p>
                        <p className="text-[10px] text-[var(--text-muted)]">{tpl.category} • {tpl.aspect_ratio}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          await apiRequest(`/api/templates/${tpl.id}/apply`, {
                            method: "POST",
                            body: JSON.stringify({ project_id: projectId, clip_id: clipId || null }),
                          });
                          toast(`Applied template "${tpl.name}"`, "success");
                          refetchEditor();
                        }}
                      >
                        Apply
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {leftTab === "effects" && (
                <div className="space-y-2.5">
                  <p className="font-semibold text-[var(--text-secondary)]">Quick Color Presets</p>
                  {[
                    { name: "Neutral Original", c: { brightness: 0, contrast: 1, saturation: 1, exposure: 0 } },
                    { name: "Crisp Punch", c: { brightness: 0.03, contrast: 1.12, saturation: 1.14, exposure: 0.05 } },
                    { name: "Cinematic Moody", c: { brightness: -0.04, contrast: 1.15, saturation: 0.88, exposure: 0 } },
                    { name: "Vibrant Creator", c: { brightness: 0.05, contrast: 1.06, saturation: 1.25, exposure: 0.05 } },
                  ].map((preset) => (
                    <button
                      key={preset.name}
                      onClick={() =>
                        updateDoc((d) => {
                          d.properties.color = preset.c;
                          return d;
                        })
                      }
                      className="w-full p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-left hover:border-blue-500/40 cursor-pointer"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              )}

              {leftTab === "transitions" && (
                <div className="space-y-3">
                  <p className="font-semibold text-[var(--text-secondary)]">Video Fades</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Fade In (s)</label>
                      <Input
                        type="number"
                        step={0.2}
                        min={0}
                        max={4}
                        value={doc.properties.fadeIn}
                        onChange={(e) =>
                          updateDoc((d) => {
                            d.properties.fadeIn = Number(e.target.value);
                            return d;
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">Fade Out (s)</label>
                      <Input
                        type="number"
                        step={0.2}
                        min={0}
                        max={4}
                        value={doc.properties.fadeOut}
                        onChange={(e) =>
                          updateDoc((d) => {
                            d.properties.fadeOut = Number(e.target.value);
                            return d;
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {leftTab === "elements" && (
                <div className="space-y-2">
                  <p className="font-semibold text-[var(--text-secondary)]">Quick Lower Thirds & Callouts</p>
                  {["SUBSCRIBE FOR MORE", "WATCH UNTIL THE END", "KEY TAKEAWAY"].map((label) => (
                    <button
                      key={label}
                      onClick={() =>
                        updateDoc((d) => {
                          d.tracks.text.push({
                            id: `el_${Date.now()}`,
                            text: label,
                            start: Number(playhead.toFixed(1)),
                            end: Number((playhead + 3.5).toFixed(1)),
                            x: 0.5,
                            y: 0.16,
                            fontSize: 38,
                            color: "#3B82F6",
                          });
                          return d;
                        })
                      }
                      className="w-full p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-left hover:border-blue-500/40 cursor-pointer"
                    >
                      + {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* CENTER VIDEO PREVIEW */}
          <div className="lg:col-span-6 bg-[#07080b] flex flex-col justify-between p-4">
            <div className="flex items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(["9:16", "16:9", "1:1", "4:5", "4:3"] as const).map((ratio) => (
                  <button
                    key={ratio}
                    onClick={() => updateReframe({ aspectRatio: ratio })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                      reframe.aspectRatio === ratio
                        ? "bg-blue-500/20 text-blue-400 border border-blue-500/30"
                        : "bg-white/5 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <Select
                  value={previewRes}
                  onChange={(e) => setPreviewRes(e.target.value)}
                  className="w-24 h-7 text-[11px]"
                >
                  <option value="720p">720p</option>
                  <option value="1080p">1080p</option>
                  <option value="4k">4K</option>
                </Select>
                <button
                  onClick={() => previewContainerRef.current?.requestFullscreen?.()}
                  className="p-1.5 rounded-lg bg-white/5 text-zinc-400 hover:text-white cursor-pointer"
                  title="Fullscreen preview"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Viewport */}
            <div
              ref={previewContainerRef}
              className="flex-1 flex flex-col items-center justify-center min-h-[280px] relative gap-2"
            >
              {editorData?.project?.youtube_video_id ? (
                <>
                  <div
                    className={`relative overflow-hidden rounded-2xl border border-white/15 bg-black flex items-center justify-center ${
                      ASPECT_CLASSES[reframe.aspectRatio] || "aspect-[9/16] max-h-[420px]"
                    }`}
                  >
                    <YouTubePlayer
                      ref={ytPlayerRef}
                      videoId={editorData.project.youtube_video_id}
                      startTime={selectedTrackClip?.sourceStart || 0}
                      endTime={selectedTrackClip?.sourceEnd || undefined}
                      aspectRatio={reframe.aspectRatio}
                      focusX={reframe.focusX}
                      zoom={reframe.zoom}
                      onTimeUpdate={(t) => setPlayhead(t)}
                      onDuration={(d) => setYtRealDuration(d)}
                      onPlayingChange={(isP) => setPlaying(isP)}
                    />
                    {activeOverlays.map((ov) => (
                      <div
                        key={ov.id}
                        style={{
                          left: `${ov.x * 100}%`,
                          top: `${ov.y * 100}%`,
                          color: ov.color,
                          fontSize: `${Math.max(14, Math.round(ov.fontSize * 0.45))}px`,
                        }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 font-extrabold tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] pointer-events-none text-center px-2"
                      >
                        {ov.text}
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-blue-300/90 text-center">
                    YouTube Embed Preview — save EDL trims & overlays here; upload an MP4 to render downloadable FFmpeg exports.
                  </p>
                </>
              ) : editorData?.project?.source_video_url ? (
                <div
                  className={`relative overflow-hidden rounded-2xl border border-white/15 bg-black flex items-center justify-center ${
                    ASPECT_CLASSES[reframe.aspectRatio] || "aspect-[9/16] max-h-[420px]"
                  }`}
                >
                  <video
                    ref={videoRef}
                    src={mediaUrl(editorData.project.source_video_url)}
                    onTimeUpdate={(e) => setPlayhead(e.currentTarget.currentTime)}
                    onEnded={() => setPlaying(false)}
                    onClick={togglePlay}
                    style={{
                      filter: videoFilterCss,
                      transform: videoTransformCss,
                      opacity: beforeAfterRaw ? 1 : doc.properties.opacity,
                      objectPosition: `${Math.round(reframe.focusX * 100)}% ${Math.round(reframe.focusY * 100)}%`,
                    }}
                    className="w-full h-full object-cover cursor-pointer transition-all duration-100"
                  />

                  {/* Live Text Overlays */}
                  {activeOverlays.map((ov) => (
                    <div
                      key={ov.id}
                      style={{
                        left: `${ov.x * 100}%`,
                        top: `${ov.y * 100}%`,
                        color: ov.color,
                        fontSize: `${Math.max(14, Math.round(ov.fontSize * 0.45))}px`,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 font-extrabold tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] pointer-events-none text-center px-2"
                    >
                      {ov.text}
                    </div>
                  ))}

                  {/* Live Caption Preview */}
                  {activeCaption && (
                    <div className="absolute bottom-5 inset-x-4 text-center pointer-events-none">
                      <span className="inline-block px-3 py-1 rounded-lg bg-black/75 text-white text-xs font-bold">
                        {activeCaption.translated_text || activeCaption.text}
                      </span>
                    </div>
                  )}

                  {beforeAfterRaw && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-amber-500/80 text-black text-[10px] font-bold">
                      RAW ORIGINAL
                    </span>
                  )}
                </div>
              ) : (
                <div className="text-center text-xs text-[var(--text-muted)]">
                  Select or upload a project to start editing.
                </div>
              )}
            </div>

            {/* Playback Controls */}
            <div className="pt-3 flex items-center justify-between gap-3 border-t border-white/8 mt-3">
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => seekTo(playhead - 1 / 30)} title="-1 Frame">
                  <StepBack className="w-3.5 h-3.5" />
                </Button>
                <Button size="sm" onClick={togglePlay}>
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => seekTo(playhead + 1 / 30)} title="+1 Frame">
                  <StepForward className="w-3.5 h-3.5" />
                </Button>
                <span className="text-xs font-mono text-zinc-300 ml-2">
                  {formatTimestampPrecise(playhead)} / {formatTimestampPrecise(totalDuration)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Select
                  value={speed}
                  onChange={(e) => {
                    const s = Number(e.target.value);
                    setSpeed(s);
                    if (videoRef.current) videoRef.current.playbackRate = s;
                    if (ytPlayerRef.current) ytPlayerRef.current.setPlaybackRate(s);
                    if (selectedTrackClip) {
                      updateDoc((d) => {
                        const t = d.tracks.video.find((c) => c.id === selectedTrackClip.id);
                        if (t) t.speed = s;
                        return d;
                      });
                    }
                  }}
                  className="w-20 h-7 text-[11px]"
                >
                  <option value={0.5}>0.5x</option>
                  <option value={1}>1.0x</option>
                  <option value={1.25}>1.25x</option>
                  <option value={1.5}>1.5x</option>
                  <option value={2}>2.0x</option>
                </Select>
              </div>
            </div>
          </div>

          {/* RIGHT SIDEBAR: Properties, Reframe, AI Enhancements */}
          <div className="lg:col-span-3 border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex flex-col">
            <div className="grid grid-cols-3 gap-1 p-2 border-b border-[var(--border-subtle)] text-[11px]">
              {[
                { key: "properties", label: "Properties" },
                { key: "reframe", label: "Reframe" },
                { key: "enhance", label: "Enhance" },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setRightTab(t.key as RightTab)}
                  className={`py-1.5 rounded-lg font-medium cursor-pointer ${
                    rightTab === t.key ? "bg-blue-500/15 text-blue-400" : "text-[var(--text-secondary)]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="p-3.5 flex-1 overflow-y-auto space-y-4 text-xs">
              {rightTab === "properties" && (
                <div className="space-y-4">
                  <div>
                    <p className="font-semibold text-[var(--text-secondary)] mb-2">Transform & Geometry</p>
                    <div className="grid grid-cols-3 gap-1.5 mb-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          updateDoc((d) => {
                            d.properties.rotation = (d.properties.rotation + 90) % 360;
                            return d;
                          })
                        }
                      >
                        <RotateCw className="w-3.5 h-3.5" /> 90°
                      </Button>
                      <Button
                        size="sm"
                        variant={doc.properties.flipH ? "primary" : "secondary"}
                        onClick={() =>
                          updateDoc((d) => {
                            d.properties.flipH = !d.properties.flipH;
                            return d;
                          })
                        }
                      >
                        <FlipHorizontal className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant={doc.properties.flipV ? "primary" : "secondary"}
                        onClick={() =>
                          updateDoc((d) => {
                            d.properties.flipV = !d.properties.flipV;
                            return d;
                          })
                        }
                      >
                        <FlipVertical className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                    <label className="block text-[11px] text-[var(--text-muted)]">
                      Opacity ({Math.round((doc.properties.opacity || 1) * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={doc.properties.opacity}
                      onChange={(e) =>
                        updateDoc((d) => {
                          d.properties.opacity = Number(e.target.value);
                          return d;
                        })
                      }
                      className="w-full accent-blue-500"
                    />
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                    <p className="font-semibold text-[var(--text-secondary)]">Color Adjustments</p>
                    {[
                      { key: "brightness", label: "Brightness", min: -0.5, max: 0.5, step: 0.02 },
                      { key: "contrast", label: "Contrast", min: 0.5, max: 1.8, step: 0.02 },
                      { key: "saturation", label: "Saturation", min: 0, max: 2, step: 0.02 },
                      { key: "exposure", label: "Exposure", min: -0.5, max: 0.5, step: 0.02 },
                    ].map((adj) => (
                      <div key={adj.key}>
                        <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                          <span>{adj.label}</span>
                          <span>{(color as any)[adj.key]}</span>
                        </div>
                        <input
                          type="range"
                          min={adj.min}
                          max={adj.max}
                          step={adj.step}
                          value={(color as any)[adj.key]}
                          onChange={(e) =>
                            updateDoc((d) => {
                              (d.properties.color as any)[adj.key] = Number(e.target.value);
                              return d;
                            })
                          }
                          className="w-full accent-blue-500"
                        />
                      </div>
                    ))}
                    <div>
                      <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                        <span>Blur</span>
                        <span>{doc.properties.blur}px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={10}
                        step={0.5}
                        value={doc.properties.blur}
                        onChange={(e) =>
                          updateDoc((d) => {
                            d.properties.blur = Number(e.target.value);
                            return d;
                          })
                        }
                        className="w-full accent-blue-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {rightTab === "reframe" && (
                <div className="space-y-3.5">
                  <p className="font-semibold text-[var(--text-secondary)]">AI Auto Reframing</p>
                  <Button size="sm" onClick={runAutoReframe} className="w-full" disabled={!projectId}>
                    <Crop className="w-3.5 h-3.5" /> Detect Speaker & Auto-Reframe
                  </Button>
                  {reframeNote && (
                    <p className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-[11px] text-blue-200">
                      {reframeNote}
                    </p>
                  )}
                  <div>
                    <label className="block text-[11px] text-[var(--text-muted)]">
                      Horizontal Focus ({Math.round(reframe.focusX * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={reframe.focusX}
                      onChange={(e) => updateReframe({ focusX: Number(e.target.value), mode: "manual" })}
                      className="w-full accent-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-muted)]">
                      Vertical Focus ({Math.round(reframe.focusY * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={reframe.focusY}
                      onChange={(e) => updateReframe({ focusY: Number(e.target.value), mode: "manual" })}
                      className="w-full accent-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-muted)]">
                      Smart Zoom ({reframe.zoom.toFixed(2)}x)
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={2.5}
                      step={0.05}
                      value={reframe.zoom}
                      onChange={(e) => updateReframe({ zoom: Number(e.target.value) })}
                      className="w-full accent-blue-500"
                    />
                  </div>
                </div>
              )}

              {rightTab === "enhance" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-[var(--text-secondary)]">AI Enhancements</p>
                    <button
                      onClick={() => setBeforeAfterRaw((b) => !b)}
                      className="text-[11px] text-blue-400 hover:underline cursor-pointer"
                    >
                      {beforeAfterRaw ? "Show Enhanced" : "Compare Original"}
                    </button>
                  </div>

                  {[
                    { key: "noiseReduction", label: "Audio Noise Reduction" },
                    { key: "voiceEnhance", label: "Voice Clarity Enhancement" },
                    { key: "audioNormalize", label: "Loudness Normalization (-16 LUFS)" },
                    { key: "colorCorrection", label: "Auto Color Correction" },
                    { key: "brightnessBoost", label: "Brightness Correction" },
                    { key: "lowLightEnhance", label: "Low-Light Enhancement" },
                    { key: "silenceTrim", label: "Flag Silence Pauses" },
                    { key: "fillerRemoval", label: "Flag Filler Words" },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer"
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean((enhancements as any)[item.key])}
                        onChange={(e) => updateEnhancements({ [item.key]: e.target.checked })}
                        className="accent-blue-500"
                      />
                    </label>
                  ))}

                  <Button size="sm" variant="secondary" onClick={runEnhancementScan} className="w-full" disabled={!projectId}>
                    <Sparkles className="w-3.5 h-3.5" /> Scan Silences & Fillers
                  </Button>

                  {enhanceAnalysis && (
                    <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1 text-[11px]">
                      <p>Silences detected: {enhanceAnalysis.silences?.length || 0} ({enhanceAnalysis.silence_total_seconds}s)</p>
                      <p>Filler hits: {enhanceAnalysis.filler_count || 0}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* BOTTOM MULTI-TRACK TIMELINE */}
        <div className="bg-[var(--bg-secondary)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button size="sm" variant="secondary" onClick={splitAtPlayhead}>
                <Scissors className="w-3.5 h-3.5" /> Split at Playhead
              </Button>
              {selectedTrackClip && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => duplicateClip(selectedTrackClip.id)}>
                    <Copy className="w-3.5 h-3.5" /> Duplicate
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => moveClip(selectedTrackClip.id, -1)}>
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => moveClip(selectedTrackClip.id, 1)}>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Button>
                  {doc.tracks.video.length > 1 && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => mergeAdjacent(0)}>
                        <Merge className="w-3.5 h-3.5" /> Merge
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => deleteClip(selectedTrackClip.id)}>
                        <Trash2 className="w-3.5 h-3.5 text-red-400" />
                      </Button>
                    </>
                  )}
                </>
              )}
            </div>

            {selectedTrackClip && (
              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-[var(--text-muted)]">Trim In/Out (s):</span>
                <Input
                  type="number"
                  step={0.1}
                  min={0}
                  max={selectedTrackClip.sourceEnd - 0.5}
                  value={selectedTrackClip.sourceStart}
                  onChange={(e) =>
                    updateDoc((d) => {
                      const t = d.tracks.video.find((c) => c.id === selectedTrackClip.id);
                      if (t) t.sourceStart = Math.max(0, Number(e.target.value));
                      return d;
                    })
                  }
                  className="w-20 h-7 text-xs"
                />
                <Input
                  type="number"
                  step={0.1}
                  min={selectedTrackClip.sourceStart + 0.5}
                  max={totalDuration}
                  value={selectedTrackClip.sourceEnd}
                  onChange={(e) =>
                    updateDoc((d) => {
                      const t = d.tracks.video.find((c) => c.id === selectedTrackClip.id);
                      if (t) t.sourceEnd = Math.min(totalDuration, Number(e.target.value));
                      return d;
                    })
                  }
                  className="w-20 h-7 text-xs"
                />
              </div>
            )}

            <div className="flex items-center gap-2">
              <button onClick={() => setZoomLevel(zoomLevel - 0.25)} className="p-1 text-[var(--text-muted)] hover:text-white cursor-pointer">
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono w-10 text-center">{zoomLevel.toFixed(1)}x</span>
              <button onClick={() => setZoomLevel(zoomLevel + 0.25)} className="p-1 text-[var(--text-muted)] hover:text-white cursor-pointer">
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Playhead Scrubber */}
          <div className="space-y-1">
            <input
              type="range"
              min={0}
              max={totalDuration}
              step={0.05}
              value={playhead}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="w-full accent-blue-500 cursor-pointer"
            />
          </div>

          {/* Tracks */}
          <div className="overflow-x-auto pb-1">
            <div style={{ width: `${Math.max(100, zoomLevel * 100)}%` }} className="space-y-1.5">
              {/* Video Track */}
              <div className="flex items-center gap-2">
                <span className="w-16 text-[10px] font-semibold text-[var(--text-muted)] shrink-0">VIDEO</span>
                <div className="flex-1 flex gap-1 h-10 bg-[var(--bg-primary)] rounded-xl p-1 border border-[var(--border-subtle)]">
                  {doc.tracks.video.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => {
                        setSelectedClipId(c.id);
                        seekTo(c.sourceStart);
                      }}
                      style={{
                        flexGrow: Math.max(1, c.sourceEnd - c.sourceStart),
                      }}
                      className={`rounded-lg px-2.5 flex items-center justify-between text-[11px] cursor-pointer truncate border ${
                        selectedTrackClip?.id === c.id
                          ? "bg-blue-500/25 border-blue-400 text-white"
                          : "bg-blue-500/10 border-blue-500/20 text-blue-200"
                      }`}
                    >
                      <span className="truncate font-medium">{c.label}</span>
                      <span className="text-[10px] font-mono opacity-80 ml-2">
                        {c.sourceStart.toFixed(1)}–{c.sourceEnd.toFixed(1)}s
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Audio Track */}
              <div className="flex items-center gap-2">
                <span className="w-16 text-[10px] font-semibold text-[var(--text-muted)] shrink-0">AUDIO</span>
                <div className="flex-1 h-7 bg-[var(--bg-primary)] rounded-xl px-3 flex items-center border border-[var(--border-subtle)] text-[10px] text-emerald-300">
                  Source Audio Waveform Track (Vol {Math.round((doc.properties.audio.volume || 1) * 100)}%)
                </div>
              </div>

              {/* Text Track */}
              <div className="flex items-center gap-2">
                <span className="w-16 text-[10px] font-semibold text-[var(--text-muted)] shrink-0">TEXT</span>
                <div className="flex-1 h-7 bg-[var(--bg-primary)] rounded-xl px-2 flex items-center gap-1.5 border border-[var(--border-subtle)] overflow-hidden">
                  {doc.tracks.text.length === 0 ? (
                    <span className="text-[10px] text-[var(--text-muted)] px-1">No text overlays</span>
                  ) : (
                    doc.tracks.text.map((t) => (
                      <Badge key={t.id} variant="blue" className="text-[10px]">
                        {t.text} ({t.start}s)
                      </Badge>
                    ))
                  )}
                </div>
              </div>

              {/* Caption Track */}
              <div className="flex items-center gap-2">
                <span className="w-16 text-[10px] font-semibold text-[var(--text-muted)] shrink-0">CAPTIONS</span>
                <div className="flex-1 h-7 bg-[var(--bg-primary)] rounded-xl px-2 flex items-center gap-1.5 border border-[var(--border-subtle)] overflow-hidden">
                  {(editorData?.transcript_segments || []).length === 0 ? (
                    <span className="text-[10px] text-[var(--text-muted)] px-1">No caption track yet</span>
                  ) : (
                    (editorData?.transcript_segments || []).slice(0, 8).map((s: any) => (
                      <span
                        key={s.id}
                        onClick={() => seekTo(s.start_time)}
                        className="px-2 py-0.5 rounded bg-white/6 text-[10px] truncate max-w-[140px] cursor-pointer hover:bg-white/10"
                      >
                        {s.text}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {projectId && (
        <>
          <ExportModal
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            projectId={projectId}
            clipIds={clipId ? [clipId] : []}
            defaultAspectRatio={reframe.aspectRatio}
          />
          <AIAssistantModal
            open={assistantOpen}
            onClose={() => setAssistantOpen(false)}
            projectId={projectId}
            clipId={clipId || undefined}
          />
        </>
      )}
    </AppShell>
  );
}

export default function EditorPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-[#09090b]" />}>
      <VideoEditorInner />
    </React.Suspense>
  );
}
