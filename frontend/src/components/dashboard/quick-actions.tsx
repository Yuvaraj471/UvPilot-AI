import Link from "next/link";
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  FolderKanban,
  Landmark,
  ShieldCheck,
  Users,
  Workflow,
} from "lucide-react";
import { canViewPendingApprovalBadge } from "@/lib/app-shell-helpers";
import {
  buildQuickActions,
  type QuickActionIconKey,
} from "@/lib/dashboard-helpers";
import type { MemberRole } from "@/types/api";

const ICON_MAP: Record<
  QuickActionIconKey,
  React.ComponentType<{ className?: string }>
> = {
  leads: Users,
  projects: FolderKanban,
  finance: Landmark,
  insights: ChartNoAxesCombined,
  automations: Workflow,
  approvals: ShieldCheck,
};

interface QuickActionsProps {
  role: MemberRole | null;
  loadingRole: boolean;
}

export function QuickActions({ role, loadingRole }: QuickActionsProps) {
  const canManage = !loadingRole && canViewPendingApprovalBadge(role);
  const actions = buildQuickActions(canManage);

  return (
    <section
      aria-labelledby="quick-actions-heading"
      className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="quick-actions-heading"
          className="text-sm font-semibold text-navy-900"
        >
          Quick Actions
        </h2>
        <span className="text-[11px] text-ink-muted">Common workflows</span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {actions.map((action) => {
          const Icon = ICON_MAP[action.icon];
          return (
            <Link
              key={action.id}
              href={action.href}
              className="group flex min-h-11 items-start gap-2.5 rounded-lg border border-ivory-200 bg-ivory-50/60 p-3 transition-colors hover:border-navy-600/35 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"
            >
              <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ivory-200 bg-white text-navy-900 transition-colors group-hover:border-accent-orange-border group-hover:text-accent-orange">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-1 text-xs font-semibold text-navy-900">
                  <span className="truncate">{action.label}</span>
                  <ArrowUpRight
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent-orange motion-reduce:transform-none"
                  />
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-ink-muted">
                  {action.description}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
