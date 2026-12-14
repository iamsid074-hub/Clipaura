"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Film, KeyRound, Mail, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/api";
import { getSupabaseClient, isSupabaseFrontendConfigured } from "@/lib/supabase";
import { useAuthStore } from "@/store/auth-store";
import { toast } from "@/components/ui/toast";

export default function AuthPage() {
  const router = useRouter();
  const { setSession, user } = useAuthStore();
  const [mode, setMode] = React.useState<"login" | "register" | "forgot">("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);

  const autoLoginAttempted = React.useRef(false);

  React.useEffect(() => {
    if (user) {
      router.replace("/dashboard");
      return;
    }
    if (autoLoginAttempted.current) return;
    autoLoginAttempted.current = true;
    apiRequest<{ access_token: string; user: any }>("/api/auth/owner-session", {
      method: "POST",
    })
      .then(async (res) => {
        await setSession(res.access_token, res.user);
        router.replace("/dashboard");
      })
      .catch(() => {});
  }, [user, setSession, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      if (mode === "login") {
        const res = await apiRequest<{ access_token: string; user: any }>("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        await setSession(res.access_token, res.user);
        toast("Welcome back to ClipAura", "success");
        router.push("/dashboard");
      } else if (mode === "register") {
        const res = await apiRequest<{ access_token: string; user: any }>("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, full_name: fullName }),
        });
        await setSession(res.access_token, res.user);
        toast("Account created!", "success");
        router.push("/dashboard");
      } else {
        const res = await apiRequest<{ message: string }>("/api/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email, new_password: newPassword || null }),
        });
        setInfo(res.message);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleOAuth = async () => {
    const sb = getSupabaseClient();
    if (!sb) {
      setError(
        "Google OAuth requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY with Google provider enabled in Supabase Auth."
      );
      return;
    }
    const { error: oauthErr } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (oauthErr) setError(oauthErr.message);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#09090b] relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_top,rgba(59,130,246,0.14),transparent_55%)]" />
      <div className="w-full max-w-md relative z-10 surface-card rounded-3xl p-7 space-y-6">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center">
              <Film className="w-4 h-4 text-white" />
            </div>
            <span className="font-semibold text-base tracking-tight">ClipAura</span>
          </Link>
          <h1 className="text-xl font-semibold">
            {mode === "login"
              ? "Sign in to your studio"
              : mode === "register"
              ? "Create your ClipAura account"
              : "Reset your password"}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isSupabaseFrontendConfigured
              ? "Authenticated via Supabase Auth & ClipAura API"
              : "Local Studio Auth active — connect Supabase keys in .env for cloud OAuth & email verification"}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs">
          {(["login", "register", "forgot"] as const).map((m) => (
            <button
              key={m}
              onClick={() => {
                setMode(m);
                setError(null);
                setInfo(null);
              }}
              className={`py-1.5 rounded-lg font-medium capitalize cursor-pointer transition-colors ${
                mode === m ? "bg-blue-500/20 text-blue-400" : "text-[var(--text-secondary)]"
              }`}
            >
              {m === "forgot" ? "Reset" : m}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "register" && (
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Full Name</label>
              <div className="relative">
                <User className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <Input
                  placeholder="Alex Creator"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <Input
                required
                type="email"
                placeholder="you@studio.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          {mode !== "forgot" ? (
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Password</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <Input
                  required
                  type="password"
                  minLength={6}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                New Password (local dev reset)
              </label>
              <Input
                type="password"
                minLength={6}
                placeholder="Optional new password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
          )}

          {error && <p className="text-xs text-red-400">{error}</p>}
          {info && <p className="text-xs text-emerald-400">{info}</p>}

          <Button type="submit" className="w-full" disabled={loading}>
            {loading
              ? "Please wait..."
              : mode === "login"
              ? "Sign In"
              : mode === "register"
              ? "Create Account"
              : "Reset Password"}
          </Button>
        </form>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-[var(--border-subtle)]" />
          </div>
          <div className="relative flex justify-center text-[11px] uppercase">
            <span className="bg-[var(--bg-surface)] px-2 text-[var(--text-muted)]">or</span>
          </div>
        </div>

        <Button variant="outline" className="w-full" onClick={handleGoogleOAuth}>
          Continue with Google
        </Button>
      </div>
    </div>
  );
}
