"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
} from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { ApiError, apiRequest } from "@/lib/api-client";
import type { MessageResponse } from "@/types/api";

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const [token, setToken] = React.useState("");
  const [tokenChecked, setTokenChecked] = React.useState(false);
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showNewPassword, setShowNewPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const capturedRef = React.useRef(false);

  // Capture token in memory only and scrub it from the visible URL/history immediately.
  React.useEffect(() => {
    if (capturedRef.current) return;
    capturedRef.current = true;
    const urlToken = searchParams.get("token")?.trim() ?? "";
    if (urlToken) {
      setToken(urlToken);
    }
    setTokenChecked(true);
    if (typeof window !== "undefined" && window.location.search.includes("token=")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [searchParams]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    if (!token) {
      setError("Your reset link is missing a valid token. Please request a new link.");
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128 || !newPassword.trim()) {
      setError("Password must be between 8 and 128 non-blank characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<MessageResponse>("/api/auth/reset-password", {
        method: "POST",
        body: { token, new_password: newPassword },
        skipUnauthorizedRedirect: true,
      });
      setSuccessMessage(res.message);
      setToken("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to reset your password right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (successMessage) {
    return (
      <AuthShell
        title="Password updated"
        subtitle="Your password has been changed and all previous sessions have been signed out."
        footer={
          <Link
            href="/login"
            className="font-medium text-navy-900 underline-offset-4 hover:underline"
          >
            Go to sign in
          </Link>
        }
      >
        <div className="space-y-4">
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/65 p-4 text-xs leading-relaxed text-status-sage"
          >
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="font-medium text-navy-900">{successMessage}</p>
          </div>

          <Button variant="default" size="lg" asChild className="w-full">
            <Link href="/login">
              Sign in with new password
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Enter a new password for your account. Your reset link will be validated when you submit."
      footer={
        <div className="space-y-2">
          <p>
            Need a new reset link?{" "}
            <Link
              href="/forgot-password"
              className="font-medium text-navy-900 underline-offset-4 hover:underline"
            >
              Request another link
            </Link>
          </p>
          <p>
            <Link
              href="/login"
              className="font-medium text-ink-secondary underline-offset-4 hover:underline"
            >
              Back to sign in
            </Link>
          </p>
        </div>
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

      {tokenChecked && !token ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              No password reset token was found in this link. Please open the link from
              your email or request a new one.
            </span>
          </div>
          <Button variant="default" size="lg" asChild className="w-full">
            <Link href="/forgot-password">
              Request a new reset link
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="reset-new-password"
              className="block text-xs font-medium text-navy-900"
            >
              New password
            </label>
            <div className="relative mt-1.5">
              <input
                id="reset-new-password"
                type={showNewPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={submitting}
                placeholder="Minimum 8 characters"
                className="h-11 w-full rounded-lg border border-ivory-300 bg-ivory-50/50 pl-3.5 pr-10 text-sm text-navy-900 placeholder:text-ink-muted/60 focus:border-navy-900 focus:bg-white disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-ink-muted hover:text-navy-900 cursor-pointer"
              >
                {showNewPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="block text-xs font-medium text-navy-900"
            >
              Confirm new password
            </label>
            <div className="relative mt-1.5">
              <input
                id="reset-confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={submitting}
                placeholder="Re-enter your new password"
                className="h-11 w-full rounded-lg border border-ivory-300 bg-ivory-50/50 pl-3.5 pr-10 text-sm text-navy-900 placeholder:text-ink-muted/60 focus:border-navy-900 focus:bg-white disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={
                  showConfirmPassword
                    ? "Hide confirm password"
                    : "Show confirm password"
                }
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-ink-muted hover:text-navy-900 cursor-pointer"
              >
                {showConfirmPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            variant="default"
            size="lg"
            disabled={submitting || !tokenChecked}
            className="w-full"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Resetting password...
              </>
            ) : (
              <>
                Reset password
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-ivory-50">
          <Loader2 className="h-6 w-6 animate-spin text-navy-900" />
        </div>
      }
    >
      <ResetPasswordContent />
    </React.Suspense>
  );
}
