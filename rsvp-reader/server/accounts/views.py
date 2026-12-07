from django.db import connection
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET


@require_GET
def health(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return JsonResponse({"status": "ok"})


@never_cache
@require_GET
@ensure_csrf_cookie
def bootstrap(request):
    account = None
    if request.user.is_authenticated:
        account = {"id": request.user.pk, "email": request.user.email}
    return JsonResponse({"account": account})
