from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.api.dependencies import get_current_organization_membership
from app.api.v1.auth import get_current_user
from app.core.database import Base, get_db
from app.main import app
from app.models.organization import Organization
from app.models.organization_invitation import OrganizationInvitation
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.services.organization_invitation_service import (
    accept_invitation,
    create_invitation,
    list_pending_invitations,
    prepare_resend_invitation,
    restore_invitation_token,
    revoke_invitation,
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


def test_list_pending_invitations_filters_and_isolates_org(db):
    org_a, owner_a = create_test_organization(db)
    org_b = Organization(name="Other Store", email="other@example.com")
    db.add(org_b)
    db.flush()

    pending, _ = create_invitation(db, org_a.id, owner_a.id, "pending@example.com", "staff")
    accepted, accepted_token = create_invitation(
        db, org_a.id, owner_a.id, "accepted@example.com", "manager"
    )
    revoked, _ = create_invitation(db, org_a.id, owner_a.id, "revoked@example.com", "staff")
    expired, _ = create_invitation(db, org_a.id, owner_a.id, "expired@example.com", "staff")
    create_invitation(db, org_b.id, owner_a.id, "other@example.com", "staff")

    accepted_user = create_test_user(db, "accepted@example.com")
    accept_invitation(db, accepted_token, accepted_user)
    revoked.revoked_at = datetime.now(UTC)
    expired.expires_at = datetime.now(UTC) - timedelta(minutes=5)
    db.flush()

    items, total = list_pending_invitations(db, org_a.id)
    assert total == 1
    assert [i.id for i in items] == [pending.id]


def test_prepare_resend_rotates_token_and_invalidates_old_token(db):
    organization, owner = create_test_organization(db)
    invitation, old_token = create_invitation(
        db, organization.id, owner.id, "resend@example.com", "staff"
    )
    old_hash = invitation.token_hash

    updated, new_token, prev_hash, prev_expiry = prepare_resend_invitation(
        db,
        organization.id,
        invitation.id,
        actor_role="owner",
    )

    assert updated.token_hash != old_hash
    assert prev_hash == old_hash
    assert new_token != old_token
    assert prev_expiry is not None

    member = create_test_user(db, "resend@example.com")
    with pytest.raises(ValueError, match="Invalid or expired"):
        accept_invitation(db, old_token, member)

    membership = accept_invitation(db, new_token, member)
    assert membership.user_id == member.id


def test_restore_invitation_token_reverts_on_smtp_failure(db):
    organization, owner = create_test_organization(db)
    invitation, old_token = create_invitation(
        db, organization.id, owner.id, "restore@example.com", "staff"
    )
    original_expiry = invitation.expires_at
    updated, _, prev_hash, prev_expiry = prepare_resend_invitation(
        db, organization.id, invitation.id, actor_role="owner"
    )
    expected_hash = updated.token_hash
    restored = restore_invitation_token(
        db,
        invitation_id=updated.id,
        organization_id=organization.id,
        expected_token_hash=expected_hash,
        previous_token_hash=prev_hash,
        previous_expires_at=prev_expiry,
    )
    assert restored is True
    assert updated.token_hash == prev_hash
    assert updated.expires_at == original_expiry

    member = create_test_user(db, "restore@example.com")
    membership = accept_invitation(db, old_token, member)
    assert membership.user_id == member.id


def test_restore_invitation_token_refuses_overwrite_on_concurrent_resend(db):
    organization, owner = create_test_organization(db)
    invitation, _ = create_invitation(
        db, organization.id, owner.id, "concurrent-resend@example.com", "staff"
    )
    _, _, prev_hash, prev_expiry = prepare_resend_invitation(
        db, organization.id, invitation.id, actor_role="owner"
    )
    first_rotated_hash = invitation.token_hash

    # Simulate a second concurrent resend rotating to a newer token hash.
    prepare_resend_invitation(db, organization.id, invitation.id, actor_role="owner")
    newer_hash = invitation.token_hash
    assert newer_hash != first_rotated_hash

    restored = restore_invitation_token(
        db,
        invitation_id=invitation.id,
        organization_id=organization.id,
        expected_token_hash=first_rotated_hash,
        previous_token_hash=prev_hash,
        previous_expires_at=prev_expiry,
    )
    assert restored is False
    assert invitation.token_hash == newer_hash


def test_restore_invitation_token_refuses_overwrite_when_revoked_or_accepted(db):
    organization, owner = create_test_organization(db)

    revoked_invite, _ = create_invitation(
        db, organization.id, owner.id, "concurrent-revoke@example.com", "staff"
    )
    _, _, revoked_prev_hash, revoked_prev_expiry = prepare_resend_invitation(
        db, organization.id, revoked_invite.id, actor_role="owner"
    )
    revoked_expected_hash = revoked_invite.token_hash
    revoke_invitation(db, organization.id, revoked_invite.id, actor_role="owner")
    assert (
        restore_invitation_token(
            db,
            invitation_id=revoked_invite.id,
            organization_id=organization.id,
            expected_token_hash=revoked_expected_hash,
            previous_token_hash=revoked_prev_hash,
            previous_expires_at=revoked_prev_expiry,
        )
        is False
    )
    assert revoked_invite.revoked_at is not None
    assert revoked_invite.token_hash == revoked_expected_hash

    accepted_invite, _ = create_invitation(
        db, organization.id, owner.id, "concurrent-accept@example.com", "staff"
    )
    _, new_token, accepted_prev_hash, accepted_prev_expiry = prepare_resend_invitation(
        db, organization.id, accepted_invite.id, actor_role="owner"
    )
    accepted_expected_hash = accepted_invite.token_hash
    member = create_test_user(db, "concurrent-accept@example.com")
    accept_invitation(db, new_token, member)
    assert (
        restore_invitation_token(
            db,
            invitation_id=accepted_invite.id,
            organization_id=organization.id,
            expected_token_hash=accepted_expected_hash,
            previous_token_hash=accepted_prev_hash,
            previous_expires_at=accepted_prev_expiry,
        )
        is False
    )
    assert accepted_invite.accepted_at is not None
    assert accepted_invite.token_hash == accepted_expected_hash


def test_resend_api_neutral_503_when_restore_fails_or_skipped(db):
    organization, owner = create_test_organization(db)
    owner_membership = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.user_id == owner.id,
            OrganizationMembership.organization_id == organization.id,
        )
    )
    staff_invite, _ = create_invitation(
        db, organization.id, owner.id, "restore-fail@example.com", "staff"
    )
    db.commit()

    def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = lambda: owner
    app.dependency_overrides[get_current_organization_membership] = lambda: owner_membership
    client = TestClient(app)
    try:
        # Restore returns False (concurrent modification) -> neutral 503 message.
        with (
            patch(
                "app.api.v1.organization_members.send_organization_invitation_email",
                side_effect=RuntimeError("SMTP down"),
            ),
            patch(
                "app.api.v1.organization_members.organization_invitation_service.restore_invitation_token",
                return_value=False,
            ),
        ):
            res_false = client.post(
                f"/api/v1/organizations/{organization.id}/members/invitations/{staff_invite.id}/resend"
            )
        assert res_false.status_code == 503
        assert res_false.json()["detail"] == "Unable to resend the invitation email."
        assert "previous invitation link" not in res_false.json()["detail"].lower()

        # Restore raises unexpected DB error -> neutral 503 message.
        with (
            patch(
                "app.api.v1.organization_members.send_organization_invitation_email",
                side_effect=RuntimeError("SMTP down"),
            ),
            patch(
                "app.api.v1.organization_members.organization_invitation_service.restore_invitation_token",
                side_effect=RuntimeError("DB error"),
            ),
        ):
            res_exc = client.post(
                f"/api/v1/organizations/{organization.id}/members/invitations/{staff_invite.id}/resend"
            )
        assert res_exc.status_code == 503
        assert res_exc.json()["detail"] == "Unable to resend the invitation email."
        assert "previous invitation link" not in res_exc.json()["detail"].lower()
    finally:
        app.dependency_overrides.clear()


def test_revoke_invitation_prevents_acceptance_and_blocks_admin_on_admin(db):
    organization, owner = create_test_organization(db)
    admin_invite, _ = create_invitation(
        db, organization.id, owner.id, "newadmin@example.com", "admin"
    )
    staff_invite, staff_token = create_invitation(
        db, organization.id, owner.id, "newstaff@example.com", "staff"
    )

    with pytest.raises(PermissionError):
        revoke_invitation(db, organization.id, admin_invite.id, actor_role="admin")

    revoked = revoke_invitation(db, organization.id, staff_invite.id, actor_role="admin")
    assert revoked.revoked_at is not None

    with pytest.raises(ValueError, match="already been revoked"):
        revoke_invitation(db, organization.id, staff_invite.id, actor_role="owner")

    member = create_test_user(db, "newstaff@example.com")
    with pytest.raises(ValueError, match="Invalid or expired"):
        accept_invitation(db, staff_token, member)


def test_invitation_lifecycle_api_endpoints_and_smtp_rollback(db):
    organization, owner = create_test_organization(db)
    owner_membership = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.user_id == owner.id,
            OrganizationMembership.organization_id == organization.id,
        )
    )
    staff_invite, _ = create_invitation(
        db, organization.id, owner.id, "api-staff@example.com", "staff"
    )
    admin_invite, _ = create_invitation(
        db, organization.id, owner.id, "api-admin@example.com", "admin"
    )
    db.commit()

    def override_get_db():
        yield db

    def override_user():
        return owner

    def override_membership():
        return owner_membership

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    app.dependency_overrides[get_current_organization_membership] = override_membership

    client = TestClient(app)
    try:
        # List pending invitations (no token_hash exposed)
        list_res = client.get(f"/api/v1/organizations/{organization.id}/members/invitations")
        assert list_res.status_code == 200
        payload = list_res.json()
        assert payload["total"] == 2
        for item in payload["items"]:
            assert "token_hash" not in item
            assert "token" not in item

        # Cross-org isolation returns 404
        other_org = Organization(name="Other", email="other2@example.com")
        db.add(other_org)
        db.commit()
        cross_res = client.get(f"/api/v1/organizations/{other_org.id}/members/invitations")
        assert cross_res.status_code == 404

        # Resend success
        original_hash = staff_invite.token_hash
        with patch(
            "app.api.v1.organization_members.send_organization_invitation_email"
        ) as mock_send:
            resend_res = client.post(
                f"/api/v1/organizations/{organization.id}/members/invitations/{staff_invite.id}/resend"
            )
        assert resend_res.status_code == 200
        assert mock_send.called
        db.refresh(staff_invite)
        assert staff_invite.token_hash != original_hash
        assert "token_hash" not in resend_res.json()

        # Resend SMTP failure restores previous token hash and returns 503
        before_fail_hash = staff_invite.token_hash
        with patch(
            "app.api.v1.organization_members.send_organization_invitation_email",
            side_effect=RuntimeError("SMTP down"),
        ):
            fail_res = client.post(
                f"/api/v1/organizations/{organization.id}/members/invitations/{staff_invite.id}/resend"
            )
        assert fail_res.status_code == 503
        db.refresh(staff_invite)
        assert staff_invite.token_hash == before_fail_hash

        # Admin role cannot manage admin invitation (403)
        admin_user = create_test_user(db, "admin@example.com")
        admin_membership = OrganizationMembership(
            user_id=admin_user.id,
            organization_id=organization.id,
            role="admin",
            is_active=True,
        )
        db.add(admin_membership)
        db.commit()
        app.dependency_overrides[get_current_user] = lambda: admin_user
        app.dependency_overrides[get_current_organization_membership] = lambda: admin_membership
        forbid_res = client.post(
            f"/api/v1/organizations/{organization.id}/members/invitations/{admin_invite.id}/revoke"
        )
        assert forbid_res.status_code == 403

        # Owner revokes staff invitation
        app.dependency_overrides[get_current_user] = override_user
        app.dependency_overrides[get_current_organization_membership] = override_membership
        revoke_res = client.post(
            f"/api/v1/organizations/{organization.id}/members/invitations/{staff_invite.id}/revoke"
        )
        assert revoke_res.status_code == 200
        assert revoke_res.json()["revoked_at"] is not None

        # List now only contains the unrevoked admin invitation
        after_list = client.get(f"/api/v1/organizations/{organization.id}/members/invitations")
        assert after_list.status_code == 200
        assert after_list.json()["total"] == 1
        assert after_list.json()["items"][0]["id"] == str(admin_invite.id)
    finally:
        app.dependency_overrides.clear()


def test_invitation_lifecycle_rejects_staff_manager_and_expired_resend(db):
    organization, owner = create_test_organization(db)
    owner_membership = db.scalar(
        select(OrganizationMembership).where(
            OrganizationMembership.user_id == owner.id,
            OrganizationMembership.organization_id == organization.id,
        )
    )
    expired_invite, _ = create_invitation(
        db, organization.id, owner.id, "expired-api@example.com", "staff"
    )
    expired_invite.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    db.commit()

    def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    try:
        # Expired invitation resend returns 409
        app.dependency_overrides[get_current_user] = lambda: owner
        app.dependency_overrides[get_current_organization_membership] = lambda: owner_membership
        expired_res = client.post(
            f"/api/v1/organizations/{organization.id}/members/invitations/{expired_invite.id}/resend"
        )
        assert expired_res.status_code == 409

        # Staff and manager roles are rejected with 403 across list/resend/revoke
        for role_name in ("staff", "manager"):
            member_user = create_test_user(db, f"{role_name}-rbac@example.com")
            member_membership = OrganizationMembership(
                user_id=member_user.id,
                organization_id=organization.id,
                role=role_name,
                is_active=True,
            )
            db.add(member_membership)
            db.commit()
            app.dependency_overrides[get_current_user] = lambda u=member_user: u
            app.dependency_overrides[get_current_organization_membership] = (
                lambda m=member_membership: m
            )

            assert (
                client.get(
                    f"/api/v1/organizations/{organization.id}/members/invitations"
                ).status_code
                == 403
            )
            assert (
                client.post(
                    f"/api/v1/organizations/{organization.id}/members/invitations/{expired_invite.id}/resend"
                ).status_code
                == 403
            )
            assert (
                client.post(
                    f"/api/v1/organizations/{organization.id}/members/invitations/{expired_invite.id}/revoke"
                ).status_code
                == 403
            )
    finally:
        app.dependency_overrides.clear()
