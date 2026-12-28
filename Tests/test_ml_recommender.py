import json
import sys
import unittest
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ML"))
from recommender import fit_model, recommend
from collect_tmdb_metadata import make_row


class RecommenderTests(unittest.TestCase):
    def setUp(self):
        self.movies = pd.DataFrame({
            "movieId": [1, 2, 3, 4],
            "title": ["One (1991)", "Two (1992)", "Three (2001)", "Four (2005)"],
            "genres": ["Comedy", "Comedy", "Drama", "Drama"],
        })
        self.ratings = pd.DataFrame({
            "userId": [1, 1, 2, 2, 3, 3], "movieId": [1, 2, 2, 3, 3, 4],
            "rating": [5, 4, 4, 2, 5, 4],
        })

    def test_default_and_enriched_models(self):
        base = fit_model(self.ratings, self.movies, n_components=2)
        metadata = pd.DataFrame({"movieId": [1, 2], "keywords": ["space", "space"],
                                 "directors": ["A Director", "A Director"],
                                 "overview": ["A distant planet", "A distant planet"]})
        enriched = fit_model(self.ratings, self.movies, n_components=2, metadata=metadata)
        self.assertEqual(base["version"], 3)
        self.assertFalse(base["metadata_enriched"])
        self.assertEqual(enriched["version"], 3)
        self.assertTrue(enriched["metadata_enriched"])
        self.assertIn("keyword_space", enriched["vectorizer"].vocabulary_)
        self.assertNotIn("keyword_space", base["vectorizer"].vocabulary_)
        history = pd.DataFrame({"movieId": [1], "rating": [5]})
        result = recommend(enriched, history, n=3)
        self.assertEqual(len(result), 3)
        self.assertNotIn(1, result.movieId.tolist())

    def test_duplicate_metadata_rejected(self):
        with self.assertRaises(ValueError):
            fit_model(self.ratings, self.movies, metadata=pd.DataFrame({"movieId": [1, 1]}))

    def test_collector_extracts_features(self):
        row = make_row(1, 42, {"overview": "Plot", "keywords": {"keywords": [{"name": "space"}]},
                              "credits": {"crew": [{"name": "A", "job": "Director"},
                                                   {"name": "B", "job": "Writer"}]}})
        self.assertEqual(row["keywords"], "space")
        self.assertEqual(row["directors"], "A")
        self.assertEqual(row["tmdbId"], 42)

    def test_notebook_code_compiles(self):
        path = Path(__file__).resolve().parents[1] / "ml .ipynb"
        notebook = json.loads(path.read_text(encoding="utf-8"))
        for cell in notebook["cells"]:
            if cell["cell_type"] == "code":
                compile("".join(cell["source"]), str(path), "exec")


if __name__ == "__main__":
    unittest.main()
