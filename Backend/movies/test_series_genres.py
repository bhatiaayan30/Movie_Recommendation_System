from unittest.mock import patch

from django.test import SimpleTestCase


class SeriesGenreRegressionTests(SimpleTestCase):
    @patch("movies.views._tmdb")
    def test_five_digit_tv_genres_are_accepted(self, tmdb):
        def tv_response(path, params=None):
            if path == "/genre/tv/list":
                return {"genres": [{"id": 10765, "name": "Sci-Fi & Fantasy"}]}
            return {"page": 1, "results": [{"id": 1, "name": "Example", "genre_ids": [10765]}], "total_pages": 1, "total_results": 1}

        tmdb.side_effect = tv_response
        for genre in ("10765", "10759", "10751", "10768", "35", "18", "10765|18", "10765,18", "10759|10765"):
            with self.subTest(genre=genre):
                tmdb.reset_mock()
                response = self.client.get("/api/series/", {"view": "popular", "genre": genre})
                self.assertEqual(response.status_code, 200)
                self.assertTrue(any(call.args[0] == "/discover/tv" and call.args[1].get("with_genres") == genre for call in tmdb.call_args_list))

    @patch("movies.views._tmdb")
    def test_invalid_tv_genres_return_400(self, tmdb):
        for genre in ("abc", "10765|", "|18", "10765,,18", "10765;18", "10765 18", "-10765", "10765\n", "1234567"):
            with self.subTest(genre=genre):
                response = self.client.get("/api/series/", {"view": "popular", "genre": genre})
                self.assertEqual(response.status_code, 400)
                tmdb.assert_not_called()

    @patch("movies.views._tmdb")
    def test_five_digit_movie_genre_is_accepted_and_invalid_rejected(self, tmdb):
        def movie_response(path, params=None):
            if path == "/genre/movie/list":
                return {"genres": [{"id": 10770, "name": "TV Movie"}]}
            return {"page": 1, "results": [{"id": 2, "title": "Example", "genre_ids": [10770]}], "total_pages": 1, "total_results": 1}

        tmdb.side_effect = movie_response
        response = self.client.get("/api/movies/discover/", {"with_genres": "10770"})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(any(call.args[0] == "/discover/movie" and call.args[1].get("with_genres") == "10770" for call in tmdb.call_args_list))

        tmdb.reset_mock()
        bad = self.client.get("/api/movies/discover/", {"with_genres": "10770|"})
        self.assertEqual(bad.status_code, 400)
        tmdb.assert_not_called()

    @patch("movies.views._tmdb")
    def test_catalog_page_deduplicates_ids_across_tmdb_pages(self, tmdb):
        def paged_response(path, params=None):
            if path == "/genre/tv/list":
                return {"genres": [{"id": 10765, "name": "Sci-Fi & Fantasy"}]}
            page = (params or {}).get("page", 1)
            if page == 1:
                items = [{"id": i, "name": f"Show {i}", "genre_ids": [10765]} for i in range(1, 21)]
            else:
                # Simulate TMDB popularity drift repeating ids 19 and 20 at top of page 2.
                items = [{"id": i, "name": f"Show {i}", "genre_ids": [10765]} for i in range(19, 39)]
            return {"page": page, "results": items, "total_pages": 5, "total_results": 100}

        tmdb.side_effect = paged_response
        response = self.client.get("/api/series/", {"view": "popular", "genre": "10765"})
        self.assertEqual(response.status_code, 200)
        ids = [item["id"] for item in response.json()["results"]]
        self.assertEqual(len(ids), 30)
        self.assertEqual(len(set(ids)), 30)
        self.assertEqual(ids, list(range(1, 31)))
