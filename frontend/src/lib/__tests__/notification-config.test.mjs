import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  NOTIFICATION_MESSAGE_MAX,
  NOTIFICATION_SUBJECT_MAX,
  createEmptyNotificationDraft,
  formatNotificationMemberOption,
  getEligibleNotificationMembers,
  parseNotificationConfigFromWorkflow,
  switchNotificationRecipientType,
  validateAndBuildNotificationConfig,
} from "../notification-config.ts";

const VALID_MEMBERSHIP_ID = "550e8400-e29b-41d4-a716-446655440000";

function makeMember(overrides = {}) {
  return {
    id: VALID_MEMBERSHIP_ID,
    user_id: "11111111-1111-4111-8111-111111111111",
    email: "member@example.com",
    role: "manager",
    is_active: true,
    job_title: "Operations Lead",
    department: null,
    phone: null,
    employment_type: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

describe("notification config validation & payload construction", () => {
  it("builds exact organization notification payload without member_id", () => {
    const result = validateAndBuildNotificationConfig({
      recipientType: "organization",
      memberId: "should-be-ignored",
      subject: "  Weekly summary  ",
      message: "  Report is ready.  ",
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.config, {
      action: "send_notification",
      recipient_type: "organization",
      subject: "Weekly summary",
      message: "Report is ready.",
    });
    assert.equal(
      Object.prototype.hasOwnProperty.call(result.config, "member_id"),
      false
    );
    assert.deepEqual(Object.keys(result.config).sort(), [
      "action",
      "message",
      "recipient_type",
      "subject",
    ]);
  });

  it("builds exact member notification payload using membership UUID", () => {
    const result = validateAndBuildNotificationConfig({
      recipientType: "member",
      memberId: `  ${VALID_MEMBERSHIP_ID}  `,
      subject: "Approval needed",
      message: "Line one\nLine two",
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.config, {
      action: "send_notification",
      recipient_type: "member",
      member_id: VALID_MEMBERSHIP_ID,
      subject: "Approval needed",
      message: "Line one\nLine two",
    });
  });

  it("clears memberId when switching from member to organization", () => {
    const memberDraft = {
      recipientType: "member",
      memberId: VALID_MEMBERSHIP_ID,
      subject: "Hello",
      message: "Body",
    };
    const orgDraft = switchNotificationRecipientType(memberDraft, "organization");
    assert.equal(orgDraft.recipientType, "organization");
    assert.equal(orgDraft.memberId, "");
    assert.equal(orgDraft.subject, "Hello");
    assert.equal(orgDraft.message, "Body");
  });

  it("rejects missing or invalid member_id for member recipient", () => {
    const missing = validateAndBuildNotificationConfig({
      recipientType: "member",
      memberId: "",
      subject: "Hi",
      message: "Body",
    });
    assert.equal(missing.ok, false);
    assert.ok(missing.errors.memberId);

    const invalid = validateAndBuildNotificationConfig({
      recipientType: "member",
      memberId: "not-a-uuid",
      subject: "Hi",
      message: "Body",
    });
    assert.equal(invalid.ok, false);
    assert.ok(invalid.errors.memberId);
  });

  it("rejects empty, whitespace-only, overlong, CR/LF, and null-byte subjects", () => {
    for (const badSubject of [
      "",
      "   ",
      "s".repeat(NOTIFICATION_SUBJECT_MAX + 1),
      "Line1\r\nBcc: evil@example.com",
      "Line1\nLine2",
      "Line1\rLine2",
      "Bad\0Subject",
    ]) {
      const res = validateAndBuildNotificationConfig({
        recipientType: "organization",
        memberId: "",
        subject: badSubject,
        message: "Valid message",
      });
      assert.equal(res.ok, false);
      assert.ok(res.errors.subject);
    }
  });

  it("rejects empty, whitespace-only, overlong, and null-byte messages", () => {
    for (const badMessage of [
      "",
      "   \n\t  ",
      "m".repeat(NOTIFICATION_MESSAGE_MAX + 1),
      "Bad\0Message",
    ]) {
      const res = validateAndBuildNotificationConfig({
        recipientType: "organization",
        memberId: "",
        subject: "Valid subject",
        message: badMessage,
      });
      assert.equal(res.ok, false);
      assert.ok(res.errors.message);
    }
  });

  it("accepts exact maximum subject and message lengths", () => {
    const res = validateAndBuildNotificationConfig({
      recipientType: "organization",
      memberId: "",
      subject: "s".repeat(NOTIFICATION_SUBJECT_MAX),
      message: "m".repeat(NOTIFICATION_MESSAGE_MAX),
    });
    assert.equal(res.ok, true);
  });
});

describe("existing notification config parsing & member helpers", () => {
  it("parses valid organization and member configs with no warning", () => {
    const orgParsed = parseNotificationConfigFromWorkflow({
      action: "send_notification",
      recipient_type: "organization",
      subject: "Daily check",
      message: "All good",
    });
    assert.equal(orgParsed.warning, null);
    assert.deepEqual(orgParsed.draft, {
      recipientType: "organization",
      memberId: "",
      subject: "Daily check",
      message: "All good",
    });

    const memberParsed = parseNotificationConfigFromWorkflow({
      action: "send_notification",
      recipient_type: "member",
      member_id: VALID_MEMBERSHIP_ID,
      subject: "Review",
      message: "Please check",
    });
    assert.equal(memberParsed.warning, null);
    assert.equal(memberParsed.draft.memberId, VALID_MEMBERSHIP_ID);
  });

  it("flags incomplete or malformed legacy configs safely", () => {
    const bare = parseNotificationConfigFromWorkflow({
      action: "send_notification",
    });
    assert.ok(bare.warning);

    const extra = parseNotificationConfigFromWorkflow({
      action: "send_notification",
      recipient_type: "organization",
      member_id: null,
      email: "attacker@example.com",
      subject: "Hi",
      message: "Body",
    });
    assert.ok(extra.warning);
    assert.match(extra.warning ?? "", /email/);
    assert.match(extra.warning ?? "", /member_id/);
    assert.equal(extra.draft.memberId, "");
  });

  it("filters eligible notification members to active memberships and formats labels", () => {
    const active = makeMember({
      id: "a",
      email: "active@example.com",
      is_active: true,
    });
    const inactive = makeMember({
      id: "b",
      email: "inactive@example.com",
      is_active: false,
    });
    const eligible = getEligibleNotificationMembers([active, inactive]);
    assert.equal(eligible.length, 1);
    assert.equal(eligible[0].id, "a");

    assert.equal(
      formatNotificationMemberOption(active),
      "active@example.com (Manager · Operations Lead)"
    );
    assert.equal(
      formatNotificationMemberOption(
        makeMember({ job_title: null, role: "owner" })
      ),
      "member@example.com (Owner)"
    );
  });

  it("initializes an empty organization notification draft", () => {
    assert.deepEqual(createEmptyNotificationDraft(), {
      recipientType: "organization",
      memberId: "",
      subject: "",
      message: "",
    });
  });
});
