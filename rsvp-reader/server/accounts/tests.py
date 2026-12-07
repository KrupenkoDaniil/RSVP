import re

from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase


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
