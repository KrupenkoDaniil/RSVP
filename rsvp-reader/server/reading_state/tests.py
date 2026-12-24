from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from library.models import Book


class ReadingStateTests(TestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(username="reader")
        self.book = Book.objects.create(
            owner=self.owner, title="Diary", format="epub", sha256="a" * 64,
            size=5, object_key="private", status=Book.Status.AVAILABLE,
        )
        self.first = APIClient(enforce_csrf_checks=True)
        self.second = APIClient(enforce_csrf_checks=True)
        for device in (self.first, self.second):
            device.force_login(self.owner)
            device.credentials(HTTP_X_RSVP_ACCOUNT=str(self.owner.pk))
            device.get("/api/session/")
        self.url = f"/api/books/{self.book.id}/progress/"

    def write(self, device, method, path, data):
        return getattr(device, method)(path, data, format="json", HTTP_X_CSRFTOKEN=device.cookies["csrftoken"].value)

    def position(self, offset):
        return {"mappingVersion": 1, "sha256": self.book.sha256, "unit": 1, "offset": offset}

    def test_preferences_are_restored_and_mutations_require_csrf(self):
        self.assertEqual(self.first.patch("/api/preferences/", {"layout": "side"}, format="json").status_code, 403)
        stored = self.write(self.first, "patch", "/api/preferences/", {
            "layout": "side", "wpm": 360, "selectionMode": "paragraph",
        })
        self.assertEqual(stored.status_code, 200)
        self.assertEqual(stored.json()["selectionMode"], "paragraph")
        self.assertEqual(self.second.get("/api/preferences/").json(), stored.json())
        self.assertEqual(self.write(self.first, "patch", "/api/preferences/", {"wpm": 0}).status_code, 400)
        self.assertEqual(self.write(self.first, "patch", "/api/preferences/", {"selectionMode": "line"}).status_code, 400)

    def test_stale_offline_update_leaves_the_second_devices_position_intact(self):
        first = self.write(self.first, "put", self.url, {"expectedRevision": 0, "position": self.position(4)})
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json(), {"position": self.position(4), "revision": 1, "finished": False})
        self.assertEqual(self.second.get(self.url).json(), first.json())
        newer = self.write(self.second, "put", self.url, {"expectedRevision": 1, "position": self.position(63)})
        self.assertEqual(newer.status_code, 200)
        stale = self.write(self.first, "put", self.url, {"expectedRevision": 1, "position": self.position(15)})
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json(), newer.json())
        self.assertEqual(self.first.get(self.url).json(), newer.json())

    def test_finished_book_appears_with_its_latest_status_in_the_library(self):
        self.assertEqual(self.first.get("/api/books/").json()[0]["readingStatus"], "new")
        res = self.write(self.first, "put", self.url, {"expectedRevision": 0, "position": self.position(4)})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.first.get("/api/books/").json()[0]["readingStatus"], "reading")
        res = self.write(self.first, "put", self.url, {"expectedRevision": 1, "position": self.position(4), "finished": True})
        self.assertTrue(res.json()["finished"])
        book = self.first.get("/api/books/").json()[0]
        self.assertEqual(book["readingStatus"], "finished")
        self.assertIsNotNone(book["lastReadAt"])
        self.assertTrue(self.write(self.second, "put", self.url, {
            "expectedRevision": 2, "position": self.position(0),
        }).json()["finished"])
