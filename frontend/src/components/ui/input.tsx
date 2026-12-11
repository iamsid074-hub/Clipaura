"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "w-full h-10 px-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/40 focus:ring-2 focus:ring-white/10 transition-all",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "w-full p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-blue-500/60 focus:ring-2 focus:ring-blue-500/15 transition-all",
        className
      )}
      {...props}
    />
  )
);
Textarea.displayName = "Textarea";

interface ParsedOption {
  value: string;
  label: string;
  disabled?: boolean;
}

function extractOptions(children: React.ReactNode): ParsedOption[] {
  const opts: ParsedOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!child) return;
    if (Array.isArray(child)) {
      opts.push(...extractOptions(child));
      return;
    }
    if (React.isValidElement<{ value?: string | number; disabled?: boolean; children?: React.ReactNode }>(child)) {
      if (child.type === "option") {
        const label =
          typeof child.props.children === "string" || typeof child.props.children === "number"
            ? String(child.props.children)
            : React.Children.toArray(child.props.children).join("");
        const val = child.props.value !== undefined ? String(child.props.value) : label;
        opts.push({ value: val, label, disabled: Boolean(child.props.disabled) });
      } else if (child.props?.children) {
        opts.push(...extractOptions(child.props.children));
      }
    }
  });
  return opts;
}

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, value, defaultValue, onChange, disabled }, _ref) => {
    const [open, setOpen] = React.useState(false);
    const rootRef = React.useRef<HTMLDivElement>(null);
    const options = React.useMemo(() => extractOptions(children), [children]);

    const currentValue = value !== undefined ? String(value) : defaultValue !== undefined ? String(defaultValue) : options[0]?.value ?? "";
    const selectedOpt = options.find((o) => o.value === currentValue) || options[0];

    React.useEffect(() => {
      if (!open) return;
      const handleOutside = (e: MouseEvent) => {
        if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
          setOpen(false);
        }
      };
      const handleEsc = (e: KeyboardEvent) => {
        if (e.key === "Escape") setOpen(false);
      };
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleEsc);
      return () => {
        document.removeEventListener("mousedown", handleOutside);
        document.removeEventListener("keydown", handleEsc);
      };
    }, [open]);

    const pickOption = (opt: ParsedOption) => {
      if (opt.disabled) return;
      setOpen(false);
      if (onChange) {
        const synthetic = {
          target: { value: opt.value },
          currentTarget: { value: opt.value },
        } as React.ChangeEvent<HTMLSelectElement>;
        onChange(synthetic);
      }
    };

    return (
      <div ref={rootRef} className={cn("relative w-full", className)}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          className={cn(
            "w-full h-10 px-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] flex items-center justify-between gap-2 cursor-pointer hover:border-[var(--border-strong)] focus:outline-none focus:border-white/40 focus:ring-2 focus:ring-white/10 transition-all disabled:opacity-50",
            open && "border-white/40 ring-2 ring-white/10"
          )}
        >
          <span className="truncate text-left">{selectedOpt?.label || "Select..."}</span>
          <ChevronDown
            className={cn(
              "w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200",
              open && "rotate-180 text-white"
            )}
          />
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 4, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 460, damping: 32, mass: 0.7 }}
              className="absolute left-0 right-0 z-50 mt-1 rounded-2xl liquid-glass p-1.5 max-h-64 overflow-y-auto origin-top"
            >
              {options.map((opt) => {
                const isSelected = opt.value === currentValue;
                return (
                  <button
                    key={`${opt.value}-${opt.label}`}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => pickOption(opt)}
                    className={cn(
                      "w-full px-3 py-2 rounded-xl text-[13px] text-left flex items-center justify-between gap-2 cursor-pointer transition-all duration-150",
                      isSelected
                        ? "bg-white/14 text-white font-medium"
                        : "text-[var(--text-primary)] hover:bg-white/8",
                      opt.disabled && "opacity-40 cursor-not-allowed"
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }
);
Select.displayName = "Select";
