"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, Loader2, MailCheck } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { ApiError, apiRequest } from "@/lib/api-client";
import type { MessageResponse } from "@/types/api";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [confirmation, setConfirmation] = React.useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setConfirmation(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !EMAIL_PATTERN.test(normalizedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<MessageResponse>("/api/auth/forgot-password", {
        method: "POST",
        body: { email: normalizedEmail },
        skipUnauthorizedRedirect: true,
      });
      setConfirmation(res.message);
      setEmail("");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to process your request right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your work email and we'll send a password reset link if an eligible account exists."
      footer={
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 font-medium text-navy-900 underline-offset-4 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to sign in
        </Link>
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {confirmation ? (
        <div className="space-y-4">
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/65 p-4 text-xs leading-relaxed text-status-sage"
          >
            <MailCheck className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-medium text-navy-900">{confirmation}</p>
              <p className="mt-1 text-ink-secondary">
                Reset links expire in 30 minutes and can only be used once.
              </p>
            </div>
          </div>

          <Button variant="default" size="lg" asChild className="w-full">
            <Link href="/login">
              Return to sign in
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="forgot-email"
              className="block text-xs font-medium text-navy-900"
            >
              Work email
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
              placeholder="name@company.in"
              className="mt-1.5 h-11 w-full rounded-lg border border-ivory-300 bg-ivory-50/50 px-3.5 text-sm text-navy-900 placeholder:text-ink-muted/60 focus:border-navy-900 focus:bg-white disabled:opacity-60"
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
                Sending link...
              </>
            ) : (
              <>
                Send reset link
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
          <p className="text-[11px] text-ink-muted">
            For account security, we return the same confirmation message regardless of
            whether an account exists or uses Google Sign-In.
          </p>
        </form>
      )}
    </AuthShell>
  );
}
