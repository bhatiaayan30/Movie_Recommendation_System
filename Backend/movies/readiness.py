"""Feature probes share a bounded pool and never delay process liveness."""

import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait

from django.conf import settings
from django.db import connection
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET

logger = logging.getLogger(__name__)
_pool = ThreadPoolExecutor(max_workers=3)
_lock = threading.Lock()
_probes = {}
_last = {}
PROBE_TIMEOUT = 1.0
PROBE_TTL = 15


def check_model():
    from .recommendation_service import recommend_for_activity
    if not recommend_for_activity([], limit=1):
        raise ValueError("No mapped movie in model")


def check_database():
    connection.get_database().command("ping")


def check_catalog():
    from .views import _tmdb
    if not _tmdb("/genre/movie/list", {"language": "en-US"}).get("genres"):
        raise ValueError("No movie genres")


def observe(name, callback):
    started = time.monotonic()
    try:
        callback()
        status = "ready"
        reason = ""
    except Exception as exc:
        reason = type(exc).__name__
        status = "unavailable"
    if _last.get(name) != status:
        logger.log(logging.INFO if status == "ready" else logging.WARNING,
                   "feature=%s status=%s reason=%s duration_ms=%d", name, status, reason,
                   (time.monotonic() - started) * 1000)
        _last[name] = status
    return status


@never_cache
@require_GET
def readiness(request):
    probes = {"database": check_database,
              "catalog": check_catalog if settings.MOVZEN_REQUIRE_CATALOG else None,
              "model": check_model if settings.MOVZEN_REQUIRE_RECOMMENDATIONS else None}
    results = {key: "disabled" for key, callback in probes.items() if not callback}
    jobs = {}
    with _lock:
        now = time.monotonic()
        for name, callback in probes.items():
            if not callback:
                continue
            expiry, job = _probes.get(name, (0, None))
            if job is None or (job.done() and now >= expiry):
                job = _pool.submit(observe, name, callback)
                _probes[name] = (now + PROBE_TTL, job)
            jobs[job] = name
    done, pending = wait(jobs, timeout=PROBE_TIMEOUT)
    results.update({jobs[job]: job.result() for job in done})
    results.update({jobs[job]: "timeout" for job in pending})
    ready = all(value in ("ready", "disabled") for value in results.values())
    return JsonResponse({"ready": ready, "features": results}, status=200 if ready else 503)
