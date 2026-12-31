# Movzen

Choose a film, save it to a list and see how your ratings change the next set of recommendations. Movzen combines live movie and TV discovery with a MovieLens recommender, a React interface and a Django API backed by MongoDB.

**[Open the live demo](https://movzen1.vercel.app)** · [Five-minute walkthrough](Docs/DEMO.md) · [Architecture](Docs/ARCHITECTURE.md) · [Model results](Docs/ML_MODEL.md) · [Fix history](Docs/ISSUE_HISTORY.md)

![Movzen home with a featured movie, navigation and watchlist controls](Docs/Screenshots/desktop-home.png)

**v1.0.0 release candidate** · The public demo currently runs an earlier build. The [verification record](Docs/TESTING.md) distinguishes hosted and local results. The [release checklist](Docs/RELEASE.md) tracks the database migration, model delivery and final deployment.

## Try it in two minutes

1. Open [Inception](https://movzen1.vercel.app/movies/27205). Add the film to a watchlist, mark it watched and reload. A guest's lists and history stay in that browser.
2. Explore [TV series](https://movzen1.vercel.app/series?query=Arcane) or filter movies by genre, decade, runtime and streaming region.
3. Sign in to sync across sessions. In the model-enabled build, rate another movie and open **For you**. The ranking excludes rated, watched and saved movies. Choose up to eight genres to steer the results.

<p align="center">
  <img src="Docs/Screenshots/mobile-home.png" width="29%" alt="Mobile discovery home">
  <img src="Docs/Screenshots/mobile-inception.png" width="29%" alt="Inception with rating, year and watchlist actions">
  <img src="Docs/Screenshots/mobile-breaking-bad.png" width="29%" alt="TV series details and season count">
</p>

## Engineering highlights

| Problem | Implementation | Evidence |
|---|---|---|
| Two browser tabs edit the same account | Field-level activity updates, conditional writes and versioned watchlists prevent stale replacements. | [Concurrency tests](Backend/movies/test_release.py) |
| A save fails during logout | Separate pending changes for activity and lists, retry feedback and an explicit discard decision protect unsaved work. | [Mounted React tests](Frontend/tests/release.test.js) |
| Catalog pages overlap or stall | Reuse spillover and consumed IDs across pages, bound provider work and label partial results. | [Catalog code](Backend/movies/views.py) |
| Recommendations need to work with little history | Combine TF-IDF, item similarity, latent factors and popularity. Use popularity for an unfiltered cold start. | [Ranking code](Backend/movies/recommender.py) |
| The process responds but a dependency is missing | Separate process liveness from database, model and catalog readiness. | [Readiness probes](Backend/movies/readiness.py) |

### Measured results

- **750,512 ratings** from **5,000 MovieLens users** in the bounded training run. The catalog contained **27,278 movies**, including **26,991** with usable TMDB mappings.
- **0.1686 NDCG@10** for established profiles in a chronological offline evaluation. The evaluation used **207 users across four history conditions**. [Method, baselines and limitations](Docs/ML_MODEL.md)
- **165 automated tests** across React, Django and Python, plus **eight Chromium layout checks**. [Commands and browser evidence](Docs/TESTING.md)

## How it works

```mermaid
flowchart LR
    UI["React 19 · Vite 8"] -->|JSON and session cookies| API["Django 6.1"]
    API --> DB[(MongoDB)]
    API --> TMDB["TMDB catalog"]
    API --> Rank["Hybrid scorer"]
    API --> Cache["Redis or local cache"]
    Train["Offline MovieLens training"] --> Model["Version 3 artifact"]
    Model --> Rank
```

React Router handles navigation. Django owns catalog credentials, validates Google identities, stores sessions and checks admin permissions. Training uses pandas, NumPy, SciPy and scikit-learn. TMDB provides display data. The default model trains on MovieLens data.

## Run locally

Use Python 3.12, Node.js 26 with npm and a running local MongoDB instance. The commands below use PowerShell from the repository root. Start with a clean checkout and an isolated development database. Keep production settings in the deployment environment. The commands below use a local database even when an existing environment file points elsewhere.

```powershell
py -3.12 -m venv Backend/.venv
Backend/.venv/Scripts/python.exe -m pip install -r Backend/requirements.txt
npm --prefix Frontend ci
if (!(Test-Path Backend/.env)) { Copy-Item Backend/.env.example Backend/.env }
if (!(Test-Path Frontend/.env)) { Copy-Item Frontend/.env.example Frontend/.env }
```

The examples use localhost and the sample catalog. For live listings, set `TMDB_ACCESS_TOKEN` in **Backend/.env**. To enable Google login, match `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID` and register the exact browser origin. Keep database credentials, Django secrets and the TMDB token out of the frontend.

Run these commands in the same PowerShell terminal to keep writes local.

```powershell
$env:MONGO_URI = 'mongodb://127.0.0.1:27017/movzen_dev'
$env:MONGO_DB_NAME = 'movzen_dev'
$env:REDIS_URL = ''
$env:DJANGO_DEBUG = 'true'
$env:DJANGO_ALLOWED_HOSTS = '127.0.0.1,localhost'
$env:MOVEZEN_FRONTEND_ORIGINS = 'http://127.0.0.1:5173'
$env:MOVEZEN_CROSS_SITE_COOKIES = 'false'
Backend/.venv/Scripts/python.exe Backend/manage.py migrate --noinput
Backend/.venv/Scripts/python.exe Backend/manage.py runserver 127.0.0.1:8000
```

In a second terminal, from the same root, run the frontend.

```powershell
$env:VITE_API_BASE_URL = '/api'
npm --prefix Frontend run dev -- --host 127.0.0.1 --strictPort
```

Open [localhost on port 5173](http://127.0.0.1:5173). Vite proxies `/api` to Django. **Windows shortcut** — [start-movzen.cmd](start-movzen.cmd) runs migrations automatically. Only launch it with local database and frontend settings. On macOS or Linux, use `python3.12` and the virtual environment's `bin/python` executable.

### Enable personalized recommendations

Create a `Data/` directory at the repository root. Place MovieLens 20M CSVs named `rating.csv`, `movie.csv` and `link.csv` inside it. Train locally and restart Django. Datasets and generated model files are excluded from Git.

```powershell
Backend/.venv/Scripts/python.exe ML/train.py --max-user-id 5000
```

Enable `MOVZEN_REQUIRE_RECOMMENDATIONS=true` and `MOVZEN_REQUIRE_CATALOG=true` when verifying a full installation. Check [readiness](http://127.0.0.1:8000/ready/) for three **ready** features. The sample setup intentionally leaves optional probes disabled.

## Project guide

| Topic | Where to look |
|---|---|
| Code and data flow | [Source map](Movzen_structure.md) · [Architecture](Docs/ARCHITECTURE.md) · [API reference](Docs/API.md) |
| Model and evaluation | [Model card](Docs/ML_MODEL.md) · [Training guide](ML/README.md) · [Notebook](ml%20.ipynb) |
| Quality and operations | [Testing](Docs/TESTING.md) · [CI](.github/workflows/verify.yml) · [Release guide](Docs/RELEASE.md) |
| Changes and trade-offs | [Changelog](CHANGELOG.md) · [Issue journal](Docs/ISSUE_HISTORY.md) · [Interview demo](Docs/DEMO.md) |

### Limits

Billing is a preview. Profile pictures stay on the current device. The recommender covers mapped films and cannot personalize TV shows. Cards can show placeholder art when metadata requests time out. Use a MongoDB replica set for profile transactions and shared Redis when pagination needs to survive requests across workers.

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB. [TMDB](https://www.themoviedb.org/) supplies catalog data and artwork shown in the screenshots. The training data comes from [GroupLens MovieLens 20M](https://grouplens.org/datasets/movielens/20m/).
