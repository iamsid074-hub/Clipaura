"use client";

import * as React from "react";
import { AlertTriangle, Copy, Sparkles } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/api";
import { toast } from "@/components/ui/toast";

interface AssistantModalProps {
  open: boolean;
  onClose: () => void;
  projectId?: string;
  clipId?: string;
  initialContext?: string;
}

export function AIAssistantModal({
  open,
  onClose,
  projectId,
  clipId,
  initialContext = "",
}: AssistantModalProps) {
  const [contextOverride, setContextOverride] = React.useState<string | null>(null);
  const contextText = contextOverride ?? initialContext;
  const [platform, setPlatform] = React.useState("YouTube Shorts");
  const [tone, setTone] = React.useState("engaging");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<any>(null);

  const generate = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ result: any }>("/api/assistant/generate", {
        method: "POST",
        body: JSON.stringify({
          action: "full_kit",
          project_id: projectId || null,
          clip_id: clipId || null,
          context_text: contextText,
          platform,
          tone,
        }),
      });
      setResult(res.result);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const copy = (text: string) => {
    navigator.clipboard.writeText(text);
    toast("Copied to clipboard", "success");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="AI Content Assistant"
      subtitle="Powered by Gemini API — generate titles, opening hooks, hashtags, descriptions, and thumbnail text."
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Target Platform
            </label>
            <Select value={platform} onChange={(e) => setPlatform(e.target.value)}>
              <option>YouTube Shorts</option>
              <option>TikTok</option>
              <option>Instagram Reels</option>
              <option>LinkedIn</option>
              <option>YouTube Long-Form</option>
            </Select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Tone
            </label>
            <Select value={tone} onChange={(e) => setTone(e.target.value)}>
              <option value="engaging">Engaging & Punchy</option>
              <option value="educational">Educational & Clear</option>
              <option value="professional">Executive / LinkedIn</option>
              <option value="dramatic">High-Stakes / Curiosity</option>
            </Select>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
            Clip Context or Transcript Snippet (optional if project has transcript)
          </label>
          <Textarea
            rows={3}
            placeholder="Paste transcript or topic summary..."
            value={contextText}
            onChange={(e) => setContextOverride(e.target.value)}
          />
        </div>

        <Button onClick={generate} disabled={loading} className="w-full">
          <Sparkles className="w-4 h-4" />
          {loading ? "Generating with Gemini..." : "Generate Titles, Hooks & Social Kit"}
        </Button>

        {error && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">AI Integration Unavailable</p>
              <p className="mt-0.5 text-amber-200/80">{error}</p>
            </div>
          </div>
        )}

        {result && (
          <div className="space-y-4 pt-2">
            {result.titles?.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[var(--text-secondary)]">Suggested Titles</p>
                {result.titles.map((t: string, i: number) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs"
                  >
                    <span>{t}</span>
                    <button onClick={() => copy(t)} className="text-[var(--text-muted)] hover:text-white cursor-pointer">
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {result.hooks?.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[var(--text-secondary)]">Opening Hook Ideas</p>
                {result.hooks.map((h: string, i: number) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-200"
                  >
                    {h}
                  </div>
                ))}
              </div>
            )}

            {result.thumbnail_text?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5">Thumbnail Punchlines</p>
                <div className="flex flex-wrap gap-2">
                  {result.thumbnail_text.map((txt: string, i: number) => (
                    <Badge key={i} variant="blue">{txt}</Badge>
                  ))}
                </div>
              </div>
            )}

            {result.description && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">Social Description</p>
                  <button onClick={() => copy(`${result.description}\n\n${(result.hashtags || []).join(" ")}`)} className="text-[11px] text-blue-400 cursor-pointer">
                    Copy with hashtags
                  </button>
                </div>
                <p className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs whitespace-pre-wrap">
                  {result.description}
                </p>
              </div>
            )}

            {result.hashtags?.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {result.hashtags.map((tag: string, i: number) => (
                  <Badge key={i}>{tag}</Badge>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
