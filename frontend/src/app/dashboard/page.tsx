"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Download,
  Film,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Plus,
  Scissors,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { UploadModal } from "@/components/upload/upload-modal";
import { apiRequest, mediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { formatBytes, formatDuration, formatRelativeDate } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

export default function DashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, activeWorkspaceId } = useAuthStore();

  const [view, setView] = React.useState<"grid" | "list">("grid");
  const [search, setSearch] = React.useState("");
  const [folder, setFolder] = React.useState("All Projects");
  const [favoritesOnly, setFavoritesOnly] = React.useState(false);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [newProjOpen, setNewProjOpen] = React.useState(false);
  const [newTitle, setNewTitle] = React.useState("");
  const [newFolder, setNewFolder] = React.useState("All Projects");

  const { data: projectsData } = useQuery({
    queryKey: ["projects", search, folder, favoritesOnly, activeWorkspaceId],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set("search", search);
      if (folder !== "All Projects") qs.set("folder", folder);
      if (favoritesOnly) qs.set("favorites_only", "true");
      if (activeWorkspaceId) qs.set("workspace_id", activeWorkspaceId);
      return apiRequest<{ projects: any[]; folders: string[] }>(`/api/projects?${qs.toString()}`);
    },
    enabled: Boolean(user),
  });

  const { data: analyticsData } = useQuery({
    queryKey: ["analytics", 30],
    queryFn: () => apiRequest<any>("/api/analytics?days=30"),
    enabled: Boolean(user),
  });

  const projects = projectsData?.projects || [];
  const folders = projectsData?.folders || ["All Projects", "Podcasts", "YouTube", "Client Work"];
  const summary = analyticsData?.summary || {};
  const recentExports = analyticsData?.recent_exports || [];
  const recentJobs = analyticsData?.recent_jobs || [];

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ project: any }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle,
          folder: newFolder,
          workspace_id: activeWorkspaceId,
        }),
      });
      setNewTitle("");
      setNewProjOpen(false);
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast(`Project "${res.project.title}" created`, "success");
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const toggleFavorite = async (p: any) => {
    await apiRequest(`/api/projects/${p.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_favorite: !p.is_favorite }),
    });
    queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  const deleteProject = async (p: any) => {
    await apiRequest(`/api/projects/${p.id}`, { method: "DELETE" });
    queryClient.invalidateQueries({ queryKey: ["projects"] });
    queryClient.invalidateQueries({ queryKey: ["analytics"] });
    toast(`Deleted "${p.title}"`, "info");
  };

  return (
    <AppShell
      title="Dashboard"
      breadcrumbs={[{ label: "CLIPFORGE" }, { label: "Dashboard" }]}
      actions={
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setNewProjOpen(true)}>
            <Plus className="w-3.5 h-3.5" /> New Project
          </Button>
          <Button size="sm" onClick={() => setUploadOpen(true)}>
            <Upload className="w-3.5 h-3.5" /> Upload Video
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Welcome Banner */}
        <div className="rounded-2xl p-6 bg-gradient-to-r from-blue-500/12 via-[#15171e] to-[#15171e] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">
              Welcome back, {user?.full_name || user?.email?.split("@")[0]}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              One Long Video. Endless Viral Moments. Upload footage to detect highlights, generate captions, and export social clips.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="w-3.5 h-3.5" /> Upload Video
            </Button>
            <Link href="/clipping">
              <Button size="sm" variant="secondary">
                <Sparkles className="w-3.5 h-3.5" /> AI Studio
              </Button>
            </Link>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: "Videos Uploaded", value: summary.total_videos_uploaded ?? 0, icon: Video },
            { label: "Clips Generated", value: summary.total_clips_generated ?? 0, icon: Scissors },
            { label: "Total Exports", value: summary.total_exports ?? 0, icon: Download },
            {
              label: "Storage Used",
              value: `${formatBytes(summary.storage_used_bytes)} / ${summary.storage_limit_mb ?? 1024} MB`,
              icon: HardDrive,
            },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label}>
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-[11px] text-[var(--text-muted)]">{stat.label}</p>
                    <p className="text-lg font-semibold mt-1">{stat.value}</p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-blue-500/12 border border-blue-500/20 flex items-center justify-center">
                    <Icon className="w-4 h-4 text-blue-400" />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Filter & Folder Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {folders.map((f) => (
              <button
                key={f}
                onClick={() => setFolder(f)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                  folder === f
                    ? "bg-blue-500/15 text-blue-400 border border-blue-500/25"
                    : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                {f}
              </button>
            ))}
            <button
              onClick={() => setFavoritesOnly((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer flex items-center gap-1.5 border ${
                favoritesOnly
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                  : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]"
              }`}
            >
              <Star className="w-3.5 h-3.5" /> Favorites
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <Input
                placeholder="Search projects..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8"
              />
            </div>
            <div className="flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
              <button
                onClick={() => setView("grid")}
                className={`p-1.5 rounded-lg cursor-pointer ${view === "grid" ? "bg-white/10 text-white" : "text-[var(--text-muted)]"}`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setView("list")}
                className={`p-1.5 rounded-lg cursor-pointer ${view === "list" ? "bg-white/10 text-white" : "text-[var(--text-muted)]"}`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Projects Grid / List */}
        {projects.length === 0 ? (
          <Card>
            <CardContent className="py-14 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center mx-auto">
                <Film className="w-6 h-6 text-blue-400" />
              </div>
              <p className="text-sm font-medium">No projects yet</p>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
                Upload a long-form video or create an empty project to get started with AI clipping and editing.
              </p>
              <Button size="sm" onClick={() => setUploadOpen(true)}>
                <Upload className="w-3.5 h-3.5" /> Upload Your First Video
              </Button>
            </CardContent>
          </Card>
        ) : view === "grid" ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p) => (
              <Card key={p.id} className="overflow-hidden group">
                <div className="relative aspect-video bg-[var(--bg-secondary)] overflow-hidden">
                  {p.thumbnail_url ? (
                    <img
                      src={mediaUrl(p.thumbnail_url)}
                      alt={p.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
                      <Film className="w-8 h-8 opacity-40" />
                    </div>
                  )}
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                    <Badge variant={p.status === "ready" ? "green" : p.status === "processing" ? "blue" : p.status === "failed" ? "red" : "neutral"}>
                      {p.status}
                    </Badge>
                    <Badge>{p.aspect_ratio}</Badge>
                  </div>
                  <button
                    onClick={() => toggleFavorite(p)}
                    className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-black/50 backdrop-blur-sm text-white/70 hover:text-amber-400 cursor-pointer"
                  >
                    <Star className={`w-3.5 h-3.5 ${p.is_favorite ? "fill-amber-400 text-amber-400" : ""}`} />
                  </button>
                  <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/70 text-[11px] font-mono text-white">
                    {formatDuration(p.duration_seconds)}
                  </div>
                </div>
                <CardContent className="p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold truncate">{p.title}</h3>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {p.clips_count} clips • {p.folder} • {formatRelativeDate(p.updated_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    <Link href={`/clipping?projectId=${p.id}`} className="flex-1">
                      <Button size="sm" variant="secondary" className="w-full">
                        <Sparkles className="w-3 h-3" /> Clip
                      </Button>
                    </Link>
                    <Link href={`/editor?projectId=${p.id}`} className="flex-1">
                      <Button size="sm" className="w-full">
                        <Scissors className="w-3 h-3" /> Edit
                      </Button>
                    </Link>
                    <Button size="sm" variant="ghost" onClick={() => deleteProject(p)} title="Delete">
                      <Trash2 className="w-3.5 h-3.5 text-red-400" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <Card>
            <div className="divide-y divide-[var(--border-subtle)]">
              {projects.map((p) => (
                <div key={p.id} className="p-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-16 h-10 rounded-lg bg-[var(--bg-secondary)] overflow-hidden shrink-0 flex items-center justify-center">
                      {p.thumbnail_url ? (
                        <img src={mediaUrl(p.thumbnail_url)} alt={p.title} className="w-full h-full object-cover" />
                      ) : (
                        <Film className="w-4 h-4 text-[var(--text-muted)]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{p.title}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {formatDuration(p.duration_seconds)} • {p.clips_count} clips • {formatRelativeDate(p.updated_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant={p.status === "ready" ? "green" : "neutral"}>{p.status}</Badge>
                    <Link href={`/clipping?projectId=${p.id}`}>
                      <Button size="sm" variant="secondary">Clip</Button>
                    </Link>
                    <Link href={`/editor?projectId=${p.id}`}>
                      <Button size="sm">Edit</Button>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Processing Activity & Recent Exports */}
        <div className="grid lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between py-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Activity className="w-4 h-4 text-blue-400" /> Processing Activity
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {recentJobs.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">No processing jobs yet.</p>
              ) : (
                recentJobs.slice(0, 5).map((j: any) => (
                  <div key={j.id} className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-secondary)] text-xs">
                    <div>
                      <p className="font-medium capitalize">{j.job_type.replace("_", " ")}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">{j.current_stage}</p>
                    </div>
                    <Badge variant={j.status === "completed" ? "green" : j.status === "failed" ? "red" : "blue"}>
                      {j.status} ({j.progress}%)
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between py-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Download className="w-4 h-4 text-blue-400" /> Recent Exports
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {recentExports.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">No exports yet.</p>
              ) : (
                recentExports.slice(0, 5).map((ex: any) => (
                  <div key={ex.id} className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-secondary)] text-xs">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{ex.title}.{ex.format}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {ex.resolution} • {ex.aspect_ratio} • {formatBytes(ex.file_size_bytes)}
                      </p>
                    </div>
                    <a
                      href={mediaUrl(ex.download_url)}
                      download
                      className="px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 font-medium"
                    >
                      Download
                    </a>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(p) => {
          queryClient.invalidateQueries({ queryKey: ["projects"] });
          queryClient.invalidateQueries({ queryKey: ["analytics"] });
          router.push(`/clipping?projectId=${p.id}`);
        }}
      />

      <Modal open={newProjOpen} onClose={() => setNewProjOpen(false)} title="Create New Project">
        <form onSubmit={handleCreateProject} className="space-y-4">
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Project Title</label>
            <Input
              required
              placeholder="Podcast Episode #52"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Folder</label>
            <Select value={newFolder} onChange={(e) => setNewFolder(e.target.value)}>
              {folders.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setNewProjOpen(false)}>Cancel</Button>
            <Button type="submit"><FolderPlus className="w-3.5 h-3.5" /> Create</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
