import pytest
from pydantic import ValidationError

from app.schemas.automation_trigger import ScheduledTriggerConfig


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
