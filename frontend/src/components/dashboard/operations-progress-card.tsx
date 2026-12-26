import { EmptyBlock } from "@/components/app/state-blocks";
import type { BusinessAnalyticsResponse } from "@/types/dashboard";

interface OperationsProgressCardProps {
  analytics: BusinessAnalyticsResponse | null;
  loading: boolean;
}

function ProgressRow({
  label,
  value,
  total,
  barColor,
}: {
  label: string;
  value: number;
  total: number;
  barColor: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-ink-secondary">{label}</span>
        <span className="font-medium text-navy-900 tabular-nums">
          {value} <span className="text-ink-muted">/ {total}</span>
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-ivory-200/80">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function OperationsProgressCard({
  analytics,
  loading,
}: OperationsProgressCardProps) {
  if (loading && !analytics) {
    return (
      <div className="h-[340px] animate-pulse rounded-xl border border-ivory-200 bg-white p-5">
        <div className="h-4 w-36 rounded bg-ivory-200" />
        <div className="mt-6 space-y-4">
          <div className="h-12 rounded-lg bg-ivory-100" />
          <div className="h-12 rounded-lg bg-ivory-100" />
          <div className="h-12 rounded-lg bg-ivory-100" />
        </div>
      </div>
    );
  }

  if (!analytics) return null;

  const { projects, tasks, leads } = analytics;
  const hasAny =
    projects.total_projects > 0 || tasks.total_tasks > 0 || leads.total_leads > 0;

  return (
    <section
      aria-labelledby="operations-progress-heading"
      className="flex h-full flex-col rounded-xl border border-ivory-200 bg-white p-5"
    >
      <div>
        <h2
          id="operations-progress-heading"
          className="text-sm font-semibold text-navy-900"
        >
          Work & Lead Progress
        </h2>
        <p className="mt-0.5 text-xs text-ink-muted">
          Based on records created in the selected date range
        </p>
      </div>

      {!hasAny ? (
        <div className="mt-5 flex-1">
          <EmptyBlock
            title="No leads, projects, or tasks yet"
            description="Activity created within the selected period will appear here automatically."
          />
        </div>
      ) : (
        <div className="mt-5 flex flex-1 flex-col justify-between gap-5">
          {/* Projects */}
          <div className="space-y-3 rounded-lg border border-ivory-200 bg-ivory-50/60 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-navy-900">Projects</h3>
              <span className="text-[11px] text-ink-muted tabular-nums">
                {projects.total_projects} total
              </span>
            </div>
            <ProgressRow
              label="Active"
              value={projects.active_projects}
              total={projects.total_projects}
              barColor="bg-navy-900"
            />
            <ProgressRow
              label="Completed"
              value={projects.completed_projects}
              total={projects.total_projects}
              barColor="bg-status-sage"
            />
            <ProgressRow
              label="Overdue"
              value={projects.overdue_projects}
              total={projects.total_projects}
              barColor="bg-accent-orange"
            />
          </div>

          {/* Tasks */}
          <div className="space-y-3 rounded-lg border border-ivory-200 bg-ivory-50/60 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-navy-900">Tasks</h3>
              <span className="text-[11px] text-ink-muted tabular-nums">
                {tasks.total_tasks} total
              </span>
            </div>
            <ProgressRow
              label="Completed"
              value={tasks.completed_tasks}
              total={tasks.total_tasks}
              barColor="bg-status-sage"
            />
            <ProgressRow
              label="Pending"
              value={tasks.pending_tasks}
              total={tasks.total_tasks}
              barColor="bg-navy-600"
            />
            <ProgressRow
              label="Overdue"
              value={tasks.overdue_tasks}
              total={tasks.total_tasks}
              barColor="bg-accent-orange"
            />
          </div>

          {/* Leads */}
          <div className="space-y-2.5 rounded-lg border border-ivory-200 bg-ivory-50/60 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-navy-900">Lead Conversion</h3>
              <span className="text-[11px] font-medium text-status-sage tabular-nums">
                {leads.conversion_rate}%
              </span>
            </div>
            <ProgressRow
              label="Converted leads"
              value={leads.converted_leads}
              total={leads.total_leads}
              barColor="bg-status-sage"
            />
          </div>
        </div>
      )}
    </section>
  );
}
