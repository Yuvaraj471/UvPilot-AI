import { ShieldCheck } from "lucide-react";
import { TRUST_STRIPS } from "@/data/showcase-data";

export function ProofBar() {
  return (
    <section
      aria-label="Platform trust foundations"
      className="border-y border-ivory-200 bg-ivory-100/75"
    >
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[10.5px] font-medium tracking-[0.13em] text-ink-muted uppercase">
            Built for Operational Clarity & Control
          </p>
          <span className="text-xs text-ink-muted">
            Based strictly on implemented backend controls
          </span>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-5">
          {TRUST_STRIPS.map((item) => (
            <div
              key={item.title}
              className="flex items-start gap-2.5 border-l border-ivory-300 pl-3.5 first:border-l-0 first:pl-0 sm:first:border-l sm:first:pl-3.5 lg:first:border-l-0 lg:first:pl-0"
            >
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-status-sage" />
              <div>
                <h2 className="text-[13px] font-semibold text-navy-900">{item.title}</h2>
                <p className="mt-0.5 text-xs leading-snug text-ink-muted">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
