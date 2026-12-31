import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DEBUG = os.getenv("DJANGO_DEBUG", "false").lower() == "true"
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "")
if not SECRET_KEY or SECRET_KEY == "replace-this-for-local-development":
    if not DEBUG:
        raise RuntimeError("Set a private DJANGO_SECRET_KEY before running outside DEBUG mode.")
    SECRET_KEY = "movezen-local-development-only"
elif not DEBUG and (len(SECRET_KEY) < 50 or len(set(SECRET_KEY)) < 5 or SECRET_KEY.startswith("django-insecure-")):
    raise RuntimeError("Set a strong DJANGO_SECRET_KEY (at least 50 characters) before running outside DEBUG mode.")
ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost").split(",")
    if host.strip()
]
# Vercel assigns a unique hostname to each deployment. Allow the current
# deployment and the project's production domain without hard-coding previews.
for host in (os.getenv("VERCEL_URL", ""), os.getenv("VERCEL_PROJECT_PRODUCTION_URL", "")):
    if host and host not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(host)

INSTALLED_APPS = [
    "config.apps.MongoAuthConfig",
    "config.apps.MongoContentTypesConfig",
    "django.contrib.sessions",
    "corsheaders",
    "django_mongodb_backend",
    "movies.apps.MoviesConfig",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
TEMPLATES = []
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017/Movzen").strip()
if not MONGO_URI:
    raise RuntimeError("Set MONGO_URI to your MongoDB connection string.")
_mongo_uri_db = urlsplit(MONGO_URI).path.strip("/")
MONGO_DB_NAME = os.getenv("MONGO_DB_NAME", "").strip() or _mongo_uri_db or "Movzen"

DATABASES = {
    "default": {
        "ENGINE": "django_mongodb_backend",
        "HOST": MONGO_URI,
        "NAME": MONGO_DB_NAME,
    }
}
MIGRATION_MODULES = {
    "auth": "mongo_migrations.auth",
    "contenttypes": "mongo_migrations.contenttypes",
    "movies": "mongo_migrations.movies",
}
REDIS_URL = os.getenv("REDIS_URL", "").strip()
if REDIS_URL:
    CACHES = {"default": {
        "BACKEND": "django_redis.cache.RedisCache",
        "LOCATION": REDIS_URL,
        "OPTIONS": {"CLIENT_CLASS": "django_redis.client.DefaultClient"},
        "TIMEOUT": 300,
    }}
else:
    CACHES = {"default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "movezen-movie-api",
        "TIMEOUT": 300,
    }}

CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "MOVEZEN_FRONTEND_ORIGINS",
        "http://127.0.0.1:5173,http://localhost:5173",
    ).split(",")
    if origin.strip()
]
CSRF_TRUSTED_ORIGINS = CORS_ALLOWED_ORIGINS
CROSS_SITE_COOKIES = os.getenv("MOVEZEN_CROSS_SITE_COOKIES", "false").lower() == "true"
SESSION_COOKIE_SAMESITE = "None" if CROSS_SITE_COOKIES else "Lax"
CSRF_COOKIE_SAMESITE = "None" if CROSS_SITE_COOKIES else "Lax"
SESSION_COOKIE_SECURE = not DEBUG or CROSS_SITE_COOKIES
CSRF_COOKIE_SECURE = not DEBUG or CROSS_SITE_COOKIES
CORS_ALLOWED_ORIGIN_REGEXES = [
    pattern.strip()
    for pattern in os.getenv("MOVEZEN_FRONTEND_ORIGIN_REGEXES", "").split(",")
    if pattern.strip()
]
CORS_ALLOW_CREDENTIALS = True
CORS_EXPOSE_HEADERS = ["X-CSRFToken"]

X_FRAME_OPTIONS = "DENY"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_HSTS_SECONDS = int(os.getenv("DJANGO_SECURE_HSTS_SECONDS", "31536000" if not DEBUG else "0"))
SECURE_HSTS_INCLUDE_SUBDOMAINS = os.getenv("DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS", "true" if not DEBUG else "false").lower() == "true"
SECURE_HSTS_PRELOAD = os.getenv("DJANGO_SECURE_HSTS_PRELOAD", "false").lower() == "true"
SECURE_SSL_REDIRECT = os.getenv("DJANGO_SECURE_SSL_REDIRECT", "true" if not DEBUG else "false").lower() == "true"
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "movies.password_validators.UppercaseCharacterValidator"},
    {"NAME": "movies.password_validators.SpecialCharacterValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Kolkata"
USE_I18N = True
USE_TZ = True
DEFAULT_AUTO_FIELD = "django_mongodb_backend.fields.ObjectIdAutoField"

def _clean_env_value(name):
    value = os.getenv(name, "").strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
        value = value[1:-1].strip()
    return value


TMDB_ACCESS_TOKEN = _clean_env_value("TMDB_ACCESS_TOKEN")
TMDB_API_BASE = "https://api.themoviedb.org/3"
GOOGLE_CLIENT_ID = _clean_env_value("GOOGLE_CLIENT_ID")
MOVZEN_MODEL_PATH = Path(os.getenv("MOVZEN_MODEL_PATH", "").strip() or BASE_DIR.parent / "ML" / "models" / "movzen_hybrid_v3.joblib")
MOVZEN_HYDRATE_RECOMMENDATION_METADATA = os.getenv("MOVZEN_HYDRATE_RECOMMENDATION_METADATA", "true").lower() == "true"
MOVZEN_PREWARM_MODEL = os.getenv("MOVZEN_PREWARM_MODEL", "true").lower() == "true"
MOVZEN_RATE_LIMIT_ENABLED = os.getenv("MOVZEN_RATE_LIMIT_ENABLED", "true").lower() == "true"
MOVZEN_REQUIRE_CATALOG = os.getenv("MOVZEN_REQUIRE_CATALOG", "true").lower() == "true"
MOVZEN_REQUIRE_RECOMMENDATIONS = os.getenv("MOVZEN_REQUIRE_RECOMMENDATIONS", "true").lower() == "true"
