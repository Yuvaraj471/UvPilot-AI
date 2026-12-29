"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  Building2,
  ChartNoAxesCombined,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  UsersRound,
  Workflow,
  X,
} from "lucide-react";
import { UvPilotMark } from "@/components/brand/uvpilot-mark";
import { useSession } from "@/components/app/session-context";
import { RoleBadge } from "@/components/app/state-blocks";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  available: boolean;
}

const APP_NAV_ITEMS: NavItem[] = [
  { href: "/app", label: "Overview", icon: LayoutDashboard, available: true },
  { href: "/app/crm", label: "Clients & Leads", icon: Users, available: true },
  { href: "/app/projects", label: "Projects & Tasks", icon: FolderKanban, available: true },
  { href: "/app/finance", label: "Finance", icon: Landmark, available: true },
  { href: "/app/settings/team", label: "Team & Organization", icon: UsersRound, available: true },
  { href: "/app/automations", label: "Automations", icon: Workflow, available: true },
  { href: "/app/approvals", label: "Approvals", icon: ShieldCheck, available: true },
  { href: "/app/insights", label: "Business Insights", icon: ChartNoAxesCombined, available: true },
];

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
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
          className="flex items-center gap-2.5 px-2 pb-5"
        >
          <UvPilotMark className="h-7 w-7" />
          <span className="text-[17px] font-semibold tracking-tight text-navy-900">
            UvPilot<span className="ml-0.5 text-accent-orange">AI</span>
          </span>
        </Link>

        {/* Organization Switcher */}
        <div className="mb-5 rounded-xl border border-ivory-200 bg-ivory-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
              <Building2 className="h-3.5 w-3.5" />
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
              className="mt-2 h-9 w-full rounded-lg border border-ivory-300 bg-white px-2.5 text-xs font-medium text-navy-900 focus:border-navy-900 disabled:opacity-60"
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

        <nav aria-label="Workspace navigation" className="space-y-1">
          {APP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.available &&
              (item.href === "/app"
                ? pathname === "/app"
                : pathname === item.href || pathname.startsWith(`${item.href}/`));

            if (!item.available) {
              return (
                <div
                  key={item.label}
                  className="flex items-center justify-between rounded-lg px-2.5 py-2 text-[13px] text-ink-muted/70"
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  <span className="rounded bg-ivory-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                    Soon
                  </span>
                </div>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[13px] font-medium transition-colors",
                  isActive
                    ? "border border-ivory-200 bg-ivory-100 text-navy-900"
                    : "border border-transparent text-ink-secondary hover:bg-ivory-50 hover:text-navy-900"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    isActive ? "text-accent-orange" : "text-ink-muted"
                  )}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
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
          className="w-full justify-start"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </Button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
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

  // Close mobile drawer whenever route changes.
  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <div className="flex min-h-screen bg-ivory-50">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-[252px] shrink-0 border-r border-ivory-200 bg-white p-4 lg:block">
        <SidebarContent />
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile / Tablet Top Header */}
        <header className="sticky top-0 z-30 flex h-[60px] items-center justify-between border-b border-ivory-200 bg-white/95 px-4 backdrop-blur-md lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <UvPilotMark className="h-7 w-7 shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-navy-900">
                {activeOrg ? activeOrg.name : "UvPilot-AI"}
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
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ivory-200 bg-ivory-50 text-navy-900 cursor-pointer"
                >
                  <Menu className="h-4.5 w-4.5" />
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
                  <SidebarContent onNavigate={() => setMobileOpen(false)} />
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {switchError && (
            <div
              role="alert"
              className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-status-crimson/25 bg-status-crimson-soft p-3.5 text-xs text-status-crimson"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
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
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-status-crimson transition-colors cursor-pointer hover:bg-white/60"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
