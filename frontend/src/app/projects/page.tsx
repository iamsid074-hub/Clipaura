"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Captions,
  Film,
  Image as ImageIcon,
  Scissors,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { UploadModal } from "@/components/upload/upload-modal";
import { apiRequest, mediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { formatBytes, formatDuration, formatRelativeDate } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

export default function ProjectsPage() {
  const queryClient = useQueryClient();
  const { user, activeWorkspaceId } = useAuthStore();
  const [search, setSearch] = React.useState("");
  const [folder, setFolder] = React.useState("All Projects");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [uploadOpen, setUploadOpen] = React.useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["projects", "all", search, folder, statusFilter, activeWorkspaceId],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set("search", search);
      if (folder !== "All Projects") qs.set("folder", folder);
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (activeWorkspaceId) qs.set("workspace_id", activeWorkspaceId);
      return apiRequest<{ projects: any[]; folders: string[] }>(`/api/projects?${qs.toString()}`);
    },
    enabled: Boolean(user),
  });

  const projects = data?.projects || [];
  const folders = data?.folders || ["All Projects"];

  return (
    <AppShell
      title="My Projects"
      breadcrumbs={[{ label: "Studio" }, { label: "My Projects" }]}
      actions={
        <Button size="sm" onClick={() => setUploadOpen(true)}>
          <Upload className="w-3.5 h-3.5" /> Upload Video
        </Button>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
            <Input
              placeholder="Search by project title..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          <Select value={folder} onChange={(e) => setFolder(e.target.value)} className="w-44">
            {folders.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </Select>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-40">
            <option value="all">All Statuses</option>
            <option value="ready">Ready</option>
            <option value="processing">Processing</option>
            <option value="draft">Draft</option>
            <option value="failed">Failed</option>
          </Select>
        </div>

        {isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading projects...</p>
        ) : projects.length === 0 ? (
          <Card>
            <CardContent className="py-16 text-center space-y-3">
              <Film className="w-8 h-8 text-blue-400 mx-auto opacity-70" />
              <p className="text-sm font-medium">No matching projects found</p>
              <Button size="sm" onClick={() => setUploadOpen(true)}>Upload Video</Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p) => (
              <Card key={p.id} className="overflow-hidden">
                <div className="relative aspect-video bg-[var(--bg-secondary)]">
                  {p.thumbnail_url ? (
                    <img src={mediaUrl(p.thumbnail_url)} alt={p.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
                      <Film className="w-7 h-7 opacity-40" />
                    </div>
                  )}
                  <div className="absolute top-2.5 left-2.5 flex gap-1.5">
                    <Badge variant={p.status === "ready" ? "green" : "neutral"}>{p.status}</Badge>
                    {p.metadata?.width ? (
                      <Badge>{p.metadata.width}×{p.metadata.height}</Badge>
                    ) : null}
                  </div>
                  <button
                    onClick={async () => {
                      await apiRequest(`/api/projects/${p.id}`, {
                        method: "PATCH",
                        body: JSON.stringify({ is_favorite: !p.is_favorite }),
                      });
                      queryClient.invalidateQueries({ queryKey: ["projects"] });
                    }}
                    className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-black/60 text-white/75 cursor-pointer"
                  >
                    <Star className={`w-3.5 h-3.5 ${p.is_favorite ? "fill-amber-400 text-amber-400" : ""}`} />
                  </button>
                  <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-[11px] font-mono">
                    {formatDuration(p.duration_seconds)}
                  </span>
                </div>
                <CardContent className="p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold truncate">{p.title}</h3>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {p.clips_count} clips • {formatBytes(p.source_video?.file_size_bytes)} • {formatRelativeDate(p.updated_at)}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Link href={`/clipping?projectId=${p.id}`}>
                      <Button size="sm" variant="secondary" className="w-full">
                        <Sparkles className="w-3 h-3" /> AI Clip
                      </Button>
                    </Link>
                    <Link href={`/editor?projectId=${p.id}`}>
                      <Button size="sm" className="w-full">
                        <Scissors className="w-3 h-3" /> Editor
                      </Button>
                    </Link>
                    <Link href={`/captions?projectId=${p.id}`}>
                      <Button size="sm" variant="ghost" className="w-full">
                        <Captions className="w-3 h-3" /> Captions
                      </Button>
                    </Link>
                    <Link href={`/thumbnails?projectId=${p.id}`}>
                      <Button size="sm" variant="ghost" className="w-full">
                        <ImageIcon className="w-3 h-3" /> Thumbnail
                      </Button>
                    </Link>
                  </div>
                  <div className="flex justify-end pt-1 border-t border-[var(--border-subtle)]">
                    <button
                      onClick={async () => {
                        await apiRequest(`/api/projects/${p.id}`, { method: "DELETE" });
                        queryClient.invalidateQueries({ queryKey: ["projects"] });
                        toast("Project deleted", "info");
                      }}
                      className="text-[11px] text-red-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Delete Project
                    </button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => queryClient.invalidateQueries({ queryKey: ["projects"] })}
      />
    </AppShell>
  );
}
