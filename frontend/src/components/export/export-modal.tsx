"use client";

import * as React from "react";
import { Archive, CheckCircle2, Copy, Download, ExternalLink, Loader2, RefreshCw, Share2, Upload, XCircle } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { API_BASE_URL, apiRequest, getStoredToken, mediaUrl } from "@/lib/api";
import { formatBytes } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  clipIds?: string[];
  defaultAspectRatio?: string;
  captionStyleConfig?: Record<string, any>;
}

export function ExportModal({
  open,
  onClose,
  projectId,
  clipIds = [],
  defaultAspectRatio = "9:16",
  captionStyleConfig,
}: ExportModalProps) {
  const [format, setFormat] = React.useState("mp4");
  const [resolution, setResolution] = React.useState("1080p");
  const [fps, setFps] = React.useState(30);
  const [codec, setCodec] = React.useState("h264");
  const [aspectRatioOverride, setAspectRatioOverride] = React.useState<string | null>(null);
  const aspectRatio = aspectRatioOverride ?? defaultAspectRatio;
  const [bitrate, setBitrate] = React.useState("");
  const [watermark, setWatermark] = React.useState(false);
  const [burnCaptions, setBurnCaptions] = React.useState(false);

  const [job, setJob] = React.useState<any>(null);
  const [exportsList, setExportsList] = React.useState<any[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [attachingFile, setAttachingFile] = React.useState(false);
  const attachInputRef = React.useRef<HTMLInputElement>(null);
  const [ytConnected, setYtConnected] = React.useState(false);
  const [ytPrivacy, setYtPrivacy] = React.useState("unlisted");
  const [publishingId, setPublishingId] = React.useState<string | null>(null);
  const [publishedUrls, setPublishedUrls] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (!open) return;
    apiRequest<{ accounts: any[] }>("/api/social/accounts")
      .then((res) => {
        const yt = (res.accounts || []).find((a) => a.platform === "youtube");
        setYtConnected(yt?.status === "connected");
      })
      .catch(() => {});
  }, [open]);

  const publishToYouTube = async (ex: any) => {
    setPublishingId(ex.id);
    try {
      const res = await apiRequest<{ url: string; channel_name?: string }>("/api/social/youtube/publish", {
        method: "POST",
        body: JSON.stringify({
          export_id: ex.id,
          title: ex.title,
          privacy_status: ytPrivacy,
        }),
      });
      setPublishedUrls((prev) => ({ ...prev, [ex.id]: res.url }));
      toast(`Posted to YouTube (${res.channel_name || "Connected Channel"})!`, "success");
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setPublishingId(null);
    }
  };

  const attachSourceVideo = async (file: File) => {
    setAttachingFile(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("project_id", projectId);
      const token = getStoredToken();
      const res = await fetch(`${API_BASE_URL}/api/projects/upload`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || "Failed to attach video file.");
      }
      toast("Source video attached! Starting FFmpeg export...", "success");
      await startExport();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAttachingFile(false);
    }
  };

  React.useEffect(() => {
    if (!job || ["completed", "failed", "cancelled"].includes(job.status)) return;
    const timer = setInterval(async () => {
      try {
        const res = await apiRequest<{ export_job: any; exports: any[] }>(
          `/api/exports/jobs/${job.id}`
        );
        setJob(res.export_job);
        setExportsList(res.exports || []);
        if (res.export_job.status === "completed") {
          toast("Video export complete!", "success");
        }
      } catch {
        // ignore transient poll
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [job]);

  const startExport = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ export_job: any }>("/api/exports", {
        method: "POST",
        body: JSON.stringify({
          project_id: projectId,
          clip_ids: clipIds,
          format,
          resolution,
          fps,
          codec,
          aspect_ratio: aspectRatio,
          bitrate: bitrate.trim() || null,
          watermark,
          burnCaptions,
          captionStyleConfig: captionStyleConfig || null,
        }),
      });
      setJob(res.export_job);
      setExportsList([]);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={clipIds.length > 1 ? `Batch Export (${clipIds.length} Clips)` : "Export Video"}
      subtitle="Render real social-ready video files with FFmpeg using your non-destructive edits."
    >
      {!job ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Container Format
              </label>
              <Select value={format} onChange={(e) => setFormat(e.target.value)}>
                <option value="mp4">MP4 (Universal)</option>
                <option value="mov">MOV (QuickTime)</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Resolution
              </label>
              <Select value={resolution} onChange={(e) => setResolution(e.target.value)}>
                <option value="720p">720p HD</option>
                <option value="1080p">1080p Full HD</option>
                <option value="1440p">1440p QHD (Pro)</option>
                <option value="4k">4K UHD (Pro)</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Frame Rate
              </label>
              <Select value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                <option value={24}>24 FPS (Cinematic)</option>
                <option value={30}>30 FPS (Standard)</option>
                <option value={60}>60 FPS (Smooth)</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Video Codec
              </label>
              <Select value={codec} onChange={(e) => setCodec(e.target.value)}>
                <option value="h264">H.264 (AVC)</option>
                <option value="h265">H.265 (HEVC)</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Aspect Ratio
              </label>
              <Select value={aspectRatio} onChange={(e) => setAspectRatioOverride(e.target.value)}>
                <option value="9:16">9:16 Vertical</option>
                <option value="16:9">16:9 Widescreen</option>
                <option value="1:1">1:1 Square</option>
                <option value="4:5">4:5 Portrait</option>
                <option value="4:3">4:3 Classic</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Custom Bitrate (optional)
              </label>
              <input
                type="text"
                placeholder="e.g. 8M or 5000k"
                value={bitrate}
                onChange={(e) => setBitrate(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={burnCaptions}
                onChange={(e) => setBurnCaptions(e.target.checked)}
                className="accent-blue-500"
              />
              <span>Burn animated/styled subtitles into exported video (when transcript exists)</span>
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={watermark}
                onChange={(e) => setWatermark(e.target.checked)}
                className="accent-blue-500"
              />
              <span>Include ClipAura watermark (enforced automatically on Free plan)</span>
            </label>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 space-y-2">
              <p>{error}</p>
              {error.toLowerCase().includes("youtube") && (
                <div className="pt-1">
                  <input
                    ref={attachInputRef}
                    type="file"
                    accept=".mp4,.mov,.mkv,.webm,.avi"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) attachSourceVideo(f);
                      e.target.value = "";
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={attachingFile}
                    onClick={() => attachInputRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {attachingFile ? "Uploading & Starting Export..." : "Attach Authorized MP4 & Export"}
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={startExport} disabled={submitting}>
              {submitting ? "Queuing Render..." : "Start FFmpeg Export"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium">
                {job.status === "completed" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : job.status === "failed" || job.status === "cancelled" ? (
                  <XCircle className="w-4 h-4 text-red-400" />
                ) : (
                  <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
                )}
                <span className="capitalize">{job.status}</span>
              </div>
              <span className="text-xs text-[var(--text-secondary)]">{job.progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/5 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  job.status === "failed" ? "bg-red-500" : job.status === "completed" ? "bg-emerald-500" : "bg-blue-500"
                }`}
                style={{ width: `${job.progress}%` }}
              />
            </div>
            {job.error_message && <p className="text-xs text-red-400">{job.error_message}</p>}
          </div>

          {exportsList.length > 0 && (
            <div className="space-y-3">
              {exportsList.map((ex) => {
                const rawDirect = String(ex.direct_url || ex.download_url || "");
                const fullDirectUrl = rawDirect.startsWith("http")
                  ? rawDirect
                  : `${API_BASE_URL}${rawDirect.startsWith("/") ? "" : "/"}${rawDirect}`;
                return (
                  <div
                    key={ex.id}
                    className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{ex.title}.{ex.format}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {ex.resolution} • {ex.fps}fps • {ex.aspect_ratio} • {formatBytes(ex.file_size_bytes)} •{" "}
                          {ex.is_permanent ? "Public link" : "Signed link (24h expiry)"}
                        </p>
                      </div>
                    </div>

                    <video
                      controls
                      preload="metadata"
                      src={fullDirectUrl}
                      className="w-full max-h-56 rounded-lg bg-black border border-white/10"
                    />

                    <div className="flex flex-wrap gap-2">
                      <a href={mediaUrl(ex.download_url)} download>
                        <Button size="sm">
                          <Download className="w-3.5 h-3.5" /> Download MP4
                        </Button>
                      </a>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          navigator.clipboard.writeText(fullDirectUrl);
                          toast("Direct video link copied!", "success");
                        }}
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy Direct Link
                      </Button>
                      <a href={fullDirectUrl} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="secondary">
                          <ExternalLink className="w-3.5 h-3.5" /> Open Video
                        </Button>
                      </a>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          if (navigator.share) {
                            await navigator.share({ title: ex.title, url: fullDirectUrl }).catch(() => {});
                          } else {
                            navigator.clipboard.writeText(fullDirectUrl);
                            toast("Share link copied to clipboard", "success");
                          }
                        }}
                      >
                        <Share2 className="w-3.5 h-3.5" /> Share Link
                      </Button>
                      {ytConnected && !publishedUrls[ex.id] && (
                        <div className="flex items-center gap-1.5">
                          <select
                            value={ytPrivacy}
                            onChange={(e) => setYtPrivacy(e.target.value)}
                            className="h-8 px-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[11px] text-white"
                          >
                            <option value="unlisted">Unlisted</option>
                            <option value="public">Public</option>
                            <option value="private">Private</option>
                          </select>
                          <Button
                            size="sm"
                            disabled={publishingId === ex.id}
                            onClick={() => publishToYouTube(ex)}
                          >
                            {publishingId === ex.id ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Posting...
                              </>
                            ) : (
                              <>
                                <Upload className="w-3.5 h-3.5" /> Post to YouTube
                              </>
                            )}
                          </Button>
                        </div>
                      )}
                      {publishedUrls[ex.id] && (
                        <a href={publishedUrls[ex.id]} target="_blank" rel="noreferrer">
                          <Button size="sm">
                            <ExternalLink className="w-3.5 h-3.5" /> View on YouTube
                          </Button>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
              {job.zip_download_url && (
                <a
                  href={mediaUrl(job.zip_download_url)}
                  download
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium hover:bg-emerald-500/25"
                >
                  <Archive className="w-4 h-4" /> Download Batch ZIP
                </a>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            {(job.status === "queued" || job.status === "running") && (
              <Button
                variant="danger"
                onClick={async () => {
                  const res = await apiRequest<{ export_job: any }>(`/api/exports/jobs/${job.id}/cancel`, {
                    method: "POST",
                  });
                  setJob(res.export_job);
                }}
              >
                Cancel Export
              </Button>
            )}
            {job.status === "failed" && (
              <Button
                variant="secondary"
                onClick={async () => {
                  const res = await apiRequest<{ export_job: any }>(`/api/exports/jobs/${job.id}/retry`, {
                    method: "POST",
                  });
                  setJob(res.export_job);
                }}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry
              </Button>
            )}
            <Button variant="ghost" onClick={() => setJob(null)}>
              New Export Settings
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
