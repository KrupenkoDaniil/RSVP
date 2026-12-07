from django.urls import path
from django.views.decorators.cache import never_cache

from .views import PreferencesView, ProgressView

urlpatterns = [
    path("preferences/", never_cache(PreferencesView.as_view())),
    path("books/<uuid:book_id>/progress/", never_cache(ProgressView.as_view())),
]
