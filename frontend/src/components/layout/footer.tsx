import Link from "next/link";
import { UvPilotMark } from "@/components/brand/uvpilot-mark";

const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Problems Solved", href: "#platform" },
      { label: "Product Tour", href: "#workspace" },
      { label: "Five AI Agents", href: "#agents" },
      { label: "Approval Demo", href: "#governance" },
    ],
  },
  {
    title: "Controls",
    links: [
      { label: "Trust & Roles", href: "#roles" },
      { label: "Read-Only AI", href: "#agents" },
      { label: "Human Approvals", href: "#governance" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-ivory-50/10 bg-navy-950 text-ivory-100">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-14">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <Link href="#top" className="inline-flex items-center gap-2.5">
              <UvPilotMark className="h-8 w-8" inverted />
              <span className="font-serif text-[21px] font-medium tracking-[-0.02em] text-ivory-50">
                UvPilot
                <span className="ml-1 font-mono text-[10px] font-semibold tracking-[0.14em] text-accent-orange-bright uppercase">
                  AI
                </span>
              </span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-ivory-100/70">
              AI-powered business operations management for small businesses — uniting CRM,
              projects, tasks, finance, and policy-controlled automations.
            </p>
            <p className="mt-4 text-xs text-ivory-100/55">
              Public homepage previews use Indian sample data formatted in INR and are not
              connected to a live backend. Sign in to use live Auth, Team/Roles, Overview,
              Insights Agent, and CRM modules.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 lg:col-span-6 lg:justify-items-end">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.title}>
                <h3 className="font-mono text-[11px] font-medium tracking-[0.13em] text-ivory-100/50 uppercase">
                  {col.title}
                </h3>
                <ul className="mt-3.5 space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <Link
                        href={link.href}
                        className="text-sm text-ivory-100/76 transition-colors hover:text-ivory-50"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-ivory-50/10 pt-6 text-xs text-ivory-100/52 sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} UvPilot-AI.</p>
          <p>Built with FastAPI, PostgreSQL, Gemini, LangChain, LangGraph & Next.js.</p>
        </div>
      </div>
    </footer>
  );
}
