from django.urls import include, path
from django.views.decorators.cache import never_cache

from accounts.views import ProfilePhotoView, ProfileView, bootstrap, health

urlpatterns = [
    path("api/health/", health),
    path("api/session/", bootstrap),
    path("api/profile/", never_cache(ProfileView.as_view())),
    path("api/profile/photo/", never_cache(ProfilePhotoView.as_view())),
    path("api/auth/", include("allauth.headless.urls")),
    path("api/", include("library.urls")),
    path("api/", include("reading_state.urls")),
]
