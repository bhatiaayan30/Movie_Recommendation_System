"""Train and atomically publish the Movzen hybrid model artifact."""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

import joblib
import pandas as pd

if __package__:
    from .recommender import DEFAULT_WEIGHTS, MODEL_VERSION, fit_model
else:
    from recommender import DEFAULT_WEIGHTS, MODEL_VERSION, fit_model


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "Data"
LOCAL_RATINGS = DATA_DIR / "rating.csv"
SIBLING_RATINGS = ROOT.parent / "Movie_recommendation_system_Data" / "MovieLens 20M Dataset" / "rating.csv"
DEFAULT_RATINGS = LOCAL_RATINGS if LOCAL_RATINGS.exists() else SIBLING_RATINGS
DEFAULT_OUTPUT = ROOT / "ML" / "models" / "movzen_hybrid_v3.joblib"


def load_training_data(ratings_path: Path, movies_path: Path, links_path: Path, max_user_id: int | None) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    movies = pd.read_csv(movies_path, usecols=["movieId", "title", "genres"])
    movies = movies.dropna(subset=["movieId"]).drop_duplicates("movieId", keep="first")
    links = pd.read_csv(links_path, usecols=["movieId", "tmdbId"])
    valid_movie_ids = set(pd.to_numeric(movies["movieId"], errors="coerce").dropna().astype("int64"))

    parts: list[pd.DataFrame] = []
    for chunk in pd.read_csv(
        ratings_path,
        usecols=["userId", "movieId", "rating", "timestamp"],
        chunksize=250_000,
    ):
        if max_user_id is not None:
            chunk = chunk.loc[chunk["userId"] <= max_user_id].copy()
        if chunk.empty:
            continue
        numeric_timestamp = pd.to_numeric(chunk["timestamp"], errors="coerce")
        if numeric_timestamp.notna().all():
            chunk["timestamp"] = pd.to_datetime(numeric_timestamp, unit="s", utc=True, errors="coerce")
        else:
            chunk["timestamp"] = pd.to_datetime(chunk["timestamp"], format="mixed", utc=True, errors="coerce")
        chunk = chunk.dropna(subset=["userId", "movieId", "rating", "timestamp"])
        chunk = chunk.loc[chunk["rating"].between(0.5, 5.0) & chunk["movieId"].isin(valid_movie_ids)]
        if not chunk.empty:
            parts.append(chunk)
    if not parts:
        raise ValueError("No usable MovieLens ratings were found. Check the dataset paths and user limit.")
    ratings = (
        pd.concat(parts, ignore_index=True)
        .sort_values("timestamp", kind="stable")
        .drop_duplicates(["userId", "movieId"], keep="last")
        .reset_index(drop=True)
    )
    if ratings.empty:
        raise ValueError("No valid ratings remain after preprocessing.")
    return ratings, movies, links


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ratings", type=Path, default=DEFAULT_RATINGS, help="MovieLens rating.csv path")
    parser.add_argument("--movies", type=Path, default=DATA_DIR / "movie.csv", help="MovieLens movie.csv path")
    parser.add_argument("--links", type=Path, default=DATA_DIR / "link.csv", help="MovieLens link.csv path")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Output joblib artifact path")
    parser.add_argument("--max-user-id", type=int, default=5000, help="Bound memory use; pass 0 to include all users")
    parser.add_argument("--factors", type=int, default=32, help="Truncated SVD dimensions")
    parser.add_argument("--seed", type=int, default=42, help="Deterministic SVD seed")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    for path in (args.ratings, args.movies, args.links):
        if not path.is_file():
            raise FileNotFoundError(f"Required dataset file not found: {path}")
    if args.max_user_id < 0:
        raise ValueError("--max-user-id must be zero or a positive user ID.")
    limit = None if args.max_user_id == 0 else args.max_user_id
    started = time.perf_counter()
    ratings, movies, links = load_training_data(args.ratings, args.movies, args.links, limit)
    data_seconds = time.perf_counter() - started
    fit_started = time.perf_counter()
    model = fit_model(ratings, movies, links=links, n_components=args.factors, seed=args.seed)
    fit_seconds = time.perf_counter() - fit_started
    model["training_metadata"] = {
        "version": MODEL_VERSION,
        "ratings_path": str(args.ratings.resolve()),
        "movies_path": str(args.movies.resolve()),
        "links_path": str(args.links.resolve()),
        "user_limit": limit,
        "users": int(ratings["userId"].nunique()),
        "ratings": int(len(ratings)),
        "catalog_movies": int(len(model["movie_ids"])),
        "mapped_tmdb_movies": int(pd.to_numeric(model["items"]["tmdbId"], errors="coerce").notna().sum()),
        "factors": int(model["factors"].shape[1]),
        "weights": list(DEFAULT_WEIGHTS),
        "diversity": model["diversity"],
        "cold_diversity": model["cold_diversity"],
        "policy_version": model["policy_version"],
        "data_seconds": round(data_seconds, 3),
        "fit_seconds": round(fit_seconds, 3),
    }

    args.output.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.output.with_name(args.output.name + f".{os.getpid()}.tmp")
    try:
        joblib.dump(model, temporary, compress=3)
        temporary.replace(args.output)
    finally:
        temporary.unlink(missing_ok=True)
    print(json.dumps({"artifact": str(args.output.resolve()), **model["training_metadata"]}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
