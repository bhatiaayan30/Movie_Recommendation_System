from functools import wraps

from django.core.exceptions import ObjectDoesNotExist
from django.http import JsonResponse

from .models import (
    ADMIN_MANAGE_TIER_PERMISSION,
    ADMIN_READ_PERMISSION,
    DEFAULT_ADMIN_PERMISSIONS,
    AccountRole,
    AccountTier,
)

ALLOWED_ADMIN_PERMISSIONS = frozenset(DEFAULT_ADMIN_PERMISSIONS)
MEMBER_ASSIGNABLE_TIERS = (
    AccountTier.FREE,
    AccountTier.PLUS,
    AccountTier.GOLD,
    AccountTier.PREMIERE,
)
PAID_TIERS = frozenset({
    AccountTier.PLUS,
    AccountTier.GOLD,
    AccountTier.PREMIERE,
})


def get_account_profile(user):
    if not user or not user.is_authenticated:
        return None
    try:
        return user.account_profile
    except ObjectDoesNotExist:
        return None


def get_admin_record(user):
    if not user or not user.is_authenticated:
        return None
    try:
        return user.admin_record
    except ObjectDoesNotExist:
        return None


def _normalized_admin_permissions(admin_record):
    raw = admin_record.permissions if isinstance(admin_record.permissions, list) else []
    # Strictly allow only the two scoped admin permissions even if a document is edited manually.
    return [permission for permission in DEFAULT_ADMIN_PERMISSIONS if permission in raw]


_UNLOADED = object()


def account_authorization(user, profile=_UNLOADED, admin_record=None, _admin_loaded=False):
    """Return role, tier, and strictly scoped admin permissions (read & manage tier only)."""
    if not user or not user.is_authenticated:
        return {
            "role": "guest",
            "tier": AccountTier.FREE,
            "isAdmin": False,
            "hasPremium": False,
            "permissions": [],
        }

    resolved_profile = get_account_profile(user) if profile is _UNLOADED else profile
    resolved_admin = admin_record if (_admin_loaded or admin_record is not None) else get_admin_record(user)
    raw_tier = resolved_profile.tier if resolved_profile else AccountTier.FREE
    effective_tier = raw_tier if raw_tier in {choice.value for choice in MEMBER_ASSIGNABLE_TIERS} else AccountTier.FREE

    permissions = []
    if user.is_active and resolved_admin is not None and resolved_admin.is_active:
        permissions = _normalized_admin_permissions(resolved_admin)

    is_admin = bool(permissions)
    return {
        "role": AccountRole.ADMIN if is_admin else AccountRole.MEMBER,
        "tier": effective_tier,
        "isAdmin": is_admin,
        "hasPremium": user.is_active and effective_tier in PAID_TIERS,
        "permissions": permissions,
    }


def has_admin_permission(user, permission):
    if permission not in ALLOWED_ADMIN_PERMISSIONS:
        return False
    return permission in account_authorization(user)["permissions"]


def require_admin_permission(permission):
    """Allow access only to active users whose `admins` record grants `permission`."""

    def decorator(view_func):
        @wraps(view_func)
        def wrapped(request, *args, **kwargs):
            if not request.user.is_authenticated:
                return JsonResponse({"detail": "Sign in with an admin account to access admin tools."}, status=401)
            if not has_admin_permission(request.user, permission):
                return JsonResponse({"detail": f"Missing required admin permission: {permission}."}, status=403)
            return view_func(request, *args, **kwargs)

        return wrapped

    return decorator


__all__ = [
    "ADMIN_MANAGE_TIER_PERMISSION",
    "ADMIN_READ_PERMISSION",
    "ALLOWED_ADMIN_PERMISSIONS",
    "MEMBER_ASSIGNABLE_TIERS",
    "account_authorization",
    "get_account_profile",
    "get_admin_record",
    "has_admin_permission",
    "require_admin_permission",
]
