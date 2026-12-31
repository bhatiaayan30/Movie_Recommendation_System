# Hybrid movie recommender

[Notebook](../ml%20.ipynb) · [Scoring implementation](../Backend/movies/recommender.py) · [Training CLI](../ML/train.py) · [Django integration](../Backend/movies/recommendation_service.py)

**Goal** — Pick films a member might enjoy while leaving already saved, watched or rated titles out of the list. The system ranks movies only. TV discovery uses the live catalog.

## How an 8/10 rating affects the next page

The API maps the movie from a TMDB ID to a MovieLens ID and converts 8/10 to 4/5. Relative to the neutral value of 3, this adds one unit of positive signal. A 4/10 rating would contribute a negative unit. The API computes a user profile at request time, so a new rating takes effect without a training job.

| Signal | Weight | How it contributes |
|---|---:|---|
| Content | 20% | TF-IDF features for genres and release decade match similar films to the signed profile. |
| Item similarity | 40% | A sparse movie-by-user matrix captures movies with similar rating patterns. |
| Latent factors | 30% | Truncated SVD produces 32 dimensions. A regularized fit estimates the user's preferences from residuals relative to the prior. |
| Popularity | 10% | A smoothed score gives sparse titles a baseline. |

The ranker combines scaled scores and penalizes similarity to earlier picks with a diversity setting of 0.20. With no usable history or preferences, the default is popularity with no diversity penalty. With just genre choices, it uses 70% content and 30% popularity. Members can choose up to eight genres. The serving layer returns only unambiguously mapped movies. Live TMDB artwork and details are fetched separately.

## What the evaluation measured

The 31 December 2026 rerun used [MovieLens 20M](https://grouplens.org/datasets/movielens/20m/), limited to user IDs through 5,000. This gave 750,512 ratings, 5,000 users and 27,278 catalog movies, of which 26,991 had usable TMDB IDs. Seed 42. Optional TMDB training metadata was off.

1. Sort events in time. Train on 525,358 rows, validate on 112,577 and test on the last 112,577. Validation began on 1 October 2007 at 16:56:46 UTC. The test window began on 1 October 2010 at 01:45:59 UTC.
2. Compare four hybrid weight sets at three diversity levels on validation. Select by established-profile NDCG@10 with recall as a tiebreaker. Refit using training and validation rows before scoring test cases.
3. Include users with earlier activity and a known movie rated at least 4/5 in the future window. For each of 207 test users, supply zero, one, four or all earlier ratings, yielding **828 cases**. Established profiles require at least five prior ratings.
4. Compare against popularity and an earlier hybrid using positive ratings, genre similarity, item similarity and popularity. NDCG@10 rewards placing relevant titles nearer the top. Recall@10 measures the fraction of future positives retrieved.

### Held-out NDCG@10

| History supplied | Selected hybrid | Earlier hybrid | Popularity |
|---|---:|---:|---:|
| None | 0.053799 | 0.053799 | 0.053799 |
| First rating | 0.055481 | **0.055558** | 0.053799 |
| First four ratings | **0.056745** | 0.049610 | 0.054319 |
| Established | **0.168624** | 0.163516 | 0.102486 |

For established profiles the selected model retrieved 3.51% of future positive titles in the top ten, versus 2.93% for the earlier hybrid and 2.00% for popularity. Its combined top-ten lists covered 1.49% of the catalog. At one rating, the earlier hybrid narrowly led on NDCG. At four ratings, popularity still had higher recall despite the selected model's better ordering.

**Limits.** These are offline scores for a bounded, nonrandom sample. Sparse histories simulate missing inputs for existing users whose earlier interactions may have contributed to the fitted model. The experiment ranks MovieLens IDs before the API's mapping filter. It cannot establish real visitor engagement, performance on new releases or a statistically significant improvement.

## Reproduce and serve

Follow the [training guide](../ML/README.md) for the three CSV inputs. Install the notebook dependencies in a dedicated environment and run [the notebook](../ml%20.ipynb) in order to reproduce the split and comparisons. Its last training step saves a model. Use a scratch checkout when preserving a previous artifact.

For serving, the CLI fits the selected defaults on the full bounded dataset. Both serving and evaluation use the same scorer through [the ML import](../ML/recommender.py).

```powershell
Backend/.venv/Scripts/python.exe ML/train.py --max-user-id 5000
```

The default output is `ML/models/movzen_hybrid_v3.joblib`. Keep the dataset and model outside Git. Only load a trusted artifact with compatible Python and library versions. A backend-only deployment needs the file delivered separately and `MOVZEN_MODEL_PATH` set to its local path. Check [readiness and account ranking](RELEASE.md) before announcing personalized recommendations.
