from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_organization_membership
from app.core.database import get_db
from app.models.organization_membership import OrganizationMembership
from app.schemas.team import (
    TeamMemberListResponse,
    TeamMemberProfileUpdate,
    TeamMemberResponse,
    TeamMemberRoleUpdate,
)
from app.services import team_service

router = APIRouter(
    prefix="/organizations/{organization_id}/members",
    tags=["Team Management"],
)


def _check_organization(
    organization_id: UUID,
    membership: OrganizationMembership,
) -> None:
    if membership.organization_id != organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )


def _get_managed_member(
    db: Session,
    organization_id: UUID,
    member_id: UUID,
    current_membership: OrganizationMembership,
) -> OrganizationMembership:
    result = team_service.get_team_member(
        db,
        organization_id,
        member_id,
    )

    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Team member not found.",
        )

    target, _ = result

    if target.role == "owner":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Owner membership cannot be modified.",
        )

    if current_membership.role == "admin" and target.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrators cannot manage other administrators.",
        )

    return target


def _member_response(
    membership: OrganizationMembership,
    email: str,
) -> TeamMemberResponse:
    return TeamMemberResponse(
        id=membership.id,
        user_id=membership.user_id,
        email=email,
        role=membership.role,
        is_active=membership.is_active,
        job_title=membership.job_title,
        department=membership.department,
        phone=membership.phone,
        employment_type=membership.employment_type,
        created_at=membership.created_at,
        updated_at=membership.updated_at,
    )


@router.get("", response_model=TeamMemberListResponse)
def list_team_members(
    organization_id: UUID,
    current_membership: Annotated[
        OrganizationMembership,
        Depends(get_current_organization_membership),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    """List all members of the selected organization."""

    _check_organization(organization_id, current_membership)

    results, total = team_service.list_team_members(
        db,
        organization_id,
    )

    return TeamMemberListResponse(
        members=[_member_response(membership, email) for membership, email in results],
        total=total,
    )


@router.get("/{member_id}", response_model=TeamMemberResponse)
def get_team_member(
    organization_id: UUID,
    member_id: UUID,
    current_membership: Annotated[
        OrganizationMembership,
        Depends(get_current_organization_membership),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    """Retrieve a team member."""

    _check_organization(organization_id, current_membership)

    result = team_service.get_team_member(
        db,
        organization_id,
        member_id,
    )

    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Team member not found.",
        )

    membership, email = result
    return _member_response(membership, email)


@router.patch(
    "/{member_id}/profile",
    response_model=TeamMemberResponse,
)
def update_team_member_profile(
    organization_id: UUID,
    member_id: UUID,
    update_data: TeamMemberProfileUpdate,
    current_membership: Annotated[
        OrganizationMembership,
        Depends(get_current_organization_membership),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    """Update a team member's employee profile."""

    _check_organization(organization_id, current_membership)

    if current_membership.role not in {"owner", "admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to update team profiles.",
        )

    target = _get_managed_member(
        db,
        organization_id,
        member_id,
        current_membership,
    )

    try:
        team_service.update_member_profile(db, target, update_data)
    except IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to update team member profile.",
        ) from exc

    result = team_service.get_team_member(db, organization_id, member_id)
    membership, email = result

    return _member_response(membership, email)


@router.patch(
    "/{member_id}/role",
    response_model=TeamMemberResponse,
)
def update_team_member_role(
    organization_id: UUID,
    member_id: UUID,
    update_data: TeamMemberRoleUpdate,
    current_membership: Annotated[
        OrganizationMembership,
        Depends(get_current_organization_membership),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    """Change a team member's organization role."""

    _check_organization(organization_id, current_membership)

    if current_membership.role not in {"owner", "admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to change team roles.",
        )

    if current_membership.role == "admin" and update_data.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrators cannot assign the admin role.",
        )

    target = _get_managed_member(
        db,
        organization_id,
        member_id,
        current_membership,
    )

    try:
        team_service.update_member_role(db, target, update_data)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    result = team_service.get_team_member(db, organization_id, member_id)
    membership, email = result

    return _member_response(membership, email)


@router.patch(
    "/{member_id}/status",
    response_model=TeamMemberResponse,
)
def update_team_member_status(
    organization_id: UUID,
    member_id: UUID,
    is_active: bool,
    current_membership: Annotated[
        OrganizationMembership,
        Depends(get_current_organization_membership),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    """Activate or deactivate a team member."""

    _check_organization(organization_id, current_membership)

    if current_membership.role not in {"owner", "admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to change member status.",
        )

    target = _get_managed_member(
        db,
        organization_id,
        member_id,
        current_membership,
    )

    if target.user_id == current_membership.user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot change your own membership status.",
        )

    try:
        team_service.update_member_status(db, target, is_active)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    result = team_service.get_team_member(db, organization_id, member_id)
    membership, email = result

    return _member_response(membership, email)
