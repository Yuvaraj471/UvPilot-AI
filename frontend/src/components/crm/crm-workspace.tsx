"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { ClientFormSheet } from "@/components/crm/client-form-sheet";
import { LeadStatusBadge } from "@/components/crm/crm-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import { LeadFormSheet } from "@/components/crm/lead-form-sheet";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  StatCardSkeleton,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatCard } from "@/components/ui/stat-card";
import { useToast } from "@/components/ui/toast";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  buildCrmListParams,
  getCrmPermissions,
  parseCrmPage,
  parseCrmTab,
  parseLeadStatus,
} from "@/lib/crm-helpers";
import { formatShortDate } from "@/lib/date-ranges";
import type { MemberRole, TeamMemberListResponse, TeamMemberResponse } from "@/types/api";
import {
  LEAD_ALL_STATUSES,
  type ClientListResponse,
  type ClientResponse,
  type LeadListResponse,
  type LeadResponse,
  type LeadStatus,
} from "@/types/crm";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

const STATUS_FILTER_LABELS: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  lost: "Lost",
  converted: "Converted",
};

interface CrmWorkspaceProps {
  organizationId: string;
  role: MemberRole | null;
}

export function CrmWorkspace({ organizationId, role }: CrmWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const { canModify } = getCrmPermissions(role);

  // URL is the source of truth for tab, search, status filter, and page.
  const tab = parseCrmTab(searchParams.get("tab"));
  const appliedSearch = searchParams.get("search") ?? "";
  const statusFilter = parseLeadStatus(searchParams.get("status"));
  const page = parseCrmPage(searchParams.get("page"));

  const [searchInput, setSearchInput] = React.useState(appliedSearch);
  React.useEffect(() => {
    setSearchInput(appliedSearch);
  }, [appliedSearch]);

  // Org members for assignee name lookup & dropdowns
  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const membersMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of members) {
      map[m.user_id] = m.email;
    }
    return map;
  }, [members]);

  // Leads state
  const [leads, setLeads] = React.useState<LeadResponse[]>([]);
  const [leadsTotal, setLeadsTotal] = React.useState(0);
  const [leadsLoading, setLeadsLoading] = React.useState(false);
  const [leadsError, setLeadsError] = React.useState<string | null>(null);
  const [leadsErrorStatus, setLeadsErrorStatus] = React.useState<number | null>(null);

  // Clients state
  const [clients, setClients] = React.useState<ClientResponse[]>([]);
  const [clientsTotal, setClientsTotal] = React.useState(0);
  const [clientsLoading, setClientsLoading] = React.useState(false);
  const [clientsError, setClientsError] = React.useState<string | null>(null);
  const [clientsErrorStatus, setClientsErrorStatus] = React.useState<number | null>(
    null
  );

  // Form sheets & feedback
  const [leadSheetOpen, setLeadSheetOpen] = React.useState(false);
  const [clientSheetOpen, setClientSheetOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const leadsReqRef = React.useRef(0);
  const clientsReqRef = React.useRef(0);
  const membersReqRef = React.useRef(0);
  const leadsAbortRef = React.useRef<AbortController | null>(null);
  const clientsAbortRef = React.useRef<AbortController | null>(null);
  const membersAbortRef = React.useRef<AbortController | null>(null);

  const updateParams = React.useCallback(
    (updates: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (!value) next.delete(key);
        else next.set(key, value);
      }
      const query = next.toString();
      if (query === searchParams.toString()) return;
      const target = query ? `${pathname}?${query}` : pathname;
      if (replace) {
        router.replace(target, { scroll: false });
      } else {
        router.push(target, { scroll: false });
      }
    },
    [pathname, router, searchParams]
  );

  const fetchMembers = React.useCallback(async (orgId: string) => {
    membersAbortRef.current?.abort();
    const controller = new AbortController();
    membersAbortRef.current = controller;
    const reqId = ++membersReqRef.current;

    try {
      const res = await backendApi<TeamMemberListResponse>(
        `/organizations/${orgId}/members`,
        { organizationId: orgId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== membersReqRef.current) return;
      setMembers(res.members);
    } catch {
      if (controller.signal.aborted || reqId !== membersReqRef.current) return;
      setMembers([]);
    }
  }, []);

  const fetchLeads = React.useCallback(
    async (orgId: string, opts: { search: string; status: LeadStatus | ""; page: number }) => {
      leadsAbortRef.current?.abort();
      const controller = new AbortController();
      leadsAbortRef.current = controller;
      const reqId = ++leadsReqRef.current;

      setLeads([]);
      setLeadsTotal(0);
      setLeadsLoading(true);
      setLeadsError(null);
      setLeadsErrorStatus(null);

      try {
        const query = buildCrmListParams({
          page: opts.page,
          pageSize: PAGE_SIZE,
          search: opts.search,
          status: opts.status,
        });

        const res = await backendApi<LeadListResponse>(
          `/leads?${query}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== leadsReqRef.current) return;

        setLeads(res.items);
        setLeadsTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== leadsReqRef.current) return;
        setLeadsErrorStatus(err instanceof ApiError ? err.status : null);
        setLeadsError(
          err instanceof ApiError ? err.message : "Unable to load leads right now."
        );
      } finally {
        if (reqId === leadsReqRef.current) setLeadsLoading(false);
      }
    },
    []
  );

  const fetchClients = React.useCallback(
    async (orgId: string, opts: { search: string; page: number }) => {
      clientsAbortRef.current?.abort();
      const controller = new AbortController();
      clientsAbortRef.current = controller;
      const reqId = ++clientsReqRef.current;

      setClients([]);
      setClientsTotal(0);
      setClientsLoading(true);
      setClientsError(null);
      setClientsErrorStatus(null);

      try {
        const query = buildCrmListParams({
          page: opts.page,
          pageSize: PAGE_SIZE,
          search: opts.search,
        });

        const res = await backendApi<ClientListResponse>(
          `/clients?${query}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== clientsReqRef.current) return;

        setClients(res.items);
        setClientsTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== clientsReqRef.current) return;
        setClientsErrorStatus(err instanceof ApiError ? err.status : null);
        setClientsError(
          err instanceof ApiError ? err.message : "Unable to load customers right now."
        );
      } finally {
        if (reqId === clientsReqRef.current) setClientsLoading(false);
      }
    },
    []
  );

  // Clear cross-org state and load active org members on org switch.
  React.useEffect(() => {
    setFeedback(null);
    setLeadSheetOpen(false);
    setClientSheetOpen(false);
    setLeads([]);
    setLeadsTotal(0);
    setClients([]);
    setClientsTotal(0);
    setMembers([]);
    void fetchMembers(organizationId);
    return () => {
      leadsAbortRef.current?.abort();
      clientsAbortRef.current?.abort();
      membersAbortRef.current?.abort();
    };
  }, [organizationId, fetchMembers]);

  // Load current tab data whenever org or URL query params change.
  React.useEffect(() => {
    if (tab === "leads") {
      void fetchLeads(organizationId, { search: appliedSearch, status: statusFilter, page });
    } else {
      void fetchClients(organizationId, { search: appliedSearch, page });
    }
  }, [organizationId, tab, appliedSearch, statusFilter, page, fetchLeads, fetchClients]);

  const handleSearchSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    updateParams({
      search: searchInput.trim() || null,
      page: null,
    });
  };

  const handleClearFilters = () => {
    setSearchInput("");
    updateParams({ search: null, status: null, page: null });
  };

  const handleTabChange = (nextTab: "leads" | "clients") => {
    setFeedback(null);
    updateParams({
      tab: nextTab === "leads" ? null : "clients",
      status: null,
      search: null,
      page: null,
    });
  };

  const handleRefresh = () => {
    if (tab === "leads") {
      void fetchLeads(organizationId, { search: appliedSearch, status: statusFilter, page });
    } else {
      void fetchClients(organizationId, { search: appliedSearch, page });
    }
  };

  const isLoading = tab === "leads" ? leadsLoading : clientsLoading;
  const hasFilters = Boolean(appliedSearch.trim() || (tab === "leads" && statusFilter));

  return (
    <div className="space-y-5">
      {/* Segmented Tabs + Primary Action */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="CRM sections"
          className="grid w-full grid-cols-2 items-center gap-1 rounded-xl border border-ivory-200 bg-white p-1 sm:inline-flex sm:w-fit"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "leads"}
            onClick={() => handleTabChange("leads")}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer sm:px-4",
              tab === "leads"
                ? "bg-navy-900 text-ivory-50"
                : "text-ink-secondary hover:text-navy-900"
            )}
          >
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span>Leads</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "clients"}
            onClick={() => handleTabChange("clients")}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer sm:px-4",
              tab === "clients"
                ? "bg-navy-900 text-ivory-50"
                : "text-ink-secondary hover:text-navy-900"
            )}
          >
            <UserCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Customers</span>
          </button>
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isLoading}
            className="h-10 flex-1 sm:h-9 sm:flex-none"
          >
            <RefreshCw className={cn("h-3.5 w-3.5 shrink-0", isLoading && "animate-spin")} />
            Refresh
          </Button>
          {canModify && (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                setFeedback(null);
                if (tab === "leads") setLeadSheetOpen(true);
                else setClientSheetOpen(true);
              }}
              className="h-10 flex-1 sm:h-9 sm:flex-none"
            >
              <Plus className="h-4 w-4 shrink-0" />
              {tab === "leads" ? "New Lead" : "New Customer"}
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-2 rounded-lg border border-status-sage/25 bg-status-sage-soft/75 px-3.5 py-2.5 text-xs text-status-sage sm:items-center"
        >
          <span className="min-w-0 break-words">{feedback}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setFeedback(null)}
            className="shrink-0 cursor-pointer rounded p-0.5 hover:bg-white/60"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Honest Summary Strip (real backend totals only) */}
      {isLoading &&
      (tab === "leads" ? leadsTotal === 0 && !leadsError : clientsTotal === 0 && !clientsError) ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
      ) : (
        !(tab === "leads" ? leadsError : clientsError) && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard
              label={
                tab === "leads"
                  ? hasFilters
                    ? "Matching Leads"
                    : "Total Leads"
                  : hasFilters
                    ? "Matching Customers"
                    : "Total Customers"
              }
              value={tab === "leads" ? leadsTotal : clientsTotal}
              hint={
                hasFilters
                  ? "Total matching records across all pages"
                  : "All records in this organization"
              }
              icon={tab === "leads" ? Users : UserCheck}
              tone="default"
            />
            <StatCard
              label="Showing on Page"
              value={tab === "leads" ? leads.length : clients.length}
              hint={`Page ${page} · ${PAGE_SIZE} per page`}
              tone="default"
            />
            <StatCard
              label="Active Filter"
              value={
                tab === "leads" && statusFilter
                  ? STATUS_FILTER_LABELS[statusFilter]
                  : appliedSearch.trim()
                    ? "Search"
                    : "None"
              }
              hint={
                appliedSearch.trim()
                  ? `Query: "${appliedSearch.trim()}"`
                  : tab === "leads"
                    ? "Filter by server-side status or search"
                    : "Filter by name, email, or company"
              }
              tone={hasFilters ? "accent" : "sage"}
            />
          </div>
        )
      )}

      {/* Search & Status Filter Toolbar */}
      <div className="space-y-3 rounded-xl border border-ivory-200 bg-white p-3 sm:p-3.5">
        <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
            />
            <Input
              type="search"
              aria-label={`Search ${tab === "leads" ? "leads" : "customers"}`}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name, email, or company..."
              maxLength={150}
              className="h-11 bg-ivory-50/40 pl-9 focus:bg-white sm:h-10"
            />
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <Button
              type="submit"
              variant="default"
              size="sm"
              className="h-10 flex-1 px-4 sm:flex-none"
            >
              Search
            </Button>
            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearFilters}
                className="h-10 flex-1 sm:flex-none"
              >
                Clear
              </Button>
            )}
          </div>
        </form>

        {tab === "leads" && (
          <div
            role="group"
            aria-label="Filter leads by status"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              aria-pressed={!statusFilter}
              onClick={() => updateParams({ status: null, page: null })}
              className={cn(
                "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                !statusFilter
                  ? "bg-navy-900 text-ivory-50"
                  : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
              )}
            >
              All
            </button>
            {LEAD_ALL_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={statusFilter === s}
                onClick={() => updateParams({ status: s, page: null })}
                className={cn(
                  "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  statusFilter === s
                    ? "bg-navy-900 text-ivory-50"
                    : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
                )}
              >
                {STATUS_FILTER_LABELS[s]}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Leads View */}
      {tab === "leads" && (
        <div className="space-y-4">
          {leadsError &&
            (leadsErrorStatus === 403 ? (
              <ForbiddenBlock message={leadsError} />
            ) : (
              <ErrorBlock
                title="Could not load leads"
                message={leadsError}
                onRetry={handleRefresh}
              />
            ))}

          {leadsLoading ? (
            <TableSkeleton rows={6} columns={5} />
          ) : leadsError ? null : leads.length === 0 ? (
            <EmptyBlock
              title={
                leadsTotal > 0 && page > 1
                  ? "No leads on this page"
                  : hasFilters
                    ? "No matching leads found"
                    : "No leads yet"
              }
              description={
                leadsTotal > 0 && page > 1
                  ? "The current page is beyond the available results."
                  : hasFilters
                    ? "Try clearing your search or choosing a different status filter."
                    : canModify
                      ? "Create your first lead to start tracking customer enquiries."
                      : "No leads have been added to this organization yet."
              }
              action={
                leadsTotal > 0 && page > 1 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => updateParams({ page: null })}
                  >
                    Go to page 1
                  </Button>
                ) : hasFilters ? (
                  <Button variant="outline" size="sm" onClick={handleClearFilters}>
                    Clear filters
                  </Button>
                ) : canModify ? (
                  <Button size="sm" onClick={() => setLeadSheetOpen(true)}>
                    <Plus className="h-4 w-4" />
                    New Lead
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto rounded-xl border border-ivory-200 bg-white md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[11px] font-medium text-ink-muted">
                      <th className="px-4 py-3">Lead</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Assigned To</th>
                      <th className="px-4 py-3">Created</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory-200/70">
                    {leads.map((lead) => (
                      <tr key={lead.id} className="hover:bg-ivory-50/50">
                        <td className="max-w-[260px] px-4 py-3.5">
                          <Link
                            href={`/app/crm/leads/${lead.id}`}
                            className="break-words font-semibold text-navy-900 hover:underline"
                          >
                            {lead.name}
                          </Link>
                          <p className="mt-0.5 break-words text-[11px] text-ink-muted">
                            {[lead.company, lead.email].filter(Boolean).join(" | ") || "-"}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <LeadStatusBadge status={lead.status} />
                        </td>
                        <td className="px-4 py-3.5 text-ink-secondary">
                          {lead.source || "-"}
                        </td>
                        <td className="max-w-[200px] break-all px-4 py-3.5 text-ink-secondary">
                          {lead.assigned_to
                            ? membersMap[lead.assigned_to] ?? "Team member"
                            : "Unassigned"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-ink-muted">
                          {formatShortDate(lead.created_at)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <Link
                            href={`/app/crm/leads/${lead.id}`}
                            className="font-medium text-navy-900 hover:underline"
                          >
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="space-y-2.5 md:hidden">
                {leads.map((lead) => (
                  <Link
                    key={lead.id}
                    href={`/app/crm/leads/${lead.id}`}
                    className="block min-w-0 overflow-hidden rounded-xl border border-ivory-200 bg-white p-3.5 transition-colors hover:border-ivory-300 sm:p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-semibold text-navy-900">
                          {lead.name}
                        </p>
                        <p className="mt-0.5 [overflow-wrap:anywhere] text-xs text-ink-muted">
                          {lead.company || lead.email || "No company or email"}
                        </p>
                      </div>
                      <span className="shrink-0">
                        <LeadStatusBadge status={lead.status} />
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-ivory-200 pt-2.5 text-[11px] text-ink-muted">
                      <span className="min-w-0 truncate">
                        {lead.assigned_to
                          ? membersMap[lead.assigned_to] ?? "Team member"
                          : "Unassigned"}
                      </span>
                      <span className="shrink-0 whitespace-nowrap">
                        {formatShortDate(lead.created_at)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>

              <CrmPagination
                total={leadsTotal}
                page={page}
                pageSize={PAGE_SIZE}
                label="leads"
                disabled={leadsLoading}
                onPageChange={(nextPage) =>
                  updateParams({ page: nextPage === 1 ? null : String(nextPage) })
                }
              />
            </>
          )}
        </div>
      )}

      {/* Customers View */}
      {tab === "clients" && (
        <div className="space-y-4">
          {clientsError &&
            (clientsErrorStatus === 403 ? (
              <ForbiddenBlock message={clientsError} />
            ) : (
              <ErrorBlock
                title="Could not load customers"
                message={clientsError}
                onRetry={handleRefresh}
              />
            ))}

          {clientsLoading ? (
            <TableSkeleton rows={6} columns={5} />
          ) : clientsError ? null : clients.length === 0 ? (
            <EmptyBlock
              title={
                clientsTotal > 0 && page > 1
                  ? "No customers on this page"
                  : hasFilters
                    ? "No matching customers found"
                    : "No customers yet"
              }
              description={
                clientsTotal > 0 && page > 1
                  ? "The current page is beyond the available results."
                  : hasFilters
                    ? "Try clearing your search term to see all customers."
                    : canModify
                      ? "Add a customer directly or convert a qualified lead."
                      : "No customers have been added to this organization yet."
              }
              action={
                clientsTotal > 0 && page > 1 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => updateParams({ page: null })}
                  >
                    Go to page 1
                  </Button>
                ) : hasFilters ? (
                  <Button variant="outline" size="sm" onClick={handleClearFilters}>
                    Clear search
                  </Button>
                ) : canModify ? (
                  <Button size="sm" onClick={() => setClientSheetOpen(true)}>
                    <Plus className="h-4 w-4" />
                    New Customer
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto rounded-xl border border-ivory-200 bg-white md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[11px] font-medium text-ink-muted">
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Assigned To</th>
                      <th className="px-4 py-3">Created</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory-200/70">
                    {clients.map((client) => (
                      <tr key={client.id} className="hover:bg-ivory-50/50">
                        <td className="max-w-[240px] px-4 py-3.5">
                          <Link
                            href={`/app/crm/clients/${client.id}`}
                            className="break-words font-semibold text-navy-900 hover:underline"
                          >
                            {client.name}
                          </Link>
                          <p className="mt-0.5 break-words text-[11px] text-ink-muted">
                            {client.company || "-"}
                          </p>
                        </td>
                        <td className="max-w-[260px] break-words px-4 py-3.5 text-ink-secondary">
                          {[client.email, client.phone].filter(Boolean).join(" | ") || "-"}
                        </td>
                        <td className="max-w-[200px] break-all px-4 py-3.5 text-ink-secondary">
                          {client.assigned_to
                            ? membersMap[client.assigned_to] ?? "Team member"
                            : "Unassigned"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-ink-muted">
                          {formatShortDate(client.created_at)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <Link
                            href={`/app/crm/clients/${client.id}`}
                            className="font-medium text-navy-900 hover:underline"
                          >
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="space-y-2.5 md:hidden">
                {clients.map((client) => (
                  <Link
                    key={client.id}
                    href={`/app/crm/clients/${client.id}`}
                    className="block min-w-0 overflow-hidden rounded-xl border border-ivory-200 bg-white p-3.5 transition-colors hover:border-ivory-300 sm:p-4"
                  >
                    <p className="break-words text-sm font-semibold text-navy-900">
                      {client.name}
                    </p>
                    <p className="mt-0.5 [overflow-wrap:anywhere] text-xs text-ink-muted">
                      {client.company || client.email || "Customer account"}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-ivory-200 pt-2.5 text-[11px] text-ink-muted">
                      <span className="min-w-0 truncate">
                        {client.phone || client.email || "No contact info"}
                      </span>
                      <span className="shrink-0 whitespace-nowrap">
                        {formatShortDate(client.created_at)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>

              <CrmPagination
                total={clientsTotal}
                page={page}
                pageSize={PAGE_SIZE}
                label="customers"
                disabled={clientsLoading}
                onPageChange={(nextPage) =>
                  updateParams({ page: nextPage === 1 ? null : String(nextPage) })
                }
              />
            </>
          )}
        </div>
      )}

      {/* Slide-Over Create Forms */}
      <LeadFormSheet
        open={leadSheetOpen}
        onOpenChange={setLeadSheetOpen}
        organizationId={organizationId}
        members={members}
        onSaved={(created) => {
          setFeedback(`Lead "${created.name}" created.`);
          toast({
            variant: "success",
            title: "Lead created",
            description: created.name,
          });
          if (tab === "leads") {
            void fetchLeads(organizationId, {
              search: appliedSearch,
              status: statusFilter,
              page,
            });
          }
        }}
      />

      <ClientFormSheet
        open={clientSheetOpen}
        onOpenChange={setClientSheetOpen}
        organizationId={organizationId}
        members={members}
        onSaved={(created) => {
          setFeedback(`Customer "${created.name}" created.`);
          toast({
            variant: "success",
            title: "Customer created",
            description: created.name,
          });
          if (tab === "clients") {
            void fetchClients(organizationId, { search: appliedSearch, page });
          }
        }}
      />
    </div>
  );
}
