import importlib
import json
import os
import sys
from types import ModuleType
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from .models import (
    ADMIN_MANAGE_TIER_PERMISSION,
    ADMIN_READ_PERMISSION,
    AccountProfile,
    AccountRole,
    AccountTier,
    WebsiteAdmin,
)
from .recommendation_service import clean_genres, normalize_movielens_title
from .recommendation_views import _hydrate_tmdb_cards
from .views import _slim_movie_details, _slim_providers


def _fake_google_modules(claims):
    google_mod = ModuleType("google")
    auth_mod = ModuleType("google.auth")
    transport_mod = ModuleType("google.auth.transport")
    requests_mod = ModuleType("google.auth.transport.requests")
    requests_mod.Request = object
    oauth2_mod = ModuleType("google.oauth2")
    id_token_mod = ModuleType("google.oauth2.id_token")
    id_token_mod.verify_oauth2_token = lambda *args, **kwargs: claims
    return {
        "google": google_mod,
        "google.auth": auth_mod,
        "google.auth.transport": transport_mod,
        "google.auth.transport.requests": requests_mod,
        "google.oauth2": oauth2_mod,
        "google.oauth2.id_token": id_token_mod,
    }


class AuditRegressionTests(TestCase):
    def setUp(self):
        cache.clear()

    def tearDown(self):
        cache.clear()

    @override_settings(GOOGLE_CLIENT_ID="test-google-client-id")
    def test_movzen_001_blocks_prehijack_profile_claim_and_unverified_google_link(self):
        pending = WebsiteAdmin.objects.create(
            user=None,
            email="victim-admin@example.com",
            permissions=[ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION],
        )
        attacker_signup = self.client.post(
            "/api/auth/signup/",
            data=json.dumps({
                "name": "Attacker",
                "email": "attacker@example.com",
                "password": "Cinema-night!2048",
            }),
            content_type="application/json",
        )
        self.assertEqual(attacker_signup.status_code, 201)
        attacker_id = attacker_signup.json()["user"]["id"]

        # 1. Profile update must reject claiming a pre-authorized admin email BEFORE mutating User.
        claim = self.client.put(
            "/api/auth/profile/",
            data=json.dumps({
                "name": "Attacker",
                "email": "victim-admin@example.com",
                "phone": "+1 555 010 9999",
            }),
            content_type="application/json",
        )
        self.assertEqual(claim.status_code, 409)
        attacker = User.objects.get(pk=attacker_id)
        self.assertEqual(attacker.email, "attacker@example.com")

        # 2. Even if an unverified password account already exists with the target email,
        #    Google login must fail closed with 409 and never link WebsiteAdmin.
        squatter = User.objects.create_user(
            username="victim-admin@example.com",
            email="victim-admin@example.com",
            password="Cinema-night!2048",
            first_name="Squatter",
        )
        AccountProfile.objects.create(user=squatter, email_verified=False)

        victim_client = Client()
        fake_google = _fake_google_modules({
            "email": "victim-admin@example.com",
            "email_verified": True,
            "name": "Real Admin",
            "sub": "google-sub-real-admin",
        })
        with patch.dict(sys.modules, fake_google):
            response = victim_client.post(
                "/api/auth/google/",
                data=json.dumps({"credential": "fake-token"}),
                content_type="application/json",
            )
        self.assertEqual(response.status_code, 409)
        pending.refresh_from_db()
        self.assertIsNone(pending.user_id)
        self.assertEqual(victim_client.get("/api/admin/overview/").status_code, 401)

    def test_movzen_002_cross_site_cookies_not_overwritten_and_csrf_header_exposed(self):
        import config.settings as settings_mod

        prev_cross = os.environ.get("MOVEZEN_CROSS_SITE_COOKIES")
        prev_debug = os.environ.get("DJANGO_DEBUG")
        try:
            os.environ["MOVEZEN_CROSS_SITE_COOKIES"] = "true"
            os.environ["DJANGO_DEBUG"] = "true"
            importlib.reload(settings_mod)
            self.assertTrue(settings_mod.CROSS_SITE_COOKIES)
            self.assertEqual(settings_mod.SESSION_COOKIE_SAMESITE, "None")
            self.assertEqual(settings_mod.CSRF_COOKIE_SAMESITE, "None")
            self.assertTrue(settings_mod.SESSION_COOKIE_SECURE)
            self.assertTrue(settings_mod.CSRF_COOKIE_SECURE)
        finally:
            if prev_cross is None:
                os.environ.pop("MOVEZEN_CROSS_SITE_COOKIES", None)
            else:
                os.environ["MOVEZEN_CROSS_SITE_COOKIES"] = prev_cross
            if prev_debug is None:
                os.environ.pop("DJANGO_DEBUG", None)
            else:
                os.environ["DJANGO_DEBUG"] = prev_debug
            importlib.reload(settings_mod)

        response = self.client.get("/api/auth/session/")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get("X-CSRFToken"))

    def test_movzen_004_security_headers_present(self):
        response = self.client.get("/api/auth/session/")
        self.assertEqual(response.get("X-Frame-Options"), "DENY")
        self.assertEqual(response.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(response.get("Referrer-Policy"), "strict-origin-when-cross-origin")

    @override_settings(MOVZEN_RATE_LIMIT_ENABLED=True)
    @patch("movies.rate_limit.time.time", return_value=1_700_000_000.0)
    def test_movzen_005_login_rate_limiting_returns_429(self, _clock):
        for _ in range(15):
            res = self.client.post(
                "/api/auth/login/",
                data=json.dumps({"email": "nope@example.com", "password": "wrong"}),
                content_type="application/json",
            )
            self.assertEqual(res.status_code, 401)
        blocked = self.client.post(
            "/api/auth/login/",
            data=json.dumps({"email": "nope@example.com", "password": "wrong"}),
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 429)
        self.assertTrue(blocked.get("Retry-After"))

    def test_movzen_006_title_normalization_genre_cleanup_and_display_hydration(self):
        self.assertEqual(normalize_movielens_title("Dark Knight, The (2008)"), ("The Dark Knight", "2008"))
        self.assertEqual(normalize_movielens_title("Good Day to Die Hard, A (2013)"), ("A Good Day to Die Hard", "2013"))
        self.assertEqual(normalize_movielens_title("American President, An (1995)"), ("An American President", "1995"))
        self.assertEqual(
            normalize_movielens_title("Fast Five (Fast and the Furious 5, The) (2011)"),
            ("Fast Five (The Fast and the Furious 5)", "2011"),
        )
        self.assertEqual(clean_genres("Action|IMAX|Sci-Fi|(no genres listed)"), ["Action", "Sci-Fi"])

        sample = [{
            "id": 27205,
            "title": "Inception",
            "release_date": "2010",
            "genre_names": ["Action"],
            "poster_path": None,
            "vote_average": 0,
            "score": 0.9,
        }]
        with override_settings(MOVZEN_HYDRATE_RECOMMENDATION_METADATA=True, TMDB_ACCESS_TOKEN="test-token"):
            with patch("movies.views._tmdb", return_value={
                "title": "Inception",
                "release_date": "2010-07-15",
                "poster_path": "/poster.jpg",
                "vote_average": 8.4,
                "genres": [{"id": 28, "name": "Action"}],
            }):
                hydrated = _hydrate_tmdb_cards(sample)
        self.assertEqual(hydrated[0]["poster_path"], "/poster.jpg")
        self.assertEqual(hydrated[0]["vote_average"], 8.4)
        self.assertEqual(hydrated[0]["score"], 0.9)

    def test_movzen_008_and_010_strict_string_and_phone_digit_validation(self):
        res_null = self.client.post(
            "/api/auth/signup/",
            data=json.dumps({"name": None, "email": "nullname@example.com", "password": "Cinema-night!2048"}),
            content_type="application/json",
        )
        self.assertEqual(res_null.status_code, 400)

        user = User.objects.create_user(username="u@example.com", email="u@example.com", password="Cinema-night!2048", first_name="User")
        self.client.force_login(user)
        res_phone = self.client.put(
            "/api/auth/profile/",
            data=json.dumps({"name": "User", "email": "u@example.com", "phone": "-------"}),
            content_type="application/json",
        )
        self.assertEqual(res_phone.status_code, 400)

        res_null_profile = self.client.put(
            "/api/auth/profile/",
            data=json.dumps({"name": None, "email": "u@example.com", "phone": ""}),
            content_type="application/json",
        )
        self.assertEqual(res_null_profile.status_code, 400)

    @patch("movies.views._tmdb")
    def test_movzen_015_and_025_series_rating_vote_floor_and_zero_id_rejected(self, tmdb):
        self.assertEqual(self.client.get("/api/movies/0/").status_code, 400)
        self.assertEqual(self.client.get("/api/series/0/").status_code, 400)
        self.assertEqual(self.client.get("/api/movies/0/similar/").status_code, 400)
        tmdb.assert_not_called()

        def tv_response(path, params=None):
            if path == "/genre/tv/list":
                return {"genres": [{"id": 18, "name": "Drama"}]}
            return {"page": 1, "results": [{"id": 1, "name": "Show", "genre_ids": [18]}], "total_pages": 1, "total_results": 1}

        tmdb.side_effect = tv_response
        res = self.client.get("/api/series/?view=top_rated&genre=18")
        self.assertEqual(res.status_code, 200)
        self.assertIn("public", res.get("Cache-Control", ""))
        discover_calls = [call.args[1] for call in tmdb.call_args_list if call.args[0] == "/discover/tv"]
        self.assertEqual(discover_calls[0].get("vote_count.gte"), 200)

    def test_movzen_018_payload_slimming_helpers(self):
        big_movie = {
            "title": "Demo",
            "credits": {
                "cast": [{"id": i} for i in range(50)],
                "crew": [{"id": i, "job": "Director"} for i in range(40)],
            },
            "images": {
                "backdrops": [{"file_path": f"/b{i}.jpg"} for i in range(60)],
                "posters": [{"file_path": f"/p{i}.jpg"} for i in range(60)],
                "logos": [{"file_path": f"/l{i}.jpg"} for i in range(40)],
            },
            "keywords": {"keywords": [{"id": i} for i in range(50)]},
            "reviews": {"results": [{"id": i} for i in range(15)]},
            "lists": {"results": [{"id": i} for i in range(20)]},
        }
        slim = _slim_movie_details(big_movie)
        self.assertEqual(len(slim["credits"]["cast"]), 24)
        self.assertEqual(len(slim["credits"]["crew"]), 24)
        self.assertEqual(len(slim["images"]["backdrops"]), 36)
        self.assertEqual(len(slim["images"]["posters"]), 36)
        self.assertEqual(len(slim["images"]["logos"]), 24)
        self.assertEqual(len(slim["keywords"]["keywords"]), 25)
        self.assertEqual(len(slim["reviews"]["results"]), 5)
        self.assertEqual(len(slim["lists"]["results"]), 6)

        providers = _slim_providers({"results": [{"provider_id": 8, "provider_name": "Netflix", "display_priorities": {"IN": 1, "US": 2}}]})
        self.assertNotIn("display_priorities", providers["results"][0])

    def test_movzen_021_admin_users_filters_before_pagination(self):
        admin = User.objects.create_user(username="adm@example.com", email="adm@example.com", password="Admin-Cinema!2048", first_name="Admin")
        AccountProfile.objects.create(user=admin, role=AccountRole.ADMIN, tier=AccountTier.FREE)
        WebsiteAdmin.objects.create(user=admin, email=admin.email, permissions=[ADMIN_READ_PERMISSION, ADMIN_MANAGE_TIER_PERMISSION])

        oldest = User.objects.create_user(username="old@example.com", email="old@example.com", password="Cinema-night!2048", first_name="Oldest Findme")
        AccountProfile.objects.create(user=oldest, role=AccountRole.MEMBER, tier=AccountTier.GOLD, phone="9998887776")

        newest = User.objects.create_user(username="new@example.com", email="new@example.com", password="Cinema-night!2048", first_name="Newest Other")
        AccountProfile.objects.create(user=newest, role=AccountRole.MEMBER, tier=AccountTier.FREE)

        self.client.force_login(admin)
        res = self.client.get("/api/admin/users/?query=findme&tier=gold&limit=1&page=1")
        self.assertEqual(res.status_code, 200)
        payload = res.json()
        self.assertEqual(payload["totalCount"], 1)
        self.assertEqual(payload["count"], 1)
        self.assertEqual(payload["results"][0]["email"], "old@example.com")
        self.assertFalse(payload["hasMore"])
        phone_res = self.client.get("/api/admin/users/?query=999888")
        self.assertEqual(phone_res.status_code, 200)
        self.assertEqual(phone_res.json()["count"], 1)
