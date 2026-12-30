"""Cross-check the shared examples independently of the browser decoder."""
import json
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from unittest import TestCase
from zipfile import ZipFile


class HarborTests(TestCase):
    def test_resolved_snapshot(self):
        root = Path(__file__).resolve().parents[3] / "Documentation/examples/harbor"
        archive = root / "after/book.rsvp"
        digest = sha256(archive.read_bytes()).hexdigest()
        with ZipFile(archive) as book:
            manifest = json.loads(book.read("manifest.json"))
            blocks = []
            for group in manifest["groups"]:
                raw = book.read(group["path"])
                self.assertEqual(sha256(raw).hexdigest(), group["sha256"])
                blocks.extend(json.loads(raw)["blocks"])

        def verify(data):
            self.assertEqual(data["version"], 1)
            self.assertEqual(data["bookId"], "ec2274d8-405f-407c-9b2e-3d7eae68c145")
            self.assertEqual(data["currentCopySha256"], digest)
            self.assertEqual(data["sourceSha256"], manifest["sourceSha256"])
            position = data["progress"]["position"]
            self.assertEqual((position["block"], position["offset"]), (7, 5))
            note, highlight = data["annotations"]
            self.assertEqual(note["start"], {"block": 2, "offset": 7})
            self.assertEqual(note["quote"]["spans"], [{"kind": "bold", "start": 0, "end": 5}])
            self.assertEqual(highlight["start"], {"block": 7, "offset": 0})
            self.assertEqual(highlight["end"], {"block": 7, "offset": 10})
            self.assertEqual(highlight["quote"]["text"], blocks[7]["text"])

        resolved = json.loads((root / "resolved.json").read_bytes())
        verify(resolved)
        for path, replacement in json.loads((root / "invalid.json").read_bytes()):
            with self.subTest(path=path), self.assertRaises(AssertionError):
                invalid = deepcopy(resolved)
                target = invalid
                *parents, field = path.split(".")
                for key in parents:
                    target = target[int(key) if key.isdigit() else key]
                target[field] = replacement
                verify(invalid)
