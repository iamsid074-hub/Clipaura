"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  CheckSquare,
  Clock,
  Download,
  ExternalLink,
  Film,
  Hash,
  Languages,
  Layers,
  ListOrdered,
  Loader2,
  Minus,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RectangleVertical,
  RefreshCw,
  Save,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Subtitles,
  Upload,
  Wand2,
  X,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import { ExportModal } from "@/components/export/export-modal";
import { AIAssistantModal } from "@/components/assistant/ai-assistant-drawer";
import { apiRequest, mediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { YouTubePlayer } from "@/components/player/youtube-player";
import { formatDuration } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

const CATEGORIES = [
  "all",
  "Funny moments",
  "Emotional moments",
  "Educational moments",
  "Interesting opinions",
  "Controversial discussions",
  "Important explanations",
  "Strong reactions",
  "Storytelling",
  "Unexpected moments",
  "Motivational statements",
  "Questions and answers",
  "Gaming highlights",
  "Podcast highlights",
];

const PIPELINE_STAGES = [
  { key: "extracting_audio", label: "Extract Audio" },
  { key: "transcribing_speech", label: "Transcribe Speech" },
  { key: "analyzing_with_ai", label: "Gemini AI Analysis" },
  { key: "detecting_subjects", label: "Face & Subject Reframing" },
  { key: "generating_preview_clips", label: "FFmpeg Clip Previews" },
  { key: "completed", label: "Ready" },
];

function ClippingStudioInner() {
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const urlProjectId = params.get("projectId") || "";

  const [manualProjectId, setManualProjectId] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<"automatic" | "manual">("automatic");
  const [clipLength, setClipLength] = React.useState("medium");
  const [category, setCategory] = React.useState("all");
  const [maxClips, setMaxClips] = React.useState(6);
  const [language, setLanguage] = React.useState("auto");
  const [aspectRatio, setAspectRatio] = React.useState("9:16");

  // Manual clip state
  const [manualTitle, setManualTitle] = React.useState("");
  const [manualStart, setManualStart] = React.useState(0);
  const [manualEnd, setManualEnd] = React.useState(15);
  const [manualCreating, setManualCreating] = React.useState(false);

  const [activeClip, setActiveClip] = React.useState<any>(null);
  const [editingClipId, setEditingClipId] = React.useState<string | null>(null);
  const [editingTitle, setEditingTitle] = React.useState("");
  const [selectedForBatch, setSelectedForBatch] = React.useState<string[]>([]);
  const [headerMenuOpen, setHeaderMenuOpen] = React.useState(false);
  const [openClipMenuId, setOpenClipMenuId] = React.useState<string | null>(null);
  const [ytPrivacy, setYtPrivacy] = React.useState("unlisted");
  const [seoOpen, setSeoOpen] = React.useState(false);
  const [seoDrafts, setSeoDrafts] = React.useState<
    Record<string, { title?: string; description?: string; tags?: string }>
  >({});
  const [savingSeo, setSavingSeo] = React.useState(false);
  const [generatingSeo, setGeneratingSeo] = React.useState(false);
  const [uploadQueue, setUploadQueue] = React.useState<
    Array<{
      id: string;
      clipId: string;
      title: string;
      description: string;
      tags: string[];
      privacy: string;
      status: "queued" | "uploading" | "done" | "error";
      url?: string;
      error?: string;
    }>
  >([]);
  const uploadQueueRef = React.useRef(uploadQueue);
  const queueRunningRef = React.useRef(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [assistantOpen, setAssistantOpen] = React.useState(false);

  // Subtitles card state (Hindi / English / Hinglish + Shorts sizing & templates)
  const [subtitlesEnabled, setSubtitlesEnabled] = React.useState(false);
  const [subTemplateId, setSubTemplateId] = React.useState("bold_creator");
  const [subLanguage, setSubLanguage] = React.useState("original");
  const [subFontSize, setSubFontSize] = React.useState(58);
  const [subPosition, setSubPosition] = React.useState<"bottom" | "center" | "top">("bottom");
  const [subTextColor, setSubTextColor] = React.useState("#FFFFFF");
  const [subHighlightColor, setSubHighlightColor] = React.useState("#3B82F6");
  const [subUppercase, setSubUppercase] = React.useState(true);
  const [subStrokeWidth, setSubStrokeWidth] = React.useState(3);
  const [subFontFamily, setSubFontFamily] = React.useState("Arial");
  const [applyingSubtitles, setApplyingSubtitles] = React.useState(false);
  const [translatingSubs, setTranslatingSubs] = React.useState(false);
  const [previewNonce, setPreviewNonce] = React.useState(0);

  React.useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-clipping-menu]")) {
        setHeaderMenuOpen(false);
        setOpenClipMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHeaderMenuOpen(false);
        setOpenClipMenuId(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const { data: projectsData } = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiRequest<{ projects: any[] }>("/api/projects"),
    enabled: Boolean(user),
  });

  const { data: socialData } = useQuery({
    queryKey: ["social-accounts"],
    queryFn: () => apiRequest<{ accounts: any[] }>("/api/social/accounts"),
    enabled: Boolean(user),
  });
  const { data: captionStylesData } = useQuery({
    queryKey: ["caption-styles"],
    queryFn: () => apiRequest<{ styles: any[] }>("/api/captions/styles"),
    enabled: Boolean(user),
  });
  const captionStyles = captionStylesData?.styles || [];

  const ytAccount = (socialData?.accounts || []).find((a: any) => a.platform === "youtube");

  const projects = projectsData?.projects || [];
  const effectiveProjectId = manualProjectId ?? (urlProjectId || projects[0]?.id || "");
  const selectedProjectId = effectiveProjectId;

  const { data: resultsData, refetch } = useQuery({
    queryKey: ["clipping-results", effectiveProjectId],
    queryFn: () =>
      apiRequest<{ project?: any; jobs: any[]; moments: any[]; clips: any[] }>(
        `/api/clipping/projects/${effectiveProjectId}/results`
      ),
    enabled: Boolean(effectiveProjectId && user),
    refetchInterval: (query) => {
      const latest = query.state.data?.jobs?.[0];
      return latest && ["queued", "running"].includes(latest.status) ? 1500 : false;
    },
  });

  const jobs = resultsData?.jobs || [];
  const latestJob = jobs[0] || null;
  const moments = resultsData?.moments || [];
  const clips = resultsData?.clips || [];
  const currentProject = resultsData?.project || projects.find((p) => p.id === effectiveProjectId);
  const isYoutubeProject = currentProject?.source_video?.mime_type === "video/youtube-embed";
  const youtubeVideoId = isYoutubeProject
    ? String(currentProject?.source_video?.storage_path || "").replace(/^youtube:/, "")
    : "";
  const currentClip = activeClip || clips[0] || null;
  const previewAspect = currentClip?.aspect_ratio || aspectRatio || "9:16";
  const previewBoxClass =
    previewAspect === "9:16"
      ? "aspect-[9/16] h-[400px]"
      : previewAspect === "4:5"
        ? "aspect-[4/5] h-[390px]"
        : previewAspect === "1:1"
          ? "aspect-square h-[360px]"
          : previewAspect === "4:3"
            ? "aspect-[4/3] w-full max-w-xl"
            : "aspect-video w-full max-w-2xl";

  const startAnalyze = async () => {
    if (!effectiveProjectId) return;
    try {
      await apiRequest(`/api/clipping/projects/${effectiveProjectId}/analyze`, {
        method: "POST",
        body: JSON.stringify({
          clip_length: clipLength,
          min_score: 0,
          category,
          max_clips: maxClips,
          language,
          aspect_ratio: aspectRatio,
          mode,
          burn_subtitles: subtitlesEnabled,
          subtitle_style: {
            fontFamily: subLanguage === "hi" ? "Nirmala UI" : subFontFamily,
            fontSize: subFontSize,
            position: subPosition,
            textColor: subTextColor,
            highlightColor: subHighlightColor,
            uppercase: subUppercase,
            strokeWidth: subStrokeWidth,
            useTranslated: subLanguage !== "original",
          },
        }),
      });
      toast("AI analysis job started", "info");
      refetch();
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const createManualClip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveProjectId) return;
    setManualCreating(true);
    try {
      const res = await apiRequest<{ clip: any }>(
        `/api/clipping/projects/${effectiveProjectId}/manual-clip`,
        {
          method: "POST",
          body: JSON.stringify({
            title: manualTitle || "Custom Clip",
            start_time: Number(manualStart),
            end_time: Number(manualEnd),
            aspect_ratio: aspectRatio,
          }),
        }
      );
      toast(`Created clip "${res.clip.title}"`, "success");
      setManualTitle("");
      setActiveClip(res.clip);
      refetch();
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setManualCreating(false);
    }
  };

  const applySubtitleTemplate = (presetKeyOrId: string) => {
    setSubTemplateId(presetKeyOrId);
    const st = captionStyles.find((s: any) => (s.preset_key || s.id) === presetKeyOrId);
    if (!st?.config) return;
    const cfg = st.config;
    if (cfg.fontSize) setSubFontSize(Math.max(42, Math.min(88, Number(cfg.fontSize))));
    if (cfg.position) setSubPosition(cfg.position);
    if (cfg.textColor) setSubTextColor(cfg.textColor);
    if (cfg.highlightColor) setSubHighlightColor(cfg.highlightColor);
    if (cfg.uppercase !== undefined) setSubUppercase(Boolean(cfg.uppercase));
    if (cfg.strokeWidth !== undefined) setSubStrokeWidth(Number(cfg.strokeWidth));
    if (cfg.fontFamily) setSubFontFamily(cfg.fontFamily);
  };

  const translateProjectSubtitles = async () => {
    if (!effectiveProjectId || subLanguage === "original") return;
    setTranslatingSubs(true);
    try {
      const targetLang =
        subLanguage === "hi" ? "Hindi" : subLanguage === "hinglish" ? "Hinglish" : "English";
      await apiRequest(`/api/captions/projects/${effectiveProjectId}/translate`, {
        method: "POST",
        body: JSON.stringify({ target_language: targetLang }),
      });
      toast(`Translated subtitles to ${targetLang}!`, "success");
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setTranslatingSubs(false);
    }
  };

  const burnSubtitlesToActiveClip = async (forceEnable?: boolean) => {
    const targetClip = activeClipObj || currentClip;
    if (!targetClip) return;
    const enabled = forceEnable ?? subtitlesEnabled;
    setApplyingSubtitles(true);
    try {
      const res = await apiRequest<{ clip: any }>(`/api/clipping/clips/${targetClip.id}/subtitles`, {
        method: "POST",
        body: JSON.stringify({
          enabled,
          use_translated: subLanguage !== "original",
          style_config: {
            fontFamily: subLanguage === "hi" ? "Nirmala UI" : subFontFamily,
            fontSize: subFontSize,
            position: subPosition,
            textColor: subTextColor,
            highlightColor: subHighlightColor,
            uppercase: subUppercase,
            strokeWidth: subStrokeWidth,
            useTranslated: subLanguage !== "original",
          },
        }),
      });
      setActiveClip(res.clip);
      setPreviewNonce((n) => n + 1);
      toast(enabled ? "Subtitles burned into Short!" : "Subtitles removed from Short", "success");
      refetch();
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setApplyingSubtitles(false);
    }
  };

  const toggleBatchSelect = (id: string) => {
    setSelectedForBatch((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const activeClipId = (activeClip && clips.find((c: any) => c.id === activeClip.id)?.id) || clips[0]?.id || null;
  const activeClipObj = clips.find((c: any) => c.id === activeClipId) || null;

  const activeDraft = activeClipObj ? seoDrafts[activeClipObj.id] : undefined;
  const seoTitle = activeDraft?.title ?? activeClipObj?.title ?? "";
  const seoDescription = activeDraft?.description ?? activeClipObj?.description ?? "";
  const seoTags =
    activeDraft?.tags ?? (Array.isArray(activeClipObj?.tags) ? activeClipObj.tags.join(", ") : "");

  const updateActiveSeoDraft = (patch: { title?: string; description?: string; tags?: string }) => {
    if (!activeClipObj) return;
    setSeoDrafts((prev) => ({
      ...prev,
      [activeClipObj.id]: { ...prev[activeClipObj.id], ...patch },
    }));
  };

  const saveClipSeo = async () => {
    if (!activeClipObj) return;
    setSavingSeo(true);
    try {
      await apiRequest(`/api/clipping/clips/${activeClipObj.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: seoTitle.trim() || activeClipObj.title,
          description: seoDescription,
          tags: seoTags,
        }),
      });
      toast("Title, description & tags saved", "success");
      refetch();
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSavingSeo(false);
    }
  };

  const generateClipSeo = async () => {
    if (!activeClipObj) return;
    setGeneratingSeo(true);
    try {
      const res = await apiRequest<{ clip: any }>(`/api/clipping/clips/${activeClipObj.id}/generate-seo`, {
        method: "POST",
      });
      setSeoDrafts((prev) => ({
        ...prev,
        [activeClipObj.id]: {
          title: res.clip.title || "",
          description: res.clip.description || "",
          tags: Array.isArray(res.clip.tags) ? res.clip.tags.join(", ") : "",
        },
      }));
      toast("Generated viral title, #hashtags & tags!", "success");
      refetch();
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setGeneratingSeo(false);
    }
  };

  const processUploadQueue = async () => {
    if (queueRunningRef.current) return;
    queueRunningRef.current = true;
    try {
      while (true) {
        const nextItem = uploadQueueRef.current.find((item) => item.status === "queued");
        if (!nextItem) break;
        const next = uploadQueueRef.current.map((it) =>
          it.id === nextItem.id ? { ...it, status: "uploading" as const } : it
        );
        uploadQueueRef.current = next;
        setUploadQueue(next);
        try {
          const res = await apiRequest<{ url: string }>("/api/social/youtube/publish", {
            method: "POST",
            body: JSON.stringify({
              clip_id: nextItem.clipId,
              title: nextItem.title,
              description: nextItem.description,
              tags: nextItem.tags,
              privacy_status: nextItem.privacy,
            }),
          });
          const doneList = uploadQueueRef.current.map((it) =>
            it.id === nextItem.id ? { ...it, status: "done" as const, url: res.url } : it
          );
          uploadQueueRef.current = doneList;
          setUploadQueue(doneList);
          toast(`Uploaded "${nextItem.title}" to YouTube!`, "success");
        } catch (err: any) {
          const errList = uploadQueueRef.current.map((it) =>
            it.id === nextItem.id ? { ...it, status: "error" as const, error: err.message } : it
          );
          uploadQueueRef.current = errList;
          setUploadQueue(errList);
          toast(`Upload failed: ${err.message}`, "error");
        }
      }
    } finally {
      queueRunningRef.current = false;
    }
  };

  const enqueueShortsUpload = (clipIds: string[]) => {
    const toAdd = clipIds
      .map((cid) => clips.find((c: any) => c.id === cid))
      .filter(Boolean)
      .map((c: any) => {
        const draft = seoDrafts[c.id];
        const title = (draft?.title ?? c.title ?? "").trim() || c.title;
        const description = draft?.description ?? c.description ?? "";
        const tags =
          draft?.tags !== undefined
            ? draft.tags.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean)
            : Array.isArray(c.tags)
              ? c.tags
              : [];
        return {
          id: `${c.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          clipId: c.id,
          title,
          description,
          tags,
          privacy: ytPrivacy,
          status: "queued" as const,
        };
      });
    if (toAdd.length === 0) return;
    const nextQueue = [...uploadQueueRef.current, ...toAdd];
    uploadQueueRef.current = nextQueue;
    setUploadQueue(nextQueue);
    toast(`Added ${toAdd.length} Short${toAdd.length > 1 ? "s" : ""} to upload queue`, "info");
    void processUploadQueue();
  };

  const momentById = React.useMemo(() => {
    const map: Record<string, any> = {};
    moments.forEach((m: any) => {
      map[m.id] = m;
    });
    return map;
  }, [moments]);

  return (
    <AppShell
      title="AI Clipping Studio"
      breadcrumbs={[{ label: "Studio", href: "/dashboard" }, { label: "AI Clipping" }]}
      actions={
        <div className="flex items-center gap-2">
          {selectedForBatch.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setExportOpen(true)}>
              <Download className="w-3.5 h-3.5" /> Export Selected ({selectedForBatch.length})
            </Button>
          )}
          {selectedProjectId && (
            <Button size="sm" variant="outline" onClick={() => setAssistantOpen(true)}>
              <Wand2 className="w-3.5 h-3.5" /> Content Assistant
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col lg:flex-row gap-4 items-stretch">
        {/* LEFT COLUMN: Clip Settings */}
        <div className="w-full lg:flex-1 lg:min-w-[320px] space-y-5">
          <Card className="rounded-3xl p-1">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <p className="text-lg font-bold tracking-tight">Clip Settings</p>
              {latestJob && (
                <Badge
                  variant={
                    latestJob.status === "completed"
                      ? "green"
                      : latestJob.status === "failed"
                        ? "red"
                        : latestJob.status === "cancelled"
                          ? "amber"
                          : "blue"
                  }
                >
                  {latestJob.status === "completed" ? "Ready" : `${latestJob.status} (${latestJob.progress}%)`}
                </Badge>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-2">
                  <Film className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Source Project
                </label>
                <Select
                  value={effectiveProjectId}
                  onChange={(e) => {
                    setManualProjectId(e.target.value);
                    setActiveClip(null);
                  }}
                >
                  {projects.length === 0 && <option value="">No projects available</option>}
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({formatDuration(p.duration_seconds)})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs">
                <button
                  type="button"
                  onClick={() => setMode("automatic")}
                  className={`py-2.5 px-3 rounded-xl font-medium cursor-pointer flex items-center justify-center gap-1.5 transition-all ${mode === "automatic"
                    ? "bg-white text-[#09090b] shadow-[0_2px_12px_rgba(255,255,255,0.18)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                >
                  <Sparkles className="w-3.5 h-3.5" /> AI Automatic
                </button>
                <button
                  type="button"
                  onClick={() => setMode("manual")}
                  className={`py-2.5 px-3 rounded-xl font-medium cursor-pointer flex items-center justify-center gap-1.5 transition-all ${mode === "manual"
                    ? "bg-white text-[#09090b] shadow-[0_2px_12px_rgba(255,255,255,0.18)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" /> Manual Timestamp
                </button>
              </div>

              {mode === "automatic" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-2">
                        <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Clip Duration
                      </label>
                      <Select value={clipLength} onChange={(e) => setClipLength(e.target.value)}>
                        <option value="short">Short (15–30s)</option>
                        <option value="medium">Medium (30–60s)</option>
                        <option value="long">Long (60–120s)</option>
                      </Select>
                    </div>
                    <div>
                      <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-2">
                        <RectangleVertical className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Aspect Ratio
                      </label>
                      <Select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
                        <option value="9:16">9:16 Vertical</option>
                        <option value="16:9">16:9 Landscape</option>
                        <option value="1:1">1:1 Square</option>
                        <option value="4:5">4:5 Portrait</option>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-2">
                      <Layers className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Moment Category
                    </label>
                    <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c === "all" ? "All Categories" : c}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-2">
                        <Layers className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Clips to Generate
                      </label>
                      <div className="h-10 px-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => setMaxClips((c) => Math.max(1, c - 1))}
                          className="w-7 h-7 rounded-full bg-white/6 hover:bg-white/12 flex items-center justify-center text-[var(--text-secondary)] hover:text-white cursor-pointer transition-colors"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-sm font-semibold tabular-nums">{maxClips}</span>
                        <button
                          type="button"
                          onClick={() => setMaxClips((c) => Math.min(20, c + 1))}
                          className="w-7 h-7 rounded-full bg-white/6 hover:bg-white/12 flex items-center justify-center text-[var(--text-secondary)] hover:text-white cursor-pointer transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] mb-2">
                        <Languages className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Speech Language
                      </label>
                      <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
                        <option value="auto">Auto-Detect</option>
                        <option value="en">English</option>
                        <option value="hi">Hindi</option>
                        <option value="hinglish">Hinglish</option>
                      </Select>
                    </div>
                  </div>

                  <Button onClick={startAnalyze} disabled={!effectiveProjectId} size="lg" className="w-full rounded-2xl h-11 text-sm font-semibold">
                    <Sparkles className="w-4 h-4" /> Find Viral Moments
                  </Button>
                </div>
              ) : (
                <form onSubmit={createManualClip} className="space-y-3">
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                      Clip Title
                    </label>
                    <Input
                      required
                      placeholder="Key Insight Clip"
                      value={manualTitle}
                      onChange={(e) => setManualTitle(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Start (seconds)
                      </label>
                      <Input
                        type="number"
                        step="0.1"
                        min={0}
                        value={manualStart}
                        onChange={(e) => setManualStart(Number(e.target.value))}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        End (seconds)
                      </label>
                      <Input
                        type="number"
                        step="0.1"
                        min={0.5}
                        value={manualEnd}
                        onChange={(e) => setManualEnd(Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                      Aspect Ratio
                    </label>
                    <Select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
                      <option value="9:16">9:16 Vertical</option>
                      <option value="16:9">16:9 Landscape</option>
                      <option value="1:1">1:1 Square</option>
                      <option value="4:5">4:5 Portrait</option>
                    </Select>
                  </div>
                  <Button type="submit" disabled={!selectedProjectId || manualCreating} className="w-full">
                    <Scissors className="w-4 h-4" />{" "}
                    {manualCreating ? "Cutting with FFmpeg..." : "Create Clip with FFmpeg"}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>

          {/* SUBTITLES Card — Hindi / English / Hinglish + Shorts Templates & Sizing */}
          <Card className="rounded-3xl p-1">
            <CardHeader className="flex flex-row items-center justify-between pb-2.5">
              <div className="flex items-center gap-2">
                <Subtitles className="w-4 h-4 text-white" />
                <p className="text-base font-bold tracking-tight">Subtitles</p>
              </div>
              <button
                type="button"
                onClick={() => setSubtitlesEnabled((v) => !v)}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${subtitlesEnabled
                  ? "bg-white text-[#09090b] shadow-sm"
                  : "bg-white/10 text-[var(--text-secondary)] hover:text-white"
                  }`}
              >
                {subtitlesEnabled ? "ON" : "OFF"}
              </button>
            </CardHeader>
            <CardContent className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1.5">
                    Subtitle Template
                  </label>
                  <Select
                    value={subTemplateId}
                    onChange={(e) => applySubtitleTemplate(e.target.value)}
                  >
                    {captionStyles.length > 0 ? (
                      captionStyles.map((s: any) => (
                        <option key={s.id} value={s.preset_key || s.id}>
                          {s.name}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="bold_creator">Bold Creator</option>
                        <option value="minimal_white">Minimal White</option>
                        <option value="karaoke">Karaoke</option>
                        <option value="neon">Neon</option>
                        <option value="podcast_pro">Podcast Pro</option>
                        <option value="gaming">Gaming</option>
                        <option value="cinematic">Cinematic</option>
                        <option value="educational">Educational</option>
                      </>
                    )}
                  </Select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1.5">
                    Language / Script
                  </label>
                  <Select value={subLanguage} onChange={(e) => setSubLanguage(e.target.value)}>
                    <option value="original">Original (Auto)</option>
                    <option value="en">English</option>
                    <option value="hi">Hindi (हिन्दी)</option>
                    <option value="hinglish">Hinglish</option>
                  </Select>
                </div>
              </div>

              {subLanguage !== "original" && effectiveProjectId && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={translatingSubs}
                  onClick={translateProjectSubtitles}
                  className="w-full rounded-xl h-8 text-[11px]"
                >
                  {translatingSubs ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" /> Translating Subtitles...
                    </>
                  ) : (
                    <>
                      <Languages className="w-3 h-3" /> Translate Transcript to{" "}
                      {subLanguage === "hi" ? "Hindi" : subLanguage === "hinglish" ? "Hinglish" : "English"}
                    </>
                  )}
                </Button>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-1">
                    <span>Shorts Size</span>
                    <span className="font-semibold text-white tabular-nums">{subFontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={36}
                    max={88}
                    step={2}
                    value={subFontSize}
                    onChange={(e) => setSubFontSize(Number(e.target.value))}
                    className="w-full accent-white cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1.5">
                    Position
                  </label>
                  <Select
                    value={subPosition}
                    onChange={(e) => setSubPosition(e.target.value as "bottom" | "center" | "top")}
                  >
                    <option value="bottom">Bottom (Shorts Safe)</option>
                    <option value="center">Center</option>
                    <option value="top">Top</option>
                  </Select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span>Text</span>
                  <input
                    type="color"
                    value={subTextColor}
                    onChange={(e) => setSubTextColor(e.target.value)}
                    className="w-6 h-6 rounded-md bg-transparent border border-white/15 cursor-pointer"
                  />
                </label>
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span>Highlight</span>
                  <input
                    type="color"
                    value={subHighlightColor}
                    onChange={(e) => setSubHighlightColor(e.target.value)}
                    className="w-6 h-6 rounded-md bg-transparent border border-white/15 cursor-pointer"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setSubUppercase((u) => !u)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${subUppercase
                    ? "bg-white text-[#09090b] border-white"
                    : "border-white/15 text-[var(--text-secondary)] hover:text-white"
                    }`}
                >
                  AA CAPS
                </button>
              </div>

              {/* Mini Live Subtitle Style Preview */}
              <div className="px-3 py-2.5 rounded-2xl bg-black/60 border border-white/10 text-center">
                <span
                  style={{
                    color: subTextColor,
                    fontSize: `${Math.max(12, Math.min(20, Math.round(subFontSize / 3.4)))}px`,
                    textShadow: "0 2px 6px rgba(0,0,0,0.9)",
                  }}
                  className="font-extrabold tracking-wide leading-tight"
                >
                  {subLanguage === "hi"
                    ? "ये क्लिप वायरल होने वाली है!"
                    : subUppercase
                      ? "THIS MOMENT IS INSANE!"
                      : "This moment is insane!"}
                </span>
              </div>

              {currentClip && !isYoutubeProject && (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={applyingSubtitles}
                    onClick={() => {
                      setSubtitlesEnabled(true);
                      void burnSubtitlesToActiveClip(true);
                    }}
                    className="rounded-xl h-9 text-xs font-semibold"
                  >
                    {applyingSubtitles ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Rendering...
                      </>
                    ) : (
                      <>
                        <Subtitles className="w-3.5 h-3.5" /> Apply to Clip
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={applyingSubtitles}
                    onClick={() => {
                      setSubtitlesEnabled(false);
                      void burnSubtitlesToActiveClip(false);
                    }}
                    className="rounded-xl h-9 text-xs"
                  >
                    Remove Subs
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Job Progress Panel — shown when running, failed, or cancelled */}
          {latestJob && latestJob.status !== "completed" && (
            <Card>
              <CardHeader className="py-3 flex flex-row items-center justify-between">
                <span className="text-xs font-semibold">Analysis Pipeline</span>
                <Badge
                  variant={
                    latestJob.status === "completed"
                      ? "green"
                      : latestJob.status === "failed"
                        ? "red"
                        : latestJob.status === "cancelled"
                          ? "amber"
                          : "blue"
                  }
                >
                  {latestJob.status} ({latestJob.progress}%)
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                  <div
                    className={`h-full transition-all ${latestJob.status === "failed" ? "bg-red-500" : "bg-blue-500"
                      }`}
                    style={{ width: `${latestJob.progress}%` }}
                  />
                </div>
                <div className="space-y-1.5">
                  {PIPELINE_STAGES.map((st, idx) => {
                    const active = latestJob.current_stage === st.key;
                    return (
                      <div key={st.key} className="flex items-center justify-between text-[11px]">
                        <span className={active ? "text-blue-400 font-medium" : "text-[var(--text-muted)]"}>
                          {idx + 1}. {st.label}
                        </span>
                        {active && latestJob.status === "running" && (
                          <Loader2 className="w-3 h-3 animate-spin text-blue-400" />
                        )}
                      </div>
                    );
                  })}
                </div>

                {latestJob.error_message && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>{latestJob.error_message}</span>
                  </div>
                )}

                <div className="flex gap-2">
                  {["queued", "running"].includes(latestJob.status) && (
                    <Button
                      size="sm"
                      variant="danger"
                      className="flex-1"
                      onClick={async () => {
                        await apiRequest(`/api/clipping/jobs/${latestJob.id}/cancel`, { method: "POST" });
                        refetch();
                      }}
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancel
                    </Button>
                  )}
                  {["failed", "cancelled"].includes(latestJob.status) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      onClick={async () => {
                        await apiRequest(`/api/clipping/jobs/${latestJob.id}/retry`, { method: "POST" });
                        refetch();
                      }}
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Retry Job
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* CENTER COLUMN: Full-Height Vertical Video Player (Snug width, zero wasted gap) */}
        <div className="w-full lg:w-auto shrink-0 flex flex-col items-center justify-start gap-2.5">
          {isYoutubeProject && youtubeVideoId ? (
            <div className="flex flex-col items-center gap-2">
              <div className={`${previewBoxClass} max-h-[calc(100vh-10rem)] w-auto rounded-3xl overflow-hidden border border-white/15 bg-black shadow-[0_24px_64px_rgba(0,0,0,0.65)]`}>
                <YouTubePlayer
                  videoId={youtubeVideoId}
                  startTime={currentClip?.start_time || 0}
                  endTime={currentClip?.end_time || undefined}
                  aspectRatio={previewAspect}
                  focusX={currentClip?.focus_x ?? 0.5}
                />
              </div>
              <p className="text-[11px] text-blue-300/90 text-center max-w-[260px]">
                YouTube Link Mode — attach an authorized MP4 in Export to render downloadable files.
              </p>
            </div>
          ) : currentClip?.preview_url || currentProject?.source_video ? (
            <video
              key={`${currentClip?.preview_url || currentProject?.source_video?.storage_path}-${previewNonce}`}
              controls
              className="h-[calc(100vh-10rem)] max-h-[700px] min-h-[440px] w-auto max-w-full rounded-3xl border border-white/15 bg-black shadow-[0_24px_64px_rgba(0,0,0,0.65)] object-contain"
              src={(() => {
                const base = mediaUrl(
                  currentClip?.preview_url || `/api/media/${currentProject?.source_video?.storage_path}`
                );
                if (!previewNonce) return base;
                return `${base}${base.includes("?") ? "&" : "?"}v=${previewNonce}`;
              })()}
            />
          ) : (
            <div className="h-[520px] aspect-[9/16] rounded-3xl border border-dashed border-white/12 bg-black/30 flex flex-col items-center justify-center text-xs text-[var(--text-muted)] p-6 text-center">
              <Play className="w-9 h-9 mb-2.5 opacity-40" />
              Select or upload a project to preview vertical footage
            </div>
          )}

          {currentClip && (
            <div className="text-center px-2 max-w-[300px]">
              <p className="text-xs font-semibold truncate">{currentClip.title}</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {formatDuration(currentClip.start_time)} – {formatDuration(currentClip.end_time)} ({currentClip.duration}s) • {currentClip.aspect_ratio}
              </p>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Generated Clips Card + Separate Publish & Export Card */}
        <div className="w-full lg:flex-1 lg:min-w-[320px] flex flex-col justify-between gap-4">
          <Card className="rounded-3xl p-1">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold tracking-tight">
                  Generated Clips ({clips.length})
                </h2>
                {clips.length > 0 && (
                  <div className="relative" data-clipping-menu onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenClipMenuId(null);
                        setHeaderMenuOpen((prev) => !prev);
                      }}
                      className="w-8 h-8 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.1] text-white flex items-center justify-center transition-colors cursor-pointer"
                      aria-label="Clip list actions"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    <AnimatePresence>
                      {headerMenuOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: -6, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -6, scale: 0.96 }}
                          transition={{ type: "spring", stiffness: 460, damping: 32, mass: 0.7 }}
                          className="absolute right-0 top-full mt-2 w-48 rounded-2xl liquid-glass p-1.5 z-40 space-y-0.5 origin-top-right"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedForBatch(
                                selectedForBatch.length === clips.length ? [] : clips.map((c: any) => c.id)
                              );
                              setHeaderMenuOpen(false);
                            }}
                            className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-white hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            {selectedForBatch.length === clips.length ? "Deselect All" : "Select All"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedForBatch(clips.map((c: any) => c.id));
                              setHeaderMenuOpen(false);
                              setExportOpen(true);
                            }}
                            className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-white hover:bg-white/10 transition-colors flex items-center gap-2 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" /> Export All
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setHeaderMenuOpen(false);
                              const res = await apiRequest<{ removed: number }>(
                                `/api/clipping/projects/${selectedProjectId}/deduplicate`,
                                { method: "POST" }
                              );
                              toast(
                                res.removed > 0
                                  ? `Removed ${res.removed} duplicate clip(s)`
                                  : "No duplicate clips found",
                                "info"
                              );
                              refetch();
                            }}
                            className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            Remove Duplicates
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
              </div>
            </CardHeader>

            <CardContent className={`space-y-3 max-h-[calc(100vh-14rem)] overflow-y-auto ${clips.length > 0 ? "pb-28" : ""}`}>
              {clips.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-muted)] space-y-2">
                  {latestJob?.status === "completed" ? (
                    <p className="text-amber-300">
                      Analysis completed with 0 clips. Try switching Speech Language or increasing Clip Duration and click <strong>Find Viral Moments</strong> again.
                    </p>
                  ) : (
                    <p>
                      Click <strong>Find Viral Moments</strong> or switch to Manual Timestamp mode to cut a real clip with FFmpeg.
                    </p>
                  )}
                </div>
              ) : (
                clips.map((clip: any, idx: number) => {
                  const checked = selectedForBatch.includes(clip.id);
                  const isEditingTitle = editingClipId === clip.id;
                  const isMenuOpen = openClipMenuId === clip.id;
                  const openUpward = idx > 0 && idx === clips.length - 1;
                  return (
                    <div
                      key={clip.id}
                      onClick={() => setActiveClip(clip)}
                      className={`p-4 rounded-3xl border cursor-pointer transition-all space-y-2.5 ${currentClip?.id === clip.id
                        ? "border-white/45 bg-white/[0.07]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-secondary)] hover:border-white/20"
                        }`}
                    >
                      {/* Row 1: Checkbox + Larger Title + 3-Dots Menu */}
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleBatchSelect(clip.id);
                          }}
                          className="mt-1 text-[var(--text-secondary)] hover:text-white cursor-pointer shrink-0"
                          title="Select clip"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-white" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>

                        <div className="flex-1 min-w-0">
                          {isEditingTitle ? (
                            <form
                              onClick={(e) => e.stopPropagation()}
                              onSubmit={async (e) => {
                                e.preventDefault();
                                if (!editingTitle.trim()) return;
                                try {
                                  await apiRequest(`/api/clipping/clips/${clip.id}`, {
                                    method: "PATCH",
                                    body: JSON.stringify({ title: editingTitle.trim() }),
                                  });
                                  setEditingClipId(null);
                                  toast("Title updated", "success");
                                  refetch();
                                } catch (err: any) {
                                  toast(err.message, "error");
                                }
                              }}
                              className="flex items-center gap-1.5"
                            >
                              <Input
                                autoFocus
                                value={editingTitle}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                className="h-9 text-sm rounded-full"
                              />
                              <button
                                type="submit"
                                className="w-8 h-8 rounded-full bg-white text-[#09090b] flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingClipId(null)}
                                className="w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </form>
                          ) : (
                            <h3 className="text-base font-semibold text-white leading-snug break-words">
                              {clip.title}
                            </h3>
                          )}
                        </div>

                        <div className="relative shrink-0" data-clipping-menu onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setHeaderMenuOpen(false);
                              setOpenClipMenuId(isMenuOpen ? null : clip.id);
                            }}
                            className="w-8 h-8 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.1] text-white flex items-center justify-center transition-colors cursor-pointer"
                            aria-label="Clip options"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                          <AnimatePresence>
                            {isMenuOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: openUpward ? 6 : -6, scale: 0.96 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: openUpward ? 6 : -6, scale: 0.96 }}
                                transition={{ type: "spring", stiffness: 460, damping: 32, mass: 0.7 }}
                                className={`absolute right-0 ${openUpward ? "bottom-full mb-2 origin-bottom-right" : "top-full mt-2 origin-top-right"
                                  } w-44 rounded-2xl liquid-glass p-1.5 z-40 space-y-0.5`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenClipMenuId(null);
                                    setActiveClip(clip);
                                  }}
                                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-white hover:bg-white/10 transition-colors flex items-center gap-2 cursor-pointer"
                                >
                                  <Play className="w-3.5 h-3.5" /> Preview
                                </button>
                                <button
                                  type="button"
                                  disabled={isYoutubeProject}
                                  onClick={async () => {
                                    setOpenClipMenuId(null);
                                    try {
                                      await apiRequest(`/api/clipping/clips/${clip.id}/regenerate`, {
                                        method: "POST",
                                      });
                                      toast(`Regenerated "${clip.title}"`, "success");
                                      refetch();
                                    } catch (err: any) {
                                      toast(err.message, "error");
                                    }
                                  }}
                                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-white hover:bg-white/10 disabled:opacity-40 transition-colors flex items-center gap-2 cursor-pointer"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" /> Regenerate
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenClipMenuId(null);
                                    setActiveClip(clip);
                                    setSeoOpen(true);
                                  }}
                                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-white hover:bg-white/10 transition-colors flex items-center gap-2 cursor-pointer"
                                >
                                  <Hash className="w-3.5 h-3.5" /> Tags & Description
                                </button>
                                {ytAccount?.status === "connected" && (
                                  <button
                                    type="button"
                                    disabled={isYoutubeProject}
                                    onClick={() => {
                                      setOpenClipMenuId(null);
                                      enqueueShortsUpload([clip.id]);
                                    }}
                                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-white hover:bg-white/10 disabled:opacity-40 transition-colors flex items-center gap-2 cursor-pointer"
                                  >
                                    <ListOrdered className="w-3.5 h-3.5" /> Add to Upload Queue
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenClipMenuId(null);
                                    setSelectedForBatch([clip.id]);
                                    setExportOpen(true);
                                  }}
                                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-white hover:bg-white/10 transition-colors flex items-center gap-2 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" /> Export
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>

                      {/* Row 2: Metadata + Edit Title */}
                      <div className="flex flex-wrap items-center gap-3 pl-7 text-xs text-[var(--text-secondary)]">
                        <span className="font-medium tabular-nums">
                          {formatDuration(clip.start_time)} – {formatDuration(clip.end_time)} ({clip.duration}s)
                        </span>
                        <span className="text-[var(--text-muted)]">•</span>
                        <span className="font-medium">{clip.aspect_ratio}</span>
                        <span className="text-[var(--text-muted)]">•</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingClipId(clip.id);
                            setEditingTitle(clip.title);
                          }}
                          className="inline-flex items-center gap-1 text-white/85 hover:text-white font-medium cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> Edit Title
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {clips.length > 0 && (
            <Card className="rounded-3xl p-1 mt-auto">
              <CardContent className="p-4 space-y-3">
                {/* Tags & Description Toggle + Editor */}
                {currentClip && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSeoOpen((o) => !o)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/90 hover:text-white cursor-pointer"
                      >
                        <Hash className="w-3.5 h-3.5" />
                        {seoOpen ? "Hide Tags & Description" : "Tags & Description"}
                      </button>
                      <button
                        type="button"
                        disabled={generatingSeo}
                        onClick={generateClipSeo}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/15 text-[11px] font-medium text-white cursor-pointer disabled:opacity-50"
                      >
                        {generatingSeo ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        AI Viral SEO
                      </button>
                    </div>

                    {seoOpen && (
                      <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5 text-xs">
                        <div>
                          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                            Viral Title
                          </label>
                          <Input
                            value={seoTitle}
                            onChange={(e) => updateActiveSeoDraft({ title: e.target.value })}
                            placeholder="Curiosity-driven viral title..."
                            className="h-9 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                            Description & #Hashtags
                          </label>
                          <Textarea
                            rows={3}
                            value={seoDescription}
                            onChange={(e) => updateActiveSeoDraft({ description: e.target.value })}
                            placeholder="Short hook + #Shorts #Viral #Topic..."
                            className="text-xs min-h-[72px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                            Viral Tags (comma-separated)
                          </label>
                          <Input
                            value={seoTags}
                            onChange={(e) => updateActiveSeoDraft({ tags: e.target.value })}
                            placeholder="gta 6, gaming shorts, viral moments"
                            className="h-9 text-xs"
                          />
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={savingSeo}
                          onClick={saveClipSeo}
                          className="w-full rounded-xl h-8 text-xs"
                        >
                          <Save className="w-3.5 h-3.5" /> {savingSeo ? "Saving..." : "Save Title, Description & Tags"}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {ytAccount?.status === "connected" ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-[116px] shrink-0">
                        <Select
                          value={ytPrivacy}
                          onChange={(e) => setYtPrivacy(e.target.value)}
                          className="h-11 rounded-2xl"
                        >
                          <option value="unlisted">Unlisted</option>
                          <option value="public">Public</option>
                          <option value="private">Private</option>
                        </Select>
                      </div>
                      <Button
                        size="lg"
                        variant="secondary"
                        disabled={isYoutubeProject}
                        className="flex-1 rounded-2xl h-11 text-sm font-semibold"
                        onClick={() => {
                          const targetIds =
                            selectedForBatch.length > 0
                              ? selectedForBatch
                              : currentClip
                                ? [currentClip.id]
                                : [];
                          enqueueShortsUpload(targetIds);
                        }}
                      >
                        <Upload className="w-4 h-4" />
                        {selectedForBatch.length > 1
                          ? `Queue ${selectedForBatch.length} Shorts to YouTube`
                          : `Post to YouTube (${ytAccount.account_name || "Connected"})`}
                      </Button>
                    </div>

                    {/* Shorts Upload Queue */}
                    {uploadQueue.length > 0 && (
                      <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-white flex items-center gap-1.5">
                            <ListOrdered className="w-3.5 h-3.5" /> Shorts Upload Queue ({uploadQueue.length})
                          </span>
                          {uploadQueue.some((i) => i.status === "done" || i.status === "error") && (
                            <button
                              type="button"
                              onClick={() => {
                                const kept = uploadQueueRef.current.filter(
                                  (i) => i.status === "queued" || i.status === "uploading"
                                );
                                uploadQueueRef.current = kept;
                                setUploadQueue(kept);
                              }}
                              className="text-[var(--text-muted)] hover:text-white cursor-pointer"
                            >
                              Clear Finished
                            </button>
                          )}
                        </div>
                        <div className="space-y-1.5 max-h-36 overflow-y-auto">
                          {uploadQueue.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-black/30 text-[11px]"
                            >
                              <span className="truncate font-medium text-white flex-1">{item.title}</span>
                              {item.status === "queued" && (
                                <span className="text-[var(--text-muted)] shrink-0">Queued</span>
                              )}
                              {item.status === "uploading" && (
                                <span className="text-white inline-flex items-center gap-1 shrink-0">
                                  <Loader2 className="w-3 h-3 animate-spin" /> Uploading...
                                </span>
                              )}
                              {item.status === "done" && item.url && (
                                <a
                                  href={item.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-emerald-400 hover:underline inline-flex items-center gap-1 shrink-0"
                                >
                                  <ExternalLink className="w-3 h-3" /> Watch
                                </a>
                              )}
                              {item.status === "error" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = uploadQueueRef.current.map((it) =>
                                      it.id === item.id ? { ...it, status: "queued" as const, error: undefined } : it
                                    );
                                    uploadQueueRef.current = next;
                                    setUploadQueue(next);
                                    void processUploadQueue();
                                  }}
                                  className="text-red-400 hover:underline shrink-0 cursor-pointer"
                                  title={item.error}
                                >
                                  Retry
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <Link href="/settings" className="block">
                    <Button size="lg" variant="secondary" className="w-full rounded-2xl h-10 text-xs font-medium">
                      <Upload className="w-3.5 h-3.5" /> Connect YouTube in Settings to Post Shorts Directly
                    </Button>
                  </Link>
                )}

                <Button
                  size="lg"
                  className="w-full rounded-2xl h-11 text-sm font-semibold"
                  onClick={() => {
                    if (selectedForBatch.length === 0 && currentClip) {
                      setSelectedForBatch([currentClip.id]);
                    }
                    setExportOpen(true);
                  }}
                >
                  <Download className="w-4 h-4" />{" "}
                  {selectedForBatch.length > 0
                    ? `Export Selected (${selectedForBatch.length})`
                    : currentClip
                      ? "Export Active Clip"
                      : "Export All Clips"}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {effectiveProjectId && (
        <>
          <ExportModal
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            projectId={effectiveProjectId}
            clipIds={selectedForBatch}
            defaultAspectRatio={aspectRatio}
          />
          <AIAssistantModal
            open={assistantOpen}
            onClose={() => setAssistantOpen(false)}
            projectId={effectiveProjectId}
            clipId={currentClip?.id}
          />
        </>
      )}
    </AppShell>
  );
}

export default function ClippingPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-[#09090b]" />}>
      <ClippingStudioInner />
    </React.Suspense>
  );
}
