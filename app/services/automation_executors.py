import math
import re
import smtplib
import ssl
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Literal, Protocol, runtime_checkable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.exc import TimeoutError as SQLAlchemyTimeoutError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.llm import (
    AIProviderRateLimitError,
    AIProviderTimeoutError,
    AIProviderUnavailableError,
    classify_ai_provider_error,
)
from app.models.automation_workflow import AutomationWorkflow
from app.models.lead import Lead
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.automation_action import (
    ACTION_CONFIG_SCHEMAS,
    MAX_ACTION_NAME_LENGTH,
    MAX_NOTIFICATION_MESSAGE_LENGTH,
    MAX_NOTIFICATION_SUBJECT_LENGTH,
    AutomationActionName,
    validate_action_configuration,
)
from app.services.ai_usage_service import (
    AIQuotaExceededError,
    AIQuotaUnavailableError,
    enforce_ai_quota,
    record_generation_success,
)
from app.services.analytics_service import get_business_analytics
from app.services.email_service import send_automation_notification_email

MAX_ERROR_MESSAGE_LENGTH = 2000
MAX_RESULT_MESSAGE_LENGTH = 2000
MAX_ERROR_CODE_LENGTH = 100
DEFAULT_ANALYTICS_WINDOW_DAYS = 30
_DOMAIN_PATTERN = re.compile(r"^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*$")
_ALLOWED_NOTIFICATION_CONFIG_KEYS = frozenset(
    {"action", "recipient_type", "member_id", "subject", "message"}
)
_ALLOWED_RECIPIENT_TYPES = frozenset({"organization", "member"})


def _validate_non_empty_text(value: str, field_name: str, max_length: int) -> str:
    """Validate and normalize a bounded non-empty text field."""

    if not isinstance(value, str):
        raise TypeError(f"{field_name} must be a string.")

    normalized = value.strip()

    if not normalized:
        raise ValueError(f"{field_name} cannot be empty.")

    if len(normalized) > max_length:
        raise ValueError(f"{field_name} cannot exceed {max_length} characters.")

    return normalized


class AutomationExecutionError(Exception):
    """Base error for classified automation execution failures."""

    retryable: bool = False

    def __init__(self, message: str, *, code: str | None = None) -> None:
        normalized_message = _validate_non_empty_text(
            message,
            "Error message",
            MAX_ERROR_MESSAGE_LENGTH,
        )
        normalized_code = (
            _validate_non_empty_text(code, "Error code", MAX_ERROR_CODE_LENGTH)
            if code is not None
            else None
        )

        self.message = normalized_message
        self.code = normalized_code
        super().__init__(normalized_message)


class RetryableExecutionError(AutomationExecutionError):
    """Transient failure explicitly classified as safe to retry."""

    retryable: bool = True


class PermanentExecutionError(AutomationExecutionError):
    """Non-retryable failure that should stop execution immediately."""

    retryable: bool = False


@dataclass(frozen=True, slots=True)
class ExecutionContext:
    """Immutable, tenant-scoped metadata supplied to an action executor."""

    execution_id: UUID
    organization_id: UUID
    workflow_id: UUID
    requested_by: UUID | None = None
    attempt_number: int = 1

    def __post_init__(self) -> None:
        for field_name in ("execution_id", "organization_id", "workflow_id"):
            if not isinstance(getattr(self, field_name), UUID):
                raise TypeError(f"{field_name} must be a UUID.")

        if self.requested_by is not None and not isinstance(self.requested_by, UUID):
            raise TypeError("requested_by must be a UUID or None.")

        if isinstance(self.attempt_number, bool) or not isinstance(self.attempt_number, int):
            raise TypeError("attempt_number must be an integer.")

        if self.attempt_number < 1:
            raise ValueError("attempt_number must be at least 1.")


@dataclass(frozen=True, slots=True)
class ExecutionResult:
    """Structured result returned by a successful action executor.

    Field reassignment is prevented by the frozen dataclass and input ``data``
    is deep-copied on construction. The stored ``data`` dictionary intentionally
    remains a plain JSON-compatible ``dict`` (and is therefore mutable in place)
    for direct serialization and persistence.
    """

    message: str
    data: dict[str, Any] = field(default_factory=dict)
    success: bool = True

    def __post_init__(self) -> None:
        normalized_message = _validate_non_empty_text(
            self.message,
            "Result message",
            MAX_RESULT_MESSAGE_LENGTH,
        )
        object.__setattr__(self, "message", normalized_message)

        if not isinstance(self.success, bool):
            raise TypeError("success must be a boolean.")

        if not isinstance(self.data, dict):
            raise TypeError("data must be a dictionary.")

        if not all(isinstance(key, str) for key in self.data):
            raise ValueError("Result data keys must be strings.")

        object.__setattr__(self, "data", deepcopy(self.data))


@runtime_checkable
class ActionExecutor(Protocol):
    """Synchronous contract implemented by automation action executors."""

    action_name: str

    def execute(
        self,
        context: ExecutionContext,
        action_config: dict[str, Any],
    ) -> ExecutionResult:
        """Execute a validated automation action within the given context."""
        ...


def _validate_executor_invocation(
    context: ExecutionContext,
    action_config: dict[str, Any],
    expected_action_name: AutomationActionName,
) -> dict[str, Any]:
    """Validate execution context, strict action schema, and action match."""

    if not isinstance(context, ExecutionContext):
        raise PermanentExecutionError(
            "A valid execution context is required.",
            code="invalid_execution_context",
        )

    try:
        validated_config = validate_action_configuration(action_config)
    except ValueError as exc:
        raise PermanentExecutionError(
            f"Invalid action configuration for action '{expected_action_name}'.",
            code="invalid_action_config",
        ) from exc

    if validated_config["action"] != expected_action_name:
        raise PermanentExecutionError(
            f"Action configuration does not match executor '{expected_action_name}'.",
            code="action_mismatch",
        )

    return validated_config


class _UnimplementedActionExecutor:
    """Shared safe placeholder for actions pending implementation."""

    action_name: AutomationActionName

    def execute(
        self,
        context: ExecutionContext,
        action_config: dict[str, Any],
    ) -> ExecutionResult:
        _validate_executor_invocation(context, action_config, self.action_name)

        raise PermanentExecutionError(
            f"Action '{self.action_name}' is not implemented yet.",
            code="not_implemented",
        )


class ReadBusinessDataExecutor:
    """Concrete read-only executor backed by the organization analytics service."""

    action_name: Literal["read_business_data"] = "read_business_data"

    def __init__(
        self,
        session_factory: Callable[[], Session] | None = None,
        *,
        now_provider: Callable[[], datetime] | None = None,
    ) -> None:
        if session_factory is not None and not callable(session_factory):
            raise TypeError("session_factory must be callable.")

        if now_provider is not None and not callable(now_provider):
            raise TypeError("now_provider must be callable.")

        self._session_factory = session_factory
        self._now_provider = now_provider or (lambda: datetime.now(UTC))

    def execute(
        self,
        context: ExecutionContext,
        action_config: dict[str, Any],
    ) -> ExecutionResult:
        _validate_executor_invocation(context, action_config, self.action_name)

        if self._session_factory is None:
            raise PermanentExecutionError(
                "Database session factory is not configured for action 'read_business_data'.",
                code="missing_dependency",
            )

        current_time = self._now_provider()
        if not isinstance(current_time, datetime) or current_time.tzinfo is None:
            raise PermanentExecutionError(
                "Execution timestamp must be a timezone-aware datetime.",
                code="invalid_timestamp",
            )

        end_date = current_time.astimezone(UTC).date()
        start_date = end_date - timedelta(days=DEFAULT_ANALYTICS_WINDOW_DAYS - 1)

        try:
            db = self._session_factory()
        except (OperationalError, SQLAlchemyTimeoutError, TimeoutError) as exc:
            raise RetryableExecutionError(
                "Temporary database failure while opening session for business analytics.",
                code="transient_database_error",
            ) from exc
        except Exception as exc:
            raise PermanentExecutionError(
                "Failed to open database session for business analytics.",
                code="analytics_session_failed",
            ) from exc

        try:
            organization_is_active = db.scalar(
                select(Organization.is_active).where(
                    Organization.id == context.organization_id,
                )
            )

            if organization_is_active is None:
                raise PermanentExecutionError(
                    "Organization was not found for this execution.",
                    code="organization_not_found",
                )

            if not organization_is_active:
                raise PermanentExecutionError(
                    "Organization is inactive and cannot run business data reads.",
                    code="organization_inactive",
                )

            analytics = get_business_analytics(
                db=db,
                organization_id=context.organization_id,
                start_date=start_date,
                end_date=end_date,
            )
            analytics_data = analytics.model_dump(mode="json")
        except AutomationExecutionError:
            db.rollback()
            raise
        except (OperationalError, SQLAlchemyTimeoutError, TimeoutError) as exc:
            db.rollback()
            raise RetryableExecutionError(
                "Temporary database failure while retrieving business analytics.",
                code="transient_database_error",
            ) from exc
        except ValueError as exc:
            db.rollback()
            raise PermanentExecutionError(
                "Invalid business analytics request parameters.",
                code="invalid_analytics_request",
            ) from exc
        except Exception as exc:
            db.rollback()
            raise PermanentExecutionError(
                "Failed to retrieve business analytics.",
                code="analytics_execution_failed",
            ) from exc
        finally:
            db.close()

        return ExecutionResult(
            message=(
                "Retrieved business analytics for "
                f"{start_date.isoformat()} to {end_date.isoformat()} (UTC)."
            ),
            data={
                "period": {
                    "start_date": start_date.isoformat(),
                    "end_date": end_date.isoformat(),
                    "days": DEFAULT_ANALYTICS_WINDOW_DAYS,
                    "timezone": "UTC",
                },
                "analytics": analytics_data,
            },
            success=True,
        )


class UnimplementedReadBusinessDataExecutor(_UnimplementedActionExecutor):
    """Placeholder executor for the read_business_data action."""

    action_name: Literal["read_business_data"] = "read_business_data"


class UnimplementedSendNotificationExecutor(_UnimplementedActionExecutor):
    """Placeholder executor for the send_notification action."""

    action_name: Literal["send_notification"] = "send_notification"


@dataclass(frozen=True, slots=True)
class _ValidatedNotificationRequest:
    """Validated notification parameters prior to org-scoped recipient lookup."""

    recipient_type: Literal["organization", "member"]
    member_id: UUID | None
    subject: str
    message: str


@dataclass(frozen=True, slots=True)
class _ResolvedNotificationRecipient:
    """Authorized recipient resolved solely from organization records."""

    recipient_type: Literal["organization", "member"]
    email: str
    organization_name: str


def _parse_notification_request(
    action_config: dict[str, Any],
) -> _ValidatedNotificationRequest:
    """Strictly validate send_notification inputs without echoing raw values."""

    if not isinstance(action_config, dict):
        raise PermanentExecutionError(
            "Invalid action configuration for action 'send_notification'.",
            code="invalid_action_config",
        )

    if not all(isinstance(key, str) for key in action_config):
        raise PermanentExecutionError(
            "Invalid action configuration for action 'send_notification'.",
            code="invalid_action_config",
        )

    raw_action = action_config.get("action")
    if not isinstance(raw_action, str) or raw_action.strip() != "send_notification":
        raise PermanentExecutionError(
            "Action configuration does not match executor 'send_notification'.",
            code="action_mismatch",
        )

    unexpected_keys = set(action_config) - _ALLOWED_NOTIFICATION_CONFIG_KEYS
    if unexpected_keys:
        raise PermanentExecutionError(
            "Invalid action configuration for action 'send_notification'.",
            code="invalid_action_config",
        )

    raw_recipient_type = action_config.get("recipient_type")
    if not isinstance(raw_recipient_type, str):
        raise PermanentExecutionError(
            "A valid notification recipient type is required.",
            code="invalid_recipient",
        )

    recipient_type = raw_recipient_type.strip()
    if recipient_type not in _ALLOWED_RECIPIENT_TYPES:
        raise PermanentExecutionError(
            "A valid notification recipient type is required.",
            code="invalid_recipient",
        )

    raw_member_id = action_config.get("member_id")
    member_id: UUID | None = None
    if recipient_type == "organization":
        if "member_id" in action_config:
            raise PermanentExecutionError(
                "Organization recipient notifications cannot specify a member recipient.",
                code="invalid_recipient",
            )
    else:
        if isinstance(raw_member_id, UUID):
            member_id = raw_member_id
        elif isinstance(raw_member_id, str):
            normalized_member_id = raw_member_id.strip()
            try:
                member_id = UUID(normalized_member_id)
            except ValueError as exc:
                raise PermanentExecutionError(
                    "A valid organization member recipient is required.",
                    code="invalid_recipient",
                ) from exc
        else:
            raise PermanentExecutionError(
                "A valid organization member recipient is required.",
                code="invalid_recipient",
            )

    raw_subject = action_config.get("subject")
    if not isinstance(raw_subject, str):
        raise PermanentExecutionError(
            "A valid notification subject is required.",
            code="invalid_subject",
        )

    if any(ch in raw_subject for ch in ("\r", "\n", "\x00")):
        raise PermanentExecutionError(
            "Notification subject contains invalid control characters.",
            code="invalid_subject",
        )

    subject = raw_subject.strip()
    if not subject or len(subject) > MAX_NOTIFICATION_SUBJECT_LENGTH:
        raise PermanentExecutionError(
            f"Notification subject must be between 1 and {MAX_NOTIFICATION_SUBJECT_LENGTH} chars.",
            code="invalid_subject",
        )

    raw_message = action_config.get("message")
    if not isinstance(raw_message, str):
        raise PermanentExecutionError(
            "A valid notification message is required.",
            code="invalid_message",
        )

    if "\x00" in raw_message:
        raise PermanentExecutionError(
            "Notification message contains invalid control characters.",
            code="invalid_message",
        )

    message = raw_message.strip()
    if not message or len(message) > MAX_NOTIFICATION_MESSAGE_LENGTH:
        raise PermanentExecutionError(
            f"Notification message must be between 1 and {MAX_NOTIFICATION_MESSAGE_LENGTH} chars.",
            code="invalid_message",
        )

    return _ValidatedNotificationRequest(
        recipient_type=recipient_type,  # type: ignore[arg-type]
        member_id=member_id,
        subject=subject,
        message=message,
    )


def _validate_resolved_email(raw_email: object, *, missing_message: str) -> str:
    """Validate an organization-sourced email address for safe header usage."""

    if not isinstance(raw_email, str):
        raise PermanentExecutionError(missing_message, code="recipient_not_found")

    if any(ch in raw_email for ch in ("\r", "\n", "\x00")):
        raise PermanentExecutionError(
            "Resolved recipient email contains invalid control characters.",
            code="invalid_recipient",
        )

    email = raw_email.strip()
    if not email or "@" not in email:
        raise PermanentExecutionError(missing_message, code="recipient_not_found")

    return email


@runtime_checkable
class NotificationDeliveryService(Protocol):
    """Contract implemented by notification delivery providers."""

    def __call__(
        self,
        *,
        to_email: str,
        subject: str,
        message: str,
        organization_name: str,
        message_id: str | None = None,
    ) -> dict[str, Any] | str | None:
        """Deliver an authorized notification and return optional non-PII metadata."""
        ...


def build_notification_message_id(
    execution_id: UUID,
    *,
    from_email: str | None = None,
) -> str:
    """Build a deterministic RFC 5322 Message-ID from an execution UUID.

    Aids correlation and client deduplication, but SMTP delivery remains
    at-least-once and does not guarantee exactly-once delivery.
    """

    sender = from_email if from_email is not None else settings.SMTP_FROM_EMAIL
    raw_domain = (
        sender.rsplit("@", 1)[-1].strip().lower()
        if isinstance(sender, str) and "@" in sender
        else ""
    )
    domain = raw_domain if raw_domain and _DOMAIN_PATTERN.fullmatch(raw_domain) else "uvpilot.local"
    return f"<uvpilot-exec-{execution_id}@{domain}>"


class SmtpNotificationDeliveryService:
    """SMTP delivery adapter delegating to email_service with safe error classification.

    Note on ambiguous failures: timeouts or disconnects during SMTP transmission
    can occur after the remote server accepts the message. Retrying those
    failures improves delivery reliability but may result in duplicate emails
    (at-least-once delivery semantics).
    """

    def __call__(
        self,
        *,
        to_email: str,
        subject: str,
        message: str,
        organization_name: str,
        message_id: str | None = None,
    ) -> dict[str, str]:
        try:
            used_message_id = send_automation_notification_email(
                to_email=to_email,
                subject=subject,
                message=message,
                organization_name=organization_name,
                message_id=message_id,
            )
        except RuntimeError as exc:
            raise PermanentExecutionError(
                "Notification SMTP delivery is not configured.",
                code="notification_delivery_not_configured",
            ) from exc
        except ValueError as exc:
            raise PermanentExecutionError(
                "Notification payload failed validation.",
                code="invalid_notification_payload",
            ) from exc
        except smtplib.SMTPAuthenticationError as exc:
            raise PermanentExecutionError(
                "SMTP authentication failed while delivering notification.",
                code="smtp_auth_failed",
            ) from exc
        except ssl.SSLError as exc:
            raise PermanentExecutionError(
                "SMTP TLS/SSL error while delivering notification.",
                code="smtp_tls_error",
            ) from exc
        except smtplib.SMTPRecipientsRefused as exc:
            codes = [
                details[0]
                for details in exc.recipients.values()
                if isinstance(details, tuple) and details and isinstance(details[0], int)
            ]
            if codes and len(codes) == len(exc.recipients) and all(400 <= c < 500 for c in codes):
                raise RetryableExecutionError(
                    "Temporary SMTP refusal while delivering notification.",
                    code="smtp_transient_error",
                ) from exc
            raise PermanentExecutionError(
                "Notification recipient was refused by SMTP server.",
                code="smtp_recipient_refused",
            ) from exc
        except (
            smtplib.SMTPServerDisconnected,
            smtplib.SMTPConnectError,
            TimeoutError,
            ConnectionError,
        ) as exc:
            raise RetryableExecutionError(
                "Temporary network or SMTP failure while delivering notification.",
                code="smtp_transient_error",
            ) from exc
        except smtplib.SMTPResponseException as exc:
            if isinstance(exc.smtp_code, int) and 400 <= exc.smtp_code < 500:
                raise RetryableExecutionError(
                    "Temporary SMTP response error while delivering notification.",
                    code="smtp_transient_error",
                ) from exc
            raise PermanentExecutionError(
                "SMTP server permanently rejected the notification.",
                code="smtp_permanent_error",
            ) from exc
        except Exception as exc:
            raise PermanentExecutionError(
                "Failed to deliver notification.",
                code="notification_delivery_failed",
            ) from exc

        return {
            "provider": "smtp",
            "message_id": used_message_id,
        }


class SendNotificationExecutor:
    """Executor enforcing org-scoped recipient authorization before delivery."""

    action_name: Literal["send_notification"] = "send_notification"

    def __init__(
        self,
        session_factory: Callable[[], Session] | None = None,
        *,
        delivery_service: NotificationDeliveryService | Callable[..., Any] | None = None,
    ) -> None:
        if session_factory is not None and not callable(session_factory):
            raise TypeError("session_factory must be callable.")

        if delivery_service is not None and not callable(delivery_service):
            raise TypeError("delivery_service must be callable.")

        self._session_factory = session_factory
        self._delivery_service = delivery_service

    def _resolve_recipient(
        self,
        db: Session,
        organization_id: UUID,
        request: _ValidatedNotificationRequest,
    ) -> _ResolvedNotificationRecipient:
        organization = db.execute(
            select(
                Organization.name,
                Organization.email,
                Organization.is_active,
            ).where(Organization.id == organization_id)
        ).first()

        if organization is None:
            raise PermanentExecutionError(
                "Organization was not found for this execution.",
                code="organization_not_found",
            )

        organization_name, organization_email, organization_is_active = organization
        if not organization_is_active:
            raise PermanentExecutionError(
                "Organization is inactive and cannot send notifications.",
                code="organization_inactive",
            )

        if request.recipient_type == "organization":
            resolved_email = _validate_resolved_email(
                organization_email,
                missing_message="Organization email is not configured for notifications.",
            )
            return _ResolvedNotificationRecipient(
                recipient_type="organization",
                email=resolved_email,
                organization_name=organization_name,
            )

        rows = db.execute(
            select(
                User.email,
                User.is_active,
                User.is_email_verified,
                OrganizationMembership.is_active,
            )
            .join(User, User.id == OrganizationMembership.user_id)
            .where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.id == request.member_id,
            )
        ).all()

        if not rows:
            raise PermanentExecutionError(
                "Notification recipient was not found in this organization.",
                code="recipient_not_found",
            )

        if len(rows) > 1:
            raise PermanentExecutionError(
                "Notification recipient resolution was ambiguous.",
                code="recipient_ambiguous",
            )

        member_email, user_is_active, user_is_email_verified, membership_is_active = rows[0]
        if not membership_is_active or not user_is_active:
            raise PermanentExecutionError(
                "Notification recipient is inactive.",
                code="recipient_inactive",
            )

        if not user_is_email_verified:
            raise PermanentExecutionError(
                "Notification recipient email is not verified.",
                code="recipient_unverified",
            )

        resolved_email = _validate_resolved_email(
            member_email,
            missing_message="Notification recipient email is not available.",
        )
        return _ResolvedNotificationRecipient(
            recipient_type="member",
            email=resolved_email,
            organization_name=organization_name,
        )

    def execute(
        self,
        context: ExecutionContext,
        action_config: dict[str, Any],
    ) -> ExecutionResult:
        if not isinstance(context, ExecutionContext):
            raise PermanentExecutionError(
                "A valid execution context is required.",
                code="invalid_execution_context",
            )

        request = _parse_notification_request(action_config)

        if self._session_factory is None:
            raise PermanentExecutionError(
                "Database session factory is not configured for action 'send_notification'.",
                code="missing_dependency",
            )

        try:
            db = self._session_factory()
        except (OperationalError, SQLAlchemyTimeoutError, TimeoutError) as exc:
            raise RetryableExecutionError(
                "Temporary database failure while opening session for notification.",
                code="transient_database_error",
            ) from exc
        except Exception as exc:
            raise PermanentExecutionError(
                "Failed to open database session for notification.",
                code="notification_session_failed",
            ) from exc

        try:
            resolved = self._resolve_recipient(
                db=db,
                organization_id=context.organization_id,
                request=request,
            )
        except AutomationExecutionError:
            db.rollback()
            raise
        except (OperationalError, SQLAlchemyTimeoutError, TimeoutError) as exc:
            db.rollback()
            raise RetryableExecutionError(
                "Temporary database failure while resolving notification recipient.",
                code="transient_database_error",
            ) from exc
        except Exception as exc:
            db.rollback()
            raise PermanentExecutionError(
                "Failed to prepare notification execution.",
                code="notification_execution_failed",
            ) from exc
        finally:
            db.close()

        if self._delivery_service is None:
            raise PermanentExecutionError(
                "Notification delivery is not configured.",
                code="notification_delivery_not_configured",
            )

        message_id = build_notification_message_id(context.execution_id)

        try:
            delivery_meta = self._delivery_service(
                to_email=resolved.email,
                subject=request.subject,
                message=request.message,
                organization_name=resolved.organization_name,
                message_id=message_id,
            )
        except AutomationExecutionError:
            raise
        except Exception as exc:
            raise PermanentExecutionError(
                "Failed to deliver notification.",
                code="notification_delivery_failed",
            ) from exc

        result_data: dict[str, Any] = {
            "recipient_type": resolved.recipient_type,
            "message_id": message_id,
        }
        if isinstance(delivery_meta, dict):
            provider = delivery_meta.get("provider")
            if isinstance(provider, str) and provider.strip():
                result_data["provider"] = provider.strip()
            returned_message_id = delivery_meta.get("message_id")
            if isinstance(returned_message_id, str) and returned_message_id.strip():
                result_data["message_id"] = returned_message_id.strip()
        elif isinstance(delivery_meta, str) and delivery_meta.strip():
            result_data["message_id"] = delivery_meta.strip()

        return ExecutionResult(
            message=f"Notification sent to authorized {resolved.recipient_type} recipient.",
            data=result_data,
            success=True,
        )


_ALLOWED_LEAD_PRIORITIES = frozenset({"hot", "warm", "cold"})


def _normalize_structured_lead_field(value: str | None, max_length: int) -> str | None:
    """Normalize a bounded structured text field without newlines or extra whitespace."""

    if not isinstance(value, str):
        return None
    normalized = " ".join(value.split())
    if not normalized:
        return None
    return normalized[:max_length]


def _invoke_default_lead_qualification_graph(state: dict[str, Any]) -> Any:
    """Invoke the existing compiled LangGraph lead qualification workflow."""

    from app.graph.lead_qualification_graph import build_lead_qualification_graph

    graph = build_lead_qualification_graph()
    return graph.invoke(state)


class QualifyLeadAiExecutor:
    """Advisory, read-only executor invoking the existing Lead Qualification LangGraph.

    Guarantees:
    - Strictly organization-scoped workflow and lead checks.
    - Excludes direct PII fields and free-text lead.notes (no reliable PII
      sanitization mechanism exists).
    - Closes DB session before calling Redis quotas or Gemini.
    - Enforces AI quota once per execution (graph node does not enforce quota).
    - Fails permanently on exhausted quota to avoid automatic retry storms
      inside the same quota window, while keeping Redis outages retryable and
      fail-closed.
    - Never caches lead data or mutates business records/notifications.
    """

    action_name: Literal["qualify_lead_ai"] = "qualify_lead_ai"

    def __init__(
        self,
        session_factory: Callable[[], Session] | None = None,
        *,
        graph_runner: Callable[[dict[str, Any]], Any] | None = None,
    ) -> None:
        if session_factory is not None and not callable(session_factory):
            raise TypeError("session_factory must be callable.")
        if graph_runner is not None and not callable(graph_runner):
            raise TypeError("graph_runner must be callable.")

        self._session_factory = session_factory
        self._graph_runner = graph_runner or _invoke_default_lead_qualification_graph

    def _load_structured_lead_context(
        self,
        db: Session,
        *,
        context: ExecutionContext,
        lead_id: UUID,
    ) -> str:
        organization = db.execute(
            select(Organization.is_active).where(Organization.id == context.organization_id)
        ).first()
        if organization is None:
            raise PermanentExecutionError(
                "Organization was not found for this execution.",
                code="organization_not_found",
            )
        if not organization[0]:
            raise PermanentExecutionError(
                "Organization is inactive and cannot run lead qualification.",
                code="organization_inactive",
            )

        workflow_exists = db.scalar(
            select(AutomationWorkflow.id).where(
                AutomationWorkflow.id == context.workflow_id,
                AutomationWorkflow.organization_id == context.organization_id,
            )
        )
        if workflow_exists is None:
            raise PermanentExecutionError(
                "Workflow was not found in this organization.",
                code="workflow_not_found",
            )

        lead = db.scalar(
            select(Lead).where(
                Lead.id == lead_id,
                Lead.organization_id == context.organization_id,
            )
        )
        if lead is None:
            raise PermanentExecutionError(
                "Lead was not found in this organization.",
                code="lead_not_found",
            )

        parts = [f"Lead status: {lead.status}"]
        normalized_source = _normalize_structured_lead_field(lead.source, 100)
        if normalized_source is not None:
            parts.append(f"Source: {normalized_source}")
        normalized_company = _normalize_structured_lead_field(lead.company, 150)
        if normalized_company is not None:
            parts.append(f"Company: {normalized_company}")

        # Free-text lead.notes is intentionally excluded because no reliable
        # PII sanitization mechanism exists in this repository.
        if len(parts) < 2:
            raise PermanentExecutionError(
                "Lead does not contain enough structured qualification context.",
                code="insufficient_lead_context",
            )

        enquiry_text = "\n".join(parts).strip()
        if len(enquiry_text) < 10:
            raise PermanentExecutionError(
                "Lead does not contain enough structured qualification context.",
                code="insufficient_lead_context",
            )

        return enquiry_text

    def _validate_graph_output(self, raw_result: Any) -> dict[str, Any]:
        if not isinstance(raw_result, dict) or not raw_result:
            raise PermanentExecutionError(
                "Lead qualification graph returned an empty or invalid result.",
                code="invalid_graph_output",
            )

        priority = raw_result.get("priority")
        reasoning = raw_result.get("reasoning")
        confidence = raw_result.get("confidence")
        recommendation = raw_result.get("recommendation")

        if priority not in _ALLOWED_LEAD_PRIORITIES:
            raise PermanentExecutionError(
                "Lead qualification graph returned an invalid priority.",
                code="invalid_graph_output",
            )

        if not isinstance(reasoning, str) or not (10 <= len(reasoning.strip()) <= 1000):
            raise PermanentExecutionError(
                "Lead qualification graph returned invalid reasoning.",
                code="invalid_graph_output",
            )

        if (
            isinstance(confidence, bool)
            or not isinstance(confidence, (int, float))
            or not math.isfinite(float(confidence))
            or not (0.0 <= float(confidence) <= 1.0)
        ):
            raise PermanentExecutionError(
                "Lead qualification graph returned an invalid confidence score.",
                code="invalid_graph_output",
            )

        if not isinstance(recommendation, str) or not (1 <= len(recommendation.strip()) <= 500):
            raise PermanentExecutionError(
                "Lead qualification graph returned an invalid recommendation.",
                code="invalid_graph_output",
            )

        return {
            "priority": priority,
            "reasoning": reasoning.strip(),
            "confidence": float(confidence),
            "recommendation": recommendation.strip(),
        }

    def execute(
        self,
        context: ExecutionContext,
        action_config: dict[str, Any],
    ) -> ExecutionResult:
        validated_config = _validate_executor_invocation(
            context,
            action_config,
            self.action_name,
        )

        lead_id = UUID(validated_config["lead_id"])

        if self._session_factory is None:
            raise PermanentExecutionError(
                "Database session factory is not configured for action 'qualify_lead_ai'.",
                code="missing_dependency",
            )

        try:
            db = self._session_factory()
        except (OperationalError, SQLAlchemyTimeoutError, TimeoutError) as exc:
            raise RetryableExecutionError(
                "Temporary database failure while opening session for lead qualification.",
                code="transient_database_error",
            ) from exc
        except Exception as exc:
            raise PermanentExecutionError(
                "Failed to open database session for lead qualification.",
                code="lead_qualification_session_failed",
            ) from exc

        try:
            enquiry_text = self._load_structured_lead_context(
                db,
                context=context,
                lead_id=lead_id,
            )
        except AutomationExecutionError:
            db.rollback()
            raise
        except (OperationalError, SQLAlchemyTimeoutError, TimeoutError) as exc:
            db.rollback()
            raise RetryableExecutionError(
                "Temporary database failure while loading lead qualification context.",
                code="transient_database_error",
            ) from exc
        except Exception as exc:
            db.rollback()
            raise PermanentExecutionError(
                "Failed to prepare lead qualification context.",
                code="lead_qualification_failed",
            ) from exc
        finally:
            db.close()

        # Single-point AI quota enforcement (the graph node does not enforce quota).
        # Quota exhaustion is classified as permanent so the runner does not retry
        # repeatedly inside the same exhausted window (e.g., org_daily resets at UTC
        # midnight, while runner backoff ignores retry_after_seconds). Admins can
        # manually retry after the quota window resets.
        try:
            enforce_ai_quota(
                organization_id=context.organization_id,
                user_id=context.requested_by,
            )
        except AIQuotaExceededError as exc:
            raise PermanentExecutionError(
                "AI qualification quota exceeded. Retry manually after the quota window resets.",
                code="ai_quota_exceeded",
            ) from exc
        except AIQuotaUnavailableError as exc:
            raise RetryableExecutionError(
                "AI quota service is temporarily unavailable.",
                code="ai_quota_unavailable",
            ) from exc

        initial_state: dict[str, Any] = {
            "enquiry": enquiry_text,
            "priority": None,
            "reasoning": None,
            "confidence": None,
            "recommendation": None,
        }

        try:
            raw_result = self._graph_runner(initial_state)
        except AutomationExecutionError:
            raise
        except Exception as exc:
            classified = classify_ai_provider_error(exc)
            if classified is not None:
                if isinstance(
                    classified,
                    (
                        AIProviderRateLimitError,
                        AIProviderTimeoutError,
                        AIProviderUnavailableError,
                    ),
                ):
                    raise RetryableExecutionError(
                        classified.public_message,
                        code=classified.code,
                    ) from exc
                raise PermanentExecutionError(
                    classified.public_message,
                    code=classified.code,
                ) from exc
            raise PermanentExecutionError(
                "Lead qualification execution failed.",
                code="lead_qualification_failed",
            ) from exc

        record_generation_success(organization_id=context.organization_id)
        validated_output = self._validate_graph_output(raw_result)

        return ExecutionResult(
            message="Lead qualification analysis completed (advisory only).",
            data={
                "lead_id": str(lead_id),
                "advisory_only": True,
                **validated_output,
            },
            success=True,
        )


class ActionExecutorRegistry:
    """Deterministic registry mapping action names to executor instances."""

    def __init__(self) -> None:
        self._executors: dict[str, ActionExecutor] = {}

    def register(self, executor: ActionExecutor) -> None:
        """Register an executor under its declared action name."""

        if not isinstance(executor, ActionExecutor):
            raise TypeError("Executor must implement the ActionExecutor contract.")

        if not callable(getattr(executor, "execute", None)):
            raise TypeError("Executor execute attribute must be callable.")

        raw_name = executor.action_name
        if not isinstance(raw_name, str):
            raise TypeError("Executor action_name must be a string.")

        action_name = raw_name.strip()
        if not action_name or action_name != raw_name:
            raise ValueError("Executor action_name must be a non-empty trimmed string.")

        if len(action_name) > MAX_ACTION_NAME_LENGTH:
            raise ValueError(f"Executor action_name cannot exceed {MAX_ACTION_NAME_LENGTH} chars.")

        if action_name in self._executors:
            raise ValueError(f"Executor already registered for action: {action_name}")

        self._executors[action_name] = executor

    def get(self, action_name: str) -> ActionExecutor:
        """Retrieve a registered executor or raise a permanent execution error."""

        if not isinstance(action_name, str):
            raise PermanentExecutionError(
                "A valid automation action name is required.",
                code="invalid_action_name",
            )

        normalized_name = action_name.strip()
        if not normalized_name or len(normalized_name) > MAX_ACTION_NAME_LENGTH:
            raise PermanentExecutionError(
                "A valid automation action name is required.",
                code="invalid_action_name",
            )

        executor = self._executors.get(normalized_name)
        if executor is None:
            raise PermanentExecutionError(
                f"Unsupported or unregistered automation action: {normalized_name}",
                code="unsupported_action",
            )

        return executor

    def list_actions(self) -> tuple[str, ...]:
        """Return registered action names in deterministic sorted order."""

        return tuple(sorted(self._executors))

    def __contains__(self, action_name: object) -> bool:
        return isinstance(action_name, str) and action_name.strip() in self._executors


def build_default_executor_registry(
    *,
    session_factory: Callable[[], Session] | None = None,
    notification_delivery_service: NotificationDeliveryService | Callable[..., Any] | None = None,
    lead_qualification_graph_runner: Callable[[dict[str, Any]], Any] | None = None,
) -> ActionExecutorRegistry:
    """Build a fresh registry with concrete action executors.

    Notification delivery uses SMTP only when explicitly enabled via
    ``settings.AUTOMATION_NOTIFICATIONS_ENABLED`` (defaults to ``False``)
    or when a caller explicitly injects ``notification_delivery_service``.
    """

    resolved_delivery: NotificationDeliveryService | Callable[..., Any] | None
    if notification_delivery_service is not None:
        resolved_delivery = notification_delivery_service
    elif settings.AUTOMATION_NOTIFICATIONS_ENABLED:
        resolved_delivery = SmtpNotificationDeliveryService()
    else:
        resolved_delivery = None

    registry = ActionExecutorRegistry()
    registry.register(ReadBusinessDataExecutor(session_factory=session_factory))
    registry.register(
        SendNotificationExecutor(
            session_factory=session_factory,
            delivery_service=resolved_delivery,
        )
    )
    registry.register(
        QualifyLeadAiExecutor(
            session_factory=session_factory,
            graph_runner=lead_qualification_graph_runner,
        )
    )

    expected_actions = tuple(sorted(ACTION_CONFIG_SCHEMAS))
    if registry.list_actions() != expected_actions:
        raise RuntimeError(
            "Default executor registry does not match supported action configuration schemas."
        )

    return registry
