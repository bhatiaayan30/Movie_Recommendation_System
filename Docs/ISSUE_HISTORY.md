# Movzen issue history

[Release notes](../CHANGELOG.md) · [Test evidence](TESTING.md) · [Architecture](ARCHITECTURE.md)

The IDs below stay with a fix across releases. Dates use the project’s local calendar. The first 20 entries follow the production review of commit `b5b23dc`. The next nine correspond to its UX recommendations A–I. Later entries track follow-up findings. MOV-001 through MOV-041 were fixed for **v1.0.0**. A test reference names the file or behavior that would expose a regression.

## 30 December review · fixes verified 31 December 2026

### High priority

| ID | Symptom and cause | What changed | Verification |
|---|---|---|---|
| MOV-001 | A tab with old data could erase a newer rating or watch action by replacing a snapshot. | Send field edits with original values. Check the revision on full replacement and match stored fields at write time. Reject conflicts with 409. | [SyncTests](../Backend/movies/test_release.py) covers two tabs, omitted fields and stale replacement. |
| MOV-002 | Saving a list and updating activity flags separately could leave two answers for membership. | One watchlist document owns membership. Read legacy flags only for accounts without a collection. Project membership for activity and ranking. | SyncTests checks activity deletion and a failed list write. |
| MOV-003 | A successful activity request could hide a failed list save. | Track pending writes and errors separately for lists and activity. Retry only the failed resource. | [Mounted provider tests](../Frontend/tests/release.test.js) simulate one failing request and a successful retry. |
| MOV-004 | Logging out immediately could drop pending edits or send them under the next account. | Drain queued work on logout, offer a discard choice on failure, guard each write by account and warn before unloading. | Mounted logout, cancellation and failed-rating cases. |
| MOV-005 | A failed profile update could leave user, profile and admin fields inconsistent. | Use the MongoDB backend transaction on replica sets. Standalone development uses compensating writes. | SyncTests injects failures at both stages on both database configurations. |
| MOV-006 | Guest imports over the account limit could block access to the account. | Defer the import, retain local data, and offer to combine films into the default list. | Mounted over-cap import test verifies that the account remains usable. |
| MOV-007 | Repeating a movie card in multiple lists could exceed the 2,000,000-byte request limit within the advertised title limit. | Transmit a shared catalog and references. Trim optional metadata before shortening titles. Reject out-of-range references. | Compact encoding and boundary tests cover 50 lists sharing 5,000 movies. |
| MOV-008 | Deploying only the API directory lost the scorer import. | Ship the scorer in [Backend/movies](../Backend/movies/recommender.py) and re-export it to training. Supply the trained artifact separately. | [Isolated scoring check](../Tests/check_release.py) runs a child interpreter with only Backend on its project path. |
| MOV-009 | Empty or repeated provider pages could keep the request busy. | Stop on no progress and share a five-page, nine-second budget across catalog work. Return partial data where possible. | [CatalogTests](../Backend/movies/test_release.py) checks empty and delayed feeds. |

### Medium priority

| ID | Symptom and cause | What changed | Verification |
|---|---|---|---|
| MOV-010 | Replaying an unchanged activity batch rewrote timestamps and scaled poorly. | Read targeted rows, skip equal values and bulk-write conditional changes. | SyncTests checks unchanged timestamps. Isolated replays at 10, 100 and 5,000 items returned zero changes. |
| MOV-011 | HTML, timeout or an invalid session response could be mistaken for a guest. | Validate the response and show retry or explicit guest mode when the service is unavailable. | [Session regression](../Frontend/tests/release.test.js) checks HTML, invalid JSON and bad session shapes. |
| MOV-012 | Editing a rating moved a film to the front of watch history. | Order by watched time with a stable title ID tie-breaker on both client and server. | SyncTests history order and frontend history sorting. |
| MOV-013 | Adjacent composed pages could repeat movies. | Cache consumed IDs and unused results per query. Use a bounded lookback for an uncached jump. | CatalogTests checks adjacent pages, revisits and direct jumps. |
| MOV-014 | Optional artwork lookups delayed recommendations. | Bulk-read cache entries, bound misses and worker concurrency, wait up to 350 ms and keep usable fields when metadata is malformed. | CatalogTests checks slow, warm and malformed metadata. |
| MOV-015 | A malformed model could replace a working scorer. | Check mappings, integer IDs, matrix shapes, finite values, catalog columns and weights before caching. Publish trained files by atomic replacement. | Bad-artifact cache case and [model validation tests](../ML/tests/test_recommender.py). |
| MOV-016 | Admin counts fetched missing profiles repeatedly. | Aggregate tier totals, retain the distinction between unloaded and absent profiles and reuse overview data on page changes. | SyncTests checks profile lookup behavior with missing rows. |
| MOV-017 | Serving and evaluation applied different diversity settings. | Use the artifact policy, remove the browser override and keep pure popularity order for unfiltered cold starts. | [Model tests](../ML/tests/test_recommender.py), recommendation request assertions and [temporal replay](ML_MODEL.md). |
| MOV-018 | Local configuration, two lockfiles and an incomplete deployment check hid clean-install errors. | Standardize on npm, ship example settings, mount React components in tests and run migrations, scoring, tests and build in [CI](../.github/workflows/verify.yml). | Clean install and local release checks. [Hosted CI passed](https://github.com/bhatiaayan30/Movzen/actions/runs/52905287029) on the candidate. |
| MOV-019 | The API root could return success while ranking or catalog access was unavailable. | Add separate cached readiness probes, time limits and status transitions. | CatalogTests verifies recovery. A local cold model timed out and subsequently reported ready. |
| MOV-020 | Custom panel and page colors could make text unreadable. | Choose separate normal and muted text colors on each surface. | [Contrast tests](../Frontend/tests/release.test.js) require at least 4.5 to 1 on the tested surfaces. |

## UX review · verified 31 December 2026

[Mounted regressions](../Frontend/tests/release.test.js) run alongside [browser verification](TESTING.md). The initial browser matrix used desktop and two touch widths.

| ID | Problem | Fix and verification |
|---|---|---|
| MOV-021 · A | An unavailable flag left an empty button below 360 px. | Keep the country code and accessible region name. Changed countries with failing and loaded flags at 320 px. |
| MOV-022 · B | Formatting counted toward the phone minimum. | Count seven digits, allow optional punctuation and link the hint. Blocked `1-----2` and persisted `+1 (234) 567` after reload. |
| MOV-023 · C | A single card had multiple links to the same destination. | Use one focusable link wrapping poster and title, plus independent list actions. Tabbed across five desktop cards and two mobile cards. |
| MOV-024 · D | Guest copy implied ratings could be saved without an account. | Explain device storage and the sign-in requirement. Checked guest settings and movie details. |
| MOV-025 · E | A fixed page-size label contradicted actual results. | Render the total and actual page length. Checked an empty feed, one result, 12 sample films and a fixture with 20 of 41. |
| MOV-026 · F | Selecting a ninth genre silently did nothing. | Announce the limit, disable only unselected choices, and let users remove and replace selections. Verified eight, seven and eight again. |
| MOV-027 · G | TV headings showed text that had not produced a search. | Use the debounced, trimmed query only after two characters. Verified the transition to and from a one-letter query. |
| MOV-028 · H | Discover presented offline samples as live trends. | Label sample data and show a status message. Checked that the label disappears with a populated live feed. |
| MOV-029 · I | A guest badge implied an active subscription. | Separate guest access, account tier and future plans. Checked guest and signed-in views. Payments remain a preview. |

### Follow-up findings · 31 December 2026

| ID | What failed | Resolution and verification |
|---|---|---|
| MOV-030 | Malformed guest list storage could be lost on reset. | Keep a recovery copy before resetting. The malformed-storage test reads it back. |
| MOV-031 | Sample TV genres differed from the shows they filtered. | Align sample TV IDs and names. Check that 10765 returns matching sample titles. |
| MOV-032 | Single matches rendered “1 movies” and “1 titles”. | Use singular forms and correct page totals. Cover single and partial pages in mounted tests. |
| MOV-033 | One TV search character produced two instructions. | Use one live hint linked to the field. Check its ID and removal after a valid query. |
| MOV-034 | The guest profile encouraged unauthenticated ratings and members saw a sign-in prompt. | Link guests to sign-in with a return path. Describe sync for members. Check both account states. |
| MOV-035 | Required marks appeared on separate lines and narrow account buttons wrapped awkwardly. | Group each mark with its label, stack narrow actions and let account headings wrap. Inspect profile and settings on mobile. |
| MOV-036 | Genre controls and help text were hard to read at the cap. | Increase control height to 44 px, use a dashed disabled state, and explain how to swap a genre. Check touch layout and live counter. |
| MOV-037 | Long movie and TV queries could exceed the available heading width. | Wrap unbroken text. Checked a 96-character movie query and a 100-character series query. |
| MOV-038 | Guest billing still referred to a current account and the badge wrapped. | Use guest-specific copy and keep the badge together. Rechecked at 320 px. |
| MOV-039 | TV range controls left excessive vertical gaps and narrow genre links crowded their labels. | Limit range-control growth and simplify the narrow genre grid. Inspected desktop filters and mobile Discover. |
| MOV-040 | With posters loaded, the absolute-positioned film artwork obscured the year and runtime. | Give the poster a dedicated mobile grid column and put metadata below the header. The [Chromium regression](../Frontend/e2e/poster-layout.mjs) checks both movie and series layouts at four widths. |
| MOV-041 | After sign-in without a page reload, the next authenticated write could fail with 403. Django rotated the CSRF cookie but a separate frontend origin retained the pre-login header. | Return the new masked token from signup and both login paths. [Django tests](../Backend/movies/tests.py) reject the old token and allow immediate logout with the new header. [Frontend regression](../Frontend/tests/googleAuth.test.js) reuses it without reloading. |

## Earlier fixes found in repository history

Dates here identify the earliest available commit or verification evidence for a group. They do not imply an exact time of discovery. Historical **MOVZEN-** numbers in [the original QA report](QA_MOVZEN_REPORT.md) differ from the similarly named backend audit tests, so use the prefixes below when discussing an issue.

| Record | Prior problem and resolution | Evidence |
|---|---|---|
| QA-001 · 28–30 Dec | The header overflowed at narrow widths. Responsive navigation, compact controls and the later region fallback keep the 320 px header within the viewport. | `b5b23dc`, MOV-021 and mobile screenshots |
| QA-002 · 28 Dec | Unknown client paths redirected home. The wildcard route now renders a [missing-page view](../Frontend/src/pages/NotFoundPage.jsx). A host can still serve its own direct-request 404. | `b2197d5` and local browser navigation |
| QA-003 · 28–30 Dec | Detail pages inherited generic metadata. Route hooks populate descriptions, canonical links and social data when a site URL is configured. Static crawlers can still see the SPA shell. | [SEO cases](../Frontend/tests/seo.test.js), `15c0a00` |
| QA-004 · rechecked 31 Dec | A virtual environment referenced a bundled database-tool interpreter. Use standalone Python 3.12, a new virtual environment and the backend dependency file. | [Setup](../README.md#run-locally), Django start and full suite |
| QA-005 · 28 Dec | Four-digit validation rejected legitimate TV genres. Accept valid five-digit IDs and lists, including 10765 and 10765&#124;18. | [Series genre tests](../Backend/movies/test_series_genres.py), `18a3d57` |
| AUTH-01 · 28–30 Dec | An unverified password email could be mistaken for a linked identity. Check verified email and provider subject, reject conflicts and inactive users, and clear verification after email changes. | [Google tests](../Backend/movies/test_google_auth.py) and [audit regressions](../Backend/movies/test_audit_regressions.py) |
| AUTH-02 · 28–30 Dec | Cross-origin sign-in lost cookie settings or the CSRF header. Preserve deployment cookie options, expose the token and allow one controlled CSRF retry for Google login. | Audit regressions and [browser auth helpers](../Frontend/tests/googleAuth.test.js) |
| AUTH-03 · 28–30 Dec | Login limits and response headers needed repeatable checks. Exercise blocked requests, non-cacheable sessions, CSRF and response headers. Stabilize the rate-limit test clock. | `18a3d57`, audit regressions and [API tests](../Backend/movies/tests.py) |
| AUTH-04 · 30 Dec | Broken Google script loads and stale callbacks could leave sign-in unusable. Validate client configuration, reset failed loads, handle cancellation and check token audience, expiry, scopes and identity. | `edd40d0`, `15c0a00`, Google frontend and backend tests |
| AUTH-05 · 28–30 Dec | Admin access needed isolation from account signup and plan tier. Resolve active grants from the admin collection and allow only read and tier management. | [Authorization cases](../Backend/movies/test_authorization.py) cover revocation, signup and read-only access. |
| DATA-01 · 28 Dec | Inverted MovieLens names, year suffixes and non-genre tokens leaked into cards. Normalize display values and attach optional artwork separately. | Audit regressions and [service](../Backend/movies/recommendation_service.py) |
| DATA-02 · 28 Dec | Non-string fields, malformed phone numbers, zero IDs and inconsistent TV rating filters were accepted. Enforce types, digit minimums, IDs, date ranges and vote floors. | Audit regressions and API validation tests |
| DATA-03 · 28 Dec | Oversized responses carried unnecessary provider and movie detail data. Retain fields used by the UI. Filter admin results before pagination. | Audit regressions for payload slimming and admin search |
| DATA-04 · 28 Dec | Provider pages could repeat titles. Deduplicate IDs during assembly, then carry spillover across adjacent pages in MOV-013. | `18a3d57` and CatalogTests |
| DATA-05 · 28–30 Dec | Sample discovery needed consistent filter, search and provider behavior. Preserve AND/OR genre semantics, rank exact matches and avoid inventing live availability. | [Sample catalog cases](../Frontend/tests/demoCatalog.test.js) |
| DATA-06 · verified 31 Dec | Duplicate movie IDs and imports could duplicate membership. Normalize IDs, preserve the source lists and remember the chosen list. | [Watchlist regressions](../Frontend/tests/watchlists-regression.test.js) and [list helpers](../Frontend/tests/watchlists.test.js) |
| OPS-01 · 23–30 Dec | Startup, host settings and output paths differed across local and hosted builds. Use standalone Python, Vite’s dist output, configured Django hosts and a JSON service root. | `3ad66d1`, `62c6cc5`, `77aa88c`, `334cb15` and the public root check |
| OPS-02 · 28 Dec | Training data paths and tracked local datasets made reproduction fragile. Prefer local Data files, accept explicit paths and ignore generated artifacts. | `8681376`, `18a3d57` and the [training CLI](../ML/train.py) |

## Earlier technical audit by original ID

The original technical audit used **MOVZEN-001 through MOVZEN-028**. This index uses its original numbers and records what could be substantiated on **31 December 2026**. It overlaps the dated records above. A row marked partial or deferred is excluded from the fixed count. See [backend audit tests](../Backend/movies/test_audit_regressions.py) for the cases named after this audit.

| Original ID | Finding and current evidence |
|---|---|
| MOVZEN-001 | Unverified identity linking and admin claims. AUTH-01 and AUTH-05 cover ownership checks and active grants. |
| MOVZEN-002 | Cookie overrides. AUTH-02 preserves cross-site settings and exposes the CSRF header. |
| MOVZEN-003 | Merge conflicts. The release check found no unmerged index entries. The reviewed candidate was committed as `a53f58a`. |
| MOVZEN-004 | Production defaults. [Django settings](../Backend/config/settings.py) reject missing or weak production keys. [Deployment checks](../Tests/check_release.py) exercise secure cookies, HTTPS and response headers. |
| MOVZEN-005 | Repeated login requests. AUTH-03 covers throttling with a controlled clock. |
| MOVZEN-006 | Recommendation cards. DATA-01 and MOV-014 normalize titles and bound artwork requests. Placeholders remain possible. |
| MOVZEN-007 | **Partial.** Optional [model prewarming](../Backend/movies/apps.py) and MOV-019 expose startup state. The cold-start check still observed a temporary timeout. |
| MOVZEN-008 | Phone validation. DATA-02 and MOV-022 count digits and preserve accepted formatting. |
| MOVZEN-009 | Account separation. [AppContext](../Frontend/src/context/AppContext.jsx) resets account state on logout. [Regression tests](../Frontend/tests/release.test.js) exercise pending writes and cancelled accounts. |
| MOVZEN-010 | Profile persistence. MOV-005 and DATA-02 cover partial writes and invalid field types. |
| MOVZEN-011 | Stale development process. The [launcher](../start-movzen.cmd) uses the Django reloader. The verification run used newly started isolated processes. |
| MOVZEN-012 | Errors carried between sign-in and registration. [AuthPage](../Frontend/src/pages/AuthPage.jsx) clears the message, password fields and visibility on mode changes. |
| MOVZEN-013 | Missing TV titles looked like sample data. The [catalog client](../Frontend/src/api/tmdb.js) preserves provider errors and distinguishes an unknown local title. |
| MOVZEN-014 | Movie filters disappeared on navigation. [MoviesPage](../Frontend/src/pages/MoviesPage.jsx) stores search, filters and page in URL parameters. |
| MOVZEN-015 | TV collection sort and rating floor. [SeriesPage](../Frontend/src/pages/SeriesPage.jsx) clears the stale sort on tab changes. DATA-02 covers backend vote floors. |
| MOVZEN-016 | Rendering and URL failures. [Entry point](../Frontend/src/main.jsx) wraps the app in an error boundary. [URL tests](../Frontend/tests/url-and-profile.test.js) cover invalid input. |
| MOVZEN-017 | **Partial.** MOV-035 through MOV-039 improve narrow layouts and genre touch targets. No site-wide target-size certification. |
| MOVZEN-018 | Excessive initial work. [Routes](../Frontend/src/App.jsx) load on demand, the current font is requested as needed and DATA-03 trims API responses. |
| MOVZEN-019 | **Partial.** Profile photo storage reports quota failure. MOV-030 protects malformed guest lists. This does not guarantee recovery after every browser storage failure. |
| MOVZEN-020 | Search and sharing metadata. QA-003, [robots.txt](../Frontend/public/robots.txt), [sitemap](../Frontend/public/sitemap.xml) and [preview image](../Frontend/public/og-image.png) cover the assets. Static crawler limitations remain. |
| MOVZEN-021 | Admin results were filtered after slicing. DATA-03 covers filter order. MOV-016 reduces repeat lookups. |
| MOVZEN-022 | **Partial.** Sign-in and detail errors include level-one headings. [MovieCard](../Frontend/src/components/MovieCard.jsx) guards missing posters. Every gallery image state has yet to be verified. |
| MOVZEN-023 | Changing theme lost the chosen font. [Appearance updates](../Frontend/src/context/AppContext.jsx) merge preferences and validate the selected font. |
| MOVZEN-024 | [Skip navigation and guest dialog focus](../Frontend/src/App.jsx) plus MOV-020 address keyboard access and contrast. Coverage is limited to the tested controls and surfaces. |
| MOVZEN-025 | Guest copy, unnecessary syncs and invalid IDs. See MOV-010, MOV-024, MOV-034 and DATA-02. |
| MOVZEN-026 | **Deferred.** The portfolio demo focuses on saving movies. List renaming, list deletion and account-based TV activity are outside the demonstrated scope. |
| MOVZEN-027 | **Partial.** MOV-018 standardizes on npm. The original root dependency file now delegates to both current dependency lists. Earlier migration files remain in the repository. |
| MOVZEN-028 | **Scope decision.** The [evaluated model](ML_MODEL.md) uses MovieLens inputs. Optional provider training metadata stays disabled. See [data notes](../ML/README.md) before expanding scope. |

## Adding a fix later

Use the next unused MOV number. Record the observed date, user impact, cause, code change, test and verification date. Add a commit link after committing. When publishing, put the range of fixed IDs under the dated version in [the changelog](../CHANGELOG.md). Leave unshipped work under Unreleased.
