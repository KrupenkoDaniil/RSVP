from django.urls import include, path

from accounts.views import bootstrap, health

urlpatterns = [
    path("api/health/", health),
    path("api/session/", bootstrap),
    path("api/auth/", include("allauth.headless.urls")),
    path("api/", include("library.urls")),
    path("api/", include("reading_state.urls")),
]
