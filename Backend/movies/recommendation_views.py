import logging
import math
import re
from concurrent.futures import ThreadPoolExecutor, wait
from threading import Lock

from django.conf import settings
from django.core.cache import cache
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET

from .activity_views import _error, account_activity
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
    from .views import MovieServiceError, _tmdb

    try:
        payload = _tmdb(f"/movie/{tmdb_id}", {"language": "en-US"})
    except MovieServiceError:
        return None
    if not isinstance(payload, dict):
        return None
    try:
        vote = float(payload.get("vote_average") or 0)
    except (TypeError, ValueError, OverflowError):
        vote = 0
    summary = {
        "title": payload["title"] if isinstance(payload.get("title"), str) else "",
        "release_date": payload["release_date"] if isinstance(payload.get("release_date"), str) else None,
        "poster_path": payload["poster_path"] if isinstance(payload.get("poster_path"), str) else None,
        "vote_average": vote if 0 <= vote <= 10 else 0,
        "genre_names": [
            str(genre.get("name"))
            for genre in (payload["genres"] if isinstance(payload.get("genres"), list) else [])
            if isinstance(genre, dict) and genre.get("name")
        ],
    }
    try:
        cache.set(cache_key, summary, timeout=CARD_CACHE_TTL)
    except Exception:
        logger.debug("Card cache write failed for tmdb_id=%s", tmdb_id)
    return summary


CARD_SECONDS = 0.35
_card_pool = ThreadPoolExecutor(max_workers=6)
_card_lock = Lock()
_inflight = {}


def _card_future(mid):
    with _card_lock:
        if mid in _inflight:
            return _inflight[mid]
        if len(_inflight) >= 12:
            return None
        job = _inflight[mid] = _card_pool.submit(_fetch_card_summary, mid)

    def cleanup(_):
        with _card_lock:
            _inflight.pop(mid, None)

    job.add_done_callback(cleanup)
    return job


def _hydrate_tmdb_cards(items):
    """Attach display-only TMDB posters/ratings without feeding TMDB back into ML."""
    if not items or not getattr(settings, "MOVZEN_HYDRATE_RECOMMENDATION_METADATA", True):
        return items
    if not getattr(settings, "TMDB_ACCESS_TOKEN", ""):
        return items
    ids = [int(item["id"]) for item in items if isinstance(item.get("id"), int) and item["id"] > 0]
    if not ids:
        return items

    keys = {mid: f"movezen:card:{mid}" for mid in ids}
    try:
        cached = cache.get_many(list(keys.values()))
    except Exception:
        cached = {}
    summaries = {mid: cached[key] for mid, key in keys.items() if isinstance(cached.get(key), dict)}
    missing = [mid for mid in keys if mid not in summaries]
    jobs = {job: mid for mid in missing[:6] if (job := _card_future(mid)) is not None}
    if jobs:
        done, _ = wait(jobs, timeout=CARD_SECONDS)
        for job in done:
            try:
                summaries[jobs[job]] = job.result()
            except Exception:
                logger.warning("Card metadata unavailable", exc_info=True)

    hydrated = []
    for item in items:
        summary = summaries.get(item.get("id"))
        if not summary:
            hydrated.append(item)
            continue
        merged = dict(item)
        if isinstance(summary.get("title"), str) and summary["title"]:
            merged["title"] = summary["title"]
        if isinstance(summary.get("release_date"), str) and summary["release_date"]:
            merged["release_date"] = summary["release_date"]
        if isinstance(summary.get("poster_path"), str) and summary["poster_path"]:
            merged["poster_path"] = summary["poster_path"]
        if isinstance(summary.get("vote_average"), (int, float)) and 0 < summary["vote_average"] <= 10:
            merged["vote_average"] = summary["vote_average"]
        if isinstance(summary.get("genre_names"), list) and summary["genre_names"] and all(
                isinstance(genre, str) for genre in summary["genre_names"]):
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
    raw_diversity = request.GET.get("diversity")
    try:
        diversity = float(raw_diversity) if raw_diversity is not None else None
    except ValueError:
        return _error("Diversity must be a number from 0 to 0.6.")
    if diversity is not None and (not math.isfinite(diversity) or not 0 <= diversity <= 0.6):
        return _error("Diversity must be a number from 0 to 0.6.")
    raw_genres = request.GET.get("genres", "")
    preferred_genres = [part.strip() for part in raw_genres.split(",") if part.strip()]
    if len(preferred_genres) > 8 or any(len(value) > 50 or re.search(r"[\x00-\x1f]", value) for value in preferred_genres):
        return _error("Choose up to eight valid genre names.")
    activities = account_activity(request.user)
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
