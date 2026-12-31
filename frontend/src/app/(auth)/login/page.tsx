"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, Loader2 } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { GoogleSignInButton } from "@/components/auth/google-signin-button";
import { Button } from "@/components/ui/button";
import { ApiError, apiRequest } from "@/lib/api-client";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reason = searchParams.get("reason");
  const nextPath = searchParams.get("next");

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const safeRedirectTarget =
    nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
      ? nextPath
      : "/app";

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError("Please enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest<{ authenticated: boolean }>("/api/auth/login", {
        method: "POST",
        body: { email: normalizedEmail, password },
        skipUnauthorizedRedirect: true,
      });
      router.replace(safeRedirectTarget);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to sign in right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleCredential = React.useCallback(
    async (idToken: string) => {
      setError(null);
      setSubmitting(true);
      try {
        await apiRequest<{ authenticated: boolean }>("/api/auth/google", {
          method: "POST",
          body: { id_token: idToken },
          skipUnauthorizedRedirect: true,
        });
        router.replace(safeRedirectTarget);
        router.refresh();
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Google Sign-In failed. Please try again."
        );
      } finally {
        setSubmitting(false);
      }
    },
    [router, safeRedirectTarget, setError, setSubmitting]
  );

  return (
    <AuthShell
      title="Sign in to UvPilot-AI"
      subtitle="Access your organization's CRM, projects, finances, automations, and approvals."
      footer={
        <div className="space-y-2">
          <p>
            Need an account?{" "}
            <Link
              href="/register"
              className="font-medium text-navy-900 underline-offset-4 hover:underline"
            >
              Create an account
            </Link>
          </p>
          <p>
            Haven&apos;t verified your email?{" "}
            <Link
              href="/verify-email"
              className="font-medium text-ink-secondary underline-offset-4 hover:underline"
            >
              Verify or resend link
            </Link>
          </p>
        </div>
      }
    >
      {reason === "expired" && !error && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-lg border border-accent-orange-border bg-accent-orange-soft/75 p-3 text-xs text-navy-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-accent-orange" />
          <span>Your session expired. Please sign in again to continue.</span>
        </div>
      )}

      {reason === "password_changed" && !error && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-lg border border-status-sage/25 bg-status-sage-soft/75 p-3 text-xs text-navy-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-sage" />
          <span>
            Your password was updated and existing sessions were signed out.
            Please sign in with your new password.
          </span>
        </div>
      )}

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
            htmlFor="login-email"
            className="block text-xs font-medium text-navy-900"
          >
            Work email
          </label>
          <input
            id="login-email"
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
            htmlFor="login-password"
            className="block text-xs font-medium text-navy-900"
          >
            Password
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            placeholder="Enter your password"
            className="mt-1.5 h-11 w-full rounded-lg border border-ivory-300 bg-ivory-50/50 px-3.5 text-sm text-navy-900 placeholder:text-ink-muted/60 focus:border-navy-900 focus:bg-white disabled:opacity-60"
          />
          <div className="mt-1.5 flex justify-end">
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-ink-secondary underline-offset-4 hover:text-navy-900 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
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
              Signing in...
            </>
          ) : (
            <>
              Sign in
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>
      </form>

      <div className="mt-4">
        <GoogleSignInButton
          onCredential={handleGoogleCredential}
          disabled={submitting}
        />
      </div>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-ivory-50">
          <Loader2 className="h-6 w-6 animate-spin text-navy-900" />
        </div>
      }
    >
      <LoginForm />
    </React.Suspense>
  );
}
