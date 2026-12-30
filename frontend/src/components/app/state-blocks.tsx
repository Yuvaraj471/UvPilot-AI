import { AlertCircle, Inbox, Loader2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { MemberRole } from "@/types/api";

const ROLE_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  staff: "Staff",
};

export function RoleBadge({ role }: { role: MemberRole | null }) {
  if (!role) return null;
  const variant =
    role === "owner"
      ? "navy"
      : role === "admin"
        ? "orange"
        : role === "manager"
          ? "navySoft"
          : "default";

  return (
    <Badge variant={variant} className="text-[11px] font-medium">
      {ROLE_LABELS[role]}
    </Badge>
  );
}

export function LoadingBlock({ label = "Loading..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-xl border border-ivory-200 bg-white p-8 text-center"
    >
      <Loader2 className="h-5 w-5 animate-spin text-navy-900" />
      <p className="text-sm text-ink-muted">{label}</p>
    </div>
  );
}

export function ErrorBlock({
  title = "Unable to load data",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-xl border border-status-crimson/25 bg-status-crimson-soft/75 p-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-status-crimson" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-navy-900">{title}</p>
          <p className="mt-0.5 [overflow-wrap:anywhere] text-xs leading-relaxed text-status-crimson">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="w-full shrink-0 sm:w-auto">
          Try again
        </Button>
      )}
    </div>
  );
}

export function EmptyBlock({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-ivory-300 bg-white/80 px-6 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-ivory-200 bg-ivory-50 text-ink-muted">
        <Inbox className="h-5 w-5" />
      </div>
      <div>
        <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-muted">
          {description}
        </p>
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ForbiddenBlock({
  message = "Your current role does not have permission to perform this action.",
}: {
  message?: string;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border border-accent-orange-border bg-accent-orange-soft/70 p-5"
    >
      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-accent-orange" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-navy-900">Access restricted</p>
        <p className="mt-0.5 [overflow-wrap:anywhere] text-xs leading-relaxed text-ink-secondary">{message}</p>
      </div>
    </div>
  );
}

export function PageHeaderSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading page header"
      className="flex flex-col gap-4 border-b border-ivory-200 pb-5 sm:flex-row sm:items-end sm:justify-between"
    >
      <div className="space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-10 w-28 rounded-lg" />
        <Skeleton className="h-10 w-32 rounded-lg" />
      </div>
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-8 w-8 rounded-lg" />
      </div>
      <Skeleton className="mt-4 h-7 w-20" />
      <Skeleton className="mt-2 h-3 w-32" />
    </div>
  );
}

export function TableSkeleton({
  rows = 5,
  columns = 4,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading table data"
      className="overflow-hidden rounded-xl border border-ivory-200 bg-white"
    >
      <div className="border-b border-ivory-200 bg-ivory-50/70 px-4 py-3">
        <div className="flex gap-4">
          {Array.from({ length: columns }).map((_, colIdx) => (
            <Skeleton key={`hdr-${colIdx}`} className="h-3 flex-1" />
          ))}
        </div>
      </div>
      <div className="divide-y divide-ivory-100">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div key={`row-${rowIdx}`} className="flex items-center gap-4 px-4 py-3.5">
            {Array.from({ length: columns }).map((__, colIdx) => (
              <Skeleton
                key={`cell-${rowIdx}-${colIdx}`}
                className={colIdx === 0 ? "h-4 flex-[1.5]" : "h-4 flex-1"}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PanelSkeleton({ lines = 4 }: { lines?: number }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading panel"
      className="rounded-xl border border-ivory-200 bg-white p-5"
    >
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-2 h-3 w-64 max-w-full" />
      <div className="mt-5 space-y-2.5">
        {Array.from({ length: lines }).map((_, idx) => (
          <Skeleton
            key={`line-${idx}`}
            className={idx === lines - 1 ? "h-3.5 w-2/3" : "h-3.5 w-full"}
          />
        ))}
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading workspace"
      className="space-y-6"
    >
      <PageHeaderSkeleton />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <PanelSkeleton lines={6} />
        </div>
        <PanelSkeleton lines={6} />
      </div>
      <TableSkeleton rows={4} columns={4} />
    </div>
  );
}
