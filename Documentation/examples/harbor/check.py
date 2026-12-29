"""Verify the trusted Harbor examples. This is a fixture test, not an upload validator."""

import json
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

ROOT = Path(__file__).resolve().parent
SOURCE = sha256((ROOT / "source.epub").read_bytes()).hexdigest()


def load_copy(folder):
    path = ROOT / folder / "book.rsvp"
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        assert archive.namelist() == ["manifest.json", "blocks/0.json", "blocks/1.json"]
        assert archive.getinfo("manifest.json").compress_type == ZIP_STORED
        manifest = json.loads(archive.read("manifest.json"))
        assert (manifest["format"], manifest["version"]) == ("rsvp", 1)
        assert manifest["sourceSha256"] == SOURCE
        assert manifest["assets"] == []
        blocks = []
        for index, group in enumerate(manifest["groups"]):
            name = group["path"]
            assert name == f"blocks/{index}.json"
            assert archive.getinfo(name).compress_type == ZIP_DEFLATED
            raw = archive.read(name)
            assert len(raw) == group["bytes"] and sha256(raw).hexdigest() == group["sha256"]
            entries = json.loads(raw)["blocks"]
            assert group["first"] == len(blocks) and group["count"] == len(entries) > 0
            blocks.extend(entries)
        assert [block["id"] for block in blocks] == list(range(len(blocks)))
        assert manifest["contents"][0]["at"] == manifest["start"] == {"block": 0, "offset": 0}
    return sha256(path.read_bytes()).hexdigest(), blocks


def quotation(blocks, start, end):
    """Recover the selected text and clip the fixture's inline formatting to the range."""
    parts, spans = [], []
    base = 0
    for index in range(start["block"], end["block"] + 1):
        block = blocks[index]
        raw = block["text"].encode("utf-16-le")
        left = start["offset"] if index == start["block"] else 0
        right = end["offset"] if index == end["block"] else len(raw) // 2
        assert 0 <= left < right <= len(raw) // 2
        parts.append(raw[left * 2:right * 2].decode("utf-16-le"))
        for span in block.get("spans", []):
            a, b = max(left, span["start"]), min(right, span["end"])
            if a < b:
                spans.append(dict(span, start=base + a - left, end=base + b - left))
        base += right - left + 2
    return {"text": "\n\n".join(parts), "spans": spans}


def check():
    old, earlier = load_copy("before")
    new, corrected = load_copy("after")
    assert old != new
    copies = {old: earlier, new: corrected}
    contexts = [block["text"] for block in corrected]
    matches = [i for i in range(1, len(contexts) - 1)
               if contexts[i-1:i+2] == ["At the gate.", "Wait here.", "The doors opened."]]
    assert matches == [4, 7]
    before, review, resolved = [json.loads((ROOT / path).read_bytes()) for path in
                                ("before/reading-data.json", "after/reading-data.json", "resolved.json")]
    assert [data["revision"] for data in (before, review, resolved)] == [5, 6, 8]
    for data, current, bookmark, block, note_block, placement in (
        (before, old, old, 3, 1, "verified"),
        (review, new, old, 3, 2, "review"),
        (resolved, new, new, 7, 2, "verified"),
    ):
        assert (data["format"], data["version"]) == ("rsvp-reading-data", 1)
        assert data["bookId"] == before["bookId"] and data["sourceSha256"] == SOURCE
        assert data["currentCopySha256"] == current
        position = data["progress"]["position"]
        assert position == dict(kind="word", copySha256=bookmark, block=block,
                                offset=5, placement=placement)
        assert copies[bookmark][block]["text"][position["offset"]:] == "here."
        annotations = {item["id"]: item for item in data["annotations"]}
        assert len(annotations) == len(data["annotations"]) == 2
        note, highlight = [annotations[item["id"]] for item in before["annotations"]]
        assert note["copySha256"] == current and note["placement"] == "verified"
        assert note["comment"] == before["annotations"][0]["comment"]
        assert note["start"] == dict(block=note_block, offset=7)
        assert note["end"] == dict(block=note_block + 1, offset=6)
        assert note["quote"]["text"] == "train arrived.\n\nAt the"
        assert highlight["copySha256"] == bookmark and highlight["placement"] == placement
        assert highlight["start"] == dict(block=block, offset=0)
        assert highlight["end"] == dict(block=block, offset=10)
        for entry in annotations.values():
            assert entry["quote"] == quotation(copies[entry["copySha256"]], entry["start"], entry["end"])
    print("Harbor passed: 2 archives, 3 snapshots, 3 bookmarks, 6 formatted ranges.")


if __name__ == "__main__":
    check()
