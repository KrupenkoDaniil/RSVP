import hashlib
from io import BytesIO
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import boto3
from botocore.config import Config
from botocore.stub import Stubber
from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from . import storage
from .models import Book


class LibraryTests(TestCase):
    def setUp(self):
        self.first = get_user_model().objects.create_user(username="first")
        self.second = get_user_model().objects.create_user(username="second")
        self.client = APIClient()
        self.client.force_login(self.first)
        self.client.credentials(HTTP_X_RSVP_ACCOUNT=str(self.first.pk))
        self.payload = {
            "title": "Harbor diary", "format": "epub", "sha256": "a" * 64, "size": 15,
        }

    @patch("library.storage.delete")
    def test_only_the_owner_can_rename_and_delete_a_book(self, delete):
        book = Book.objects.create(owner=self.first, status=Book.Status.AVAILABLE,
                                   object_key="test-object", **self.payload)
        url = f"/api/books/{book.id}/"
        self.client.force_login(self.second)
        self.client.credentials(HTTP_X_RSVP_ACCOUNT=str(self.second.pk))
        self.assertEqual(self.client.patch(url, {"title": "New title"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        delete.assert_not_called()
        self.client.force_login(self.first)
        self.client.credentials(HTTP_X_RSVP_ACCOUNT=str(self.first.pk))
        self.assertEqual(self.client.patch(url, {"title": " "}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"title": "New title"}, format="json").json()["title"], "New title")
        self.assertEqual(self.client.delete(url).status_code, 204)
        delete.assert_called_once()
        self.assertEqual(delete.call_args.args[0].object_key, book.object_key)
        self.assertEqual(self.client.get("/api/books/").json(), [])

    @patch("library.storage.upload_transfer", return_value={"url": "https://storage.example.net/upload", "headers": {}})
    def test_uploads_stay_private_and_unavailable_until_verified(self, signer):
        start = self.client.post("/api/books/upload/", self.payload, format="json")
        self.assertEqual(start.status_code, 201)
        book = start.json()["book"]
        prefix = f"/api/books/{book['id']}"
        self.assertEqual(self.client.get("/api/books/").json(), [])
        self.assertEqual(self.client.get(f"{prefix}/download/").status_code, 404)
        self.client.force_login(self.second)
        self.client.credentials(HTTP_X_RSVP_ACCOUNT=str(self.second.pk))
        self.assertEqual(self.client.post(f"{prefix}/confirm/").status_code, 404)
        self.assertEqual(self.client.get(f"{prefix}/download/").status_code, 404)
        self.assertEqual(self.client.get(f"{prefix}/progress/").status_code, 404)
        self.assertEqual(self.client.put(f"{prefix}/progress/", {}, format="json").status_code, 404)
        other = self.client.post("/api/books/upload/", self.payload, format="json").json()["book"]
        self.assertNotEqual(other["id"], book["id"])

        self.client.force_login(self.first)
        self.client.credentials(HTTP_X_RSVP_ACCOUNT=str(self.first.pk))
        with patch("library.storage.verify", side_effect=[None, False, True]):
            self.assertEqual(self.client.post(f"{prefix}/confirm/").status_code, 409)
            self.assertEqual(self.client.post(f"{prefix}/confirm/").status_code, 422)
            self.assertEqual(self.client.get("/api/books/").json(), [])
            failed_key = Book.objects.get(pk=book["id"]).object_key
            retry = self.client.post("/api/books/upload/", self.payload, format="json")
            self.assertEqual(retry.status_code, 201)
            self.assertNotEqual(Book.objects.get(pk=book["id"]).object_key, failed_key)
            self.assertEqual(self.client.post(f"{prefix}/confirm/").status_code, 200)
            self.assertEqual(self.client.post(f"{prefix}/confirm/").status_code, 200)
        self.assertEqual([item["id"] for item in self.client.get("/api/books/").json()], [book["id"]])
        with patch("library.storage.download_transfer", return_value="https://storage.example.net/download"):
            self.assertEqual(self.client.get(f"{prefix}/download/").status_code, 200)
        self.client.force_login(self.second)
        self.client.credentials(HTTP_X_RSVP_ACCOUNT=str(self.second.pk))
        self.assertEqual(self.client.get("/api/books/").json(), [])
        self.assertEqual(self.client.get(f"{prefix}/download/").status_code, 404)
        self.assertEqual(signer.call_count, 3)

    @override_settings(S3_ENDPOINT_URL="https://storage.example.net", S3_PUBLIC_ENDPOINT_URL="https://storage.example.net")
    def test_signed_upload_binds_checksum_size_and_create_only_condition(self):
        book = Book(owner=self.first, title="Diary", format="epub", sha256="f" * 64, size=11, object_key="book")
        s3 = boto3.client("s3", endpoint_url=settings.S3_ENDPOINT_URL, region_name="us-east-1",
                          aws_access_key_id="test", aws_secret_access_key="test",
                          config=Config(signature_version="s3v4", request_checksum_calculation="when_required"))
        with patch("library.storage.client", return_value=s3):
            transfer = storage.upload_transfer(book)
        signed = parse_qs(urlsplit(transfer["url"]).query)
        self.assertEqual(signed["X-Amz-Expires"], [str(settings.TRANSFER_SECONDS)])
        self.assertTrue({"if-none-match", "x-amz-checksum-sha256", "content-length", "content-type"}
                        <= set(signed["X-Amz-SignedHeaders"][0].split(";")))
        self.assertEqual(transfer["headers"]["If-None-Match"], "*")

    def test_verification_checks_size_type_and_streams_when_checksum_is_missing(self):
        data = b"Original immutable bytes"
        book = Book(owner=self.first, title="Diary", format="pdf", sha256=hashlib.sha256(data).hexdigest(),
                    size=len(data), object_key="book")
        s3 = boto3.client("s3", region_name="us-east-1", aws_access_key_id="test", aws_secret_access_key="test")
        params = {"Bucket": settings.S3_BUCKET, "Key": "book"}
        head = {"ContentLength": len(data), "ContentType": "application/pdf", "ETag": '"original"'}
        from botocore.response import StreamingBody
        with Stubber(s3) as stub, patch("library.storage.client", return_value=s3):
            stub.add_response("head_object", {**head, "ContentLength": 5}, {**params, "ChecksumMode": "ENABLED"})
            self.assertFalse(storage.verify(book))
            stub.add_response("head_object", {**head, "ChecksumSHA256": "wrong"}, {**params, "ChecksumMode": "ENABLED"})
            self.assertFalse(storage.verify(book))
            stub.add_response("head_object", head, {**params, "ChecksumMode": "ENABLED"})
            stub.add_response("get_object", {"Body": StreamingBody(BytesIO(data), len(data))},
                              {**params, "IfMatch": head["ETag"]})
            self.assertTrue(storage.verify(book))
