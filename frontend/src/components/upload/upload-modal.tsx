"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, FileVideo, Link2, RefreshCw, UploadCloud, X } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { apiRequest, uploadVideoWithProgress } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { formatBytes } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

const ACCEPTED_EXTS = [".mp4", ".mov", ".mkv", ".webm", ".avi"];

interface UploadQueueItem {
  id: string;
  file: File;
  title: string;
  progress: number;
  status: "queued" | "uploading" | "done" | "error" | "cancelled";
  error?: string;
  abort?: () => void;
  project?: any;
}

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded?: (project: any) => void;
}

export function UploadModal({ open, onClose, onUploaded }: UploadModalProps) {
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const [tab, setTab] = React.useState<"file" | "url">("file");
  const [dragOver, setDragOver] = React.useState(false);
  const [folder, setFolder] = React.useState("All Projects");
  const [aspectRatio, setAspectRatio] = React.useState("9:16");
  const [queue, setQueue] = React.useState<UploadQueueItem[]>([]);

  const [urlValue, setUrlValue] = React.useState("");
  const [urlTitle, setUrlTitle] = React.useState("");
  const [urlAuthorized, setUrlAuthorized] = React.useState(false);
  const [urlLoading, setUrlLoading] = React.useState(false);
  const [urlError, setUrlError] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const validateFile = (f: File): string | null => {
    const ext = "." + (f.name.split(".").pop() || "").toLowerCase();
    if (!ACCEPTED_EXTS.includes(ext)) {
      return `Unsupported format (${ext}). Supported: MP4, MOV, MKV, WebM, AVI.`;
    }
    if (f.size <= 0) return "File is empty.";
    return null;
  };

  const startUploadItem = React.useCallback(
    (item: UploadQueueItem) => {
      const err = validateFile(item.file);
      if (err) {
        setQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: "error", error: err } : x)));
        return;
      }

      const { promise, abort } = uploadVideoWithProgress(
        item.file,
        {
          title: item.title,
          folder,
          aspect_ratio: aspectRatio,
          workspace_id: activeWorkspaceId || undefined,
        },
        (pct) => {
          setQueue((q) => q.map((x) => (x.id === item.id ? { ...x, progress: pct } : x)));
        }
      );

      setQueue((q) =>
        q.map((x) => (x.id === item.id ? { ...x, status: "uploading", error: undefined, abort } : x))
      );

      promise
        .then((res) => {
          setQueue((q) =>
            q.map((x) =>
              x.id === item.id ? { ...x, status: "done", progress: 100, project: res.project } : x
            )
          );
          toast(`Uploaded "${res.project.title}"`, "success");
          if (onUploaded) onUploaded(res.project);
        })
        .catch((e) => {
          const cancelled = e.status === 499;
          setQueue((q) =>
            q.map((x) =>
              x.id === item.id
                ? { ...x, status: cancelled ? "cancelled" : "error", error: e.message }
                : x
            )
          );
        });
    },
    [folder, aspectRatio, activeWorkspaceId, onUploaded]
  );

  const addFiles = (files: FileList | File[]) => {
    const items: UploadQueueItem[] = Array.from(files).map((f) => ({
      id: `${Date.now()}_${Math.random()}`,
      file: f,
      title: f.name.replace(/\.[^/.]+$/, ""),
      progress: 0,
      status: "queued",
    }));
    setQueue((prev) => [...prev, ...items]);
    items.forEach((it) => startUploadItem(it));
  };

  const handleUrlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setUrlLoading(true);
    try {
      const res = await apiRequest<{ project: any }>("/api/projects/import-url", {
        method: "POST",
        body: JSON.stringify({
          url: urlValue,
          title: urlTitle || undefined,
          folder,
          aspect_ratio: aspectRatio,
          authorized_confirmed: urlAuthorized,
        }),
      });
      toast(`Imported "${res.project.title}"`, "success");
      setUrlValue("");
      setUrlTitle("");
      if (onUploaded) onUploaded(res.project);
      onClose();
    } catch (err: any) {
      setUrlError(err.message);
    } finally {
      setUrlLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload Video"
      subtitle="Upload long-form footage (MP4, MOV, MKV, WebM, AVI) to create a project automatically."
      maxWidth="max-w-2xl"
    >
      <div className="flex items-center gap-2 mb-4 border-b border-[var(--border-subtle)] pb-3">
        <button
          onClick={() => setTab("file")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            tab === "file" ? "bg-blue-500/15 text-blue-400" : "text-[var(--text-secondary)] hover:text-white"
          }`}
        >
          File Upload (Multi-file)
        </button>
        <button
          onClick={() => setTab("url")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            tab === "url" ? "bg-blue-500/15 text-blue-400" : "text-[var(--text-secondary)] hover:text-white"
          }`}
        >
          Authorized URL Import
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Project Folder
          </label>
          <Select value={folder} onChange={(e) => setFolder(e.target.value)}>
            <option value="All Projects">All Projects</option>
            <option value="Podcasts">Podcasts</option>
            <option value="YouTube">YouTube</option>
            <option value="Client Work">Client Work</option>
          </Select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Target Aspect Ratio
          </label>
          <Select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
            <option value="9:16">9:16 Vertical (Shorts / Reels / TikTok)</option>
            <option value="16:9">16:9 Landscape (YouTube)</option>
            <option value="1:1">1:1 Square (LinkedIn / Feed)</option>
            <option value="4:5">4:5 Portrait (Instagram)</option>
          </Select>
        </div>
      </div>

      {tab === "file" ? (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-all ${
              dragOver
                ? "border-blue-500 bg-blue-500/10"
                : "border-[var(--border-strong)] hover:border-blue-500/50 bg-[var(--bg-secondary)]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_EXTS.join(",")}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <div className="w-12 h-12 rounded-2xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center mx-auto mb-3">
              <UploadCloud className="w-6 h-6 text-blue-400" />
            </div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Drag & drop videos here, or click to browse
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Supports MP4, MOV, MKV, WebM, AVI • Automatic FFmpeg metadata & thumbnail extraction
            </p>
          </div>

          {queue.length > 0 && (
            <div className="space-y-2.5 max-h-56 overflow-y-auto">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileVideo className="w-4 h-4 text-blue-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{item.file.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {formatBytes(item.file.size)} •{" "}
                          {item.status === "uploading"
                            ? `${item.progress}%`
                            : item.status === "done"
                            ? "Ready"
                            : item.status}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {item.status === "uploading" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => item.abort?.()}
                        >
                          <X className="w-3.5 h-3.5" /> Cancel
                        </Button>
                      )}
                      {(item.status === "error" || item.status === "cancelled") && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => startUploadItem(item)}
                        >
                          <RefreshCw className="w-3 h-3" /> Retry
                        </Button>
                      )}
                      {item.status === "done" && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        item.status === "error" ? "bg-red-500" : item.status === "done" ? "bg-emerald-500" : "bg-blue-500"
                      }`}
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                  {item.error && (
                    <p className="text-[11px] text-red-400 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" /> {item.error}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleUrlImport} className="space-y-3">
          <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-[11px] text-blue-200 leading-relaxed">
            <strong>Supported Links:</strong> Paste a <strong>YouTube link</strong> (<code>youtube.com/watch?v=...</code> or <code>youtu.be/...</code>) to preview with the official YouTube Embed player and analyze highlights with Gemini AI, or paste a direct video URL ending in <code className="text-white">.mp4</code> / <code className="text-white">.mov</code> / <code className="text-white">.webm</code> for full FFmpeg editing &amp; export.
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Direct Authorized Video URL
            </label>
            <div className="relative">
              <Link2 className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <Input
                required
                type="url"
                placeholder="https://cdn.example.com/my-podcast-episode.mp4"
                value={urlValue}
                onChange={(e) => setUrlValue(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Project Title (optional)
            </label>
            <Input
              placeholder="Episode 42 — Founder Interview"
              value={urlTitle}
              onChange={(e) => setUrlTitle(e.target.value)}
            />
          </div>
          <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <input
              type="checkbox"
              checked={urlAuthorized}
              onChange={(e) => setUrlAuthorized(e.target.checked)}
              className="mt-0.5 accent-blue-500"
            />
            <span>
              I confirm I own or have explicit permission to import and process this media file. Third-party protected platform URLs are not bypassed.
            </span>
          </label>
          {urlError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 space-y-2">
              <p>{urlError}</p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setUrlError(null);
                  setTab("file");
                }}
              >
                Switch to File Upload
              </Button>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={urlLoading || !urlAuthorized}>
              {urlLoading ? "Importing..." : "Import Media"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
