"""Sparse hybrid recommendations. Model IDs are MovieLens IDs; TMDB IDs are metadata."""

from __future__ import annotations

import re
from collections.abc import Iterable

import numpy as np
import pandas as pd
from scipy import sparse
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.preprocessing import normalize
from threadpoolctl import threadpool_limits


COMPONENTS = ("content", "collaborative", "factor", "popularity")
DEFAULT_WEIGHTS = (0.20, 0.40, 0.30, 0.10)
MODEL_VERSION = 3


def _genre_tokens(value: object) -> list[str]:
    if value is None or pd.isna(value):
        return []
    return [
        "genre_" + re.sub(r"\W+", "_", genre.strip().lower()).strip("_")
        for genre in str(value).split("|")
        if genre.strip() and genre.strip().lower() != "(no genres listed)"
    ]


def _scale(values: np.ndarray) -> np.ndarray:
    values = np.asarray(values, dtype=np.float32).ravel()
    if not len(values):
        return values
    values = np.nan_to_num(values, nan=0.0, posinf=0.0, neginf=0.0)
    span = float(values.max() - values.min())
    return (values - values.min()) / span if span > 1e-8 else np.zeros_like(values)


def _positive_scale(values: np.ndarray) -> np.ndarray:
    values = np.maximum(np.nan_to_num(np.asarray(values, dtype=np.float32).ravel()), 0)
    maximum = float(values.max()) if len(values) else 0.0
    return values / maximum if maximum > 1e-8 else np.zeros_like(values)


def _validated_ratings(ratings: pd.DataFrame) -> pd.DataFrame:
    if not isinstance(ratings, pd.DataFrame):
        raise ValueError("Ratings must be a pandas DataFrame.")
    required = {"userId", "movieId", "rating"}
    missing = required - set(ratings.columns)
    if missing:
        raise ValueError("Ratings are missing required columns: " + ", ".join(sorted(missing)) + ".")
    if ratings.empty:
        raise ValueError("Training ratings are empty.")

    result = ratings[["userId", "movieId", "rating"]].copy()
    for name in ("userId", "movieId", "rating"):
        result[name] = pd.to_numeric(result[name], errors="coerce")
    values = result[["userId", "movieId", "rating"]].to_numpy(dtype=np.float64)
    if not np.isfinite(values).all():
        raise ValueError("Ratings must contain finite user IDs, movie IDs, and ratings.")
    if (result[["userId", "movieId"]] <= 0).any().any():
        raise ValueError("User IDs and movie IDs must be positive integers.")
    if not np.equal(result["userId"], np.floor(result["userId"])).all() or not np.equal(result["movieId"], np.floor(result["movieId"])).all():
        raise ValueError("User IDs and movie IDs must be integers.")
    if not result["rating"].between(0.5, 5.0).all():
        raise ValueError("MovieLens ratings must be between 0.5 and 5.0.")
    result["userId"] = result["userId"].astype(np.int64)
    result["movieId"] = result["movieId"].astype(np.int64)
    result["rating"] = result["rating"].astype(np.float32)
    return result.drop_duplicates(["userId", "movieId"], keep="last").reset_index(drop=True)


def _validated_movies(movies: pd.DataFrame) -> pd.DataFrame:
    if not isinstance(movies, pd.DataFrame) or "movieId" not in movies.columns:
        raise ValueError("Movies must be a DataFrame with a movieId column.")
    result = movies.copy()
    result["movieId"] = pd.to_numeric(result["movieId"], errors="coerce")
    result = result.dropna(subset=["movieId"])
    result = result.loc[result["movieId"] > 0]
    result = result.loc[result["movieId"] == np.floor(result["movieId"])]
    result["movieId"] = result["movieId"].astype(np.int64)
    result = result.drop_duplicates("movieId", keep="first")
    if result.empty:
        raise ValueError("The movie catalog is empty.")
    if "title" not in result:
        result["title"] = ""
    if "genres" not in result:
        result["genres"] = ""
    result["title"] = result["title"].fillna("").astype(str)
    result["genres"] = result["genres"].fillna("").astype(str).replace("(no genres listed)", "")
    return result


def _tfidf(text: list[str]) -> tuple[sparse.csr_matrix, TfidfVectorizer | None]:
    if not text or not any(value.strip() for value in text):
        return sparse.csr_matrix((len(text), 0), dtype=np.float32), None
    vectorizer = TfidfVectorizer(token_pattern=r"(?u)\b\w+\b", dtype=np.float32)
    try:
        return vectorizer.fit_transform(text).tocsr(), vectorizer
    except ValueError as error:
        if "empty vocabulary" not in str(error).lower():
            raise
        return sparse.csr_matrix((len(text), 0), dtype=np.float32), None


def _attach_tmdb_ids(items: pd.DataFrame, links: pd.DataFrame | None) -> pd.DataFrame:
    if links is None:
        if "tmdbId" not in items:
            items["tmdbId"] = np.nan
        return items
    if not {"movieId", "tmdbId"}.issubset(links.columns):
        raise ValueError("The ID mapping must include movieId and tmdbId columns.")
    mapped = links[["movieId", "tmdbId"]].copy()
    mapped["movieId"] = pd.to_numeric(mapped["movieId"], errors="coerce")
    mapped["tmdbId"] = pd.to_numeric(mapped["tmdbId"], errors="coerce")
    mapped = mapped.dropna(subset=["movieId", "tmdbId"])
    mapped = mapped.loc[(mapped["movieId"] > 0) & (mapped["tmdbId"] > 0)]
    mapped = mapped.loc[(mapped % 1 == 0).all(axis=1)]
    mapped = mapped.drop_duplicates("movieId", keep="last")
    ambiguous = mapped["tmdbId"].duplicated(keep=False)
    mapped.loc[ambiguous, "tmdbId"] = np.nan
    return items.drop(columns=["tmdbId"], errors="ignore").merge(mapped, on="movieId", how="left", validate="one_to_one")


def fit_model(
    ratings: pd.DataFrame,
    movies: pd.DataFrame,
    links: pd.DataFrame | None = None,
    n_components: int = 32,
    seed: int = 42,
    metadata: pd.DataFrame | None = None,
) -> dict:
    """Fit a sparse hybrid over every catalog movie, including unrated items."""
    clean_ratings = _validated_ratings(ratings)
    catalog = _validated_movies(movies)
    if isinstance(n_components, bool) or not isinstance(n_components, (int, np.integer)) or n_components < 1:
        raise ValueError("n_components must be a positive integer.")

    ids = np.sort(catalog["movieId"].to_numpy(dtype=np.int64))
    index = {int(mid): row for row, mid in enumerate(ids)}
    unknown = ~clean_ratings["movieId"].isin(index)
    if unknown.any():
        raise ValueError("Every training movieId must exist in the movie catalog.")
    items = catalog.set_index("movieId").reindex(ids).reset_index()
    items = _attach_tmdb_ids(items, links)

    genres = items["genres"].astype(str)
    decades = items["title"].str.extract(r"\((\d{4})\)\s*$")[0]
    if metadata is not None:
        if "movieId" not in metadata or metadata["movieId"].duplicated().any():
            raise ValueError("Metadata must contain unique MovieLens movieId values.")
        extra = metadata.set_index("movieId").reindex(ids).fillna("")
    else:
        extra = pd.DataFrame(index=range(len(ids)))

    def features(value: str, year: object, row: pd.Series) -> str:
        tokens = _genre_tokens(value)
        if pd.notna(year):
            tokens.append("decade_" + str(int(year) // 10 * 10))
        for field, prefix in (("keywords", "keyword_"), ("directors", "director_")):
            for item_value in str(row.get(field, "")).split("|"):
                token = re.sub(r"\W+", "_", item_value.lower()).strip("_")
                if token:
                    tokens.append(prefix + token)
        words = re.findall(r"\b[a-z]{3,}\b", str(row.get("overview", "")).lower())
        tokens.extend("plot_" + word for word in words[:80] if word not in ENGLISH_STOP_WORDS)
        return " ".join(tokens)

    feature_text = [features(genre, year, row) for genre, year, (_, row) in zip(genres, decades, extra.iterrows())]
    content, vectorizer = _tfidf(feature_text)
    legacy_content, _ = _tfidf([genre.replace("|", " ") for genre in genres])

    users = np.sort(clean_ratings["userId"].unique())
    user_index = {int(uid): column for column, uid in enumerate(users)}
    item_rows = clean_ratings["movieId"].map(index).to_numpy(dtype=np.int64)
    user_cols = clean_ratings["userId"].map(user_index).to_numpy(dtype=np.int64)
    values = clean_ratings["rating"].to_numpy(dtype=np.float32)

    positive = values > 3
    collaborative = sparse.csr_matrix(
        (values[positive] - 3, (item_rows[positive], user_cols[positive])),
        shape=(len(ids), len(users)),
        dtype=np.float32,
    )
    collaborative = normalize(collaborative, norm="l2", axis=1).tocsr()

    stats = clean_ratings.groupby("movieId")["rating"].agg(["count", "mean"]).reindex(ids)
    stats["count"] = stats["count"].fillna(0)
    global_mean = float(clean_ratings["rating"].mean())
    stats["mean"] = stats["mean"].fillna(global_mean)
    popularity = ((stats["count"] * stats["mean"] + 20 * global_mean) / (stats["count"] + 20)).to_numpy(dtype=np.float32)

    residuals = values - popularity[item_rows]
    matrix = sparse.csr_matrix(
        (residuals, (user_cols, item_rows)),
        shape=(len(users), len(ids)),
        dtype=np.float32,
    )
    dimensions = min(int(n_components), len(users) - 1, len(ids) - 1)
    if dimensions < 1:
        raise ValueError("At least two users and two catalog movies are needed.")
    svd = TruncatedSVD(n_components=dimensions, n_iter=5, random_state=seed)
    with threadpool_limits(limits=2):
        svd.fit(matrix)

    tmdb_ids = pd.to_numeric(items["tmdbId"], errors="coerce").to_numpy(dtype=np.float64)
    tmdb_index = {int(value): int(mid) for mid, value in zip(ids, tmdb_ids) if np.isfinite(value)}
    model = {
        "movie_ids": ids,
        "item_index": index,
        "tmdb_index": tmdb_index,
        "items": items,
        "content": content,
        "legacy_content": legacy_content,
        "vectorizer": vectorizer,
        "collaborative": collaborative,
        "popularity": popularity,
        "factors": svd.components_.T.copy(),
        "global_mean": global_mean,
        "weights": DEFAULT_WEIGHTS,
        "diversity": 0.20,
        "policy_version": 1,
        "cold_diversity": 0.0,
        "version": MODEL_VERSION,
        "metadata_enriched": metadata is not None,
    }

    validate_model(model)
    return model


def validate_model(model):
    """Check all serving invariants before saving or publishing a cache entry."""
    if not isinstance(model, dict) or model.get("version") != MODEL_VERSION:
        raise ValueError("Unsupported recommendation model version.")
    items = model["items"]
    ids = model["movie_ids"]
    size = len(ids)
    if not {"movieId", "tmdbId", "genres", "title"}.issubset(items) or not size:
        raise ValueError("Incomplete movie catalog.")
    if (not np.array_equal(items["movieId"], ids) or not np.isfinite(ids).all()
            or (ids <= 0).any() or (ids % 1).any() or len(set(ids)) != size
            or model["item_index"] != {int(mid): i for i, mid in enumerate(ids)}):
        raise ValueError("Invalid movie index.")
    linked = items.dropna(subset=["tmdbId"])
    tmdb = linked["tmdbId"].to_numpy(dtype=float)
    if (not np.isfinite(tmdb).all() or (tmdb <= 0).any() or (tmdb % 1).any()
            or len(set(tmdb)) != len(tmdb) or model["tmdb_index"] != dict(zip(tmdb, linked["movieId"]))):
        raise ValueError("Invalid TMDB mapping.")
    for key in ("content", "legacy_content", "collaborative", "factors", "popularity"):
        matrix = model[key]
        if (matrix.shape[0] != size or matrix.ndim != (1 if key == "popularity" else 2)
                or not np.isfinite(matrix.data if sparse.issparse(matrix) else matrix).all()):
            raise ValueError("Invalid ranking matrix " + key)
    if model["vectorizer"] is not None and len(model["vectorizer"].vocabulary_) != model["content"].shape[1]:
        raise ValueError("Vocabulary mismatch.")
    weights = np.asarray(model["weights"], dtype=float)
    if (weights.shape != (4,) or not np.isfinite(weights).all() or (weights < 0).any()
            or weights.sum() <= 0 or not 0 <= model["diversity"] <= 1
            or not 0 <= model.get("cold_diversity", 0) <= 1 or model.get("policy_version", 1) != 1):
        raise ValueError("Invalid ranking policy.")


def policy_diversity(model, components):
    if not components["has_history"] and not components["has_genres"]:
        return model.get("cold_diversity", 0.0)
    return model["diversity"]


def _normalise_ids(ids: Iterable[int] | None) -> set[int]:
    if ids is None:
        return set()
    if isinstance(ids, (str, bytes)):
        raise ValueError("Excluded IDs must be an iterable of positive integers.")
    result: set[int] = set()
    try:
        for value in ids:
            number = float(value)
            if not np.isfinite(number) or number <= 0 or number != int(number):
                raise ValueError
            result.add(int(number))
    except (TypeError, ValueError, OverflowError) as error:
        raise ValueError("Excluded IDs must be positive integers.") from error
    return result


def _normalise_history(history: pd.DataFrame | None) -> pd.DataFrame:
    if history is None:
        return pd.DataFrame({"movieId": pd.Series(dtype=np.int64), "rating": pd.Series(dtype=np.float32)})
    if not isinstance(history, pd.DataFrame) or not {"movieId", "rating"}.issubset(history.columns):
        raise ValueError("History must include movieId and rating columns.")
    result = history[["movieId", "rating"]].copy()
    result["movieId"] = pd.to_numeric(result["movieId"], errors="coerce")
    result["rating"] = pd.to_numeric(result["rating"], errors="coerce")
    if result["movieId"].isna().any() or result["rating"].isna().any():
        raise ValueError("History must not contain missing or nonnumeric movie IDs or ratings.")
    if not np.isfinite(result[["movieId", "rating"]].to_numpy(dtype=np.float64)).all():
        raise ValueError("History IDs and ratings must be finite numbers.")
    if not np.equal(result["movieId"], np.floor(result["movieId"])).all() or (result["movieId"] <= 0).any():
        raise ValueError("History movie IDs must be positive integers.")
    if not result["rating"].between(0.5, 5.0).all():
        raise ValueError("MovieLens history ratings must be between 0.5 and 5.0.")
    result["movieId"] = result["movieId"].astype(np.int64)
    result["rating"] = result["rating"].astype(np.float32)
    return result.drop_duplicates("movieId", keep="last").reset_index(drop=True)


def score_components(
    model: dict,
    history: pd.DataFrame | None = None,
    preferred_genres: Iterable[str] = (),
    excluded_ids: Iterable[int] | None = None,
) -> dict:
    """Compute per-item scores and a union of rated/watched exclusions."""
    history = _normalise_history(history)
    index = model["item_index"]
    known = history.loc[history["movieId"].isin(index)].copy()
    idx = known["movieId"].map(index).to_numpy(dtype=np.int64)
    ratings = known["rating"].to_numpy(dtype=np.float32)

    popularity = _scale(model["popularity"])
    zeros = np.zeros_like(popularity)
    content = zeros.copy()
    collaborative = zeros.copy()
    factor = popularity.copy()
    legacy_content = zeros.copy()
    legacy_collaborative = zeros.copy()

    if len(idx):
        signed = ratings - 3
        content = _positive_scale(model["content"] @ (model["content"][idx].T @ signed)) if model["content"].shape[1] else zeros.copy()
        collaborative = _positive_scale(model["collaborative"] @ (model["collaborative"][idx].T @ signed))
        positive = ratings > 3
        if positive.any() and model["legacy_content"].shape[1]:
            positive_idx, weights = idx[positive], ratings[positive] - 3
            legacy_content = _scale(model["legacy_content"] @ (model["legacy_content"][positive_idx].T @ weights))
            legacy_collaborative = _scale(model["collaborative"] @ (model["collaborative"][positive_idx].T @ weights))
        factors = model["factors"]
        observed = factors[idx]
        residuals = ratings - model["popularity"][idx]
        ridge = np.eye(factors.shape[1], dtype=np.float32) * 0.1
        with threadpool_limits(limits=2):
            user_vector = np.linalg.solve(observed.T @ observed + ridge, observed.T @ residuals)
            factor = _scale(model["popularity"] + factors @ user_vector)

    genre_values = [preferred_genres] if isinstance(preferred_genres, str) else list(preferred_genres or ())
    if any(not isinstance(genre, str) for genre in genre_values):
        raise ValueError("Preferred genres must be strings.")
    genre_tokens = [token for genre in genre_values for token in _genre_tokens(genre)]
    has_genres = bool(genre_tokens and model["vectorizer"] is not None)
    if has_genres:
        query = model["vectorizer"].transform([" ".join(genre_tokens)])
        if query.nnz:
            genre_scores = _positive_scale((model["content"] @ query.T).toarray())
            content = _positive_scale(0.4 * content + 0.6 * genre_scores) if len(idx) else genre_scores
        else:
            has_genres = False

    seen = set(known["movieId"].astype(int))
    seen.update(_normalise_ids(excluded_ids))
    return {
        "content": content,
        "collaborative": collaborative,
        "factor": factor,
        "popularity": popularity,
        "legacy_content": legacy_content,
        "legacy_collaborative": legacy_collaborative,
        "has_history": bool(len(idx)),
        "has_genres": has_genres,
        "seen": seen,
    }


def combine(components: dict, weights: Iterable[float] = DEFAULT_WEIGHTS, method: str = "hybrid") -> np.ndarray:
    if method == "popular":
        return components["popularity"]
    if method == "legacy":
        return 0.45 * components["legacy_content"] + 0.40 * components["legacy_collaborative"] + 0.15 * components["popularity"]
    if method != "hybrid":
        raise ValueError("Unknown recommendation method.")
    weights = np.asarray(list(weights), dtype=np.float64)
    if weights.shape != (len(COMPONENTS),) or not np.isfinite(weights).all() or (weights < 0).any() or weights.sum() <= 0:
        raise ValueError("Provide four finite nonnegative weights with a positive sum.")
    if not components["has_history"]:
        if components["has_genres"]:
            return 0.7 * components["content"] + 0.3 * components["popularity"]
        return components["popularity"]
    hybrid = sum(weight * components[name] for weight, name in zip(weights / weights.sum(), COMPONENTS))
    if components["has_genres"]:
        return 0.75 * hybrid + 0.25 * components["content"]
    return hybrid


def _validated_n(n: int) -> int:
    if isinstance(n, bool) or not isinstance(n, (int, np.integer)) or n < 1:
        raise ValueError("n must be a positive integer.")
    return int(n)


def rank_movies(
    model: dict,
    components: dict,
    scores: np.ndarray,
    n: int = 10,
    diversity: float = 0.0,
    pool_size: int = 100,
) -> pd.DataFrame:
    """Rank unseen candidates and expose both relevance and rerank scores."""
    n = _validated_n(n)
    if not np.isfinite(diversity) or not 0 <= diversity <= 1:
        raise ValueError("diversity must be finite and between 0 and 1.")
    if isinstance(pool_size, bool) or not isinstance(pool_size, (int, np.integer)) or pool_size < 1:
        raise ValueError("pool_size must be a positive integer.")
    scores = np.asarray(scores, dtype=np.float32).ravel()
    ids = model["movie_ids"]
    if len(scores) != len(ids) or not np.isfinite(scores).all():
        raise ValueError("Scores must be finite and match the movie catalog.")

    candidates = np.flatnonzero(~np.isin(ids, list(components["seen"])))
    order = candidates[np.lexsort((ids[candidates], -scores[candidates]))]
    rerank_scores = scores[order].astype(np.float32).tolist()
    if diversity and len(order):
        pool = order[: max(n, int(pool_size))].tolist()
        selected: list[int] = []
        selected_rerank_scores: list[float] = []
        similarity = np.zeros(len(pool), dtype=np.float32)
        while pool and len(selected) < n:
            objective = (1 - diversity) * scores[pool] - diversity * similarity
            best = int(np.argmax(objective))
            selected.append(pool.pop(best))
            selected_rerank_scores.append(float(objective[best]))
            similarity = np.delete(similarity, best)
            if pool and model["content"].shape[1]:
                similarities = (model["content"][pool] @ model["content"][selected[-1]].T).toarray().ravel()
                similarity = np.maximum(similarity, similarities)
        order = np.asarray(selected, dtype=np.int64)
        rerank_scores = selected_rerank_scores

    chosen = order[:n]
    result = model["items"].iloc[chosen][["movieId", "title", "genres", "tmdbId"]].copy()
    result["score"] = scores[chosen]
    result["ranking_score"] = np.asarray(rerank_scores[: len(chosen)], dtype=np.float32)
    return result.reset_index(drop=True)


def recommend(
    model: dict,
    history: pd.DataFrame | None = None,
    n: int = 10,
    weights: Iterable[float] | None = None,
    diversity: float | None = None,
    preferred_genres: Iterable[str] = (),
    excluded_ids: Iterable[int] | None = None,
) -> pd.DataFrame:
    if weights is None:
        weights = model.get("weights", DEFAULT_WEIGHTS)
    components = score_components(model, history, preferred_genres, excluded_ids)
    if diversity is None:
        diversity = policy_diversity(model, components)
    return rank_movies(model, components, combine(components, weights), n=n, diversity=diversity)


def similar_movies(model: dict, movie_id: int, n: int = 10, excluded_ids: Iterable[int] | None = None) -> pd.DataFrame:
    """Return content-similar MovieLens items with deterministic tie-breaking."""
    n = _validated_n(n)
    if isinstance(movie_id, bool) or not isinstance(movie_id, (int, np.integer)) or int(movie_id) not in model["item_index"]:
        raise ValueError("The seed movie is not in this catalog.")
    seed_row = model["item_index"][int(movie_id)]
    excluded = _normalise_ids(excluded_ids) | {int(movie_id)}
    ids = model["movie_ids"]
    candidates = np.flatnonzero(~np.isin(ids, list(excluded)))
    if not model["content"].shape[1] or model["content"][seed_row].nnz == 0:
        return model["items"].iloc[[]][["movieId", "title", "genres", "tmdbId"]].assign(score=pd.Series(dtype=np.float32), ranking_score=pd.Series(dtype=np.float32))
    scores = (model["content"] @ model["content"][seed_row].T).toarray().ravel()
    candidates = candidates[scores[candidates] > 0]
    order = candidates[np.lexsort((ids[candidates], -scores[candidates]))][:n]
    result = model["items"].iloc[order][["movieId", "title", "genres", "tmdbId"]].copy()
    result["score"] = scores[order]
    result["ranking_score"] = scores[order]
    return result.reset_index(drop=True)
