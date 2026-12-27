import os
import sys
import threading

from django.apps import AppConfig
from django.conf import settings


def _should_prewarm_model():
    if not getattr(settings, "MOVZEN_PREWARM_MODEL", True):
        return False
    argv = sys.argv
    if len(argv) >= 2:
        command = os.path.basename(argv[1]) if argv[0].endswith("manage.py") else argv[1]
        if argv[0].endswith("manage.py"):
            if command != "runserver":
                return False
            # With autoreload active, only warm in the serving child process.
            if "--noreload" not in argv and os.environ.get("RUN_MAIN") != "true":
                return False
    return True


def _warm_model():
    try:
        from .recommendation_service import RecommendationUnavailable, load_model

        try:
            load_model()
        except RecommendationUnavailable:
            pass
    except Exception:
        pass


class MoviesConfig(AppConfig):
    default_auto_field = "django_mongodb_backend.fields.ObjectIdAutoField"
    name = "movies"

    def ready(self):
        if _should_prewarm_model():
            threading.Thread(target=_warm_model, name="movzen-model-warmup", daemon=True).start()
