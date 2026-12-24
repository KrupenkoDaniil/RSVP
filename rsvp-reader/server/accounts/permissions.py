from django.http import JsonResponse
from rest_framework.permissions import IsAuthenticated, SAFE_METHODS


def guard_browser_auth(get_response):
    # Allauth handles password changes and logout outside DRF.
    def middleware(request):
        expected = request.headers.get("X-RSVP-Account")
        if (expected and request.path.startswith("/api/auth/browser/")
                and expected != str(request.user.pk)):
            return JsonResponse({"detail": "Account changed. Reload this tab."}, status=403)
        return get_response(request)

    return middleware


class CurrentAccount(IsAuthenticated):
    """Match the tab's owner against the server session, never use it to select a user."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        expected = request.headers.get("X-RSVP-Account")
        if expected is None and request.method in SAFE_METHODS:
            return True
        return expected == str(request.user.pk)
