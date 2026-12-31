# Movzen v1.0.0 · deployment record

[Live demo](https://movzen1.vercel.app) · [Readiness](https://movierecommendationsystem-backend-lake.vercel.app/ready/) · [Verification](TESTING.md) · [Release notes](RELEASE_NOTES.md)

## 31 December 2026

- The frontend and Django API are separate Vercel projects. Their production roots are `Frontend` and `Backend`.
- The initial cutover used [a53f58a](https://github.com/bhatiaayan30/Movzen/commit/a53f58ac5833532694ce0182a3939708e83a5b2a). [8b246ed](https://github.com/bhatiaayan30/Movzen/commit/8b246edf3a242e81c1f006e6cb5b595cc97a1e1c) fixed the cross-origin sign-out failure discovered in production. The frontend change in that revision was a regression test.
- Production MongoDB was upgraded from movies 0005 to [0006](../Backend/mongo_migrations/movies/0006_watchlist_revision.py). The affected collection contained zero documents. Its options, indexes and migration records were backed up privately and checked on an isolated replica set. The two indexes remained intact after migration.
- The API uses a private, separately packaged version 3 model. The public source tree contains the trainer and scorer. Model checksum and runtime versions are kept alongside the artifact.

## Deploying a later fix

1. Review the [issue journal](ISSUE_HISTORY.md), reproduce the bug and add a regression. Run the [local checks](TESTING.md#run-the-suite-safely) and verify [CI](../.github/workflows/verify.yml) on the release revision.
2. Record the current deployment IDs. Confirm the target database, take a restorable backup of affected data and rehearse any migration on an isolated copy. Inspect `python Backend/manage.py migrate --plan`. Only apply the reviewed migrations in a secured deployment environment. Pause affected writers during incompatible upgrades.
3. The frontend follows `main`. The [backend configuration](../Backend/vercel.json) excludes `main` from automatic Git deployments because those builds lack the private model. Preview builds remain enabled. Use the manual API packaging steps below to keep recommendations available.
4. Stage and promote the API first, followed by any dependent UI change. Check public readiness after warm-up. Require the database, catalog and model to be ready. Repeat [the production journeys](TESTING.md#production-verification) and clean up synthetic accounts.
5. Date the changelog and record the issue IDs and test results. Keep published tags fixed. For a later patch use the next version and prepare new notes. The [workflow](../.github/workflows/verify.yml) publishes only the verified `v1.0.0` tag.

### API packaging

Start with an empty staging directory **outside the repository** and an authorized Vercel CLI session. Export only the committed backend with `git archive`, retaining its `Backend/` directory. Verify the trusted [model](ML_MODEL.md#reproduce-and-serve) against its private checksum, then copy it to `Backend/movzen_hybrid_v3.joblib` in that staging directory. Exclude private environment files, credentials, CSVs and local environments. Vercel supplies production settings.

From the staging root, target the existing API project and team using their names or IDs. The shell variables name the project, team and full Git revision.

```sh
vercel deploy --project "$API_PROJECT" --scope "$TEAM" --prod --skip-domain \
  --env MOVZEN_MODEL_PATH=movzen_hybrid_v3.joblib \
  --env MOVZEN_REQUIRE_CATALOG=true --env MOVZEN_REQUIRE_RECOMMENDATIONS=true \
  --env MOVZEN_PREWARM_MODEL=true --meta movzenRevision="$REVISION"
```

Check the deployment in an authenticated browser. Promote its verified ID with `vercel promote "$DEPLOYMENT_ID" --scope "$TEAM"`. The production readiness URL can return a temporary 503 during cold start. Investigate persistent failures before continuing.

### Deployment settings

| Target | Values to verify |
|---|---|
| API · [Backend](../Backend/) | `DJANGO_DEBUG=false`, strong private `DJANGO_SECRET_KEY`, exact `DJANGO_ALLOWED_HOSTS`, `MONGO_URI`, `MONGO_DB_NAME`, `TMDB_ACCESS_TOKEN`, `GOOGLE_CLIENT_ID`. |
| Browser access | Set `MOVEZEN_FRONTEND_ORIGINS` to the exact HTTPS frontend origins. Use `MOVEZEN_CROSS_SITE_COOKIES=true` for cross-site sessions. Both names intentionally use **MOVEZEN**. Register the same frontend origin with Google. |
| Model and cache | Point `MOVZEN_MODEL_PATH` at the deployed file. Set `MOVZEN_REQUIRE_RECOMMENDATIONS=true` and `MOVZEN_REQUIRE_CATALOG=true`. Configure `REDIS_URL` for shared cache and pagination across workers. |
| UI · [Frontend](../Frontend/) | Use `npm ci` and `npm run build`, serve `dist`. Set `VITE_API_BASE_URL` to the HTTPS API URL ending in `/api`, `VITE_GOOGLE_CLIENT_ID` to the same public client ID and `VITE_SITE_URL` to the site origin before building. |

## Rollback

Keep writes paused during recovery. For a code-only change, return to the previous compatible API and client deployments and rerun readiness and account checks. After compact watchlist writes, preserve a fresh snapshot and reconcile changes before reverting to any older code that expects expanded lists. Reversing migration 0006 alone can discard the shared catalog and revisions.
