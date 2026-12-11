"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Plus, Shield, Users } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { apiRequest } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { formatRelativeDate } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

export default function WorkspacePage() {
  const queryClient = useQueryClient();
  const { user, activeWorkspaceId, setActiveWorkspace, fetchMe } = useAuthStore();
  const [newWsName, setNewWsName] = React.useState("");
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState("editor");

  const { data: wsData } = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => apiRequest<{ workspaces: any[] }>("/api/workspaces"),
    enabled: Boolean(user),
  });

  const workspaces = wsData?.workspaces || [];
  const selectedWsId = activeWorkspaceId || workspaces[0]?.id || "";

  const { data: membersData } = useQuery({
    queryKey: ["workspace-members", selectedWsId],
    queryFn: () => apiRequest<{ members: any[]; activity: any[] }>(`/api/workspaces/${selectedWsId}/members`),
    enabled: Boolean(selectedWsId && user),
  });

  const createWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    try {
      const res = await apiRequest<{ workspace: any }>("/api/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: newWsName }),
      });
      setNewWsName("");
      setActiveWorkspace(res.workspace.id);
      await fetchMe();
      queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      toast(`Created team workspace "${res.workspace.name}"`, "success");
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  const inviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWsId || !inviteEmail.trim()) return;
    try {
      await apiRequest(`/api/workspaces/${selectedWsId}/invite`, {
        method: "POST",
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setInviteEmail("");
      queryClient.invalidateQueries({ queryKey: ["workspace-members", selectedWsId] });
      toast("Invitation sent", "success");
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  return (
    <AppShell
      title="Team Workspace"
      breadcrumbs={[{ label: "Workspace" }, { label: "Collaboration" }]}
    >
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-4">
          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold">Your Workspaces</span>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {workspaces.map((w) => (
                <button
                  key={w.id}
                  onClick={() => setActiveWorkspace(w.id)}
                  className={`w-full p-3 rounded-xl border text-left cursor-pointer transition-all ${
                    selectedWsId === w.id
                      ? "bg-blue-500/15 border-blue-500/40"
                      : "bg-[var(--bg-secondary)] border-[var(--border-subtle)]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">{w.name}</span>
                    <Badge variant={w.type === "team" ? "blue" : "neutral"}>{w.type}</Badge>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    {w.members_count} members • {w.projects_count} shared projects • Role: {w.my_role}
                  </p>
                </button>
              ))}

              <form onSubmit={createWorkspace} className="pt-3 border-t border-[var(--border-subtle)] flex gap-2">
                <Input
                  placeholder="New team workspace name..."
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                />
                <Button type="submit" size="sm">
                  <Plus className="w-3.5 h-3.5" /> Create
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold flex items-center gap-2">
                <Mail className="w-4 h-4 text-blue-400" /> Invite Team Member
              </span>
            </CardHeader>
            <CardContent>
              <form onSubmit={inviteMember} className="space-y-3">
                <Input
                  required
                  type="email"
                  placeholder="teammate@agency.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
                <Select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                  <option value="editor">Editor (Create & edit projects)</option>
                  <option value="admin">Admin (Manage members & projects)</option>
                  <option value="viewer">Viewer (Read-only review)</option>
                </Select>
                <Button type="submit" className="w-full" disabled={!selectedWsId}>
                  Send Workspace Invite
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-7 space-y-4">
          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-400" /> Members & Roles
              </span>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border-subtle)]">
              {(membersData?.members || []).map((m: any) => (
                <div key={m.id} className="py-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium">{m.full_name || m.email}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">{m.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="blue"><Shield className="w-3 h-3" /> {m.role}</Badge>
                    <Badge variant={m.status === "active" ? "green" : "amber"}>{m.status}</Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold">Shared Workspace Activity</span>
            </CardHeader>
            <CardContent className="space-y-2">
              {(membersData?.activity || []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">No shared projects in this workspace yet.</p>
              ) : (
                (membersData?.activity || []).map((act: any) => (
                  <div key={act.id} className="p-2.5 rounded-xl bg-[var(--bg-secondary)] flex items-center justify-between text-xs">
                    <span className="font-medium">{act.title}</span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {act.status} • {formatRelativeDate(act.updated_at)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
