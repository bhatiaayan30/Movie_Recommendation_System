# Movzen changelog

Versions mark a tested frontend, API and database schema together. Model format versions are independent. See the [issue journal](Docs/ISSUE_HISTORY.md) for causes and regression evidence.

## Unreleased

## v1.0.0 · 31 December 2026

[Live demo](https://movzen1.vercel.app) · [Verification](Docs/TESTING.md) · [Deployment guide](Docs/RELEASE.md)

### Included in the first portfolio release

- Movie and TV discovery, title details, search, filters, a sample catalog and regional streaming options.
- Guest watchlists and history, optional Google sign-in, email accounts, decimal ratings and scoped administration.
- A MovieLens hybrid recommender with genre preferences, exclusions and a reproducible chronological evaluation.

### Fixed since the previous public build

| Area | Changes | Journal |
|---|---|---|
| Account data | Protect concurrent edits, avoid split membership writes, keep failed saves visible, resolve pending changes at logout, recover profile updates and defer oversized guest imports. | MOV-001–007 |
| Catalog and serving | Package scoring with the API, limit provider work, skip unnecessary writes, separate failed sessions from guest mode, restore watch chronology and improve page continuity. | MOV-008–013 |
| Quality and operations | Bound artwork waits, validate models, remove repeated admin queries, align ranking and evaluation, add release tests, readiness and surface contrast checks. | MOV-014–020 |
| User experience | Keep region selection usable, improve phone guidance and keyboard navigation, clarify guest activity, counts, genre caps, TV searches, sample data and billing. | MOV-021–029 |
| Follow-up verification | Preserve malformed guest data, correct sample genres, remove duplicate or contradictory messages, improve narrow layouts and prevent live posters covering metadata. | MOV-030–040 |
| Production sign-in | Deliver the rotated CSRF token to the separate frontend origin so an immediate save or logout succeeds. | MOV-041 |

### Upgrade notes

Apply [migration 0006](Backend/mongo_migrations/movies/0006_watchlist_revision.py) before enabling the new client and API together. Older APIs cannot safely read the compact list representation after conversion. Back up first. A backend-only deployment also needs its own trusted model artifact.

## Earlier development milestones

These dates refer to Git commits. The [earlier audit index](Docs/ISSUE_HISTORY.md#earlier-technical-audit-by-original-id) maps all 28 historical findings to evidence and remaining limitations.

| Date | Change | Reference |
|---|---|---|
| 30 Dec 2026 | Google login handling, metadata, responsive navigation and the API root | `edd40d0`, `15c0a00`, `334cb15`, `b5b23dc` |
| 28 Dec 2026 | Account and catalog expansion, TV genre support, page stitching and local data paths | `b2197d5`, `18a3d57` |
| 23–27 Dec 2026 | Python 3.12 startup, deployment configuration and optional display metadata | `3ad66d1`, `62c6cc5`, `77aa88c`, `bea6f1d` |
| 11–22 Dec 2026 | Initial web app, training notebook, title pages, account features and filters | `06901f9`, `ad0ba4f`, `7b727a0`, `8ef0227`, `4caed27` |
