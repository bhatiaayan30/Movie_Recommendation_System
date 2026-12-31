from movies.readiness import readiness
from django.http import JsonResponse
from django.urls import include, path
from django.views.decorators.http import require_GET


@require_GET
def root_status(_request):
    return JsonResponse({"status": "ok", "service": "movzen-api"})


urlpatterns = [
    path("", root_status, name="root-status"),
    path("ready/", readiness, name="readiness"),
    path("api/", include("movies.urls")),
]
