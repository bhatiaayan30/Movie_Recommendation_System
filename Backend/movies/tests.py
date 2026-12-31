import json
from unittest.mock import patch

import pandas as pd
from django.contrib.auth.models import User
from django.test import Client, SimpleTestCase, TestCase, override_settings

from .models import MovieActivity


class RootStatusTests(SimpleTestCase):
    def test_root_returns_json_health_status(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok", "service": "movzen-api"})
        self.assertEqual(self.client.post("/").status_code, 405)


class AccountAuthTests(TestCase):
    @override_settings(GOOGLE_CLIENT_ID="movzen-test.apps.googleusercontent.com",
                       CORS_ALLOWED_ORIGINS=["https://app.example.test"],
                       CSRF_TRUSTED_ORIGINS=["https://app.example.test"])
    def test_cross_origin_login_rotates_header_for_immediate_logout(self):
        client = Client(enforce_csrf_checks=True, HTTP_ORIGIN="https://app.example.test")
        member = {"name": "Test Viewer", "email": "logout@example.test", "password": "Three-Films!831"}
        claims = {"sub": "verified-123", "email": "google-logout@example.test",
                  "name": "Test Member", "email_verified": True}
        for route, payload, expected in (("signup", member, 201), ("login", member, 200),
                                         ("google", {"access_token": "fixture"}, 200)):
            with self.subTest(route=route), patch("movies.auth_views._verify_google_access_token", return_value=claims):
                # A separate frontend origin can only read the exposed response header.
                before = client.get("/api/auth/session/")["X-CSRFToken"]
                response = client.post(f"/api/auth/{route}/", payload, content_type="application/json",
                                       HTTP_X_CSRFTOKEN=before)
                self.assertEqual(response.status_code, expected)
                self.assertIn("x-csrftoken", response["Access-Control-Expose-Headers"].lower())
                self.assertEqual(client.post("/api/auth/logout/", HTTP_X_CSRFTOKEN=before).status_code, 403)
                fresh = response.get("X-CSRFToken")
                self.assertTrue(fresh)
                self.assertEqual(client.post("/api/auth/logout/", HTTP_X_CSRFTOKEN=fresh).status_code, 200)
                self.assertFalse(client.get("/api/auth/session/").json()["authenticated"])

    def test_email_signup_creates_session_and_session_endpoint_reports_user(self):
        response = self.client.post(
            "/api/auth/signup/",
            data=json.dumps({"name": "Ayan User", "email": "ayan@example.com", "password": "Cinema-night!2048"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)


        self.assertTrue(response.json()["authenticated"])
        self.assertEqual(response.json()["user"]["email"], "ayan@example.com")
        session = self.client.get("/api/auth/session/")
        self.assertTrue(session.json()["authenticated"])
        self.assertEqual(session.json()["user"]["name"], "Ayan User")

    def test_email_login_rejects_wrong_password_and_accepts_correct_password(self):
        User.objects.create_user(username="ayan@example.com", email="ayan@example.com", password="Cinema-night!2048")
        body = json.dumps({"email": "ayan@example.com", "password": "wrong-password"})
        self.assertEqual(self.client.post("/api/auth/login/", body, content_type="application/json").status_code, 401)
        body = json.dumps({"email": "ayan@example.com", "password": "Cinema-night!2048"})
        response = self.client.post("/api/auth/login/", body, content_type="application/json")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["authenticated"])

    def test_signup_requires_minimum_length_uppercase_and_special_symbol(self):
        invalid_passwords = [
            "ShortA!",
            "lowercase1!",
            "Uppercase123",
        ]
        for index, password in enumerate(invalid_passwords):
            with self.subTest(password=password):
                response = self.client.post(
                    "/api/auth/signup/",
                    data=json.dumps({
                        "name": "Ayan User",
                        "email": f"weak{index}@example.com",
                        "password": password,
                    }),
                    content_type="application/json",
                )
                self.assertEqual(response.status_code, 400)
                self.assertNotIn(password, response.json()["detail"])

    def test_auth_responses_are_not_cacheable(self):
        response = self.client.get("/api/auth/session/")
        self.assertIn("no-store", response["Cache-Control"])

    def test_signed_in_profile_updates_persist_to_account(self):
        self.client.post(
            "/api/auth/signup/",
            data=json.dumps({"name": "Ayan User", "email": "ayan@example.com", "password": "Cinema-night!2048"}),
            content_type="application/json",
        )
        response = self.client.put(
            "/api/auth/profile/",
            data=json.dumps({"name": "Ayan Movzen", "email": "ayan.new@example.com", "phone": "+1 555 123 4567"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["name"], "Ayan Movzen")
        self.assertEqual(response.json()["user"]["email"], "ayan.new@example.com")
        self.assertEqual(response.json()["user"]["phone"], "+1 555 123 4567")
        self.assertTrue(User.objects.filter(username="ayan.new@example.com", email="ayan.new@example.com").exists())
        self.assertEqual(self.client.get("/api/auth/session/").json()["user"]["phone"], "+1 555 123 4567")

    def test_profile_update_rejects_invalid_phone_number(self):
        user = User.objects.create_user(username="ayan@example.com", email="ayan@example.com", password="Cinema-night!2048")
        self.client.force_login(user)
        response = self.client.put(
            "/api/auth/profile/",
            data=json.dumps({"name": "Ayan User", "email": "ayan@example.com", "phone": "not-a-phone"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)

    def test_mutating_auth_endpoint_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        body = json.dumps({"name": "Ayan User", "email": "ayan@example.com", "password": "Cinema-night!2048"})
        self.assertEqual(client.post("/api/auth/signup/", body, content_type="application/json").status_code, 403)
        client.get("/api/auth/session/")
        token = client.cookies["csrftoken"].value
        response = client.post("/api/auth/signup/", body, content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 201)
        profile = json.dumps({"name": "Ayan User", "email": "ayan@example.com", "phone": "+1 555 123 4567"})
        token = client.cookies["csrftoken"].value
        self.assertEqual(client.put("/api/auth/profile/", profile, content_type="application/json").status_code, 403)
        self.assertEqual(client.put("/api/auth/profile/", profile, content_type="application/json", HTTP_X_CSRFTOKEN=token).status_code, 200)
        activity = json.dumps({"id": 123, "movie": {"title": "Example"}, "watchlist": True})
        token = client.cookies["csrftoken"].value
        self.assertEqual(client.put("/api/activity/123/", activity, content_type="application/json").status_code, 403)
        self.assertEqual(client.put("/api/activity/123/", activity, content_type="application/json", HTTP_X_CSRFTOKEN=token).status_code, 200)


class FilmmakerSearchTests(TestCase):
    @patch("movies.views._tmdb")
    def test_people_search_uses_tmdb_person_search(self, tmdb):
        tmdb.return_value = {"page": 1, "results": [{"id": 525, "name": "Christopher Nolan", "known_for_department": "Directing"}]}
        response = self.client.get("/api/people/search/?query=Christopher%20Nolan")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["results"][0]["id"], 525)
        tmdb.assert_called_once_with("/search/person", {
            "query": "Christopher Nolan",
            "include_adult": "false",
            "page": 1,
        })

    @patch("movies.views._tmdb")
    def test_people_search_with_short_query_returns_empty_results(self, tmdb):
        response = self.client.get("/api/people/search/?query=n")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["results"], [])
        tmdb.assert_not_called()


class CatalogPaginationTests(TestCase):
    @staticmethod
    def paged_tmdb(path, params=None):
        if path == "/genre/movie/list":
            return {"genres": []}
        source_page = int((params or {}).get("page", 1))
        first_id = (source_page - 1) * 20 + 1
        return {
            "page": source_page,
            "results": [{"id": item_id, "title": f"Movie {item_id}"} for item_id in range(first_id, first_id + 20)],
            "total_pages": 500,
            "total_results": 25000,
        }

    @patch("movies.views._tmdb")
    def test_movie_catalog_composes_thirty_results_from_twenty_item_pages(self, tmdb):
        tmdb.side_effect = self.paged_tmdb
        response = self.client.get("/api/movies/discover/?page=1")
        payload = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(payload["results"]), 30)
        self.assertEqual([payload["results"][0]["id"], payload["results"][-1]["id"]], [1, 30])
        self.assertEqual(payload["total_results"], 10000)
        self.assertEqual(payload["total_pages"], 334)
        self.assertIn(("/discover/movie", "2"), [(call.args[0], str(call.args[1]["page"])) for call in tmdb.call_args_list if call.args[0] == "/discover/movie"])

    @patch("movies.views._tmdb")
    def test_last_movie_catalog_page_stops_at_tmdb_page_500(self, tmdb):
        tmdb.side_effect = self.paged_tmdb
        response = self.client.get("/api/movies/discover/?page=334")
        payload = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(payload["results"]), 10)
        self.assertEqual([item["id"] for item in payload["results"]], list(range(9991, 10001)))
        self.assertEqual(payload["total_pages"], 334)

    @patch("movies.views._tmdb")
    def test_movie_catalog_rejects_pages_beyond_upstream_limit(self, tmdb):
        response = self.client.get("/api/movies/discover/?page=335")
        self.assertEqual(response.status_code, 400)
        tmdb.assert_not_called()

    @patch("movies.views._tmdb")
    def test_series_catalog_uses_tv_discover_and_adds_tv_genre_names(self, tmdb):
        def tv_response(path, params=None):
            if path == "/genre/tv/list":
                return {"genres": [{"id": 18, "name": "Drama"}]}
            source_page = int((params or {}).get("page", 1))
            first_id = (source_page - 1) * 20 + 1
            return {
                "page": source_page,
                "results": [{"id": item_id, "name": f"Series {item_id}", "genre_ids": [18]} for item_id in range(first_id, first_id + 20)],
                "total_pages": 500,
                "total_results": 12000,
            }

        tmdb.side_effect = tv_response
        response = self.client.get("/api/series/?view=popular&genre=18&page=1")
        payload = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(payload["results"]), 30)
        self.assertEqual(payload["results"][0]["genre_names"], ["Drama"])
        self.assertEqual(payload["total_results"], 10000)
        source_pages = [call.args[1]["page"] for call in tmdb.call_args_list if call.args[0] == "/discover/tv"]
        self.assertEqual(source_pages, [1, 2])


class MovieActivityTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="movie-user", email="movie@example.com", password="Cinema-night!2048")
        self.client.force_login(self.user)

    def test_activity_is_private_and_round_trips_all_flags(self):
        response = self.client.put("/api/activity/123/", data=json.dumps({
            "movie": {"title": "Example", "overview": "x" * 2000, "poster_path": "/poster.jpg"},
            "watchlist": True,
            "watched": True,
            "watchedAt": 1_700_000_000_000,
            "rating": 8,
        }), content_type="application/json")
        self.assertEqual(response.status_code, 200)
        saved_movie = response.json()["activity"]["movie"]
        self.assertEqual({key: saved_movie[key] for key in ("id", "title", "poster_path")}, {"id": 123, "title": "Example", "poster_path": "/poster.jpg"})
        self.assertEqual(len(saved_movie["overview"]), 1000)
        self.assertEqual(self.client.get("/api/activity/").json()["results"][0]["rating"], 8)

        other = User.objects.create_user(username="other-user", email="other@example.com", password="Cinema-night!2048")
        other_client = Client()
        other_client.force_login(other)
        self.assertEqual(other_client.get("/api/activity/").json()["results"], [])

    def test_sync_merges_guest_data_and_replace_removes_cleared_items(self):
        MovieActivity.objects.create(user=self.user, tmdb_movie_id=1, watchlist=True, movie_data={"id": 1, "title": "Saved"})
        payload = {"items": [{"id": 1, "movie": {"title": "Saved"}, "watched": True, "rating": 9}], "replace": False}
        response = self.client.post("/api/activity/sync/", data=json.dumps(payload), content_type="application/json")
        self.assertEqual(response.status_code, 200)
        row = MovieActivity.objects.get(user=self.user, tmdb_movie_id=1)
        self.assertTrue(row.watchlist)
        self.assertTrue(row.watched)
        self.assertEqual(row.rating, 9)
        self.client.post("/api/activity/sync/", data=json.dumps({"items": [], "replace": True, "revision": response.json()["revision"]}), content_type="application/json")
        self.assertFalse(MovieActivity.objects.filter(user=self.user).exists())

    def test_activity_rejects_bad_ratings_duplicate_ids_and_malformed_payloads(self):
        for body in (
            {"id": 3, "rating": 11},
            {"items": [{"id": 4}, {"id": 4}]},
            {"items": [{"id": -2}]},
        ):
            path = "/api/activity/sync/" if "items" in body else "/api/activity/3/"
            method = self.client.post if "items" in body else self.client.put
            response = method(path, data=json.dumps(body), content_type="application/json")
            self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.post("/api/activity/sync/", data="{", content_type="application/json").status_code, 400)

    def test_guest_cannot_read_or_write_activity(self):
        client = Client()
        self.assertEqual(client.get("/api/activity/").status_code, 401)
        self.assertEqual(client.post("/api/activity/sync/", data="{}", content_type="application/json").status_code, 401)


class RecommendationEndpointTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.model = None
        cls.user = User.objects.create_user(username="recommender", email="recommender@example.com", password="Cinema-night!2048")
        movies = pd.DataFrame([
            {"movieId": 1, "title": "Action One (2000)", "genres": "Action|Adventure"},
            {"movieId": 2, "title": "Action Two (2010)", "genres": "Action|Adventure"},
            {"movieId": 3, "title": "Drama One (1990)", "genres": "Drama"},
            {"movieId": 4, "title": "Drama Two (2020)", "genres": "Drama"},
            {"movieId": 5, "title": "Comedy One (2005)", "genres": "Comedy"},
        ])
        ratings = pd.DataFrame([
            {"userId": 1, "movieId": 1, "rating": 5}, {"userId": 1, "movieId": 2, "rating": 4},
            {"userId": 2, "movieId": 1, "rating": 4}, {"userId": 2, "movieId": 3, "rating": 5},
            {"userId": 3, "movieId": 2, "rating": 5}, {"userId": 3, "movieId": 4, "rating": 4},
            {"userId": 4, "movieId": 3, "rating": 4}, {"userId": 4, "movieId": 5, "rating": 5},
        ])
        links = pd.DataFrame([{"movieId": mid, "tmdbId": 100 + mid} for mid in range(1, 6)])
        from . import recommender
        cls.model = recommender.fit_model(ratings, movies, links=links, n_components=2)

    def setUp(self):
        self.client.force_login(self.user)

    @override_settings(MOVZEN_HYDRATE_RECOMMENDATION_METADATA=False)
    @patch("movies.recommendation_service.load_model")
    def test_personalized_recommendations_exclude_rated_watched_and_watchlist_items(self, load_model):
        load_model.return_value = self.model
        MovieActivity.objects.create(user=self.user, tmdb_movie_id=101, rating=10, movie_data={"id": 101, "title": "rated"})
        MovieActivity.objects.create(user=self.user, tmdb_movie_id=102, watched=True, movie_data={"id": 102, "title": "watched"})
        MovieActivity.objects.create(user=self.user, tmdb_movie_id=103, watchlist=True, movie_data={"id": 103, "title": "saved"})
        response = self.client.get("/api/recommendations/?limit=2")
        self.assertEqual(response.status_code, 200)
        ids = [movie["id"] for movie in response.json()["results"]]
        self.assertTrue(ids)
        self.assertTrue(set(ids).isdisjoint({101, 102, 103}))
        self.assertTrue(all(movie["reason"] and "score" in movie for movie in response.json()["results"]))

    @override_settings(MOVZEN_HYDRATE_RECOMMENDATION_METADATA=False)
    @patch("movies.recommendation_service.load_model")
    def test_tmdb_account_rating_is_converted_to_movielens_scale(self, load_model):
        load_model.return_value = self.model
        MovieActivity.objects.create(user=self.user, tmdb_movie_id=101, rating=8, movie_data={"id": 101, "title": "Action One"})
        from . import recommender
        with patch("movies.recommender.score_components", wraps=recommender.score_components) as score_components:
            response = self.client.get("/api/recommendations/?limit=2&diversity=0")
        self.assertEqual(response.status_code, 200)
        history = score_components.call_args.args[1]
        self.assertEqual(history.iloc[0].rating, 4.0)

    def test_recommendations_require_authentication_and_validate_parameters(self):
        self.client.logout()
        self.assertEqual(self.client.get("/api/recommendations/").status_code, 401)
        self.client.force_login(self.user)
        self.assertEqual(self.client.get("/api/recommendations/?limit=51").status_code, 400)
        self.assertEqual(self.client.get("/api/recommendations/?diversity=NaN").status_code, 400)

    @patch("movies.views._tmdb")
    @patch("movies.recommendation_views.similar_for_tmdb", return_value=[])
    def test_similar_falls_back_to_tmdb_when_model_has_no_mapping(self, similar_for_tmdb_mock, tmdb):
        tmdb.return_value = {"results": [{"id": 8, "title": "Similar"}]}
        response = self.client.get("/api/movies/999/similar/?limit=1")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["source"], "tmdb")
        self.assertEqual(response.json()["results"][0]["id"], 8)
        similar_for_tmdb_mock.assert_called_once_with(999, limit=1)


class CatalogValidationEdgeTests(TestCase):
    @patch("movies.views._tmdb")
    def test_discover_rejects_impossible_or_reversed_dates_and_numeric_ranges(self, tmdb):
        for query in (
            "primary_release_date.gte=2024-02-30",
            "primary_release_date.gte=2025-01-01&primary_release_date.lte=2024-01-01",
            "with_runtime.gte=200&with_runtime.lte=120",
            "vote_average.gte=9&vote_average.lte=2",
        ):
            with self.subTest(query=query):
                self.assertEqual(self.client.get("/api/movies/discover/?" + query).status_code, 400)
        tmdb.assert_not_called()

    @patch("movies.views._tmdb")
    def test_series_rejects_impossible_dates_and_runtime_out_of_range(self, tmdb):
        for query in (
            "first_air_date.gte=2024-02-30",
            "with_runtime.gte=900",
            "with_runtime.gte=80&with_runtime.lte=40",
            "query=show&with_runtime.gte=bad",
        ):
            with self.subTest(query=query):
                self.assertEqual(self.client.get("/api/series/?" + query).status_code, 400)
        tmdb.assert_not_called()


class MovieCacheTests(TestCase):
    @override_settings(TMDB_ACCESS_TOKEN="test-token")
    @patch("movies.views.requests.get")
    def test_tmdb_cache_reuses_successful_response(self, get):
        from unittest.mock import Mock
        from django.core.cache import cache
        from movies.views import _tmdb
        cache.clear()
        response = Mock(ok=True, status_code=200)
        response.json.return_value = {"title": "Cached title"}
        get.return_value = response
        self.assertEqual(_tmdb("/movie/10", {"language": "en-US"}), {"title": "Cached title"})
        self.assertEqual(_tmdb("/movie/10", {"language": "en-US"}), {"title": "Cached title"})
        get.assert_called_once()

    @override_settings(TMDB_ACCESS_TOKEN="test-token")
    @patch("movies.views.cache.set", side_effect=RuntimeError("cache unavailable"))
    @patch("movies.views.cache.get", side_effect=RuntimeError("cache unavailable"))
    @patch("movies.views.requests.get")
    def test_tmdb_cache_failure_degrades_to_live_request(self, get, cache_get, cache_set):
        from unittest.mock import Mock
        from movies.views import _tmdb
        response = Mock(ok=True, status_code=200)
        response.json.return_value = {"title": "Live title"}
        get.return_value = response
        self.assertEqual(_tmdb("/movie/11", {}), {"title": "Live title"})
        get.assert_called_once()
        cache_get.assert_called_once()
        cache_set.assert_called_once()
