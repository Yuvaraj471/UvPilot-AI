"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, MailCheck } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { ApiError, apiRequest } from "@/lib/api-client";
import type { MessageResponse } from "@/types/api";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";
  const initialEmail = searchParams.get("email") ?? "";

  const [tokenInput, setTokenInput] = React.useState(initialToken);
  const [emailInput, setEmailInput] = React.useState(initialEmail);
  const [verifying, setVerifying] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [verifiedMessage, setVerifiedMessage] = React.useState<string | null>(null);
  const [resendMessage, setResendMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const autoAttemptedRef = React.useRef(false);

  const verifyToken = React.useCallback(async (tokenToVerify: string) => {
    setError(null);
    setVerifiedMessage(null);
    setVerifying(true);
    try {
      const res = await apiRequest<MessageResponse>("/api/auth/verify-email", {
        method: "POST",
        body: { token: tokenToVerify.trim() },
        skipUnauthorizedRedirect: true,
      });
      setVerifiedMessage(res.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Verification failed. Please check your link or request a new one."
      );
    } finally {
      setVerifying(false);
    }
  }, []);

  React.useEffect(() => {
    if (initialToken && !autoAttemptedRef.current) {
      autoAttemptedRef.current = true;
      void verifyToken(initialToken);
    }
  }, [initialToken, verifyToken]);

  const handleManualVerify = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!tokenInput.trim()) {
      setError("Please paste your verification token.");
      return;
    }
    void verifyToken(tokenInput);
  };

  const handleResend = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setResendMessage(null);

    const normalizedEmail = emailInput.trim().toLowerCase();
    if (!normalizedEmail) {
      setError("Please enter your email address to resend verification.");
      return;
    }

    setResending(true);
    try {
      const res = await apiRequest<MessageResponse>("/api/auth/resend-verification", {
        method: "POST",
        body: { email: normalizedEmail },
        skipUnauthorizedRedirect: true,
      });
      setResendMessage(res.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to request a new verification email right now."
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthShell
      title="Email verification"
      subtitle="Verify your address to activate sign-in, or request a fresh verification link."
      footer={
        <Link
          href="/login"
          className="font-medium text-navy-900 underline-offset-4 hover:underline"
        >
          Back to sign in
        </Link>
      }
    >
      <div className="space-y-5">
        {verifying && (
          <div className="flex items-center gap-2.5 rounded-lg border border-ivory-200 bg-ivory-50 p-3.5 text-xs text-navy-900">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Verifying your email address...</span>
          </div>
        )}

        {verifiedMessage && (
          <div className="space-y-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/65 p-4 text-xs text-status-sage">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              <p className="font-medium text-navy-900">{verifiedMessage}</p>
            </div>
            <Button variant="default" size="default" asChild className="w-full">
              <Link href="/login">Continue to sign in</Link>
            </Button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {resendMessage && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-status-sage/25 bg-status-sage-soft/65 p-3 text-xs text-status-sage"
          >
            <MailCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{resendMessage}</span>
          </div>
        )}

        {!verifiedMessage && (
          <>
            <form onSubmit={handleManualVerify} className="space-y-3">
              <label
                htmlFor="verify-token"
                className="block text-xs font-medium text-navy-900"
              >
                Verification token
              </label>
              <input
                id="verify-token"
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                disabled={verifying}
                placeholder="Enter verification token"
                className="h-11 w-full rounded-lg border border-ivory-300 bg-ivory-50/50 px-3 text-xs font-mono text-navy-900 focus:border-navy-900 focus:bg-white"
              />
              <Button
                type="submit"
                variant="default"
                size="lg"
                disabled={verifying}
                className="w-full"
              >
                Verify email
              </Button>
            </form>

            <div className="h-px bg-ivory-200" />

            <form onSubmit={handleResend} className="space-y-3">
              <label
                htmlFor="resend-email"
                className="block text-xs font-medium text-navy-900"
              >
                Need a new link?
              </label>
              <input
                id="resend-email"
                type="email"
                autoComplete="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                disabled={resending}
                placeholder="name@company.in"
                className="h-11 w-full rounded-lg border border-ivory-300 bg-ivory-50/50 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
              />
              <Button
                type="submit"
                variant="outline"
                size="lg"
                disabled={resending}
                className="w-full"
              >
                {resending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  "Resend verification email"
                )}
              </Button>
              <p className="text-[11px] text-ink-muted">
                For account security, resend requests have a 60-second cooldown and return
                a generic confirmation message.
              </p>
            </form>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-ivory-50">
          <Loader2 className="h-6 w-6 animate-spin text-navy-900" />
        </div>
      }
    >
      <VerifyEmailContent />
    </React.Suspense>
  );
}
