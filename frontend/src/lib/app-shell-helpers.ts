import type { MemberRole } from "@/types/api";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface AppRouteMeta {
  title: string;
  breadcrumbs: BreadcrumbItem[];
}

const UUID_LIKE_SEGMENT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizePathname(pathname: string): string {
  if (!pathname) return "/app";
  const withoutQuery = pathname.split("?")[0]?.split("#")[0] ?? "/app";
  const trimmed = withoutQuery.replace(/\/+$/, "");
  return trimmed || "/";
}

/**
 * Resolve page title and breadcrumb trail strictly from the active App Router pathname.
 */
export function resolveAppRouteMeta(pathname: string): AppRouteMeta {
  const path = normalizePathname(pathname);

  if (path === "/app") {
    return {
      title: "Overview",
      breadcrumbs: [{ label: "Workspace" }, { label: "Overview" }],
    };
  }

  if (path === "/app/crm") {
    return {
      title: "Clients & Leads",
      breadcrumbs: [{ label: "Workspace", href: "/app" }, { label: "Clients & Leads" }],
    };
  }

  if (path.startsWith("/app/crm/leads/")) {
    return {
      title: "Lead Detail",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Clients & Leads", href: "/app/crm" },
        { label: "Lead" },
      ],
    };
  }

  if (path.startsWith("/app/crm/clients/")) {
    return {
      title: "Client Detail",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Clients & Leads", href: "/app/crm" },
        { label: "Client" },
      ],
    };
  }

  if (path === "/app/projects") {
    return {
      title: "Projects & Tasks",
      breadcrumbs: [{ label: "Workspace", href: "/app" }, { label: "Projects & Tasks" }],
    };
  }

  if (path.startsWith("/app/projects/")) {
    return {
      title: "Project Detail",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Projects & Tasks", href: "/app/projects" },
        { label: "Project" },
      ],
    };
  }

  if (path === "/app/finance") {
    return {
      title: "Finance",
      breadcrumbs: [{ label: "Workspace", href: "/app" }, { label: "Finance" }],
    };
  }

  if (path.startsWith("/app/finance/invoices/")) {
    return {
      title: "Invoice Detail",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Finance", href: "/app/finance" },
        { label: "Invoice" },
      ],
    };
  }

  if (path === "/app/insights") {
    return {
      title: "Business Insights",
      breadcrumbs: [{ label: "Workspace", href: "/app" }, { label: "Business Insights" }],
    };
  }

  if (path === "/app/automations") {
    return {
      title: "Automations",
      breadcrumbs: [{ label: "Workspace", href: "/app" }, { label: "Automations" }],
    };
  }

  if (path.startsWith("/app/automations/executions/")) {
    return {
      title: "Execution Detail",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Automations", href: "/app/automations" },
        { label: "Execution" },
      ],
    };
  }

  if (path.startsWith("/app/automations/")) {
    return {
      title: "Workflow Detail",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Automations", href: "/app/automations" },
        { label: "Workflow" },
      ],
    };
  }

  if (path === "/app/approvals") {
    return {
      title: "Approvals",
      breadcrumbs: [{ label: "Workspace", href: "/app" }, { label: "Approvals" }],
    };
  }

  if (path === "/app/settings/team") {
    return {
      title: "Team & Organization",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Team & Organization" },
      ],
    };
  }

  const segments = path.split("/").filter(Boolean);
  const last = segments[segments.length - 1] ?? "Workspace";
  const readable = UUID_LIKE_SEGMENT.test(last)
    ? "Detail"
    : last
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (char) => char.toUpperCase());

  return {
    title: readable,
    breadcrumbs: [{ label: "Workspace", href: "/app" }, { label: readable }],
  };
}

/**
 * Only owner, admin, and manager roles may view pending approval counts in the sidebar.
 * Staff and unverified/null roles never trigger approval count fetches or render a badge.
 */
export function canViewPendingApprovalBadge(
  role: MemberRole | null | undefined
): boolean {
  return role === "owner" || role === "admin" || role === "manager";
}

/**
 * Format a numeric pending count for compact sidebar badges without fabricating values.
 */
export function formatBadgeCount(count: number | null | undefined): string | null {
  if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) {
    return null;
  }
  const normalized = Math.floor(count);
  if (normalized <= 0) return null;
  return normalized > 99 ? "99+" : String(normalized);
}

/**
 * Throttle background refreshes so navigation does not aggressively poll the backend.
 */
export function shouldRefreshApprovalBadge(
  lastFetchedAtMs: number | null,
  nowMs: number,
  minIntervalMs = 60_000
): boolean {
  if (lastFetchedAtMs === null || !Number.isFinite(lastFetchedAtMs)) {
    return true;
  }
  return nowMs - lastFetchedAtMs >= minIntervalMs;
}
