# Verification record

[Release checklist](RELEASE.md) · [Fix history](ISSUE_HISTORY.md) · [Workflow](../.github/workflows/verify.yml)

## Release results · 31 December 2026

The first [hosted run](https://github.com/bhatiaayan30/Movzen/actions/runs/52905287029) verified candidate `a53f58a`. Two additional regressions in `8b246ed` cover the CSRF token rotation bug found at cutover. The totals below include both.

| Check | Outcome | Coverage |
|---|---|---|
| [Frontend](../Frontend/tests/) | 55 passed | Mounted components, guest storage, account saves, search, validation and fallback data |
| [Django](../Backend/movies/) | 93 passed on a replica set | Sessions, authorization, conflict handling, watchlists, filters, recommendations and health checks |
| [ML](../ML/tests/) | 15 passed | Fitting, ranking, model validation and training CLI |
| [Independent Python regressions](../Tests/) | 4 passed | Recommender behavior outside Django |
| [Chromium layout](../Frontend/e2e/poster-layout.mjs) | 8 passed | Movie and series details at 320, 390, 700 and 1440 px with loaded posters |
| Install and build | Passed | Clean npm install from lockfile and production Vite build, 1,690 modules. Python dependencies passed `pip check`. |
| Database and service | Passed | No missing migrations. Migrated fresh standalone and replica-set databases through 0006. Deployment checks and isolated backend scorer passed. |
| [Model evaluation](ML_MODEL.md) | Reproduced | 828 held-out user and history combinations |

**167 distinct automated tests plus eight browser layout checks.** The earlier candidate passed its 92 Django tests on both standalone and replica-set configurations. The browser check reproduced a mobile poster overlapping metadata before the CSS fix and passed afterward.

Tested on Windows with Python 3.12, MongoDB 9.0.4, Node.js 26.13.0, Vite 8.4.2 and Chromium 159.0.8154.6. CI uses Linux and MongoDB 8.0. Physical phones and Safari remain unverified. Touch emulation exercises responsive behavior in Chromium.

## Run the suite safely

Use a clean checkout, a **disposable local MongoDB instance**, and a fresh PowerShell terminal at the repository root. Complete [dependency installation](../README.md#run-locally) first. Test runs create and drop databases. Never use a deployment connection or a production environment file. Explicit overrides below keep the test target local.

```powershell
$env:PYTHON_DOTENV_DISABLED = '1'
$env:MONGO_URI = 'mongodb://127.0.0.1:27017/movzen_qa'
$env:MONGO_DB_NAME = 'movzen_qa'
$env:DJANGO_DEBUG = 'true'
$env:DJANGO_ALLOWED_HOSTS = 'testserver,localhost,127.0.0.1'
$env:MOVZEN_PREWARM_MODEL = 'false'
$env:REDIS_URL = ''

Backend/.venv/Scripts/python.exe -m pip check
Backend/.venv/Scripts/python.exe Backend/manage.py makemigrations --check --dry-run
Backend/.venv/Scripts/python.exe Backend/manage.py migrate --noinput
Backend/.venv/Scripts/python.exe Tests/check_release.py
Push-Location Backend
.venv/Scripts/python.exe manage.py test --noinput
Pop-Location
Backend/.venv/Scripts/python.exe -m unittest discover -s ML/tests
Backend/.venv/Scripts/python.exe -m unittest discover -s Tests

Push-Location Frontend
npm ci
npm test
npm run build
npx --no-install playwright-core install chromium
npm run test:browser
Pop-Location
```

For a local replica set, use its loopback connection string and disposable database name in both settings. To use installed Chrome instead of downloading Chromium, set `$env:CHROMIUM_CHANNEL = 'chrome'` before the browser run. This test serves the production bundle on loopback and intercepts API and artwork requests.

### Upgrade rehearsal

A second, isolated replica set was migrated to movies 0005. A synthetic member had two lists sharing a film and the second selected. Applying 0006 preserved both lists and the selection and initialized an empty catalog at revision zero. The API then saved a compact edit at revision one, expanded the shared cards on read, left an identical replay at revision one and rejected a stale change with 409. This exercise touched no production account.

The private release artifact also passed Django load and scoring checks for 20 cold picks, 20 personalized picks with exclusions and similar films. The separate runtime manifest records the checksum and package versions.

### Reviewed output

- Django `models.W027` means MongoDB cannot enforce the declared check constraint. Keep request validation and regression tests in place, including for new writers.
- Django `security.W021` flags HSTS preload. This deployment does not opt into preload. The [deployment check](../Tests/check_release.py) reports the reviewed warnings and fails on unexpected ones.
- npm reports a transitive deprecation for `whatwg-encoding`. No tests were skipped.

## Browser verification

The original UX pass recorded 27 checks across desktop and mobile layouts, including 1440 × 900, 390 × 844 and 320 × 640. Controlled fixtures covered missing flags, sample data and feed totals. The [nine UX entries](ISSUE_HISTORY.md) record observed outcomes for MOV-021 through MOV-029. Repeat with a clean browser profile and a disposable test account.

| Area | Pass condition |
|---|---|
| Region and keyboard | Block flag images at 320 px. Country code and region selector remain usable. Each card has a single title destination and separate action buttons. |
| Profile and guest mode | Fewer than seven phone digits fail. A formatted seven-digit number survives reload. Guest copy explains which activity requires login. |
| Counts and genres | Try zero, one and partial pages. The counts agree with the rendered cards. At eight selected genres, remove one and choose another. |
| TV and sample catalog | One letter shows a hint. Two letters update the heading after the debounce. A sample feed is labeled and a live one clears that label. |
| Plans | Guests see guest status, members see their account tier and neither has a working checkout. |

### Candidate with live catalog

Local production frontend bundle, local Django server, isolated replica set at migration 0006, freshly trained model and live TMDB. Desktop and touch-emulated mobile completed the guest journey with no uncaught page errors. Search for Inception, save and mark watched, reload the watchlist and history, open TV details, try genre 10765, check a missing client route and return to Discover and Home. The five-digit genre returned 30 shows. Both layouts loaded the Google library and enabled its button.

A synthetic desktop account imported the guest data, rated Interstellar and received 20 recommendations excluding both Inception and Interstellar. After logout and another login, saved activity persisted. The readiness endpoint initially returned 503 during cold start and then 200 with database, model and catalog ready. Google account consent was exercised on the public site only.

## Production verification

**31 December 2026** · [Movzen](https://movzen1.vercel.app) · [Django API](https://movierecommendationsystem-backend-lake.vercel.app/) · [Readiness](https://movierecommendationsystem-backend-lake.vercel.app/ready/)

| Target | Observed result |
|---|---|
| Database | Verified the production replica set. Applied movies 0006, preserved the watchlist indexes and verified an empty migration plan afterward. |
| Catalog | Movie search returned Inception and TV search returned Arcane. Genre 10765 returned 30 shows in the browser. Counts can change. |
| API | Cold-start readiness initially reported timeouts. On retry the database, model and catalog were ready with HTTP 200. Similar movies returned five results with source `movzen-content-model`. |
| Access controls | Guest session and CORS checks passed with the exposed CSRF header. Anonymous access to personalized recommendations returned 401. |
| Guest journey | Desktop and touch-emulated mobile completed search, details, save, watched, reload, TV filters, missing route, Discover and Home. Loaded posters cleared the metadata. |
| Google sign-in | The owner manually confirmed sign-in, persistence on reload and sign-out after the initial cutover. The subsequent token fix covers Google login with a mocked provider and enforced CSRF. |
| Member journey | A synthetic member imported guest data, rated Interstellar, received 20 recommendations excluding Inception and Interstellar, signed out, signed in again and recovered the activity. Immediate logout without reloading succeeded on the corrected API. Test records were removed and cleanup verified. |

### Why the final check caught MOV-041

The local development proxy serves the browser and API on the same origin. On the live site, the frontend cannot read the API cookie directly. After login, the browser needed the new masked CSRF token in the response header. On the initial deployment a second login followed by immediate sign-out returned 403. A page reload concealed the defect by fetching a fresh session. All three login paths now issue the header. The [regression](../Backend/movies/tests.py) also confirms that the old token remains invalid.
