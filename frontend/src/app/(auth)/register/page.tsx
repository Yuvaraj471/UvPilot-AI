"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { ApiError, apiRequest } from "@/lib/api-client";
import type { RegistrationResponse } from "@/types/api";

export default function RegisterPage() {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<RegistrationResponse | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiRequest<RegistrationResponse>("/api/auth/register", {
        method: "POST",
        body: { email: normalizedEmail, password },
        skipUnauthorizedRedirect: true,
      });
      setSuccess(result);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to create your account right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <AuthShell
        title="Verify your email"
        subtitle="Your account has been created. One quick step before you sign in."
        footer={
          <Link
            href="/login"
            className="font-medium text-navy-900 underline-offset-4 hover:underline"
          >
            Return to sign in
          </Link>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/65 p-4 text-xs leading-relaxed text-status-sage">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold text-navy-900">{success.message}</p>
              <p className="mt-1 text-ink-secondary">
                Verification email sent to{" "}
                <strong className="text-navy-900">{success.email}</strong>.
              </p>
            </div>
          </div>

          <Button variant="default" size="lg" asChild className="w-full">
            <Link href={`/verify-email?email=${encodeURIComponent(success.email)}`}>
              Open verification page
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Register with your work email. Verification is required before signing in."
      footer={
        <p>
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-navy-900 underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </p>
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

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <label
            htmlFor="register-email"
            className="block text-xs font-medium text-navy-900"
          >
            Work email
          </label>
          <input
            id="register-email"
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

        <div>
          <label
            htmlFor="register-password"
            className="block text-xs font-medium text-navy-900"
          >
            Password
          </label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            placeholder="Minimum 8 characters"
            className="mt-1.5 h-11 w-full rounded-lg border border-ivory-300 bg-ivory-50/50 px-3.5 text-sm text-navy-900 placeholder:text-ink-muted/60 focus:border-navy-900 focus:bg-white disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="register-confirm"
            className="block text-xs font-medium text-navy-900"
          >
            Confirm password
          </label>
          <input
            id="register-confirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={submitting}
            placeholder="Re-enter your password"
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
              Creating account...
            </>
          ) : (
            <>
              Create account
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>
      </form>
    </AuthShell>
  );
}
