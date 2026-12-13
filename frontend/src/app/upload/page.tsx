"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  ExternalLink,
  FileVideo,
  Hash,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import { API_BASE_URL, apiRequest, getStoredToken } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { formatBytes } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

interface QueuedVideo {
  id: string;
  file: File;
  previewUrl: string;
  title: string;
  description: string;
  tags: string;
  privacy: "unlisted" | "public" | "private";
  isShort: boolean;
  status: "ready" | "uploading" | "done" | "error";
  progress: number;
  youtubeUrl?: string;
  error?: string;
  generatingSeo?: boolean;
}

const ACCEPTED_EXTS = [".mp4", ".mov", ".mkv", ".webm", ".avi"];

export default function UploadToYouTubePage() {
  const user = useAuthStore((s) => s.user);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [items, setItems] = React.useState<QueuedVideo[]>([]);
  const itemsRef = React.useRef<QueuedVideo[]>([]);
  const uploadingRef = React.useRef(false);
  const [isBatchUploading, setIsBatchUploading] = React.useState(false);

  const { data: socialData } = useQuery({
    queryKey: ["social-accounts"],
    queryFn: () => apiRequest<{ accounts: any[] }>("/api/social/accounts"),
    enabled: Boolean(user),
  });
  const ytAccount = (socialData?.accounts || []).find((a: any) => a.platform === "youtube");
  const ytConnected = ytAccount?.status === "connected";

  const commitItems = (updater: (prev: QueuedVideo[]) => QueuedVideo[]) => {
    setItems((prev) => {
      const next = updater(prev);
      itemsRef.current = next;
      return next;
    });
  };

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: QueuedVideo[] = [];
    for (const f of Array.from(fileList)) {
      const ext = "." + (f.name.split(".").pop() || "").toLowerCase();
      if (!ACCEPTED_EXTS.includes(ext)) {
        toast(`Unsupported format: ${f.name}`, "error");
        continue;
      }
      const cleanName = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      added.push({
        id: crypto.randomUUID(),
        file: f,
        previewUrl: URL.createObjectURL(f),
        title: cleanName.slice(0, 100) || "Untitled Short",
        description: "#Shorts #Viral",
        tags: "shorts, viral",
        privacy: "unlisted",
        isShort: true,
        status: "ready",
        progress: 0,
      });
    }
    if (added.length > 0) {
      commitItems((prev) => [...prev, ...added]);
      toast(`Added ${added.length} video${added.length > 1 ? "s" : ""} to upload queue`, "info");
    }
  };

  const removeItem = (id: string) => {
    const found = itemsRef.current.find((i) => i.id === id);
    if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl);
    commitItems((prev) => prev.filter((i) => i.id !== id));
  };

  const updateItem = (id: string, patch: Partial<QueuedVideo>) => {
    commitItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  };

  const generateSeoForItem = async (item: QueuedVideo) => {
    updateItem(item.id, { generatingSeo: true });
    try {
      const res = await apiRequest<{ seo: { title: string; description: string; tags: string[] } }>(
        "/api/social/youtube/generate-seo",
        {
          method: "POST",
          body: JSON.stringify({
            filename: item.file.name,
            title: item.title,
            topic: item.description || item.title,
          }),
        }
      );
      updateItem(item.id, {
        title: res.seo.title || item.title,
        description: res.seo.description || item.description,
        tags: Array.isArray(res.seo.tags) ? res.seo.tags.join(", ") : item.tags,
        generatingSeo: false,
      });
      toast("Generated viral title, #hashtags & tags!", "success");
    } catch (err: any) {
      updateItem(item.id, { generatingSeo: false });
      toast(err.message, "error");
    }
  };

  const uploadSingleItem = (item: QueuedVideo): Promise<void> => {
    return new Promise((resolve) => {
      updateItem(item.id, { status: "uploading", progress: 5, error: undefined });

      const form = new FormData();
      form.append("file", item.file);
      form.append("title", item.title.trim() || item.file.name);
      form.append("description", item.description);
      form.append("tags", item.tags);
      form.append("privacy_status", item.privacy);
      form.append("is_short", String(item.isShort));

      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_BASE_URL}/api/social/youtube/publish-file`);
      const token = getStoredToken();
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.min(92, Math.round((ev.loaded / ev.total) * 90));
          updateItem(item.id, { progress: pct });
        }
      };

      xhr.onload = () => {
        try {
          const body = JSON.parse(xhr.responseText || "{}");
          if (xhr.status >= 200 && xhr.status < 300) {
            updateItem(item.id, {
              status: "done",
              progress: 100,
              youtubeUrl: body.url,
            });
            toast(`Uploaded "${item.title}" to YouTube!`, "success");
          } else {
            const msg = body.detail || `Upload failed (${xhr.status})`;
            updateItem(item.id, { status: "error", error: msg });
            toast(msg, "error");
          }
        } catch {
          updateItem(item.id, { status: "error", error: "Invalid server response" });
        }
        resolve();
      };

      xhr.onerror = () => {
        updateItem(item.id, { status: "error", error: "Network error during upload" });
        toast(`Network error uploading "${item.title}"`, "error");
        resolve();
      };

      xhr.send(form);
    });
  };

  const uploadAllQueued = async () => {
    if (!ytConnected) {
      toast("Connect your YouTube channel in Settings first.", "error");
      return;
    }
    if (uploadingRef.current) return;
    uploadingRef.current = true;
    setIsBatchUploading(true);
    try {
      while (true) {
        const next = itemsRef.current.find((i) => i.status === "ready");
        if (!next) break;
        await uploadSingleItem(next);
      }
    } finally {
      uploadingRef.current = false;
      setIsBatchUploading(false);
    }
  };

  const readyCount = items.filter((i) => i.status === "ready").length;
  const doneCount = items.filter((i) => i.status === "done").length;

  return (
    <AppShell
      title="Upload to YouTube"
      breadcrumbs={[{ label: "Studio", href: "/dashboard" }, { label: "Upload" }]}
      actions={
        <div className="flex items-center gap-2">
          {doneCount > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                itemsRef.current
                  .filter((i) => i.status === "done")
                  .forEach((i) => i.previewUrl && URL.revokeObjectURL(i.previewUrl));
                commitItems((prev) => prev.filter((i) => i.status !== "done"));
              }}
            >
              Clear Uploaded ({doneCount})
            </Button>
          )}
          {readyCount > 0 && (
            <Button size="sm" disabled={!ytConnected || isBatchUploading} onClick={uploadAllQueued}>
              {isBatchUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading...
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" /> Upload All ({readyCount})
                </>
              )}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5 max-w-5xl mx-auto">
        {/* Connected Channel Status */}
        <Card className="rounded-3xl p-1">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold">YouTube Direct Multi-Uploader</p>
                  <Badge variant={ytConnected ? "green" : "amber"}>
                    {ytConnected ? `Connected: ${ytAccount.account_name || "YouTube"}` : "Not Connected"}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Select multiple existing Shorts or videos, edit their viral titles, #hashtags & tags, and publish them all directly to your YouTube channel.
                </p>
              </div>
            </div>
            {!ytConnected && (
              <Link href="/settings" className="shrink-0">
                <Button size="sm">Connect YouTube</Button>
              </Link>
            )}
          </CardContent>
        </Card>

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            addFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-3xl border-2 border-dashed p-10 text-center cursor-pointer transition-all ${
            dragOver
              ? "border-white bg-white/[0.06]"
              : "border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 hover:border-white/30"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/mp4,video/quicktime,video/x-matroska,video/webm,video/x-msvideo,.mp4,.mov,.mkv,.webm,.avi"
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <UploadCloud className="w-10 h-10 mx-auto mb-3 text-white/70" />
          <p className="text-sm font-semibold text-white">
            Drop multiple Shorts or Videos here, or click to browse
          </p>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Supports MP4, MOV, MKV, WebM, AVI • Edit title, description & tags per video before uploading
          </p>
        </div>

        {/* Queued Videos List */}
        {items.length > 0 && (
          <div className="space-y-4">
            {items.map((item) => (
              <Card key={item.id} className="rounded-3xl p-1">
                <CardHeader className="pb-2 flex flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileVideo className="w-4 h-4 text-white/70 shrink-0" />
                    <span className="text-xs font-medium text-[var(--text-secondary)] truncate">
                      {item.file.name} • {formatBytes(item.file.size)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === "ready" && <Badge variant="neutral">Ready</Badge>}
                    {item.status === "uploading" && <Badge variant="blue">Uploading ({item.progress}%)</Badge>}
                    {item.status === "done" && <Badge variant="green">Uploaded</Badge>}
                    {item.status === "error" && <Badge variant="red">Failed</Badge>}
                    <button
                      type="button"
                      disabled={item.status === "uploading"}
                      onClick={() => removeItem(item.id)}
                      className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-white hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                      title="Remove from queue"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </CardHeader>

                <CardContent className="grid md:grid-cols-12 gap-4 items-start">
                  {/* Preview */}
                  <div className="md:col-span-3">
                    <video
                      controls
                      preload="metadata"
                      src={item.previewUrl}
                      className="w-full aspect-[9/16] max-h-64 rounded-2xl bg-black border border-white/10 object-contain"
                    />
                  </div>

                  {/* Metadata & Actions */}
                  <div className="md:col-span-9 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-white/80 flex items-center gap-1.5">
                        <Hash className="w-3.5 h-3.5" /> Video Details & Viral SEO
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={item.generatingSeo || item.status === "uploading" || item.status === "done"}
                        onClick={() => generateSeoForItem(item)}
                        className="h-7 px-3 rounded-full text-[11px]"
                      >
                        {item.generatingSeo ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        AI Viral Title & Tags
                      </Button>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Title
                      </label>
                      <Input
                        disabled={item.status === "uploading" || item.status === "done"}
                        value={item.title}
                        onChange={(e) => updateItem(item.id, { title: e.target.value })}
                        placeholder="Enter viral YouTube title..."
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Description & #Hashtags
                      </label>
                      <Textarea
                        rows={3}
                        disabled={item.status === "uploading" || item.status === "done"}
                        value={item.description}
                        onChange={(e) => updateItem(item.id, { description: e.target.value })}
                        placeholder="Write description + #Shorts #Viral..."
                        className="min-h-[72px]"
                      />
                    </div>

                    <div className="grid sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-7">
                        <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                          Tags (comma-separated)
                        </label>
                        <Input
                          disabled={item.status === "uploading" || item.status === "done"}
                          value={item.tags}
                          onChange={(e) => updateItem(item.id, { tags: e.target.value })}
                          placeholder="shorts, gaming, funny moments"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                          Visibility
                        </label>
                        <Select
                          disabled={item.status === "uploading" || item.status === "done"}
                          value={item.privacy}
                          onChange={(e) =>
                            updateItem(item.id, {
                              privacy: e.target.value as "unlisted" | "public" | "private",
                            })
                          }
                        >
                          <option value="unlisted">Unlisted</option>
                          <option value="public">Public</option>
                          <option value="private">Private</option>
                        </Select>
                      </div>

                      <div className="sm:col-span-2 flex items-end">
                        <button
                          type="button"
                          disabled={item.status === "uploading" || item.status === "done"}
                          onClick={() => updateItem(item.id, { isShort: !item.isShort })}
                          className={`w-full h-10 rounded-2xl border text-[11px] font-semibold cursor-pointer transition-colors ${
                            item.isShort
                              ? "bg-white text-[#09090b] border-white"
                              : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                          }`}
                        >
                          {item.isShort ? "#Shorts ✓" : "Regular"}
                        </button>
                      </div>
                    </div>

                    {item.status === "uploading" && (
                      <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-white transition-all duration-300"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    )}

                    {item.status === "error" && item.error && (
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-[11px]">
                        <span className="flex items-center gap-1.5">
                          <XCircle className="w-3.5 h-3.5 shrink-0" /> {item.error}
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void uploadSingleItem(item)}
                          className="h-7 px-3 rounded-lg text-[11px]"
                        >
                          Retry
                        </Button>
                      </div>
                    )}

                    {item.status === "done" && item.youtubeUrl && (
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px]">
                        <span className="flex items-center gap-1.5 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Published to YouTube!
                        </span>
                        <a
                          href={item.youtubeUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-white underline underline-offset-4 font-semibold"
                        >
                          <ExternalLink className="w-3 h-3" /> Watch on YouTube
                        </a>
                      </div>
                    )}

                    {item.status === "ready" && (
                      <div className="flex justify-end pt-1">
                        <Button
                          size="sm"
                          disabled={!ytConnected || isBatchUploading}
                          onClick={() => void uploadSingleItem(item)}
                          className="rounded-xl"
                        >
                          <Upload className="w-3.5 h-3.5" /> Upload This Video
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
