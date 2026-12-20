from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.team import (
    TeamMemberProfileUpdate,
    TeamMemberRoleUpdate,
)


def list_team_members(
    db: Session,
    organization_id: UUID,
) -> tuple[list[tuple[OrganizationMembership, str]], int]:
    """List organization members with their email addresses."""

    statement = (
        select(OrganizationMembership, User.email)
        .join(User, User.id == OrganizationMembership.user_id)
        .where(OrganizationMembership.organization_id == organization_id)
        .order_by(OrganizationMembership.created_at.desc())
    )

    results = db.execute(statement).all()
    return list(results), len(results)


def get_team_member(
    db: Session,
    organization_id: UUID,
    member_id: UUID,
) -> tuple[OrganizationMembership, str] | None:
    """Retrieve a member belonging to the specified organization."""

    statement = (
        select(OrganizationMembership, User.email)
        .join(User, User.id == OrganizationMembership.user_id)
        .where(
            OrganizationMembership.id == member_id,
            OrganizationMembership.organization_id == organization_id,
        )
    )

    return db.execute(statement).first()


def update_member_profile(
    db: Session,
    membership: OrganizationMembership,
    update_data: TeamMemberProfileUpdate,
) -> OrganizationMembership:
    """Update organization-specific employee profile details."""

    changes = update_data.model_dump(exclude_unset=True)

    for field, value in changes.items():
        setattr(membership, field, value)

    try:
        db.commit()
        db.refresh(membership)
    except Exception:
        db.rollback()
        raise

    return membership


def update_member_role(
    db: Session,
    membership: OrganizationMembership,
    update_data: TeamMemberRoleUpdate,
) -> OrganizationMembership:
    """Update a non-owner membership role."""

    if membership.role == "owner":
        raise ValueError("Owner role cannot be changed.")

    membership.role = update_data.role

    try:
        db.commit()
        db.refresh(membership)
    except Exception:
        db.rollback()
        raise

    return membership


def update_member_status(
    db: Session,
    membership: OrganizationMembership,
    is_active: bool,
) -> OrganizationMembership:
    """Activate or deactivate a non-owner membership."""

    if membership.role == "owner":
        raise ValueError("Owner membership cannot be deactivated.")

    if membership.is_active == is_active:
        raise ValueError("Member is already in the requested active status.")

    membership.is_active = is_active

    try:
        db.commit()
        db.refresh(membership)
    except Exception:
        db.rollback()
        raise

    return membership
