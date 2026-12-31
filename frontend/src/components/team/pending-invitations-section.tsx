"use client";

import * as React from "react";
import { Loader2, Mail, RotateCw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorBlock, RoleBadge, TableSkeleton } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { MemberRole, OrganizationInvitationResponse } from "@/types/api";

interface PendingInvitationsSectionProps {
  invitations: OrganizationInvitationResponse[];
  loading: boolean;
  error: string | null;
  actorRole: MemberRole | null;
  resendingId: string | null;
  revokingId: string | null;
  onRefresh: () => void;
  onResend: (invitation: OrganizationInvitationResponse) => Promise<void>;
  onRevoke: (invitation: OrganizationInvitationResponse) => Promise<void>;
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

function canManageInvitation(
  actorRole: MemberRole | null,
  invitationRole: OrganizationInvitationResponse["role"]
): boolean {
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return invitationRole !== "admin";
  return false;
}

export function PendingInvitationsSection({
  invitations,
  loading,
  error,
  actorRole,
  resendingId,
  revokingId,
  onRefresh,
  onResend,
  onRevoke,
}: PendingInvitationsSectionProps) {
  const [revokeTarget, setRevokeTarget] =
    React.useState<OrganizationInvitationResponse | null>(null);

  const isRevokingTarget =
    revokeTarget !== null && revokingId === revokeTarget.id;

  return (
    <section
      aria-labelledby="pending-invitations-heading"
      className="space-y-3 pt-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-navy-700" aria-hidden="true" />
          <h3
            id="pending-invitations-heading"
            className="text-sm font-semibold text-navy-900"
          >
            Pending Invitations
          </h3>
          {!loading && !error && (
            <Badge variant="default" className="text-[11px] font-medium tabular-nums">
              {invitations.length}
            </Badge>
          )}
        </div>
      </div>

      {error ? (
        <ErrorBlock
          title="Failed to load pending invitations"
          message={error}
          onRetry={onRefresh}
        />
      ) : loading ? (
        <TableSkeleton rows={2} columns={4} />
      ) : invitations.length === 0 ? (
        <div className="rounded-xl border border-dashed border-ivory-300 bg-ivory-50/50 px-4 py-5 text-center text-xs text-ink-muted">
          No pending invitations. Sent invitations appear here until accepted, revoked, or expired.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl border border-ivory-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ivory-200 bg-ivory-50 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Expires</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-100">
                  {invitations.map((invite) => {
                    const manageable = canManageInvitation(actorRole, invite.role);
                    const isResending = resendingId === invite.id;
                    const isRevoking = revokingId === invite.id;
                    const busy = isResending || isRevoking;

                    return (
                      <tr
                        key={invite.id}
                        className="transition-colors hover:bg-ivory-50/60"
                      >
                        <td className="max-w-[260px] px-4 py-3 font-medium text-navy-900 [overflow-wrap:anywhere]">
                          {invite.email}
                        </td>
                        <td className="px-4 py-3">
                          <RoleBadge role={invite.role} />
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap text-ink-secondary tabular-nums">
                          {formatExpiry(invite.expires_at)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {manageable ? (
                            <div className="inline-flex items-center justify-end gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => void onResend(invite)}
                                className="h-8"
                              >
                                {isResending ? (
                                  <Loader2
                                    className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                Resend
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={() => setRevokeTarget(invite)}
                                className="h-8 text-status-crimson hover:bg-status-crimson-soft/60 hover:text-status-crimson"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Revoke
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-ink-muted">
                              Owner only
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {invitations.map((invite) => {
              const manageable = canManageInvitation(actorRole, invite.role);
              const isResending = resendingId === invite.id;
              const isRevoking = revokingId === invite.id;
              const busy = isResending || isRevoking;

              return (
                <article
                  key={invite.id}
                  className="space-y-3 rounded-xl border border-ivory-200 bg-white p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-sm font-semibold text-navy-900 [overflow-wrap:anywhere]">
                      {invite.email}
                    </p>
                    <RoleBadge role={invite.role} />
                  </div>
                  <p className="text-xs text-ink-muted tabular-nums">
                    Expires {formatExpiry(invite.expires_at)}
                  </p>
                  {manageable ? (
                    <div className="grid grid-cols-2 gap-2 border-t border-ivory-100 pt-2.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void onResend(invite)}
                        className="h-11"
                      >
                        {isResending ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Resend
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => setRevokeTarget(invite)}
                        className="h-11 text-status-crimson hover:bg-status-crimson-soft/60 hover:text-status-crimson"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Revoke
                      </Button>
                    </div>
                  ) : (
                    <p className="border-t border-ivory-100 pt-2 text-xs text-ink-muted">
                      Only an organization owner can manage administrator invitations.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(next) => {
          if (!next && !isRevokingTarget) setRevokeTarget(null);
        }}
        title="Revoke invitation?"
        description={
          revokeTarget
            ? `The invitation sent to ${revokeTarget.email} will immediately stop working. You can send a new invitation later.`
            : ""
        }
        confirmLabel="Revoke invitation"
        variant="destructive"
        loading={isRevokingTarget}
        onConfirm={async () => {
          if (!revokeTarget) return;
          await onRevoke(revokeTarget);
          setRevokeTarget(null);
        }}
      />
    </section>
  );
}
