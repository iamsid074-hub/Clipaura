import * as React from "react";
import { cn } from "@/lib/utils";

export function Badge({
  className,
  variant = "neutral",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: "neutral" | "blue" | "green" | "amber" | "red";
}) {
  const styles: Record<string, string> = {
    neutral: "bg-white/6 text-[var(--text-secondary)] border-white/10",
    blue: "bg-white/12 text-white border-white/20",
    green: "bg-emerald-500/12 text-emerald-300 border-emerald-500/25",
    amber: "bg-amber-500/12 text-amber-300 border-amber-500/25",
    red: "bg-red-500/12 text-red-300 border-red-500/25",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border",
        styles[variant],
        className
      )}
      {...props}
    />
  );
}
