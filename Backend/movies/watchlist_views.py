import re

from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from .activity_views import _body, _error, _movie_data, _movie_id
from .models import MovieActivity, WatchlistCollection


def _legacy_lists(user):
    movies = [{**(row.movie_data or {}), "id": row.tmdb_movie_id} for row in
              MovieActivity.objects.filter(user=user, watchlist=True).order_by("-updated_at")]
    return [{"id": "default", "name": "My watchlist", "movies": movies}]


@never_cache
@require_http_methods(["GET", "PUT"])
def watchlists(request):
    if not request.user.is_authenticated:
        return _error("Sign in to access your watchlists.", 401)
    collection = WatchlistCollection.objects.filter(user=request.user).first()
    if request.method == "GET":
        return JsonResponse({"lists": collection.lists if collection else _legacy_lists(request.user),
                             "lastListId": collection.last_list_id if collection else "default"})

    body = _body(request)
    lists = body.get("lists") if body else None
    last_id = body.get("lastListId") if body else None
    if not isinstance(lists, list) or not 1 <= len(lists) <= 50:
        return _error("Provide between 1 and 50 watchlists.")
    clean, ids, names, movies_by_id = [], set(), set(), {}
    for item in lists:
        if not isinstance(item, dict):
            return _error("Each watchlist must be an object.")
        list_id, name, movies = item.get("id"), item.get("name"), item.get("movies")
        if not isinstance(list_id, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", list_id) or list_id in ids:
            return _error("Watchlist IDs must be unique.")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 60 or name.strip().casefold() in names:
            return _error("Watchlist names must be unique and between 1 and 60 characters.")
        if not isinstance(movies, list) or len(movies) > 5000:
            return _error("Each watchlist can contain up to 5000 movies.")
        ids.add(list_id)
        names.add(name.strip().casefold())
        entries, seen = [], set()
        for movie in movies:
            movie_id = _movie_id(movie.get("id")) if isinstance(movie, dict) else None
            if movie_id is None or movie_id in seen:
                return _error("Movies must have unique valid IDs within each watchlist.")
            seen.add(movie_id)
            data = _movie_data(movie, movie_id)
            entries.append(data)
            movies_by_id[movie_id] = data
        clean.append({"id": list_id, "name": name.strip(), "movies": entries})
    if not isinstance(last_id, str) or last_id not in ids:
        return _error("Choose an existing watchlist.")
    if "default" not in ids or len(movies_by_id) > 5000:
        return _error("Keep the default watchlist and at most 5000 distinct movies.")
    with transaction.atomic():
        WatchlistCollection.objects.update_or_create(user=request.user, defaults={"lists": clean, "last_list_id": last_id})
        MovieActivity.objects.filter(user=request.user, watchlist=True).exclude(tmdb_movie_id__in=movies_by_id).update(watchlist=False)
        existing = {row.tmdb_movie_id: row for row in MovieActivity.objects.filter(user=request.user, tmdb_movie_id__in=movies_by_id)}
        new_rows, changed = [], []
        for movie_id, movie in movies_by_id.items():
            row = existing.get(movie_id)
            if row is None:
                new_rows.append(MovieActivity(user=request.user, tmdb_movie_id=movie_id, movie_data=movie, watchlist=True))
            elif not row.watchlist:
                row.watchlist = True
                row.updated_at = timezone.now()
                changed.append(row)
        MovieActivity.objects.bulk_create(new_rows)
        if changed:
            MovieActivity.objects.bulk_update(changed, ["watchlist", "updated_at"])
        MovieActivity.objects.filter(user=request.user, watchlist=False, watched=False, rating__isnull=True).delete()
    return JsonResponse({"lists": clean, "lastListId": last_id})
