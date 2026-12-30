"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Intentionally do not render error.message or stack traces to end users.
  const reference = error.digest;

  return (
    <main
      id="main-content"
      className="flex min-h-screen flex-col items-center justify-center bg-ivory-50 px-4 py-12"
    >
      <div
        role="alert"
        className="w-full max-w-md rounded-2xl border border-ivory-200 bg-white p-8 text-center shadow-[0_1px_2px_rgba(11,21,38,0.04),0_8px_24px_-12px_rgba(11,21,38,0.1)]"
      >
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-status-crimson/20 bg-status-crimson-soft text-status-crimson">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
        </div>

        <p className="mt-5 font-mono text-xs font-medium uppercase tracking-[0.1em] text-status-crimson">
          Unexpected Error
        </p>
        <h1 className="mt-2 font-serif text-2xl font-medium tracking-tight text-navy-900">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
          We hit an unexpected issue while loading this view. You can try again
          or return to your workspace.
        </p>

        {reference && (
          <p className="mt-3 font-mono text-[11px] text-ink-muted">
            Reference: {reference}
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Button
            type="button"
            onClick={() => reset()}
            className="min-h-11 sm:min-h-10"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Try again
          </Button>
          <Button asChild variant="outline" className="min-h-11 sm:min-h-10">
            <Link href="/app">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Workspace
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
