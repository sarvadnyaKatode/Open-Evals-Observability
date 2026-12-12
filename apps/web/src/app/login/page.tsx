"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const DEMO_ACCOUNTS = [
  {
    email: "owner@rea-oea.local",
    role: "OWNER",
    summary: "Full organization control, billing/settings, API keys, member roles, prod prompts.",
    badge: "bg-violet-500/20 text-violet-300",
  },
  {
    email: "admin@rea-oea.local",
    role: "ADMIN",
    summary: "Manage API keys, LLM connections, project settings, prod prompts, and non-owner members.",
    badge: "bg-indigo-500/20 text-indigo-300",
  },
  {
    email: "member@rea-oea.local",
    role: "MEMBER",
    summary: "Run experiments, staging prompts, playground replays, and annotations. No API keys or prod promotion.",
    badge: "bg-sky-500/20 text-sky-300",
  },
  {
    email: "viewer@rea-oea.local",
    role: "VIEWER",
    summary: "Read-only observability across traces, spans, sessions, analytics, and datasets.",
    badge: "bg-slate-700/60 text-slate-300",
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("owner@rea-oea.local");
  const [password, setPassword] = useState("rea-oea-demo");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/public/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? "Login failed");
        return;
      }
      router.push("/projects/proj_seed_default/traces");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleQuickSwitch = async (targetEmail: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/public/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: targetEmail, demoRoleSwitch: true }),
      });
      if (res.ok) {
        router.push("/projects/proj_seed_default/traces");
        router.refresh();
      } else {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? "Role switch failed");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#090d16] px-4 py-12 text-slate-100">
      <div className="w-full max-w-2xl space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-bold text-white shadow">
            RO
          </div>
          <h1 className="mt-3 text-2xl font-semibold text-white">Sign in to REA OEA</h1>
          <p className="mt-1 text-xs text-slate-400">
            Role-Based Access Control (OWNER · ADMIN · MEMBER · VIEWER)
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => void handleLogin(e)}
          className="space-y-4 rounded-xl border border-slate-800 bg-[#0d1220] p-6"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-md bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {busy ? "Signing in…" : "Sign In"}
          </button>
        </form>

        <section className="rounded-xl border border-slate-800 bg-[#0d1220] p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Quick Local Role Switcher (Demo Password: <code className="text-indigo-300">rea-oea-demo</code>)
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                disabled={busy}
                onClick={() => void handleQuickSwitch(acct.email)}
                className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 text-left transition-colors hover:border-indigo-500/50 hover:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-white">{acct.email}</span>
                  <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${acct.badge}`}>
                    {acct.role}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">{acct.summary}</p>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
