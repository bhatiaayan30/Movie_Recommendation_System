"""Compatibility entry point for training scripts and existing notebooks."""

import sys
from pathlib import Path

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from Backend.movies.recommender import (
    COMPONENTS, DEFAULT_WEIGHTS, MODEL_VERSION, combine, fit_model, policy_diversity,
    rank_movies, recommend, score_components, similar_movies, validate_model,
)

__all__ = [
    "COMPONENTS", "DEFAULT_WEIGHTS", "MODEL_VERSION", "combine", "fit_model",
    "policy_diversity", "rank_movies", "recommend", "score_components",
    "similar_movies", "validate_model",
]
