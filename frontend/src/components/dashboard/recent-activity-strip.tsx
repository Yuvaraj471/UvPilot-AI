import { EmptyBlock, ErrorBlock, ForbiddenBlock } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { formatShortDate } from "@/lib/date-ranges";
import type { DashboardLeadItem, DashboardProjectItem } from "@/types/dashboard";

interface RecentActivityStripProps {
  leads: DashboardLeadItem[];
  projects: DashboardProjectItem[];
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  onRetry: () => void;
}

export function RecentActivityStrip({
  leads,
  projects,
  loading,
  error,
  errorStatus,
  onRetry,
}: RecentActivityStripProps) {
  if (error) {
    return errorStatus === 403 ? (
      <ForbiddenBlock message={error} />
    ) : (
      <ErrorBlock
        title="Could not load recent records"
        message={error}
        onRetry={onRetry}
      />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Recent Leads */}
      <section
        aria-labelledby="recent-leads-heading"
        className="rounded-xl border border-ivory-200 bg-white p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="recent-leads-heading" className="text-sm font-semibold text-navy-900">
            Recent Leads
          </h2>
          <span className="text-[11px] text-ink-muted">Latest 5</span>
        </div>

        {loading && leads.length === 0 ? (
          <div className="mt-4 space-y-2">
            <div className="h-12 animate-pulse rounded-lg bg-ivory-100" />
            <div className="h-12 animate-pulse rounded-lg bg-ivory-100" />
          </div>
        ) : leads.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              title="No leads yet"
              description="Customer enquiries added in CRM will appear here."
            />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-ivory-200/70 rounded-lg border border-ivory-200">
            {leads.map((lead) => (
              <li
                key={lead.id}
                className="flex flex-col justify-between gap-2 px-3.5 py-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-navy-900">
                    {lead.name}
                  </p>
                  <p className="truncate text-[11px] text-ink-muted">
                    {lead.company || lead.source || "Direct enquiry"} |{" "}
                    {formatShortDate(lead.created_at)}
                  </p>
                </div>
                <Badge
                  variant={
                    lead.status === "converted"
                      ? "sage"
                      : lead.status === "qualified"
                        ? "orange"
                        : "default"
                  }
                  className="w-fit capitalize text-[10.5px]"
                >
                  {lead.status}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Recent Projects */}
      <section
        aria-labelledby="recent-projects-heading"
        className="rounded-xl border border-ivory-200 bg-white p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="recent-projects-heading" className="text-sm font-semibold text-navy-900">
            Recent Projects
          </h2>
          <span className="text-[11px] text-ink-muted">Latest 5</span>
        </div>

        {loading && projects.length === 0 ? (
          <div className="mt-4 space-y-2">
            <div className="h-12 animate-pulse rounded-lg bg-ivory-100" />
            <div className="h-12 animate-pulse rounded-lg bg-ivory-100" />
          </div>
        ) : projects.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              title="No projects yet"
              description="Projects created for your team will appear here."
            />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-ivory-200/70 rounded-lg border border-ivory-200">
            {projects.map((project) => (
              <li
                key={project.id}
                className="flex flex-col justify-between gap-2 px-3.5 py-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-navy-900">
                    {project.name}
                  </p>
                  <p className="truncate text-[11px] text-ink-muted">
                    Priority: <span className="capitalize">{project.priority}</span> | Due{" "}
                    {formatShortDate(project.due_date)}
                  </p>
                </div>
                <Badge
                  variant={
                    project.status === "completed"
                      ? "sage"
                      : project.status === "active"
                        ? "navySoft"
                        : "default"
                  }
                  className="w-fit capitalize text-[10.5px]"
                >
                  {project.status.replace("_", " ")}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
