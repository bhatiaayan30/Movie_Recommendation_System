# Movzen QA report

> Archived development snapshot. The environment, merge status and defects below describe the original run. See the [fix history](ISSUE_HISTORY.md) and [candidate verification](TESTING.md) for current results.

## Executive summary

The local frontend builds. The browser verified a guest search-to-details-to-watchlist-to-history journey, including watchlist persistence after reload. A new regression test reproduced a failure for valid five-digit TV genre IDs. The 320px layout has horizontal overflow on the shared header. Unknown URLs redirect to the home page, and page descriptions remain generic across the sampled routes.

**Production readiness — NEEDS REVIEW.** The tested local workflows provide useful evidence, but the production deployment, live database, external integrations, signed-in workflows and additional browsers remain unverified. The working tree also has unresolved Git index conflicts. No production configuration or application code was changed.

## Environment and scope

- Local frontend — `http://127.0.0.1:5173/`, an already-running Vite server.
- Backend route prefix — `/api/`, with the Vite development proxy configured for `127.0.0.1:8000`.
- No concrete deployed Movzen URL was identified in the inspected project documentation. Deployment was **NOT TESTED**.
- Browser — ChatGPT in-app browser. Brave was also listed, but its active meeting window was left untouched. Other browsers were **NOT TESTED**.
- Source — React, React Router and Vite frontend, Django backend, MongoDB-backed application configuration, and Python recommendation/training code. TMDB supplies movie and series data. The frontend also contains a local demo catalog.
- Backend automated checks used a temporary in-memory SQLite database and local-memory cache, with standard Django app settings substituted because the installed environment lacks the MongoDB backend module. These checks do not establish production MongoDB behavior.
- Security assessment and security-focused account/access checks were **NOT TESTED**. No security findings or assurance are provided.
- No real accounts, payments, email messages or production data were used for testing. The guest browser session was used to save and mark *Inception* watched. That test activity may remain in the browser's local storage.

## Website inventory

| Route | Feature | Browser status | Evidence or limitation |
| --- | --- | --- | --- |
| `/` | Featured film, trending and catalog sections | PASS | Homepage rendered with headings and movie cards. |
| `/discover` | Mood discovery and trending | NEEDS REVIEW | Page headings rendered. Mood results were not verified. |
| `/movies` | Movie catalog, sorting and filters | PASS | Science Fiction and Top rated produced 30 cards in descending displayed score order. Interstellar's details included Science Fiction. Other combinations remain untested. |
| `/movies/:id` | Movie details, watchlist, watched state, gallery | PASS | Inception displayed details. Save and watched actions were verified in their destination views. The gallery opened, expanded and collapsed. Trailer was not tested. |
| `/series` | Series catalog, sorting, mood and search | FAIL | Comedy returned titles. Other worlds selected Sci-Fi & Fantasy and displayed a genre validation error, including after retry. See MOVZEN-005. |
| `/series/:id` | Series details, seasons and cast | PASS | `/series/224377` rendered Harry Potter, a season and cast. |
| `/watchlist` | Saved films, list selection and filters | PASS | Inception appeared after adding and remained after reload. Other list operations were not tested in the browser. |
| `/history` | Watched films | PASS | Inception appeared after marking it watched. |
| `/payments` | Billing information | NEEDS REVIEW | Page headings rendered. Transactions were not tested. |
| `/profile` | Profile and activity summary | NEEDS REVIEW | Page rendered. Account changes were not tested. |
| `/settings` | Account and browsing preferences | NEEDS REVIEW | Page rendered. Persistence was not tested. |
| `/personalization` | Appearance and preferences | NEEDS REVIEW | Page rendered. Preference changes were not tested. |
| `/recommendations` | Personalized recommendations | BLOCKED | No authorized signed-in test account was provided. Initial navigation did not establish the personalized result. |
| `/signin`, `/signup` | Account entry forms | NEEDS REVIEW | Both pages rendered. Account creation and sign-in were not performed. |
| `/genres?genre=878` | Legacy genre link | PASS | Redirected to `/movies?genre=878`. |
| `/search` | Legacy search route | PASS | Redirected to `/movies`. Search was separately verified through the header. |
| Unknown route | Missing-page handling | FAIL | `/no-such-page` redirected to `/`. See MOVZEN-002. |

The route definitions are in `Frontend/src/App.jsx`. The Django API routes in `Backend/movies/urls.py` cover catalog, search, series, activity, watchlists, recommendations and account functions. This inventory does not establish that every possible title ID or query combination works.

## Coverage and execution

| Check | Status | Result |
| --- | --- | --- |
| Frontend Node tests | PASS | 12 passed, including 4 new watchlist regression cases. |
| Vite production build | PASS | Build completed in a separate temporary output directory. |
| Python recommendation and training tests | PASS | 13 passed using Python 3.12 and the installed package directory. |
| Selected Django functional tests | PASS | 11 passed with isolated SQLite and mocked upstream responses. Coverage includes people search, catalog pagination, range validation, cache fallback and similar-title fallback. |
| New Django series genre regression test | FAIL | One test failed in all four subcases for valid five-digit IDs. It remains in the suite to reproduce MOVZEN-005. |
| Browser search | PASS | Searching Inception displayed the 2010 result and selected the matching details page. |
| Guest watchlist and history | PASS | Saved Inception, reloaded the watchlist, marked it watched and verified history. |
| Mobile navigation | PASS | Opened the menu and navigated to the series catalog. |
| Responsive width checks | FAIL | 84 route/width combinations checked for horizontal document overflow. 73 had no measured overflow and 11 overflowed. See the viewport table. |
| Live MongoDB and real provider integration | BLOCKED | The installed Python environment could not load `django_mongodb_backend`. No live database or provider write tests were performed. |
| Security assessment | NOT TESTED | Outside the scope of this audit. |
| Firefox, Safari, Edge, standalone Chrome and Brave | NOT TESTED | The requested standalone browsers were not listed by the browser tool. Brave was left untouched during an active meeting. |

Automated tests total 36 passed and 1 failed across the executed suites. The failing test contains four failing subcases. The build is counted separately. Browser route observations and viewport checks are separate from the automated test count. These checks do not cover every control or input.

## UI, UX and responsive audit

The shared navigation, catalog controls and details pages were usable in the sampled desktop flows. The narrow header clipped the menu's right edge in the 320px screenshot. Mobile navigation expanded and the Series link worked at 375px. Wider layouts were checked for document overflow, not exhaustively inspected for every visual defect.

| Requested viewport width | Routes with horizontal overflow | Status |
| --- | --- | --- |
| 320px | 11 of 12 | FAIL |
| 375px | 0 of 12 | PASS |
| 430px | 0 of 12 | PASS |
| 768px | 0 of 12 | PASS |
| 1024px | 0 of 12 | PASS |
| 1366px | 0 of 12 | PASS |
| 1920px | 0 of 12 | PASS |

The 12 routes were `/`, `/discover`, `/movies`, `/series`, `/watchlist`, `/history`, `/settings`, `/profile`, `/payments`, `/personalization`, `/signin` and `/signup`. The in-app browser reserved 15px for a vertical scrollbar on the failing pages. On the shared-header pages, the reported client width was 305px and scroll width was 326px. Signup measured 305px and 320px. Results can differ on devices with overlay scrollbars. Landscape and orientation transitions were **NOT TESTED**.

## Accessibility

Each of the 12 sampled routes contained one main `h1`. At the time of the semantic check, the main regions had no `img` elements without an `alt` attribute. This checks attribute presence only. The browser exposed named navigation, search and menu controls in its accessibility tree.

Full WCAG 2.2 AA conformance is **NEEDS REVIEW**. Keyboard focus order, focus restoration, screen-reader operation, contrast ratios, touch target sizes and all modal states were **NOT TESTED** comprehensively. The narrow-header overflow also affects access to the menu at 320px.

## Performance

The Vite production build reported the following emitted assets.

| Asset | Size | Gzip estimate |
| --- | ---: | ---: |
| JavaScript | 407.60 kB | 123.02 kB |
| CSS | 114.27 kB | 21.02 kB |
| HTML | 1.65 kB | 0.65 kB |

These are build output sizes. They exclude external fonts, images and API traffic. LCP, INP, CLS, TTFB, memory, live API latency and database query timing were **NOT TESTED**. Lighthouse was unavailable in the used environment. The HTML requests multiple Google font families, which is an optimization candidate pending a measured loading trace.

## SEO and content

Sampled pages exposed a single generic description. No canonical link or `og:title` was present in the sampled rendered documents. Some page titles were specific, including Inception, Series, Settings and History. The homepage and sampled Movies and Discover routes retained the generic title at the time of inspection. The `Frontend/public` directory contained only the logo asset. A deployed robots file, sitemap, crawler rendering and structured data were **NOT TESTED**.

## Backend and integrations

Selected Django tests passed with mocked upstream calls and an in-memory database. They establish the tested catalog logic under that setup. Live TMDB behavior, Google sign-in, MongoDB persistence, Redis, deployment integration, billing and signed-in activity were **NOT TESTED**. The local browser received catalog and details data, but the response source and live-provider status were not independently established.

## Bug register

### MOVZEN-001 — Header overflows at narrow widths

- **Severity** — Medium
- **Route** — Shared header, for example `/movies`; `/signup` also showed overflow.
- **Environment** — In-app browser, 320px viewport with a reserved scrollbar.
- **Steps** — Open `/movies`, set the viewport to 320px, inspect the right edge of the header, and compare document scroll width with client width.
- **Expected** — Navigation controls fit within the available width without horizontal scrolling.
- **Actual** — Document scroll width was 326px against a 305px client width. The menu button extended to x=326 in the observed layout.
- **Evidence** — Browser screenshot and DOM geometry. The same overflow was measured on ten shared-header routes. Signup separately measured 320px scroll width against 305px client width.
- **Root cause** — The shared header's children exceed the available width at this breakpoint. The precise combination of spacing rules needs confirmation during implementation.
- **Recommended fix** — Adjust narrow-width header spacing and layout so all controls fit while preserving usable target sizes. Review the signup minimum-width behavior separately.
- **Verification** — Repeat the width matrix and inspect the menu at 320px with a reserved scrollbar.

### MOVZEN-002 — Unknown pages redirect to the homepage

- **Severity** — Medium
- **Route** — `/no-such-page`
- **Environment** — Local Vite frontend, in-app browser.
- **Steps** — Open `/no-such-page` and observe the final URL and heading.
- **Expected** — A missing-page view communicates that the requested page does not exist.
- **Actual** — The browser ended at `/` and displayed the homepage.
- **Evidence** — Browser navigation and final URL. `Frontend/src/App.jsx` defines the wildcard route as a redirect to `/`.
- **Root cause** — The wildcard route explicitly redirects to the homepage.
- **Recommended fix** — Add a user-facing not-found route and configure deployment responses appropriately for direct requests.
- **Verification** — Open an unknown URL directly and confirm the missing-page view and deployment HTTP status.

### MOVZEN-003 — Page metadata lacks route-specific descriptions and social fields

- **Severity** — Low
- **Route** — Sampled public routes, including `/movies/27205`, `/movies` and `/discover`.
- **Environment** — Local rendered frontend.
- **Steps** — Open the routes and inspect the rendered document title, description, canonical link and `og:title`.
- **Expected** — Public catalog and title pages expose appropriate page-specific metadata.
- **Actual** — The Inception title updated, but the description remained the generic Movzen text. Canonical and `og:title` were absent in sampled documents.
- **Evidence** — Rendered DOM metadata and `Frontend/index.html`.
- **Root cause** — The HTML entry contains a single generic description. No route-specific description or canonical was observed.
- **Recommended fix** — Define metadata for public routes and title pages, including canonical URLs based on the actual deployment domain. Verify rendered and served HTML.
- **Verification** — Inspect metadata on distinct public pages and confirm correct canonical URLs after deployment.

### MOVZEN-004 — Local Python environment cannot start the configured backend

- **Severity** — High for local reproducibility
- **Route** — Backend startup and test environment.
- **Environment** — Existing `Backend/.venv` on Windows.
- **Steps** — Run the virtual environment's Python executable, then try Django setup with the installed package directory and the project settings.
- **Expected** — The project environment starts Python and loads the configured Django applications.
- **Actual** — The virtual environment failed to locate `encodings`. The Python 3.12 fallback then reported `ModuleNotFoundError: No module named 'django_mongodb_backend'` with the project settings.
- **Evidence** — Python startup error, `Backend/.venv/pyvenv.cfg`, and Django setup traceback. The configuration points to the MySQL Workbench Python installation.
- **Root cause** — The virtual environment references an unsuitable Python installation, and the fallback package directory lacks the configured MongoDB backend module.
- **Recommended fix** — Recreate the virtual environment with a supported Python installation and install the project's requirements. Verify startup against a designated local test database.
- **Verification** — Confirm the environment starts and Django loads its normal settings, then rerun functional tests against an isolated supported database.

### MOVZEN-005 — Valid five-digit TV genres are rejected

- **Severity** — High
- **Route** — `/series?genre=10765`, also affecting other five-digit TV genre IDs.
- **Environment** — Local browser and isolated Django functional test.
- **Steps** — Open Series, select **Other worlds**, and observe the results. Retry, then select Comedy for comparison.
- **Expected** — Sci-Fi & Fantasy shows matching series. Retry should recover when the request succeeds.
- **Actual** — The page shows “The reel stopped” and “Genre filters must contain numeric TV genre IDs.” Retrying repeats the error. Comedy returns titles.
- **Evidence** — Browser error at `/series?genre=10765`. The new Django test returned HTTP 400 for `10765`, `10759`, `10751` and `10765|18`.
- **Root cause** — `Backend/movies/views.py` accepts only one to four digits per genre ID. The frontend's series genre options include five-digit IDs.
- **Recommended fix** — Update the series catalog's genre-ID validation to accept the supported five-digit IDs and retain the existing separator behavior.
- **Verification** — Run `Backend/movies/test_series_genres.py` in the configured test environment, then repeat Other worlds and the other affected genre selections in the browser.

## Project state and prioritized work

1. **High** — Resolve the existing Git index conflicts before integration. The working-tree frontend built successfully, but the index still reports unmerged files. No conflict resolution was attempted.
2. **High** — Restore a reproducible local Python environment and verify the configured database using an isolated test instance. See MOVZEN-004.
3. **High** — Correct five-digit TV genre filtering. See MOVZEN-005.
4. **Medium** — Correct narrow-width overflow and retest navigation. See MOVZEN-001.
5. **Medium** — Add missing-page handling. See MOVZEN-002.
6. **Low** — Improve public-page metadata and verify against the deployment domain. See MOVZEN-003.
7. **NEEDS REVIEW** — Complete authorized signed-in, integration, accessibility, performance and cross-browser testing in a suitable test environment.

## Regression and modifications

Added `Frontend/tests/watchlists-regression.test.js` with four cases for duplicate saves, mixed identifier types, unknown lists and merge deduplication. All 12 frontend tests passed after the addition. Added `Backend/movies/test_series_genres.py` to reproduce MOVZEN-005. It currently fails in four subcases and will keep the backend test suite failing until the issue is fixed. No application fixes were implemented, so post-fix regression testing is **NOT TESTED**. The existing project changes and merge state were preserved.
