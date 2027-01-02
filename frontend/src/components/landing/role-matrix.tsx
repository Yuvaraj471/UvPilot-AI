import { Check, Lock, Minus, ShieldCheck, UserCheck } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";
import { ROLE_PERMISSIONS } from "@/data/showcase-data";

const ROLES = ["owner", "admin", "manager", "staff"] as const;

const TRUST_PILLARS = [
  {
    icon: Lock,
    title: "Verified Accounts & Sign-In",
    body: "Supports email/password registration with email verification tokens and Google Sign-In.",
  },
  {
    icon: UserCheck,
    title: "Organization Isolation",
    body: "Team memberships and business data remain strictly isolated inside each organization.",
  },
  {
    icon: ShieldCheck,
    title: "Transparent AI Guardrails",
    body: "All five specialized AI agents are live over role-gated APIs, strictly read-only, and cannot alter business records.",
  },
];

export function RoleMatrix() {
  return (
    <section
      id="roles"
      aria-labelledby="roles-heading"
      className="bg-ivory-50 py-18 sm:py-22 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="max-w-2xl">
          <div className="inline-flex items-center gap-2.5">
            <span className="h-[2px] w-5 bg-accent-orange" aria-hidden="true" />
            <span className="font-mono text-[11px] font-medium tracking-[0.13em] text-navy-900 uppercase">
              Trust & Access Control
            </span>
          </div>
          <h2
            id="roles-heading"
            className="mt-4 font-serif text-[30px] leading-[1.15] font-normal tracking-[-0.02em] text-navy-900 sm:text-[38px]"
          >
            Right access for every person on your team.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-ink-secondary sm:text-[15px]">
            Built-in role checks make sure sensitive actions — like inviting admins,
            deleting leads, or approving workflows — stay with authorized team members.
          </p>
        </Reveal>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {TRUST_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="rounded-xl border border-ivory-200 bg-white p-5"
              >
                <Icon className="h-4.5 w-4.5 text-status-sage" />
                <h3 className="mt-3 text-sm font-semibold text-navy-900">{pillar.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  {pillar.body}
                </p>
              </div>
            );
          })}
        </div>

        {/* Permission Legend */}
        <div className="mt-8 flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-status-sage-soft text-status-sage"
              aria-hidden="true"
            >
              <Check className="h-3 w-3" />
            </span>
            Allowed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-ivory-100 text-ivory-300"
              aria-hidden="true"
            >
              <Minus className="h-3 w-3" />
            </span>
            Not allowed
          </span>
        </div>

        {/* Desktop & Tablet Role Matrix */}
        <Reveal delay={0.06} className="mt-3 hidden overflow-x-auto rounded-2xl border border-ivory-200 bg-white sm:block">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-ivory-200 bg-ivory-50/90">
                <th className="px-6 py-4 text-xs font-semibold text-navy-900">
                  Team Capability
                </th>
                {ROLES.map((role) => (
                  <th
                    key={role}
                    className="px-4 py-4 text-center font-mono text-[11px] font-semibold tracking-[0.08em] text-navy-900 uppercase"
                  >
                    {role}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-200/75 text-sm">
              {ROLE_PERMISSIONS.map((row) => (
                <tr key={row.capability} className="transition-colors hover:bg-ivory-50/50">
                  <td className="px-6 py-3.5 text-[13.5px] text-ink-secondary">
                    {row.capability}
                  </td>
                  {ROLES.map((role) => {
                    const allowed = row[role];
                    return (
                      <td key={role} className="px-4 py-3.5 text-center">
                        {allowed ? (
                          <span
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-status-sage-soft text-status-sage"
                            aria-label="Allowed"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </span>
                        ) : (
                          <span
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-ivory-100 text-ivory-300"
                            aria-label="Not allowed"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Reveal>

        {/* Mobile Role Cards */}
        <div className="mt-8 space-y-2.5 sm:hidden">
          {ROLE_PERMISSIONS.map((row) => (
            <div
              key={row.capability}
              className="rounded-xl border border-ivory-200 bg-white p-4"
            >
              <p className="text-[13px] font-medium leading-snug text-navy-900">
                {row.capability}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {ROLES.map((role) => (
                  <span
                    key={role}
                    className={
                      row[role]
                        ? "inline-flex items-center rounded-full bg-status-sage-soft px-2.5 py-0.5 font-mono text-[10px] font-medium text-status-sage uppercase"
                        : "inline-flex items-center rounded-full bg-ivory-100 px-2.5 py-0.5 font-mono text-[10px] text-ink-muted/60 line-through uppercase"
                    }
                  >
                    {role}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
