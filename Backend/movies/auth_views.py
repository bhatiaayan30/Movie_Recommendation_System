from contextlib import nullcontext
import json
import logging
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request as UrlRequest, urlopen

from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.core.validators import validate_email
from django.db import DatabaseError, IntegrityError, connection
from django_mongodb_backend.transaction import atomic as mongo_atomic
from pymongo.errors import PyMongoError
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST
from django.views.decorators.http import require_http_methods

from .authorization import account_authorization, get_account_profile
from .models import AccountProfile, AccountRole, AccountTier, WebsiteAdmin
from .rate_limit import client_ip, rate_limit

logger = logging.getLogger(__name__)
PHONE_PATTERN = re.compile(r"[+0-9() .-]{7,20}")
GOOGLE_PLACEHOLDER_CLIENT_ID = "your-google-web-client-id.apps.googleusercontent.com"
MAX_GOOGLE_CREDENTIAL_LENGTH = 8192
GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
GOOGLE_HTTP_TIMEOUT_SECONDS = 10


def _google_json_request(url, *, data=None, headers=None):
    req = UrlRequest(url, data=data, headers={"Accept": "application/json", **(headers or {})})
    try:
        with urlopen(req, timeout=GOOGLE_HTTP_TIMEOUT_SECONDS) as resp:
            raw = resp.read().decode("utf-8")
    except HTTPError as error:
        if error.code in (400, 401, 403):
            raise ValueError("Google rejected the access token.") from error
        raise RuntimeError(f"Google verification service returned HTTP {error.code}.") from error
    except (URLError, TimeoutError, OSError) as error:
        raise RuntimeError("Could not reach Google verification service.") from error
    try:
        payload = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RuntimeError("Google verification service returned invalid JSON.") from error
    if not isinstance(payload, dict):
        raise ValueError("Google returned an invalid token payload.")
    return payload


def _verify_google_access_token(access_token, client_id):
    body = urlencode({"access_token": access_token}).encode("utf-8")
    info = _google_json_request(
        GOOGLE_TOKENINFO_URL,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    aud = info.get("aud").strip() if isinstance(info.get("aud"), str) else ""
    azp = info.get("azp").strip() if isinstance(info.get("azp"), str) else ""
    if aud != client_id or (azp and azp != client_id):
        raise ValueError("Google access token audience does not match this app.")
    try:
        expires_in = int(info.get("expires_in", 0))
    except (TypeError, ValueError) as error:
        raise ValueError("Google access token has an invalid expiration.") from error
    if expires_in <= 0:
        raise ValueError("Google access token is expired.")
    raw_scope = info.get("scope") if isinstance(info.get("scope"), str) else ""
    scopes = set(raw_scope.split())
    if not ({"email", "https://www.googleapis.com/auth/userinfo.email"} & scopes):
        raise ValueError("Google access token does not grant email access.")

    userinfo = _google_json_request(
        GOOGLE_USERINFO_URL,
        headers={"Authorization": f"Bearer {access_token}"},
    )
    info_sub = info.get("sub").strip() if isinstance(info.get("sub"), str) else ""
    user_sub = userinfo.get("sub").strip() if isinstance(userinfo.get("sub"), str) else ""
    if info_sub and user_sub and info_sub != user_sub:
        raise ValueError("Google account identifier mismatch.")
    info_email = info.get("email").strip().lower() if isinstance(info.get("email"), str) else ""
    user_email = userinfo.get("email").strip().lower() if isinstance(userinfo.get("email"), str) else ""
    if info_email and user_email and info_email != user_email:
        raise ValueError("Google account email mismatch.")
    return userinfo


def _user_data(user):
    profile = get_account_profile(user)
    return {
        "id": str(user.pk),
        "name": user.get_full_name() or user.email,
        "email": user.email,
        "phone": profile.phone if profile else "",
        **account_authorization(user, profile=profile),
    }


def _read_json(request):
    try:
        value = json.loads(request.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) else None


def _clean_text(data, key, *, allow_missing=False):
    if key not in data:
        return "" if allow_missing else None
    raw = data.get(key)
    if raw is None:
        return None
    if not isinstance(raw, str):
        return None
    return raw.strip()


def _is_valid_phone(phone):
    return bool(PHONE_PATTERN.fullmatch(phone)) and sum(ch.isdigit() for ch in phone) >= 7


def _login_response(request, user, *, status=200):
    login(request, user)
    response = JsonResponse({"authenticated": True, "user": _user_data(user)}, status=status)
    # Login rotates the cookie. A frontend on a separate origin needs the new masked token.
    response["X-CSRFToken"] = get_token(request)
    return response


@never_cache
@require_GET
@ensure_csrf_cookie
def session(request):
    user = request.user
    if user.is_authenticated:
        payload = _user_data(user)
        response = JsonResponse({"authenticated": True, "user": payload, "role": payload["role"]})
    else:
        response = JsonResponse({"authenticated": False, "user": None, "role": "guest"})
    response["X-CSRFToken"] = get_token(request)
    return response


@never_cache
@require_http_methods(["PUT"])
@rate_limit("auth-profile", limit=20, window_seconds=60)
def update_profile(request):
    if not request.user.is_authenticated:
        return JsonResponse({"detail": "Sign in before updating your account profile."}, status=401)
    data = _read_json(request)
    if data is None:
        return JsonResponse({"detail": "Send a valid JSON request."}, status=400)
    name = _clean_text(data, "name")
    email = _clean_text(data, "email")
    phone = _clean_text(data, "phone", allow_missing=True)
    if name is None or not name or len(name) > 150:
        return JsonResponse({"detail": "Enter a name up to 150 characters."}, status=400)
    if email is None:
        return JsonResponse({"detail": "Enter a valid email address."}, status=400)
    email = email.lower()
    try:
        validate_email(email)
    except ValidationError:
        return JsonResponse({"detail": "Enter a valid email address."}, status=400)
    if phone is None or (phone and not _is_valid_phone(phone)):
        return JsonResponse({"detail": "Enter a valid phone number."}, status=400)
    if User.objects.filter(email__iexact=email).exclude(pk=request.user.pk).exists():
        return JsonResponse({"detail": "That email address is already in use."}, status=409)
    # Check WebsiteAdmin collision BEFORE mutating User so MongoDB never ends up with a partial write.
    if WebsiteAdmin.objects.filter(email__iexact=email).exclude(user=request.user).exists():
        return JsonResponse({"detail": "That email address is already reserved."}, status=409)

    user = request.user
    profile_defaults = {"phone": phone}
    if email != (user.email or "").strip().lower():
        profile_defaults.update(email_verified=False, google_sub="")
    original = {key: getattr(user, key) for key in ("first_name", "email", "username")}
    changes = {"first_name": name, "email": email, "username": email}
    previous = AccountProfile.objects.filter(user=user).values(*profile_defaults).first()
    # Django's default atomic() is a no-op here. Use the Mongo backend's
    # session transaction on replica sets and compensate on local standalone.
    hello = connection.get_database().command("hello")
    transactional = bool(hello.get("setName") or hello.get("msg") == "isdbgrid")
    wrote_user = wrote_profile = False
    try:
        with mongo_atomic() if transactional else nullcontext():
            if not User.objects.filter(pk=user.pk, **original).update(**changes):
                return JsonResponse({"detail": "Profile changed. Reload before saving."}, status=409)
            wrote_user = True
            AccountProfile.objects.update_or_create(user=user, defaults=profile_defaults)
            wrote_profile = True
            WebsiteAdmin.objects.filter(user=user).update(email=email, name=name)
    except (DatabaseError, PyMongoError) as error:
        if not transactional and wrote_user:
            if wrote_profile:
                target = AccountProfile.objects.filter(user=user, **profile_defaults)
                if previous is None:
                    target.delete()
                else:
                    target.update(**previous)
            User.objects.filter(pk=user.pk, **changes).update(**original)
        if isinstance(error, IntegrityError) and "duplicate" in str(error).lower():
            return JsonResponse({"detail": "That email address is already in use."}, status=409)
        logger.exception("Profile persistence failed")
        return JsonResponse({"detail": "Profile save failed. Reload and retry."}, status=503)
    user.refresh_from_db()
    return JsonResponse({"authenticated": True, "user": _user_data(request.user)})


@never_cache
@require_POST
@rate_limit("auth-signup", limit=10, window_seconds=60, key_fn=lambda r: f"ip:{client_ip(r)}")
def signup(request):
    data = _read_json(request)
    if data is None:
        return JsonResponse({"detail": "Send a valid JSON request."}, status=400)
    name = _clean_text(data, "name")
    email = _clean_text(data, "email")
    password = data.get("password")
    if name is None or not name or len(name) > 150:
        return JsonResponse({"detail": "Enter a name up to 150 characters."}, status=400)
    if email is None:
        return JsonResponse({"detail": "Enter a valid email address."}, status=400)
    email = email.lower()
    try:
        validate_email(email)
    except ValidationError:
        return JsonResponse({"detail": "Enter a valid email address."}, status=400)
    if not isinstance(password, str) or not password:
        return JsonResponse({"detail": "Enter a password."}, status=400)
    if len(password) > 128:
        return JsonResponse({"detail": "Use a password no longer than 128 characters."}, status=400)
    try:
        validate_password(password)
    except ValidationError as error:
        return JsonResponse({"detail": " ".join(error.messages)}, status=400)
    if User.objects.filter(email__iexact=email).exists():
        return JsonResponse({"detail": "An account already exists for this email. Sign in instead."}, status=409)
    try:
        user = User.objects.create_user(username=email, email=email, password=password, first_name=name)
        AccountProfile.objects.create(
            user=user,
            role=AccountRole.MEMBER,
            tier=AccountTier.FREE,
            email_verified=False,
        )
    except IntegrityError:
        return JsonResponse({"detail": "An account already exists for this email. Sign in instead."}, status=409)
    return _login_response(request, user, status=201)


@never_cache
@require_POST
@rate_limit("auth-login", limit=15, window_seconds=60, key_fn=lambda r: f"ip:{client_ip(r)}")
def email_login(request):
    data = _read_json(request)
    if data is None:
        return JsonResponse({"detail": "Send a valid JSON request."}, status=400)
    email = _clean_text(data, "email")
    password = data.get("password")
    if not email or not isinstance(password, str):
        return JsonResponse({"detail": "Email or password is incorrect."}, status=401)
    user = authenticate(request, username=email.lower(), password=password)
    if user is None:
        return JsonResponse({"detail": "Email or password is incorrect."}, status=401)
    return _login_response(request, user)


@never_cache
@require_POST
@rate_limit("auth-google", limit=20, window_seconds=60, key_fn=lambda r: f"ip:{client_ip(r)}")
def google_login(request):
    data = _read_json(request)
    if data is None:
        return JsonResponse({"detail": "Send a valid JSON request."}, status=400)
    raw_credential = data.get("credential")
    raw_access_token = data.get("access_token")
    credential = raw_credential.strip() if isinstance(raw_credential, str) else ""
    access_token = raw_access_token.strip() if isinstance(raw_access_token, str) else ""
    if (not credential and not access_token) or len(credential) > MAX_GOOGLE_CREDENTIAL_LENGTH or len(access_token) > MAX_GOOGLE_CREDENTIAL_LENGTH:
        return JsonResponse({"detail": "Google did not return a valid sign-in credential."}, status=400)
    client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    if len(client_id) >= 2 and client_id[0] == client_id[-1] and client_id[0] in ("'", '"'):
        client_id = client_id[1:-1].strip()
    if not client_id or client_id.lower() == GOOGLE_PLACEHOLDER_CLIENT_ID:
        return JsonResponse({"detail": "Google sign-in is not configured on the server yet."}, status=503)
    if credential:
        try:
            from google.auth.transport.requests import Request as GoogleRequest
            from google.oauth2 import id_token
        except ImportError:
            return JsonResponse({"detail": "Install the Google authentication package to enable Google sign-in."}, status=503)
        try:
            claims = id_token.verify_oauth2_token(
                credential,
                GoogleRequest(),
                client_id,
                clock_skew_in_seconds=10,
            )
        except ValueError as error:
            logger.warning("Google ID token verification rejected (%s).", type(error).__name__)
            return JsonResponse({"detail": "Google could not verify this sign-in. Please try again."}, status=401)
        except Exception as error:
            logger.warning("Google ID token verification service error (%s).", type(error).__name__)
            return JsonResponse({"detail": "Google sign-in could not reach the verification service."}, status=503)
    else:
        try:
            claims = _verify_google_access_token(access_token, client_id)
        except ValueError as error:
            logger.warning("Google access token verification rejected (%s).", type(error).__name__)
            return JsonResponse({"detail": "Google could not verify this sign-in. Please try again."}, status=401)
        except Exception as error:
            logger.warning("Google access token verification service error (%s).", type(error).__name__)
            return JsonResponse({"detail": "Google sign-in could not reach the verification service."}, status=503)
    if not isinstance(claims, dict):
        return JsonResponse({"detail": "Google could not verify this sign-in. Please try again."}, status=401)
    raw_email = claims.get("email")
    if claims.get("email_verified") is not True or not isinstance(raw_email, str) or not raw_email.strip():
        return JsonResponse({"detail": "Use a verified Google email address to continue."}, status=401)
    email = raw_email.strip().lower()
    try:
        validate_email(email)
    except ValidationError:
        return JsonResponse({"detail": "Use a verified Google email address to continue."}, status=401)
    raw_sub = claims.get("sub")
    if raw_sub is None:
        google_sub = ""
    elif isinstance(raw_sub, str):
        google_sub = raw_sub.strip()
        if len(google_sub) > 255:
            return JsonResponse({"detail": "Google returned an invalid account identifier."}, status=401)
    else:
        return JsonResponse({"detail": "Google returned an invalid account identifier."}, status=401)

    user = None
    if google_sub:
        matched_profile = AccountProfile.objects.filter(google_sub=google_sub).select_related("user").first()
        if matched_profile is not None:
            try:
                user = matched_profile.user
            except ObjectDoesNotExist:
                user = None

    if user is not None:
        if not user.is_active:
            return JsonResponse({"detail": "This account is inactive. Contact support for help."}, status=403)
    else:
        existing_user = User.objects.filter(email__iexact=email).first()
        if existing_user is not None:
            if not existing_user.is_active:
                return JsonResponse({"detail": "This account is inactive. Contact support for help."}, status=403)
            existing_profile = get_account_profile(existing_user)
            if google_sub and existing_profile and existing_profile.google_sub and existing_profile.google_sub != google_sub:
                return JsonResponse({"detail": "This email is already linked to a different Google account."}, status=409)
            # Never auto-link a verified Google identity into an unverified password account.
            if existing_user.has_usable_password() and not (existing_profile and existing_profile.email_verified):
                return JsonResponse(
                    {"detail": "An unverified account already exists for this email. Sign in with your password instead or contact support."},
                    status=409,
                )
            user = existing_user
            profile_updates = {"email_verified": True}
            if google_sub and not (existing_profile and existing_profile.google_sub):
                profile_updates["google_sub"] = google_sub
            try:
                AccountProfile.objects.update_or_create(user=user, defaults=profile_updates)
            except IntegrityError:
                return JsonResponse({"detail": "This Google account could not be linked. Contact support."}, status=409)
        else:
            raw_name = claims.get("name")
            name = raw_name.strip()[:150] if isinstance(raw_name, str) else ""
            try:
                user = User.objects.create_user(username=email, email=email, first_name=name)
                AccountProfile.objects.create(
                    user=user,
                    role=AccountRole.MEMBER,
                    tier=AccountTier.FREE,
                    email_verified=True,
                    google_sub=google_sub,
                )
            except IntegrityError:
                return JsonResponse({"detail": "This Google account could not be linked. Contact support."}, status=409)

    # Link a pre-authorized `admins` record only after Google confirms email ownership
    # and the user account is active, verified, and uncompromised.
    pending_admin = WebsiteAdmin.objects.filter(email__iexact=email, is_active=True, user__isnull=True).first()
    if pending_admin is not None and not WebsiteAdmin.objects.filter(user=user).exists():
        pending_admin.user = user
        if not pending_admin.name:
            pending_admin.name = user.get_full_name() or email
        pending_admin.save(update_fields=["user", "name", "updated_at"])
        AccountProfile.objects.update_or_create(
            user=user,
            defaults={"role": AccountRole.ADMIN, "email_verified": True},
        )
    user.backend = "django.contrib.auth.backends.ModelBackend"
    return _login_response(request, user)


@never_cache
@require_POST
def signout(request):
    logout(request)
    return JsonResponse({"authenticated": False, "user": None, "role": "guest"})
