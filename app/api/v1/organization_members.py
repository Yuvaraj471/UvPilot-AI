from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.api.v1.auth import get_current_user
from app.core.database import get_db
from app.core.rate_limit import rate_limit_user
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.organization_invitation import (
    OrganizationInvitationAcceptRequest,
    OrganizationInvitationCreate,
    OrganizationInvitationListResponse,
    OrganizationInvitationResponse,
    OrganizationMemberResponse,
)
from app.services import organization_invitation_service
from app.services.email_service import send_organization_invitation_email

router = APIRouter(
    prefix="/organizations/{organization_id}/members",
    tags=["Organization Members"],
)

invitation_acceptance_router = APIRouter(
    prefix="/organizations/invitations",
    tags=["Organization Invitations"],
)


@router.get(
    "/invitations",
    response_model=OrganizationInvitationListResponse,
    status_code=status.HTTP_200_OK,
)
def list_organization_invitations(
    organization_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin")),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    """List active pending invitations for an organization."""

    if membership.organization_id != organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )

    organization = db.get(Organization, organization_id)
    if organization is None or not organization.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )

    items, total = organization_invitation_service.list_pending_invitations(
        db=db,
        organization_id=organization_id,
    )
    return OrganizationInvitationListResponse(items=items, total=total)


@router.post(
    "/invitations/{invitation_id}/resend",
    response_model=OrganizationInvitationResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit_user("invitations"))],
)
def resend_organization_invitation(
    organization_id: UUID,
    invitation_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin")),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    """Rotate token, refresh expiry, and resend a pending organization invitation."""

    if membership.organization_id != organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )

    organization = db.get(Organization, organization_id)
    if organization is None or not organization.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )

    try:
        (
            invitation,
            raw_token,
            previous_token_hash,
            previous_expires_at,
        ) = organization_invitation_service.prepare_resend_invitation(
            db=db,
            organization_id=organization_id,
            invitation_id=invitation_id,
            actor_role=membership.role,
        )
        expected_token_hash = invitation.token_hash
        db.commit()
        db.refresh(invitation)
    except LookupError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except PermissionError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to resend the invitation.",
        ) from exc

    try:
        send_organization_invitation_email(
            to_email=invitation.email,
            token=raw_token,
            organization_name=organization.name,
            role=invitation.role,
        )
    except Exception as exc:
        restored = False
        try:
            restored = organization_invitation_service.restore_invitation_token(
                db=db,
                invitation_id=invitation.id,
                organization_id=organization_id,
                expected_token_hash=expected_token_hash,
                previous_token_hash=previous_token_hash,
                previous_expires_at=previous_expires_at,
            )
            if restored:
                db.commit()
            else:
                db.rollback()
        except Exception:
            restored = False
            db.rollback()

        detail = (
            "Unable to resend the invitation email. The previous invitation link remains active."
            if restored
            else "Unable to resend the invitation email."
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=detail,
        ) from exc

    return invitation


@router.post(
    "/invitations/{invitation_id}/revoke",
    response_model=OrganizationInvitationResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit_user("invitations"))],
)
def revoke_organization_invitation(
    organization_id: UUID,
    invitation_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin")),
    ],
    db: Annotated[Session, Depends(get_db)],
):
    """Revoke a pending organization invitation."""

    if membership.organization_id != organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )

    organization = db.get(Organization, organization_id)
    if organization is None or not organization.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )

    try:
        invitation = organization_invitation_service.revoke_invitation(
            db=db,
            organization_id=organization_id,
            invitation_id=invitation_id,
            actor_role=membership.role,
        )
        db.commit()
        db.refresh(invitation)
        return invitation
    except LookupError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except PermissionError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to revoke the invitation.",
        ) from exc


@router.post(
    "/invitations",
    response_model=OrganizationInvitationResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_user("invitations"))],
)
def invite_organization_member(
    organization_id: UUID,
    invitation_data: OrganizationInvitationCreate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    """Invite a new member to an organization."""

    if membership.organization_id != organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )

    if membership.role == "admin" and invitation_data.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrators cannot invite other administrators.",
        )

    organization = db.get(Organization, organization_id)

    if organization is None or not organization.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found.",
        )

    try:
        invitation, raw_token = organization_invitation_service.create_invitation(
            db=db,
            organization_id=organization_id,
            invited_by_user_id=current_user.id,
            email=invitation_data.email,
            role=invitation_data.role,
        )

        db.commit()
        db.refresh(invitation)

    except ValueError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to create this invitation.",
        ) from exc

    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to create the invitation.",
        ) from exc

    try:
        send_organization_invitation_email(
            to_email=invitation.email,
            token=raw_token,
            organization_name=organization.name,
            role=invitation.role,
        )

    except Exception as exc:
        try:
            invitation.revoked_at = datetime.now(UTC)
            db.commit()
        except Exception:
            db.rollback()

        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to send the invitation email.",
        ) from exc

    return invitation


@invitation_acceptance_router.post(
    "/accept",
    response_model=OrganizationMemberResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit_user("invitations"))],
)
def accept_organization_invitation(
    invitation_data: OrganizationInvitationAcceptRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    """Accept an organization invitation using its secure token."""

    try:
        membership = organization_invitation_service.accept_invitation(
            db=db,
            raw_token=invitation_data.token,
            current_user=current_user,
        )

        db.commit()
        db.refresh(membership)

        return membership

    except ValueError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to accept this invitation.",
        ) from exc

    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An unexpected error occurred while accepting the invitation.",
        ) from exc
