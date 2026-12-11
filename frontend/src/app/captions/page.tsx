"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Captions,
  Download,
  Languages,
  Plus,
  Save,
  Sparkles,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { apiRequest, mediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { formatTimestampPrecise } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

function CaptionStudioInner() {
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [projectIdDraft, setProjectIdDraft] = React.useState(params.get("projectId") || "");
  const [language, setLanguage] = React.useState("auto");
  const [translateTo, setTranslateTo] = React.useState("Hindi");
  const [segmentsDraft, setSegmentsDraft] = React.useState<any[] | null>(null);
  const [selectedStyleDraft, setSelectedStyleDraft] = React.useState<any>(null);
  const [customStyleName, setCustomStyleName] = React.useState("");
  const [importOpen, setImportOpen] = React.useState(false);
  const [importText, setImportText] = React.useState("");
  const [previewWordMode, setPreviewWordMode] = React.useState(true);

  const { data: projectsData } = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiRequest<{ projects: any[] }>("/api/projects"),
    enabled: Boolean(user),
  });
  const projects = projectsData?.projects || [];
  const projectId = projectIdDraft || projects[0]?.id || "";

  const { data: stylesData } = useQuery({
    queryKey: ["caption-styles"],
    queryFn: () => apiRequest<{ styles: any[] }>("/api/captions/styles"),
    enabled: Boolean(user),
  });
  const styles = stylesData?.styles || [];
  const selectedStyle = selectedStyleDraft || styles[0] || null;

  const { data: trData, refetch: refetchTranscript } = useQuery({
    queryKey: ["transcript", projectId],
    queryFn: () => apiRequest<{ transcript: any; segments: any[] }>(`/api/captions/projects/${projectId}/transcript`),
    enabled: Boolean(projectId && user),
  });

  const segments = segmentsDraft ?? trData?.segments ?? [];
  const setSegments = (updater: any[] | ((prev: any[]) => any[])) => {
    setSegmentsDraft((prev) => {
      const base = prev ?? trData?.segments ?? [];
      return typeof updater === "function" ? updater(base) : updater;
    });
  };
  const setSelectedStyle = (st: any) => setSelectedStyleDraft(st);

  const styleCfg = selectedStyle?.config || {
    fontFamily: "Inter",
    fontSize: 36,
    textColor: "#FFFFFF",
    highlightColor: "#3B82F6",
    backgroundColor: "rgba(0,0,0,0.45)",
    strokeColor: "#000000",
    strokeWidth: 2,
    position: "bottom",
    lineSpacing: 1.2,
    animation: "pop",
    wordByWord: true,
    uppercase: false,
  };

  const updateStyleCfg = (patch: Record<string, any>) => {
    if (!selectedStyle) return;
    setSelectedStyle({
      ...selectedStyle,
      config: { ...styleCfg, ...patch },
    });
  };

  const transcribeNow = async () => {
    if (!projectId) return;
    try {
      await apiRequest(`/api/clipping/projects/${projectId}/transcribe?language=${language}`, {
        method: "POST",
      });
      toast("Transcription job started. Refresh in a few seconds.", "info");
      setTimeout(() => refetchTranscript(), 3000);
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const saveTranscriptEdits = async () => {
    try {
      await apiRequest(`/api/captions/projects/${projectId}/transcript`, {
        method: "PUT",
        body: JSON.stringify({ segments }),
      });
      toast("Transcript saved", "success");
      refetchTranscript();
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const translateTranscript = async () => {
    try {
      await apiRequest(`/api/captions/projects/${projectId}/translate`, {
        method: "POST",
        body: JSON.stringify({ target_language: translateTo }),
      });
      toast(`Translated to ${translateTo}`, "success");
      refetchTranscript();
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const saveCustomStyle = async () => {
    if (!customStyleName.trim()) {
      toast("Enter a style name first", "error");
      return;
    }
    try {
      const res = await apiRequest<{ style: any }>("/api/captions/styles", {
        method: "POST",
        body: JSON.stringify({ name: customStyleName, config: styleCfg }),
      });
      setSelectedStyle(res.style);
      setCustomStyleName("");
      queryClient.invalidateQueries({ queryKey: ["caption-styles"] });
      toast("Custom caption style saved", "success");
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const sampleText =
    segments[0]?.translated_text ||
    segments[0]?.text ||
    "TURN LONG VIDEOS INTO SHORT-FORM GOLD";

  return (
    <AppShell
      title="Caption & Subtitle Studio"
      breadcrumbs={[{ label: "Studio", href: "/dashboard" }, { label: "Caption Studio" }]}
      actions={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)} disabled={!projectId}>
            <Upload className="w-3.5 h-3.5" /> Import SRT/VTT
          </Button>
          {projectId && segments.length > 0 && (
            <>
              <a href={mediaUrl(`/api/captions/projects/${projectId}/export/srt`)} download>
                <Button size="sm" variant="outline">
                  <Download className="w-3.5 h-3.5" /> SRT
                </Button>
              </a>
              <a href={mediaUrl(`/api/captions/projects/${projectId}/export/vtt`)} download>
                <Button size="sm" variant="outline">
                  <Download className="w-3.5 h-3.5" /> VTT
                </Button>
              </a>
            </>
          )}
        </div>
      }
    >
      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left: Presets & Customization */}
        <div className="lg:col-span-5 space-y-4">
          <Card>
            <CardHeader className="py-3.5 flex flex-row items-center justify-between">
              <span className="text-xs font-semibold">Project & Transcription</span>
              {trData?.transcript && <Badge variant="blue">{trData.transcript.provider}</Badge>}
            </CardHeader>
            <CardContent className="space-y-3">
              <Select
                value={projectId}
                onChange={(e) => {
                  setProjectIdDraft(e.target.value);
                  setSegmentsDraft(null);
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </Select>
              <div className="flex gap-2">
                <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="auto">Auto-Detect Speech</option>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                  <option value="hinglish">Hinglish</option>
                </Select>
                <Button onClick={transcribeNow} disabled={!projectId} className="shrink-0">
                  <Sparkles className="w-3.5 h-3.5" /> Transcribe
                </Button>
              </div>
              <div className="flex gap-2 pt-1">
                <Input
                  value={translateTo}
                  onChange={(e) => setTranslateTo(e.target.value)}
                  placeholder="Target language (e.g. Hindi, Spanish)"
                />
                <Button variant="secondary" onClick={translateTranscript} disabled={segments.length === 0}>
                  <Languages className="w-3.5 h-3.5" /> Translate
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold">Caption Presets ({styles.length})</span>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {styles.map((st: any) => (
                  <button
                    key={st.id}
                    onClick={() => setSelectedStyle(st)}
                    className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer transition-all ${
                      selectedStyle?.id === st.id
                        ? "bg-blue-500/15 border-blue-500/40 text-blue-300"
                        : "bg-[var(--bg-secondary)] border-[var(--border-subtle)] hover:border-white/20"
                    }`}
                  >
                    <p className="font-semibold truncate">{st.name}</p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      {st.config?.animation} • {st.config?.wordByWord ? "Word-by-word" : "Sentence"}
                    </p>
                  </button>
                ))}
              </div>

              {/* Style Controls */}
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--border-subtle)]">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Font</label>
                  <Select
                    value={styleCfg.fontFamily}
                    onChange={(e) => updateStyleCfg({ fontFamily: e.target.value })}
                  >
                    <option value="Inter">Inter</option>
                    <option value="Montserrat">Montserrat</option>
                    <option value="Space Grotesk">Space Grotesk</option>
                    <option value="Rubik">Rubik</option>
                    <option value="Georgia">Georgia</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    Size ({styleCfg.fontSize}px)
                  </label>
                  <input
                    type="range"
                    min={18}
                    max={64}
                    value={styleCfg.fontSize}
                    onChange={(e) => updateStyleCfg({ fontSize: Number(e.target.value) })}
                    className="w-full accent-blue-500 mt-2"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Text Color</label>
                  <input
                    type="color"
                    value={styleCfg.textColor}
                    onChange={(e) => updateStyleCfg({ textColor: e.target.value })}
                    className="w-full h-9 rounded-xl bg-transparent cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Highlight Color</label>
                  <input
                    type="color"
                    value={styleCfg.highlightColor}
                    onChange={(e) => updateStyleCfg({ highlightColor: e.target.value })}
                    className="w-full h-9 rounded-xl bg-transparent cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Position</label>
                  <Select
                    value={styleCfg.position}
                    onChange={(e) => updateStyleCfg({ position: e.target.value })}
                  >
                    <option value="bottom">Bottom</option>
                    <option value="center">Center</option>
                    <option value="top">Top</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Animation</label>
                  <Select
                    value={styleCfg.animation}
                    onChange={(e) => updateStyleCfg({ animation: e.target.value })}
                  >
                    <option value="pop">Pop</option>
                    <option value="karaoke">Karaoke</option>
                    <option value="slide_up">Slide Up</option>
                    <option value="glow">Neon Glow</option>
                    <option value="bounce">Bounce</option>
                    <option value="fade">Fade</option>
                  </Select>
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={previewWordMode}
                    onChange={(e) => {
                      setPreviewWordMode(e.target.checked);
                      updateStyleCfg({ wordByWord: e.target.checked });
                    }}
                    className="accent-blue-500"
                  />
                  Word-by-word
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(styleCfg.uppercase)}
                    onChange={(e) => updateStyleCfg({ uppercase: e.target.checked })}
                    className="accent-blue-500"
                  />
                  Uppercase
                </label>
              </div>

              <div className="flex gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <Input
                  placeholder="Save as custom preset..."
                  value={customStyleName}
                  onChange={(e) => setCustomStyleName(e.target.value)}
                />
                <Button size="sm" onClick={saveCustomStyle}>
                  <Save className="w-3.5 h-3.5" /> Save
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Live Preview & Transcript Editor */}
        <div className="lg:col-span-7 space-y-4">
          <Card>
            <CardHeader className="py-3">
              <span className="text-xs font-semibold">Live Caption Style Preview</span>
            </CardHeader>
            <CardContent className="bg-gradient-to-b from-zinc-900 to-black rounded-b-2xl h-44 flex items-center justify-center p-6">
              <div
                style={{
                  fontFamily: styleCfg.fontFamily,
                  fontSize: `${Math.min(34, Math.max(16, styleCfg.fontSize * 0.72))}px`,
                  fontWeight: styleCfg.fontWeight || 700,
                  color: styleCfg.textColor,
                  backgroundColor: styleCfg.backgroundColor,
                  lineHeight: styleCfg.lineSpacing || 1.2,
                  textTransform: styleCfg.uppercase ? "uppercase" : "none",
                  textShadow: `0 2px 10px ${styleCfg.shadowColor || "rgba(0,0,0,0.8)"}`,
                  WebkitTextStroke: styleCfg.strokeWidth ? `${Math.min(2, styleCfg.strokeWidth * 0.5)}px ${styleCfg.strokeColor}` : undefined,
                }}
                className="px-4 py-2 rounded-xl text-center max-w-lg"
              >
                {previewWordMode
                  ? sampleText.split(" ").map((w: string, i: number) => (
                      <span
                        key={i}
                        style={i === 1 ? { color: styleCfg.highlightColor } : undefined}
                        className="mr-1.5 inline-block"
                      >
                        {w}
                      </span>
                    ))
                  : sampleText}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="py-3 flex flex-row items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Captions className="w-4 h-4 text-blue-400" /> Transcript Segments ({segments.length})
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setSegments((prev) => [
                      ...prev,
                      {
                        segment_index: prev.length,
                        speaker: "Speaker 1",
                        start_time: prev.length ? prev[prev.length - 1].end_time : 0,
                        end_time: (prev.length ? prev[prev.length - 1].end_time : 0) + 3,
                        text: "New caption line...",
                      },
                    ])
                  }
                  disabled={!projectId}
                >
                  <Plus className="w-3.5 h-3.5" /> Add Cue
                </Button>
                <Button size="sm" onClick={saveTranscriptEdits} disabled={!projectId}>
                  <Save className="w-3.5 h-3.5" /> Save Transcript
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5 max-h-[460px] overflow-y-auto">
              {segments.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-10 text-center">
                  No transcript segments yet. Click Transcribe, Import SRT/VTT, or Add Cue manually.
                </p>
              ) : (
                segments.map((seg, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <Input
                        value={seg.speaker || "Speaker 1"}
                        onChange={(e) => {
                          const next = [...segments];
                          next[idx] = { ...seg, speaker: e.target.value };
                          setSegments(next);
                        }}
                        className="w-28 h-7 text-xs"
                      />
                      <span className="text-[var(--text-muted)] font-mono">
                        {formatTimestampPrecise(seg.start_time)} → {formatTimestampPrecise(seg.end_time)}
                      </span>
                      <Input
                        type="number"
                        step="0.1"
                        value={seg.start_time}
                        onChange={(e) => {
                          const next = [...segments];
                          next[idx] = { ...seg, start_time: Number(e.target.value) };
                          setSegments(next);
                        }}
                        className="w-20 h-7 text-xs"
                      />
                      <Input
                        type="number"
                        step="0.1"
                        value={seg.end_time}
                        onChange={(e) => {
                          const next = [...segments];
                          next[idx] = { ...seg, end_time: Number(e.target.value) };
                          setSegments(next);
                        }}
                        className="w-20 h-7 text-xs"
                      />
                    </div>
                    <Input
                      value={seg.text}
                      onChange={(e) => {
                        const next = [...segments];
                        next[idx] = { ...seg, text: e.target.value };
                        setSegments(next);
                      }}
                    />
                    {seg.translated_text && (
                      <p className="text-[11px] text-blue-300">Translation: {seg.translated_text}</p>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import SRT or VTT Subtitles">
        <div className="space-y-3">
          <Textarea
            rows={8}
            placeholder={"1\n00:00:00,500 --> 00:00:03,000\nPaste your SRT or WEBVTT file content here..."}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button
              onClick={async () => {
                try {
                  const res = await apiRequest<{ segments_imported: number }>(
                    `/api/captions/projects/${projectId}/import`,
                    { method: "POST", body: JSON.stringify({ content: importText, language: "en" }) }
                  );
                  toast(`Imported ${res.segments_imported} subtitle cues`, "success");
                  setImportOpen(false);
                  setImportText("");
                  refetchTranscript();
                } catch (err: any) {
                  toast(err.message, "error");
                }
              }}
            >
              Import Subtitles
            </Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}

export default function CaptionsPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-[#09090b]" />}>
      <CaptionStudioInner />
    </React.Suspense>
  );
}
