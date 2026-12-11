"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, CreditCard } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/api";
import { useAuthStore } from "@/store/auth-store";
import { formatBytes } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

export default function BillingPage() {
  const { user } = useAuthStore();

  const { data } = useQuery({
    queryKey: ["billing-status"],
    queryFn: () => apiRequest<any>("/api/billing/status"),
    enabled: Boolean(user),
  });

  const current = data?.current;
  const plans = data?.plans || {};
  const stripe = data?.stripe;

  const handleUpgrade = async (planId: string) => {
    try {
      const res = await apiRequest<any>(`/api/billing/checkout?plan_id=${planId}`, {
        method: "POST",
      });
      toast(res.message, "info");
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  return (
    <AppShell
      title="Subscription & Billing"
      breadcrumbs={[{ label: "Workspace" }, { label: "Billing" }]}
    >
      <div className="space-y-6">
        {stripe && !stripe.configured && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Stripe Checkout Configuration Required for Paid Upgrades</p>
              <p className="mt-0.5 text-amber-200/80">{stripe.message}</p>
            </div>
          </div>
        )}

        {current && (
          <Card>
            <CardHeader className="py-3.5 flex flex-row items-center justify-between">
              <span className="text-xs font-semibold flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-blue-400" /> Current Plan Usage ({current.period_month})
              </span>
              <Badge variant="blue" className="uppercase">{current.plan}</Badge>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-3 gap-4 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                <p className="text-[var(--text-muted)]">AI Minutes Used</p>
                <p className="text-base font-semibold mt-1">
                  {current.usage.ai_minutes} / {current.limits.max_ai_minutes_per_month} min
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                <p className="text-[var(--text-muted)]">Exports This Month</p>
                <p className="text-base font-semibold mt-1">
                  {current.usage.export_count} / {current.limits.max_exports_per_month}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                <p className="text-[var(--text-muted)]">Storage Consumed</p>
                <p className="text-base font-semibold mt-1">
                  {formatBytes(current.usage.storage_bytes)} / {current.limits.max_storage_mb} MB
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Object.entries(plans).map(([id, plan]: [string, any]) => {
            const isCurrent = current?.plan === id;
            return (
              <Card key={id} className={`p-5 flex flex-col justify-between ${isCurrent ? "border-blue-500/50" : ""}`}>
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">{plan.name}</h3>
                    {isCurrent && <Badge variant="blue">Current</Badge>}
                  </div>
                  <p className="text-2xl font-bold mt-3">
                    ${plan.price_monthly_usd}
                    <span className="text-xs font-normal text-[var(--text-muted)]">/mo</span>
                  </p>
                  <ul className="mt-4 space-y-2 text-xs text-[var(--text-secondary)]">
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> Up to {plan.max_upload_size_mb} MB uploads</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> {plan.max_ai_minutes_per_month} AI min/mo</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> {plan.max_exports_per_month} exports/mo</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> Max {plan.max_resolution.toUpperCase()}</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> {plan.batch_export ? "Batch ZIP export" : "Single clip export"}</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-blue-400" /> {plan.team_seats} workspace seat(s)</li>
                  </ul>
                </div>
                <Button
                  className="w-full mt-5"
                  variant={isCurrent ? "secondary" : "primary"}
                  disabled={isCurrent}
                  onClick={() => handleUpgrade(id)}
                >
                  {isCurrent ? "Active Plan" : id === "free" ? "Free Tier" : `Upgrade to ${plan.name}`}
                </Button>
              </Card>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
