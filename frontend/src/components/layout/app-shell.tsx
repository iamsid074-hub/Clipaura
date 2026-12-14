"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Film,
  FolderKanban,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Upload,
  Users,
  X,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { useTheme } from "@/components/providers/theme-provider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { UploadModal } from "@/components/upload/upload-modal";

const NAV_GROUPS = [
  {
    label: "Studio",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/projects", label: "My Projects", icon: FolderKanban },
      { href: "/clipping", label: "AI Clipping", icon: Sparkles },
      { href: "/upload", label: "Upload", icon: Upload },
    ],
  },
  {
    label: "Workspace",
    items: [
      { href: "/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/workspace", label: "Team Workspace", icon: Users },
      { href: "/billing", label: "Billing & Plan", icon: CreditCard },
      { href: "/settings", label: "Settings", icon: Settings },
      { href: "/help", label: "Help Center", icon: HelpCircle },
    ],
  },
];

interface AppShellProps {
  title: string;
  breadcrumbs?: Array<{ label: string; href?: string }>;
  actions?: React.ReactNode;
  children: React.ReactNode;
  fullBleed?: boolean;
}

export function AppShell({
  title,
  breadcrumbs,
  actions,
  children,
  fullBleed = false,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, initialized, workspaces, activeWorkspaceId, setActiveWorkspace, setSession, logout, plan } =
    useAuthStore();
  const autoLoginAttempted = React.useRef(false);
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);

  const { data: notifData } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => apiRequest<{ notifications: any[] }>("/api/notifications"),
    enabled: Boolean(user),
    refetchInterval: 20_000,
  });

  const unreadCount = (notifData?.notifications || []).filter((n) => !n.is_read).length;

  React.useEffect(() => {
    if (!initialized || user || autoLoginAttempted.current) return;
    autoLoginAttempted.current = true;
    apiRequest<{ access_token: string; user: any }>("/api/auth/owner-session", {
      method: "POST",
    })
      .then((res) => setSession(res.access_token, res.user))
      .catch(() => {
        router.replace("/auth");
      });
  }, [initialized, user, setSession, router]);

  if (!initialized || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-primary)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center animate-pulse">
            <Film className="w-4 h-4 text-blue-400" />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">Loading ClipAura Studio...</p>
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-14 px-3 flex items-center justify-between border-b border-[var(--border-subtle)]">
        <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-white text-[#09090b] flex items-center justify-center shrink-0 shadow-[0_2px_16px_rgba(255,255,255,0.18)]">
            <Film className="w-4 h-4" />
          </div>
          {!collapsed && (
            <span className="font-semibold tracking-tight text-sm text-[var(--text-primary)] truncate">
              ClipAura
            </span>
          )}
        </Link>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5 cursor-pointer"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {!collapsed && workspaces.length > 0 && (
        <div className="px-3 pt-3">
          <Select
            value={activeWorkspaceId || ""}
            onChange={(e) => setActiveWorkspace(e.target.value)}
            className="text-xs"
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.type})
              </option>
            ))}
          </Select>
        </div>
      )}

      <div className="px-3 pt-3">
        <Button
          onClick={() => setUploadOpen(true)}
          className={cn("w-full", collapsed && "px-0 justify-center")}
          size="sm"
        >
          <Upload className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && <span>Upload Video</span>}
        </Button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all",
                      active
                        ? "bg-white/12 text-white border border-white/15"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 border border-transparent",
                      collapsed && "justify-center px-0"
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-[var(--border-subtle)] space-y-2">
        {!collapsed && (
          <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-[var(--bg-elevated)]">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                {user.full_name || user.email}
              </p>
              <p className="text-[10px] text-[var(--text-muted)] capitalize">
                {plan?.plan || "free"} plan
              </p>
            </div>
            <Badge variant="blue" className="uppercase text-[10px]">
              {plan?.plan || "free"}
            </Badge>
          </div>
        )}
        <div className={cn("flex items-center gap-1.5", collapsed && "flex-col")}>
          <button
            onClick={toggleTheme}
            className="flex-1 h-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 cursor-pointer"
            title="Toggle theme"
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {!collapsed && <span>{theme === "dark" ? "Light" : "Dark"}</span>}
          </button>
          <button
            onClick={() => {
              logout();
              router.push("/auth");
            }}
            className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center text-xs text-[var(--text-secondary)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden lg:flex flex-col shrink-0 bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] transition-all duration-200 sticky top-0 h-screen",
          collapsed ? "w-16" : "w-60"
        )}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] h-full">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute top-3.5 right-3 p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 sticky top-0 z-30 glass-panel border-t-0 border-x-0 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight text-[var(--text-primary)] truncate">{title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {actions}
            <div className="relative">
              <button
                onClick={async () => {
                  const next = !notifOpen;
                  setNotifOpen(next);
                  if (next && unreadCount > 0) {
                    await apiRequest("/api/notifications/read-all", { method: "POST" }).catch(() => {});
                    queryClient.invalidateQueries({ queryKey: ["notifications"] });
                  }
                }}
                className="relative p-2 rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-blue-500" />
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl liquid-glass p-3.5 z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border-subtle)]">
                    <span className="text-xs font-semibold">Notifications</span>
                    <button
                      onClick={() => setNotifOpen(false)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-2">
                    {(notifData?.notifications || []).length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                        No notifications yet.
                      </p>
                    ) : (
                      (notifData?.notifications || []).map((n: any) => (
                        <Link
                          key={n.id}
                          href={n.action_url || "/dashboard"}
                          onClick={() => setNotifOpen(false)}
                          className="block p-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-white/10 transition-colors"
                        >
                          <p className="text-xs font-medium text-[var(--text-primary)]">{n.title}</p>
                          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{n.message}</p>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className={cn("flex-1", fullBleed ? "p-0" : "px-5 lg:px-8 py-5 w-full")}>
          {children}
        </main>
      </div>

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(project) => {
          queryClient.invalidateQueries({ queryKey: ["projects"] });
          queryClient.invalidateQueries({ queryKey: ["analytics"] });
          router.push(`/clipping?projectId=${project.id}`);
        }}
      />
    </div>
  );
}
