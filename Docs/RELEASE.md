# Movzen v1.0.0 release checklist

**Status on 31 December 2026** — Candidate verified locally. The [public demo](https://movzen1.vercel.app) runs an earlier build. The production database is at movies 0005. No stable tag has been assigned.

| Gate | Evidence |
|---|---|
| Local code, migrations and UX | Complete. [165 tests, eight layout checks, live catalog journeys and production build](TESTING.md). |
| Local model | Complete. [Chronological evaluation](ML_MODEL.md), private artifact with checksum and runtime versions, and signed-in recommendations against an isolated database. |
| Existing deployment | Live TMDB, guest journeys, owner-tested Google login and read-only production database checks passed. Hosted readiness returned 404. |
| Release revision | Pending. Commit the reviewed changes, run [CI](../.github/workflows/verify.yml) on the exact revision and deploy both services from that revision. |
| Production upgrade | Pending. Deliver the trained model, back up MongoDB, apply [0006](../Backend/mongo_migrations/movies/0006_watchlist_revision.py) and verify the new deployment. |

## 1. Prepare one release revision

- [ ] Review `git status --short` and `git diff --check`. Include new source, tests, environment examples, migration, workflow, docs and screenshots. Exclude credentials, local environments, datasets and generated artifacts. Confirm the npm lockfile matches the frontend.
- [x] Rehearse [fresh installation and a 0005 upgrade](TESTING.md#upgrade-rehearsal) on disposable databases. Verify legacy and compact list reads, replay and conflict handling.
- [x] Train a private [version 3 model](ML_MODEL.md#reproduce-and-serve). Record its checksum and runtime versions in the accompanying manifest.
- [ ] Deliver the artifact separately to the backend. Check its checksum against the manifest and confirm it loads within the host's storage, memory and startup limits.
- [ ] Record both previous deployment IDs. Keep a restorable database backup and the prior model. Confirm the rollback procedure in staging.

### Deployment settings

| Target | Values to verify |
|---|---|
| API · [Backend](../Backend/) | `DJANGO_DEBUG=false`, strong private `DJANGO_SECRET_KEY`, exact `DJANGO_ALLOWED_HOSTS`, `MONGO_URI`, `MONGO_DB_NAME`, `TMDB_ACCESS_TOKEN`, `GOOGLE_CLIENT_ID`. |
| Browser access | Set `MOVEZEN_FRONTEND_ORIGINS` to the exact HTTPS frontend origins. Use `MOVEZEN_CROSS_SITE_COOKIES=true` for cross-site sessions. Both names intentionally use **MOVEZEN**. Register the same frontend origin with Google. |
| Model and cache | Point `MOVZEN_MODEL_PATH` at the deployed file. Set `MOVZEN_REQUIRE_RECOMMENDATIONS=true` and `MOVZEN_REQUIRE_CATALOG=true`. Configure `REDIS_URL` for shared cache and pagination across workers. |
| UI · [Frontend](../Frontend/) | Use `npm ci` and `npm run build`, serve `dist`. Set `VITE_API_BASE_URL` to the HTTPS API URL ending in `/api`, `VITE_GOOGLE_CLIENT_ID` to the same public client ID and `VITE_SITE_URL` to the site origin before building. |

## 2. Upgrade the deployment

- [ ] Schedule a coordinated cutover. Pause writes and drain old clients and API instances. Verify the backup and the exact database target. The local launcher runs migrations automatically and must stay away from production.
- [ ] From the authorized deployment environment, inspect `python Backend/manage.py showmigrations movies` and `python Backend/manage.py migrate --plan`. Review every pending operation before applying `python Backend/manage.py migrate --noinput`. Confirm movies 0006 is applied.
- [ ] Deploy the API and client together. Check the API root, then [readiness](https://movierecommendationsystem-backend-lake.vercel.app/ready/) after warm-up. Require HTTP 200 with **database**, **catalog** and **model** all ready. Investigate a persistent 503 or any disabled dependency.
- [ ] Allow a release test account through first. Repeat [the browser journeys](TESTING.md#browser-verification) on desktop and mobile. Verify Google sign-in, reload, logout, login again, a pre-existing watchlist, a new list edit, watch history and a rating. Confirm **For you** returns picks that exclude those films. A working similar-movies fallback alone does not verify the model.
- [ ] Restore general traffic after the checks pass. Monitor errors, failed saves and cold-start readiness. Record the deployment links, commit, migration, test results and date in [the verification record](TESTING.md).

### If a check fails

Keep writes paused. Before any compact-list writes, restore the previous client, API and model together after confirming schema compatibility. After conversion, the earlier API cannot safely read the compact lists. Preserve a fresh snapshot, reconcile changes made since backup and use a tested conversion or coordinated restore before reverting. Reversing migration 0006 alone can discard the shared catalog and revisions.

## 3. Publish once

- [ ] Update the [README](../README.md), [changelog](../CHANGELOG.md), [demo guide](DEMO.md) and this status with the actual release date and verified deployment. Move the candidate notes under `v1.0.0` and retain an empty Unreleased heading for future fixes.
- [ ] Verify CI and deployment on the final release commit, including any documentation updates. Compare the full revision with `git rev-parse HEAD` and confirm that the working tree is clean and `v1.0.0` is unused.
- [ ] From that verified commit, create and push one annotated tag, then publish [a GitHub release](https://github.com/bhatiaayan30/Movzen/releases) using the short draft below. Keep the tag fixed. Use `v1.0.1` only if a subsequent fix is shipped.

```sh
git tag -a v1.0.0 -m "Movzen v1.0.0 — first stable portfolio release"
git push origin refs/tags/v1.0.0
```

### Draft for GitHub Releases

**Movzen v1.0.0 — Movie discovery and personalized recommendations**

Explore movies and TV, keep a watchlist across sessions and get movie recommendations based on ratings and genre preferences. The first stable release combines a React frontend, Django API, MongoDB and an offline MovieLens model.

- Guest lists and history, Google sign-in, decimal ratings and conflict-aware account sync.
- A hybrid ranker evaluated on 828 historical user scenarios.
- 165 automated tests across the project and eight dedicated Chromium layout checks for movie and TV details.

[Demo](https://movzen1.vercel.app) · [Changes](https://github.com/bhatiaayan30/Movzen/blob/v1.0.0/CHANGELOG.md) · [Setup](https://github.com/bhatiaayan30/Movzen/tree/v1.0.0#run-locally)

Self-hosting requires MongoDB and a separately trained model for personalized picks. Billing remains a preview.
