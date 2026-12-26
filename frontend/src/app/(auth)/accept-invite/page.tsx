"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, MailPlus } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { ApiError, apiRequest, backendApi } from "@/lib/api-client";
import type { OrganizationMemberResponse } from "@/types/api";

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";

  const [token, setToken] = React.useState(initialToken);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [accepted, setAccepted] = React.useState<OrganizationMemberResponse | null>(null);

  const handleAccept = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (!token.trim()) {
      setError("Please enter your invitation token.");
      return;
    }

    setSubmitting(true);
    try {
      const membership = await backendApi<OrganizationMemberResponse>(
        "/organizations/invitations/accept",
        {
          method: "POST",
          body: { token: token.trim() },
          skipUnauthorizedRedirect: true,
        }
      );

      // Select the newly joined organization in the server-side cookie
      await apiRequest("/api/auth/org", {
        method: "POST",
        body: { organization_id: membership.organization_id },
      });

      setAccepted(membership);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const nextUrl = `/accept-invite${token.trim() ? `?token=${encodeURIComponent(token.trim())}` : ""}`;
        router.push(`/login?next=${encodeURIComponent(nextUrl)}`);
        return;
      }
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to accept this invitation right now."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Accept invitation"
      subtitle="Sign in to your account and confirm your invitation token to join an organization."
      footer={
        <Link
          href="/app"
          className="font-medium text-navy-900 underline-offset-4 hover:underline"
        >
          Go to workspace
        </Link>
      }
    >
      {accepted ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/65 p-4 text-xs text-navy-900">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-status-sage" />
            <div>
              <p className="font-semibold">Invitation accepted</p>
              <p className="mt-1 text-ink-secondary">
                You joined as <strong className="uppercase">{accepted.role}</strong>.
              </p>
            </div>
          </div>
          <Button variant="default" size="lg" asChild className="w-full">
            <Link href="/app">Open organization workspace</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleAccept} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="invite-token"
              className="block text-xs font-medium text-navy-900"
            >
              Invitation token
            </label>
            <input
              id="invite-token"
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              disabled={submitting}
              placeholder="Paste token from your invitation email"
              className="mt-1.5 h-11 w-full rounded-lg border border-ivory-300 bg-ivory-50/50 px-3 text-xs font-mono text-navy-900 focus:border-navy-900 focus:bg-white"
            />
          </div>

          <Button
            type="submit"
            variant="default"
            size="lg"
            disabled={submitting}
            className="w-full"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Joining organization...
              </>
            ) : (
              <>
                <MailPlus className="h-4 w-4" />
                Accept invitation
              </>
            )}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export default function AcceptInvitePage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-ivory-50">
          <Loader2 className="h-6 w-6 animate-spin text-navy-900" />
        </div>
      }
    >
      <AcceptInviteContent />
    </React.Suspense>
  );
}
