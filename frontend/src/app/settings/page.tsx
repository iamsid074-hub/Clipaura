"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Globe, Moon, Save, Share2, Sun, User, Wrench, XCircle } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { useAuthStore } from "@/store/auth-store";
import { useTheme } from "@/components/providers/theme-provider";
import { apiRequest } from "@/lib/api";
import { toast } from "@/components/ui/toast";

export default function SettingsPage() {
  const { user, fetchMe } = useAuthStore();
  const { theme, setTheme } = useTheme();

  const [fullNameDraft, setFullNameDraft] = React.useState<string | null>(null);
  const [avatarUrlDraft, setAvatarUrlDraft] = React.useState<string | null>(null);
  const [defaultRatioDraft, setDefaultRatioDraft] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [setupPlatform, setSetupPlatform] = React.useState<string | null>(null);

  const OAUTH_ENV_HINTS: Record<string, string> = {
    youtube: "YOUTUBE_CLIENT_ID & YOUTUBE_CLIENT_SECRET (Google Cloud Console)",
    instagram: "INSTAGRAM_CLIENT_ID & INSTAGRAM_CLIENT_SECRET (Meta Developer App)",
    tiktok: "TIKTOK_CLIENT_KEY & TIKTOK_CLIENT_SECRET (TikTok Developer Portal)",
    facebook: "FACEBOOK_APP_ID & FACEBOOK_APP_SECRET (Meta Developer App)",
    linkedin: "LINKEDIN_CLIENT_ID & LINKEDIN_CLIENT_SECRET (LinkedIn Developers)",
  };

  const fullName = fullNameDraft ?? user?.full_name ?? "";
  const avatarUrl = avatarUrlDraft ?? user?.avatar_url ?? "";
  const defaultRatio = defaultRatioDraft ?? user?.preferences?.default_aspect_ratio ?? "9:16";

  const { data: integrations } = useQuery({
    queryKey: ["integrations"],
    queryFn: () => apiRequest<any>("/api/system/integrations"),
    enabled: Boolean(user),
  });

  const { data: socialData, refetch: refetchSocial } = useQuery({
    queryKey: ["social-accounts"],
    queryFn: () => apiRequest<{ accounts: any[] }>("/api/social/accounts"),
    enabled: Boolean(user),
  });

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const yt = params.get("youtube");
    if (yt === "connected") {
      toast("YouTube channel connected!", "success");
      refetchSocial();
      window.history.replaceState({}, "", "/settings");
    } else if (yt === "error") {
      const reason = params.get("reason") || "Authorization cancelled";
      toast(`YouTube connection failed: ${reason}`, "error");
      window.history.replaceState({}, "", "/settings");
    }
  }, [refetchSocial]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({
          full_name: fullName,
          avatar_url: avatarUrl || null,
          preferences: { theme, default_aspect_ratio: defaultRatio },
        }),
      });
      await fetchMe();
      toast("Account settings saved", "success");
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const connectSocial = async (platform: string) => {
    try {
      const res = await apiRequest<{ ok: boolean; auth_url?: string }>("/api/social/connect", {
        method: "POST",
        body: JSON.stringify({ platform }),
      });
      if (res.auth_url) {
        window.location.assign(res.auth_url);
        return;
      }
      toast(`Connected ${platform}`, "success");
      refetchSocial();
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const disconnectSocial = async (platform: string) => {
    try {
      await apiRequest(`/api/social/accounts/${platform}`, { method: "DELETE" });
      toast(`Disconnected ${platform}`, "info");
      refetchSocial();
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  return (
    <AppShell
      title="Settings"
      breadcrumbs={[{ label: "Workspace" }, { label: "Settings" }]}
    >
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 space-y-5">
          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold flex items-center gap-2">
                <User className="w-4 h-4 text-blue-400" /> Profile & Studio Preferences
              </span>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveProfile} className="space-y-3.5 text-xs">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Email</label>
                  <Input disabled value={user?.email || ""} />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Full Name</label>
                  <Input value={fullName} onChange={(e) => setFullNameDraft(e.target.value)} />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Profile Image URL</label>
                  <Input
                    placeholder="https://..."
                    value={avatarUrl}
                    onChange={(e) => setAvatarUrlDraft(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Default Aspect Ratio</label>
                  <Select value={defaultRatio} onChange={(e) => setDefaultRatioDraft(e.target.value)}>
                    <option value="9:16">9:16 Vertical</option>
                    <option value="16:9">16:9 Landscape</option>
                    <option value="1:1">1:1 Square</option>
                    <option value="4:5">4:5 Portrait</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Appearance Theme</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTheme("dark")}
                      className={`p-2.5 rounded-xl border flex items-center justify-center gap-2 cursor-pointer ${
                        theme === "dark" ? "bg-blue-500/15 border-blue-500/40 text-blue-400" : "border-[var(--border-subtle)]"
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" /> Dark (Default)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTheme("light")}
                      className={`p-2.5 rounded-xl border flex items-center justify-center gap-2 cursor-pointer ${
                        theme === "light" ? "bg-blue-500/15 border-blue-500/40 text-blue-500" : "border-[var(--border-subtle)]"
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" /> Light
                    </button>
                  </div>
                </div>
                <Button type="submit" disabled={saving}>
                  <Save className="w-3.5 h-3.5" /> {saving ? "Saving..." : "Save Profile"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold flex items-center gap-2">
                <Share2 className="w-4 h-4 text-blue-400" /> Connected Social Accounts
              </span>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(socialData?.accounts || []).map((acc: any) => {
                const showSetup = setupPlatform === acc.platform;
                return (
                  <div
                    key={acc.platform}
                    className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold capitalize">
                          {acc.platform}
                          {acc.status === "connected" && acc.account_name ? ` — ${acc.account_name}` : ""}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Preset: {acc.preset.aspect_ratio} • {acc.preset.resolution} •{" "}
                          {acc.status === "connected"
                            ? "Connected"
                            : acc.oauth_configured
                            ? "OAuth Ready"
                            : "Export Preset Ready"}
                        </p>
                      </div>
                      {acc.status === "connected" ? (
                        <Button size="sm" variant="secondary" onClick={() => disconnectSocial(acc.platform)}>
                          Disconnect
                        </Button>
                      ) : acc.oauth_configured ? (
                        <Button size="sm" variant="secondary" onClick={() => connectSocial(acc.platform)}>
                          <Globe className="w-3 h-3" /> Connect
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setSetupPlatform(showSetup ? null : acc.platform)}
                        >
                          <Wrench className="w-3 h-3" /> {showSetup ? "Hide Setup" : "Setup OAuth"}
                        </Button>
                      )}
                    </div>
                    {showSetup && !acc.oauth_configured && (
                      <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/10 text-[11px] text-[var(--text-secondary)] space-y-1">
                        <p className="text-white font-medium">Direct publishing requires official OAuth credentials:</p>
                        <p className="font-mono text-[10px] text-white/80">
                          {OAUTH_ENV_HINTS[acc.platform] || "Add platform OAuth keys in backend/.env"}
                        </p>
                        <p className="text-[var(--text-muted)]">
                          Until OAuth is added, export your {acc.preset.aspect_ratio} ({acc.preset.resolution}) MP4 directly from AI Clipping Studio and upload to {acc.label}.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-6">
          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold flex items-center gap-2">
                <Wrench className="w-4 h-4 text-blue-400" /> System & AI Integration Status
              </span>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {integrations &&
                ["ffmpeg", "gemini", "whisper", "opencv", "supabase", "stripe"].map((key) => {
                  const info = integrations[key];
                  if (!info) return null;
                  return (
                    <div
                      key={key}
                      className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-start justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold uppercase">{key}</span>
                          <Badge variant={info.configured ? "green" : "amber"}>
                            {info.configured ? "Ready" : "Needs Config"}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-1">{info.message}</p>
                      </div>
                      {info.configured ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                    </div>
                  );
                })}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
