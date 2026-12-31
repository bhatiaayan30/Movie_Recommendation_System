# Five-minute Movzen demo

[Live demo](https://movzen1.vercel.app) · [Setup](../README.md#run-locally) · [Architecture](ARCHITECTURE.md) · [Evidence](TESTING.md)

**Before the interview** — Open a clean guest window, a disposable local account and the [model results](ML_MODEL.md). Check [live readiness](https://movierecommendationsystem-backend-lake.vercel.app/ready/) for three ready features. For a repeatable account demo use a local instance with a trained model and a disposable account.

## Walkthrough

| Time | Show | Explain |
|---|---|---|
| 0:00–0:45 | Search for Inception. Open its details and pick a streaming region. | “The browser calls my Django API. It keeps the catalog token on the server and gives the UI a consistent response.” |
| 0:45–1:30 | Save the film, mark it watched and reload the watchlist and history. | “Guests can try it without registering. Their lists and history stay in this browser.” |
| 1:30–2:30 | Use a fresh local account, confirm the imported film, then rate Interstellar. Open **For you**. | “The API combines four signals and filters out titles I have already saved, watched or rated. I can change the ranking without retraining the model.” |
| 2:30–3:30 | Show [the evaluation table](ML_MODEL.md#held-out-ndcg10) and compare one rating with an established profile. | “I tuned with an earlier time window, then evaluated on later ratings. The selected model ranked established profiles better. With one rating, the older model was slightly ahead.” |
| 3:30–4:30 | Open a third film in two signed-in tabs. Rate it in one, mark it watched in the other and reload. | “Separate edits should survive. If two tabs overwrite the same value, the API checks the earlier state and can return a conflict.” |
| 4:30–5:00 | Narrow the window, open TV details and show [MOV-040](ISSUE_HISTORY.md) and its [browser test](../Frontend/e2e/poster-layout.mjs). | “Live artwork exposed a phone layout bug. I reproduced the overlap before fixing it and now test two kinds of details at four widths.” |

If the catalog is unavailable, use the labeled sample feed or the [desktop](Screenshots/desktop-home.png) and [phone](Screenshots/mobile-inception.png) captures. If sign-in or the model is unavailable, use the [sequence diagram](ARCHITECTURE.md#a-save-from-two-tabs) and offline evaluation. Keep personal accounts, environment files and browser storage out of screen sharing.

## Questions worth preparing for

**Why a revision on watchlists and field edits on activity?** Membership and shared cards live in one document, where a revision can guard the whole change. A movie's rating and watched state can change independently. A field edit protects the value being changed while preserving other edits.

**What happens when an external dependency is slow?** Catalog calls are bounded and can return partial pages. Ranking can finish with poster placeholders. A process can respond at the root while readiness reports a failed dependency.

**What is the important limitation?** The model learns from historical movie ratings. New or unmapped titles can appear in discovery without appearing in personal recommendations. The next evaluation would use new users excluded entirely from fitting.

**How is access controlled?** Django verifies the session, CSRF token and required permission. A paid tier or an unverified email does not confer admin access. Billing is a preview.

## Résumé wording

- Built Movzen with React, Django and MongoDB, supporting movie and TV discovery, Google sign-in and revision-controlled watchlists.
- Trained a hybrid recommender on 750,512 MovieLens ratings and evaluated 828 history scenarios, achieving 0.1686 NDCG@10 for established profiles versus 0.1025 for popularity.
- Verified account synchronization and discovery with 167 automated tests and eight Chromium layout checks.
