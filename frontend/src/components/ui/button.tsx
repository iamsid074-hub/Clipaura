"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "outline";
  size?: "sm" | "md" | "lg" | "icon";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", disabled, ...props }, ref) => {
    const variants: Record<string, string> = {
      primary:
        "bg-white text-[#09090b] hover:bg-zinc-200 shadow-[0_2px_16px_rgba(255,255,255,0.14)] border border-white/20",
      secondary:
        "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-white/10 border border-[var(--border-subtle)]",
      outline:
        "bg-transparent text-[var(--text-primary)] hover:bg-white/5 border border-[var(--border-strong)]",
      ghost:
        "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 border border-transparent",
      danger:
        "bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/25",
    };

    const sizes: Record<string, string> = {
      sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
      md: "h-9 px-4 text-sm rounded-xl gap-2",
      lg: "h-11 px-5 text-sm rounded-xl gap-2",
      icon: "h-9 w-9 rounded-xl justify-center",
    };

    return (
      <button
        ref={ref}
        disabled={disabled}
        className={cn(
          "inline-flex items-center justify-center font-medium transition-all duration-150 cursor-pointer disabled:opacity-45 disabled:pointer-events-none active:scale-[0.99]",
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
