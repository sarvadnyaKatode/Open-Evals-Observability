"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { OrgRole } from "@/lib/rbac";

interface NavItem {
  label: string;
  segment: string;
  group: "Observability" | "Evaluation" | "Prompts" | "Configuration";
  badge?: string;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Traces", segment: "traces", group: "Observability" },
  { label: "Spans", segment: "spans", group: "Observability" },
  { label: "Sessions", segment: "sessions", group: "Observability" },
  { label: "Analytics", segment: "analytics", group: "Observability" },
  { label: "Datasets", segment: "datasets", group: "Evaluation" },
  { label: "Evaluators", segment: "evals", group: "Evaluation" },
  { label: "Annotation Queues", segment: "annotation-queues", group: "Evaluation" },
  { label: "Prompts", segment: "prompts", group: "Prompts" },
  { label: "Playground", segment: "playground", group: "Prompts" },
  { label: "Connect Agent", segment: "setup", group: "Configuration", badge: "OTLP" },
  { label: "Settings, Keys & RBAC", segment: "settings", group: "Configuration" },
  { label: "Models & Pricing", segment: "models", group: "Configuration" },
  { label: "Users", segment: "users", group: "Configuration" },
];

const GROUPS: NavItem["group"][] = ["Observability", "Evaluation", "Prompts", "Configuration"];

const ROLE_STYLES: Record<OrgRole, string> = {
  OWNER: "bg-violet-500/20 text-violet-300 border-violet-500/30",
  ADMIN: "bg-indigo-500/20 text-indigo-300 border-indigo-500/30",
  MEMBER: "bg-sky-500/20 text-sky-300 border-sky-500/30",
  VIEWER: "bg-slate-700/60 text-slate-300 border-slate-600/40",
};

export function AppShell({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<{ name: string; email: string; role: OrgRole } | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/public/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: { name: string; email: string; role: OrgRole } } | null) => {
        if (active && data?.user) setMe(data.user);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  const handleLogout = async () => {
    await fetch("/api/public/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="flex min-h-screen bg-[#090d16] text-slate-100">
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800/90 bg-[#0d1220]">
        <div className="flex items-center gap-2.5 border-b border-slate-800/90 px-4 py-3.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white shadow-sm">
            RO
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-white">REA OEA</div>
            <div className="text-[11px] text-slate-400">AI Agent Observability</div>
          </div>
        </div>

        <div className="border-b border-slate-800/90 px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Project
            </span>
            <Link
              href={`/projects/${projectId}/settings`}
              className="text-[10px] text-indigo-400 hover:text-indigo-300"
            >
              Configure
            </Link>
          </div>
          <div className="mt-1 truncate rounded-md border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 font-mono text-xs text-indigo-300">
            {projectId}
          </div>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {GROUPS.map((group) => (
            <div key={group}>
              <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group}
              </div>
              <ul className="space-y-0.5">
                {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                  const href = `/projects/${projectId}/${item.segment}`;
                  const active = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <li key={item.segment}>
                      <Link
                        href={href}
                        className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-[13px] transition-colors ${
                          active
                            ? "bg-indigo-500/15 font-medium text-indigo-300"
                            : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
                        }`}
                      >
                        <span>{item.label}</span>
                        {item.badge && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            {item.badge}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800/90 p-3">
          <Link
            href={`/projects/${projectId}/setup`}
            className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 text-[11px] transition-colors hover:border-indigo-500/50"
          >
            <span className="flex items-center gap-2 text-slate-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              OTLP Ready
            </span>
            <span className="font-mono text-indigo-300">Setup →</span>
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800/90 bg-[#0d1220]/90 px-6 backdrop-blur">
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              OTLP: /api/public/otel/v1/traces
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {me && (
              <div className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-xs">
                <span className="hidden text-slate-300 sm:inline">{me.email}</span>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${ROLE_STYLES[me.role]}`}
                >
                  {me.role}
                </span>
                <Link
                  href="/login"
                  className="text-[11px] text-indigo-400 hover:text-indigo-300"
                >
                  Switch
                </Link>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="text-[11px] text-slate-500 hover:text-rose-300"
                >
                  Sign out
                </button>
              </div>
            )}
            <Link
              href={`/projects/${projectId}/setup`}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
            >
              + Connect Agent
            </Link>
          </div>
        </header>

        <main className="flex-1 overflow-x-hidden">
          <div className="mx-auto max-w-7xl px-6 py-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
