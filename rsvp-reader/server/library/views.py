import uuid

from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from . import storage
from .models import Book


class BookSerializer(serializers.ModelSerializer):
    readingStatus = serializers.SerializerMethodField()
    lastReadAt = serializers.DateTimeField(source="progress.updated_at", default=None)

    def get_readingStatus(self, book):
        progress = getattr(book, "progress", None)
        return "new" if progress is None else "finished" if progress.finished else "reading"

    class Meta:
        model = Book
        fields = ("id", "title", "author", "format", "sha256", "size", "status", "readingStatus", "lastReadAt")


class TitleSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=300)


class UploadSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=300)
    author = serializers.CharField(max_length=300, allow_blank=True, default="")
    format = serializers.ChoiceField(Book.Format.choices)
    sha256 = serializers.RegexField(r"\A[0-9a-f]{64}\Z", trim_whitespace=False)
    size = serializers.IntegerField(min_value=1, max_value=settings.BOOK_SIZE_LIMIT)


def object_key(owner_id):
    return f"books/{owner_id}/{uuid.uuid4().hex}"


def owned_available(request):
    return Book.objects.filter(owner=request.user, status=Book.Status.AVAILABLE)


def transfer_unavailable():
    return Response({"detail": "Book storage is unavailable. Try again shortly."}, status=503)


class LibraryView(APIView):
    def get(self, request):
        return Response(BookSerializer(owned_available(request).select_related("progress"), many=True).data)


class BookView(APIView):
    def patch(self, request, book_id):
        data = TitleSerializer(data=request.data)
        with transaction.atomic():
            book = get_object_or_404(owned_available(request).select_for_update(), pk=book_id)
            data.is_valid(raise_exception=True)
            book.title = data.validated_data["title"]
            book.save(update_fields=["title"])
        return Response(BookSerializer(book).data)

    def delete(self, request, book_id):
        with transaction.atomic():
            book = get_object_or_404(owned_available(request).select_for_update(), pk=book_id)
            try:
                storage.delete(book)
            except (ClientError, BotoCoreError):
                return transfer_unavailable()
            book.delete()
        return Response(status=204)


class StartUploadView(APIView):
    def post(self, request):
        data = UploadSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        with transaction.atomic():
            book, _ = Book.objects.select_for_update().get_or_create(
                owner=request.user, sha256=values["sha256"],
                defaults={**values, "object_key": object_key(request.user.pk)},
            )
            if book.size != values["size"] or book.format != values["format"]:
                return Response({"detail": "These file details conflict with an existing upload."}, status=409)
            if book.status == Book.Status.FAILED:
                book.object_key = object_key(request.user.pk)
                book.status = Book.Status.PENDING
                book.save(update_fields=["object_key", "status"])
        if book.status == Book.Status.AVAILABLE:
            return Response({"book": BookSerializer(book).data})
        try:
            transfer = storage.upload_transfer(book)
        except (ClientError, BotoCoreError):
            return transfer_unavailable()
        return Response({"book": BookSerializer(book).data, "transfer": transfer}, status=201)


class ConfirmUploadView(APIView):
    def post(self, request, book_id):
        with transaction.atomic():
            book = get_object_or_404(Book.objects.select_for_update(), pk=book_id, owner=request.user)
            if book.status == Book.Status.FAILED:
                return Response({"detail": "Start the upload again."}, status=422)
            if book.status == Book.Status.PENDING:
                try:
                    valid = storage.verify(book)
                except (ClientError, BotoCoreError):
                    return transfer_unavailable()
                if valid is None:
                    return Response({"detail": "The upload is incomplete."}, status=409)
                book.status = Book.Status.AVAILABLE if valid else Book.Status.FAILED
                book.save(update_fields=["status"])
                if not valid:
                    return Response({"detail": "The uploaded bytes do not match the book checksum."}, status=422)
        return Response(BookSerializer(book).data)


class DownloadView(APIView):
    def get(self, request, book_id):
        book = get_object_or_404(owned_available(request), pk=book_id)
        try:
            url = storage.download_transfer(book)
        except (ClientError, BotoCoreError):
            return transfer_unavailable()
        return Response({"url": url})
