# MoveZen (Movzen) — System Architecture & Repository Structure

> **Brand note:** The canonical in-app brand name recorded in [Docs/BRAND.md](Docs/BRAND.md) is **Movzen** (`movzen.`). This document is named `MoveZen_structure.md` to match the repository documentation naming request.

This document describes the complete end-to-end architecture of **MoveZen (Movzen)**: component boundaries, repository layout, data flow, MongoDB schema, authentication and Owner authorization model, REST API surface, hybrid ML recommendation pipeline, caching, frontend state management, security controls, testing, and deployment topology.

---

## 1. High-Level System Architecture

MoveZen is a **four-layer web application** with a strict browser-to-API boundary: the React frontend **never** connects directly to MongoDB or TMDB. Every database write, session check, Google ID-token verification, recommendation inference call, and TMDB request passes through the Django API.

```mermaid
flowchart LR
    Browser["Browser (React 19 + Vite SPA)"]
    LocalStorage["localStorage (Guest Lists, History, Theme, Region)"]
    Django["Django 6.1 API (/api/*)"]
    MongoDB["MongoDB 9.x (Movzen Database)"]
    TMDB["TMDB v3 API"]
    Google["Google Identity Services"]
    Redis["Optional Redis Cache (REDIS_URL)"]
    LocMem["In-Process LocMemCache"]
    Model["Hybrid ML Artifact (movzen_hybrid_v3.joblib)"]

    Browser <--> LocalStorage
    Browser -->|"JSON + Session/CSRF Cookies"| Django
    Django <-->|"django-mongodb-backend (ObjectId)"| MongoDB
    Django -->|"Bearer TMDB_ACCESS_TOKEN"| TMDB
    Django <-->|"Cached Responses (300s TTL)"| Redis
    Django <-->|"Fallback Cache (300s TTL)"| LocMem
    Django -->|"Verify ID Token"| Google
    Django -->|"Lazy Load + Score"| Model
```

### Key Architectural Principles
1. **API Proxy Isolation:** `TMDB_ACCESS_TOKEN`, `DJANGO_SECRET_KEY`, `MONGO_URI`, and `GOOGLE_CLIENT_ID` verification live exclusively on the Django backend.
2. **MongoDB as Single Source of Truth:** Django runs natively on MongoDB via the official `django-mongodb-backend==6.1.*` engine with `ObjectId` primary keys — no SQLite, Supabase, or separate Node.js/Express server is used.
3. **Graceful Guest-to-Account Continuity:** Unauthenticated visitors browse, maintain watchlists/history in `localStorage`, and fall back to a clearly marked local demo catalog (`demoCatalog.js`) when TMDB credentials are absent or unreachable. On sign-in, guest activity merges into MongoDB and syncs per account.
4. **Role-Gated Owner Control:** Admin authorization (`owner` role + `all_access` tier) is provisioned exclusively via the server CLI (`manage.py create_owner`). Public sign-in/signup routes always create `member` accounts on the `free` tier.
5. **Versioned ML Boundary:** Model IDs are MovieLens IDs internally; `link.csv` maps MovieLens IDs to TMDB IDs at artifact build time. Training runs offline and publishes atomically (`*.tmp` → `replace`) so live serving never reads a half-written artifact.

---

## 2. Technology Stack

| Layer | Technology | Details |
| --- | --- | --- |
| **Frontend** | React 19.1, Vite 8.4, React Router 8.5, Tailwind CSS 4.3, Lucide React | SPA served via Vite dev proxy locally and `vercel.json` rewrites in production |
| **Backend** | Python (3.15 active locally), Django 6.1, `django-cors-headers`, `python-dotenv`, `requests`, `google-auth` | Session + CSRF cookie auth, TMDB proxy, owner console API, ML serving |
| **Database** | MongoDB 9.x via `django-mongodb-backend` 6.1.x (`pymongo` 4.x, `dnspython` 2.x) | Primary database `Movzen` using `ObjectIdAutoField` primary keys |
| **Cache** | `django-redis` (optional via `REDIS_URL`) or Django `LocMemCache` | 300-second TTL on TMDB API responses; cache failures degrade gracefully to live calls |
| **Machine Learning** | NumPy, Pandas, SciPy (sparse CSR), scikit-learn (`TfidfVectorizer`, `TruncatedSVD`), `joblib`, `threadpoolctl` | Offline training adds PyTorch, Matplotlib, Seaborn, tqdm, JupyterLab |
| **External APIs** | TMDB API v3, Google Identity Services (OAuth ID token) | TMDB image CDN (`image.tmdb.org`), FlagCDN (`flagcdn.com`) for region selector |
| **Deployment** | Vercel (two-project config: `Frontend/` and `Backend/`, plus root `vercel.json`) | Separate frontend static build and Django API project |

---

## 3. Repository Directory Structure

```text
Movie_recommendation_system/
├── .gitignore                        # Ignores venv, node_modules, dist, .env, *.sqlite3, datasets, *.joblib
├── README.md                         # Project overview, setup, commands, API & deployment guide
├── MoveZen_structure.md              # This architecture and repository structure document
├── REQURIMENT.txt                    # Combined legacy/local backend + ML pip requirements list
├── ml .ipynb                         # Chronological train/validation/test ML evaluation notebook
├── start-movzen.cmd                  # Windows launcher (currently targets py -3.12; see README caveat)
├── vercel.json                       # Root Vercel config building Frontend/dist with SPA fallback
│
├── Docs/
│   ├── BRAND.md                      # Canonical brand name ("Movzen")
│   ├── PROJECT_CHECKLIST.md          # Phased product & ML roadmap (Phases 0–9)
│   ├── QA_MOVZEN_REPORT.md           # Historical QA snapshot (pre-MongoDB wiring)
│   └── TECH_STACK.md                 # Approved stack record (note: currently holds stale conflict markers)
│
├── Backend/
│   ├── .env                          # Local secrets & MongoDB URI (gitignored)
│   ├── .env.example                  # Placeholder env template (note: currently holds conflict markers)
│   ├── manage.py                     # Django CLI entrypoint
│   ├── requirements.txt              # Slim backend runtime deps (Django 6.1, django-mongodb-backend 6.1, ML serve libs)
│   ├── movezen-local.sqlite3         # Legacy unused local SQLite file (0 users/sessions/profiles)
│   ├── django-local*.log             # Local server logs (gitignored)
│   │
│   ├── config/
│   │   ├── __init__.py
│   │   ├── apps.py                   # MongoAuthConfig & MongoContentTypesConfig (ObjectIdAutoField overrides)
│   │   ├── asgi.py                   # ASGI entrypoint
│   │   ├── settings.py               # MongoDB DATABASES, MIGRATION_MODULES, CORS/CSRF, Redis/LocMem cache, password rules
│   │   ├── urls.py                   # Mounts movies.urls under /api/
│   │   └── wsgi.py                   # WSGI entrypoint
│   │
│   ├── mongo_migrations/             # Active MongoDB migration modules (ObjectIdAutoField)
│   │   ├── __init__.py
│   │   ├── auth/0001_initial.py
│   │   ├── contenttypes/0001_initial.py
│   │   └── movies/
│   │       ├── 0001_initial.py       # AccountProfile, WatchlistCollection, MovieActivity
│   │       ├── 0002_accountprofile_role_accountprofile_tier.py
│   │       ├── 0003_websiteadmin.py  # Dedicated `admins` collection
│   │       └── 0004_remove_websiteadmin_all_features_and_more.py # Scoped read/manage_tier schema + nullable user_id
│   │
│   └── movies/
│       ├── __init__.py
│       ├── apps.py                   # MoviesConfig with ObjectIdAutoField
│       ├── models.py                 # AccountRole, AccountTier, WebsiteAdmin (`admins`), AccountProfile, MovieActivity, WatchlistCollection
│       ├── authorization.py          # account_authorization(), is_owner(), @require_owner, permission sets
│       ├── auth_views.py             # Session, profile, email signup/login, Google OAuth login, logout
│       ├── admin_views.py            # Owner-only overview, user directory, and non-owner tier assignment
│       ├── activity_views.py         # Per-user movie activity CRUD & batch sync (ratings, watched, watchlist flags)
│       ├── watchlist_views.py        # Multi-watchlist GET/PUT (up to 50 lists, 5,000 movies/list)
│       ├── recommendation_views.py   # /api/recommendations/ and /api/movies/<id>/similar/
│       ├── recommendation_service.py # Lazy artifact loader, signature-based reload, scoring & reason generation
│       ├── views.py                  # TMDB proxy, 30-item catalog compositor, movie/series/people/provider routes
│       ├── catalog_validation.py     # Strict ISO date range, numeric range, and ordered-bound validators
│       ├── password_validators.py    # UppercaseCharacterValidator & SpecialCharacterValidator
│       ├── urls.py                   # All 29 /api/* URL routes
│       ├── management/commands/
│       │   └── create_owner.py       # CLI command to create, --promote, or --demote owner accounts
│       ├── migrations/               # Legacy SQLite migrations (0001–0004, unused when running MongoDB)
│       ├── tests.py                  # 25 auth, CSRF, catalog, validation, cache, activity & ML endpoint tests
│       ├── test_watchlists.py        # 3 decimal rating, multi-watchlist & isolation tests
│       └── test_authorization.py     # 9 owner/admin/member/guest RBAC, `admins` collection & create_owner CLI tests
│
├── Frontend/
│   ├── .env.example                  # VITE_API_BASE_URL and VITE_GOOGLE_CLIENT_ID template
│   ├── index.html                    # SPA shell, metadata, and Google Fonts preloads (21 font families)
│   ├── package.json                  # React 19, Vite 8, React Router 8, Tailwind v4, Lucide
│   ├── package-lock.json             # npm lockfile
│   ├── pnpm-lock.yaml                # pnpm lockfile (use one package manager consistently)
│   ├── vercel.json                   # SPA rewrite rule for client-side routes
│   ├── vite.config.js                # Tailwind plugin + /api proxy to http://127.0.0.1:8000
│   ├── vite-*.log                    # Local Vite logs (gitignored)
│   ├── public/
│   │   └── movzen-mark.svg           # Brand icon/favicon
│   ├── tests/
│   │   ├── demoCatalog.test.js       # Demo catalog tests
│   │   ├── watchlists.test.js        # Multi-watchlist utility tests
│   │   └── watchlists-regression.test.js # Watchlist regression tests
│   └── src/
│       ├── main.jsx                  # ReactDOM root mount
│       ├── App.jsx                   # BrowserRouter, routes, RecommendationGate, OwnerGate, GuestAccountPrompt, Footer
│       ├── styles.css                # Core design tokens, layout, responsive & component styles
│       ├── feature-styles.css        # Ratings, watchlist menus, search suggestions, owner admin console styles
│       ├── languages.js              # Supported language metadata options
│       ├── watchlists.js             # Pure helpers: emptyWatchlists, mergeWatchlists, watchlistMovies, setListMovie
│       ├── api/
│       │   ├── auth.js               # CSRF-aware fetch wrapper, serialized activity/watchlist sync queue, admin API
│       │   ├── tmdb.js               # Catalog fetch wrapper with JSON-check & missing-token demo fallback
│       │   └── demoCatalog.js        # Offline sample catalog (clearly flagged with __demo: true)
│       ├── context/
│       │   └── AppContext.jsx        # Global state: auth, role, watchlists, watched, ratings, appearance, region
│       ├── hooks/
│       │   └── useApi.js             # AbortController-aware fetch hook with retry support
│       ├── components/
│       │   ├── AppearanceSettingsPanel.jsx # Theme, accent colors (with 5-color history), surface & font picker
│       │   ├── MovieCard.jsx         # Poster card with optional rating/reason/quick-save
│       │   ├── MovieGrid.jsx         # Responsive grid + EmptyState, ErrorState, LoadingGrid
│       │   ├── MovieRating.jsx       # 1.0–10.0 (0.1 step) slider rating control
│       │   ├── MovieSection.jsx      # SectionHeader + horizontal/compact grid row
│       │   ├── MovzenLogo.jsx        # SVG brand mark component
│       │   ├── Navbar.jsx            # Header nav, region picker, debounced search + suggestions, account & owner menu
│       │   ├── Pagination.jsx        # Catalog page navigation controls
│       │   ├── RangeFilter.jsx       # Reusable numeric/runtime/rating range control
│       │   └── WatchlistAction.jsx   # Save button + multi-watchlist popover + inline list creation
│       └── pages/
│           ├── HomePage.jsx          # Hero feature + trending/popular/now-playing/top-rated/upcoming sections
│           ├── DiscoverPage.jsx      # Genre mood strip + trending catalog
│           ├── MoviesPage.jsx        # 30-per-page movie catalog, search, decade/year/genre/lang/rating/runtime/provider/filmmaker filters
│           ├── MovieDetailsPage.jsx  # Rich TMDB movie details, credits, trailers, gallery, watch providers, rating & similar
│           ├── SeriesPage.jsx        # 30-per-page TV catalog (popular, airing today, on TV, top rated), vibes, status & runtime filters
│           ├── SeriesDetailsPage.jsx # TV series details, seasons, cast, content ratings & external IDs
│           ├── RecommendationsPage.jsx # Auth-gated "For you" ML picks with genre boost chips & reasons
│           ├── WatchlistPage.jsx     # Multiple custom watchlists (up to 50), filtering, sorting & creation
│           ├── HistoryPage.jsx       # Watched titles history with clear confirmation dialog
│           ├── PaymentsPage.jsx      # Plan preview cards (Plus/Gold/Premiere) + dynamic current plan (Owner All-Access aware)
│           ├── ProfilePage.jsx       # Profile editor (name, email, phone, local-only photo), OWNER badge, ratings & watched grids
│           ├── SettingsPage.jsx      # Account summary, region selector, reduce-motion toggle & library stats
│           ├── PersonalizationPage.jsx # Live-preview appearance settings page
│           ├── AuthPage.jsx          # Sign-in / sign-up screen with live password rule checklist & Google Identity Services
│           └── AdminPage.jsx         # Owner-only console: MongoDB stats, user search/filters & member tier control
│
└── ML/
    ├── README.md                     # Model details, training instructions & TMDB licensing guidance
    ├── requirements.txt              # Offline training & notebook dependencies (includes PyTorch, Matplotlib, Seaborn)
    ├── recommender.py                # Sparse hybrid model (content, collaborative, SVD factor, popularity)
    ├── train.py                      # Chunked MovieLens CSV loader, model fit & atomic joblib publisher
    ├── models/
    │   └── movzen_hybrid_v3.joblib   # Trained v3 artifact (gitignored, generated locally)
    └── tests/
        ├── __init__.py
        ├── test_recommender.py       # Unit tests for scoring, exclusions, diversity, similarity & validation
        └── test_train.py             # Unit tests for training loader & atomic artifact publishing
```

---

## 4. Database Architecture (MongoDB)

MoveZen uses **MongoDB** directly through `django-mongodb-backend==6.1.*`. Configuration lives in `Backend/config/settings.py`:

- Connection string read from `MONGO_URI` (defaults to `mongodb://localhost:27017/Movzen`).
- Database name parsed from `MONGO_DB_NAME` or the path segment of `MONGO_URI` (via `urllib.parse.urlsplit` — no DNS lookup at import time, compatible with both `mongodb://` and `mongodb+srv://`), defaulting to `Movzen`.
- `DEFAULT_AUTO_FIELD` and custom AppConfigs (`MongoAuthConfig`, `MongoContentTypesConfig`, `MoviesConfig`) force `ObjectIdAutoField` across all collections.
- `MIGRATION_MODULES` routes `auth`, `contenttypes`, and `movies` to `Backend/mongo_migrations/*`.

### Entity-Relationship Diagram

```mermaid
erDiagram
    AUTH_USER ||--o| ADMINS : "1:1 admin & all-premium record"
    AUTH_USER ||--o| MOVIES_ACCOUNTPROFILE : "1:1 profile & tier"
    AUTH_USER ||--o{ MOVIES_MOVIEACTIVITY : "1:N movie signals"
    AUTH_USER ||--o| MOVIES_WATCHLISTCOLLECTION : "1:1 named lists"
    AUTH_USER ||--o{ DJANGO_SESSION : "sessions via _auth_user_id"

    ADMINS {
        ObjectId _id PK
        ObjectId user_id FK, UK "nullable until account links"
        string email UK
        string name
        string category "admin (indexed)"
        array permissions "admin.users.read, admin.users.manage_tier"
        bool is_active "indexed; false revokes access"
        string notes
        datetime granted_at
        datetime updated_at
    }

    AUTH_USER {
        ObjectId _id PK
        string username UK
        string email
        string first_name
        string password "pbkdf2_sha256 hash"
        bool is_active
        bool is_staff "true for owners"
        bool is_superuser "true for owners"
        datetime date_joined
        datetime last_login
    }

    MOVIES_ACCOUNTPROFILE {
        ObjectId _id PK
        ObjectId user_id FK, UK
        string phone
        string role "owner | member (indexed)"
        string tier "free | plus | gold | premiere | all_access (indexed)"
        datetime updated_at
    }

    MOVIES_MOVIEACTIVITY {
        ObjectId _id PK
        ObjectId user_id FK
        int64 tmdb_movie_id "UK with user_id"
        object movie_data "allowlisted display fields"
        decimal128 rating "1.0–10.0 (0.1 step, nullable)"
        bool watchlist
        bool watched
        datetime watched_at
        datetime updated_at
    }

    MOVIES_WATCHLISTCOLLECTION {
        ObjectId _id PK
        ObjectId user_id FK, UK
        array lists "up to 50 {id, name, movies[]}"
        string last_list_id "default: 'default'"
    }

    DJANGO_SESSION {
        string session_key PK
        string session_data
        datetime expire_date "indexed"
    }
```

### Active MongoDB Collections & Indexes (`Movzen`)

| Collection | Purpose | Key Indexes |
| --- | --- | --- |
| `auth_user` | User accounts with Django `pbkdf2_sha256` password hashes | `_id_`, `auth_user_username_6821ab7c_uniq` |
| `admins` | Dedicated admin collection (`WebsiteAdmin`) with strictly scoped permissions: `admin.users.read` and `admin.users.manage_tier` (nullable `user_id` allows email pre-authorization) | `_id_`, `admins_user_id_*_uniq`, `admins_email_*_uniq`, `admins_category_*`, `admins_is_active_*` |
| `movies_accountprofile` | Phone number, `role`, and `tier` authorization record | `_id_`, `movies_accountprofile_user_id_cc75dbae_uniq`, `movies_accountprofile_role_ff368583`, `movies_accountprofile_tier_31e73373` |
| `movies_movieactivity` | Account-scoped ratings (`Decimal128`), watched status, watchlist flag, and sanitized movie metadata | `_id_`, `movies_movieactivity_user_id_8713d565`, `unique_user_tmdb_movie_activity` (`user_id`, `tmdb_movie_id`), `movie_activity_user_flags_idx`, `movie_activity_updated_idx` |
| `movies_watchlistcollection` | Up to 50 custom named watchlists per account (default list always preserved) | `_id_`, `movies_watchlistcollection_user_id_7f086d50_uniq` |
| `django_session` | Server-side session cookies (stores user `ObjectId` string) | `_id_`, `django_session_session_key_c0390e0f_uniq`, `django_session_expire_date_a5c62663` |
| `django_content_type`, `auth_permission`, `auth_group`, `auth_group_permissions`, `auth_user_groups`, `auth_user_user_permissions`, `django_migrations` | Django auth & migration bookkeeping | Unique keys generated by `mongo_migrations` |

> **Database caveats:**
> - **Check constraints (`models.W027`):** MongoDB does not enforce Django SQL `CheckConstraint`s natively; rating bounds (`1.0–10.0`, step `0.1`) are strictly validated in Python in `activity_views.py`.
> - **Transactions:** Standalone local MongoDB does not support multi-document transactions; `django.db.transaction.atomic()` runs safely as a no-op on `django-mongodb-backend`. For ACID multi-document transactions in production, use a replica set / MongoDB Atlas with `django_mongodb_backend.transaction.atomic()`.
> - **Legacy files:** An unused `Users` collection (if previously created manually in Compass) and `Backend/movezen-local.sqlite3` are ignored by the running application.

---

## 5. Authorization & Role Architecture

MoveZen separates **authentication** (who you are) from **authorization** (role + membership tier), centralized in `Backend/movies/authorization.py`.

| Category | `role` | `tier` | `isAdmin` | `hasPremium` | Permissions |
| --- | --- | --- | --- | --- | --- |
| **Guest** (unauthenticated) | `guest` | `free` | `false` | `false` | Browse catalog, local-only watchlist/history/theme |
| **Free Member** | `member` | `free` | `false` | `false` | Synced activity/watchlists, personalized `/recommendations` |
| **Future Paid Members** | `member` | `plus` / `gold` / `premiere` | `false` | `true` | Ready for future billing & feature gates |
| **Admin** (`admins` collection) | `admin` | own tier (`free` default) | `true` | per own tier | `admin.users.read`, `admin.users.manage_tier` only (no superuser or free premium) |

### Privilege-Escalation Safeguards
- **No HTTP self-elevation:** Public `/api/auth/signup/` and `/api/auth/profile/` ignore any `role`, `tier`, `isAdmin`, or `permissions` fields sent by clients and never auto-claim pre-authorized admin records without verified email ownership.
- **Strict permission allowlist:** `authorization.py` intersects stored `permissions` with `{"admin.users.read", "admin.users.manage_tier"}` — extra strings (`admin.access`, `premium.*`) or Django `is_superuser` flags without an active `admins` record grant zero admin access.
- **CLI-only admin lifecycle:** Creating, pre-authorizing (`--preauthorize`), promoting (`--promote`), or demoting (`--demote`) admin records is restricted to `py -3.15 manage.py create_owner` in `Backend/`.
- **Verified Google linking:** Pre-authorized `admins` records (`user_id: null`) auto-link only when Google verifies the matching email address (`email_verified: true`) or when linked via CLI (`create_owner`).
- **Immediate revocation from `admins`:** Setting `is_active: false` on a document in `Movzen.admins` (via `--demote` or directly in Compass) immediately revokes admin access.
- **Tier guardrails:** `PUT /api/admin/users/<user_id>/tier/` accepts only `free`, `plus`, `gold`, or `premiere` (`all_access` is rejected with `400`).
- **Response hygiene:** Admin directory payloads explicitly omit password hashes, and `ObjectId` keys are serialized as 24-character hex strings (`str(user.pk)`).

---

## 6. REST API Reference (`/api/`)

All endpoints are rooted under `/api/` via `Backend/config/urls.py` → `Backend/movies/urls.py` (**29 routes total**). Auth, admin, activity, watchlist, and personalized recommendation routes return `Cache-Control: no-store`.

### Authentication & Profile (6 routes)
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/session/` | Public | Sets CSRF cookie; returns `{authenticated, user, role}` |
| `POST` | `/api/auth/signup/` | Public + CSRF | Creates `member`/`free` user + `AccountProfile`, starts session (`201`) |
| `POST` | `/api/auth/login/` | Public + CSRF | Authenticates email/password, starts session |
| `POST` | `/api/auth/google/` | Public + CSRF | Verifies Google ID token server-side (`GOOGLE_CLIENT_ID`), creates/links `member`/`free` user |
| `PUT` | `/api/auth/profile/` | Session + CSRF | Updates `name`, `email`, and validated `phone` |
| `POST` | `/api/auth/logout/` | Session + CSRF | Ends server session, returns `{authenticated: false, user: null, role: "guest"}` |

### Owner Admin Console (3 routes)
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/admin/overview/` | Owner (`401`/`403`) | Returns account counts, role/tier breakdowns, activity & watchlist totals |
| `GET` | `/api/admin/users/` | Owner (`401`/`403`) | Lists up to 200 users (filters: `query`, `role`, `tier`) with activity counts |
| `PUT` | `/api/admin/users/<user_id>/tier/` | Owner + CSRF | Assigns a non-owner member tier (`free`, `plus`, `gold`, `premiere`) |

### Activity & Watchlists (4 routes)
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/activity/` | Session | Lists all `MovieActivity` rows ordered by `-updated_at` |
| `POST` | `/api/activity/sync/` | Session + CSRF | Merges (`replace: false`) or replaces (`replace: true`) up to 5,000 items |
| `PUT`/`DELETE` | `/api/activity/<movie_id>/` | Session + CSRF | Upserts or deletes a single movie's rating (`1.0–10.0`), watched, and watchlist state |
| `GET`/`PUT` | `/api/watchlists/` | Session (+ CSRF on `PUT`) | Reads or saves named watchlists (1–50 lists, unique names, default list required, ≤5,000 movies/list) |

### Recommendations (2 routes)
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/recommendations/` | Session | Personalized hybrid picks (`limit` 1–50, `diversity` 0–0.6, `genres` up to 8) |
| `GET` | `/api/movies/<movie_id>/similar/` | Public | Uses ML content similarity if MovieLens-mapped; otherwise falls back to TMDB similar |

### Catalog, Series & Metadata Proxy (14 routes)
| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/movies/trending/` | Weekly trending movies (20-item TMDB page) |
| `GET` | `/api/movies/popular/` | Popular movies |
| `GET` | `/api/movies/top-rated/` | Top-rated movies |
| `GET` | `/api/movies/upcoming/` | Upcoming movies |
| `GET` | `/api/movies/now-playing/` | Now-playing movies |
| `GET` | `/api/movies/search/` | Movie title search (30-item composed pages, up to page 334) |
| `GET` | `/api/movies/discover/` | Filtered discovery (genre, year, rating, votes, runtime, language, region, provider, people, keywords, dates; 30/page) |
| `GET` | `/api/movies/<movie_id>/` | Full movie detail payload (`credits`, `videos`, `images`, `keywords`, `release_dates`, `external_ids`, `translations`, `watch/providers`, `reviews`, `lists`, `alternative_titles`) |
| `GET` | `/api/people/search/` | Filmmaker/person search (returns empty list for queries shorter than 2 chars) |
| `GET` | `/api/series/` | TV catalog (`popular`, `airing_today`, `on_tv`, `top_rated`) or TV search with genre, year, language, status, runtime & date filters (30/page) |
| `GET` | `/api/series/genres/` | TMDB TV genre list |
| `GET` | `/api/series/<series_id>/` | TV series detail payload (`credits`, `videos`, `images`, `content_ratings`, `external_ids`) |
| `GET` | `/api/genres/` | TMDB movie genre list |
| `GET` | `/api/watch/providers/` | Streaming watch providers for a 2-letter `region` (default `IN`) |

### 30-Item Pagination Composition
TMDB serves 20 items per page and caps API queries at page 500 (10,000 items). `Backend/movies/views.py` (`_catalog_page()`) composes **30-item MoveZen pages** by slicing and stitching adjacent TMDB pages, clamping `page` to `1..334` and enforcing strict date/numeric/range checks via `catalog_validation.py`.

---

## 7. Frontend Architecture & Routes

### State & Sync Flow (`AppContext.jsx` + `api/auth.js`)
1. On boot, `AppContext` calls `GET /api/auth/session/` (ensuring a CSRF cookie is set) and hydrates `signedIn`, `authUser` (including `role`, `tier`, `isOwner`, `hasPremium`, `permissions`), and `profile`.
2. **Guest mode:** `watchlists`, `watched`, `appearance`, `accentHistory`, and `preferences` persist to browser `localStorage`.
3. **Signed-in mode:**
   - Guest watchlists merge into `GET /api/watchlists/` via `PUT /api/watchlists/` (`mergeWatchlists`), then clear the guest store.
   - Guest watched movies merge into `GET /api/activity/` via `POST /api/activity/sync/` (`replace: false`).
   - Subsequent watchlist/rating/watched changes debounce by 250 ms and execute sequentially through `activitySyncQueue` in `Frontend/src/api/auth.js`, keyed by `activityAccountId` so sign-out or account switches cannot cross-write stale requests.
   - Profile photos, appearance settings, and region/motion preferences stay local to the browser.

### Client-Side Routes (`Frontend/src/App.jsx`)

| Route | Page | Access / Gate | Notes |
| --- | --- | --- | --- |
| `/` | `HomePage` | Public | Featured hero + 5 TMDB sections |
| `/discover` | `DiscoverPage` | Public | Mood genre chips + trending grid |
| `/movies` | `MoviesPage` | Public | 30/page catalog, header search destination, rich filters |
| `/movies/:id` | `MovieDetailsPage` | Public | Movie metadata, trailers, gallery, rating slider, watchlist & similar |
| `/series` | `SeriesPage` | Public | TV catalog & vibe filters |
| `/series/:id` | `SeriesDetailsPage` | Public | Seasons, cast & series metadata |
| `/genres` | `LegacyGenresRedirect` | Public | Redirects to `/movies?genre=...` |
| `/search` | Redirect | Public | Redirects to `/movies` |
| `/watchlist` | `WatchlistPage` | Public (synced if signed in) | Multi-watchlist management |
| `/history` | `HistoryPage` | Public (synced if signed in) | Watched titles + clear dialog |
| `/payments` | `PaymentsPage` | Public | Plan previews; dynamically shows `Owner All-Access` for owners |
| `/recommendations` | `RecommendationsPage` | `RecommendationGate` (signed in) | Personalized hybrid picks + genre boost chips |
| `/profile` | `ProfilePage` | Public (synced if signed in) | Account details, `OWNER` badge, ratings & watched grids |
| `/settings` | `SettingsPage` | Public | Account status, region, reduce motion, library stats |
| `/personalization` | `PersonalizationPage` | Public | Dark/light theme, accent/bg/surface colors, 21 fonts |
| `/signin`, `/signup` | `AuthPage` | Public | Email/password + Google Identity Services |
| `/admin` | `OwnerGate` (`isOwner`) | Owner only | MongoDB account overview, directory search/filters, member tier assignment |
| `*` | Redirect | Public | Redirects unknown paths to `/` |

---

## 8. Machine Learning Recommendation Pipeline

```mermaid
flowchart TD
    Data["MovieLens CSVs (movie.csv, link.csv, rating.csv)"]
    Train["ML/train.py (chunked load, default max-user-id=5000)"]
    Fit["ML/recommender.py :: fit_model() (version 3)"]
    Artifact["ML/models/movzen_hybrid_v3.joblib (atomic replace)"]
    Service["Backend/movies/recommendation_service.py (cached by mtime + size)"]
    Ratings["MongoDB movies_movieactivity (1–10 ratings → ÷2 to 0.5–5.0)"]
    API["/api/recommendations/ & /api/movies/:id/similar/"]

    Data --> Train --> Fit --> Artifact --> Service
    Ratings --> Service
    Service --> API
```

### Version 3 Hybrid Model Signals (`ML/recommender.py`)
- **Content (`0.20`):** Sparse TF-IDF vectors over normalized genre tokens and release-decade tokens.
- **Item-User Collaborative (`0.40`):** Cosine similarity on rating residuals against sparse user-item interactions.
- **Latent Factors (`0.30`):** `TruncatedSVD` (default `32` factors, `random_state=42`, residualized around smoothed popularity) scored online with a ridge-regularized linear solve (`λ = 0.1`).
- **Smoothed Popularity Prior (`0.10`):** Confidence-adjusted fallback prior for cold-start and sparse profiles.

### Serving & Reranking Details
- Ratings stored in MongoDB on a **1.0–10.0** scale are divided by `2` to match MovieLens **0.5–5.0**.
- Watched, rated, and watchlisted titles are excluded from personalized candidates.
- Optional genre boost chips blend preferred-genre TF-IDF scores into the ranking (`0.75` hybrid + `0.25` genre content for users with history; `0.70` genre + `0.30` popularity for cold-start users).
- MMR-style diversity reranking optimizes `(1 - diversity) * score - diversity * max_content_similarity` over the top candidate pool.
- Every recommendation includes a human-readable `reason` generated from genre overlap or preference match.

---

## 9. Security Model

- **Secret isolation:** `Backend/.env` and `Frontend/.env` are gitignored; TMDB tokens and MongoDB URIs never enter the React bundle.
- **Production fail-fast:** `settings.py` raises `RuntimeError` if `DJANGO_DEBUG=false` and `DJANGO_SECRET_KEY` is missing or left as the default placeholder.
- **Password hashing & policy:** Django `pbkdf2_sha256` hashing plus validators requiring ≥8 characters, similarity/common/numeric checks, an uppercase letter (`UppercaseCharacterValidator`), and a special symbol (`SpecialCharacterValidator`).
- **CSRF & CORS:** `CsrfViewMiddleware` protects every mutating endpoint; `CORS_ALLOW_CREDENTIALS=True` with explicit `MOVEZEN_FRONTEND_ORIGINS` and optional `MOVEZEN_FRONTEND_ORIGIN_REGEXES`.
  - *Note:* `Backend/config/settings.py` currently has duplicate `SESSION_COOKIE_SAMESITE` / `CSRF_COOKIE_SAMESITE` / `*_SECURE` assignments at the bottom that reset `CROSS_SITE_COOKIES` back to `Lax` — review before deploying cross-site HTTPS origins.
- **Strict input validation:** Regex/type/bound validation for TMDB IDs, ISO dates, numeric ranges, movie metadata allowlists (max 1,000 chars per field), request body caps (2 MB), activity count caps (5,000), and watchlist caps (50 lists).
- **Safe account data exposure:** `movie_data` only accepts allowlisted display fields; admin APIs never serialize password hashes; error messages never echo submitted passwords.

---

## 10. Automated Verification Snapshot

| Suite | Runner | Scope |
| --- | --- | --- |
| **Backend Django tests** (`37` tests) | `py -3.15 manage.py test movies` | Auth, CSRF, profile, decimal ratings, multi-watchlists, `admins` collection & owner RBAC/CLI, catalog pagination/validation, cache fallback, recommendations — executed against live MongoDB 9.0.4 (`test_Movzen` auto-dropped) |
| **Frontend Node tests** | `npm test` (in `Frontend/`) | `demoCatalog`, `watchlists`, and watchlist regression suites |
| **Frontend production build** | `npm run build` (in `Frontend/`) | Vite 8 bundle verification (`Frontend/dist/`) |
| **ML tests** | `pytest` / `unittest` in `ML/tests/` | Recommender math, validation, diversity, similarity & training loader |

---

## 11. Deployment Topology (Vercel)

1. **Backend Vercel Project** (Root Directory: `Backend/`):
   - Uses `Backend/requirements.txt` (intentionally excludes PyTorch & notebook packages to keep serverless bundles small).
   - Required env vars: `MONGO_URI` (Atlas/replica-set URI), `MONGO_DB_NAME`, `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=false`, `DJANGO_ALLOWED_HOSTS`, `TMDB_ACCESS_TOKEN`, `MOVEZEN_FRONTEND_ORIGINS`, optional `GOOGLE_CLIENT_ID`, `REDIS_URL`, `MOVZEN_MODEL_PATH`, `MOVEZEN_CROSS_SITE_COOKIES`.
   - Must have the trained `movzen_hybrid_v3.joblib` available at `MOVZEN_MODEL_PATH` for `/api/recommendations/` to return picks.
2. **Frontend Vercel Project** (Root Directory: `Frontend/`, or root `vercel.json`):
   - Builds `Frontend/dist` with Vite; `Frontend/vercel.json` rewrites SPA routes to `/index.html`.
   - Required env var: `VITE_API_BASE_URL=https://<backend-domain>/api` (plus optional `VITE_GOOGLE_CLIENT_ID`).
3. **Production cross-site cookie note:** Remove the duplicate `SESSION_COOKIE_*` / `CSRF_COOKIE_*` lines in `Backend/config/settings.py` before enabling `MOVEZEN_CROSS_SITE_COOKIES=true` across separate domains.
