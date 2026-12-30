"use client";

import * as React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Copy, Loader2 } from "lucide-react";
import {
  ErrorBlock,
  ForbiddenBlock,
  PanelSkeleton,
} from "@/components/app/state-blocks";
import { DeactivateOrgDialog } from "@/components/team/deactivate-org-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  buildOrganizationPatch,
  formatTeamTimestamp,
  isValidEmail,
} from "@/lib/team-helpers";
import type { MemberRole, OrganizationResponse } from "@/types/api";

interface FieldErrors {
  name?: string;
  email?: string;
  phone?: string;
  business_type?: string;
}

interface OrganizationSettingsSectionProps {
  organizationId: string;
  actorRole: MemberRole | null;
  onUpdated: (updated: OrganizationResponse) => void;
  onDeactivated: (deactivatedName: string) => void;
}

export function OrganizationSettingsSection({
  organizationId,
  actorRole,
  onUpdated,
  onDeactivated,
}: OrganizationSettingsSectionProps) {
  const { toast } = useToast();
  const canEdit = actorRole === "owner" || actorRole === "admin";
  const isOwner = actorRole === "owner";

  const [org, setOrg] = React.useState<OrganizationResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [businessType, setBusinessType] = React.useState("");

  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [saveNotice, setSaveNotice] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [deactivateOpen, setDeactivateOpen] = React.useState(false);
  const [deactivating, setDeactivating] = React.useState(false);
  const [deactivateError, setDeactivateError] = React.useState<string | null>(
    null
  );

  const fetchAbortRef = React.useRef<AbortController | null>(null);
  const fetchReqIdRef = React.useRef(0);
  const mutationSeqRef = React.useRef(0);
  const orgIdRef = React.useRef(organizationId);
  const canEditRef = React.useRef(canEdit);
  const isOwnerRef = React.useRef(isOwner);
  const prevOrgIdRef = React.useRef(organizationId);

  React.useEffect(() => {
    orgIdRef.current = organizationId;
    canEditRef.current = canEdit;
    isOwnerRef.current = isOwner;
  });

  const hydrate = React.useCallback((data: OrganizationResponse) => {
    setOrg(data);
    setName(data.name);
    setEmail(data.email);
    setPhone(data.phone ?? "");
    setBusinessType(data.business_type ?? "");
  }, []);

  const fetchOrganization = React.useCallback(async () => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const reqId = ++fetchReqIdRef.current;

    setLoading(true);
    setError(null);
    setErrorStatus(null);

    try {
      const data = await backendApi<OrganizationResponse>(
        `/organizations/${organizationId}`,
        { organizationId, signal: controller.signal }
      );
      if (
        controller.signal.aborted ||
        reqId !== fetchReqIdRef.current ||
        orgIdRef.current !== organizationId
      ) {
        return;
      }
      hydrate(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== fetchReqIdRef.current) return;
      setOrg(null);
      setErrorStatus(err instanceof ApiError ? err.status : null);
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to load organization settings right now."
      );
    } finally {
      if (reqId === fetchReqIdRef.current) {
        setLoading(false);
      }
    }
  }, [organizationId, hydrate]);

  React.useEffect(() => {
    if (prevOrgIdRef.current !== organizationId) {
      prevOrgIdRef.current = organizationId;
      mutationSeqRef.current += 1;
      setOrg(null);
      setFieldErrors({});
      setSaveError(null);
      setSaveNotice(null);
      setSaving(false);
      setDeactivateOpen(false);
      setDeactivating(false);
      setDeactivateError(null);
    }
    void fetchOrganization();
  }, [organizationId, fetchOrganization]);

  React.useEffect(() => {
    if (!isOwner) {
      setDeactivateOpen(false);
      setDeactivateError(null);
    }
  }, [isOwner]);

  React.useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      mutationSeqRef.current += 1;
    };
  }, []);

  const orgPatch = React.useMemo(() => {
    if (!org) return null;
    return buildOrganizationPatch(org, {
      name,
      email,
      phone,
      business_type: businessType,
    });
  }, [org, name, email, phone, businessType]);

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!org || !canEditRef.current || saving) return;

    const nextErrors: FieldErrors = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      nextErrors.name = "Organization name must contain at least 2 characters.";
    } else if (trimmedName.length > 150) {
      nextErrors.name = "Organization name cannot exceed 150 characters.";
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !isValidEmail(trimmedEmail)) {
      nextErrors.email = "Enter a valid business email address.";
    }

    if (phone.trim().length > 20) {
      nextErrors.phone = "Phone number cannot exceed 20 characters.";
    }

    if (businessType.trim().length > 100) {
      nextErrors.business_type = "Business type cannot exceed 100 characters.";
    }

    setFieldErrors(nextErrors);
    setSaveError(null);
    setSaveNotice(null);

    if (Object.keys(nextErrors).length > 0 || !orgPatch) return;

    const reqOrgId = organizationId;
    const reqSeq = ++mutationSeqRef.current;
    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq && orgIdRef.current === reqOrgId;

    setSaving(true);
    try {
      const updated = await backendApi<OrganizationResponse>(
        `/organizations/${reqOrgId}`,
        {
          method: "PATCH",
          organizationId: reqOrgId,
          body: orgPatch,
        }
      );
      if (!isStillCurrent() || !canEditRef.current) return;
      hydrate(updated);
      setSaveNotice("Organization details saved.");
      onUpdated(updated);
    } catch (err) {
      if (!isStillCurrent()) return;
      setSaveError(
        err instanceof ApiError
          ? err.message
          : "Unable to save organization settings right now."
      );
    } finally {
      if (isStillCurrent()) {
        setSaving(false);
      }
    }
  }

  async function handleConfirmDeactivate() {
    if (!org || !isOwnerRef.current || deactivating) return;

    const reqOrgId = organizationId;
    const reqOrgName = org.name;
    const reqSeq = ++mutationSeqRef.current;
    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq && orgIdRef.current === reqOrgId;

    setDeactivateError(null);
    setDeactivating(true);
    try {
      await backendApi<void>(`/organizations/${reqOrgId}`, {
        method: "DELETE",
        organizationId: reqOrgId,
      });
      if (!isStillCurrent() || !isOwnerRef.current) return;
      setDeactivateOpen(false);
      onDeactivated(reqOrgName);
    } catch (err) {
      if (!isStillCurrent()) return;
      setDeactivateError(
        err instanceof ApiError
          ? err.message
          : "Unable to deactivate this organization right now."
      );
    } finally {
      if (isStillCurrent()) {
        setDeactivating(false);
      }
    }
  }

  if (loading && !org) {
    return <PanelSkeleton lines={6} />;
  }

  if (error) {
    return errorStatus === 403 ? (
      <ForbiddenBlock message={error} />
    ) : (
      <ErrorBlock
        title="Could not load organization details"
        message={error}
        onRetry={() => void fetchOrganization()}
      />
    );
  }

  if (!org) return null;

  return (
    <div className="space-y-6">
      {/* Profile Form */}
      <form
        onSubmit={handleSave}
        noValidate
        className="space-y-5 rounded-xl border border-ivory-200 bg-white p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-navy-900">
              Organization profile
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              {canEdit
                ? "Manage the workspace name and contact details shown across UvPilot-AI."
                : "Only workspace owners and administrators can update organization details."}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {!canEdit && (
              <Badge variant="default" className="text-[10.5px] font-medium">
                Read-only
              </Badge>
            )}
            <Badge variant={org.is_active ? "sage" : "default"} className="text-[11px]">
              {org.is_active ? "Active" : "Inactive"}
            </Badge>
          </div>
        </div>

        {saveNotice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-status-sage/25 bg-status-sage-soft/75 p-3 text-xs font-medium text-navy-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-status-sage" />
            <span>{saveNotice}</span>
          </div>
        )}

        {saveError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="[overflow-wrap:anywhere]">{saveError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="org-settings-name"
              className="block text-xs font-medium text-navy-900"
            >
              Organization name <span className="text-status-crimson">*</span>
            </label>
            <Input
              id="org-settings-name"
              type="text"
              maxLength={150}
              value={name}
              hasError={Boolean(fieldErrors.name)}
              disabled={!canEdit || saving}
              onChange={(e) => {
                setName(e.target.value);
                if (fieldErrors.name) {
                  setFieldErrors((prev) => ({ ...prev, name: undefined }));
                }
              }}
              aria-describedby={
                fieldErrors.name ? "org-settings-name-error" : undefined
              }
              className="h-11 sm:h-10"
            />
            {fieldErrors.name && (
              <p
                id="org-settings-name-error"
                className="text-xs text-status-crimson"
              >
                {fieldErrors.name}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="org-settings-email"
              className="block text-xs font-medium text-navy-900"
            >
              Business email <span className="text-status-crimson">*</span>
            </label>
            <Input
              id="org-settings-email"
              type="email"
              value={email}
              hasError={Boolean(fieldErrors.email)}
              disabled={!canEdit || saving}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: undefined }));
                }
              }}
              aria-describedby={
                fieldErrors.email ? "org-settings-email-error" : undefined
              }
              className="h-11 sm:h-10"
            />
            {fieldErrors.email && (
              <p
                id="org-settings-email-error"
                className="text-xs text-status-crimson"
              >
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="org-settings-phone"
              className="block text-xs font-medium text-navy-900"
            >
              Phone
            </label>
            <Input
              id="org-settings-phone"
              type="tel"
              maxLength={20}
              value={phone}
              hasError={Boolean(fieldErrors.phone)}
              disabled={!canEdit || saving}
              onChange={(e) => {
                setPhone(e.target.value);
                if (fieldErrors.phone) {
                  setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                }
              }}
              placeholder="+91 98765 43210"
              aria-describedby={
                fieldErrors.phone ? "org-settings-phone-error" : undefined
              }
              className="h-11 sm:h-10"
            />
            {fieldErrors.phone && (
              <p
                id="org-settings-phone-error"
                className="text-xs text-status-crimson"
              >
                {fieldErrors.phone}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="org-settings-business-type"
              className="block text-xs font-medium text-navy-900"
            >
              Business type
            </label>
            <Input
              id="org-settings-business-type"
              type="text"
              maxLength={100}
              value={businessType}
              hasError={Boolean(fieldErrors.business_type)}
              disabled={!canEdit || saving}
              onChange={(e) => {
                setBusinessType(e.target.value);
                if (fieldErrors.business_type) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    business_type: undefined,
                  }));
                }
              }}
              placeholder="e.g. Retail, Services, Wholesale"
              aria-describedby={
                fieldErrors.business_type
                  ? "org-settings-business-type-error"
                  : undefined
              }
              className="h-11 sm:h-10"
            />
            {fieldErrors.business_type && (
              <p
                id="org-settings-business-type-error"
                className="text-xs text-status-crimson"
              >
                {fieldErrors.business_type}
              </p>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-3 border-t border-ivory-100 pt-4 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-ink-muted">Organization ID</dt>
            <dd className="mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-ink-secondary [overflow-wrap:anywhere]">
                {org.id}
              </span>
              <button
                type="button"
                aria-label="Copy organization ID"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(org.id)
                    .then(() =>
                      toast({
                        variant: "success",
                        title: "Organization ID copied",
                        description: org.id,
                      })
                    )
                    .catch(() =>
                      toast({
                        variant: "error",
                        title: "Could not copy organization ID",
                        description:
                          "Clipboard access is unavailable in this browser.",
                      })
                    );
                }}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-ivory-200 bg-ivory-50 px-2 text-[11px] font-medium text-ink-secondary transition-colors cursor-pointer hover:border-ivory-300 hover:text-navy-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-orange motion-reduce:transition-none"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                Copy
              </button>
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Created</dt>
            <dd className="mt-0.5 font-medium text-navy-900 tabular-nums">
              {formatTeamTimestamp(org.created_at)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Last updated</dt>
            <dd className="mt-0.5 font-medium text-navy-900 tabular-nums">
              {formatTeamTimestamp(org.updated_at)}
            </dd>
          </div>
        </dl>

        {canEdit && (
          <div className="flex flex-col-reverse gap-2 border-t border-ivory-100 pt-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving || orgPatch === null}
              onClick={() => {
                hydrate(org);
                setFieldErrors({});
                setSaveError(null);
                setSaveNotice(null);
              }}
              className="h-9 w-full sm:w-auto"
            >
              Discard changes
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={saving || orgPatch === null}
              className="h-9 w-full sm:w-auto"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Saving...
                </>
              ) : (
                "Save changes"
              )}
            </Button>
          </div>
        )}
      </form>

      {/* Owner-only Danger Zone */}
      {isOwner && (
        <section className="space-y-3 rounded-xl border border-status-crimson/30 bg-status-crimson-soft/45 p-4 sm:p-6">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-status-crimson" />
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm font-semibold text-navy-900">
                Danger zone
              </h2>
              <p className="text-xs leading-relaxed text-ink-secondary">
                Deactivating{" "}
                <strong className="font-medium text-navy-900 [overflow-wrap:anywhere]">
                  {org.name}
                </strong>{" "}
                hides it from the workspace list and immediately blocks access for all members. This cannot be undone from the app.
              </p>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={deactivating}
              onClick={() => {
                setDeactivateError(null);
                setDeactivateOpen(true);
              }}
              className="h-9 w-full border-status-crimson/40 bg-white text-status-crimson hover:bg-status-crimson-soft sm:w-auto"
            >
              Deactivate organization
            </Button>
          </div>

          <DeactivateOrgDialog
            open={deactivateOpen}
            onOpenChange={(next) => {
              if (!deactivating) {
                setDeactivateOpen(next);
                if (!next) setDeactivateError(null);
              }
            }}
            organizationName={org.name}
            busy={deactivating}
            error={deactivateError}
            onConfirm={handleConfirmDeactivate}
          />
        </section>
      )}
    </div>
  );
}
