import logging
import math
import re
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings
from django.core.cache import cache
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET

from .activity_views import _error
from .models import MovieActivity
from .rate_limit import rate_limit
from .recommendation_service import RecommendationUnavailable, recommend_for_activity, similar_for_tmdb

logger = logging.getLogger(__name__)
CARD_CACHE_TTL = 86400


def _limit(request):
    raw = request.GET.get("limit", "20")
    if not raw.isdigit() or not 1 <= int(raw) <= 50:
        raise ValueError("Limit must be a whole number from 1 to 50.")
    return int(raw)


def _fetch_card_summary(tmdb_id: int):
    cache_key = f"movezen:card:{tmdb_id}"
    try:
        cached = cache.get(cache_key)
    except Exception:
        cached = None
    if isinstance(cached, dict):
        return cached
    from .views import MovieServiceError, _tmdb

    try:
        payload = _tmdb(f"/movie/{tmdb_id}", {"language": "en-US"})
    except MovieServiceError:
        return None
    summary = {
        "title": payload.get("title") or "",
        "release_date": payload.get("release_date") or None,
        "poster_path": payload.get("poster_path") or None,
        "vote_average": float(payload.get("vote_average") or 0),
        "genre_names": [
            str(genre.get("name"))
            for genre in (payload.get("genres") or [])
            if isinstance(genre, dict) and genre.get("name")
        ],
    }
    try:
        cache.set(cache_key, summary, timeout=CARD_CACHE_TTL)
    except Exception:
        logger.debug("Card cache write failed for tmdb_id=%s", tmdb_id)
    return summary


def _hydrate_tmdb_cards(items):
    """Attach display-only TMDB posters/ratings without feeding TMDB back into ML."""
    if not items or not getattr(settings, "MOVZEN_HYDRATE_RECOMMENDATION_METADATA", True):
        return items
    if not getattr(settings, "TMDB_ACCESS_TOKEN", ""):
        return items
    ids = [int(item["id"]) for item in items if isinstance(item.get("id"), int) and item["id"] > 0]
    if not ids:
        return items

    summaries = {}
    missing = []
    for tmdb_id in ids:
        try:
            cached = cache.get(f"movezen:card:{tmdb_id}")
        except Exception:
            cached = None
        if isinstance(cached, dict):
            summaries[tmdb_id] = cached
        else:
            missing.append(tmdb_id)

    if missing:
        with ThreadPoolExecutor(max_workers=min(6, len(missing))) as pool:
            for tmdb_id, summary in zip(missing, pool.map(_fetch_card_summary, missing)):
                if summary is not None:
                    summaries[tmdb_id] = summary

    hydrated = []
    for item in items:
        summary = summaries.get(item.get("id"))
        if not summary:
            hydrated.append(item)
            continue
        merged = dict(item)
        if summary.get("title"):
            merged["title"] = summary["title"]
        if summary.get("release_date"):
            merged["release_date"] = summary["release_date"]
        if summary.get("poster_path"):
            merged["poster_path"] = summary["poster_path"]
        if summary.get("vote_average"):
            merged["vote_average"] = summary["vote_average"]
        if summary.get("genre_names"):
            merged["genre_names"] = summary["genre_names"]
        hydrated.append(merged)
    return hydrated


@never_cache
@require_GET
@rate_limit("recommendations", limit=30, window_seconds=60)
def personalized(request):
    if not request.user.is_authenticated:
        return _error("Sign in to load personalized recommendations.", 401)
    try:
        limit = _limit(request)
    except ValueError as error:
        return _error(str(error))
    raw_diversity = request.GET.get("diversity", "0.10")
    try:
        diversity = float(raw_diversity)
    except ValueError:
        return _error("Diversity must be a number from 0 to 0.6.")
    if not math.isfinite(diversity) or not 0 <= diversity <= 0.6:
        return _error("Diversity must be a number from 0 to 0.6.")
    raw_genres = request.GET.get("genres", "")
    preferred_genres = [part.strip() for part in raw_genres.split(",") if part.strip()]
    if len(preferred_genres) > 8 or any(len(value) > 50 or re.search(r"[\x00-\x1f]", value) for value in preferred_genres):
        return _error("Choose up to eight valid genre names.")
    activities = list(MovieActivity.objects.filter(user=request.user).only("tmdb_movie_id", "rating", "watched", "watchlist"))
    try:
        results = recommend_for_activity(activities, limit=limit, diversity=diversity, preferred_genres=preferred_genres)
    except RecommendationUnavailable as error:
        return JsonResponse({"detail": str(error)}, status=503)
    results = _hydrate_tmdb_cards(results)
    return JsonResponse({"results": results, "count": len(results), "personalized": True})


@require_GET
@rate_limit("similar", limit=60, window_seconds=60)
def similar(request, movie_id):
    if movie_id < 1:
        return _error("Movie ID must be a positive number.", 400)
    try:
        limit = _limit(request)
    except ValueError as error:
        return _error(str(error))
    try:
        results = similar_for_tmdb(movie_id, limit=limit)
        if results:
            hydrated = _hydrate_tmdb_cards(results)
            response = JsonResponse({"results": hydrated, "count": len(hydrated), "source": "movzen-content-model"})
            response["Cache-Control"] = "public, max-age=300"
            return response
    except RecommendationUnavailable:
        pass
    from .views import MovieServiceError, _tmdb
    try:
        payload = _tmdb(f"/movie/{movie_id}/similar", {"language": "en-US", "page": 1})
    except MovieServiceError as error:
        return JsonResponse({"detail": error.message}, status=error.status)
    trimmed = payload.get("results", [])[:limit]
    response = JsonResponse({"results": trimmed, "count": len(trimmed), "source": "tmdb"})
    response["Cache-Control"] = "public, max-age=300"
    return response
