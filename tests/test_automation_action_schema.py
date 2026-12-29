import json
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.automation_action import (
    MAX_ACTION_NAME_LENGTH,
    MAX_NOTIFICATION_MESSAGE_LENGTH,
    MAX_NOTIFICATION_SUBJECT_LENGTH,
    ReadBusinessDataActionConfig,
    SendNotificationActionConfig,
    validate_action_configuration,
)


def _valid_org_notification(**overrides):
    config = {
        "action": "send_notification",
        "recipient_type": "organization",
        "subject": "Weekly summary",
        "message": "Your report is ready.",
    }
    config.update(overrides)
    return config


_UNSET = object()


def _valid_member_notification(member_id: object = _UNSET, **overrides):
    resolved_member_id = str(uuid4()) if member_id is _UNSET else member_id
    config = {
        "action": "send_notification",
        "recipient_type": "member",
        "member_id": resolved_member_id,
        "subject": "Action required",
        "message": "Please review the pending items.",
    }
    config.update(overrides)
    return config


def test_validate_action_configuration_accepts_read_business_data():
    raw_config = {"action": "read_business_data"}
    validated = validate_action_configuration(raw_config)

    assert validated == {"action": "read_business_data"}
    assert validated is not raw_config


def test_validate_action_configuration_accepts_org_notification_and_omits_member_id():
    raw_config = _valid_org_notification(
        action="  send_notification  ",
        subject="  Weekly summary  ",
        message="  Your report is ready.  ",
    )
    validated = validate_action_configuration(raw_config)

    assert validated == {
        "action": "send_notification",
        "recipient_type": "organization",
        "subject": "Weekly summary",
        "message": "Your report is ready.",
    }
    assert "member_id" not in validated
    assert validated is not raw_config
    assert json.loads(json.dumps(validated)) == validated


def test_validate_action_configuration_accepts_member_notification_and_serializes_uuid():
    member_id = uuid4()
    raw_config = _valid_member_notification(member_id=member_id)
    validated = validate_action_configuration(raw_config)

    assert validated == {
        "action": "send_notification",
        "recipient_type": "member",
        "member_id": str(member_id),
        "subject": "Action required",
        "message": "Please review the pending items.",
    }
    assert isinstance(validated["member_id"], str)
    assert json.loads(json.dumps(validated)) == validated


def test_validate_action_configuration_normalizes_read_action_whitespace():
    assert validate_action_configuration({"action": "  read_business_data  "}) == {
        "action": "read_business_data"
    }


@pytest.mark.parametrize(
    "unknown_action",
    ["unknown_action", "delete_database", "send_email", "READ_BUSINESS_DATA"],
)
def test_validate_action_configuration_rejects_unknown_actions(unknown_action):
    with pytest.raises(ValueError, match="Unsupported automation action"):
        validate_action_configuration({"action": unknown_action})


def test_validate_action_configuration_rejects_overlong_action_name():
    overlong_action = "a" * (MAX_ACTION_NAME_LENGTH + 1)

    with pytest.raises(ValueError, match=str(MAX_ACTION_NAME_LENGTH)):
        validate_action_configuration({"action": overlong_action})


@pytest.mark.parametrize(
    "config",
    [
        {"action": "read_business_data", "extra": "value"},
        {"action": "read_business_data", "organization_id": "other-org"},
        _valid_org_notification(email="attacker@example.com"),
        _valid_org_notification(recipient="attacker@example.com"),
        _valid_org_notification(organization_id=str(uuid4())),
        _valid_org_notification(requires_approval=False),
        _valid_org_notification(body="World"),
    ],
)
def test_validate_action_configuration_rejects_unexpected_fields(config):
    with pytest.raises(ValidationError):
        validate_action_configuration(config)


@pytest.mark.parametrize(
    "invalid_config",
    [
        {"action": "send_notification"},
        {"action": "send_notification", "subject": "Hi", "message": "Body"},
        _valid_org_notification(recipient_type="external"),
        _valid_org_notification(member_id=str(uuid4())),
        _valid_org_notification(member_id=None),
        {
            "action": "send_notification",
            "recipient_type": "member",
            "subject": "Hi",
            "message": "Body",
        },
        _valid_member_notification(member_id=None),
        _valid_member_notification(member_id="not-a-uuid"),
        _valid_member_notification(member_id=12345),
        _valid_member_notification(member_id=True),
        {
            "action": "send_notification",
            "recipient_type": "organization",
            "message": "Body",
        },
        {
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Hi",
        },
        _valid_org_notification(subject=""),
        _valid_org_notification(subject="   "),
        _valid_org_notification(subject="s" * (MAX_NOTIFICATION_SUBJECT_LENGTH + 1)),
        _valid_org_notification(subject="Line1\r\nBcc: evil@example.com"),
        _valid_org_notification(subject="Line1\nLine2"),
        _valid_org_notification(subject="Bad\x00Subject"),
        _valid_org_notification(message=""),
        _valid_org_notification(message="   "),
        _valid_org_notification(message="m" * (MAX_NOTIFICATION_MESSAGE_LENGTH + 1)),
        _valid_org_notification(message="Bad\x00Message"),
    ],
)
def test_send_notification_rejects_invalid_configurations(invalid_config):
    with pytest.raises(ValidationError):
        validate_action_configuration(invalid_config)


def test_send_notification_accepts_max_lengths_and_multiline_message():
    config = _valid_org_notification(
        subject="s" * MAX_NOTIFICATION_SUBJECT_LENGTH,
        message=("m" * (MAX_NOTIFICATION_MESSAGE_LENGTH - 10)) + "\nline two",
    )
    validated = validate_action_configuration(config)

    assert len(validated["subject"]) == MAX_NOTIFICATION_SUBJECT_LENGTH
    assert "\nline two" in validated["message"]


@pytest.mark.parametrize(
    "invalid_config",
    [
        None,
        "read_business_data",
        ["read_business_data"],
        123,
        True,
    ],
)
def test_validate_action_configuration_rejects_non_dict(invalid_config):
    with pytest.raises(ValueError, match="dictionary"):
        validate_action_configuration(invalid_config)


def test_validate_action_configuration_rejects_non_string_keys():
    with pytest.raises(ValueError, match="keys must be strings"):
        validate_action_configuration({"action": "read_business_data", 1: "bad"})


@pytest.mark.parametrize(
    "invalid_config",
    [
        {},
        {"action": None},
        {"action": ""},
        {"action": "   "},
        {"action": 123},
        {"action": True},
        {"action": ["read_business_data"]},
        {"action": {"name": "read_business_data"}},
    ],
)
def test_validate_action_configuration_rejects_invalid_action_values(invalid_config):
    with pytest.raises(ValueError, match="valid workflow action"):
        validate_action_configuration(invalid_config)


def test_action_models_enforce_strict_schema():
    member_id = uuid4()

    assert ReadBusinessDataActionConfig(action="read_business_data").model_dump() == {
        "action": "read_business_data"
    }
    assert SendNotificationActionConfig(
        action="send_notification",
        recipient_type="member",
        member_id=member_id,
        subject="Reminder",
        message="Body text",
    ).model_dump(mode="json", exclude_none=True) == {
        "action": "send_notification",
        "recipient_type": "member",
        "member_id": str(member_id),
        "subject": "Reminder",
        "message": "Body text",
    }

    with pytest.raises(ValidationError):
        ReadBusinessDataActionConfig.model_validate({"action": "read_business_data", "days": 30})

    with pytest.raises(ValidationError):
        SendNotificationActionConfig.model_validate({"action": "read_business_data"})
