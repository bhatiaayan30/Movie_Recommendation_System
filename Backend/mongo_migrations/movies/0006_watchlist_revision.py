from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("movies", "0005_accountprofile_email_verified_and_more")]
    operations = [
        migrations.AddField("watchlistcollection", "revision", models.PositiveBigIntegerField(default=0)),
        migrations.AddField("watchlistcollection", "catalog", models.JSONField(default=dict)),
    ]
