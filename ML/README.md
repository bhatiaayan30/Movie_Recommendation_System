# Movzen machine learning workspace

> See the [model card](../Docs/ML_MODEL.md) for measured results and [release guide](../Docs/RELEASE.md) for deployment.

The [backend requirements](../Backend/requirements.txt) include the libraries for the training CLI. For the evaluation notebook, use a separate environment with `pip install -r ML/requirements.txt`. Place the default input CSVs in `Data/`. Generated data and model files stay outside Git.

## Data licensing

Use TMDB API data to display catalog information in the application. Do not use TMDB API data or TMDB content to train or build an ML/AI application unless TMDB has first granted written permission under a suitable agreement. The developer API terms restrict ML/AI use. Before joining user feedback to TMDB movie IDs or catalog features for training, get written permission or clarification from TMDB. Until then, build experiments from a separately licensed dataset and keep TMDB API responses out of the training pipeline.

Potential first-party signals include ratings, watchlist actions, watched events, skips, and timestamps. Keep these separate from TMDB catalog IDs/content until TMDB confirms in writing that they may be joined for model training.

## Hybrid recommender (v3)

The [shared scorer](../Backend/movies/recommender.py), re-exported by `ML/recommender.py`, fits and serves a sparse hybrid recommender using MovieLens IDs internally. It combines genre and decade content, item-user collaborative similarity, latent factors, and a smoothed popularity prior. `link.csv` maps MovieLens IDs to TMDB IDs for the web API. Ambiguous TMDB mappings are withheld.

### Train the serving artifact

The Django API loads `ML/models/movzen_hybrid_v3.joblib` (pre-warmed in a background thread on server startup when enabled, and lazily otherwise). Train a trusted artifact from local MovieLens files and deliver it separately to each deployment environment.

From the repository root:

```powershell
Backend\.venv\Scripts\python.exe -m pip install -r Backend\requirements.txt
Backend\.venv\Scripts\python.exe ML\train.py
```

By default training reads `Data/movie.csv`, `Data/link.csv`, and `Data/rating.csv` (or the sibling `Movie_recommendation_system_Data/MovieLens 20M Dataset/rating.csv`) and limits ratings to users with IDs through 5,000. It retains every movie in `movie.csv` as a candidate, including titles with no ratings in the bounded sample. To train with all users, pass `--max-user-id 0`; that uses much more memory. Use `--ratings`, `--movies`, `--links`, and `--output` to point to another local copy. Publication is atomic so a failed training run does not replace a working artifact.

The script prints the data source, selected users, cleaned ratings, catalog coverage, mapped TMDB IDs, factor count, and data/fit times. Never commit local rating data or generated artifacts.

### Web serving and account activity

Signed-in recommendation requests use `/api/recommendations/`. User ratings are stored from 1–10 and divided by two before scoring against MovieLens ratings from 0.5–5. Watched, rated, and watchlist titles are excluded from personalized candidates. `/api/movies/<tmdb-id>/similar/` uses model content similarity when the ID is mapped and falls back to TMDB's similar-movie endpoint otherwise. The artifact is cached in process by path, modification time, and size. TMDB response caching uses Redis when `REDIS_URL` is set and Django's per-process memory cache otherwise.

Movie activity is account-scoped in MongoDB (`django-mongodb-backend`). The frontend migrates guest watchlist and watched data on sign-in, then sends field edits and versioned list writes. A watchlist entry survives deletion of a rating or watch event. Remove it from the relevant list to change membership.

### Notebook evaluation

The root `ml .ipynb` uses chronological training, validation, and test windows, passes the full MovieLens-to-TMDB crosswalk to each model fit, and reports ranking quality, catalog coverage, and intra-list genre similarity. It evaluates synthetic cold-start, one-rating, four-rating, and established-history profiles separately. Configuration selection uses the validation established-history cohort; the held-out test comparison remains separate. The notebook atomically saves the same version 3 artifact as the CLI.

### Optional TMDB enrichment

The notebook can optionally add movie overviews, keywords, and directors to the content features. MovieLens ratings still supply the collaborative and SVD training signals. MovieLens-only training (`ML/models/movzen_hybrid_v3.joblib`) remains the default.

1. Obtain written TMDB permission covering collection, storage, and model training for your intended use. Review the applicable MovieLens dataset terms as well.
2. Install the ML dependencies (`pip install -r ML/requirements.txt`). Set `TMDB_ACCESS_TOKEN` in `Backend/.env` or the environment. The collector reads `Data/link.csv` to match MovieLens IDs with TMDB IDs.
3. After permission is confirmed, collect a small batch from the repository root:

   ```powershell
   Backend\.venv\Scripts\python.exe ML/collect_tmdb_metadata.py --permission-confirmed --limit 100
   ```

   The collector writes `Data/processed/tmdb_metadata.csv` and skips previously saved IDs on subsequent runs. Missing matches use the original genre and decade features.
4. In the setup cell of `ml .ipynb`, set `USE_TMDB_METADATA = True` and `TMDB_TRAINING_PERMISSION_CONFIRMED = True` once permission is confirmed, then run all cells. The enriched model is saved separately as `ML/models/movzen_hybrid_v3_tmdb.joblib`.

Compare held-out metrics with a MovieLens-only run. TMDB metadata is a current snapshot, so it may contain information unavailable at the historical split dates.

### Data and limits

The default bounded artifact is a reproducible development baseline, not a claim of production-scale collaborative quality. It is trained on MovieLens user IDs through 5,000 to bound local resource use. Outbound recommendation titles normalize MovieLens inverted articles and strip non-genre tokens such as `IMAX`; display-only TMDB card hydration (poster/rating) is controlled by `MOVZEN_HYDRATE_RECOMMENDATION_METADATA` and never feeds TMDB data back into ML training. User-specific privacy, deletion, consent, and retention rules should be reviewed before deploying account activity storage beyond a local or controlled environment.
