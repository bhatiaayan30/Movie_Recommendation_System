"""Verify defensive settings and scoring with only Backend visible to the child."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]


def verify():
    env = dict(os.environ, DJANGO_SETTINGS_MODULE="config.settings", DJANGO_DEBUG="false",
               DJANGO_SECRET_KEY=secrets.token_hex(48), PYTHON_DOTENV_DISABLED="1",
               DJANGO_ALLOWED_HOSTS="api.example.com", MOVZEN_PREWARM_MODEL="false",
               MOVEZEN_FRONTEND_ORIGINS="https://app.example.com")
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run([sys.executable, "-I", "-B", __file__, "--isolated"], cwd=tmp, env=env, check=True)


def isolated():
    sys.path.insert(0, str(ROOT / "Backend"))
    import django
    django.setup()
    from django.conf import settings
    from django.core.checks import run_checks
    from django.test import override_settings
    import joblib
    import pandas as pd
    from movies import recommender, recommendation_service

    assert settings.SESSION_COOKIE_SECURE and settings.CSRF_COOKIE_SECURE and settings.SECURE_SSL_REDIRECT
    assert settings.CORS_ALLOWED_ORIGINS == settings.CSRF_TRUSTED_ORIGINS == ["https://app.example.com"]
    headers = json.loads((ROOT / "Frontend" / "vercel.json").read_text())["headers"][0]["headers"]
    header_map = {item["key"]: item["value"] for item in headers}
    assert header_map["X-Frame-Options"] == "DENY" and header_map["X-Content-Type-Options"] == "nosniff"
    assert "frame-ancestors 'none'" in header_map["Content-Security-Policy"]
    findings = run_checks(include_deployment_checks=True, databases=["default"])
    unexpected = [str(item) for item in findings if item.id not in {"security.W021", "models.W027"}]
    if unexpected:
        raise RuntimeError(unexpected)
    print("Deployment checks passed. Reviewed warnings", [item.id for item in findings])

    ratings = pd.DataFrame({"userId": [1, 1, 2, 2], "movieId": [1, 2, 1, 3], "rating": [5, 4, 3, 5]})
    movies = pd.DataFrame({"movieId": [1, 2, 3], "title": ["One", "Two", "Three"], "genres": ["Drama", "Drama", "Comedy"]})
    links = pd.DataFrame({"movieId": [1, 2, 3], "tmdbId": [101, 102, 103]})
    model = recommender.fit_model(ratings, movies, links, n_components=1)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "smoke.joblib"
        joblib.dump(model, path)
        with override_settings(MOVZEN_MODEL_PATH=path):
            assert len(recommendation_service.recommend_for_activity([])) == 3
            assert recommendation_service.similar_for_tmdb(101)[0]["id"] == 102
            from movies.models import MovieActivity
            picks = recommendation_service.recommend_for_activity([MovieActivity(tmdb_movie_id=101, rating=8)])
            expected = recommender.recommend(model, pd.DataFrame({"movieId": [1], "rating": [4]}))
            assert [item["id"] for item in picks] == expected.tmdbId.tolist()
    print("Isolated backend scoring passed")


if __name__ == "__main__":
    isolated() if sys.argv[1:] == ["--isolated"] else verify()
