import uuid

from django.conf import settings
from django.db import models


class Book(models.Model):
    class Format(models.TextChoices):
        EPUB = "epub"
        PDF = "pdf"

    class Status(models.TextChoices):
        PENDING = "pending"
        FAILED = "failed"
        AVAILABLE = "available"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="books")
    title = models.CharField(max_length=300)
    author = models.CharField(max_length=300, blank=True)
    format = models.CharField(max_length=4, choices=Format.choices)
    sha256 = models.CharField(max_length=64)
    size = models.PositiveIntegerField()
    object_key = models.CharField(max_length=150, unique=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["owner", "sha256"], name="unique_owner_book_bytes")]
