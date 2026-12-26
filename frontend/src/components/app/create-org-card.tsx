"use client";

import * as React from "react";
import { AlertCircle, Building2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/app/session-context";
import { ApiError } from "@/lib/api-client";

interface CreateOrgCardProps {
  heading?: string;
  description?: string;
  onCreated?: () => void;
}

export function CreateOrgCard({
  heading = "Create your organization",
  description = "You will be assigned as Owner. All customer, project, finance, and workflow records stay separate inside this organization.",
  onCreated,
}: CreateOrgCardProps) {
  const { createOrganization } = useSession();

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [businessType, setBusinessType] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError("Organization name must contain at least 2 characters.");
      return;
    }
    if (!email.trim()) {
      setError("Please provide a business email address.");
      return;
    }

    setSubmitting(true);
    try {
      await createOrganization({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || null,
        business_type: businessType.trim() || null,
      });
      setName("");
      setEmail("");
      setPhone("");
      setBusinessType("");
      onCreated?.();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to create organization right now."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-ivory-200 bg-white p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ivory-200 bg-ivory-50 text-navy-900">
          <Building2 className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-navy-900">{heading}</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
            {description}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="org-name"
            className="block text-xs font-medium text-navy-900"
          >
            Organization name *
          </label>
          <input
            id="org-name"
            type="text"
            required
            minLength={2}
            maxLength={150}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={submitting}
            placeholder="e.g. Kaveri Home & Living"
            className="mt-1.5 h-10 w-full rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
          />
        </div>

        <div>
          <label
            htmlFor="org-email"
            className="block text-xs font-medium text-navy-900"
          >
            Business email *
          </label>
          <input
            id="org-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
            placeholder="ops@company.in"
            className="mt-1.5 h-10 w-full rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
          />
        </div>

        <div>
          <label
            htmlFor="org-phone"
            className="block text-xs font-medium text-navy-900"
          >
            Phone (optional)
          </label>
          <input
            id="org-phone"
            type="tel"
            maxLength={20}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={submitting}
            placeholder="+91 98765 43210"
            className="mt-1.5 h-10 w-full rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
          />
        </div>

        <div>
          <label
            htmlFor="org-type"
            className="block text-xs font-medium text-navy-900"
          >
            Business type (optional)
          </label>
          <input
            id="org-type"
            type="text"
            maxLength={100}
            value={businessType}
            onChange={(e) => setBusinessType(e.target.value)}
            disabled={submitting}
            placeholder="e.g. Retail & Wholesale"
            className="mt-1.5 h-10 w-full rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
          />
        </div>

        <div className="sm:col-span-2">
          <Button type="submit" variant="default" size="default" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating organization...
              </>
            ) : (
              "Create organization"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
