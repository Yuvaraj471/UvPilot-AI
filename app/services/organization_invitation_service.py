import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.organization import Organization
from app.models.organization_invitation import OrganizationInvitation
from app.models.organization_membership import OrganizationMembership
from app.models.user import User

ALLOWED_INVITATION_ROLES = {"admin", "manager", "staff"}


def _is_postgresql(db: Session) -> bool:
    try:
        bind = db.get_bind()
    except Exception:
        return False
    return bind is not None and bind.dialect.name == "postgresql"


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _generate_invitation_token() -> tuple[str, str]:
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    return raw_token, token_hash


def create_invitation(
    db: Session,
    organization_id: UUID,
    invited_by_user_id: UUID,
    email: str,
    role: str,
) -> tuple[OrganizationInvitation, str]:
    """Create an invitation and return it with its raw one-time token."""

    normalized_email = email.strip().lower()

    if role not in ALLOWED_INVITATION_ROLES:
        raise ValueError("Invalid invitation role.")

    existing_user = db.scalar(select(User).where(func.lower(User.email) == normalized_email))

    if existing_user:
        existing_membership = db.scalar(
            select(OrganizationMembership).where(
                OrganizationMembership.user_id == existing_user.id,
                OrganizationMembership.organization_id == organization_id,
            )
        )

        if existing_membership and existing_membership.is_active:
            raise ValueError("This user is already an active organization member.")

    now = datetime.now(UTC)

    pending_invitation = db.scalar(
        select(OrganizationInvitation).where(
            OrganizationInvitation.organization_id == organization_id,
            func.lower(OrganizationInvitation.email) == normalized_email,
            OrganizationInvitation.accepted_at.is_(None),
            OrganizationInvitation.revoked_at.is_(None),
            OrganizationInvitation.expires_at > now,
        )
    )

    if pending_invitation:
        raise ValueError("A pending invitation already exists for this email.")

    raw_token, token_hash = _generate_invitation_token()

    invitation = OrganizationInvitation(
        organization_id=organization_id,
        invited_by_user_id=invited_by_user_id,
        email=normalized_email,
        role=role,
        token_hash=token_hash,
        expires_at=now + timedelta(hours=settings.INVITATION_EXPIRE_HOURS),
    )

    db.add(invitation)
    db.flush()

    return invitation, raw_token


def list_pending_invitations(
    db: Session,
    organization_id: UUID,
    *,
    now: datetime | None = None,
) -> tuple[list[OrganizationInvitation], int]:
    """List active, unexpired, unrevoked invitations for an organization."""

    current = _ensure_utc(now or datetime.now(UTC))
    stmt = (
        select(OrganizationInvitation)
        .where(
            OrganizationInvitation.organization_id == organization_id,
            OrganizationInvitation.accepted_at.is_(None),
            OrganizationInvitation.revoked_at.is_(None),
            OrganizationInvitation.expires_at > current,
        )
        .order_by(
            OrganizationInvitation.created_at.desc(),
            OrganizationInvitation.id.desc(),
        )
    )
    items = list(db.scalars(stmt).all())
    return items, len(items)


def prepare_resend_invitation(
    db: Session,
    organization_id: UUID,
    invitation_id: UUID,
    *,
    actor_role: str,
    now: datetime | None = None,
) -> tuple[OrganizationInvitation, str, str, datetime]:
    """Rotate token and extend expiry for a pending invitation.

    Returns ``(invitation, raw_token, previous_token_hash, previous_expires_at)``
    so the caller can restore the prior token if SMTP delivery fails.
    """

    current = _ensure_utc(now or datetime.now(UTC))
    stmt = select(OrganizationInvitation).where(
        OrganizationInvitation.id == invitation_id,
        OrganizationInvitation.organization_id == organization_id,
    )
    if _is_postgresql(db):
        stmt = stmt.with_for_update()

    invitation = db.scalar(stmt)
    if invitation is None:
        raise LookupError("Invitation not found.")

    if actor_role == "admin" and invitation.role == "admin":
        raise PermissionError("Administrators cannot manage administrator invitations.")

    expires_at = _ensure_utc(invitation.expires_at)
    if (
        invitation.accepted_at is not None
        or invitation.revoked_at is not None
        or expires_at <= current
    ):
        raise ValueError("Only active pending invitations can be resent.")

    previous_token_hash = invitation.token_hash
    previous_expires_at = invitation.expires_at
    raw_token, new_token_hash = _generate_invitation_token()

    invitation.token_hash = new_token_hash
    invitation.expires_at = current + timedelta(hours=settings.INVITATION_EXPIRE_HOURS)
    db.flush()

    return invitation, raw_token, previous_token_hash, previous_expires_at


def restore_invitation_token(
    db: Session,
    *,
    invitation_id: UUID,
    organization_id: UUID,
    expected_token_hash: str,
    previous_token_hash: str,
    previous_expires_at: datetime,
) -> bool:
    """Conditionally restore an invitation's prior token hash and expiry after SMTP failure.

    Returns ``True`` only when the row is still unaccepted, unrevoked, and holds
    ``expected_token_hash`` (so concurrent resends, revocations, or acceptances
    are never overwritten).
    """

    stmt = select(OrganizationInvitation).where(
        OrganizationInvitation.id == invitation_id,
        OrganizationInvitation.organization_id == organization_id,
    )
    if _is_postgresql(db):
        stmt = stmt.with_for_update()

    invitation = db.scalar(stmt)
    if (
        invitation is None
        or invitation.accepted_at is not None
        or invitation.revoked_at is not None
        or invitation.token_hash != expected_token_hash
    ):
        return False

    invitation.token_hash = previous_token_hash
    invitation.expires_at = previous_expires_at
    db.flush()
    return True


def revoke_invitation(
    db: Session,
    organization_id: UUID,
    invitation_id: UUID,
    *,
    actor_role: str,
    now: datetime | None = None,
) -> OrganizationInvitation:
    """Revoke a pending organization invitation atomically."""

    current = _ensure_utc(now or datetime.now(UTC))
    stmt = select(OrganizationInvitation).where(
        OrganizationInvitation.id == invitation_id,
        OrganizationInvitation.organization_id == organization_id,
    )
    if _is_postgresql(db):
        stmt = stmt.with_for_update()

    invitation = db.scalar(stmt)
    if invitation is None:
        raise LookupError("Invitation not found.")

    if actor_role == "admin" and invitation.role == "admin":
        raise PermissionError("Administrators cannot manage administrator invitations.")

    if invitation.accepted_at is not None:
        raise ValueError("Accepted invitations cannot be revoked.")

    if invitation.revoked_at is not None:
        raise ValueError("This invitation has already been revoked.")

    invitation.revoked_at = current
    db.flush()

    return invitation


def accept_invitation(
    db: Session,
    raw_token: str,
    current_user: User,
) -> OrganizationMembership:
    """Accept an invitation for the authenticated, verified recipient."""

    if not current_user.is_active:
        raise ValueError("Your account is inactive.")

    if not current_user.is_email_verified:
        raise ValueError("Verify your email address before accepting an invitation.")

    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

    invitation = db.scalar(
        select(OrganizationInvitation)
        .where(OrganizationInvitation.token_hash == token_hash)
        .with_for_update()
    )

    if invitation is None:
        raise ValueError("Invalid or expired invitation.")

    now = datetime.now(UTC)
    expires_at = invitation.expires_at

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)

    if invitation.accepted_at is not None or invitation.revoked_at is not None or expires_at <= now:
        raise ValueError("Invalid or expired invitation.")

    organization = db.scalar(
        select(Organization).where(
            Organization.id == invitation.organization_id,
            Organization.is_active.is_(True),
        )
    )

    if organization is None:
        raise ValueError("This organization is no longer active.")

    if current_user.email.strip().lower() != invitation.email.lower():
        raise ValueError("This invitation belongs to a different email address.")

    existing_membership = db.scalar(
        select(OrganizationMembership)
        .where(
            OrganizationMembership.user_id == current_user.id,
            OrganizationMembership.organization_id == invitation.organization_id,
        )
        .with_for_update()
    )

    if existing_membership:
        if existing_membership.role == "owner":
            raise ValueError("An owner membership cannot be changed through an invitation.")

        if existing_membership.is_active:
            raise ValueError("You are already an active member of this organization.")

        existing_membership.role = invitation.role
        existing_membership.is_active = True
        membership = existing_membership

    else:
        membership = OrganizationMembership(
            user_id=current_user.id,
            organization_id=invitation.organization_id,
            role=invitation.role,
            is_active=True,
        )
        db.add(membership)

    invitation.accepted_at = now

    db.flush()

    return membership
