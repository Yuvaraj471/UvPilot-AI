from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.organization import Organization
from app.models.organization_invitation import OrganizationInvitation
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.services.organization_invitation_service import (
    accept_invitation,
    create_invitation,
)


@pytest.fixture
def db():
    """Provide an isolated SQLite database session."""

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    testing_session = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    Base.metadata.create_all(bind=engine)
    session = testing_session()

    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def create_test_user(db, email):
    """Create a verified test user."""

    user = User(
        email=email,
        password_hash="test-password-hash",
        is_email_verified=True,
        is_active=True,
    )

    db.add(user)
    db.flush()

    return user


def create_test_organization(db):
    """Create a test organization with an owner."""

    organization = Organization(
        name="Test Store",
        email="test-store@example.com",
    )

    db.add(organization)
    db.flush()

    owner = create_test_user(db, "owner@example.com")

    membership = OrganizationMembership(
        user_id=owner.id,
        organization_id=organization.id,
        role="owner",
        is_active=True,
    )

    db.add(membership)
    db.flush()

    return organization, owner


def test_create_invitation_success(db):
    organization, owner = create_test_organization(db)

    invitation, raw_token = create_invitation(
        db=db,
        organization_id=organization.id,
        invited_by_user_id=owner.id,
        email="newmember@example.com",
        role="staff",
    )

    assert invitation.email == "newmember@example.com"
    assert invitation.role == "staff"
    assert invitation.token_hash != raw_token
    assert len(invitation.token_hash) == 64
    assert invitation.accepted_at is None
    assert invitation.revoked_at is None
    assert raw_token


def test_create_duplicate_pending_invitation(db):
    organization, owner = create_test_organization(db)

    create_invitation(
        db,
        organization.id,
        owner.id,
        "member@example.com",
        "staff",
    )

    with pytest.raises(ValueError, match="pending invitation already exists"):
        create_invitation(
            db,
            organization.id,
            owner.id,
            "member@example.com",
            "manager",
        )


def test_create_invitation_rejects_invalid_role(db):
    organization, owner = create_test_organization(db)

    with pytest.raises(ValueError, match="Invalid invitation role"):
        create_invitation(
            db,
            organization.id,
            owner.id,
            "member@example.com",
            "owner",
        )


def test_accept_invitation_success(db):
    organization, owner = create_test_organization(db)

    invitation, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "newmember@example.com",
        "manager",
    )

    member = create_test_user(db, "newmember@example.com")

    membership = accept_invitation(db, raw_token, member)

    assert membership.user_id == member.id
    assert membership.organization_id == organization.id
    assert membership.role == "manager"
    assert membership.is_active is True
    assert invitation.accepted_at is not None

    db.commit()

    stored_invitation = db.scalar(
        select(OrganizationInvitation).where(OrganizationInvitation.id == invitation.id)
    )

    assert stored_invitation.accepted_at is not None


def test_accept_invitation_rejects_wrong_email(db):
    organization, owner = create_test_organization(db)

    _, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "intended@example.com",
        "staff",
    )

    wrong_user = create_test_user(db, "wrong@example.com")

    with pytest.raises(ValueError, match="different email"):
        accept_invitation(db, raw_token, wrong_user)


def test_accept_invitation_rejects_unverified_user(db):
    organization, owner = create_test_organization(db)

    _, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "unverified@example.com",
        "staff",
    )

    user = create_test_user(db, "unverified@example.com")
    user.is_email_verified = False

    with pytest.raises(ValueError, match="Verify your email"):
        accept_invitation(db, raw_token, user)


def test_accept_invitation_rejects_inactive_user(db):
    organization, owner = create_test_organization(db)

    _, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "inactive@example.com",
        "staff",
    )

    user = create_test_user(db, "inactive@example.com")
    user.is_active = False

    with pytest.raises(ValueError, match="inactive"):
        accept_invitation(db, raw_token, user)


def test_accept_invitation_rejects_expired_token(db):
    organization, owner = create_test_organization(db)

    invitation, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "expired@example.com",
        "staff",
    )

    invitation.expires_at = datetime.now(UTC) - timedelta(minutes=1)

    user = create_test_user(db, "expired@example.com")

    with pytest.raises(ValueError, match="Invalid or expired"):
        accept_invitation(db, raw_token, user)


def test_accept_invitation_rejects_revoked_token(db):
    organization, owner = create_test_organization(db)

    invitation, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "revoked@example.com",
        "staff",
    )

    invitation.revoked_at = datetime.now(UTC)

    user = create_test_user(db, "revoked@example.com")

    with pytest.raises(ValueError, match="Invalid or expired"):
        accept_invitation(db, raw_token, user)


def test_accept_invitation_rejects_reused_token(db):
    organization, owner = create_test_organization(db)

    invitation, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "reused@example.com",
        "staff",
    )

    user = create_test_user(db, "reused@example.com")

    accept_invitation(db, raw_token, user)

    with pytest.raises(ValueError, match="Invalid or expired"):
        accept_invitation(db, raw_token, user)


def test_accept_invitation_rejects_inactive_organization(db):
    organization, owner = create_test_organization(db)

    _, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "member@example.com",
        "staff",
    )

    organization.is_active = False

    member = create_test_user(db, "member@example.com")

    with pytest.raises(ValueError, match="organization is no longer active"):
        accept_invitation(db, raw_token, member)


def test_accept_invitation_reactivates_inactive_membership(db):
    organization, owner = create_test_organization(db)

    member = create_test_user(db, "returning@example.com")

    existing_membership = OrganizationMembership(
        user_id=member.id,
        organization_id=organization.id,
        role="staff",
        is_active=False,
    )

    db.add(existing_membership)
    db.flush()

    _, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "returning@example.com",
        "manager",
    )

    membership = accept_invitation(db, raw_token, member)

    assert membership.id == existing_membership.id
    assert membership.is_active is True
    assert membership.role == "manager"


def test_create_invitation_rejects_existing_active_member(db):
    organization, owner = create_test_organization(db)

    member = create_test_user(db, "existing@example.com")

    db.add(
        OrganizationMembership(
            user_id=member.id,
            organization_id=organization.id,
            role="staff",
            is_active=True,
        )
    )
    db.flush()

    with pytest.raises(ValueError, match="already an active organization member"):
        create_invitation(
            db,
            organization.id,
            owner.id,
            "existing@example.com",
            "manager",
        )


def test_accept_invitation_rejects_inactive_owner_membership(db):
    organization, owner = create_test_organization(db)

    member = create_test_user(db, "owner-member@example.com")

    existing_membership = OrganizationMembership(
        user_id=member.id,
        organization_id=organization.id,
        role="owner",
        is_active=False,
    )

    db.add(existing_membership)
    db.flush()

    _, raw_token = create_invitation(
        db,
        organization.id,
        owner.id,
        "owner-member@example.com",
        "staff",
    )

    with pytest.raises(ValueError, match="owner membership"):
        accept_invitation(db, raw_token, member)

    assert existing_membership.is_active is False
    assert existing_membership.role == "owner"
