"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Layers, Plus, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { toast } from "@/components/ui/toast";

const TEMPLATE_CATEGORIES = [
  "all",
  "Podcast",
  "Gaming",
  "Educational",
  "Motivation",
  "Business",
  "Interview",
  "Reaction",
  "Fitness",
  "Cinematic",
  "News",
];

export default function TemplatesPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [category, setCategory] = React.useState("all");
  const [selectedProjectOverride, setSelectedProjectOverride] = React.useState("");
  const [createOpen, setCreateOpen] = React.useState(false);

  const [newName, setNewName] = React.useState("");
  const [newCategory, setNewCategory] = React.useState("Podcast");
  const [newRatio, setNewRatio] = React.useState("9:16");
  const [newCaptionKey, setNewCaptionKey] = React.useState("bold_creator");
  const [newAnim, setNewAnim] = React.useState("pop");
  const [newDesc, setNewDesc] = React.useState("");

  const { data: tplData } = useQuery({
    queryKey: ["templates", category],
    queryFn: () => apiRequest<{ templates: any[] }>(`/api/templates?category=${encodeURIComponent(category)}`),
    enabled: Boolean(user),
  });

  const { data: projData } = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiRequest<{ projects: any[] }>("/api/projects"),
    enabled: Boolean(user),
  });

  const projects = projData?.projects || [];
  const targetProjectId = selectedProjectOverride || projects[0]?.id || "";

  const applyTemplate = async (tpl: any) => {
    if (!targetProjectId) {
      toast("Create or upload a project first", "error");
      return;
    }
    try {
      await apiRequest(`/api/templates/${tpl.id}/apply`, {
        method: "POST",
        body: JSON.stringify({ project_id: targetProjectId }),
      });
      toast(`Applied "${tpl.name}" to project`, "success");
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      router.push(`/editor?projectId=${targetProjectId}`);
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const createCustomTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/templates", {
        method: "POST",
        body: JSON.stringify({
          name: newName,
          category: newCategory,
          description: newDesc,
          aspect_ratio: newRatio,
          caption_style_key: newCaptionKey,
          animation_style: newAnim,
          config: {
            aspectRatio: newRatio,
            captionStyle: newCaptionKey,
            enhancements: { audioNormalize: true },
          },
        }),
      });
      toast("Custom template saved", "success");
      setCreateOpen(false);
      setNewName("");
      queryClient.invalidateQueries({ queryKey: ["templates"] });
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  return (
    <AppShell
      title="Template Library"
      breadcrumbs={[{ label: "Studio", href: "/dashboard" }, { label: "Templates" }]}
      actions={
        <div className="flex items-center gap-2">
          <Select
            value={targetProjectId}
            onChange={(e) => setSelectedProjectOverride(e.target.value)}
            className="w-44 h-8 text-xs"
          >
            {projects.length === 0 && <option value="">No project selected</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>Target: {p.title}</option>
            ))}
          </Select>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" /> Save Custom Template
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                category === cat
                  ? "bg-blue-500/15 text-blue-400 border border-blue-500/30"
                  : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
              }`}
            >
              {cat === "all" ? "All Categories" : cat}
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(tplData?.templates || []).map((tpl: any) => (
            <Card key={tpl.id} className="overflow-hidden flex flex-col justify-between">
              <div className="p-5 bg-gradient-to-br from-blue-500/10 via-[#15171e] to-[#0e1015] border-b border-[var(--border-subtle)]">
                <div className="flex items-center justify-between mb-3">
                  <Badge variant="blue">{tpl.category}</Badge>
                  <Badge>{tpl.aspect_ratio}</Badge>
                </div>
                <div className="h-24 rounded-xl bg-black/40 border border-white/10 flex flex-col items-center justify-center p-3 text-center">
                  <Layers className="w-5 h-5 text-blue-400 mb-1.5" />
                  <span className="text-xs font-bold uppercase tracking-wide text-white">
                    {tpl.caption_style_key.replace("_", " ")} • {tpl.animation_style}
                  </span>
                </div>
              </div>
              <CardContent className="p-4 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{tpl.name}</h3>
                    {!tpl.is_system && <Badge variant="green">Custom</Badge>}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">{tpl.description}</p>
                </div>
                <Button size="sm" onClick={() => applyTemplate(tpl)} className="w-full">
                  <Check className="w-3.5 h-3.5" /> Apply to Project
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Save Custom Template">
        <form onSubmit={createCustomTemplate} className="space-y-3">
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Template Name</label>
            <Input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="My Brand Vertical Style" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Category</label>
              <Select value={newCategory} onChange={(e) => setNewCategory(e.target.value)}>
                {TEMPLATE_CATEGORIES.filter((c) => c !== "all").map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Aspect Ratio</label>
              <Select value={newRatio} onChange={(e) => setNewRatio(e.target.value)}>
                <option value="9:16">9:16</option>
                <option value="16:9">16:9</option>
                <option value="1:1">1:1</option>
                <option value="4:5">4:5</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Caption Style</label>
              <Select value={newCaptionKey} onChange={(e) => setNewCaptionKey(e.target.value)}>
                <option value="bold_creator">Bold Creator</option>
                <option value="minimal_white">Minimal White</option>
                <option value="karaoke">Karaoke</option>
                <option value="neon">Neon</option>
                <option value="podcast_pro">Podcast Pro</option>
                <option value="gaming">Gaming</option>
                <option value="cinematic">Cinematic</option>
                <option value="educational">Educational</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Animation</label>
              <Select value={newAnim} onChange={(e) => setNewAnim(e.target.value)}>
                <option value="pop">Pop</option>
                <option value="slide_up">Slide Up</option>
                <option value="karaoke">Karaoke</option>
                <option value="glow">Glow</option>
                <option value="fade">Fade</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Description</label>
            <Textarea rows={2} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Reusable preset for weekly episodes..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit"><Sparkles className="w-3.5 h-3.5" /> Save Template</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
