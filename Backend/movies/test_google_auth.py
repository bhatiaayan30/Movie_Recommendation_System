import importlib
import json
import os
import sys
from types import ModuleType
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.cache import cache
from django.db import IntegrityError
from django.test import Client, TestCase, override_settings
from google.auth import exceptions as google_exceptions

from .models import (
    ADMIN_MANAGE_TIER_PERMISSION,
    ADMIN_READ_PERMISSION,
    AccountProfile,
    AccountRole,
    AccountTier,
    WebsiteAdmin,
)

TEST_GOOGLE_CLIENT_ID = "1234567890-abcdef123456.apps.googleusercontent.com"


def _fake_google_modules(verifier):
    google_mod = ModuleType("google")
    auth_mod = ModuleType("google.auth")
    transport_mod = ModuleType("google.auth.transport")
    requests_mod = ModuleType("google.auth.transport.requests")
    requests_mod.Request = object
    oauth2_mod = ModuleType("google.oauth2")
    id_token_mod = ModuleType("google.oauth2.id_token")
    id_token_mod.verify_oauth2_token = verifier
    return {
        "google": google_mod,
        "google.auth": auth_mod,
        "google.auth.transport": transport_mod,
        "google.auth.transport.requests": requests_mod,
        "google.oauth2": oauth2_mod,
        "google.oauth2.id_token": id_token_mod,
    }


def _claims(**overrides):
    data = {
        "sub": "google-sub-1234567890",
        "email": "viewer@example.com",
        "email_verified": True,
        "name": "Viewer Example",
    }
    data.update(overrides)
    return data


class GoogleAuthEdgeCaseTests(TestCase):
    def setUp(self):
        cache.clear()

    def tearDown(self):
        cache.clear()

    def _post_google(self, payload, *, client=None, content_type="application/json", **extra):
        target = client or self.client
        body = payload if isinstance(payload, str) else json.dumps(payload)
        return target.post("/api/auth/google/", data=body, content_type=content_type, **extra)

    def test_rejects_non_post_methods(self):
        self.assertEqual(self.client.get("/api/auth/google/").status_code, 405)
        self.assertEqual(self.client.put("/api/auth/google/", data="{}", content_type="application/json").status_code, 405)
        self.assertEqual(self.client.delete("/api/auth/google/").status_code, 405)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_rejects_malformed_json_and_invalid_credentials_with_400(self):
        for raw in ("", "{", "[]", '"token"', "null", "123"):
            with self.subTest(raw=raw):
                self.assertEqual(self._post_google(raw).status_code, 400)
        for payload in (
            {},
            {"credential": None},
            {"credential": 12345},
            {"credential": ["abc"]},
            {"credential": ""},
            {"credential": "   \t\n  "},
            {"credential": "x" * 8193},
        ):
            with self.subTest(payload_type=type(payload.get("credential")).__name__, length=len(str(payload.get("credential", "")))):
                self.assertEqual(self._post_google(payload).status_code, 400)

    def test_missing_or_placeholder_client_id_returns_503(self):
        for client_id in ("", "   ", '""', "your-google-web-client-id.apps.googleusercontent.com"):
            with self.subTest(client_id=client_id), override_settings(GOOGLE_CLIENT_ID=client_id):
                res = self._post_google({"credential": "valid-shape-token"})
                self.assertEqual(res.status_code, 503)

    def test_settings_strips_whitespace_and_matching_quotes_from_google_client_id(self):
        import config.settings as settings_mod

        prev = os.environ.get("GOOGLE_CLIENT_ID")
        try:
            os.environ["GOOGLE_CLIENT_ID"] = f'  "{TEST_GOOGLE_CLIENT_ID}"  '
            importlib.reload(settings_mod)
            self.assertEqual(settings_mod.GOOGLE_CLIENT_ID, TEST_GOOGLE_CLIENT_ID)
            os.environ["GOOGLE_CLIENT_ID"] = f"'{TEST_GOOGLE_CLIENT_ID}'"
            importlib.reload(settings_mod)
            self.assertEqual(settings_mod.GOOGLE_CLIENT_ID, TEST_GOOGLE_CLIENT_ID)
        finally:
            if prev is None:
                os.environ.pop("GOOGLE_CLIENT_ID", None)
            else:
                os.environ["GOOGLE_CLIENT_ID"] = prev
            importlib.reload(settings_mod)

    @override_settings(GOOGLE_CLIENT_ID=f'"{TEST_GOOGLE_CLIENT_ID}"')
    def test_passes_unquoted_client_id_and_clock_skew_to_verifier(self):
        captured = {}

        def verifier(token, _request, audience, **kwargs):
            captured["token"] = token
            captured["audience"] = audience
            captured["kwargs"] = kwargs
            return _claims()

        with patch.dict(sys.modules, _fake_google_modules(verifier)):
            res = self._post_google({"credential": "  header.payload.signature  "})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(captured["token"], "header.payload.signature")
        self.assertEqual(captured["audience"], TEST_GOOGLE_CLIENT_ID)
        self.assertEqual(captured["kwargs"].get("clock_skew_in_seconds"), 10)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_missing_google_auth_package_returns_503(self):
        with patch.dict(sys.modules, {"google.oauth2": None, "google.oauth2.id_token": None}):
            res = self._post_google({"credential": "header.payload.signature"})
        self.assertEqual(res.status_code, 503)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_invalid_expired_and_malformed_tokens_return_401(self):
        for exc in (
            ValueError("Token expired"),
            google_exceptions.InvalidValue("Wrong audience"),
            google_exceptions.MalformedError("Bad JWT"),
        ):
            def failing_verifier(*_args, _exc=exc, **_kwargs):
                raise _exc

            with self.subTest(exc=type(exc).__name__), patch.dict(sys.modules, _fake_google_modules(failing_verifier)):
                with self.assertLogs("movies.auth_views", level="WARNING") as logs:
                    res = self._post_google({"credential": "secret-raw-token-value"})
                self.assertEqual(res.status_code, 401)
                self.assertNotIn("secret-raw-token-value", "\n".join(logs.output))

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_transport_error_returns_503_without_logging_credential(self):
        def outage_verifier(*_args, **_kwargs):
            raise google_exceptions.TransportError("Cert fetch failed")

        with patch.dict(sys.modules, _fake_google_modules(outage_verifier)):
            with self.assertLogs("movies.auth_views", level="WARNING") as logs:
                res = self._post_google({"credential": "secret-raw-token-value"})
        self.assertEqual(res.status_code, 503)
        self.assertNotIn("secret-raw-token-value", "\n".join(logs.output))

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_rejects_non_dict_claims_unverified_emails_invalid_emails_and_bad_sub(self):
        bad_claims_list = [
            None,
            [],
            _claims(email_verified=False),
            _claims(email_verified=None),
            _claims(email_verified="true"),
            _claims(email_verified="false"),
            _claims(email_verified=1),
            _claims(email=""),
            _claims(email="   "),
            _claims(email=None),
            _claims(email=123),
            _claims(email="not-an-email"),
            _claims(sub=12345),
            _claims(sub="s" * 256),
        ]
        for bad_claims in bad_claims_list:
            with self.subTest(claims=bad_claims), patch.dict(sys.modules, _fake_google_modules(lambda *_a, _c=bad_claims, **_k: _c)):
                res = self._post_google({"credential": "header.payload.signature"})
                self.assertEqual(res.status_code, 401)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_new_user_creation_normalizes_email_truncates_name_and_sets_no_store(self):
        long_name = "  " + ("A" * 180) + "  "
        claims = _claims(email="  MixedCase.User@Example.COM ", name=long_name, sub="sub-new-user")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            res = self._post_google({"credential": "header.payload.signature"})
        self.assertEqual(res.status_code, 200)
        self.assertIn("no-store", res["Cache-Control"])
        payload = res.json()
        self.assertTrue(payload["authenticated"])
        self.assertEqual(payload["user"]["email"], "mixedcase.user@example.com")
        self.assertEqual(len(payload["user"]["name"]), 150)
        self.assertEqual(payload["user"]["role"], "member")
        self.assertEqual(payload["user"]["tier"], "free")
        self.assertFalse(payload["user"]["isAdmin"])
        self.assertFalse(payload["user"]["hasPremium"])

        user = User.objects.get(email="mixedcase.user@example.com")
        self.assertFalse(user.has_usable_password())
        self.assertTrue(user.account_profile.email_verified)
        self.assertEqual(user.account_profile.google_sub, "sub-new-user")
        self.assertTrue(self.client.get("/api/auth/session/").json()["authenticated"])

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_missing_name_falls_back_to_email_display_name(self):
        claims = _claims(email="noname@example.com", name=None, sub="sub-no-name")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            res = self._post_google({"credential": "header.payload.signature"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["user"]["name"], "noname@example.com")

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_returning_google_user_reuses_account_by_sub_without_duplicating(self):
        first = _claims(email="repeat@example.com", sub="sub-repeat")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: first)):
            res1 = self._post_google({"credential": "tok-1"})
        self.assertEqual(res1.status_code, 200)
        self.client.post("/api/auth/logout/")
        second = _claims(email="REPEAT@example.com", sub="sub-repeat", name="Renamed")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: second)):
            res2 = self._post_google({"credential": "tok-2"})
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res1.json()["user"]["id"], res2.json()["user"]["id"])
        self.assertEqual(User.objects.filter(email__iexact="repeat@example.com").count(), 1)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_conflicting_google_sub_on_same_email_returns_409(self):
        user = User.objects.create_user(username="linked@example.com", email="linked@example.com", first_name="Linked")
        AccountProfile.objects.create(user=user, email_verified=True, google_sub="sub-original")
        claims = _claims(email="linked@example.com", sub="sub-attacker")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            res = self._post_google({"credential": "tok"})
        self.assertEqual(res.status_code, 409)
        self.assertFalse(self.client.get("/api/auth/session/").json()["authenticated"])

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_verified_existing_account_without_sub_links_google_sub(self):
        user = User.objects.create_user(
            username="verified-member@example.com",
            email="verified-member@example.com",
            password="Cinema-night!2048",
            first_name="Verified",
        )
        AccountProfile.objects.create(user=user, email_verified=True, google_sub="")
        claims = _claims(email="verified-member@example.com", sub="sub-linked-now")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            res = self._post_google({"credential": "tok"})
        self.assertEqual(res.status_code, 200)
        user.account_profile.refresh_from_db()
        self.assertEqual(user.account_profile.google_sub, "sub-linked-now")

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_unverified_password_account_cannot_be_linked_via_google(self):
        user = User.objects.create_user(
            username="pw@example.com",
            email="pw@example.com",
            password="Cinema-night!2048",
        )
        AccountProfile.objects.create(user=user, email_verified=False, google_sub="")
        pending = WebsiteAdmin.objects.create(
            user=None,
            email="pw@example.com",
            permissions=[ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION],
        )
        claims = _claims(email="pw@example.com", sub="sub-takeover-attempt")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            res = self._post_google({"credential": "tok"})
        self.assertEqual(res.status_code, 409)
        pending.refresh_from_db()
        self.assertIsNone(pending.user_id)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_inactive_user_matched_by_sub_or_email_is_rejected_with_403(self):
        user_by_sub = User.objects.create_user(
            username="disabled-sub@example.com",
            email="disabled-sub@example.com",
            is_active=False,
        )
        AccountProfile.objects.create(user=user_by_sub, email_verified=True, google_sub="sub-disabled")
        pending_sub = WebsiteAdmin.objects.create(
            user=None,
            email="disabled-sub@example.com",
            permissions=[ADMIN_READ_PERMISSION],
        )
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: _claims(email="disabled-sub@example.com", sub="sub-disabled"))):
            res = self._post_google({"credential": "tok"})
        self.assertEqual(res.status_code, 403)
        pending_sub.refresh_from_db()
        self.assertIsNone(pending_sub.user_id)
        self.assertFalse(self.client.get("/api/auth/session/").json()["authenticated"])

        user_by_email = User.objects.create_user(
            username="disabled-email@example.com",
            email="disabled-email@example.com",
            is_active=False,
        )
        AccountProfile.objects.create(user=user_by_email, email_verified=True, google_sub="")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: _claims(email="disabled-email@example.com", sub="sub-other"))):
            res = self._post_google({"credential": "tok"})
        self.assertEqual(res.status_code, 403)
        self.assertFalse(self.client.get("/api/auth/session/").json()["authenticated"])

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_inactive_preauthorized_admin_is_not_linked(self):
        WebsiteAdmin.objects.create(
            user=None,
            email="revoked@example.com",
            is_active=False,
            permissions=[ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION],
        )
        claims = _claims(email="revoked@example.com", sub="sub-revoked")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            res = self._post_google({"credential": "tok"})
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.json()["user"]["isAdmin"])
        self.assertEqual(res.json()["user"]["role"], AccountRole.MEMBER)
        self.assertEqual(res.json()["user"]["tier"], AccountTier.FREE)
        self.assertIsNone(WebsiteAdmin.objects.get(email="revoked@example.com").user_id)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_email_change_in_profile_clears_google_sub_and_verification(self):
        claims = _claims(email="first@example.com", sub="sub-change")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            self.assertEqual(self._post_google({"credential": "tok"}).status_code, 200)
        update = self.client.put(
            "/api/auth/profile/",
            data=json.dumps({"name": "Changed User", "email": "second@example.com", "phone": "+1 555 010 4444"}),
            content_type="application/json",
        )
        self.assertEqual(update.status_code, 200)
        user = User.objects.get(email="second@example.com")
        self.assertEqual(user.account_profile.google_sub, "")
        self.assertFalse(user.account_profile.email_verified)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_create_user_integrity_error_returns_409(self):
        claims = _claims(email="race@example.com", sub="sub-race")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            with patch("movies.auth_views.User.objects.create_user", side_effect=IntegrityError("duplicate")):
                res = self._post_google({"credential": "tok"})
        self.assertEqual(res.status_code, 409)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_google_login_enforces_csrf_and_supports_logout(self):
        client = Client(enforce_csrf_checks=True)
        claims = _claims(email="csrf@example.com", sub="sub-csrf")
        with patch.dict(sys.modules, _fake_google_modules(lambda *_a, **_k: claims)):
            blocked = self._post_google({"credential": "tok"}, client=client)
            self.assertEqual(blocked.status_code, 403)
            session_res = client.get("/api/auth/session/")
            token = session_res["X-CSRFToken"]
            ok = self._post_google({"credential": "tok"}, client=client, HTTP_X_CSRFTOKEN=token)
            self.assertEqual(ok.status_code, 200)
            self.assertTrue(client.get("/api/auth/session/").json()["authenticated"])
            logout_res = client.post("/api/auth/logout/", data="{}", content_type="application/json", HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
            self.assertEqual(logout_res.status_code, 200)
            self.assertFalse(client.get("/api/auth/session/").json()["authenticated"])

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID, MOVZEN_RATE_LIMIT_ENABLED=True)
    @patch("movies.rate_limit.time.time", return_value=1_700_000_123.0)
    def test_google_login_rate_limits_after_20_requests(self, _clock):
        def failing_verifier(*_args, **_kwargs):
            raise ValueError("invalid")

        with patch.dict(sys.modules, _fake_google_modules(failing_verifier)):
            for _ in range(20):
                res = self._post_google({"credential": "bad-tok"})
                self.assertEqual(res.status_code, 401)
            limited = self._post_google({"credential": "bad-tok"})
        self.assertEqual(limited.status_code, 429)
        self.assertTrue(limited.get("Retry-After"))

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_access_token_login_verifies_tokeninfo_and_userinfo(self):
        def fake_json_request(url, *, data=None, headers=None):
            if "tokeninfo" in url:
                self.assertIn(b"access_token=ya29.valid", data)
                return {
                    "aud": TEST_GOOGLE_CLIENT_ID,
                    "azp": TEST_GOOGLE_CLIENT_ID,
                    "expires_in": "3599",
                    "scope": "openid email https://www.googleapis.com/auth/userinfo.profile",
                    "sub": "sub-oauth-1",
                    "email": "oauth@example.com",
                }
            self.assertEqual(headers.get("Authorization"), "Bearer ya29.valid")
            return _claims(sub="sub-oauth-1", email="oauth@example.com", name="OAuth Viewer")

        with patch("movies.auth_views._google_json_request", side_effect=fake_json_request):
            res = self._post_google({"access_token": "ya29.valid"})
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["authenticated"])
        self.assertEqual(body["user"]["name"], "OAuth Viewer")
        self.assertEqual(body["user"]["email"], "oauth@example.com")

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_access_token_rejects_bad_audience_expiry_scope_and_mismatch(self):
        cases = [
            (
                "wrong aud",
                {"aud": "other.apps.googleusercontent.com", "expires_in": "3599", "scope": "email"},
                _claims(),
            ),
            (
                "wrong azp",
                {"aud": TEST_GOOGLE_CLIENT_ID, "azp": "other.apps.googleusercontent.com", "expires_in": "3599", "scope": "email"},
                _claims(),
            ),
            (
                "expired",
                {"aud": TEST_GOOGLE_CLIENT_ID, "expires_in": "0", "scope": "email"},
                _claims(),
            ),
            (
                "missing email scope",
                {"aud": TEST_GOOGLE_CLIENT_ID, "expires_in": "3599", "scope": "openid profile"},
                _claims(),
            ),
            (
                "mismatched sub",
                {"aud": TEST_GOOGLE_CLIENT_ID, "expires_in": "3599", "scope": "email", "sub": "sub-a"},
                _claims(sub="sub-b"),
            ),
            (
                "mismatched email",
                {"aud": TEST_GOOGLE_CLIENT_ID, "expires_in": "3599", "scope": "email", "email": "a@example.com"},
                _claims(email="b@example.com"),
            ),
            (
                "unverified email",
                {"aud": TEST_GOOGLE_CLIENT_ID, "expires_in": "3599", "scope": "email"},
                _claims(email_verified=False),
            ),
        ]
        for label, info, userinfo in cases:
            with self.subTest(label=label):
                def fake_json_request(url, **_kwargs):
                    return info if "tokeninfo" in url else userinfo

                with patch("movies.auth_views._google_json_request", side_effect=fake_json_request):
                    res = self._post_google({"access_token": "ya29.check"})
                self.assertEqual(res.status_code, 401)

    @override_settings(GOOGLE_CLIENT_ID=TEST_GOOGLE_CLIENT_ID)
    def test_access_token_service_outage_returns_503(self):
        with patch("movies.auth_views._google_json_request", side_effect=RuntimeError("down")):
            res = self._post_google({"access_token": "ya29.outage"})
        self.assertEqual(res.status_code, 503)
