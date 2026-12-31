# Movzen API

[API routes](../Backend/movies/urls.py) · [Root routes](../Backend/config/urls.py) · [Architecture](ARCHITECTURE.md)

The table uses paths relative to `/api/`. Keep trailing slashes. From a local terminal, try `http://127.0.0.1:8000/api/movies/search/?query=Inception` with a configured TMDB token.

## Public catalog

All catalog operations use GET. Page numbers start at 1. Composite feeds return up to 30 items per page, with at most 334 pages. Other feeds can return fewer. Read `results.length`, `total_results`, `total_pages` and the optional `partial` flag.

| Path | Inputs or output |
|---|---|
| `movies/trending/`, `movies/popular/`, `movies/top-rated/`, `movies/upcoming/`, `movies/now-playing/` | Named feeds with optional `page`. |
| `movies/search/`, `people/search/` | `query` for movie or person search. |
| `movies/discover/` | Filters include `with_genres`, `year`, `sort_by`, `with_people`, `with_original_language`, `vote_average.gte`, runtime bounds and provider region. |
| `movies/<id>/` | Movie details, credits and available display metadata. |
| `movies/<id>/similar/` | Content-model results for mapped titles, otherwise TMDB. Check `source` before attributing a result to the model. |
| `series/` | `query`, `view`, `genre`, `sort`, `year`, `language`, `status` and numeric/date filters. The UI settles a title search after 300 ms and at least two characters. |
| `series/<id>/` | Series information and season details. |
| `genres/`, `series/genres/`, `watch/providers/` | Movie and TV genres and providers. Provider region defaults to `IN`. |

## Authentication

Call `GET auth/session/` first. Include credentials and send the current CSRF token as `X-CSRFToken` on writes with JSON bodies. The [client](../Frontend/src/api/auth.js) reads the exposed response header or cookie. Signup, email login and Google login rotate the CSRF cookie. Replace the cached token with the new response header immediately, even if the page stays mounted. A guest receives an unauthenticated result with a null user. A service error does not establish a guest session.

| Method | Path | Body or result |
|---|---|---|
| GET | `auth/session/` | Authentication state, role and user if present. |
| POST | `auth/signup/` | Name, email and password. Creates a free member session. |
| POST | `auth/login/` | Email and password. |
| POST | `auth/google/` | Google `access_token` or `credential` from the configured client. |
| PUT | `auth/profile/` | Signed-in name, email and optional phone. Photos remain local. |
| POST | `auth/logout/` | Ends the session. |

## Account library

| Method | Path | Behavior |
|---|---|---|
| GET | `activity/` | Movie signals and snapshot revision, sorted by watch time. |
| POST | `activity/sync/` | Field edits, additive merge or full replacement. Up to 5,000 unique IDs. |
| PUT, DELETE | `activity/<id>/` | Set or clear a single activity row. A separate canonical list membership survives deletion. |
| GET, PUT | `watchlists/` | Named lists, active list and integer revision. See the compact formats below. |
| GET | `recommendations/` | Up to 50 picks, default 20. Optional comma-separated `genres` up to eight and `diversity` from 0 to 0.6. Default policy comes from the artifact. |

### Example field edit

Send this to `POST /api/activity/sync/` for an initially unrated movie. The UI also includes the current account ID to detect account switches.

```json
{
  "patch": true,
  "items": [
    {"id": 27205, "rating": 8.5, "before": {"rating": null}}
  ]
}
```

A successful change returns `{"changed":[27205]}`. Replaying the same value can return an empty array. Omit an untouched field. Send a null rating to clear it. Send `watched` and `watchedAt` together with their previous values, using Unix milliseconds and null when clearing. Full replacement requires `replace: true` and the latest activity revision. Patch and replacement are mutually exclusive.

### Compact watchlists

`GET /api/watchlists/?compact=1` can return list entries as TMDB IDs and `cardsById` keyed by ID. Legacy responses can contain expanded movies. In a compact **PUT**, the entries are zero-based positions in the transmitted `catalog` array. Never send a compact GET response back unchanged. The following example assumes a new collection at revision zero.

```json
{
  "revision": 0,
  "lastListId": "default",
  "catalog": [{"id": 27205, "title": "Inception"}],
  "lists": [{"id": "default", "name": "My watchlist", "movies": [0]}]
}
```

Keep 1–50 lists including `default`, distinct names up to 60 characters, no duplicates within a list and at most 5,000 distinct films in total. The request budget is 2,000,000 bytes. Use the returned revision for the next write.

## Administration

| Method | Path | Permission |
|---|---|---|
| GET | `admin/overview/` | `admin.users.read` for account and library aggregates. |
| GET | `admin/users/` | Same read permission. Filter by `query`, `role`, `tier` before paging with `page` and `limit` (default 50, maximum 200). |
| PUT | `admin/users/<user_id>/tier/` | `admin.users.manage_tier` with a member tier of `free`, `plus`, `gold` or `premiere`. |

## Service responses

Outside the API prefix, GET `/` checks liveness and GET `/ready/` reports feature states with 200 or 503. An explicitly disabled feature is not tested.

For JSON errors read `detail` when available. Handle 400 for invalid input, 401 for no session, 403 for denied access or CSRF, 409 for conflicting updates, 413 for oversized list data and 429 for throttling. On a conflict reload current account state before retrying. A batch can apply in part. A 503 can indicate unavailable catalog, identity or model services. Do not log credentials, cookies or raw account payloads.
