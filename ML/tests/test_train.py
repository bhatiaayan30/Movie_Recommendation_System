import tempfile
import unittest
from pathlib import Path

import pandas as pd

from ML.train import load_training_data


class TrainingDataTests(unittest.TestCase):
    def test_bounded_user_filter_does_not_depend_on_rating_file_order(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            movies_path = root / "movie.csv"
            links_path = root / "link.csv"
            ratings_path = root / "rating.csv"
            pd.DataFrame([
                {"movieId": 1, "title": "One (2000)", "genres": "Drama"},
                {"movieId": 2, "title": "Two (2010)", "genres": "Comedy"},
            ]).to_csv(movies_path, index=False)
            pd.DataFrame([{"movieId": 1, "tmdbId": 101}, {"movieId": 2, "tmdbId": 102}]).to_csv(links_path, index=False)
            pd.DataFrame([
                {"userId": 7, "movieId": 1, "rating": 5, "timestamp": 100},
                {"userId": 2, "movieId": 2, "rating": 4, "timestamp": 200},
                {"userId": 6, "movieId": 1, "rating": 3, "timestamp": 300},
                {"userId": 1, "movieId": 2, "rating": 5, "timestamp": 400},
            ]).to_csv(ratings_path, index=False)
            ratings, movies, links = load_training_data(ratings_path, movies_path, links_path, max_user_id=3)
        self.assertEqual(set(ratings.userId), {1, 2})
        self.assertEqual(len(movies), 2)
        self.assertEqual(len(links), 2)


if __name__ == "__main__":
    unittest.main()
