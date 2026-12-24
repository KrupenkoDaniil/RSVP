from io import BytesIO

from django.conf import settings
from django.db import connection
from django.http import Http404, HttpResponse, JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET
from PIL import Image, ImageOps
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Profile


def account_data(user):
    profile = getattr(user, "profile", None)
    photo = f"/api/profile/photo/?v={profile.updated_at.timestamp()}" if profile and profile.photo else None
    return {
        "id": user.pk, "username": user.username, "email": user.email, "name": profile.name if profile else user.get_full_name(),
        "photo": photo, "hasPassword": user.has_usable_password(),
    }


class ProfileSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, allow_blank=True, required=False)
    photo = serializers.FileField(required=False)

    def validate_photo(self, upload):
        if upload.size > 4 * 1024 * 1024:
            raise serializers.ValidationError("Choose a photo up to 4 MB.")
        try:
            with Image.open(upload, formats=("JPEG", "PNG", "WEBP")) as image:
                if max(image.size) > 4096:
                    raise serializers.ValidationError("Choose a photo up to 4096 pixels on each side.")
                image = ImageOps.exif_transpose(image)
                image.thumbnail((384, 384))
                output = BytesIO()
                image.convert("RGB").save(output, format="JPEG", quality=85, optimize=True)
                return output.getvalue()
        except (OSError, ValueError, Image.DecompressionBombError) as failure:
            raise serializers.ValidationError("Choose a valid JPEG, PNG, or WebP image.") from failure


class ProfileView(APIView):
    def patch(self, request):
        fields = ProfileSerializer(data=request.data)
        fields.is_valid(raise_exception=True)
        Profile.objects.update_or_create(owner=request.user, defaults=fields.validated_data,
                                         create_defaults={"name": request.user.get_full_name(), **fields.validated_data})
        return Response({"account": account_data(request.user)})


class ProfilePhotoView(APIView):
    def get(self, request):
        profile = getattr(request.user, "profile", None)
        if not profile or not profile.photo:
            raise Http404
        return HttpResponse(bytes(profile.photo), content_type="image/jpeg")


@require_GET
def health(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return JsonResponse({"status": "ok"})


@never_cache
@ensure_csrf_cookie
@api_view(["GET"])
@permission_classes([AllowAny])
def bootstrap(request):
    account = None
    if request.user.is_authenticated:
        account = account_data(request.user)
    return JsonResponse({"account": account, "usernameSignup": settings.USERNAME_SIGNUP})
