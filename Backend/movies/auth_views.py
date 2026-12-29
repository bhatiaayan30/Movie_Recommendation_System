import json
import logging
import re

from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError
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

    email_changed = email != (request.user.email or "").strip().lower()
    try:
        request.user.first_name = name
        request.user.email = email
        request.user.username = email
        request.user.save(update_fields=["first_name", "email", "username"])
        profile_defaults = {"phone": phone}
        if email_changed:
            profile_defaults["email_verified"] = False
            profile_defaults["google_sub"] = ""
        AccountProfile.objects.update_or_create(user=request.user, defaults=profile_defaults)
        WebsiteAdmin.objects.filter(user=request.user).update(email=email, name=name)
    except IntegrityError:
        return JsonResponse({"detail": "That email address is already in use."}, status=409)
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
    login(request, user)
    return JsonResponse({"authenticated": True, "user": _user_data(user)}, status=201)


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
    login(request, user)
    return JsonResponse({"authenticated": True, "user": _user_data(user)})


@never_cache
@require_POST
@rate_limit("auth-google", limit=20, window_seconds=60, key_fn=lambda r: f"ip:{client_ip(r)}")
def google_login(request):
    data = _read_json(request)
    if data is None:
        return JsonResponse({"detail": "Send a valid JSON request."}, status=400)
    raw_credential = data.get("credential")
    credential = raw_credential.strip() if isinstance(raw_credential, str) else ""
    if not credential or len(credential) > MAX_GOOGLE_CREDENTIAL_LENGTH:
        return JsonResponse({"detail": "Google did not return a valid sign-in credential."}, status=400)
    client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    if len(client_id) >= 2 and client_id[0] == client_id[-1] and client_id[0] in ("'", '"'):
        client_id = client_id[1:-1].strip()
    if not client_id or client_id.lower() == GOOGLE_PLACEHOLDER_CLIENT_ID:
        return JsonResponse({"detail": "Google sign-in is not configured on the server yet."}, status=503)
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
    login(request, user)
    return JsonResponse({"authenticated": True, "user": _user_data(user)})


@never_cache
@require_POST
def signout(request):
    logout(request)
    return JsonResponse({"authenticated": False, "user": None, "role": "guest"})
