"use client";

import { AlertCircle, Calendar, CheckCircle2, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PROJECTS_DATA } from "@/data/showcase-data";

export function ProjectsTab() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-navy-900">Active Projects & Tasks</h4>
            <Badge variant="navySoft" className="py-0 text-[10px]">Backend API ready</Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            Sample preview · authenticated UI screen planned next
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="navySoft">2 active</Badge>
          <Badge variant="orange">1 overdue</Badge>
          <Badge variant="sage">1 completed</Badge>
        </div>
      </div>

      <div className="grid gap-3.5 md:grid-cols-2">
        {PROJECTS_DATA.map((project) => (
          <div
            key={project.id}
            className="rounded-xl border border-ivory-200 bg-white p-4 transition-colors hover:border-ivory-300"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[10px] text-ink-muted">{project.id}</p>
                <h5 className="mt-0.5 text-sm font-semibold text-navy-900 leading-snug">
                  {project.name}
                </h5>
                <p className="text-xs text-ink-muted">{project.client}</p>
              </div>
              <Badge
                variant={
                  project.status === "overdue"
                    ? "orange"
                    : project.status === "completed"
                      ? "sage"
                      : "navySoft"
                }
                className="capitalize text-[10px]"
              >
                {project.status}
              </Badge>
            </div>

            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-muted">Progress</span>
                <span className="font-mono font-medium text-navy-900 tabular-nums">
                  {project.progress}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-ivory-200">
                <div
                  className={
                    project.status === "overdue"
                      ? "h-full rounded-full bg-accent-orange"
                      : project.status === "completed"
                        ? "h-full rounded-full bg-status-sage"
                        : "h-full rounded-full bg-navy-900"
                  }
                  style={{ width: `${project.progress}%` }}
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ivory-200 pt-3 text-[11px] text-ink-muted">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <User className="h-3 w-3" />
                  {project.owner}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  Due {project.dueDate}
                </span>
              </div>

              {project.overdueTasks > 0 ? (
                <span className="inline-flex items-center gap-1 font-medium text-accent-orange">
                  <AlertCircle className="h-3 w-3" />
                  {project.overdueTasks} overdue
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-status-sage">
                  <CheckCircle2 className="h-3 w-3" />
                  {project.openTasks === 0 ? "Completed" : `${project.openTasks} open`}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
