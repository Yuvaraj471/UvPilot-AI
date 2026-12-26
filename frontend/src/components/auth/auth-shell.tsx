import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { UvPilotMark } from "@/components/brand/uvpilot-mark";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-ivory-50">
      <header className="w-full px-4 py-5 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <UvPilotMark className="h-8 w-8" />
            <span className="text-[19px] font-semibold tracking-tight text-navy-900">
              UvPilot<span className="ml-0.5 text-accent-orange">AI</span>
            </span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary transition-colors hover:text-navy-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to website
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <div className="w-full max-w-[440px]">
          <div className="rounded-2xl border border-ivory-200 bg-white p-6 shadow-[0_2px_10px_-4px_rgba(11,21,38,0.08)] sm:p-8">
            <div className="mb-6">
              <h1 className="text-2xl font-semibold tracking-tight text-navy-900">
                {title}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                {subtitle}
              </p>
            </div>

            {children}

            {footer && (
              <div className="mt-6 border-t border-ivory-200 pt-5 text-center text-xs text-ink-muted">
                {footer}
              </div>
            )}
          </div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-ink-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-status-sage" />
            Protected sign-in with automatic session expiry.
          </p>
        </div>
      </main>
    </div>
  );
}
