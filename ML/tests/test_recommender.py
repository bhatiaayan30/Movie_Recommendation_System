import unittest

import numpy as np
import pandas as pd

from ML.recommender import fit_model, recommend, score_components, rank_movies, similar_movies


def sample_data():
    movies = pd.DataFrame(
        {
            "movieId": [10, 20, 30, 40],
            "title": ["Comedy (2000)", "Space (2010)", None, "Unrated (2020)"],
            "genres": ["Comedy|Drama", "Sci-Fi|Adventure", None, "Comedy"],
        }
    )
    ratings = pd.DataFrame(
        {
            "userId": [1, 1, 1, 2, 2, 2, 3, 3, 3],
            "movieId": [10, 20, 30] * 3,
            "rating": [5, 2, 3, 4, 5, 2, 4, 1, 5],
        }
    )
    links = pd.DataFrame({"movieId": [10, 20, 30, 40], "tmdbId": [100, 200, 300, 400]})
    return ratings, movies, links


class RecommenderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        ratings, movies, links = sample_data()
        cls.model = fit_model(ratings, movies, links=links, n_components=2)

    def test_invalid_links_and_inconsistent_artifact(self):
        from ML.recommender import validate_model
        ratings, movies, links = sample_data()
        links["tmdbId"] = [100.5, 100.8, 300, 400]
        model = fit_model(ratings, movies, links=links, n_components=2)
        self.assertEqual(model["tmdb_index"], {300: 30, 400: 40})
        for invalid in ({"factors": model["factors"][:-1]}, {"tmdb_index": {}}, {"weights": [1]}):
            with self.assertRaises(ValueError):
                validate_model({**model, **invalid})

    def test_default_policy_uses_popularity_for_cold_start(self):
        self.assertEqual(self.model["diversity"], 0.2)
        self.assertEqual(self.model["policy_version"], 1)
        self.assertEqual(recommend(self.model).movieId.tolist(), recommend(self.model, diversity=0).movieId.tolist())
        history = pd.DataFrame({"movieId": [10], "rating": [5]})
        self.assertEqual(recommend(self.model, history).movieId.tolist(),
                         recommend(self.model, history, diversity=0.2).movieId.tolist())

    def test_catalog_includes_unrated_movies_and_maps_tmdb_ids(self):
        self.assertEqual(len(self.model["movie_ids"]), 4)
        self.assertEqual(self.model["items"].set_index("movieId").loc[40, "tmdbId"], 400)
        result = recommend(self.model, n=4, diversity=0)
        self.assertIn(40, result.movieId.tolist())

    def test_ambiguous_tmdb_mapping_is_not_served_as_a_canonical_id(self):
        ratings, movies, links = sample_data()
        links.loc[links.movieId.isin([10, 20]), "tmdbId"] = 777
        model = fit_model(ratings, movies, links=links, n_components=2)
        self.assertNotIn(777, model["tmdb_index"])
        self.assertTrue(model["items"].loc[model["items"].movieId.isin([10, 20]), "tmdbId"].isna().all())

    def test_empty_and_genre_cold_start_return_unique_ranked_results(self):
        cold = recommend(self.model, n=3, diversity=0)
        genre = recommend(self.model, n=3, preferred_genres=["Comedy"], diversity=0.1)
        self.assertEqual(len(cold), 3)
        self.assertFalse(cold.movieId.duplicated().any())
        self.assertEqual(genre.iloc[0].movieId, 10)

    def test_explicit_genre_preference_changes_a_profile_with_history(self):
        history = pd.DataFrame({"movieId": [10], "rating": [5]})
        default = recommend(self.model, history, n=2, diversity=0)
        preferred = recommend(self.model, history, n=2, diversity=0, preferred_genres=["Sci-Fi"])
        self.assertEqual(default.iloc[0].movieId, 40)
        self.assertEqual(preferred.iloc[0].movieId, 20)

    def test_history_and_watched_exclusions_are_both_removed(self):
        history = pd.DataFrame({"movieId": [10], "rating": [5]})
        picks = recommend(self.model, history, n=4, diversity=0, excluded_ids=[20, 30])
        self.assertEqual(picks.movieId.tolist(), [40])

    def test_single_seed_is_excluded_and_duplicate_history_uses_last_rating(self):
        history = pd.DataFrame({"movieId": [10, 10], "rating": [2, 5]})
        components = score_components(self.model, history)
        picks = rank_movies(self.model, components, combine_scores(components), n=3, diversity=0)
        self.assertNotIn(10, picks.movieId.tolist())
        self.assertFalse(picks.movieId.duplicated().any())

    def test_ties_are_sorted_by_movie_id(self):
        components = score_components(self.model)
        picks = rank_movies(self.model, components, np.ones(4), n=4, diversity=0)
        self.assertEqual(picks.movieId.tolist(), [10, 20, 30, 40])

    def test_similarity_excludes_seed_and_returns_mapped_ids(self):
        picks = similar_movies(self.model, 10, n=3)
        self.assertNotIn(10, picks.movieId.tolist())
        self.assertTrue(picks.tmdbId.notna().all())

    def test_similarity_without_seed_features_returns_no_false_matches(self):
        movies = pd.DataFrame([{"movieId": 1, "title": "No year", "genres": None}, {"movieId": 2, "title": "Action (2000)", "genres": "Action"}])
        ratings = pd.DataFrame([{"userId": 1, "movieId": 1, "rating": 5}, {"userId": 1, "movieId": 2, "rating": 4}, {"userId": 2, "movieId": 1, "rating": 4}, {"userId": 2, "movieId": 2, "rating": 5}])
        model = fit_model(ratings, movies, n_components=1)
        self.assertTrue(similar_movies(model, 1, n=1).empty)

    def test_null_metadata_and_empty_feature_text_do_not_break_fit(self):
        ratings, movies, _ = sample_data()
        movies["title"] = None
        movies["genres"] = None
        model = fit_model(ratings, movies, n_components=2)
        self.assertEqual(len(recommend(model, n=2)), 2)

    def test_bad_training_and_history_ratings_are_rejected(self):
        ratings, movies, links = sample_data()
        ratings.loc[0, "rating"] = 10
        with self.assertRaisesRegex(ValueError, "between 0.5 and 5.0"):
            fit_model(ratings, movies, links=links, n_components=2)
        with self.assertRaisesRegex(ValueError, "between 0.5 and 5.0"):
            recommend(self.model, pd.DataFrame({"movieId": [10], "rating": [10]}))
        with self.assertRaisesRegex(ValueError, "missing or nonnumeric"):
            recommend(self.model, pd.DataFrame({"movieId": [None], "rating": [4]}))

    def test_empty_training_and_bad_recommendation_parameters_are_rejected(self):
        ratings, movies, links = sample_data()
        with self.assertRaisesRegex(ValueError, "empty"):
            fit_model(ratings.iloc[:0], movies, links=links)
        with self.assertRaises(ValueError):
            recommend(self.model, n=0)
        with self.assertRaises(ValueError):
            recommend(self.model, diversity=1.1)
        with self.assertRaises(ValueError):
            recommend(self.model, weights=[-1, 0, 0, 1])


def combine_scores(components):
    from ML.recommender import combine

    return combine(components)


if __name__ == "__main__":
    unittest.main()
