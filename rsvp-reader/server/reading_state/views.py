from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from library.views import owned_available

from .models import Preferences, Progress

DEFAULTS = {
    "layout": "stacked", "wpm": 300, "wordSize": 78, "alignment": "orp",
    "timing": "fixed", "follow": True, "selectionMode": "sentence",
}


class PreferencesSerializer(serializers.Serializer):
    layout = serializers.ChoiceField(["stacked", "side"])
    wpm = serializers.IntegerField(min_value=60, max_value=900)
    wordSize = serializers.IntegerField(min_value=36, max_value=100)
    alignment = serializers.ChoiceField(["orp", "centered"])
    timing = serializers.ChoiceField(["fixed", "adaptive"])
    follow = serializers.BooleanField()
    selectionMode = serializers.ChoiceField(["sentence", "paragraph"])


class PositionSerializer(serializers.Serializer):
    sha256 = serializers.RegexField(r"\A[0-9a-f]{64}\Z", trim_whitespace=False)
    mappingVersion = serializers.ChoiceField([1])
    unit = serializers.IntegerField(min_value=0, max_value=1000000)
    offset = serializers.IntegerField(min_value=0, max_value=200000000)


class ProgressSerializer(serializers.Serializer):
    expectedRevision = serializers.IntegerField(min_value=0, max_value=2147483646)
    position = PositionSerializer()
    finished = serializers.BooleanField(default=False)


def progress_payload(progress):
    if progress is None:
        return {"position": None, "revision": 0, "finished": False}
    return {"position": progress.position, "revision": progress.revision, "finished": progress.finished}


class PreferencesView(APIView):
    def get(self, request):
        current = Preferences.objects.filter(owner=request.user).first()
        return Response({**DEFAULTS, **(current.values if current else {})})

    def patch(self, request):
        data = PreferencesSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        with transaction.atomic():
            get_user_model().objects.select_for_update().get(pk=request.user.pk)
            current, _ = Preferences.objects.get_or_create(owner=request.user)
            current.values = {**DEFAULTS, **current.values, **data.validated_data}
            current.save(update_fields=["values"])
        return Response(current.values)


class ProgressView(APIView):
    def get(self, request, book_id):
        book = get_object_or_404(owned_available(request), pk=book_id)
        return Response(progress_payload(Progress.objects.filter(book=book).first()))

    def put(self, request, book_id):
        with transaction.atomic():
            book = get_object_or_404(owned_available(request).select_for_update(), pk=book_id)
            data = ProgressSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            values = data.validated_data
            if values["position"]["sha256"] != book.sha256:
                return Response({"detail": "This position belongs to different book bytes."}, status=400)
            progress = Progress.objects.filter(book=book).first()
            current = progress_payload(progress)
            if values["expectedRevision"] != current["revision"]:
                return Response(current, status=409)
            if progress is None:
                progress = Progress.objects.create(book=book, position=values["position"], finished=values["finished"])
            else:
                progress.position = values["position"]
                progress.revision += 1
                progress.finished = progress.finished or values["finished"]
                progress.save(update_fields=["position", "revision", "finished", "updated_at"])
        return Response(progress_payload(progress))
