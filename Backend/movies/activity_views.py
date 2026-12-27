import json
import math
import re
from datetime import datetime, timezone

from django.db import transaction
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import MovieActivity, WatchlistCollection


MAX_ACTIVITY_ITEMS = 5000
MAX_REQUEST_BYTES = 2_000_000


def _error(message, status=400):
    return JsonResponse({"detail": message}, status=status)


def _body(request):
    if len(request.body) > MAX_REQUEST_BYTES:
        return None
    try:
        value = json.loads(request.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) else None


def _movie_id(value):
    if isinstance(value, bool) or not isinstance(value, (int, str)) or not re.fullmatch(r"[1-9]\d{0,11}", str(value)):
        return None
    return int(value)


def _movie_data(value, movie_id):
    if not isinstance(value, dict):
        value = {}
    allowed = ("title", "name", "release_date", "first_air_date", "poster_path", "backdrop_path", "overview", "vote_average", "genre_names")
    clean = {}
    for key in allowed:
        item = value.get(key)
        if key == "genre_names":
            if isinstance(item, list):
                clean[key] = [str(part)[:80] for part in item[:20] if isinstance(part, (str, int, float))]
        elif isinstance(item, str):
            clean[key] = item[:1000]
        elif isinstance(item, (int, float)) and not isinstance(item, bool) and abs(item) <= 1_000_000_000_000 and (isinstance(item, int) or math.isfinite(item)):
            clean[key] = item
    return {"id": movie_id, **clean}


def _timestamp(value):
    if value is None:
        return None
    try:
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            number = float(value)
            if number <= 0 or number > 100_000_000_000_000:
                return None
            return datetime.fromtimestamp(number / 1000, tz=timezone.utc)
        if isinstance(value, str):
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=timezone.utc)
            return parsed
    except (ValueError, OverflowError, OSError):
        return None
    return None


def _serialise(activity):
    movie = dict(activity.movie_data or {})
    movie["id"] = activity.tmdb_movie_id
    return {
        "id": activity.tmdb_movie_id,
        "movie": movie,
        "watchlist": activity.watchlist,
        "watched": activity.watched,
        "watchedAt": int(activity.watched_at.timestamp() * 1000) if activity.watched_at else None,
        "rating": float(activity.rating) if activity.rating is not None else None,
        "updatedAt": int(activity.updated_at.timestamp() * 1000),
    }


def _listed_movies(user):
    collection = WatchlistCollection.objects.filter(user=user).first()
    if collection is None:
        return None
    return {int(movie["id"]): movie for group in collection.lists for movie in group["movies"]}


@never_cache
@require_GET
def activity_list(request):
    if not request.user.is_authenticated:
        return _error("Sign in to load your movie activity.", 401)
    items = [_serialise(item) for item in MovieActivity.objects.filter(user=request.user).order_by("-updated_at")]
    return JsonResponse({"results": items})


def _validated_item(value):
    if not isinstance(value, dict):
        return None, "Each activity item must be an object."
    movie_id = _movie_id(value.get("id", value.get("tmdb_movie_id")))
    if movie_id is None:
        return None, "Movie IDs must be positive TMDB IDs."
    rating = value.get("rating")
    if rating is not None and (isinstance(rating, bool) or not isinstance(rating, (int, float)) or not math.isfinite(rating) or not 1 <= rating <= 10 or abs(rating * 10 - round(rating * 10)) > 0.000001):
        return None, "Ratings must be from 1 to 10 in increments of 0.1."
    watchlist, watched = value.get("watchlist", False), value.get("watched", False)
    if not isinstance(watchlist, bool) or not isinstance(watched, bool):
        return None, "Watchlist and watched flags must be true or false."
    return {
        "tmdb_movie_id": movie_id,
        "movie_data": _movie_data(value.get("movie"), movie_id),
        "rating": rating,
        "watchlist": watchlist,
        "watched": watched,
        "watched_at": _timestamp(value.get("watchedAt")) if watched else None,
    }, None


@never_cache
@require_POST
def activity_sync(request):
    if not request.user.is_authenticated:
        return _error("Sign in to sync your movie activity.", 401)
    body = _body(request)
    items = body.get("items") if body else None
    replace = body.get("replace", False) if body else False
    if not isinstance(replace, bool):
        return _error("The replace field must be true or false.")
    if not isinstance(items, list) or len(items) > MAX_ACTIVITY_ITEMS:
        return _error(f"Send an items list with at most {MAX_ACTIVITY_ITEMS} movies.")
    validated = []
    seen = set()
    listed = _listed_movies(request.user)
    for raw in items:
        item, error = _validated_item(raw)
        if error:
            return _error(error)
        if item["tmdb_movie_id"] in seen:
            return _error("An activity sync cannot contain duplicate movie IDs.")
        seen.add(item["tmdb_movie_id"])
        if listed is not None:
            item["watchlist"] = item["tmdb_movie_id"] in listed
        if not item["watchlist"] and not item["watched"] and item["rating"] is None:
            continue
        validated.append(item)
    with transaction.atomic():
        if replace:
            retained = {item["tmdb_movie_id"] for item in validated} | set(listed or {})
            MovieActivity.objects.filter(user=request.user).exclude(tmdb_movie_id__in=retained).delete()
        for item in validated:
            existing = MovieActivity.objects.filter(user=request.user, tmdb_movie_id=item["tmdb_movie_id"]).first()
            if existing and not replace:
                item["watchlist"] = item["watchlist"] or existing.watchlist
                item["watched"] = item["watched"] or existing.watched
                item["rating"] = item["rating"] if item["rating"] is not None else existing.rating
                item["watched_at"] = item["watched_at"] or existing.watched_at
            MovieActivity.objects.update_or_create(
                user=request.user,
                tmdb_movie_id=item["tmdb_movie_id"],
                defaults={key: item[key] for key in ("movie_data", "rating", "watchlist", "watched", "watched_at")},
            )
    return JsonResponse({"results": [_serialise(item) for item in MovieActivity.objects.filter(user=request.user).order_by("-updated_at")]})


@never_cache
@require_http_methods(["PUT", "DELETE"])
def activity_detail(request, movie_id):
    if not request.user.is_authenticated:
        return _error("Sign in to update your movie activity.", 401)
    activity = MovieActivity.objects.filter(user=request.user, tmdb_movie_id=movie_id).first()
    if request.method == "DELETE":
        if activity:
            activity.delete()
        return JsonResponse({"removed": True})
    body = _body(request)
    if body is None:
        return _error("Send a valid JSON request.")
    body["id"] = movie_id
    item, error = _validated_item(body)
    if error:
        return _error(error)
    listed = _listed_movies(request.user)
    if listed is not None:
        item["watchlist"] = movie_id in listed
    if not item["watchlist"] and not item["watched"] and item["rating"] is None:
        if activity:
            activity.delete()
        return JsonResponse({"removed": True})
    activity, _ = MovieActivity.objects.update_or_create(
        user=request.user,
        tmdb_movie_id=movie_id,
        defaults={key: item[key] for key in ("movie_data", "rating", "watchlist", "watched", "watched_at")},
    )
    return JsonResponse({"activity": _serialise(activity)})
