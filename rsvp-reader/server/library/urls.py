from django.urls import path
from django.views.decorators.cache import never_cache

from .views import BookView, ConfirmUploadView, DownloadView, LibraryView, StartUploadView

urlpatterns = [
    path("books/", never_cache(LibraryView.as_view())),
    path("books/upload/", never_cache(StartUploadView.as_view())),
    path("books/<uuid:book_id>/", never_cache(BookView.as_view())),
    path("books/<uuid:book_id>/confirm/", never_cache(ConfirmUploadView.as_view())),
    path("books/<uuid:book_id>/download/", never_cache(DownloadView.as_view())),
]
