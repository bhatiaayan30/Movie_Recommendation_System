from django.conf import settings
from django.db import models


class AccountRole(models.TextChoices):
    ADMIN = "admin", "Admin"
    MEMBER = "member", "Member"


class AccountTier(models.TextChoices):
    FREE = "free", "Free"
    PLUS = "plus", "Movzen Plus"
    GOLD = "gold", "Movzen Gold"
    PREMIERE = "premiere", "Movzen Premiere"


ADMIN_READ_PERMISSION = "admin.users.read"
ADMIN_MANAGE_TIER_PERMISSION = "admin.users.manage_tier"
DEFAULT_ADMIN_PERMISSIONS = (
    ADMIN_READ_PERMISSION,
    ADMIN_MANAGE_TIER_PERMISSION,
)


def default_admin_permissions():
    return list(DEFAULT_ADMIN_PERMISSIONS)


class WebsiteAdmin(models.Model):
    # Nullable so an email can be pre-authorized before the account is created/linked.
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="admin_record",
        null=True,
        blank=True,
    )
    email = models.EmailField(unique=True)
    name = models.CharField(max_length=150, blank=True)
    category = models.CharField(max_length=32, default="admin", db_index=True)
    permissions = models.JSONField(default=default_admin_permissions)
    is_active = models.BooleanField(default=True, db_index=True)
    notes = models.CharField(max_length=255, blank=True)
    granted_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "admins"
        verbose_name = "Admin"
        verbose_name_plural = "Admins"

    def __str__(self):
        return f"Admin {self.email} ({self.category})"


class AccountProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="account_profile")
    phone = models.CharField(max_length=20, blank=True)
    role = models.CharField(max_length=20, choices=AccountRole.choices, default=AccountRole.MEMBER, db_index=True)
    tier = models.CharField(max_length=20, choices=AccountTier.choices, default=AccountTier.FREE, db_index=True)
    email_verified = models.BooleanField(default=False)
    google_sub = models.CharField(max_length=255, blank=True, default="", db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Profile for user {self.user_id}"


class MovieActivity(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="movie_activities")
    tmdb_movie_id = models.PositiveBigIntegerField()
    movie_data = models.JSONField(default=dict)
    rating = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True)
    watchlist = models.BooleanField(default=False)
    watched = models.BooleanField(default=False)
    watched_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("user", "tmdb_movie_id"), name="unique_user_tmdb_movie_activity"),
            # Enforced in clean() and activity_views.py because MongoDB ignores CheckConstraint.
            models.CheckConstraint(condition=models.Q(rating__isnull=True) | models.Q(rating__gte=1, rating__lte=10), name="movie_activity_rating_1_to_10"),
        ]
        indexes = [
            models.Index(fields=("user", "watched", "watchlist"), name="movie_activity_user_flags_idx"),
            models.Index(fields=("user", "-updated_at"), name="movie_activity_updated_idx"),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError

        super().clean()
        if self.rating is not None and not (1 <= self.rating <= 10):
            raise ValidationError({"rating": "Rating must be between 1 and 10."})

    def __str__(self):
        return f"Activity for movie {self.tmdb_movie_id} and user {self.user_id}"


class WatchlistCollection(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="watchlist_collection")
    lists = models.JSONField(default=list)
    last_list_id = models.CharField(max_length=64, default="default")
    revision = models.PositiveBigIntegerField(default=0)
    catalog = models.JSONField(default=dict)
