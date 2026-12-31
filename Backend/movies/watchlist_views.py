import re

from django.db import IntegrityError
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from .activity_views import _body, _error, _expand_lists, MAX_REQUEST_BYTES, _movie_data, _movie_id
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
        if collection and collection.catalog and request.GET.get("compact") == "1":
            return JsonResponse({"lists": collection.lists, "cardsById": collection.catalog,
                                 "revision": collection.revision, "lastListId": collection.last_list_id})
        groups = _expand_lists(collection) if collection else _legacy_lists(request.user)
        return JsonResponse({"lists": groups, "revision": collection.revision if collection else 0,
                             "lastListId": collection.last_list_id if collection else "default"})

    if len(request.body) > MAX_REQUEST_BYTES:
        return _error("Watchlist data exceeds 2 MB. Send compact movie references.", 413)

    body = _body(request)
    if body and body.get("account", str(request.user.pk)) != str(request.user.pk):
        return _error("Account changed. Reload to continue.", 409)
    lists = body.get("lists") if body else None
    last_id = body.get("lastListId") if body else None
    if not isinstance(lists, list) or not 1 <= len(lists) <= 50:
        return _error("Provide between 1 and 50 watchlists.")
    catalog = body.get("catalog")
    if catalog is not None and (not isinstance(catalog, list) or len(catalog) > 5000):
        return _error("Provide at most 5000 catalog entries.")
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
            if catalog is not None:
                if type(movie) is not int or not 0 <= movie < len(catalog):
                    return _error("Invalid movie reference.")
                movie = catalog[movie]
            movie_id = _movie_id(movie.get("id")) if isinstance(movie, dict) else None
            if movie_id is None or movie_id in seen:
                return _error("Movies must have unique valid IDs within each watchlist.")
            seen.add(movie_id)
            entries.append(movie_id)
            if str(movie_id) not in movies_by_id:
                movies_by_id[str(movie_id)] = _movie_data(movie, movie_id)
        clean.append({"id": list_id, "name": name.strip(), "movies": entries})
    if not isinstance(last_id, str) or last_id not in ids:
        return _error("Choose an existing watchlist.")
    if "default" not in ids or len(movies_by_id) > 5000:
        return _error("Keep the default watchlist and at most 5000 distinct movies.")

    # A single document owns membership. Never mirror it into activity rows.
    expected = body.get("revision", 0)
    revision = collection.revision if collection else 0
    values = dict(lists=clean, catalog=movies_by_id, last_list_id=last_id)
    if collection and all(getattr(collection, k) == v for k, v in values.items()):
        return JsonResponse({"revision": revision})
    if type(expected) is not int or expected != revision:
        return _error("Watchlists changed elsewhere. Reload to merge changes.", 409)
    try:
        if collection:
            committed = WatchlistCollection.objects.filter(pk=collection.pk, revision=revision).update(
                **values, revision=revision + 1)
            if not committed:
                return _error("Watchlists changed elsewhere. Reload to merge changes.", 409)
        else:
            WatchlistCollection.objects.create(user=request.user, **values, revision=1)
    except IntegrityError:
        return _error("Watchlists changed elsewhere. Reload to merge changes.", 409)
    return JsonResponse({"revision": revision + 1})
