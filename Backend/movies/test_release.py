import tempfile
import time
from pathlib import Path
from unittest.mock import patch

import joblib
from django.contrib.auth.models import User
from django.core.cache import cache
from django.db import IntegrityError
from django.db.models.query import QuerySet
from django.test import SimpleTestCase, TestCase, override_settings

from . import readiness, recommendation_service as service, recommendation_views as cards
from .activity_views import account_activity
from .models import AccountProfile, MovieActivity, WatchlistCollection, WebsiteAdmin


class SyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="reader@example.com", email="reader@example.com", first_name="Reader")
        self.client.force_login(self.user)

    def save(self, items, **options):
        return self.client.post("/api/activity/sync/", {"items": items, **options}, content_type="application/json")

    def read(self):
        return self.client.get("/api/activity/").json()

    def test_two_tabs_and_stale_replacement(self):
        start = self.read()
        for mid in (5, 6):
            self.assertEqual(self.save([{"id": mid, "rating": 8, "before": {"rating": None}}], patch=True).status_code, 200)
        self.assertEqual(self.save([], replace=True, revision=start["revision"]).status_code, 409)
        self.assertEqual(self.save([], replace=True).status_code, 409)
        self.assertEqual(self.save([], account="different").status_code, 409)
        self.assertEqual(self.save([{"id": 5, "rating": 4, "before": {"rating": None}}], patch=True).status_code, 409)
        self.assertEqual([row["id"] for row in self.read()["results"]], [5, 6])
        self.assertEqual(self.save([{"id": 5, "rating": None, "before": {"rating": 8}}], patch=True).status_code, 200)
        self.assertEqual([row["id"] for row in self.read()["results"]], [6])

    def test_replayed_batch_performs_no_writes_and_preserves_timestamps(self):
        batch = [{"id": mid, "rating": 8.7, "before": {"rating": None}} for mid in range(1, 101)]
        self.assertEqual(len(self.save(batch, patch=True).json()["changed"]), 100)
        original = self.read()
        with patch("movies.activity_views.InsertOne") as insert, patch("movies.activity_views.UpdateOne") as update:
            self.assertEqual(self.save(batch, patch=True).json(), {"changed": []})
            insert.assert_not_called()
            update.assert_not_called()
        self.assertEqual(original, self.read())

    def test_patch_does_not_clear_an_omitted_field(self):
        self.save([{"id": 2, "rating": 9}])
        edits = [{"id": 2, "watched": True, "watchedAt": 1700000000000,
                  "before": {"watched": False, "watchedAt": None}}]
        self.assertEqual(self.save(edits, patch=True).json()["changed"], [2])
        self.assertEqual(self.save(edits, patch=True).json()["changed"], [])
        self.assertEqual(self.read()["results"][0]["rating"], 9)
        self.assertEqual(self.save([{"id": 2, "watched": False, "before": {}}], patch=True).status_code, 400)

    def test_history_follows_watch_time_not_rating_time(self):
        self.save([{"id": 1, "watched": True, "watchedAt": 1700000000000},
                   {"id": 2, "watched": True, "watchedAt": 1600000000000}])
        result = self.save([{"id": 2, "rating": 8, "before": {"rating": None}}], patch=True)
        self.assertEqual(result.json()["changed"], [2])
        rows = self.read()["results"]
        self.assertEqual([row["id"] for row in rows], [1, 2])
        self.assertEqual(rows[1]["watchedAt"], 1600000000000)
        self.assertTrue(rows[1]["watched"])

    def put_lists(self, movies, **extra):
        body = {"lists": [{"id": "default", "name": "Saved", "movies": movies}], "lastListId": "default", **extra}
        return self.client.put("/api/watchlists/", body, content_type="application/json")

    def test_membership_needs_no_second_write_and_survives_activity_delete(self):
        with patch.object(MovieActivity.objects, "bulk_create", side_effect=IntegrityError("interrupted")) as write:
            response = self.put_lists([{"id": 1}])
            self.assertEqual(response.status_code, 200)
            write.assert_not_called()
        self.save([{"id": 1, "rating": 5}])
        self.client.delete("/api/activity/1/")
        self.assertTrue(self.read()["results"][0]["watchlist"])
        self.assertTrue(account_activity(self.user)[0].watchlist)
        self.assertEqual(self.put_lists([], revision=0).status_code, 409)
        self.assertEqual(self.put_lists([], revision=response.json()["revision"]).status_code, 200)
        self.assertEqual(self.read()["results"], [])

    def test_collection_failure_does_not_change_prior_membership(self):
        self.put_lists([{"id": 1}])
        with patch.object(QuerySet, "update", side_effect=IntegrityError("interrupted")):
            self.assertEqual(self.put_lists([], revision=1).status_code, 409)
        self.assertEqual(self.read()["results"][0]["id"], 1)

    def test_compact_catalog_and_boundaries(self):
        catalog = [{"id": i + 1, "title": "Film"} for i in range(5000)]
        response = self.put_lists(list(range(5000)), catalog=catalog)
        self.assertEqual(response.status_code, 200)
        movies = self.client.get("/api/watchlists/").json()["lists"][0]["movies"]
        self.assertEqual((len(movies), movies[-1]["id"]), (5000, 5000))
        compact = self.client.get("/api/watchlists/?compact=1").json()
        self.assertEqual(compact["lists"][0]["movies"][-1], 5000)
        self.assertEqual(compact["cardsById"]["5000"]["id"], 5000)
        self.assertEqual(self.put_lists([5000], catalog=catalog).status_code, 400)
        self.assertEqual(self.put_lists([], catalog=catalog + [{"id": 5001}]).status_code, 400)
        self.assertEqual(self.put_lists([], padding="x" * 2000000).status_code, 413)
        self.assertEqual(WatchlistCollection.objects.get(user=self.user).revision, 1)

    def test_profile_failure_at_either_step_restores_all_fields(self):
        AccountProfile.objects.create(user=self.user, phone="1234567", email_verified=True)
        WebsiteAdmin.objects.create(user=self.user, email=self.user.email)
        original = QuerySet.update
        def fail_admin(query, **kwargs):
            if query.model == WebsiteAdmin:
                raise IntegrityError("interrupted")
            return original(query, **kwargs)
        data = {"name": "Changed", "email": "new@example.com", "phone": "7654321"}
        for failure in (patch.object(AccountProfile.objects, "update_or_create", side_effect=IntegrityError("interrupted")),
                        patch.object(QuerySet, "update", fail_admin)):
            with failure, self.assertLogs("movies.auth_views", level="ERROR"):
                response = self.client.put("/api/auth/profile/", data, content_type="application/json")
            self.assertEqual(response.status_code, 503)
            self.user.refresh_from_db()
            self.assertEqual((self.user.first_name, self.user.email), ("Reader", "reader@example.com"))
            profile = AccountProfile.objects.get(user=self.user)
            self.assertTrue(profile.email_verified)
            self.assertEqual(profile.phone, "1234567")
            self.assertEqual(WebsiteAdmin.objects.get(user=self.user).email, self.user.email)

    def test_missing_profiles_are_not_queried_per_user(self):
        WebsiteAdmin.objects.create(user=self.user, email=self.user.email)
        User.objects.bulk_create([User(username=f"member{i}") for i in range(30)])
        original = QuerySet.get
        gets = []
        def count(query, *args, **kwargs):
            if query.model == AccountProfile:
                gets.append(1)
            return original(query, *args, **kwargs)
        with patch.object(QuerySet, "get", count):
            stats = self.client.get("/api/admin/overview/").json()["stats"]
        self.assertEqual(stats["byTier"]["free"], 31)
        self.assertEqual(stats["admins"], 1)
        self.assertLessEqual(len(gets), 2)


class CatalogTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    @patch("movies.views._tmdb")
    def test_no_progress_and_deadline(self, fetch):
        feed = {"results": [], "total_pages": 500, "total_results": 10000}
        fetch.return_value = feed
        path = "/api/movies/search/?query=test"
        self.assertTrue(self.client.get(path).json()["partial"])
        self.assertEqual(fetch.call_count, 1)
        fetch.side_effect = lambda *args: time.sleep(0.08) or feed
        with patch("movies.views.CATALOG_SECONDS", 0.005):
            self.assertEqual(self.client.get(path).status_code, 503)

    @patch("movies.views._tmdb")
    def test_adjacent_pages_and_direct_jump(self, fetch):
        def feed(path, params):
            if "genre" in path:
                return {"genres": []}
            page = params["page"]
            start = 1 if page == 1 else 19 + (page - 2) * 20
            return {"results": [{"id": i} for i in range(start, start + 20)], "total_pages": 10}
        fetch.side_effect = feed
        def ids(page):
            return [row["id"] for row in self.client.get("/api/series/", {"page": page}).json()["results"]]
        self.assertEqual(ids(1) + ids(2) + ids(3), list(range(1, 91)))
        self.assertEqual(ids(2), list(range(31, 61)))
        cache.clear()
        self.assertEqual(ids(2), list(range(31, 61)))
        cache.clear()
        self.assertEqual(ids(3), list(range(61, 91)))

    @override_settings(MOVZEN_HYDRATE_RECOMMENDATION_METADATA=True, TMDB_ACCESS_TOKEN="fixture")
    @patch("movies.views._tmdb")
    def test_bounded_malformed_and_warm_metadata(self, fetch):
        fetch.return_value = {"vote_average": "unknown", "poster_path": "/photo"}
        items = [{"id": i} for i in range(1, 51)]
        result = cards._hydrate_tmdb_cards(items)
        self.assertEqual(len(result), 50)
        self.assertEqual(result[0]["poster_path"], "/photo")
        self.assertLessEqual(fetch.call_count, 6)
        fetch.reset_mock()
        self.assertEqual(cards._hydrate_tmdb_cards(items[:1])[0]["poster_path"], "/photo")
        fetch.assert_not_called()

    @override_settings(MOVZEN_HYDRATE_RECOMMENDATION_METADATA=True, TMDB_ACCESS_TOKEN="fixture")
    def test_optional_cards_return_before_slow_metadata(self):
        from threading import Event
        release = Event()
        def slow(*args):
            release.wait(1)
            return {"title": "late"}
        try:
            with patch("movies.views._tmdb", side_effect=slow), patch.object(cards, "CARD_SECONDS", 0.01):
                items = [{"id": 441, "title": "base"}]
                self.assertEqual(cards._hydrate_tmdb_cards(items), items)
        finally:
            release.set()

    def test_bad_artifact_is_never_cached(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "broken.joblib"
            joblib.dump({"version": 3, "items": {}}, path)
            with override_settings(MOVZEN_MODEL_PATH=path):
                for _ in range(2):
                    with self.assertRaises(service.RecommendationUnavailable):
                        service.load_model()

    @override_settings(MOVZEN_REQUIRE_CATALOG=False, MOVZEN_REQUIRE_RECOMMENDATIONS=True)
    def test_readiness_recovers_and_liveness_is_independent(self):
        readiness._probes.clear()
        self.addCleanup(readiness._probes.clear)
        with patch.object(readiness, "PROBE_TTL", 0), patch.object(readiness, "check_database"), patch.object(
                readiness, "check_model", side_effect=[ValueError(), None]):
            first = self.client.get("/ready/")
            self.assertEqual(first.status_code, 503)
            self.assertEqual(first.json()["features"]["catalog"], "disabled")
            self.assertEqual(self.client.get("/").status_code, 200)
            self.assertEqual(self.client.get("/ready/").status_code, 200)
