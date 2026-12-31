import json
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from .models import MovieActivity, WatchlistCollection


class WatchlistAndRatingTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="watchlist-user")
        self.client.force_login(self.user)

    def send(self, method, path, body):
        return method(path, data=json.dumps(body), content_type="application/json")

    def test_decimal_rating_round_trip_and_validation(self):
        response = self.send(self.client.put, "/api/activity/12/", {"movie": {"title": "Film"}, "rating": 8.7})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["activity"]["rating"], 8.7)
        self.assertEqual(MovieActivity.objects.get(user=self.user, tmdb_movie_id=12).rating, Decimal("8.7"))
        self.assertEqual(self.client.get("/api/activity/").json()["results"][0]["rating"], 8.7)
        for rating in (0, 10.1, 7.25, True, "8.7"):
            self.assertEqual(self.send(self.client.put, "/api/activity/12/", {"rating": rating}).status_code, 400)
        self.client.logout()
        self.assertEqual(self.send(self.client.put, "/api/activity/12/", {"rating": 8.7}).status_code, 401)

    def test_legacy_lists_and_multiple_lists_persist_without_losing_ratings(self):
        MovieActivity.objects.create(user=self.user, tmdb_movie_id=12, movie_data={"title": "Film"}, watchlist=True, rating=Decimal("8.7"))
        legacy = self.client.get("/api/watchlists/").json()
        self.assertEqual(legacy["lists"][0]["movies"][0]["id"], 12)
        payload = {"lists": [legacy["lists"][0], {"id": "weekend", "name": "Weekend", "movies": [{"id": 12, "title": "Film"}, {"id": 13, "title": "Other"}]}], "lastListId": "weekend"}
        self.assertEqual(self.send(self.client.put, "/api/watchlists/", payload).status_code, 200)
        self.assertEqual(self.client.get("/api/watchlists/").json()["lastListId"], "weekend")
        self.assertEqual(MovieActivity.objects.get(user=self.user, tmdb_movie_id=12).rating, Decimal("8.7"))
        self.assertFalse(MovieActivity.objects.filter(user=self.user, tmdb_movie_id=13).exists())
        self.assertEqual({row["id"] for row in self.client.get("/api/activity/").json()["results"] if row["watchlist"]}, {12, 13})
        snapshot = self.client.get("/api/activity/").json()
        cleared = self.send(self.client.post, "/api/activity/sync/", {
            "items": [], "replace": True, "revision": snapshot["revision"],
        })
        self.assertEqual(cleared.status_code, 200)
        self.assertEqual({row["id"] for row in cleared.json()["results"] if row["watchlist"]}, {12, 13})
        self.assertTrue(all(row["rating"] is None for row in cleared.json()["results"]))
        payload["lists"][0]["movies"] = []
        payload["lists"][1]["movies"] = []
        payload["revision"] = self.client.get("/api/watchlists/").json()["revision"]
        self.assertEqual(self.send(self.client.put, "/api/watchlists/", payload).status_code, 200)
        self.assertEqual([r["id"] for r in self.client.get("/api/activity/").json()["results"] if r["watchlist"]], [])
        self.assertFalse(MovieActivity.objects.filter(user=self.user, tmdb_movie_id=13).exists())
        self.assertTrue(WatchlistCollection.objects.filter(user=self.user).exists())

    def test_list_validation_and_account_isolation(self):
        payload = {"lists": [{"id": "default", "name": "My watchlist", "movies": []}], "lastListId": "missing"}
        self.assertEqual(self.send(self.client.put, "/api/watchlists/", payload).status_code, 400)
        payload["lastListId"] = "default"
        payload["lists"].append({"id": "other", "name": "my watchlist", "movies": []})
        self.assertEqual(self.send(self.client.put, "/api/watchlists/", payload).status_code, 400)
        guest = Client()
        self.assertEqual(guest.get("/api/watchlists/").status_code, 401)
        self.assertEqual(self.send(guest.put, "/api/watchlists/", payload).status_code, 401)
