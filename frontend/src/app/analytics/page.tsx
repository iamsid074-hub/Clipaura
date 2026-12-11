"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Clock, Download, Film, HardDrive, Layers, Scissors } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiRequest, mediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { formatBytes, formatRelativeDate } from "@/lib/utils";

export default function AnalyticsPage() {
  const { user } = useAuthStore();
  const [days, setDays] = React.useState(30);

  const { data } = useQuery({
    queryKey: ["analytics", days],
    queryFn: () => apiRequest<any>(`/api/analytics?days=${days}`),
    enabled: Boolean(user),
  });

  const summary = data?.summary || {};
  const series = data?.activity_series || [];
  const topTemplates = data?.top_templates || [];
  const recentExports = data?.recent_exports || [];
  const maxDayVal = Math.max(1, ...series.map((d: any) => d.videos + d.clips + d.exports));

  const storagePct = Math.min(
    100,
    Math.round(((summary.storage_used_bytes || 0) / ((summary.storage_limit_mb || 1024) * 1024 * 1024)) * 100)
  );

  return (
    <AppShell
      title="Analytics"
      breadcrumbs={[{ label: "Workspace", href: "/dashboard" }, { label: "Analytics" }]}
      actions={
        <Select value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-36 h-8 text-xs">
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </Select>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: "Videos Uploaded", value: summary.total_videos_uploaded ?? 0, icon: Film },
            { label: "Clips Generated", value: summary.total_clips_generated ?? 0, icon: Scissors },
            { label: "Total Exports", value: summary.total_exports ?? 0, icon: Download },
            { label: "Avg Process Time", value: `${summary.avg_processing_seconds ?? 0}s`, icon: Clock },
            { label: "Storage Used", value: formatBytes(summary.storage_used_bytes), icon: HardDrive },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label}>
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-[11px] text-[var(--text-muted)]">{stat.label}</p>
                    <p className="text-lg font-semibold mt-1">{stat.value}</p>
                  </div>
                  <Icon className="w-4 h-4 text-blue-400" />
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Storage meter */}
        <Card>
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">Workspace Storage Consumption</span>
              <span className="text-[var(--text-secondary)]">
                {formatBytes(summary.storage_used_bytes)} of {summary.storage_limit_mb ?? 1024} MB ({storagePct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/5 overflow-hidden">
              <div className="h-full bg-blue-500 transition-all" style={{ width: `${storagePct}%` }} />
            </div>
          </CardContent>
        </Card>

        <div className="grid lg:grid-cols-3 gap-5">
          {/* Activity Chart */}
          <Card className="lg:col-span-2">
            <CardHeader className="py-3.5 flex flex-row items-center justify-between">
              <span className="text-xs font-semibold flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-blue-400" /> Daily Studio Activity
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">Uploads + Clips + Exports</span>
            </CardHeader>
            <CardContent>
              <div className="h-52 flex items-end gap-2 pt-4">
                {series.map((d: any) => {
                  const total = d.videos + d.clips + d.exports;
                  const heightPct = Math.max(4, Math.round((total / maxDayVal) * 100));
                  return (
                    <div key={d.date} className="flex-1 flex flex-col items-center gap-1.5 group">
                      <span className="text-[10px] text-[var(--text-muted)] opacity-0 group-hover:opacity-100">
                        {total}
                      </span>
                      <div
                        title={`${d.date}: ${d.videos} uploads, ${d.clips} clips, ${d.exports} exports`}
                        style={{ height: `${heightPct}%` }}
                        className="w-full max-w-[28px] rounded-t-lg bg-gradient-to-t from-blue-600 to-blue-400 transition-all"
                      />
                      <span className="text-[9px] text-[var(--text-muted)]">
                        {d.date.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Most-Used Templates */}
          <Card>
            <CardHeader className="py-3.5">
              <span className="text-xs font-semibold flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-400" /> Most-Used Templates
              </span>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {topTemplates.map((t: any) => (
                <div key={t.id} className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-secondary)] text-xs">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{t.name}</p>
                    <p className="text-[10px] text-[var(--text-muted)]">{t.category}</p>
                  </div>
                  <Badge variant="blue">{t.usage_count} uses</Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Export History */}
        <Card>
          <CardHeader className="py-3.5">
            <span className="text-xs font-semibold">Export History</span>
          </CardHeader>
          <CardContent>
            {recentExports.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">No exports recorded in this period.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {recentExports.map((ex: any) => (
                  <div key={ex.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{ex.title}.{ex.format}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {ex.resolution} • {ex.aspect_ratio} • {formatBytes(ex.file_size_bytes)} • {formatRelativeDate(ex.created_at)}
                      </p>
                    </div>
                    <a
                      href={mediaUrl(ex.download_url)}
                      download
                      className="px-3 py-1.5 rounded-lg bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 font-medium"
                    >
                      Download
                    </a>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
