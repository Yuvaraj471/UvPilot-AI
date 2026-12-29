import pytest

from app.services.automation_policy_service import (
    get_automation_action_policy,
)

VALID_NOTIFICATION_CONFIG = {
    "action": "send_notification",
    "recipient_type": "organization",
    "subject": "Weekly update",
    "message": "Summary report is ready.",
}


def test_send_notification_requires_approval():
    policy = get_automation_action_policy(VALID_NOTIFICATION_CONFIG)

    assert policy == {
        "risk_level": "high",
        "requires_approval": True,
    }


def test_read_business_data_does_not_require_approval():
    policy = get_automation_action_policy({"action": "read_business_data"})

    assert policy == {
        "risk_level": "low",
        "requires_approval": False,
    }


def test_unknown_action_is_rejected():
    with pytest.raises(ValueError, match="Unsupported automation action"):
        get_automation_action_policy({"action": "unknown_action"})


def test_missing_action_is_rejected():
    with pytest.raises(ValueError, match="valid workflow action"):
        get_automation_action_policy({})


def test_invalid_configuration_is_rejected():
    with pytest.raises(ValueError, match="dictionary"):
        get_automation_action_policy("send_notification")


def test_unexpected_fields_are_rejected():
    with pytest.raises(ValueError):
        get_automation_action_policy(
            {
                **VALID_NOTIFICATION_CONFIG,
                "requires_approval": False,
            }
        )


def test_read_business_data_unexpected_fields_are_rejected():
    with pytest.raises(ValueError):
        get_automation_action_policy(
            {
                "action": "read_business_data",
                "scope": "all_organizations",
            }
        )
