"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CreditCard, FileText, Receipt, X } from "lucide-react";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  PanelSkeleton,
} from "@/components/app/state-blocks";
import { ExpensesSection } from "@/components/finance/expenses-section";
import { InvoicesSection } from "@/components/finance/invoices-section";
import { PaymentsSection } from "@/components/finance/payments-section";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  buildExpenseListParams,
  buildInvoiceListParams,
  buildPaymentListParams,
  getFinancePermissions,
  parseExpenseStatus,
  parseFinancePage,
  parseFinanceTab,
  parseFinanceUuid,
  parseInvoiceStatus,
  parsePaymentMethod,
  type FinanceTab,
} from "@/lib/finance-helpers";
import type { MemberRole } from "@/types/api";
import type { ClientListResponse, ClientResponse } from "@/types/crm";
import type {
  ExpenseListResponse,
  ExpenseResponse,
  ExpenseStatus,
  InvoiceListResponse,
  InvoiceResponse,
  InvoiceStatus,
  PaymentListResponse,
  PaymentMethod,
  PaymentResponse,
} from "@/types/finance";
import type { ProjectListResponse, ProjectResponse } from "@/types/projects";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
const FINANCE_TABS: readonly FinanceTab[] = ["invoices", "expenses", "payments"];

interface FinanceWorkspaceProps {
  organizationId: string;
  role: MemberRole | null;
}

export function FinanceWorkspace({ organizationId, role }: FinanceWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    loadingRole,
    roleError,
    roleErrorStatus,
    switchingOrg,
    retryRoleVerification,
  } = useSession();

  const isVerifyingRole = loadingRole || switchingOrg;
  const roleUnavailable = Boolean(roleError || !role);
  const roleReady = !isVerifyingRole && !roleUnavailable;
  const { canModify } = getFinancePermissions(role, roleReady);
  const tabRefs = React.useRef<Record<FinanceTab, HTMLButtonElement | null>>({
    invoices: null,
    expenses: null,
    payments: null,
  });

  // URL state
  const tab = parseFinanceTab(searchParams.get("tab"));
  const search = searchParams.get("search") ?? "";
  const categoryFilter =
    tab === "expenses" ? searchParams.get("category") ?? "" : "";
  const invoiceStatusFilter =
    tab === "invoices" ? parseInvoiceStatus(searchParams.get("status")) : "";
  const expenseStatusFilter =
    tab === "expenses" ? parseExpenseStatus(searchParams.get("status")) : "";
  const clientFilter =
    tab === "invoices" ? parseFinanceUuid(searchParams.get("client_id")) : "";
  const invoiceFilter =
    tab === "payments" ? parseFinanceUuid(searchParams.get("invoice_id")) : "";
  const methodFilter =
    tab === "payments" ? parsePaymentMethod(searchParams.get("payment_method")) : "";
  const page = parseFinancePage(searchParams.get("page"));

  // Lookups
  const [clients, setClients] = React.useState<ClientResponse[]>([]);
  const [clientsHasMore, setClientsHasMore] = React.useState(false);
  const [clientsLoaded, setClientsLoaded] = React.useState(false);
  const [resolvedClientNames, setResolvedClientNames] = React.useState<
    Record<string, string>
  >({});

  const [projects, setProjects] = React.useState<ProjectResponse[]>([]);
  const [projectsHasMore, setProjectsHasMore] = React.useState(false);
  const [resolvedProjectNames, setResolvedProjectNames] = React.useState<
    Record<string, string>
  >({});

  const [invoicesLookup, setInvoicesLookup] = React.useState<InvoiceResponse[]>([]);
  const [invoicesLookupHasMore, setInvoicesLookupHasMore] = React.useState(false);
  const [invoicesLookupLoaded, setInvoicesLookupLoaded] = React.useState(false);
  const [resolvedInvoices, setResolvedInvoices] = React.useState<
    Record<string, InvoiceResponse>
  >({});

  const clientsMap = React.useMemo(() => {
    const map: Record<string, string> = { ...resolvedClientNames };
    for (const c of clients) map[c.id] = c.name;
    return map;
  }, [clients, resolvedClientNames]);

  const projectsMap = React.useMemo(() => {
    const map: Record<string, string> = { ...resolvedProjectNames };
    for (const p of projects) map[p.id] = p.name;
    return map;
  }, [projects, resolvedProjectNames]);

  const invoicesMap = React.useMemo(() => {
    const map: Record<string, InvoiceResponse> = { ...resolvedInvoices };
    for (const inv of invoicesLookup) map[inv.id] = inv;
    return map;
  }, [invoicesLookup, resolvedInvoices]);

  // Tab datasets
  const [invoices, setInvoices] = React.useState<InvoiceResponse[]>([]);
  const [invoicesTotal, setInvoicesTotal] = React.useState(0);
  const [invoicesLoading, setInvoicesLoading] = React.useState(false);
  const [invoicesError, setInvoicesError] = React.useState<string | null>(null);
  const [invoicesErrorStatus, setInvoicesErrorStatus] = React.useState<number | null>(
    null
  );

  const [expenses, setExpenses] = React.useState<ExpenseResponse[]>([]);
  const [expensesTotal, setExpensesTotal] = React.useState(0);
  const [expensesLoading, setExpensesLoading] = React.useState(false);
  const [expensesError, setExpensesError] = React.useState<string | null>(null);
  const [expensesErrorStatus, setExpensesErrorStatus] = React.useState<number | null>(
    null
  );

  const [payments, setPayments] = React.useState<PaymentResponse[]>([]);
  const [paymentsTotal, setPaymentsTotal] = React.useState(0);
  const [paymentsLoading, setPaymentsLoading] = React.useState(false);
  const [paymentsError, setPaymentsError] = React.useState<string | null>(null);
  const [paymentsErrorStatus, setPaymentsErrorStatus] = React.useState<number | null>(
    null
  );

  const [feedback, setFeedback] = React.useState<string | null>(null);

  // Request identity & abort controllers
  const invoicesReqRef = React.useRef(0);
  const expensesReqRef = React.useRef(0);
  const paymentsReqRef = React.useRef(0);
  const clientsReqRef = React.useRef(0);
  const projectsReqRef = React.useRef(0);
  const invLookupReqRef = React.useRef(0);

  const invoicesAbortRef = React.useRef<AbortController | null>(null);
  const expensesAbortRef = React.useRef<AbortController | null>(null);
  const paymentsAbortRef = React.useRef<AbortController | null>(null);
  const clientsAbortRef = React.useRef<AbortController | null>(null);
  const projectsAbortRef = React.useRef<AbortController | null>(null);
  const invLookupAbortRef = React.useRef<AbortController | null>(null);
  const fallbackAbortRef = React.useRef<AbortController | null>(null);

  const reqClientsRef = React.useRef<Set<string>>(new Set());
  const reqProjectsRef = React.useRef<Set<string>>(new Set());
  const reqInvoicesRef = React.useRef<Set<string>>(new Set());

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
      if (replace) router.replace(target, { scroll: false });
      else router.push(target, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const handleClearFilters = React.useCallback(() => {
    updateParams({
      search: null,
      status: null,
      category: null,
      client_id: null,
      invoice_id: null,
      payment_method: null,
      page: null,
    });
  }, [updateParams]);

  const handleTabChange = (nextTab: FinanceTab) => {
    setFeedback(null);
    updateParams({
      tab: nextTab === "invoices" ? null : nextTab,
      search: null,
      status: null,
      category: null,
      client_id: null,
      invoice_id: null,
      payment_method: null,
      page: null,
    });
  };

  const fetchClientsLookup = React.useCallback(async (orgId: string) => {
    clientsAbortRef.current?.abort();
    const controller = new AbortController();
    clientsAbortRef.current = controller;
    const reqId = ++clientsReqRef.current;

    try {
      const res = await backendApi<ClientListResponse>("/clients?limit=100", {
        organizationId: orgId,
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqId !== clientsReqRef.current) return;
      setClients(res.items);
      setClientsHasMore(res.total > res.items.length);
      setClientsLoaded(true);
    } catch {
      if (controller.signal.aborted || reqId !== clientsReqRef.current) return;
      setClients([]);
      setClientsHasMore(false);
      setClientsLoaded(false);
    }
  }, []);

  const fetchProjectsLookup = React.useCallback(async (orgId: string) => {
    projectsAbortRef.current?.abort();
    const controller = new AbortController();
    projectsAbortRef.current = controller;
    const reqId = ++projectsReqRef.current;

    try {
      const res = await backendApi<ProjectListResponse>("/projects?limit=100", {
        organizationId: orgId,
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqId !== projectsReqRef.current) return;
      setProjects(res.items);
      setProjectsHasMore(res.total > res.items.length);
    } catch {
      if (controller.signal.aborted || reqId !== projectsReqRef.current) return;
      setProjects([]);
      setProjectsHasMore(false);
    }
  }, []);

  const fetchInvoicesLookup = React.useCallback(async (orgId: string) => {
    invLookupAbortRef.current?.abort();
    const controller = new AbortController();
    invLookupAbortRef.current = controller;
    const reqId = ++invLookupReqRef.current;

    try {
      const res = await backendApi<InvoiceListResponse>("/invoices?limit=100", {
        organizationId: orgId,
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqId !== invLookupReqRef.current) return;
      setInvoicesLookup(res.items);
      setInvoicesLookupHasMore(res.total > res.items.length);
      setInvoicesLookupLoaded(true);
    } catch {
      if (controller.signal.aborted || reqId !== invLookupReqRef.current) return;
      setInvoicesLookup([]);
      setInvoicesLookupHasMore(false);
      setInvoicesLookupLoaded(false);
    }
  }, []);

  const fetchInvoices = React.useCallback(
    async (
      orgId: string,
      opts: {
        search: string;
        status: InvoiceStatus | "";
        clientId: string;
        page: number;
      }
    ) => {
      invoicesAbortRef.current?.abort();
      const controller = new AbortController();
      invoicesAbortRef.current = controller;
      const reqId = ++invoicesReqRef.current;

      setInvoices([]);
      setInvoicesTotal(0);
      setInvoicesLoading(true);
      setInvoicesError(null);
      setInvoicesErrorStatus(null);

      try {
        const query = buildInvoiceListParams({
          page: opts.page,
          pageSize: PAGE_SIZE,
          search: opts.search,
          status: opts.status,
          clientId: opts.clientId,
        });

        const res = await backendApi<InvoiceListResponse>(
          `/invoices?${query}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== invoicesReqRef.current) return;
        setInvoices(res.items);
        setInvoicesTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== invoicesReqRef.current) return;
        setInvoicesErrorStatus(err instanceof ApiError ? err.status : null);
        setInvoicesError(
          err instanceof ApiError ? err.message : "Unable to load invoices right now."
        );
      } finally {
        if (reqId === invoicesReqRef.current) setInvoicesLoading(false);
      }
    },
    []
  );

  const fetchExpenses = React.useCallback(
    async (
      orgId: string,
      opts: {
        search: string;
        category: string;
        status: ExpenseStatus | "";
        page: number;
      }
    ) => {
      expensesAbortRef.current?.abort();
      const controller = new AbortController();
      expensesAbortRef.current = controller;
      const reqId = ++expensesReqRef.current;

      setExpenses([]);
      setExpensesTotal(0);
      setExpensesLoading(true);
      setExpensesError(null);
      setExpensesErrorStatus(null);

      try {
        const query = buildExpenseListParams({
          page: opts.page,
          pageSize: PAGE_SIZE,
          search: opts.search,
          category: opts.category,
          status: opts.status,
        });

        const res = await backendApi<ExpenseListResponse>(
          `/expenses?${query}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== expensesReqRef.current) return;
        setExpenses(res.items);
        setExpensesTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== expensesReqRef.current) return;
        setExpensesErrorStatus(err instanceof ApiError ? err.status : null);
        setExpensesError(
          err instanceof ApiError ? err.message : "Unable to load expenses right now."
        );
      } finally {
        if (reqId === expensesReqRef.current) setExpensesLoading(false);
      }
    },
    []
  );

  const fetchPayments = React.useCallback(
    async (
      orgId: string,
      opts: {
        invoiceId: string;
        method: PaymentMethod | "";
        page: number;
      }
    ) => {
      paymentsAbortRef.current?.abort();
      const controller = new AbortController();
      paymentsAbortRef.current = controller;
      const reqId = ++paymentsReqRef.current;

      setPayments([]);
      setPaymentsTotal(0);
      setPaymentsLoading(true);
      setPaymentsError(null);
      setPaymentsErrorStatus(null);

      try {
        const query = buildPaymentListParams({
          page: opts.page,
          pageSize: PAGE_SIZE,
          invoiceId: opts.invoiceId,
          method: opts.method,
        });

        const res = await backendApi<PaymentListResponse>(
          `/payments?${query}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== paymentsReqRef.current) return;
        setPayments(res.items);
        setPaymentsTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== paymentsReqRef.current) return;
        setPaymentsErrorStatus(err instanceof ApiError ? err.status : null);
        setPaymentsError(
          err instanceof ApiError ? err.message : "Unable to load payments right now."
        );
      } finally {
        if (reqId === paymentsReqRef.current) setPaymentsLoading(false);
      }
    },
    []
  );

  // Full cross-org reset
  React.useEffect(() => {
    setFeedback(null);
    setClients([]);
    setClientsHasMore(false);
    setClientsLoaded(false);
    setResolvedClientNames({});
    setProjects([]);
    setProjectsHasMore(false);
    setResolvedProjectNames({});
    setInvoicesLookup([]);
    setInvoicesLookupHasMore(false);
    setInvoicesLookupLoaded(false);
    setResolvedInvoices({});
    setInvoices([]);
    setInvoicesTotal(0);
    setExpenses([]);
    setExpensesTotal(0);
    setPayments([]);
    setPaymentsTotal(0);
    reqClientsRef.current = new Set();
    reqProjectsRef.current = new Set();
    reqInvoicesRef.current = new Set();

    fallbackAbortRef.current?.abort();
    fallbackAbortRef.current = new AbortController();

    return () => {
      invoicesAbortRef.current?.abort();
      expensesAbortRef.current?.abort();
      paymentsAbortRef.current?.abort();
      clientsAbortRef.current?.abort();
      projectsAbortRef.current?.abort();
      invLookupAbortRef.current?.abort();
      fallbackAbortRef.current?.abort();
    };
  }, [organizationId]);

  // Load lightweight lookups once role is verified
  React.useEffect(() => {
    if (!roleReady) return;
    if (tab === "invoices") {
      void fetchClientsLookup(organizationId);
    } else if (tab === "expenses") {
      void fetchProjectsLookup(organizationId);
    } else if (tab === "payments") {
      void fetchInvoicesLookup(organizationId);
    }
  }, [
    organizationId,
    roleReady,
    tab,
    fetchClientsLookup,
    fetchProjectsLookup,
    fetchInvoicesLookup,
  ]);

  // Load active tab dataset
  React.useEffect(() => {
    if (!roleReady) return;
    if (tab === "invoices") {
      void fetchInvoices(organizationId, {
        search,
        status: invoiceStatusFilter,
        clientId: clientFilter,
        page,
      });
    } else if (tab === "expenses") {
      void fetchExpenses(organizationId, {
        search,
        category: categoryFilter,
        status: expenseStatusFilter,
        page,
      });
    } else {
      void fetchPayments(organizationId, {
        invoiceId: invoiceFilter,
        method: methodFilter,
        page,
      });
    }
  }, [
    organizationId,
    roleReady,
    tab,
    search,
    categoryFilter,
    invoiceStatusFilter,
    expenseStatusFilter,
    clientFilter,
    invoiceFilter,
    methodFilter,
    page,
    fetchInvoices,
    fetchExpenses,
    fetchPayments,
  ]);

  // Deduplicated single-record fallbacks when IDs fall outside the latest 100
  React.useEffect(() => {
    if (!roleReady || !clientsHasMore || tab !== "invoices") return;
    const signal = fallbackAbortRef.current?.signal;
    for (const inv of invoices) {
      if (
        inv.client_id &&
        !clientsMap[inv.client_id] &&
        !reqClientsRef.current.has(inv.client_id)
      ) {
        const cid = inv.client_id;
        reqClientsRef.current.add(cid);
        void backendApi<ClientResponse>(`/clients/${cid}`, {
          organizationId,
          signal,
        })
          .then((c) => {
            if (signal?.aborted) return;
            setResolvedClientNames((prev) => ({ ...prev, [cid]: c.name }));
          })
          .catch(() => {});
      }
    }
  }, [organizationId, roleReady, clientsHasMore, tab, invoices, clientsMap]);

  React.useEffect(() => {
    if (!roleReady || !projectsHasMore || tab !== "expenses") return;
    const signal = fallbackAbortRef.current?.signal;
    for (const exp of expenses) {
      if (
        exp.project_id &&
        !projectsMap[exp.project_id] &&
        !reqProjectsRef.current.has(exp.project_id)
      ) {
        const pid = exp.project_id;
        reqProjectsRef.current.add(pid);
        void backendApi<ProjectResponse>(`/projects/${pid}`, {
          organizationId,
          signal,
        })
          .then((p) => {
            if (signal?.aborted) return;
            setResolvedProjectNames((prev) => ({ ...prev, [pid]: p.name }));
          })
          .catch(() => {});
      }
    }
  }, [organizationId, roleReady, projectsHasMore, tab, expenses, projectsMap]);

  React.useEffect(() => {
    if (!roleReady || !invoicesLookupHasMore || tab !== "payments") return;
    const signal = fallbackAbortRef.current?.signal;
    const ids = new Set<string>(payments.map((p) => p.invoice_id));
    if (invoiceFilter) ids.add(invoiceFilter);
    for (const id of ids) {
      if (!invoicesMap[id] && !reqInvoicesRef.current.has(id)) {
        reqInvoicesRef.current.add(id);
        void backendApi<InvoiceResponse>(`/invoices/${id}`, {
          organizationId,
          signal,
        })
          .then((inv) => {
            if (signal?.aborted) return;
            setResolvedInvoices((prev) => ({ ...prev, [id]: inv }));
          })
          .catch(() => {});
      }
    }
  }, [
    organizationId,
    roleReady,
    invoicesLookupHasMore,
    tab,
    payments,
    invoiceFilter,
    invoicesMap,
  ]);

  if (isVerifyingRole) {
    return <PanelSkeleton lines={5} />;
  }

  if (roleUnavailable) {
    return roleErrorStatus === 403 ? (
      <ForbiddenBlock
        message={roleError ?? "You do not have access to this organization."}
      />
    ) : (
      <ErrorBlock
        title="Unable to verify permissions"
        message={
          roleError ??
          "Your role could not be verified for this workspace. Please try again."
        }
        onRetry={retryRoleVerification}
      />
    );
  }

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const idx = FINANCE_TABS.indexOf(tab);
    let nextTab: FinanceTab | null = null;
    if (event.key === "ArrowRight") {
      nextTab = FINANCE_TABS[(idx + 1) % FINANCE_TABS.length];
    } else if (event.key === "ArrowLeft") {
      nextTab =
        FINANCE_TABS[(idx - 1 + FINANCE_TABS.length) % FINANCE_TABS.length];
    } else if (event.key === "Home") {
      nextTab = FINANCE_TABS[0];
    } else if (event.key === "End") {
      nextTab = FINANCE_TABS[FINANCE_TABS.length - 1];
    }
    if (!nextTab) return;
    event.preventDefault();
    handleTabChange(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <div className="space-y-5">
      {/* 3-Tab Segmented Switcher */}
      <div
        role="tablist"
        aria-label="Finance sections"
        className="grid w-full grid-cols-3 items-center gap-1 rounded-xl border border-ivory-200 bg-white p-1 sm:inline-flex sm:w-fit"
      >
        {(
          [
            { id: "invoices", label: "Invoices", icon: FileText },
            { id: "expenses", label: "Expenses", icon: Receipt },
            { id: "payments", label: "Payments", icon: CreditCard },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el;
              }}
              id={`tab-finance-${item.id}`}
              type="button"
              role="tab"
              tabIndex={active ? 0 : -1}
              aria-selected={active}
              aria-controls={`panel-finance-${item.id}`}
              onClick={() => handleTabChange(item.id)}
              onKeyDown={handleTabKeyDown}
              className={cn(
                "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-orange motion-reduce:transition-none sm:min-h-[36px] sm:px-4",
                active
                  ? "bg-navy-900 text-ivory-50"
                  : "text-ink-secondary hover:text-navy-900"
              )}
            >
              <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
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

      {tab === "invoices" && (
        <div
          id="panel-finance-invoices"
          role="tabpanel"
          aria-labelledby="tab-finance-invoices"
        >
        <InvoicesSection
          organizationId={organizationId}
          canModify={canModify}
          invoices={invoices}
          total={invoicesTotal}
          page={page}
          pageSize={PAGE_SIZE}
          loading={invoicesLoading}
          error={invoicesError}
          errorStatus={invoicesErrorStatus}
          search={search}
          statusFilter={invoiceStatusFilter}
          clientFilter={clientFilter}
          clients={clients}
          clientsMap={clientsMap}
          clientsHasMore={clientsHasMore}
          clientsLoaded={clientsLoaded}
          onUpdateParams={updateParams}
          onClearFilters={handleClearFilters}
          onRefresh={() =>
            void fetchInvoices(organizationId, {
              search,
              status: invoiceStatusFilter,
              clientId: clientFilter,
              page,
            })
          }
          onCreated={(created) => {
            setFeedback(`Draft invoice "${created.invoice_number}" created.`);
            void fetchInvoices(organizationId, {
              search,
              status: invoiceStatusFilter,
              clientId: clientFilter,
              page,
            });
          }}
        />
        </div>
      )}

      {tab === "expenses" && (
        <div
          id="panel-finance-expenses"
          role="tabpanel"
          aria-labelledby="tab-finance-expenses"
        >
        <ExpensesSection
          organizationId={organizationId}
          canModify={canModify}
          expenses={expenses}
          total={expensesTotal}
          page={page}
          pageSize={PAGE_SIZE}
          loading={expensesLoading}
          error={expensesError}
          errorStatus={expensesErrorStatus}
          search={search}
          categoryFilter={categoryFilter}
          statusFilter={expenseStatusFilter}
          projects={projects}
          projectsMap={projectsMap}
          projectsHasMore={projectsHasMore}
          onUpdateParams={updateParams}
          onClearFilters={handleClearFilters}
          onRefresh={() =>
            void fetchExpenses(organizationId, {
              search,
              category: categoryFilter,
              status: expenseStatusFilter,
              page,
            })
          }
          onChanged={(message) => {
            setFeedback(message);
            void fetchExpenses(organizationId, {
              search,
              category: categoryFilter,
              status: expenseStatusFilter,
              page,
            });
          }}
        />
        </div>
      )}

      {tab === "payments" && (
        <div
          id="panel-finance-payments"
          role="tabpanel"
          aria-labelledby="tab-finance-payments"
        >
        <PaymentsSection
          organizationId={organizationId}
          canModify={canModify}
          payments={payments}
          total={paymentsTotal}
          page={page}
          pageSize={PAGE_SIZE}
          loading={paymentsLoading}
          error={paymentsError}
          errorStatus={paymentsErrorStatus}
          invoiceFilter={invoiceFilter}
          methodFilter={methodFilter}
          invoicesLookup={invoicesLookup}
          invoicesMap={invoicesMap}
          invoicesHasMore={invoicesLookupHasMore}
          invoicesLoaded={invoicesLookupLoaded}
          onUpdateParams={updateParams}
          onClearFilters={handleClearFilters}
          onRefresh={() =>
            void fetchPayments(organizationId, {
              invoiceId: invoiceFilter,
              method: methodFilter,
              page,
            })
          }
          onRecorded={() => {
            setFeedback("Payment recorded and invoice balance updated.");
            void fetchInvoicesLookup(organizationId);
            void fetchPayments(organizationId, {
              invoiceId: invoiceFilter,
              method: methodFilter,
              page,
            });
          }}
        />
        </div>
      )}
    </div>
  );
}
