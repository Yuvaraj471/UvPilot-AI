"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Save,
  ShieldCheck,
  UserCircle2,
} from "lucide-react";
import { useSession } from "@/components/app/session-context";
import { RoleBadge } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiRequest } from "@/lib/api-client";
import {
  ACCOUNT_SECURITY_CAPABILITIES,
  validateDisplayName,
  validatePasswordChange,
} from "@/lib/settings-helpers";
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
  const router = useRouter();
  const { updateUserInContext } = useSession();
  const { toast } = useToast();

  const [displayName, setDisplayName] = React.useState(user.display_name ?? "");
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [profileError, setProfileError] = React.useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [changingPassword, setChangingPassword] = React.useState(false);
  const [passwordError, setPasswordError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setDisplayName(user.display_name ?? "");
  }, [user.display_name]);

  const normalizedSavedName = user.display_name ?? "";
  const isProfileDirty = displayName.trim() !== normalizedSavedName;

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

  async function handleSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError(null);

    const validationError = validateDisplayName(displayName);
    if (validationError) {
      setProfileError(validationError);
      return;
    }

    const trimmed = displayName.trim();
    const payload = { display_name: trimmed.length > 0 ? trimmed : null };

    setSavingProfile(true);
    try {
      const res = await apiRequest<{ user: UserResponse }>("/api/auth/me", {
        method: "PATCH",
        body: payload,
      });
      updateUserInContext(res.user);
      setDisplayName(res.user.display_name ?? "");
      toast({
        variant: "success",
        title: "Profile updated",
        description: res.user.display_name
          ? `Display name saved as ${res.user.display_name}.`
          : "Display name cleared.",
      });
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Unable to update your display name right now.";
      setProfileError(message);
      toast({
        variant: "error",
        title: "Profile update failed",
        description: message,
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);

    const validationError = validatePasswordChange(
      currentPassword,
      newPassword,
      confirmPassword
    );
    if (validationError) {
      setPasswordError(validationError);
      return;
    }

    setChangingPassword(true);
    try {
      await apiRequest<{ message: string }>("/api/auth/change-password", {
        method: "POST",
        body: {
          current_password: currentPassword,
          new_password: newPassword,
        },
        skipUnauthorizedRedirect: true,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast({
        variant: "success",
        title: "Password updated",
        description: "All sessions were signed out. Please sign in again.",
      });
      router.replace("/login?reason=password_changed");
      router.refresh();
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Unable to change your password right now.";
      setPasswordError(message);
    } finally {
      setChangingPassword(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Account Profile */}
      <section
        aria-labelledby="account-profile-heading"
        className="space-y-5 rounded-xl border border-ivory-200 bg-white p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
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
            <p className="mt-0.5 text-xs text-ink-muted">
              Manage your personal display name and review your verified account
              identity.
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

        <form
          onSubmit={handleSaveProfile}
          noValidate
          className="space-y-3 border-t border-ivory-100 pt-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div>
              <label
                htmlFor="account-display-name"
                className="block text-xs font-medium text-navy-900"
              >
                Display name
              </label>
              <Input
                id="account-display-name"
                type="text"
                maxLength={120}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (profileError) setProfileError(null);
                }}
                placeholder="Enter your name (optional)"
                disabled={savingProfile}
                className="mt-1.5 h-11 sm:h-9"
              />
            </div>

            <Button
              type="submit"
              size="sm"
              disabled={savingProfile || !isProfileDirty}
              className="h-11 w-full sm:h-9 sm:w-auto"
            >
              {savingProfile ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Save name
            </Button>
          </div>

          {profileError && (
            <p role="alert" className="text-xs font-medium text-status-crimson">
              {profileError}
            </p>
          )}
        </form>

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
              are never exposed to browser scripts. Changing or resetting your
              password immediately revokes previously issued tokens.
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

        <form
          onSubmit={handleChangePassword}
          noValidate
          className="space-y-4 border-t border-ivory-100 pt-4"
        >
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Change password
            </h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              Requires your current password (8–128 characters for your new
              password). You will be signed out to re-authenticate.
            </p>
          </div>

          {passwordError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
            >
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span>{passwordError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="account-current-password"
                className="block text-xs font-medium text-navy-900"
              >
                Current password
              </label>
              <Input
                id="account-current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (passwordError) setPasswordError(null);
                }}
                disabled={changingPassword}
                className="mt-1.5 h-11 sm:h-9"
              />
            </div>

            <div>
              <label
                htmlFor="account-new-password"
                className="block text-xs font-medium text-navy-900"
              >
                New password
              </label>
              <Input
                id="account-new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (passwordError) setPasswordError(null);
                }}
                disabled={changingPassword}
                className="mt-1.5 h-11 sm:h-9"
              />
            </div>

            <div>
              <label
                htmlFor="account-confirm-password"
                className="block text-xs font-medium text-navy-900"
              >
                Confirm new password
              </label>
              <Input
                id="account-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (passwordError) setPasswordError(null);
                }}
                disabled={changingPassword}
                className="mt-1.5 h-11 sm:h-9"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              disabled={changingPassword}
              className="h-11 w-full sm:h-9 sm:w-auto"
            >
              {changingPassword ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Update password
            </Button>
          </div>
        </form>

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
