from django.conf import settings
from django.db import models

from library.models import Book


class Preferences(models.Model):
    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    values = models.JSONField(default=dict)


class Progress(models.Model):
    book = models.OneToOneField(Book, on_delete=models.CASCADE)
    position = models.JSONField()
    revision = models.PositiveIntegerField(default=1)
    finished = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)
