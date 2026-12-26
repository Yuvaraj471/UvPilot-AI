import { redirect } from "next/navigation";
import { AppShell } from "@/components/app/app-shell";
import { SessionProvider } from "@/components/app/session-context";
import {
  fetchFastApi,
  getActiveOrgIdCookie,
  getSessionToken,
} from "@/lib/server-backend";
import type { UserResponse } from "@/types/api";

export const dynamic = "force-dynamic";

export default async function ProtectedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const token = await getSessionToken();
  if (!token) {
    redirect("/login");
  }

  let user: UserResponse | null = null;
  let backendUnreachable = false;

  try {
    const res = await fetchFastApi("/auth/me", {
      method: "GET",
      token,
    });

    if (res.status === 401) {
      redirect("/login?reason=expired");
    }

    if (res.ok) {
      user = (await res.json()) as UserResponse;
    } else {
      backendUnreachable = true;
    }
  } catch {
    backendUnreachable = true;
  }

  if (backendUnreachable || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ivory-50 px-4">
        <div className="max-w-md rounded-xl border border-ivory-200 bg-white p-6 text-center shadow-xs">
          <h1 className="text-xl font-semibold text-navy-900">
            Service temporarily unavailable
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
            We could not verify your session right now. Please try refreshing this page
            in a moment.
          </p>
        </div>
      </div>
    );
  }

  const activeOrgId = await getActiveOrgIdCookie();

  return (
    <SessionProvider initialUser={user} initialActiveOrgId={activeOrgId}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
