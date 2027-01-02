"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  Building2,
  ChartNoAxesCombined,
  ChevronDown,
  Copy,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  UsersRound,
  Workflow,
  X,
} from "lucide-react";
import { UvPilotMark } from "@/components/brand/uvpilot-mark";
import { useSession } from "@/components/app/session-context";
import { RoleBadge } from "@/components/app/state-blocks";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ToastProvider, useToast } from "@/components/ui/toast";
import {
  canViewPendingApprovalBadge,
  formatBadgeCount,
  resolveAppRouteMeta,
  shouldRefreshApprovalBadge,
} from "@/lib/app-shell-helpers";
import { fetchExecutionSummary } from "@/lib/automations-api";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeKey?: "pending_approvals";
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const APP_NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { href: "/app", label: "Overview", icon: LayoutDashboard },
      { href: "/app/crm", label: "Clients & Leads", icon: Users },
      { href: "/app/projects", label: "Projects & Tasks", icon: FolderKanban },
      { href: "/app/finance", label: "Finance", icon: Landmark },
    ],
  },
  {
    label: "Intelligence & Automation",
    items: [
      { href: "/app/insights", label: "Business Insights", icon: ChartNoAxesCombined },
      { href: "/app/automations", label: "Automations", icon: Workflow },
      {
        href: "/app/approvals",
        label: "Approvals",
        icon: ShieldCheck,
        badgeKey: "pending_approvals",
      },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/app/settings/team", label: "Team & Organization", icon: UsersRound },
    ],
  },
];

function getInitials(email: string): string {
  const local = email.split("@")[0]?.trim() ?? "";
  if (!local) return "U";
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

function usePendingApprovalsCount(pathname: string): string | null {
  const { activeOrg, activeRole, loadingRole } = useSession();
  const orgId = activeOrg?.id ?? null;
  const allowed = !loadingRole && canViewPendingApprovalBadge(activeRole);

  const [badgeState, setBadgeState] = React.useState<{
    orgId: string;
    count: number;
  } | null>(null);
  const lastFetchedRef = React.useRef<{ orgId: string; at: number } | null>(null);

  React.useEffect(() => {
    if (!orgId || !allowed) {
      return;
    }

    const now = Date.now();
    const lastForOrg =
      lastFetchedRef.current?.orgId === orgId ? lastFetchedRef.current.at : null;
    if (!shouldRefreshApprovalBadge(lastForOrg, now)) {
      return;
    }

    const controller = new AbortController();
    lastFetchedRef.current = { orgId, at: now };

    fetchExecutionSummary(orgId, controller.signal)
      .then((summary) => {
        if (controller.signal.aborted) return;
        setBadgeState({ orgId, count: summary.awaiting_approval });
      })
      .catch(() => {
        // Fail silently: never show fabricated counts in sidebar navigation.
      });

    return () => {
      controller.abort();
    };
  }, [orgId, allowed, pathname]);

  if (!orgId || !allowed || !badgeState || badgeState.orgId !== orgId) {
    return null;
  }
  return formatBadgeCount(badgeState.count);
}

function SidebarContent({
  pendingBadge,
  onNavigate,
}: {
  pendingBadge: string | null;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const {
    user,
    organizations,
    activeOrg,
    activeRole,
    loadingRole,
    switchingOrg,
    selectOrganization,
    logout,
  } = useSession();

  return (
    <div className="flex min-h-full flex-col justify-between">
      <div>
        <Link
          href="/app"
          onClick={onNavigate}
          className="flex min-h-11 items-center gap-2.5 rounded-lg px-2 pb-4 pt-1"
        >
          <UvPilotMark className="h-7 w-7 shrink-0" />
          <span className="text-[17px] font-semibold tracking-tight text-navy-900">
            UvPilot<span className="ml-0.5 text-accent-orange">AI</span>
          </span>
        </Link>

        {/* Organization Switcher */}
        <div className="mb-5 rounded-xl border border-ivory-200 bg-ivory-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              Workspace
            </span>
            {loadingRole || switchingOrg ? (
              <span className="text-[11px] text-ink-muted">Checking...</span>
            ) : (
              <RoleBadge role={activeRole} />
            )}
          </div>

          {organizations.length > 0 ? (
            <select
              aria-label="Select active organization"
              value={activeOrg?.id ?? ""}
              disabled={switchingOrg}
              onChange={(e) => {
                if (e.target.value) {
                  void selectOrganization(e.target.value);
                  onNavigate?.();
                }
              }}
              className="mt-2 h-11 w-full rounded-lg border border-ivory-300 bg-white px-2.5 text-xs font-medium text-navy-900 focus:border-navy-900 disabled:opacity-60 lg:h-9.5"
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="mt-2 text-xs text-ink-muted">No organization yet</p>
          )}
        </div>

        <nav aria-label="Workspace navigation" className="space-y-5">
          {APP_NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-ink-muted">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.href === "/app"
                      ? pathname === "/app"
                      : pathname === item.href ||
                        pathname.startsWith(`${item.href}/`);
                  const badgeText =
                    item.badgeKey === "pending_approvals" ? pendingBadge : null;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors lg:min-h-9.5",
                        isActive
                          ? "border border-ivory-200 bg-ivory-100 text-navy-900"
                          : "border border-transparent text-ink-secondary hover:bg-ivory-50 hover:text-navy-900"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          aria-hidden="true"
                          className={cn(
                            "h-4 w-4 shrink-0",
                            isActive ? "text-accent-orange" : "text-ink-muted"
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {badgeText && (
                        <span
                          aria-label={`${badgeText} pending approval${badgeText === "1" ? "" : "s"}`}
                          className="inline-flex min-w-5 items-center justify-center rounded-full border border-accent-orange-border bg-accent-orange-soft px-1.5 py-0.5 text-[10px] font-semibold leading-none text-accent-orange tabular-nums"
                        >
                          {badgeText}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* Signed-in User Footer */}
      <div className="mt-6 space-y-2.5 border-t border-ivory-200 pt-4">
        <div className="px-2">
          <p className="text-[11px] font-medium text-ink-muted">Signed in as</p>
          <p className="mt-0.5 truncate text-xs font-medium text-navy-900">
            {user.email}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onNavigate?.();
            void logout();
          }}
          className="min-h-11 w-full justify-start lg:min-h-9"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out
        </Button>
      </div>
    </div>
  );
}

function AccountMenu() {
  const { user, activeOrg, activeRole, logout } = useSession();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function handleCopyEmail() {
    setOpen(false);
    try {
      await navigator.clipboard.writeText(user.email);
      toast({
        variant: "success",
        title: "Email copied",
        description: user.email,
      });
    } catch {
      toast({
        variant: "warning",
        title: "Could not copy email",
        description: "Please copy your email address manually.",
      });
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-ivory-200 bg-white px-2 text-xs font-medium text-navy-900 transition-colors cursor-pointer hover:border-navy-600/40 hover:bg-ivory-50"
      >
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-navy-900 text-[10px] font-semibold text-ivory-50">
          {getInitials(user.email)}
        </span>
        <span className="hidden max-w-[160px] truncate xl:inline">
          {user.email}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "h-3.5 w-3.5 text-ink-muted transition-transform",
            open && "rotate-180"
          )}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account actions"
          className="absolute right-0 top-11 z-40 w-64 rounded-xl border border-ivory-200 bg-white p-1.5 shadow-[0_12px_32px_-8px_rgba(11,21,38,0.18)]"
        >
          <div className="border-b border-ivory-100 px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-navy-900">
              {user.email}
            </p>
            {activeOrg && (
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-ink-muted">
                  {activeOrg.name}
                </span>
                <RoleBadge role={activeRole} />
              </div>
            )}
          </div>

          <div className="py-1">
            <Link
              href="/app/settings/team"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-ivory-50 hover:text-navy-900"
            >
              <Settings className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              Team & Organization
            </Link>
            <Link
              href="/app/settings/team?tab=account"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-ivory-50 hover:text-navy-900"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              Account & Security
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleCopyEmail()}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-ink-secondary transition-colors cursor-pointer hover:bg-ivory-50 hover:text-navy-900"
            >
              <Copy className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              Copy email address
            </button>
          </div>

          <div className="border-t border-ivory-100 pt-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void logout();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-status-crimson transition-colors cursor-pointer hover:bg-status-crimson-soft/70"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    activeOrg,
    activeRole,
    loadingRole,
    switchingOrg,
    switchError,
    clearSwitchError,
  } = useSession();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const pendingBadge = usePendingApprovalsCount(pathname);
  const routeMeta = React.useMemo(
    () => resolveAppRouteMeta(pathname),
    [pathname]
  );

  return (
    <div className="flex min-h-screen bg-ivory-50">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-[260px] shrink-0 overflow-y-auto border-r border-ivory-200 bg-white p-4 lg:block">
        <SidebarContent pendingBadge={pendingBadge} />
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Desktop Contextual Top Header */}
        <header className="sticky top-0 z-30 hidden h-14 items-center justify-between gap-4 border-b border-ivory-200 bg-white/90 px-6 backdrop-blur-md lg:flex xl:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Breadcrumbs items={routeMeta.breadcrumbs} />
            {routeMeta.breadcrumbs[routeMeta.breadcrumbs.length - 1]?.label !==
              routeMeta.title && (
              <>
                <span
                  aria-hidden="true"
                  className="hidden h-4 w-px bg-ivory-200 xl:inline-block"
                />
                <span className="hidden truncate text-xs font-medium text-ink-muted xl:inline">
                  {routeMeta.title}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {activeOrg && (
              <div className="flex items-center gap-2 rounded-lg border border-ivory-200 bg-ivory-50 px-2.5 py-1">
                <Building2
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-ink-muted"
                />
                <span className="max-w-[160px] truncate text-xs font-medium text-navy-900">
                  {activeOrg.name}
                </span>
                {!loadingRole && !switchingOrg && (
                  <RoleBadge role={activeRole} />
                )}
              </div>
            )}
            <AccountMenu />
          </div>
        </header>

        {/* Mobile / Tablet Top Header */}
        <header className="sticky top-0 z-30 flex h-[60px] items-center justify-between gap-2 border-b border-ivory-200 bg-white/95 px-4 backdrop-blur-md lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <UvPilotMark className="h-7 w-7 shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-navy-900">
                {activeOrg ? activeOrg.name : "UvPilot-AI"}
              </p>
              <p className="truncate text-[11px] text-ink-muted">
                {routeMeta.title}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!loadingRole && !switchingOrg && <RoleBadge role={activeRole} />}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  aria-label="Open workspace navigation"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-ivory-200 bg-ivory-50 text-navy-900 cursor-pointer"
                >
                  <Menu className="h-5 w-5" aria-hidden="true" />
                </button>
              </SheetTrigger>
              <SheetContent
                className="h-dvh max-h-dvh overflow-hidden p-0"
                closeLabel="Close navigation menu"
              >
                <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
                <SheetDescription className="sr-only">
                  Switch organizations, navigate pages, or sign out.
                </SheetDescription>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-14 touch-pan-y [-webkit-overflow-scrolling:touch]">
                  <SidebarContent
                    pendingBadge={pendingBadge}
                    onNavigate={() => setMobileOpen(false)}
                  />
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8"
        >
          {switchError && (
            <div
              role="alert"
              className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-status-crimson/25 bg-status-crimson-soft p-3.5 text-xs text-status-crimson"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0"
                />
                <div>
                  <p className="font-semibold text-navy-900">
                    Could not switch workspace
                  </p>
                  <p className="mt-0.5 leading-relaxed">{switchError}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={clearSwitchError}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-status-crimson transition-colors cursor-pointer hover:bg-white/60"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <AppShellInner>{children}</AppShellInner>
    </ToastProvider>
  );
}
