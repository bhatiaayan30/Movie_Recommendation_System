from collections import Counter

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db.models import Q
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_http_methods

from .auth_views import _read_json, _user_data
from .authorization import (
    ADMIN_MANAGE_TIER_PERMISSION,
    ADMIN_READ_PERMISSION,
    MEMBER_ASSIGNABLE_TIERS,
    account_authorization,
    require_admin_permission,
)
from .models import AccountProfile, AccountRole, AccountTier, MovieActivity, WatchlistCollection, WebsiteAdmin
from .rate_limit import rate_limit

DEFAULT_USER_LIMIT = 50
MAX_USER_RESULTS = 200


def _iso(value):
    return value.isoformat() if value else None


def _serialize_admin_user(user, profile, admin_record=None, activity_count=0):
    authz = account_authorization(user, profile=profile, admin_record=admin_record, _admin_loaded=True)
    return {
        "id": str(user.pk),
        "name": user.get_full_name() or user.email,
        "email": user.email,
        "phone": profile.phone if profile else "",
        "isActive": user.is_active,
        "dateJoined": _iso(user.date_joined),
        "lastLogin": _iso(user.last_login),
        "activityCount": activity_count,
        **authz,
    }


@never_cache
@require_GET
@rate_limit("admin-overview", limit=60, window_seconds=60)
@require_admin_permission(ADMIN_READ_PERMISSION)
def admin_overview(request):
    users = list(User.objects.only("id", "is_active"))
    profiles = {
        profile.user_id: profile
        for profile in AccountProfile.objects.only("user_id", "role", "tier")
    }
    all_admin_docs = list(WebsiteAdmin.objects.all())
    admin_by_user = {record.user_id: record for record in all_admin_docs if record.user_id is not None}

    by_role = Counter()
    by_tier = Counter()
    for user in users:
        authz = account_authorization(
            user,
            profile=profiles.get(user.pk),
            admin_record=admin_by_user.get(user.pk),
            _admin_loaded=True,
        )
        by_role[authz["role"]] += 1
        by_tier[authz["tier"]] += 1

    active_admins = [record for record in all_admin_docs if record.is_active]
    pending_admins = [record for record in active_admins if record.user_id is None]

    return JsonResponse({
        "admin": _user_data(request.user),
        "stats": {
            "totalUsers": len(users),
            "admins": by_role[AccountRole.ADMIN],
            "members": by_role[AccountRole.MEMBER],
            "activeAdminRecords": len(active_admins),
            "pendingAdminEmails": [record.email for record in pending_admins],
            "byTier": {tier.value: by_tier[tier.value] for tier in AccountTier},
            "totalActivities": MovieActivity.objects.count(),
            "totalWatchlists": WatchlistCollection.objects.count(),
        },
        "assignableTiers": [
            {"value": tier.value, "label": tier.label}
            for tier in MEMBER_ASSIGNABLE_TIERS
        ],
    })


@never_cache
@require_GET
@rate_limit("admin-users", limit=60, window_seconds=60)
@require_admin_permission(ADMIN_READ_PERMISSION)
def admin_users(request):
    query = str(request.GET.get("query", "")).strip().lower()
    role_filter = str(request.GET.get("role", "")).strip().lower()
    tier_filter = str(request.GET.get("tier", "")).strip().lower()

    raw_page = request.GET.get("page", "1")
    raw_limit = request.GET.get("limit", str(DEFAULT_USER_LIMIT))
    page = int(raw_page) if raw_page.isdigit() and int(raw_page) >= 1 else 1
    limit = int(raw_limit) if raw_limit.isdigit() and 1 <= int(raw_limit) <= MAX_USER_RESULTS else DEFAULT_USER_LIMIT

    # Apply query, role, and tier filters BEFORE pagination so older users stay searchable.
    queryset = User.objects.all().order_by("-date_joined")
    if query:
        phone_user_ids = list(
            AccountProfile.objects.filter(phone__icontains=query).values_list("user_id", flat=True)
        )
        queryset = queryset.filter(
            Q(first_name__icontains=query)
            | Q(last_name__icontains=query)
            | Q(email__icontains=query)
            | Q(pk__in=phone_user_ids)
        )

    if role_filter in {AccountRole.ADMIN.value, AccountRole.MEMBER.value}:
        active_admin_user_ids = [
            record.user_id
            for record in WebsiteAdmin.objects.filter(is_active=True, user__isnull=False)
            if account_authorization(
                User(pk=record.user_id, is_active=True),
                admin_record=record,
                _admin_loaded=True,
            )["isAdmin"]
        ]
        if role_filter == AccountRole.ADMIN.value:
            queryset = queryset.filter(is_active=True, pk__in=active_admin_user_ids)
        else:
            queryset = queryset.exclude(is_active=True, pk__in=active_admin_user_ids)
    elif role_filter:
        queryset = queryset.none()

    valid_tiers = {choice.value for choice in MEMBER_ASSIGNABLE_TIERS}
    if tier_filter in valid_tiers:
        if tier_filter == AccountTier.FREE.value:
            non_free_user_ids = list(
                AccountProfile.objects.exclude(tier=AccountTier.FREE.value).values_list("user_id", flat=True)
            )
            queryset = queryset.exclude(pk__in=non_free_user_ids)
        else:
            tier_user_ids = list(
                AccountProfile.objects.filter(tier=tier_filter).values_list("user_id", flat=True)
            )
            queryset = queryset.filter(pk__in=tier_user_ids)
    elif tier_filter:
        queryset = queryset.none()

    total_count = queryset.count()
    offset = (page - 1) * limit
    users = list(queryset[offset:offset + limit])
    user_ids = [user.pk for user in users]
    profiles = {
        profile.user_id: profile
        for profile in AccountProfile.objects.filter(user_id__in=user_ids)
    }
    admin_records = {
        record.user_id: record
        for record in WebsiteAdmin.objects.filter(user_id__in=user_ids)
    }
    activity_counts = Counter(
        MovieActivity.objects.filter(user_id__in=user_ids).values_list("user_id", flat=True)
    )

    results = [
        _serialize_admin_user(
            user,
            profiles.get(user.pk),
            admin_record=admin_records.get(user.pk),
            activity_count=activity_counts.get(user.pk, 0),
        )
        for user in users
    ]
    return JsonResponse({
        "results": results,
        "count": len(results),
        "totalCount": total_count,
        "page": page,
        "limit": limit,
        "hasMore": offset + len(results) < total_count,
    })


@never_cache
@require_http_methods(["PUT"])
@rate_limit("admin-tier", limit=30, window_seconds=60)
@require_admin_permission(ADMIN_MANAGE_TIER_PERMISSION)
def admin_update_user_tier(request, user_id):
    try:
        target_pk = User._meta.pk.to_python(user_id)
    except (TypeError, ValueError, ValidationError):
        return JsonResponse({"detail": "Invalid user ID."}, status=400)

    target = User.objects.filter(pk=target_pk).first()
    if target is None:
        return JsonResponse({"detail": "User account not found."}, status=404)

    body = _read_json(request)
    if body is None:
        return JsonResponse({"detail": "Send a valid JSON request."}, status=400)

    raw_tier = body.get("tier")
    if not isinstance(raw_tier, str):
        return JsonResponse({"detail": "Choose a valid member tier: free, plus, gold, or premiere."}, status=400)
    tier = raw_tier.strip().lower()
    allowed_values = {choice.value for choice in MEMBER_ASSIGNABLE_TIERS}
    if tier not in allowed_values:
        return JsonResponse({"detail": "Choose a valid member tier: free, plus, gold, or premiere."}, status=400)

    admin_record = WebsiteAdmin.objects.filter(user=target).first()
    target_role = AccountRole.ADMIN if (admin_record and admin_record.is_active) else AccountRole.MEMBER
    profile, _ = AccountProfile.objects.update_or_create(
        user=target,
        defaults={"role": target_role, "tier": tier},
    )
    activity_count = MovieActivity.objects.filter(user=target).count()
    return JsonResponse({"user": _serialize_admin_user(target, profile, admin_record=admin_record, activity_count=activity_count)})
