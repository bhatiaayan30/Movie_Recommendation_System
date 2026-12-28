"""Load and query the offline MovieLens hybrid model."""

from __future__ import annotations

import re
import sys
import threading
from pathlib import Path

from django.conf import settings


class RecommendationUnavailable(Exception):
    pass


_lock = threading.RLock()
_cached = None
_cached_signature = None
_cached_genre_map: dict[int, tuple[str, ...]] = {}

_TRAILING_YEAR_RE = re.compile(r"\s*\((\d{4})\)\s*$")
_INVERTED_ARTICLE_RE = re.compile(r"^(?P<body>.+?),\s*(?P<article>The|A|An)(?P<suffix>\s*:.*)?$")
_PAREN_ALIAS_RE = re.compile(r"\(([^()]+)\)")
_NON_GENRE_TOKENS = frozenset({"(no genres listed)", "imax"})


def normalize_movielens_title(raw_title: str) -> tuple[str, str | None]:
    """Extract release year and restore MovieLens inverted leading articles."""
    text = str(raw_title or "Untitled film").strip()
    if not text:
        return "Untitled film", None
    year_match = _TRAILING_YEAR_RE.search(text)
    release_year = year_match.group(1) if year_match else None
    if year_match:
        text = text[:year_match.start()].strip()

    def _fix_segment(segment: str) -> str:
        match = _INVERTED_ARTICLE_RE.match(segment.strip())
        if not match:
            return segment.strip()
        article = match.group("article")
        body = match.group("body").strip()
        suffix = match.group("suffix") or ""
        return f"{article} {body}{suffix}"

    aliases: list[str] = []
    main_part = text
    # Fix inverted articles inside trailing parenthetical alternate titles as well.
    paren_match = list(_PAREN_ALIAS_RE.finditer(text))
    if paren_match:
        last = paren_match[-1]
        if last.end() == len(text):
            aliases.append(_fix_segment(last.group(1)))
            main_part = text[:last.start()].strip()

    normalized_main = _fix_segment(main_part) if main_part else text
    if aliases:
        alias = aliases[0]
        if alias.lower() != normalized_main.lower():
            return f"{normalized_main} ({alias})", release_year
    return normalized_main, release_year


def clean_genres(raw_genres) -> list[str]:
    result = []
    for part in str(raw_genres or "").split("|"):
        name = part.strip()
        if not name or name.lower() in _NON_GENRE_TOKENS:
            continue
        result.append(name)
    return result


def _build_genre_map(model) -> dict[int, tuple[str, ...]]:
    genre_map: dict[int, tuple[str, ...]] = {}
    items = model.get("items")
    if items is None:
        return genre_map
    for row in items[["movieId", "genres"]].itertuples(index=False, name=None):
        movie_id, raw_genres = row
        genre_map[int(movie_id)] = tuple(clean_genres(raw_genres))
    return genre_map


def load_model():
    global _cached, _cached_signature, _cached_genre_map
    path = Path(settings.MOVZEN_MODEL_PATH)
    if not path.is_file():
        raise RecommendationUnavailable("Personalized recommendations are not available yet.")
    try:
        stat = path.stat()
    except OSError as error:
        raise RecommendationUnavailable("The recommendation model artifact cannot be read.") from error
    signature = (str(path.resolve()), stat.st_mtime_ns, stat.st_size)
    with _lock:
        if _cached is not None and _cached_signature == signature:
            return _cached
        ml_path = str(Path(settings.BASE_DIR).parent / "ML")
        if ml_path not in sys.path:
            sys.path.insert(0, ml_path)
        try:
            import joblib
            model = joblib.load(path)
        except Exception as error:
            raise RecommendationUnavailable("The recommendation model could not be loaded.") from error
        if not isinstance(model, dict) or model.get("version") != 3:
            raise RecommendationUnavailable("The recommendation model artifact is out of date.")
        _cached, _cached_signature = model, signature
        _cached_genre_map = _build_genre_map(model)
        return model


def _profile_genres(model, history):
    liked = set()
    if not history:
        return liked
    genre_map = _cached_genre_map if model is _cached and _cached_genre_map else _build_genre_map(model)
    for entry in history:
        if entry["rating"] > 3.0:
            liked.update(genre_map.get(int(entry["movieId"]), ()))
    return liked


def _reason(genres, liked, preferred, has_history):
    selected = [part for part in genres if part in preferred]
    if selected:
        return "Matches your selected genre: " + ", ".join(selected[:2]) + "."
    overlap = [part for part in genres if part in liked]
    if overlap:
        return "Shares " + ", ".join(overlap[:2]) + " with movies you rated highly."
    return "Ranked from the movies you rated." if has_history else "A popular pick from the Movzen catalog."


def recommend_for_activity(activities, limit=20, diversity=0.10, preferred_genres=()):
    import pandas as pd

    model = load_model()
    tmdb_to_movie = model.get("tmdb_index", {})
    history_rows = []
    excluded = set()
    for activity in activities:
        movie_id = tmdb_to_movie.get(int(activity.tmdb_movie_id))
        if movie_id is None:
            continue
        if activity.rating is not None:
            history_rows.append({"movieId": movie_id, "rating": float(activity.rating) / 2.0})
            excluded.add(movie_id)
        if activity.watched or activity.watchlist:
            excluded.add(movie_id)
    history = pd.DataFrame(history_rows, columns=["movieId", "rating"])
    liked_genres = _profile_genres(model, history_rows)
    preferred_genre_set = set(preferred_genres)
    try:
        import recommender

        components = recommender.score_components(model, history, preferred_genres, excluded)
        scores = recommender.combine(components, model.get("weights", recommender.DEFAULT_WEIGHTS))
        ranked = recommender.rank_movies(model, components, scores, n=max(limit * 3, limit), diversity=diversity)
    except (ValueError, KeyError, TypeError) as error:
        raise RecommendationUnavailable("The recommendation model could not score this profile.") from error

    result = []
    seen_tmdb = set()
    for row in ranked.to_dict("records"):
        tmdb_id = row.get("tmdbId")
        if pd.isna(tmdb_id):
            continue
        tmdb_id = int(tmdb_id)
        if tmdb_id in seen_tmdb:
            continue
        seen_tmdb.add(tmdb_id)
        title, release_year = normalize_movielens_title(row.get("title") or "Untitled film")
        genres = clean_genres(row.get("genres"))
        result.append({
            "id": tmdb_id,
            "title": title,
            "release_date": release_year,
            "genre_names": genres,
            "poster_path": None,
            "vote_average": 0,
            "score": float(row["score"]),
            "ranking_score": float(row["ranking_score"]),
            "reason": _reason(genres, liked_genres, preferred_genre_set, bool(history_rows)),
        })
        if len(result) >= limit:
            break
    return result


def similar_for_tmdb(tmdb_movie_id, limit=20):
    import pandas as pd

    model = load_model()
    ml_movie_id = model.get("tmdb_index", {}).get(int(tmdb_movie_id))
    if ml_movie_id is None:
        return []
    import recommender

    ranked = recommender.similar_movies(model, int(ml_movie_id), n=limit)
    result = []
    for row in ranked.to_dict("records"):
        if pd.isna(row.get("tmdbId")):
            continue
        title, release_year = normalize_movielens_title(row.get("title") or "Untitled film")
        result.append({
            "id": int(row["tmdbId"]),
            "title": title,
            "release_date": release_year,
            "genre_names": clean_genres(row.get("genres")),
            "poster_path": None,
            "vote_average": 0,
            "score": float(row["score"]),
        })
    return result
