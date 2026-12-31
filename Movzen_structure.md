# Movzen source map

[Project overview](README.md) · [System diagram and data model](Docs/ARCHITECTURE.md) · [HTTP contract](Docs/API.md) · [Training and evaluation](Docs/ML_MODEL.md)

## Trace a user action

| Starting point | Browser | Server |
|---|---|---|
| Sign in | [AuthPage](Frontend/src/pages/AuthPage.jsx) → [Google helpers](Frontend/src/utils/googleAuth.js) → [account requests](Frontend/src/api/auth.js) | [Session and profile views](Backend/movies/auth_views.py) → [permissions](Backend/movies/authorization.py) |
| Browse | [Movies](Frontend/src/pages/MoviesPage.jsx) or [Series](Frontend/src/pages/SeriesPage.jsx) → [useApi](Frontend/src/hooks/useApi.js) → [catalog client](Frontend/src/api/tmdb.js) | [Provider and paging code](Backend/movies/views.py) → [range validation](Backend/movies/catalog_validation.py) |
| Save a title | [WatchlistAction](Frontend/src/components/WatchlistAction.jsx) → [list helpers](Frontend/src/watchlists.js) → [AppContext](Frontend/src/context/AppContext.jsx) | [Revision check](Backend/movies/watchlist_views.py) → [WatchlistCollection](Backend/movies/models.py) |
| Rate or mark watched | [Movie details](Frontend/src/pages/MovieDetailsPage.jsx) → [rating](Frontend/src/components/MovieRating.jsx) → [save queue](Frontend/src/context/saveQueue.js) | [Activity patches](Backend/movies/activity_views.py) → MongoDB |
| Get recommendations | [For you](Frontend/src/pages/RecommendationsPage.jsx) | [Endpoint](Backend/movies/recommendation_views.py) → [model loader](Backend/movies/recommendation_service.py) → [ranking](Backend/movies/recommender.py) |
| Manage a tier | [Admin page](Frontend/src/pages/AdminPage.jsx) | [Admin API](Backend/movies/admin_views.py) checks the active grant managed by [create_owner](Backend/movies/management/commands/create_owner.py). |

## Browser routes

[App.jsx](Frontend/src/App.jsx) owns the router, account status banner, lazy route boundaries and account gates.

| Routes | Behavior |
|---|---|
| `/`, `/discover`, `/movies`, `/movies/:id`, `/series`, `/series/:id` | Catalog, filters and details. Search and page state use the URL. |
| `/genres`, `/search` | Compatibility redirects to Movies. |
| `/signin`, `/signup` | Email or Google, with a local return destination. |
| `/watchlist`, `/history`, `/profile`, `/settings`, `/personalization` | Guest or account views. Device preferences and photos remain local. |
| `/recommendations`, `/admin` | Signed-in members and scoped admins respectively. The API enforces access separately. |
| `/payments`, `/about`, `/privacy`, `/terms` | Plan previews and information. |
| Other client paths | [Missing-page screen](Frontend/src/pages/NotFoundPage.jsx) when the host serves the SPA. |

## Operations and supporting files

- [Django settings](Backend/config/settings.py), [root routes](Backend/config/urls.py), [API routes](Backend/movies/urls.py) and [MongoDB migrations](Backend/mongo_migrations/movies/).
- [Vite development proxy](Frontend/vite.config.js), [Vercel frontend configuration](Frontend/vercel.json) and [verification workflow](.github/workflows/verify.yml).
- [Training CLI](ML/train.py), [training imports](ML/recommender.py), [evaluation notebook](ml%20.ipynb) and [independent checks](Tests/).
- [Setup](README.md#run-locally), [tests](Docs/TESTING.md), [release and rollback](Docs/RELEASE.md), [original QA snapshot](Docs/QA_MOVZEN_REPORT.md) and [current fix records](Docs/ISSUE_HISTORY.md).

The source tree excludes private settings, local environments, CSV inputs and generated model artifacts. A clean checkout can run sample discovery without a trained model.
