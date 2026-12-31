"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ApiError,
  apiRequest,
  backendApi,
  setOnUnauthorizedHandler,
} from "@/lib/api-client";
import type {
  MemberRole,
  OrganizationCreate,
  OrganizationListResponse,
  OrganizationResponse,
  TeamMemberListResponse,
  UserResponse,
} from "@/types/api";

interface SessionContextValue {
  user: UserResponse;
  organizations: OrganizationResponse[];
  activeOrg: OrganizationResponse | null;
  activeRole: MemberRole | null;
  loadingOrgs: boolean;
  loadingRole: boolean;
  roleError: string | null;
  roleErrorStatus: number | null;
  switchError: string | null;
  error: string | null;
  errorStatus: number | null;
  switchingOrg: boolean;
  clearSwitchError: () => void;
  refreshOrganizations: () => Promise<void>;
  updateOrganizationInContext: (updated: OrganizationResponse) => void;
  updateUserInContext: (updated: UserResponse) => void;
  retryRoleVerification: () => void;
  selectOrganization: (orgId: string) => Promise<void>;
  createOrganization: (payload: OrganizationCreate) => Promise<OrganizationResponse>;
  logout: () => Promise<void>;
  hasRole: (...roles: MemberRole[]) => boolean;
}

const SessionContext = React.createContext<SessionContextValue | null>(null);

interface SessionProviderProps {
  initialUser: UserResponse;
  initialActiveOrgId: string | null;
  children: React.ReactNode;
}

export function SessionProvider({
  initialUser,
  initialActiveOrgId,
  children,
}: SessionProviderProps) {
  const router = useRouter();
  const [user, setUser] = React.useState<UserResponse>(initialUser);
  const [organizations, setOrganizations] = React.useState<OrganizationResponse[]>([]);
  const [activeOrgId, setActiveOrgId] = React.useState<string | null>(
    initialActiveOrgId
  );
  const [activeRole, setActiveRole] = React.useState<MemberRole | null>(null);
  const [loadingOrgs, setLoadingOrgs] = React.useState(true);
  const [loadingRole, setLoadingRole] = React.useState(Boolean(initialActiveOrgId));
  const [roleError, setRoleError] = React.useState<string | null>(null);
  const [roleErrorStatus, setRoleErrorStatus] = React.useState<number | null>(null);
  const [switchError, setSwitchError] = React.useState<string | null>(null);
  const [switchingOrg, setSwitchingOrg] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);
  const [roleVerificationVersion, setRoleVerificationVersion] = React.useState(0);

  // Unified sequence ID coordinates refreshOrganizations, selectOrganization, and createOrganization.
  const selectionSeqRef = React.useRef(0);
  const orgsReqIdRef = React.useRef(0);
  const roleReqIdRef = React.useRef(0);
  const activeOrgIdRef = React.useRef<string | null>(initialActiveOrgId);
  const activeRoleRef = React.useRef<MemberRole | null>(null);
  const switchingOrgRef = React.useRef(false);
  const skipRoleFetchOrgIdRef = React.useRef<string | null>(null);

  const orgsAbortRef = React.useRef<AbortController | null>(null);
  const switchAbortRef = React.useRef<AbortController | null>(null);
  const roleAbortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    activeOrgIdRef.current = activeOrgId;
  }, [activeOrgId]);

  React.useEffect(() => {
    activeRoleRef.current = activeRole;
  }, [activeRole]);

  React.useEffect(() => {
    setOnUnauthorizedHandler(() => {
      router.replace("/login?reason=expired");
    });
    return () => {
      setOnUnauthorizedHandler(null);
      orgsAbortRef.current?.abort();
      switchAbortRef.current?.abort();
      roleAbortRef.current?.abort();
    };
  }, [router]);

  const activeOrg = React.useMemo(
    () => organizations.find((org) => org.id === activeOrgId) ?? null,
    [organizations, activeOrgId]
  );

  const invalidateRoleState = React.useCallback((markLoading: boolean) => {
    roleAbortRef.current?.abort();
    roleReqIdRef.current += 1;
    activeRoleRef.current = null;
    setActiveRole(null);
    setRoleError(null);
    setRoleErrorStatus(null);
    setLoadingRole(markLoading);
  }, []);

  const loadRoleForOrg = React.useCallback(
    async (orgId: string) => {
      roleAbortRef.current?.abort();
      const controller = new AbortController();
      roleAbortRef.current = controller;
      const reqId = ++roleReqIdRef.current;

      activeRoleRef.current = null;
      setActiveRole(null);
      setRoleError(null);
      setRoleErrorStatus(null);
      setLoadingRole(true);

      try {
        const res = await backendApi<TeamMemberListResponse>(
          `/organizations/${orgId}/members`,
          {
            organizationId: orgId,
            signal: controller.signal,
          }
        );

        if (
          controller.signal.aborted ||
          reqId !== roleReqIdRef.current ||
          activeOrgIdRef.current !== orgId
        ) {
          return;
        }

        const selfMember = res.members.find((m) => m.user_id === user.id);
        const verifiedRole = selfMember?.role ?? null;
        activeRoleRef.current = verifiedRole;
        setActiveRole(verifiedRole);
        if (!selfMember) {
          setRoleError("Unable to verify your role for this workspace.");
          setRoleErrorStatus(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          reqId !== roleReqIdRef.current ||
          activeOrgIdRef.current !== orgId
        ) {
          return;
        }
        activeRoleRef.current = null;
        setActiveRole(null);
        setRoleErrorStatus(err instanceof ApiError ? err.status : null);
        setRoleError(
          err instanceof ApiError
            ? err.message
            : "Unable to verify your role right now."
        );
      } finally {
        if (reqId === roleReqIdRef.current && activeOrgIdRef.current === orgId) {
          setLoadingRole(false);
        }
      }
    },
    [user.id]
  );

  const persistOrgSelection = React.useCallback(
    async (orgId: string, signal?: AbortSignal) => {
      await apiRequest<{ organization: OrganizationResponse }>("/api/auth/org", {
        method: "POST",
        body: { organization_id: orgId },
        signal,
      });
    },
    []
  );

  const refreshOrganizations = React.useCallback(async () => {
    orgsAbortRef.current?.abort();
    const controller = new AbortController();
    orgsAbortRef.current = controller;
    const reqId = ++orgsReqIdRef.current;
    const selectionSeqAtStart = selectionSeqRef.current;
    const startedDuringSwitch = switchingOrgRef.current;

    // Invalidate role immediately when idle so stale role info cannot remain
    // authoritative while membership or organization status is being re-verified.
    if (!startedDuringSwitch) {
      invalidateRoleState(true);
    }
    setLoadingOrgs(true);
    setError(null);
    setErrorStatus(null);

    try {
      const data = await backendApi<OrganizationListResponse>(
        "/organizations?skip=0&limit=100",
        { signal: controller.signal }
      );

      if (controller.signal.aborted || reqId !== orgsReqIdRef.current) return;

      // Always keep the organization list up to date, without clobbering any newer selection.
      setOrganizations(data.items);

      // If an explicit selection or creation was active when refresh started or
      // occurred while refresh was in flight, do not override it or disturb its role state.
      if (
        startedDuringSwitch ||
        switchingOrgRef.current ||
        selectionSeqRef.current !== selectionSeqAtStart
      ) {
        return;
      }

      if (data.items.length === 0) {
        selectionSeqRef.current += 1;
        invalidateRoleState(false);
        activeOrgIdRef.current = null;
        setActiveOrgId(null);
        return;
      }

      const currentId = activeOrgIdRef.current;
      const matching = currentId
        ? data.items.find((o) => o.id === currentId)
        : undefined;
      const target = matching ?? data.items[0];

      if (target.id !== currentId) {
        const mySeq = ++selectionSeqRef.current;
        invalidateRoleState(true);

        await persistOrgSelection(target.id, controller.signal);

        if (
          controller.signal.aborted ||
          reqId !== orgsReqIdRef.current ||
          mySeq !== selectionSeqRef.current
        ) {
          return;
        }

        activeOrgIdRef.current = target.id;
        setActiveOrgId(target.id);
      }

      // Trigger exactly one role verification after refresh resolves the active org.
      setRoleVerificationVersion((v) => v + 1);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== orgsReqIdRef.current) return;
      if (err instanceof ApiError && err.status === 401) return;
      setErrorStatus(err instanceof ApiError ? err.status : null);
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to load your organizations right now."
      );
      if (
        !startedDuringSwitch &&
        !switchingOrgRef.current &&
        selectionSeqRef.current === selectionSeqAtStart
      ) {
        setLoadingRole(false);
        setRoleError("Unable to verify your role until organizations load.");
        setRoleErrorStatus(err instanceof ApiError ? err.status : null);
      }
    } finally {
      if (reqId === orgsReqIdRef.current) {
        setLoadingOrgs(false);
      }
    }
  }, [invalidateRoleState, persistOrgSelection]);

  React.useEffect(() => {
    void refreshOrganizations();
    // Initial hydration on mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Single authoritative effect responsible for verifying role for the active organization.
  const hasOrganizations = organizations.length > 0;
  React.useEffect(() => {
    if (loadingOrgs) return;

    if (!hasOrganizations || !activeOrgId) {
      invalidateRoleState(false);
      return;
    }

    if (skipRoleFetchOrgIdRef.current === activeOrgId) {
      skipRoleFetchOrgIdRef.current = null;
      return;
    }

    void loadRoleForOrg(activeOrgId);
  }, [
    activeOrgId,
    hasOrganizations,
    loadingOrgs,
    roleVerificationVersion,
    invalidateRoleState,
    loadRoleForOrg,
  ]);

  const selectOrganization = React.useCallback(
    async (orgId: string) => {
      // Allow A -> B -> A while B is still in flight; only skip when already settled on orgId.
      if (orgId === activeOrgIdRef.current && !switchingOrg) return;

      const previousRole = activeRoleRef.current;
      switchAbortRef.current?.abort();
      const controller = new AbortController();
      switchAbortRef.current = controller;
      const mySeq = ++selectionSeqRef.current;

      invalidateRoleState(true);
      switchingOrgRef.current = true;
      setSwitchingOrg(true);
      setSwitchError(null);

      try {
        await persistOrgSelection(orgId, controller.signal);

        if (controller.signal.aborted || mySeq !== selectionSeqRef.current) {
          return;
        }

        skipRoleFetchOrgIdRef.current = null;
        if (activeOrgIdRef.current === orgId) {
          // Settled back onto the same org (e.g. A -> B -> A); trigger fresh verification.
          setRoleVerificationVersion((v) => v + 1);
        } else {
          activeOrgIdRef.current = orgId;
          setActiveOrgId(orgId);
        }
        router.refresh();
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (mySeq !== selectionSeqRef.current) return;

        setSwitchError(
          err instanceof ApiError
            ? err.message
            : "Unable to switch organizations right now. Please try again."
        );

        // Preserve previous active organization and restore its valid role cleanly.
        if (activeOrgIdRef.current) {
          if (previousRole) {
            activeRoleRef.current = previousRole;
            setActiveRole(previousRole);
            setRoleError(null);
            setLoadingRole(false);
          } else {
            setRoleVerificationVersion((v) => v + 1);
          }
        } else {
          setLoadingRole(false);
        }
      } finally {
        if (mySeq === selectionSeqRef.current) {
          switchingOrgRef.current = false;
          setSwitchingOrg(false);
        }
      }
    },
    [invalidateRoleState, persistOrgSelection, router, switchingOrg]
  );

  const createOrganization = React.useCallback(
    async (payload: OrganizationCreate) => {
      const previousOrgId = activeOrgIdRef.current;
      const previousRole = activeRoleRef.current;

      const created = await backendApi<OrganizationResponse>("/organizations", {
        method: "POST",
        body: payload,
      });

      // Always keep the newly created organization available in the list,
      // even if activating it fails or another switch occurred.
      setOrganizations((prev) => [
        created,
        ...prev.filter((org) => org.id !== created.id),
      ]);

      switchAbortRef.current?.abort();
      const mySeq = ++selectionSeqRef.current;
      switchingOrgRef.current = true;
      setSwitchingOrg(true);
      setSwitchError(null);
      invalidateRoleState(true);

      try {
        await persistOrgSelection(created.id);
        if (mySeq !== selectionSeqRef.current) {
          return created;
        }

        // Creator is guaranteed owner by POST /api/v1/organizations.
        skipRoleFetchOrgIdRef.current = created.id;
        activeOrgIdRef.current = created.id;
        activeRoleRef.current = "owner";
        setActiveOrgId(created.id);
        setActiveRole("owner");
        setRoleError(null);
        setLoadingRole(false);
        router.refresh();
      } catch (err) {
        if (mySeq !== selectionSeqRef.current) {
          return created;
        }

        // Preserve previous active organization and its valid role, and surface
        // a clear recoverable error so the user can select the new org later.
        activeOrgIdRef.current = previousOrgId;
        setActiveOrgId(previousOrgId);
        if (previousOrgId && previousRole) {
          activeRoleRef.current = previousRole;
          setActiveRole(previousRole);
          setRoleError(null);
          setLoadingRole(false);
        } else if (previousOrgId) {
          setRoleVerificationVersion((v) => v + 1);
        } else {
          setLoadingRole(false);
        }

        const reason =
          err instanceof ApiError
            ? err.message
            : "Could not activate the new workspace automatically.";
        setSwitchError(
          `"${created.name}" was created and added to your list, but could not be activated right now (${reason}). You can select it from the workspace switcher to try again.`
        );
      } finally {
        if (mySeq === selectionSeqRef.current) {
          switchingOrgRef.current = false;
          setSwitchingOrg(false);
        }
      }

      return created;
    },
    [invalidateRoleState, persistOrgSelection, router]
  );

  const logout = React.useCallback(async () => {
    orgsAbortRef.current?.abort();
    switchAbortRef.current?.abort();
    roleAbortRef.current?.abort();
    try {
      await apiRequest("/api/auth/logout", {
        method: "POST",
        skipUnauthorizedRedirect: true,
      });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }, [router]);

  const clearSwitchError = React.useCallback(() => {
    setSwitchError(null);
  }, []);

  const updateOrganizationInContext = React.useCallback(
    (updated: OrganizationResponse) => {
      setOrganizations((prev) =>
        prev.map((org) => (org.id === updated.id ? updated : org))
      );
    },
    []
  );

  const retryRoleVerification = React.useCallback(() => {
    if (activeOrgIdRef.current) {
      setRoleVerificationVersion((v) => v + 1);
    }
  }, []);

  const hasRole = React.useCallback(
    (...roles: MemberRole[]) => {
      return activeRole !== null && !loadingRole && roles.includes(activeRole);
    },
    [activeRole, loadingRole]
  );

  const value = React.useMemo<SessionContextValue>(
    () => ({
      user,
      organizations,
      activeOrg,
      activeRole,
      loadingOrgs,
      loadingRole,
      roleError,
      roleErrorStatus,
      switchError,
      error,
      errorStatus,
      switchingOrg,
      clearSwitchError,
      refreshOrganizations,
      updateOrganizationInContext,
      updateUserInContext: setUser,
      retryRoleVerification,
      selectOrganization,
      createOrganization,
      logout,
      hasRole,
    }),
    [
      user,
      organizations,
      activeOrg,
      activeRole,
      loadingOrgs,
      loadingRole,
      roleError,
      roleErrorStatus,
      switchError,
      error,
      errorStatus,
      switchingOrg,
      clearSwitchError,
      refreshOrganizations,
      updateOrganizationInContext,
      retryRoleVerification,
      selectOrganization,
      createOrganization,
      logout,
      hasRole,
    ]
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = React.useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used inside SessionProvider.");
  }
  return ctx;
}
