"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Info, Loader2, MailPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  getAllowedInviteRoles,
  isValidEmail,
} from "@/lib/team-helpers";
import type {
  InvitationRole,
  MemberRole,
  OrganizationInvitationCreate,
  OrganizationInvitationResponse,
} from "@/types/api";

interface InviteMemberSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  organizationName: string;
  actorRole: MemberRole | null;
}

function formatExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function InviteMemberSheet({
  open,
  onOpenChange,
  organizationId,
  organizationName,
  actorRole,
}: InviteMemberSheetProps) {
  const allowedRoles = React.useMemo(
    () => getAllowedInviteRoles(actorRole),
    [actorRole]
  );
  const canInvite = allowedRoles.length > 0;

  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<InvitationRole>("staff");
  const [emailError, setEmailError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [sentInvite, setSentInvite] =
    React.useState<OrganizationInvitationResponse | null>(null);

  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null>(null);
  const orgIdRef = React.useRef(organizationId);
  const canInviteRef = React.useRef(canInvite);
  const mutationSeqRef = React.useRef(0);

  orgIdRef.current = organizationId;
  canInviteRef.current = canInvite;

  React.useEffect(() => {
    return () => {
      mutationSeqRef.current += 1;
    };
  }, []);

  React.useEffect(() => {
    const key = open ? organizationId : null;
    const justOpened = open && !wasOpenRef.current;
    const orgChanged = open && initializedKeyRef.current !== key;
    wasOpenRef.current = open;

    if (!open) {
      mutationSeqRef.current += 1;
      initializedKeyRef.current = null;
      setSubmitting(false);
      return;
    }

    if (justOpened || orgChanged) {
      mutationSeqRef.current += 1;
      initializedKeyRef.current = key;
      setEmail("");
      setRole("staff");
      setEmailError(null);
      setFormError(null);
      setSubmitting(false);
      setSentInvite(null);
    }
  }, [open, organizationId]);

  React.useEffect(() => {
    if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
      setRole(allowedRoles[0]);
    }
  }, [allowedRoles, role]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canInviteRef.current || submitting) return;

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setEmailError("Please enter an email address.");
      return;
    }
    if (!isValidEmail(trimmedEmail)) {
      setEmailError("Please enter a valid email address.");
      return;
    }

    setEmailError(null);
    setFormError(null);

    const payload: OrganizationInvitationCreate = {
      email: trimmedEmail,
      role,
    };

    const reqOrgId = organizationId;
    const reqSeq = ++mutationSeqRef.current;
    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq && orgIdRef.current === reqOrgId;

    setSubmitting(true);
    try {
      const invite = await backendApi<OrganizationInvitationResponse>(
        `/organizations/${reqOrgId}/members/invitations`,
        {
          method: "POST",
          organizationId: reqOrgId,
          body: payload,
        }
      );
      if (!isStillCurrent() || !canInviteRef.current) return;
      setSentInvite(invite);
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError) {
        if (err.status === 503) {
          setFormError(
            `${err.message} Any pending invitation created for this attempt was automatically revoked.`
          );
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError("Unable to send the invitation right now. Please try again.");
      }
    } finally {
      if (isStillCurrent()) {
        setSubmitting(false);
      }
    }
  }

  function handleSendAnother() {
    setSentInvite(null);
    setEmail("");
    setRole("staff");
    setEmailError(null);
    setFormError(null);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      <SheetContent className="flex h-dvh w-full max-w-lg flex-col gap-0 overflow-y-auto bg-white p-0">
        <div className="border-b border-ivory-200 px-5 py-4 pr-16 sm:px-6">
          <SheetTitle className="font-sans text-base font-semibold text-navy-900">
            Invite team member
          </SheetTitle>
          <SheetDescription className="mt-1 text-xs leading-relaxed text-ink-muted">
            Send an email invitation to join {organizationName}.
          </SheetDescription>
        </div>

        {sentInvite ? (
          <div className="flex flex-1 flex-col justify-between px-5 py-6 sm:px-6">
            <div className="space-y-4">
              <div
                role="status"
                className="flex items-start gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/75 p-4"
              >
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-status-sage" />
                <div className="min-w-0 space-y-1.5">
                  <p className="text-sm font-semibold text-navy-900">
                    Invitation sent
                  </p>
                  <p className="text-xs leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
                    An invitation was emailed to{" "}
                    <strong className="font-medium text-navy-900">
                      {sentInvite.email}
                    </strong>{" "}
                    with the{" "}
                    <strong className="font-medium text-navy-900">
                      {ROLE_LABELS[sentInvite.role]}
                    </strong>{" "}
                    role.
                  </p>
                  <p className="text-[11px] text-ink-muted tabular-nums">
                    Expires: {formatExpiry(sentInvite.expires_at)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-ivory-200 bg-ivory-50 p-3 text-xs leading-relaxed text-ink-secondary">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                <span>
                  The recipient must verify their email address before accepting via{" "}
                  <code className="rounded bg-ivory-100 px-1 py-0.5">
                    /accept-invite
                  </code>
                  . Listing pending invitations, resending, and revocation are not yet supported.
                </span>
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="w-full sm:w-auto"
              >
                Close
              </Button>
              <Button
                type="button"
                onClick={handleSendAnother}
                className="w-full sm:w-auto"
              >
                <MailPlus className="h-4 w-4" />
                Send another invite
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
            <div className="flex-1 space-y-5 px-5 py-5 sm:px-6">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="[overflow-wrap:anywhere]">{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="invite-member-email"
                  className="block text-xs font-medium text-navy-900"
                >
                  Email address <span className="text-status-crimson">*</span>
                </label>
                <input
                  id="invite-member-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  disabled={submitting || !canInvite}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError(null);
                  }}
                  placeholder="colleague@company.com"
                  aria-invalid={Boolean(emailError)}
                  aria-describedby={
                    emailError ? "invite-member-email-error" : undefined
                  }
                  className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                />
                {emailError && (
                  <p
                    id="invite-member-email-error"
                    className="text-xs text-status-crimson"
                  >
                    {emailError}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="invite-member-role"
                  className="block text-xs font-medium text-navy-900"
                >
                  Role <span className="text-status-crimson">*</span>
                </label>
                <select
                  id="invite-member-role"
                  value={role}
                  disabled={submitting || !canInvite}
                  onChange={(e) => setRole(e.target.value as InvitationRole)}
                  className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                >
                  {allowedRoles.map((option) => (
                    <option key={option} value={option}>
                      {ROLE_LABELS[option]}
                    </option>
                  ))}
                </select>
                <p className="text-xs leading-relaxed text-ink-muted">
                  {ROLE_DESCRIPTIONS[role]}
                </p>
                {actorRole === "admin" && (
                  <p className="text-[11px] text-ink-muted">
                    Only workspace owners can invite administrators.
                  </p>
                )}
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-ivory-200 bg-ivory-50 p-3 text-xs leading-relaxed text-ink-secondary">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                <span>
                  The invited person must verify their email address before accepting via{" "}
                  <code className="rounded bg-ivory-100 px-1 py-0.5">
                    /accept-invite
                  </code>
                  . Invitation history, resending, and revocation are not currently supported.
                </span>
              </div>
            </div>

            <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-ivory-200 bg-white px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
                className="w-full sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting || !canInvite}
                className="w-full sm:w-auto"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <MailPlus className="h-4 w-4" />
                    Send invitation
                  </>
                )}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
