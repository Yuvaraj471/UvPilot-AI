import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ACCOUNT_SECURITY_CAPABILITIES,
  INVITATION_CAPABILITIES,
  SETTINGS_TABS,
  canManageMemberRole,
  canToggleMemberStatus,
  getSettingsPermissions,
  isValidInviteEmail,
  parseSettingsTab,
  summarizeTeamMembers,
  validateDisplayName,
  validateInvitationEmail,
  validatePasswordChange,
} from "../settings-helpers.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), "utf8");
}

describe("Settings tab parsing", () => {
  it("supports team, organization, and account tabs and falls back safely", () => {
    assert.deepEqual([...SETTINGS_TABS], ["team", "organization", "account"]);
    assert.equal(parseSettingsTab("team"), "team");
    assert.equal(parseSettingsTab("organization"), "organization");
    assert.equal(parseSettingsTab("account"), "account");
    assert.equal(parseSettingsTab("security"), "team");
    assert.equal(parseSettingsTab(null), "team");
    assert.equal(parseSettingsTab(undefined), "team");
  });
});

describe("Settings & Team RBAC permissions", () => {
  it("fails closed whenever roleReady is false or role is missing", () => {
    for (const role of ["owner", "admin", "manager", "staff", null, undefined]) {
      assert.deepEqual(getSettingsPermissions(role, false), {
        canEditOrganization: false,
        canDeactivateOrganization: false,
        canInviteMembers: false,
        allowedInviteRoles: [],
        allowedEditableRoles: [],
      });
    }
    assert.equal(canManageMemberRole("owner", "staff", false), false);
    assert.equal(
      canToggleMemberStatus("owner", { role: "staff", user_id: "u2" }, "u1", false),
      false
    );
  });

  it("matches backend owner/admin/manager/staff permissions accurately", () => {
    assert.deepEqual(getSettingsPermissions("owner", true), {
      canEditOrganization: true,
      canDeactivateOrganization: true,
      canInviteMembers: true,
      allowedInviteRoles: ["staff", "manager", "admin"],
      allowedEditableRoles: ["staff", "manager", "admin"],
    });
    assert.deepEqual(getSettingsPermissions("admin", true), {
      canEditOrganization: true,
      canDeactivateOrganization: false,
      canInviteMembers: true,
      allowedInviteRoles: ["staff", "manager"],
      allowedEditableRoles: ["staff", "manager"],
    });
    for (const role of ["manager", "staff"]) {
      assert.deepEqual(getSettingsPermissions(role, true), {
        canEditOrganization: false,
        canDeactivateOrganization: false,
        canInviteMembers: false,
        allowedInviteRoles: [],
        allowedEditableRoles: [],
      });
    }
  });

  it("enforces owner immutability, admin-vs-admin block, and self-status block", () => {
    assert.equal(canManageMemberRole("owner", "owner"), false);
    assert.equal(canManageMemberRole("owner", "admin"), true);
    assert.equal(canManageMemberRole("admin", "admin"), false);
    assert.equal(canManageMemberRole("admin", "manager"), true);
    assert.equal(canManageMemberRole("manager", "staff"), false);

    assert.equal(
      canToggleMemberStatus("owner", { role: "admin", user_id: "u2" }, "u1"),
      true
    );
    assert.equal(
      canToggleMemberStatus("owner", { role: "owner", user_id: "u1" }, "u1"),
      false
    );
    assert.equal(
      canToggleMemberStatus("admin", { role: "staff", user_id: "u1" }, "u1"),
      false
    );
    assert.equal(
      canToggleMemberStatus("admin", { role: "staff", user_id: "u2" }, "u1"),
      true
    );
  });
});

describe("Invitation validation & capability honesty", () => {
  it("validates invitation email addresses strictly", () => {
    assert.equal(isValidInviteEmail("user@company.com"), true);
    assert.equal(isValidInviteEmail("  name+tag@sub.domain.co.in "), true);
    assert.equal(isValidInviteEmail("not-an-email"), false);
    assert.equal(validateInvitationEmail("   "), "Please enter an email address.");
    assert.equal(
      validateInvitationEmail("bad@"),
      "Please enter a valid email address."
    );
    assert.equal(validateInvitationEmail("valid@example.com"), null);
  });

  it("accurately reflects supported vs unsupported invitation operations", () => {
    assert.deepEqual(INVITATION_CAPABILITIES, {
      create: true,
      accept: true,
      listPending: true,
      resend: true,
      revoke: true,
    });

    const pendingSection = readSrc(
      "components/team/pending-invitations-section.tsx"
    );
    assert.match(pendingSection, /Pending Invitations/);
    assert.match(pendingSection, /ConfirmDialog/);
    assert.match(pendingSection, /Resend/);
    assert.match(pendingSection, /Revoke/);
    assert.match(pendingSection, /actorRole === "admin"/);
  });
});

describe("Team directory summary stats", () => {
  it("computes exact active, inactive, and privileged counts from fresh member list", () => {
    assert.deepEqual(
      summarizeTeamMembers([
        { role: "owner", is_active: true },
        { role: "admin", is_active: true },
        { role: "manager", is_active: true },
        { role: "staff", is_active: false },
      ]),
      {
        total: 4,
        active: 3,
        inactive: 1,
        ownersAndAdmins: 2,
      }
    );
    assert.deepEqual(summarizeTeamMembers([]), {
      total: 0,
      active: 0,
      inactive: 0,
      ownersAndAdmins: 0,
    });
  });
});

describe("Account & Security capability disclosures", () => {
  it("reflects enabled profile/password controls and keeps unsupported controls honest", () => {
    const byId = new Map(ACCOUNT_SECURITY_CAPABILITIES.map((c) => [c.id, c]));
    assert.equal(byId.get("email_verification")?.status, "available");
    assert.equal(byId.get("password_reset")?.status, "available");
    assert.equal(byId.get("profile_editing")?.status, "available");
    assert.equal(byId.get("in_app_password_change")?.status, "available");
    assert.equal(byId.get("email_change")?.status, "unavailable");
    assert.equal(byId.get("session_management")?.status, "unavailable");
    assert.equal(byId.get("two_factor_auth")?.status, "unavailable");
    assert.equal(byId.get("account_deletion")?.status, "unavailable");

    const accountSection = readSrc(
      "components/team/account-settings-section.tsx"
    );
    assert.match(accountSection, /\/forgot-password/);
    assert.match(accountSection, /\/api\/auth\/me/);
    assert.match(accountSection, /\/api\/auth\/change-password/);
    assert.match(accountSection, /reason=password_changed/);
    assert.doesNotMatch(accountSection, /Delete account/i);

    const changePwRoute = readSrc("app/api/auth/change-password/route.ts");
    assert.match(changePwRoute, /enforceSameOrigin/);
    assert.match(changePwRoute, /enforceRateLimit/);
    assert.match(changePwRoute, /clearAuthCookies/);

    const meRoute = readSrc("app/api/auth/me/route.ts");
    assert.match(meRoute, /export async function PATCH/);
    assert.match(meRoute, /enforceSameOrigin/);
  });

  it("validates display name and password change inputs strictly", () => {
    assert.equal(validateDisplayName("Aarav Mehta"), null);
    assert.equal(validateDisplayName("   "), null);
    assert.equal(
      validateDisplayName("a".repeat(121)),
      "Display name must be at most 120 characters."
    );

    assert.equal(
      validatePasswordChange("", "NewStrong123!", "NewStrong123!"),
      "Please enter your current password."
    );
    assert.equal(
      validatePasswordChange("OldPass123!", "short", "short"),
      "New password must be between 8 and 128 non-blank characters."
    );
    assert.equal(
      validatePasswordChange("OldPass123!", "OldPass123!", "OldPass123!"),
      "New password must be different from your current password."
    );
    assert.equal(
      validatePasswordChange("OldPass123!", "NewStrong123!", "Mismatch123!"),
      "New password and confirmation do not match."
    );
    assert.equal(
      validatePasswordChange("OldPass123!", "NewStrong123!", "NewStrong123!"),
      null
    );
  });
});
