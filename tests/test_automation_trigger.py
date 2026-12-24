import pytest
from pydantic import ValidationError

from app.schemas.automation_trigger import (
    EventTriggerConfig,
    ScheduledTriggerConfig,
    validate_trigger_configuration,
)


@pytest.mark.parametrize(
    "config",
    [
        {
            "frequency": "hourly",
            "timezone": "Asia/Kolkata",
            "minute": 30,
        },
        {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
            "time": "09:00",
        },
        {
            "frequency": "weekly",
            "timezone": "Asia/Kolkata",
            "weekday": "monday",
            "time": "10:30",
        },
    ],
)
def test_valid_scheduled_trigger_configurations(config):
    result = ScheduledTriggerConfig(**config)

    assert result.frequency == config["frequency"]
    assert result.timezone == "Asia/Kolkata"


@pytest.mark.parametrize(
    "config",
    [
        {
            "frequency": "hourly",
            "timezone": "Asia/Kolkata",
        },
        {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
        },
        {
            "frequency": "weekly",
            "timezone": "Asia/Kolkata",
            "weekday": "monday",
        },
        {
            "frequency": "daily",
            "timezone": "Invalid/Timezone",
            "time": "09:00",
        },
        {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
            "time": "25:00",
        },
        {
            "frequency": "weekly",
            "timezone": "Asia/Kolkata",
            "weekday": "invalid",
            "time": "10:00",
        },
        {
            "frequency": "hourly",
            "timezone": "Asia/Kolkata",
            "minute": 30,
            "time": "09:00",
        },
        {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
            "time": "09:00",
            "minute": 30,
        },
        {
            "frequency": "monthly",
            "timezone": "Asia/Kolkata",
        },
        {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
            "time": "09:00",
            "unexpected": "value",
        },
    ],
)
def test_invalid_scheduled_trigger_configurations(config):
    with pytest.raises(ValidationError):
        ScheduledTriggerConfig(**config)


@pytest.mark.parametrize(
    "event",
    [
        "lead.created",
        "client.created",
        "project.created",
        "task.completed",
        "invoice.created",
        "payment.received",
    ],
)
def test_valid_event_trigger_configurations(event):
    result = EventTriggerConfig(event=event)

    assert result.event == event


@pytest.mark.parametrize(
    "config",
    [
        {"event": "unknown.event"},
        {"event": "lead.updated"},
        {"unexpected": "value"},
        {},
    ],
)
def test_invalid_event_trigger_configurations(config):
    with pytest.raises(ValidationError):
        EventTriggerConfig(**config)


def test_validate_event_trigger_configuration():
    result = validate_trigger_configuration(
        "event",
        {"event": "lead.created"},
    )

    assert result == {"event": "lead.created"}


def test_validate_scheduled_trigger_configuration():
    result = validate_trigger_configuration(
        "scheduled",
        {
            "frequency": "hourly",
            "timezone": "Asia/Kolkata",
            "minute": 30,
        },
    )

    assert result == {
        "frequency": "hourly",
        "timezone": "Asia/Kolkata",
        "minute": 30,
    }


def test_manual_trigger_configuration_remains_unchanged():
    config = {"action": "send_notification"}

    result = validate_trigger_configuration("manual", config)

    assert result == config
