from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_ACTION_NAME_LENGTH = 100
MAX_NOTIFICATION_SUBJECT_LENGTH = 200
MAX_NOTIFICATION_MESSAGE_LENGTH = 5000

AutomationActionName = Literal["read_business_data", "send_notification", "qualify_lead_ai"]
NotificationRecipientType = Literal["organization", "member"]


class ReadBusinessDataActionConfig(BaseModel):
    """Validate configuration for the read_business_data automation action."""

    model_config = ConfigDict(extra="forbid", strict=True)

    action: Literal["read_business_data"] = Field(
        description="Action identifier for reading organization business data."
    )


class SendNotificationActionConfig(BaseModel):
    """Validate configuration for the send_notification automation action."""

    model_config = ConfigDict(extra="forbid", strict=True)

    action: Literal["send_notification"] = Field(
        description="Action identifier for sending an approved notification."
    )
    recipient_type: NotificationRecipientType = Field(
        description="Authorized recipient scope within the execution organization."
    )
    member_id: UUID | None = Field(
        default=None,
        description="Organization membership ID when recipient_type is 'member'.",
    )
    subject: str = Field(
        description="Plain-text notification subject line without CR/LF characters."
    )
    message: str = Field(description="Plain-text notification body content.")

    @field_validator("member_id", mode="before")
    @classmethod
    def validate_member_id(cls, value: object) -> UUID | None:
        if value is None:
            return None

        if isinstance(value, UUID):
            return value

        if isinstance(value, str):
            normalized = value.strip()
            try:
                return UUID(normalized)
            except ValueError as exc:
                raise ValueError("member_id must be a valid UUID.") from exc

        raise ValueError("member_id must be a valid UUID.")

    @field_validator("subject")
    @classmethod
    def validate_subject(cls, value: str) -> str:
        if any(ch in value for ch in ("\r", "\n", "\x00")):
            raise ValueError("Notification subject contains invalid control characters.")

        normalized = value.strip()
        if not normalized or len(normalized) > MAX_NOTIFICATION_SUBJECT_LENGTH:
            raise ValueError(
                f"Notification subject must be between 1 and {MAX_NOTIFICATION_SUBJECT_LENGTH} "
                "characters."
            )

        return normalized

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("Notification message contains invalid control characters.")

        normalized = value.strip()
        if not normalized or len(normalized) > MAX_NOTIFICATION_MESSAGE_LENGTH:
            raise ValueError(
                f"Notification message must be between 1 and {MAX_NOTIFICATION_MESSAGE_LENGTH} "
                "characters."
            )

        return normalized

    @model_validator(mode="after")
    def validate_recipient_combination(self) -> "SendNotificationActionConfig":
        if self.recipient_type == "organization":
            if "member_id" in self.model_fields_set:
                raise ValueError(
                    "member_id cannot be provided when recipient_type is 'organization'."
                )
        elif self.member_id is None:
            raise ValueError("member_id is required when recipient_type is 'member'.")

        return self


class QualifyLeadAiActionConfig(BaseModel):
    """Validate configuration for the advisory qualify_lead_ai automation action."""

    model_config = ConfigDict(extra="forbid", strict=True)

    action: Literal["qualify_lead_ai"] = Field(
        description="Action identifier for advisory LangGraph lead qualification."
    )
    lead_id: UUID = Field(description="Lead UUID belonging to the execution organization.")

    @field_validator("lead_id", mode="before")
    @classmethod
    def validate_lead_id(cls, value: object) -> UUID:
        if isinstance(value, UUID):
            return value
        if isinstance(value, str):
            try:
                return UUID(value.strip())
            except ValueError as exc:
                raise ValueError("lead_id must be a valid UUID.") from exc
        raise ValueError("lead_id must be a valid UUID.")


ACTION_CONFIG_SCHEMAS: dict[
    str,
    type[ReadBusinessDataActionConfig | SendNotificationActionConfig | QualifyLeadAiActionConfig],
] = {
    "read_business_data": ReadBusinessDataActionConfig,
    "send_notification": SendNotificationActionConfig,
    "qualify_lead_ai": QualifyLeadAiActionConfig,
}


def validate_action_configuration(workflow_config: dict) -> dict:
    """Strictly validate and normalize a workflow's action configuration."""

    if not isinstance(workflow_config, dict):
        raise ValueError("Workflow configuration must be a dictionary.")

    if not all(isinstance(key, str) for key in workflow_config):
        raise ValueError("Workflow configuration keys must be strings.")

    raw_action = workflow_config.get("action")

    if not isinstance(raw_action, str) or not raw_action.strip():
        raise ValueError("A valid workflow action is required.")

    action = raw_action.strip()

    if len(action) > MAX_ACTION_NAME_LENGTH:
        raise ValueError(f"Workflow action cannot exceed {MAX_ACTION_NAME_LENGTH} characters.")

    schema = ACTION_CONFIG_SCHEMAS.get(action)

    if schema is None:
        raise ValueError(f"Unsupported automation action: {action}")

    candidate = {**workflow_config, "action": action}
    return schema.model_validate(candidate).model_dump(mode="json", exclude_none=True)
