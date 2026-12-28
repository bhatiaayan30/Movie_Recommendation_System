"""Lightweight cache-backed fixed-window rate limiting."""

from __future__ import annotations

import hashlib
import logging
import time
from functools import wraps

from django.conf import settings
from django.core.cache import cache
from django.http import JsonResponse

logger = logging.getLogger(__name__)


def client_ip(request) -> str:
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if forwarded:
        # Leftmost entry is the original client when behind a trusted proxy.
        first = forwarded.split(",", 1)[0].strip()
        if first:
            return first[:64]
    return str(request.META.get("REMOTE_ADDR", "unknown"))[:64]


def _default_key(request) -> str:
    if getattr(request, "user", None) is not None and request.user.is_authenticated:
        return f"user:{request.user.pk}"
    return f"ip:{client_ip(request)}"


def _check_bucket(scope: str, identifier: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    now = int(time.time())
    bucket = now // window_seconds
    retry_after = max(1, (bucket + 1) * window_seconds - now)
    digest = hashlib.sha256(f"{scope}:{identifier}".encode("utf-8")).hexdigest()[:32]
    cache_key = f"movezen:rl:{scope}:{bucket}:{digest}"
    try:
        added = cache.add(cache_key, 1, timeout=window_seconds + 2)
        if added:
            return True, 0
        count = cache.incr(cache_key)
    except Exception:
        logger.warning("Rate limit cache unavailable for scope=%s; failing open.", scope)
        return True, 0
    if count > limit:
        return False, retry_after
    return True, 0


def rate_limit(scope: str, limit: int, window_seconds: int = 60, key_fn=None):
    """Apply a cache-backed request limit and return HTTP 429 when exceeded."""

    def decorator(view_func):
        @wraps(view_func)
        def wrapped(request, *args, **kwargs):
            if not getattr(settings, "MOVZEN_RATE_LIMIT_ENABLED", True):
                return view_func(request, *args, **kwargs)
            identifier = key_fn(request) if key_fn else _default_key(request)
            allowed, retry_after = _check_bucket(scope, identifier, limit, window_seconds)
            if not allowed:
                response = JsonResponse(
                    {"detail": "Too many requests. Please wait a moment and try again."},
                    status=429,
                )
                response["Retry-After"] = str(retry_after)
                return response
            return view_func(request, *args, **kwargs)

        return wrapped

    return decorator
