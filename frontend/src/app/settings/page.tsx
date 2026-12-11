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

  const fullName = fullNameDraft ?? user?.full_name ?? "";
  const avatarUrl = avatarUrlDraft ?? user?.avatar_url ?? "";
  const defaultRatio = defaultRatioDraft ?? user?.preferences?.default_aspect_ratio ?? "9:16";

  const { data: integrations } = useQuery({
    queryKey: ["integrations"],
    queryFn: () => apiRequest<any>("/api/system/integrations"),
    enabled: Boolean(user),
  });

  const { data: socialData } = useQuery({
    queryKey: ["social-accounts"],
    queryFn: () => apiRequest<{ accounts: any[] }>("/api/social/accounts"),
    enabled: Boolean(user),
  });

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
      await apiRequest("/api/social/connect", {
        method: "POST",
        body: JSON.stringify({ platform }),
      });
      toast(`Connected ${platform}`, "success");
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
              {(socialData?.accounts || []).map((acc: any) => (
                <div
                  key={acc.platform}
                  className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold capitalize">{acc.platform}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Preset: {acc.preset.aspect_ratio} • {acc.preset.resolution} •{" "}
                      {acc.oauth_configured ? "OAuth Configured" : "OAuth credentials unset"}
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => connectSocial(acc.platform)}>
                    <Globe className="w-3 h-3" /> {acc.status === "connected" ? "Connected" : "Connect"}
                  </Button>
                </div>
              ))}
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
