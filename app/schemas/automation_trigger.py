from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.business_event import BusinessEventType


class EventTriggerConfig(BaseModel):
    """Validate configuration for event-driven automation triggers."""

    model_config = ConfigDict(extra="forbid")

    event: BusinessEventType


class ScheduledTriggerConfig(BaseModel):
    """Validate configuration for scheduled automation triggers."""

    model_config = ConfigDict(extra="forbid")

    frequency: Literal["hourly", "daily", "weekly"]
    timezone: str

    minute: int | None = Field(default=None, ge=0, le=59)
    time: str | None = Field(
        default=None,
        pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$",
    )
    weekday: (
        Literal[
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "sunday",
        ]
        | None
    ) = None

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        """Ensure the timezone is a valid IANA timezone."""

        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Invalid IANA timezone.") from exc

        return value

    @model_validator(mode="after")
    def validate_schedule_fields(self):
        """Ensure each frequency has only its required fields."""

        if self.frequency == "hourly":
            if self.minute is None:
                raise ValueError("Hourly schedules require a minute value.")

            if self.time is not None or self.weekday is not None:
                raise ValueError("Hourly schedules cannot include time or weekday.")

        elif self.frequency == "daily":
            if self.time is None:
                raise ValueError("Daily schedules require a time value.")

            if self.minute is not None or self.weekday is not None:
                raise ValueError("Daily schedules cannot include minute or weekday.")

        elif self.frequency == "weekly":
            if self.time is None or self.weekday is None:
                raise ValueError("Weekly schedules require both time and weekday.")

            if self.minute is not None:
                raise ValueError("Weekly schedules cannot include a minute value.")

        return self


def validate_trigger_configuration(
    trigger_type: str,
    trigger_config: dict,
) -> dict:
    """Validate trigger configuration according to its trigger type."""

    if trigger_type == "scheduled":
        return ScheduledTriggerConfig.model_validate(trigger_config).model_dump(exclude_none=True)

    if trigger_type == "event":
        return EventTriggerConfig.model_validate(trigger_config).model_dump()

    return trigger_config
