import { AlertCircle, Inbox, Loader2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
