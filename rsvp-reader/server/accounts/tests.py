import re
from io import BytesIO

from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from PIL import Image
from rest_framework.test import APIClient


class EmailCodeTests(TestCase):
    def setUp(self):
        cache.clear()

    def post(self, client, route, data, csrf=True):
        headers = {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value} if csrf else {}
        return client.post(f"/api/auth/browser/v1/auth/{route}", data, content_type="application/json", **headers)

    def code(self):
        body = mail.outbox[-1].body
        match = re.search(r"(?m)^\s*([A-Z0-9](?:[A-Z0-9 -]{3,18})[A-Z0-9])\s*$", body)
        self.assertIsNotNone(match, body)
        return match[1]

    def test_create_account_and_sign_in_again_in_separate_session(self):
        email = "reader@example.net"
        first = Client(enforce_csrf_checks=True)
        first.get("/api/session/")
        self.assertEqual(self.post(first, "signup", {"email": email}, csrf=False).status_code, 403)
        self.assertEqual(self.post(first, "signup", {"email": email}).status_code, 401)
        self.assertEqual(self.post(first, "email/verify", {"key": self.code()}).status_code, 200)
        account = first.get("/api/session/").json()["account"]
        self.assertEqual(account["email"], email)

        second = Client(enforce_csrf_checks=True)
        second.get("/api/session/")
        self.assertEqual(self.post(second, "code/request", {"email": email}).status_code, 401)
        code = self.code()
        self.assertEqual(self.post(second, "code/confirm", {"code": "WRONGCODE"}).status_code, 400)
        self.assertEqual(self.post(second, "code/confirm", {"code": code}).status_code, 200)
        self.assertEqual(second.get("/api/session/").json()["account"], account)
        self.assertEqual(self.post(second, "code/confirm", {"code": code}).status_code, 409)

    def test_password_signup_change_sign_in_and_reset(self):
        email = "password-reader@example.net"
        password = "Sailing@theFrozenHarbor83"
        changed = "Paper+Lantern_on_the_pier"
        recovered = "AlbatrossOverGreenwater12!"
        first = Client(enforce_csrf_checks=True)
        first.get("/api/session/")
        self.assertEqual(self.post(first, "signup", {"email": email, "password": "password"}).status_code, 400)
        self.assertEqual(self.post(first, "signup", {"email": email, "password": password, "first_name": "Harbor Reader"}).status_code, 401)
        self.assertEqual(self.post(first, "email/verify", {"key": self.code()}).status_code, 200)
        self.assertTrue(first.get("/api/session/").json()["account"]["hasPassword"])
        self.assertEqual(first.get("/api/session/").json()["account"]["name"], "Harbor Reader")
        change_url = "/api/auth/browser/v1/account/password/change"
        csrf = first.cookies["csrftoken"].value
        self.assertEqual(first.post(change_url, {"current_password": "incorrect", "new_password": changed},
                                    content_type="application/json", HTTP_X_CSRFTOKEN=csrf).status_code, 400)
        self.assertEqual(first.post(change_url, {"current_password": password, "new_password": changed},
                                    content_type="application/json", HTTP_X_CSRFTOKEN=csrf).status_code, 200)
        self.assertEqual(first.get("/api/session/").json()["account"]["email"], email)

        other = Client(enforce_csrf_checks=True)
        other.get("/api/session/")
        self.assertEqual(self.post(other, "login", {"email": email, "password": password}).status_code, 400)
        self.assertEqual(self.post(other, "login", {"email": email, "password": changed}).status_code, 200)
        reset = Client(enforce_csrf_checks=True)
        reset.get("/api/session/")
        self.assertEqual(self.post(reset, "password/request", {"email": email}).status_code, 401)
        self.assertIn(self.post(reset, "password/reset", {"key": self.code(), "password": recovered}).status_code, (200, 401))
        self.assertEqual(self.post(reset, "login", {"email": email, "password": recovered}).status_code, 200)


class ProfileTests(TestCase):
    def test_profile_photo_and_name_are_private_and_require_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        owner = get_user_model().objects.create_user(username="first", email="first@example.net")
        client.force_login(owner)
        client.get("/api/session/")
        self.assertEqual(client.patch("/api/profile/", {"name": "Reader"}, format="multipart").status_code, 403)
        csrf = {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value}
        fake = SimpleUploadedFile("fake.jpg", b"not an image", content_type="image/jpeg")
        self.assertEqual(client.patch("/api/profile/", {"photo": fake}, format="multipart", **csrf).status_code, 400)
        picture = BytesIO()
        Image.new("RGB", (600, 400), "#7878ce").save(picture, format="PNG")
        avatar = SimpleUploadedFile("photo.png", picture.getvalue(), content_type="image/png")
        saved = client.patch("/api/profile/", {"name": "A Reader", "photo": avatar}, format="multipart", **csrf)
        self.assertEqual(saved.status_code, 200)
        account = saved.json()["account"]
        self.assertEqual(account["name"], "A Reader")
        photo = client.get(account["photo"])
        self.assertEqual(photo["Content-Type"], "image/jpeg")
        self.assertEqual(Image.open(BytesIO(photo.content)).size, (384, 256))
        self.assertEqual(client.get("/api/session/").json()["account"], account)
        client.force_login(get_user_model().objects.create_user(username="second"))
        self.assertEqual(client.get(account["photo"]).status_code, 404)
