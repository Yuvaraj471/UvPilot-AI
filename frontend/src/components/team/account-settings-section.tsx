"use client";

import * as React from "react";
import Link from "next/link";
import {
  Building2,
  CheckCircle2,
  Copy,
  KeyRound,
  ShieldCheck,
  UserCircle2,
} from "lucide-react";
import { RoleBadge } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ACCOUNT_SECURITY_CAPABILITIES } from "@/lib/settings-helpers";
import type {
  MemberRole,
  OrganizationResponse,
  UserResponse,
} from "@/types/api";

interface AccountSettingsSectionProps {
  user: UserResponse;
  organization: OrganizationResponse;
  role: MemberRole | null;
}

export function AccountSettingsSection({
  user,
  organization,
  role,
}: AccountSettingsSectionProps) {
  const { toast } = useToast();

  async function handleCopy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast({
        variant: "success",
        title: `${label} copied`,
        description: value,
      });
    } catch {
      toast({
        variant: "error",
        title: `Could not copy ${label.toLowerCase()}`,
        description: "Clipboard access is unavailable in this browser.",
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Read-only Account Profile */}
      <section
        aria-labelledby="account-profile-heading"
        className="space-y-5 rounded-xl border border-ivory-200 bg-white p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="account-profile-heading"
                className="inline-flex items-center gap-2 text-base font-semibold text-navy-900"
              >
                <UserCircle2
                  aria-hidden="true"
                  className="h-4.5 w-4.5 text-ink-muted"
                />
                Account profile
              </h2>
              <Badge variant="default" className="text-[10.5px] font-medium">
                Read-only
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              Returned directly from the authenticated{" "}
              <code className="rounded bg-ivory-100 px-1 py-0.5 font-mono text-[11px]">
                GET /api/v1/auth/me
              </code>{" "}
              endpoint. Personal profile editing is not currently supported by
              the backend API.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant={user.is_active ? "sage" : "default"}
              className="text-[11px] font-medium"
            >
              {user.is_active ? "Active account" : "Inactive"}
            </Badge>
            <Badge
              variant={user.is_email_verified ? "navySoft" : "amber"}
              className="text-[11px] font-medium"
            >
              {user.is_email_verified ? "Email verified" : "Verification pending"}
            </Badge>
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-4 border-t border-ivory-100 pt-4 text-xs sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="text-ink-muted">Email address</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-navy-900 [overflow-wrap:anywhere]">
                {user.email}
              </span>
              <button
                type="button"
                aria-label="Copy account email address"
                onClick={() => void handleCopy("Email address", user.email)}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-ivory-200 bg-ivory-50 px-2 text-[11px] font-medium text-ink-secondary transition-colors cursor-pointer hover:border-ivory-300 hover:text-navy-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-orange motion-reduce:transition-none"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                Copy
              </button>
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="text-ink-muted">User identifier</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-ink-secondary [overflow-wrap:anywhere]">
                {user.id}
              </span>
              <button
                type="button"
                aria-label="Copy user identifier"
                onClick={() => void handleCopy("User ID", user.id)}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-ivory-200 bg-ivory-50 px-2 text-[11px] font-medium text-ink-secondary transition-colors cursor-pointer hover:border-ivory-300 hover:text-navy-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-orange motion-reduce:transition-none"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                Copy
              </button>
            </dd>
          </div>

          <div className="space-y-1 sm:col-span-2">
            <dt className="text-ink-muted">Current organization context</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <Building2
                aria-hidden="true"
                className="h-3.5 w-3.5 text-ink-muted"
              />
              <span className="text-sm font-medium text-navy-900">
                {organization.name}
              </span>
              <RoleBadge role={role} />
            </dd>
          </div>
        </dl>
      </section>

      {/* Authentication & Security */}
      <section
        aria-labelledby="account-security-heading"
        className="space-y-5 rounded-xl border border-ivory-200 bg-white p-4 sm:p-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2
              id="account-security-heading"
              className="inline-flex items-center gap-2 text-base font-semibold text-navy-900"
            >
              <ShieldCheck
                aria-hidden="true"
                className="h-4.5 w-4.5 text-ink-muted"
              />
              Authentication & security
            </h2>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-ink-muted">
              Session cookies are stored as HttpOnly server-managed cookies and
              are never exposed to browser scripts. Resetting your password
              through email verification immediately revokes previously issued
              tokens.
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            asChild
            className="h-11 w-full shrink-0 sm:h-9 sm:w-auto"
          >
            <Link href="/forgot-password">
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              Reset password via email
            </Link>
          </Button>
        </div>

        <div className="border-t border-ivory-100 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            API capability status
          </h3>
          <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ACCOUNT_SECURITY_CAPABILITIES.map((cap) => {
              const available = cap.status === "available";
              return (
                <li
                  key={cap.id}
                  className="flex flex-col justify-between gap-1.5 rounded-lg border border-ivory-200 bg-ivory-50/60 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-900">
                      {available && (
                        <CheckCircle2
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 text-status-sage"
                        />
                      )}
                      {cap.label}
                    </span>
                    <Badge
                      variant={available ? "sage" : "default"}
                      className="shrink-0 text-[10px] font-medium"
                    >
                      {available ? "Available" : "Unavailable"}
                    </Badge>
                  </div>
                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    {cap.detail}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}
