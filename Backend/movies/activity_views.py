import hashlib
import json
import math
import re
from datetime import datetime, timezone

from decimal import Decimal

from bson import Decimal128
from django.db import connection
from pymongo import DeleteOne, InsertOne, UpdateOne
from pymongo.errors import BulkWriteError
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


def _expand_lists(collection):
    # Older collections embedded each movie in every list.
    return [{**group, "movies": [
        movie if isinstance(movie, dict) else collection.catalog[str(movie)]
        for movie in group["movies"]
    ]} for group in collection.lists]


def _listed_movies(user):
    collection = WatchlistCollection.objects.filter(user=user).first()
    if collection is None:
        return None
    if collection.catalog:
        return {int(key): value for key, value in collection.catalog.items()}
    return {int(movie["id"]): movie for group in _expand_lists(collection) for movie in group["movies"]}


def account_activity(user):
    """Project canonical list membership, including titles with no activity document."""
    listed = _listed_movies(user)
    rows = MovieActivity.objects.filter(user=user)
    if listed is None:
        return list(rows)
    result = []
    for row in rows:
        row.watchlist = listed.pop(row.tmdb_movie_id, None) is not None
        if row.watchlist or row.watched or row.rating is not None:
            result.append(row)
    for mid, movie in listed.items():
        result.append(MovieActivity(user=user, tmdb_movie_id=mid, movie_data=movie, watchlist=True,
                                    updated_at=datetime.fromtimestamp(0, timezone.utc)))
    return result


def _snapshot(rows):
    items = [_serialise(row) for row in rows]
    items.sort(key=lambda r: (-(r["watchedAt"] or 0), r["id"]))
    revision = hashlib.sha256(json.dumps(items, sort_keys=True).encode()).hexdigest()
    return {"results": items, "revision": revision}


@never_cache
@require_GET
def activity_list(request):
    if not request.user.is_authenticated:
        return _error("Sign in to load your movie activity.", 401)
    return JsonResponse(_snapshot(account_activity(request.user)))


def _validated_item(value):
    if not isinstance(value, dict):
        return None, "Each activity item must be an object."
    movie_id = _movie_id(value.get("id", value.get("tmdb_movie_id")))
    if movie_id is None:
        return None, "Movie IDs must be positive TMDB IDs."
    rating = value.get("rating")
    if rating is not None and (isinstance(rating, bool) or not isinstance(rating, (int, float)) or not 1 <= rating <= 10 or not math.isfinite(rating) or abs(rating * 10 - round(rating * 10)) > 0.000001):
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
    if body and body.get("account", str(request.user.pk)) != str(request.user.pk):
        return _error("Account changed. Reload to continue.", 409)
    items = body.get("items") if body else None
    replace = body.get("replace", False) if body else False
    if not isinstance(replace, bool):
        return _error("The replace field must be true or false.")
    if not isinstance(items, list) or len(items) > MAX_ACTIVITY_ITEMS:
        return _error(f"Send an items list with at most {MAX_ACTIVITY_ITEMS} movies.")
    patch = body.get("patch", False)
    if type(patch) is not bool or (patch and replace):
        return _error("Choose either field edits or replacement.")
    validated = {}
    for raw in items:
        item, error = _validated_item(raw)
        if error:
            return _error(error)
        mid = item["tmdb_movie_id"]
        if mid in validated:
            return _error("An activity sync cannot contain duplicate movie IDs.")
        if patch and not isinstance(raw.get("before"), dict):
            return _error("Field edits require the original values.")
        if patch and ("watched" in raw or "watchedAt" in raw):
            if "watched" not in raw or "watchedAt" not in raw or (
                    item["watched"] and item["watched_at"] is None) or (
                    not item["watched"] and raw["watchedAt"] is not None):
                return _error("Include a matching watched flag and watch date.")
        validated[mid] = (item, raw)

    user = request.user
    has_collection = WatchlistCollection.objects.filter(user=user).exists()
    rows = MovieActivity.objects.filter(user=user)
    if not replace:
        rows = rows.filter(tmdb_movie_id__in=list(validated))
    existing = {row.tmdb_movie_id: row for row in rows}
    conflict = "Activity changed elsewhere. Reload to reconcile your edits."
    if replace:
        if body.get("revision") != _snapshot(account_activity(user))["revision"]:
            return _error(conflict, 409)
        for mid in existing.keys() - validated.keys():
            validated[mid] = (_validated_item({"id": mid})[0], {})

    writes = []
    changed = []
    now = datetime.now(timezone.utc)
    for mid, (item, raw) in validated.items():
        old = existing.get(mid)
        previous = _serialise(old) if old else {"rating": None, "watched": False, "watchedAt": None}
        if old and "movie" not in raw:
            item["movie_data"] = old.movie_data
        if patch:
            for key, field in (("rating", "rating"), ("watched", "watched"), ("watchedAt", "watched_at")):
                if key not in raw:
                    item[field] = getattr(old, field) if old else item[field]
                elif key not in raw["before"] or previous[key] not in (raw["before"][key], raw.get(key)):
                    return _error(conflict, 409)
            item["watchlist"] = bool(old and old.watchlist)
        elif old and not replace:
            item["watchlist"] |= old.watchlist
            item["watched"] |= old.watched
            if item["rating"] is None:
                item["rating"] = previous["rating"]
            item["watched_at"] = old.watched_at or item["watched_at"]
        if has_collection:
            item["watchlist"] = False

        # Match the original fields as well as the timestamp (Mongo dates have
        # millisecond precision). Concurrent edits cannot silently win a race.
        if old:
            match = {"_id": old.pk, "user_id": user.pk, "updated_at": old.updated_at,
                     "rating": Decimal128(old.rating) if old.rating is not None else None,
                     "watched": old.watched, "watched_at": old.watched_at, "watchlist": old.watchlist}
        if item["rating"] is None and not item["watched"] and not item["watchlist"]:
            if old:
                writes.append(DeleteOne(match))
                changed.append(mid)
            continue
        unchanged = old and previous["rating"] == item["rating"] and all(
            item[key] == getattr(old, key) for key in ("watched", "watched_at", "watchlist", "movie_data")
        )
        if unchanged:
            continue
        if item["rating"] is not None:
            item["rating"] = Decimal128(Decimal(str(item["rating"])).quantize(Decimal("0.1")))
        if old:
            writes.append(UpdateOne(match, {"$set": {**item, "updated_at": now}}))
        else:
            writes.append(InsertOne({**item, "user_id": user.pk, "updated_at": now}))
        changed.append(mid)

    if writes:
        try:
            result = connection.get_collection(MovieActivity._meta.db_table).bulk_write(writes)
        except BulkWriteError as exc:
            if any(err["code"] == 11000 for err in exc.details["writeErrors"]):
                return _error(conflict, 409)
            raise
        if result.matched_count + result.deleted_count + result.inserted_count != len(writes):
            return _error(conflict, 409)
    if patch:
        return JsonResponse({"changed": changed})
    return JsonResponse(_snapshot(account_activity(user)))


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
        item["watchlist"] = False
    if not item["watchlist"] and not item["watched"] and item["rating"] is None:
        if activity:
            activity.delete()
        return JsonResponse({"removed": True})
    activity, _ = MovieActivity.objects.update_or_create(
        user=request.user,
        tmdb_movie_id=movie_id,
        defaults={key: item[key] for key in ("movie_data", "rating", "watchlist", "watched", "watched_at")},
    )
    if listed is not None:
        activity.watchlist = movie_id in listed
    return JsonResponse({"activity": _serialise(activity)})
