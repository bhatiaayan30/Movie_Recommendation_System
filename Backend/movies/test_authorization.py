import json
import sys
from io import StringIO
from types import ModuleType
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import Client, TestCase, override_settings

from .models import (
    ADMIN_MANAGE_TIER_PERMISSION,
    ADMIN_READ_PERMISSION,
    AccountProfile,
    AccountRole,
    AccountTier,
    MovieActivity,
    WebsiteAdmin,
)


class ScopedAdminAuthorizationTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username="admin@example.com",
            email="admin@example.com",
            password="Admin-Cinema!2048",
            first_name="Ayan Admin",
        )
        AccountProfile.objects.create(user=self.admin, role=AccountRole.ADMIN, tier=AccountTier.FREE)
        WebsiteAdmin.objects.create(
            user=self.admin,
            email=self.admin.email,
            name=self.admin.first_name,
            category="admin",
            permissions=[ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION],
        )

    def test_guest_session_reports_guest_role(self):
        response = self.client.get("/api/auth/session/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"authenticated": False, "user": None, "role": "guest"})

    def test_public_signup_always_creates_free_member_even_for_preauthorized_email(self):
        WebsiteAdmin.objects.create(
            user=None,
            email="pending@example.com",
            category="admin",
            permissions=[ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION],
        )
        response = self.client.post(
            "/api/auth/signup/",
            data=json.dumps({
                "name": "Regular Member",
                "email": "pending@example.com",
                "password": "Cinema-night!2048",
                "role": "admin",
                "tier": "premiere",
                "isAdmin": True,
                "permissions": [ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION],
            }),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        user_payload = response.json()["user"]
        self.assertEqual(user_payload["role"], "member")
        self.assertEqual(user_payload["tier"], "free")
        self.assertFalse(user_payload["isAdmin"])
        self.assertFalse(user_payload["hasPremium"])
        self.assertEqual(user_payload["permissions"], [])

    def test_admin_login_grants_only_read_and_manage_tier_permissions(self):
        response = self.client.post(
            "/api/auth/login/",
            data=json.dumps({"email": "admin@example.com", "password": "Admin-Cinema!2048"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        user_payload = response.json()["user"]
        self.assertEqual(user_payload["role"], "admin")
        self.assertEqual(user_payload["tier"], "free")
        self.assertTrue(user_payload["isAdmin"])
        self.assertFalse(user_payload["hasPremium"])
        self.assertEqual(user_payload["permissions"], [ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION])

    def test_extra_permissions_and_superuser_flags_are_stripped(self):
        self.admin.is_staff = True
        self.admin.is_superuser = True
        self.admin.save(update_fields=["is_staff", "is_superuser"])
        WebsiteAdmin.objects.filter(user=self.admin).update(
            permissions=[ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION, "admin.access", "premium.all", "premium.premiere"]
        )
        self.client.force_login(self.admin)
        session = self.client.get("/api/auth/session/").json()["user"]
        self.assertEqual(session["permissions"], [ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION])
        self.assertFalse(session["hasPremium"])

        # Superuser without an active `admins` record has zero admin access.
        other_super = User.objects.create_user(
            username="super@example.com",
            email="super@example.com",
            password="Cinema-night!2048",
            is_staff=True,
            is_superuser=True,
        )
        super_client = Client()
        super_client.force_login(other_super)
        self.assertEqual(super_client.get("/api/admin/overview/").status_code, 403)
        self.assertEqual(super_client.get("/api/admin/users/").status_code, 403)

    def test_read_only_admin_can_list_users_but_cannot_manage_tiers(self):
        reader = User.objects.create_user(username="reader@example.com", email="reader@example.com", password="Cinema-night!2048")
        WebsiteAdmin.objects.create(user=reader, email=reader.email, permissions=[ADMIN_READ_PERMISSION])
        reader_client = Client()
        reader_client.force_login(reader)
        self.assertEqual(reader_client.get("/api/admin/overview/").status_code, 200)
        self.assertEqual(reader_client.get("/api/admin/users/").status_code, 200)
        denied = reader_client.put(
            f"/api/admin/users/{reader.pk}/tier/",
            data=json.dumps({"tier": "gold"}),
            content_type="application/json",
        )
        self.assertEqual(denied.status_code, 403)

    def test_admin_can_view_overview_search_users_and_update_tier(self):
        member = User.objects.create_user(
            username="viewer@example.com",
            email="viewer@example.com",
            password="Cinema-night!2048",
            first_name="Maya Viewer",
        )
        AccountProfile.objects.create(user=member, role=AccountRole.MEMBER, tier=AccountTier.FREE)
        MovieActivity.objects.create(user=member, tmdb_movie_id=550, watched=True, movie_data={"id": 550, "title": "Fight Club"})

        self.client.force_login(self.admin)
        overview = self.client.get("/api/admin/overview/")
        self.assertEqual(overview.status_code, 200)
        stats = overview.json()["stats"]
        self.assertEqual(stats["totalUsers"], 2)
        self.assertEqual(stats["admins"], 1)
        self.assertEqual(stats["members"], 1)
        self.assertEqual(stats["totalActivities"], 1)

        users = self.client.get("/api/admin/users/?query=maya")
        self.assertEqual(users.status_code, 200)
        self.assertEqual(users.json()["count"], 1)
        self.assertEqual(users.json()["results"][0]["activityCount"], 1)
        self.assertNotIn("password", users.json()["results"][0])

        update = self.client.put(
            f"/api/admin/users/{member.pk}/tier/",
            data=json.dumps({"tier": "gold"}),
            content_type="application/json",
        )
        self.assertEqual(update.status_code, 200)
        self.assertEqual(update.json()["user"]["tier"], "gold")
        self.assertTrue(update.json()["user"]["hasPremium"])
        self.assertFalse(update.json()["user"]["isAdmin"])

        invalid_tier = self.client.put(
            f"/api/admin/users/{member.pk}/tier/",
            data=json.dumps({"tier": "all_access"}),
            content_type="application/json",
        )
        self.assertEqual(invalid_tier.status_code, 400)

        bad_id = self.client.put(
            "/api/admin/users/not-an-id/tier/",
            data=json.dumps({"tier": "plus"}),
            content_type="application/json",
        )
        self.assertEqual(bad_id.status_code, 400)

    def test_admin_endpoints_reject_guests_and_regular_members(self):
        guest = Client()
        self.assertEqual(guest.get("/api/admin/overview/").status_code, 401)
        self.assertEqual(guest.get("/api/admin/users/").status_code, 401)
        self.assertEqual(guest.put("/api/admin/users/000000000000000000000001/tier/", "{}", content_type="application/json").status_code, 401)

        member = User.objects.create_user(username="m@example.com", email="m@example.com", password="Cinema-night!2048")
        AccountProfile.objects.create(user=member, role=AccountRole.MEMBER, tier=AccountTier.GOLD)
        member_client = Client()
        member_client.force_login(member)
        self.assertEqual(member_client.get("/api/admin/overview/").status_code, 403)
        self.assertEqual(member_client.get("/api/admin/users/").status_code, 403)
        self.assertEqual(
            member_client.put(f"/api/admin/users/{member.pk}/tier/", data=json.dumps({"tier": "premiere"}), content_type="application/json").status_code,
            403,
        )

    def test_create_owner_preauthorize_multiple_null_users_promote_and_demote(self):
        call_command("create_owner", email="first@example.com", preauthorize=True, stdout=StringIO())
        call_command("create_owner", email="second@example.com", preauthorize=True, stdout=StringIO())
        first_doc = WebsiteAdmin.objects.get(email="first@example.com")
        second_doc = WebsiteAdmin.objects.get(email="second@example.com")
        self.assertIsNone(first_doc.user_id)
        self.assertIsNone(second_doc.user_id)
        self.assertEqual(first_doc.permissions, [ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION])

        call_command(
            "create_owner",
            email="partner@example.com",
            name="Partner Admin",
            password="Partner-Cinema!2048",
            stdout=StringIO(),
        )
        partner = User.objects.get(email="partner@example.com")
        self.assertFalse(partner.is_staff)
        self.assertFalse(partner.is_superuser)
        self.assertEqual(partner.account_profile.role, AccountRole.ADMIN)
        self.assertEqual(partner.account_profile.tier, AccountTier.FREE)
        admin_doc = WebsiteAdmin.objects.get(user=partner)
        self.assertEqual(admin_doc.permissions, [ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION])

        with self.assertRaises(CommandError):
            call_command("create_owner", email="partner@example.com", name="Partner Admin", password="Partner-Cinema!2048", stdout=StringIO())

        call_command("create_owner", email="partner@example.com", demote=True, stdout=StringIO())
        partner.account_profile.refresh_from_db()
        admin_doc.refresh_from_db()
        self.assertEqual(partner.account_profile.role, AccountRole.MEMBER)
        self.assertFalse(admin_doc.is_active)
        self.assertEqual(admin_doc.permissions, [])

        call_command("create_owner", email="partner@example.com", promote=True, stdout=StringIO())
        partner.account_profile.refresh_from_db()
        admin_doc.refresh_from_db()
        self.assertEqual(partner.account_profile.role, AccountRole.ADMIN)
        self.assertTrue(admin_doc.is_active)
        self.assertEqual(admin_doc.permissions, [ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION])

    @override_settings(GOOGLE_CLIENT_ID="test-google-client-id")
    def test_verified_google_login_links_preauthorized_admin_record(self):
        WebsiteAdmin.objects.create(
            user=None,
            email="verified@example.com",
            category="admin",
            permissions=[ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION],
        )
        google_mod = ModuleType("google")
        auth_mod = ModuleType("google.auth")
        transport_mod = ModuleType("google.auth.transport")
        requests_mod = ModuleType("google.auth.transport.requests")
        requests_mod.Request = object
        oauth2_mod = ModuleType("google.oauth2")
        id_token_mod = ModuleType("google.oauth2.id_token")
        id_token_mod.verify_oauth2_token = lambda *args, **kwargs: {
            "email": "verified@example.com",
            "email_verified": True,
            "name": "Verified Admin",
        }
        fake_modules = {
            "google": google_mod,
            "google.auth": auth_mod,
            "google.auth.transport": transport_mod,
            "google.auth.transport.requests": requests_mod,
            "google.oauth2": oauth2_mod,
            "google.oauth2.id_token": id_token_mod,
        }
        with patch.dict(sys.modules, fake_modules):
            response = self.client.post("/api/auth/google/", data=json.dumps({"credential": "fake-token"}), content_type="application/json")
        self.assertEqual(response.status_code, 200)
        user_payload = response.json()["user"]
        self.assertTrue(user_payload["isAdmin"])
        self.assertEqual(user_payload["permissions"], [ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION])
        linked = WebsiteAdmin.objects.get(email="verified@example.com")
        self.assertIsNotNone(linked.user_id)

    def test_deactivating_admins_collection_record_immediately_revokes_access(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.client.get("/api/admin/overview/").status_code, 200)
        WebsiteAdmin.objects.filter(user=self.admin).update(is_active=False)
        session = self.client.get("/api/auth/session/").json()["user"]
        self.assertFalse(session["isAdmin"])
        self.assertEqual(session["permissions"], [])
        self.assertEqual(self.client.get("/api/admin/overview/").status_code, 403)

    def test_profile_update_syncs_admin_collection_email_and_name(self):
        self.client.force_login(self.admin)
        response = self.client.put(
            "/api/auth/profile/",
            data=json.dumps({"name": "Ayan Updated", "email": "admin.new@example.com", "phone": "+1 555 010 1234"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        admin_doc = WebsiteAdmin.objects.get(user=self.admin)
        self.assertEqual(admin_doc.name, "Ayan Updated")
        self.assertEqual(admin_doc.email, "admin.new@example.com")
