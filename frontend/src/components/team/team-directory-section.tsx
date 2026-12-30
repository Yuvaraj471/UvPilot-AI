"use client";

import * as React from "react";
import {
  Info,
  MailPlus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  UsersRound,
  X,
} from "lucide-react";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  RoleBadge,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { summarizeTeamMembers } from "@/lib/settings-helpers";
import {
  EMPLOYMENT_TYPE_LABELS,
  ROLE_LABELS,
  canManageMember,
  filterTeamMembers,
} from "@/lib/team-helpers";
import type { MemberRole, TeamMemberResponse } from "@/types/api";

const ROLE_OPTIONS: MemberRole[] = ["owner", "admin", "manager", "staff"];

interface TeamDirectorySectionProps {
  members: TeamMemberResponse[];
  hasFreshMembers: boolean;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  actorRole: MemberRole | null;
  currentUserId: string;
  canAdmin: boolean;
  onRefresh: () => void;
  onInvite: () => void;
  onSelectMember: (member: TeamMemberResponse) => void;
}

export function TeamDirectorySection({
  members,
  hasFreshMembers,
  loading,
  error,
  errorStatus,
  actorRole,
  currentUserId,
  canAdmin,
  onRefresh,
  onInvite,
  onSelectMember,
}: TeamDirectorySectionProps) {
  const [search, setSearch] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState<MemberRole | "">("");
  const [statusFilter, setStatusFilter] = React.useState<
    "all" | "active" | "inactive"
  >("all");

  const filteredMembers = React.useMemo(
    () =>
      filterTeamMembers(members, {
        search,
        role: roleFilter,
        status: statusFilter,
      }),
    [members, search, roleFilter, statusFilter]
  );

  const hasActiveFilters =
    search.trim().length > 0 || roleFilter !== "" || statusFilter !== "all";

  const summaryStats = React.useMemo(
    () => summarizeTeamMembers(members),
    [members]
  );

  function clearFilters() {
    setSearch("");
    setRoleFilter("");
    setStatusFilter("all");
  }

  return (
    <div className="space-y-4">
      {hasFreshMembers && members.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total Members"
            value={summaryStats.total}
            hint="All members in this organization"
            icon={UsersRound}
            tone="default"
          />
          <StatCard
            label="Active Members"
            value={summaryStats.active}
            hint="Members with active access"
            icon={UserCheck}
            tone="sage"
          />
          <StatCard
            label="Inactive Members"
            value={summaryStats.inactive}
            hint="Deactivated memberships"
            icon={UserX}
            tone={summaryStats.inactive > 0 ? "amber" : "default"}
          />
          <StatCard
            label="Owners & Admins"
            value={summaryStats.ownersAndAdmins}
            hint="Privileged workspace roles"
            icon={ShieldCheck}
            tone="default"
          />
        </div>
      )}

      {canAdmin && (
        <div className="flex items-start gap-2.5 rounded-xl border border-ivory-300 bg-ivory-50/80 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
          <p>
            You can send new email invitations from here. Listing pending invitations, resending, and revocation are not currently supported by the server.
          </p>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <div className="relative min-w-0 flex-1 sm:col-span-2 lg:max-w-xs">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
            />
            <Input
              type="search"
              aria-label="Search team members"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, title, department..."
              className="h-11 pl-9 sm:h-9"
            />
          </div>

          <Select
            aria-label="Filter members by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as MemberRole | "")}
            wrapperClassName="w-full lg:w-[145px]"
            className="h-11 text-xs font-medium sm:h-9"
          >
            <option value="">All roles</option>
            {ROLE_OPTIONS.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter members by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | "active" | "inactive")
            }
            wrapperClassName="w-full lg:w-[145px]"
            className="h-11 text-xs font-medium sm:h-9"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="h-11 justify-center text-ink-secondary sm:col-span-2 sm:h-9 lg:col-span-1 lg:w-auto"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={onRefresh}
            className="h-11 flex-1 sm:h-9 sm:flex-none"
          >
            <RefreshCw
              aria-hidden="true"
              className={`h-3.5 w-3.5 motion-reduce:animate-none ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
          {canAdmin && (
            <Button
              type="button"
              size="sm"
              onClick={onInvite}
              className="h-11 flex-1 sm:h-9 sm:flex-none"
            >
              <MailPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Invite member
            </Button>
          )}
        </div>
      </div>

      {/* Count line (only when fresh for active org) */}
      {hasFreshMembers && (
        <p className="text-xs text-ink-muted tabular-nums">
          {hasActiveFilters ? (
            <>
              Showing <strong className="font-medium text-navy-900">{filteredMembers.length}</strong> of{" "}
              <strong className="font-medium text-navy-900">{members.length}</strong> members
            </>
          ) : (
            <>
              <strong className="font-medium text-navy-900">{members.length}</strong>{" "}
              {members.length === 1 ? "member" : "members"} in this workspace
            </>
          )}
        </p>
      )}

      {/* Content */}
      {error ? (
        errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Failed to load members"
            message={error}
            onRetry={onRefresh}
          />
        )
      ) : loading || !hasFreshMembers ? (
        <TableSkeleton rows={5} columns={6} />
      ) : filteredMembers.length === 0 ? (
        <EmptyBlock
          title={
            hasActiveFilters
              ? "No members match your filters"
              : "No members found"
          }
          description={
            hasActiveFilters
              ? "Try adjusting your search text, role, or status filters."
              : "No active members were returned for this organization."
          }
          action={
            hasActiveFilters ? (
              <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : canAdmin ? (
              <Button type="button" size="sm" onClick={onInvite}>
                <MailPlus className="h-3.5 w-3.5" />
                Invite member
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl border border-ivory-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ivory-200 bg-ivory-50 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Job Title / Dept</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-100">
                  {filteredMembers.map((member) => {
                    const isSelf = member.user_id === currentUserId;
                    const manageable = canManageMember(actorRole, member.role);
                    const subtitleParts = [
                      member.job_title,
                      member.department,
                      member.employment_type
                        ? EMPLOYMENT_TYPE_LABELS[member.employment_type]
                        : null,
                    ].filter(Boolean);

                    return (
                      <tr
                        key={member.id}
                        className="transition-colors hover:bg-ivory-50/60"
                      >
                        <td className="max-w-[260px] px-4 py-3.5 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-navy-900 [overflow-wrap:anywhere]">
                              {member.email}
                            </span>
                            {isSelf && (
                              <Badge
                                variant="navySoft"
                                className="text-[10px] font-medium"
                              >
                                You
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <RoleBadge role={member.role} />
                        </td>
                        <td className="max-w-[240px] px-4 py-3.5 align-top text-xs text-ink-secondary [overflow-wrap:anywhere]">
                          {subtitleParts.length > 0
                            ? subtitleParts.join(" · ")
                            : "—"}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap text-ink-secondary tabular-nums">
                          {member.phone || "—"}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <Badge
                            variant={member.is_active ? "sage" : "default"}
                            className="text-[11px] font-medium"
                          >
                            {member.is_active ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onSelectMember(member)}
                            className="h-8"
                          >
                            {manageable ? "Manage" : "View"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {filteredMembers.map((member) => {
              const isSelf = member.user_id === currentUserId;
              const manageable = canManageMember(actorRole, member.role);
              const subtitleParts = [
                member.job_title,
                member.department,
                member.employment_type
                  ? EMPLOYMENT_TYPE_LABELS[member.employment_type]
                  : null,
              ].filter(Boolean);

              return (
                <article
                  key={member.id}
                  className="space-y-3 rounded-xl border border-ivory-200 bg-white p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-semibold text-navy-900 [overflow-wrap:anywhere]">
                          {member.email}
                        </p>
                        {isSelf && (
                          <Badge
                            variant="navySoft"
                            className="text-[10px] font-medium"
                          >
                            You
                          </Badge>
                        )}
                      </div>
                      {subtitleParts.length > 0 && (
                        <p className="text-xs text-ink-secondary [overflow-wrap:anywhere]">
                          {subtitleParts.join(" · ")}
                        </p>
                      )}
                    </div>
                    <Badge
                      variant={member.is_active ? "sage" : "default"}
                      className="shrink-0 text-[11px] font-medium"
                    >
                      {member.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ivory-100 pt-2.5">
                    <RoleBadge role={member.role} />
                    {member.phone && (
                      <span className="text-xs text-ink-muted tabular-nums">
                        {member.phone}
                      </span>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onSelectMember(member)}
                    className="h-11 w-full"
                  >
                    {manageable ? "Manage member" : "View details"}
                  </Button>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
