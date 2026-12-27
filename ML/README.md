# MOVZEN machine learning

The root notebook `ml .ipynb` trains and evaluates a hybrid recommendation model using local MovieLens-style data. The reusable implementation is in `ML/recommender.py`. The signed-in For you page currently displays a placeholder. A serving endpoint and frontend integration remain pending.

## Folder plan

- Keep experiment scripts and notebooks in `ML/`.
- Store source datasets in `Data/raw/` and prepared data in `Data/processed/`.
- Store generated models in `ML/models/`.
- Record experiment settings, dataset versions and evaluation results alongside each experiment.

The repository ignores local datasets and common model artifact formats. Keep instructions for reproducing an experiment in version control.

## Install experiment dependencies

From the repository root, run

```powershell
py -3.12 -m pip install -r ML/requirements.txt
```

The ML environment includes data processing, classical machine learning, plotting and PyTorch packages. The Django API has a separate requirements file in `Backend/`. For GPU experiments, consult the [PyTorch installation selector](https://pytorch.org/get-started/locally/) for the appropriate build.

## Run the notebook

Install the experiment dependencies, open JupyterLab from the repository root and select the Python 3.12 kernel. Run all cells in order. The notebook reads `Data/movie.csv` and `Data/rating.csv` in chunks. Its default limits training to users with IDs up to 5000. Set `MAX_USER_ID` to `None` to use all users if memory permits.

The notebook uses global time periods for training, validation and testing. It tunes weights and diversity on validation data and compares the selected version with the original hybrid and popularity on the later test period. It saves `ML/models/movzen_hybrid_v2.joblib` and preserves the earlier model. The saved model uses MovieLens IDs. The notebook includes examples for a known history and a new user with preferred genres.

## Optional TMDB enrichment

The notebook can add movie overviews, keywords and directors to the content features. MovieLens ratings still supply the collaborative and SVD training signals. The default remains MovieLens-only.

1. Obtain written TMDB permission covering collection, storage and model training for your intended use. Review the applicable MovieLens dataset terms as well.
2. Install the ML dependencies as shown above. Set `TMDB_ACCESS_TOKEN` in `Backend/.env` or the environment. The collector reads `Data/link.csv` to match MovieLens IDs with TMDB IDs.
3. After permission is confirmed, collect a small batch from the repository root.

   ```powershell
   py -3.12 ML/collect_tmdb_metadata.py --permission-confirmed --limit 100
   ```

   The collector writes `Data/processed/tmdb_metadata.csv` and skips previously saved IDs on subsequent runs. Increase the limit as appropriate for your permission and API limits. Missing matches use the original genre and decade features.
4. In the setup cell of `ml .ipynb`, set `USE_TMDB_METADATA = True` and `TMDB_TRAINING_PERMISSION_CONFIRMED = True` once permission is confirmed. Run all cells. The enriched model is saved as `ML/models/movzen_hybrid_v3_tmdb.joblib`.

The notebook still requires `Data/movie.csv` and `Data/rating.csv`. Compare held-out metrics with a MovieLens-only run. TMDB metadata is a current snapshot, so it may contain information unavailable at the historical split dates.

## Training workflow

1. Select a separately licensed dataset and record its source, terms and version.
2. Prepare movie identifiers and user ratings. Document missing values, duplicates and any filtering.
3. Create reproducible training, validation and test splits.
4. Combine genre and decade similarity, collaborative filtering, SVD factors and a popularity baseline. Use positive and negative ratings in the preference profile.
5. Tune weights and diversity on validation data. Measure ranking quality, coverage, genre similarity and evaluation time on held out data.
6. Serve the chosen model through Django and connect the response to the For you page after resolving catalog identifiers.

## Data use

TMDB catalog responses are used for application display. Before using TMDB content or joining user feedback to TMDB identifiers for model training, obtain written permission or clarification from TMDB. Keep training data separate until the intended use is permitted.

MOVZEN plans to use Supabase for persistent account activity. The integration is not yet implemented. Once it exists, define how consent, deletion and account activity will be handled before using first party signals in experiments.
