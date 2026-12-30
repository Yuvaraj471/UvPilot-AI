import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { UvPilotMark } from "@/components/brand/uvpilot-mark";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="flex min-h-screen flex-col items-center justify-center bg-ivory-50 px-4 py-12"
    >
      <div className="w-full max-w-md rounded-2xl border border-ivory-200 bg-white p-8 text-center shadow-[0_1px_2px_rgba(11,21,38,0.04),0_8px_24px_-12px_rgba(11,21,38,0.1)]">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-ivory-200 bg-ivory-50">
          <UvPilotMark className="h-6 w-6" />
        </div>

        <p className="mt-5 font-mono text-xs font-medium uppercase tracking-[0.1em] text-accent-orange">
          404 · Page Not Found
        </p>
        <h1 className="mt-2 font-serif text-2xl font-medium tracking-tight text-navy-900">
          We couldn’t find that page
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
          The page may have moved, been removed, or the link might be incorrect.
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Button asChild className="h-11 sm:h-10">
            <Link href="/app">
              <Compass className="h-4 w-4" aria-hidden="true" />
              Open Workspace
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-11 sm:h-10">
            <Link href="/">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Home
            </Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
