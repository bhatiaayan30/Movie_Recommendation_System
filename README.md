# MoveZen (Movzen)

**Movzen** *(also referred to as **MoveZen**)* is a full-stack movie and TV discovery platform featuring TMDB catalog browsing, multi-watchlist collections, viewing history, decimal movie ratings, hybrid machine-learning recommendations, and role-based owner administration.

For a deep architectural breakdown (diagrams, MongoDB ER schema, data flow, and security model), see [MoveZen_structure.md](MoveZen_structure.md).

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 8, React Router 8, Tailwind CSS 4, Lucide React |
| **Backend** | Python 3.15, Django 6.1, `django-cors-headers`, `python-dotenv`, `requests`, `google-auth` |
| **Database** | **MongoDB** (local Community Server 9.x or Atlas) via official `django-mongodb-backend` 6.1.x (`ObjectId` primary keys) |
| **Cache** | Optional Redis (`django-redis` via `REDIS_URL`), falling back to in-process `LocMemCache` (300s TTL) |
| **Machine Learning** | NumPy, Pandas, SciPy, scikit-learn (`TfidfVectorizer` + `TruncatedSVD`), `joblib` (offline training adds PyTorch, Matplotlib, Seaborn, JupyterLab) |
| **External APIs** | TMDB API v3 (proxied exclusively by Django) & Google Identity Services (OAuth ID-token verification) |
| **Deployment** | Vercel (separate `Frontend/` and `Backend/` projects) |

> **Database migration note:** Older documentation referenced SQLite and Supabase. The backend now connects **exclusively to MongoDB** (`Movzen` database by default) for accounts, sessions, profiles, ratings, watched history, watchlists, and owner authorization.

---

## Key Features

- **Live Movie & TV Discovery:** Hero showcase, trending, popular, now playing, top rated, upcoming, airing today, and on-TV catalogs powered by TMDB through Django.
- **30-Item Composed Catalog Pagination:** Stitches TMDB's 20-item pages into 30-item MoveZen pages (up to 10,000 results / 334 pages) with strict server-side range and date validation.
- **Rich Filtering & Search:** Genre, decade, release year, language, rating, vote count, runtime, TV status, streaming provider + region, and filmmaker search with live header suggestions.
- **Guest Mode & Offline Demo Fallback:** Browse immediately without signing in (state saved in `localStorage`). When `TMDB_ACCESS_TOKEN` is missing or the backend is unreachable, a clearly labelled local sample catalog keeps the UI usable.
- **Accounts & Sync:** Email/password auth (`pbkdf2_sha256` hashing + strict password rules + CSRF protection) and optional Google Sign-In. Guest watchlists and watched history automatically merge into MongoDB on sign-in.
- **Multiple Watchlists & Decimal Ratings:** Create up to 50 custom named watchlists (up to 5,000 movies each) and rate titles from `1.0` to `10.0` in `0.1` increments (`Decimal128` in MongoDB).
- **Personalized ML Recommendations (`For you`):** Auth-gated hybrid recommender combining genre/decade TF-IDF content, item-user collaborative similarity, `TruncatedSVD` latent factors, and popularity prior — excluding watched, rated, and watchlisted movies, with genre boost chips, diversity reranking, and plain-English explanations.
- **Scoped Admin Console (`/admin`):** Dedicated MongoDB `admins` collection granting strictly `admin.users.read` and `admin.users.manage_tier` (no superuser or automatic premium bypass) — account overview, searchable/filterable user directory, and member tier assignment (`free`, `plus`, `gold`, `premiere`).
- **Personalization:** Live dark/light theme, custom accent/background/surface colors with accent history, 21 Google font choices, streaming region selector, and reduced-motion toggle.

---

## Repository Layout

| Path | Responsibility |
| --- | --- |
| `Frontend/` | React 19 + Vite SPA (`src/pages/`, `src/components/`, `src/api/`, `src/context/`, `tests/`) |
| `Backend/` | Django 6.1 API (`config/`, `movies/`, `mongo_migrations/`, `manage.py`, `requirements.txt`) |
| `ML/` | Hybrid recommender (`recommender.py`), training CLI (`train.py`), tests, and ignored `models/` artifact |
| `ml .ipynb` | Chronological train/validation/test evaluation notebook |
| `Docs/` | [BRAND.md](Docs/BRAND.md), [PROJECT_CHECKLIST.md](Docs/PROJECT_CHECKLIST.md), [QA_MOVZEN_REPORT.md](Docs/QA_MOVZEN_REPORT.md), [TECH_STACK.md](Docs/TECH_STACK.md) |
| `MoveZen_structure.md` | Detailed architecture, diagrams, schema, API surface & security notes |
| `start-movzen.cmd` | Windows startup launcher *(see Python version note below)* |
| `vercel.json` | Root Vercel configuration for building `Frontend/dist` |

---

## Prerequisites

- **MongoDB Community Server** running locally on `mongodb://localhost:27017` (or a MongoDB Atlas connection string), optionally inspected with **MongoDB Compass**
- **Python 3.15** *(matching the active local Django 6.1.4 + `django-mongodb-backend 6.1.0` environment; Django 6.1.x is required to match `django-mongodb-backend 6.1.x`)*
- **Node.js** with `npm` (or `pnpm`) — pick one package manager consistently for `Frontend/`
- **TMDB API Read Access Token** (optional for local demo mode, required for live catalogs)

---

## Local Setup

### 1. Install Backend Dependencies

```powershell
Set-Location Backend
py -3.15 -m pip install -r requirements.txt
```

### 2. Configure `Backend/.env`

Create `Backend/.env` (ignored by Git) with your local configuration:

```dotenv
DJANGO_DEBUG=true
DJANGO_SECRET_KEY=replace-with-a-random-local-secret
DJANGO_ALLOWED_HOSTS=127.0.0.1,localhost
MOVEZEN_FRONTEND_ORIGINS=http://127.0.0.1:5173,http://localhost:5173

# MongoDB connection (local Compass URI or MongoDB Atlas mongodb+srv://...)
MONGO_URI=mongodb://localhost:27017/Movzen
MONGO_DB_NAME=Movzen

# Live catalog (leave empty to browse the local demo catalog)
TMDB_ACCESS_TOKEN=

# Optional Google Sign-In web client ID (must match Frontend/.env)
GOOGLE_CLIENT_ID=

# Optional shared cache (leave empty for per-process LocMemCache)
REDIS_URL=

# Optional override (defaults to ../ML/models/movzen_hybrid_v3.joblib)
MOVZEN_MODEL_PATH=
```

*(Never commit `Backend/.env` or place `TMDB_ACCESS_TOKEN` / `MONGO_URI` in `Frontend/`.)*

### 3. Apply MongoDB Migrations

Ensure MongoDB is running, then apply the MongoDB migrations from `Backend/`:

```powershell
Set-Location Backend
py -3.15 manage.py migrate
```

Refresh the `Movzen` database in **MongoDB Compass** to inspect the created collections: **`admins`**, `auth_user`, `movies_accountprofile`, `movies_movieactivity`, `movies_watchlistcollection`, `django_session`, and Django permission/migration bookkeeping collections.

### 4. Create / Pre-Authorize Scoped Admin Logins

Admin accounts live in the dedicated **`admins`** collection under `Movzen` and hold **only two permissions**: `admin.users.read` and `admin.users.manage_tier` (no Django superuser flags or automatic premium membership). Public email signup never auto-claims admin access.

```powershell
Set-Location Backend
# Pre-authorize an email before signup (auto-links on verified Google login, or link via create_owner below)
py -3.15 manage.py create_owner --email "bhatiayan30@gmail.com" --preauthorize
py -3.15 manage.py create_owner --email "divitgarg0@gmail.com" --preauthorize

# Create with email/password (hidden prompt), promote an existing account, or revoke access
py -3.15 manage.py create_owner --email "you@example.com" --name "Your Name"
py -3.15 manage.py create_owner --email "you@example.com" --promote
py -3.15 manage.py create_owner --email "you@example.com" --demote
```

### 5. Install Frontend Dependencies & Configure `Frontend/.env`

```powershell
Set-Location Frontend
npm install
```

Copy `Frontend/.env.example` to `Frontend/.env` if you want Google Sign-In or a custom API base URL:

```dotenv
VITE_API_BASE_URL=/api
VITE_GOOGLE_CLIENT_ID=
```

---

## Running Locally

Start the backend and frontend in two terminals:

**Terminal 1 — Django API (`http://127.0.0.1:8000`)**
```powershell
Set-Location Backend
py -3.15 manage.py runserver 127.0.0.1:8000
```

**Terminal 2 — React / Vite (`http://127.0.0.1:5173`)**
```powershell
Set-Location Frontend
npm run dev
```

Vite proxies `/api/*` requests directly to `http://127.0.0.1:8000`. Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/).

> **Windows launcher note:** [start-movzen.cmd](start-movzen.cmd) currently calls `py -3.12`. On machines where Django 6.1.4 and `django-mongodb-backend 6.1.0` are installed under Python 3.15, run the manual commands above with `py -3.15` (or update `start-movzen.cmd` to `-3.15`).

---

## Machine Learning Setup (Optional for Personalized Picks)

The API lazily loads `ML/models/movzen_hybrid_v3.joblib` (gitignored). To train or regenerate it from MovieLens data (`Data/movie.csv`, `Data/link.csv`, and `Data/rating.csv` or the sibling `Movie_recommendation_system_Data/MovieLens 20M Dataset/rating.csv`):

```powershell
py -3.15 -m pip install -r ML/requirements.txt
py -3.15 ML/train.py
```

By default, training bounds collaborative ratings to MovieLens user IDs `≤ 5000` while retaining the full movie catalog. Pass `--max-user-id 0` to train on all users if memory permits. See [ML/README.md](ML/README.md) for dataset licensing notes (keep TMDB data out of ML training unless TMDB grants written permission) and notebook evaluation details (`ml .ipynb`).

---

## Main Routes

### Website Routes (`Frontend/src/App.jsx`)
`/`, `/discover`, `/movies`, `/movies/:id`, `/series`, `/series/:id`, `/recommendations` *(signed in)*, `/watchlist`, `/history`, `/payments`, `/profile`, `/settings`, `/personalization`, `/signin`, `/signup`, `/admin` *(owner only)*. Legacy `/genres` and `/search` redirect to `/movies`.

### Backend API Routes (`Backend/movies/urls.py`)
- **Auth:** `/api/auth/session/`, `/api/auth/signup/`, `/api/auth/login/`, `/api/auth/google/`, `/api/auth/profile/`, `/api/auth/logout/`
- **Owner Admin:** `/api/admin/overview/`, `/api/admin/users/`, `/api/admin/users/<user_id>/tier/`
- **Activity & Watchlists:** `/api/activity/`, `/api/activity/sync/`, `/api/activity/<movie_id>/`, `/api/watchlists/`
- **Recommendations:** `/api/recommendations/`, `/api/movies/<movie_id>/similar/`
- **Catalog Proxy:** `/api/movies/{trending,popular,top-rated,upcoming,now-playing,search,discover}/`, `/api/movies/<movie_id>/`, `/api/people/search/`, `/api/series/`, `/api/series/genres/`, `/api/series/<series_id>/`, `/api/genres/`, `/api/watch/providers/`

---

## Testing & Verification

```powershell
# Backend (runs against MongoDB using a temporary test_Movzen DB, dropped afterward)
Set-Location Backend
py -3.15 manage.py test movies

# Frontend tests & production build
Set-Location Frontend
npm test
npm run build

# ML unit tests (from repository root)
py -3.15 -m unittest discover -s ML/tests
```

*(Note: on Windows PowerShell where script execution blocks `npm.ps1`, use `npm.cmd` instead of `npm`.)*

---

## Deployment (Vercel)

Create two Vercel projects from this repository:

1. **Backend** (Root Directory: `Backend/`):
   - Set `MONGO_URI` (MongoDB Atlas `mongodb+srv://...` recommended), `MONGO_DB_NAME`, a strong random `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=false`, `DJANGO_ALLOWED_HOSTS=<backend-domain>`, `TMDB_ACCESS_TOKEN`, `MOVEZEN_FRONTEND_ORIGINS=https://<frontend-domain>`, and optional `GOOGLE_CLIENT_ID`, `REDIS_URL`, `MOVZEN_MODEL_PATH`, and `MOVEZEN_CROSS_SITE_COOKIES`.
   - Ensure the trained `movzen_hybrid_v3.joblib` artifact is accessible at `MOVZEN_MODEL_PATH` if serving `/api/recommendations/`.
2. **Frontend** (Root Directory: `Frontend/`, or root `vercel.json`):
   - Set `VITE_API_BASE_URL=https://<backend-domain>/api` (and `VITE_GOOGLE_CLIENT_ID` if enabling Google Sign-In) for Production and Preview.
   - `Frontend/vercel.json` handles SPA rewrites.

> **Before deploying cross-domain cookies:** check `Backend/config/settings.py` to remove the duplicate `SESSION_COOKIE_SAMESITE` / `CSRF_COOKIE_SAMESITE` / `*_SECURE` assignments at the bottom so `MOVEZEN_CROSS_SITE_COOKIES=true` takes effect cleanly.

---

## Attribution & Notes

- **TMDB Attribution:** This product uses the TMDB API but is not endorsed or certified by TMDB. See [TMDB's API documentation](https://developer.themoviedb.org/docs) and [attribution guidelines](https://www.themoviedb.org/about/logos-attribution).
- **Pre-existing Git conflicts:** `Docs/TECH_STACK.md`, `Backend/.env.example`, and `ML/README.md` still contain unresolved merge conflict markers from an earlier stash; resolve them when convenient.
- **Unused legacy file:** `Backend/movezen-local.sqlite3` is no longer used and can be safely deleted.
