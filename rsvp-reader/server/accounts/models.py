from django.conf import settings
from django.db import models


class Profile(models.Model):
    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    name = models.CharField(max_length=100, blank=True)
    photo = models.BinaryField(default=bytes, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
