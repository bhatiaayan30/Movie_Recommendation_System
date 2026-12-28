import getpass

from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email

from movies.models import (
    AccountProfile,
    AccountRole,
    AccountTier,
    WebsiteAdmin,
    default_admin_permissions,
)


class Command(BaseCommand):
    help = "Create, promote, pre-authorize, or revoke a Movzen admin with read & manage-tier access only."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True, help="Admin email address.")
        parser.add_argument("--name", default="", help="Display name for the admin account.")
        parser.add_argument("--phone", default="", help="Optional contact phone number.")
        parser.add_argument("--category", default="admin", help="Category stored in `admins` (default: admin).")
        parser.add_argument("--notes", default="", help="Optional note.")
        parser.add_argument(
            "--preauthorize",
            action="store_true",
            help="Create/update an active `admins` record for an email before the user account exists (no password created).",
        )
        parser.add_argument(
            "--promote",
            action="store_true",
            help="Grant admin read & manage-tier access to an existing account matching --email.",
        )
        parser.add_argument(
            "--demote",
            action="store_true",
            help="Revoke admin access and deactivate the matching record in `admins`.",
        )
        parser.add_argument(
            "--password",
            default=None,
            help="Optional password for non-interactive setup. Prefer omitting this to use the hidden prompt.",
        )

    def _prompt_password(self):
        password = getpass.getpass("Admin password: ")
        confirm = getpass.getpass("Confirm password: ")
        if password != confirm:
            raise CommandError("Passwords do not match.")
        return password

    def _upsert_admin_record(self, user, email, name, category, notes):
        existing_admin = WebsiteAdmin.objects.filter(email__iexact=email).first()
        values = {
            "user": user,
            "email": email,
            "name": name or (user.get_full_name() if user else "") or (existing_admin.name if existing_admin else ""),
            "category": category or "admin",
            "permissions": default_admin_permissions(),
            "is_active": True,
            "notes": notes,
        }
        if existing_admin is not None:
            for field, value in values.items():
                setattr(existing_admin, field, value)
            existing_admin.save()
            return existing_admin
        return WebsiteAdmin.objects.create(**values)

    def handle(self, *args, **options):
        email = str(options["email"]).strip().lower()
        name = str(options["name"]).strip()[:150]
        phone = str(options["phone"]).strip()[:20]
        category = str(options["category"]).strip().lower()[:32] or "admin"
        notes = str(options["notes"]).strip()[:255]
        preauthorize = options["preauthorize"]
        promote = options["promote"]
        demote = options["demote"]

        if sum((bool(preauthorize), bool(promote), bool(demote))) > 1:
            raise CommandError("Use only one of --preauthorize, --promote, or --demote.")

        try:
            validate_email(email)
        except ValidationError as error:
            raise CommandError("Enter a valid email address.") from error

        existing = User.objects.filter(email__iexact=email).first()

        if demote:
            if existing is not None:
                existing.is_staff = False
                existing.is_superuser = False
                existing.save(update_fields=["is_staff", "is_superuser"])
                AccountProfile.objects.update_or_create(user=existing, defaults={"role": AccountRole.MEMBER})
            updated = WebsiteAdmin.objects.filter(email__iexact=email).update(is_active=False, permissions=[])
            if existing is None and updated == 0:
                raise CommandError(f"No account or admin record found for {email}.")
            self.stdout.write(self.style.SUCCESS(f"Revoked admin access for {email}."))
            return

        if preauthorize:
            self._upsert_admin_record(existing, email, name, category, notes)
            if existing is not None:
                existing.is_staff = False
                existing.is_superuser = False
                existing.save(update_fields=["is_staff", "is_superuser"])
                AccountProfile.objects.update_or_create(user=existing, defaults={"role": AccountRole.ADMIN, "email_verified": True})
            self.stdout.write(self.style.SUCCESS(f"Granted scoped admin access (read & manage tier) in `admins` for {email}."))
            return

        if existing is not None:
            if not promote:
                raise CommandError(
                    f"An account already exists for {email}. Re-run with --promote to grant admin access."
                )
            if name:
                existing.first_name = name
            existing.is_active = True
            existing.is_staff = False
            existing.is_superuser = False
            existing.save(update_fields=["first_name", "is_active", "is_staff", "is_superuser"])
            profile_defaults = {"role": AccountRole.ADMIN, "email_verified": True}
            if phone:
                profile_defaults["phone"] = phone
            AccountProfile.objects.update_or_create(user=existing, defaults=profile_defaults)
            self._upsert_admin_record(existing, email, existing.first_name, category, notes)
            self.stdout.write(self.style.SUCCESS(f"Promoted {email} in `admins` (read & manage tier only)."))
            return

        if promote:
            raise CommandError(f"No account found for {email} to promote. Omit --promote or use --preauthorize.")

        if not name:
            raise CommandError("Provide --name when creating a new admin account.")

        password = options["password"] if options["password"] is not None else self._prompt_password()
        if not password or len(password) > 128:
            raise CommandError("Password must be between 1 and 128 characters.")
        try:
            validate_password(password)
        except ValidationError as error:
            raise CommandError(" ".join(error.messages)) from error

        user = User.objects.create_user(
            username=email,
            email=email,
            password=password,
            first_name=name,
            is_active=True,
            is_staff=False,
            is_superuser=False,
        )
        AccountProfile.objects.create(
            user=user,
            phone=phone,
            role=AccountRole.ADMIN,
            tier=AccountTier.FREE,
            email_verified=True,
        )
        self._upsert_admin_record(user, email, name, category, notes)
        self.stdout.write(self.style.SUCCESS(f"Created admin {email} in `admins` (read & manage tier only)."))
