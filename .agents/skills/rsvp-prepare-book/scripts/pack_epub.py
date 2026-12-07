"""Package reviewed XHTML reading content as a reflowable EPUB 3."""

import argparse
import json
import re
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from uuid import uuid4
from xml.etree import ElementTree
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

XHTML = "http://www.w3.org/1999/xhtml"
EPUB = "http://www.idpf.org/2007/ops"
IMAGES = {
    ".png": "image/png", ".jpeg": "image/jpeg", ".jpg": "image/jpeg",
    ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif",
}


def required_text(value, field):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{field} needs a nonempty string.")
    return value.strip()


def pack(spec_path, output):
    spec = json.loads(spec_path.read_text(encoding="utf-8-sig"))
    if not isinstance(spec, dict):
        raise ValueError("The manifest must be a JSON object.")
    title = escape(required_text(spec.get("title"), "title"))
    language = escape(required_text(spec.get("language"), "language"))
    author = escape(required_text(spec["author"], "author")) if "author" in spec else None
    sections = spec.get("sections")
    if not isinstance(sections, list) or not sections:
        raise ValueError("List at least one XHTML file in sections.")
    images = spec.get("images", [])
    if not isinstance(images, list):
        raise ValueError("List images in a JSON array.")
    if output.suffix.lower() != ".epub":
        raise ValueError("The output needs an .epub extension.")

    root = spec_path.resolve().parent
    files = []
    paths = set()
    toc = []
    spine = []
    section_paths = set()

    def register(name, media):
        name = required_text(name, "file")
        if any(not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", part) or part.endswith(".")
               for part in name.split("/")):
            raise ValueError(f"Use portable, relative archive paths with forward slashes: {name}")
        path = (root / name).resolve(strict=True)
        if not path.is_relative_to(root) or not path.is_file():
            raise ValueError(f"File must be inside the manifest directory: {name}")
        if name.casefold() in paths:
            raise ValueError(f"File listed more than once: {name}")
        paths.add(name.casefold())
        item_id = f"item{len(files) + 1}"
        files.append((item_id, f"content/{name}", media, path))
        return item_id, name, path

    for section in sections:
        if not isinstance(section, dict):
            raise ValueError("Each section needs a title and file.")
        label = escape(required_text(section.get("title"), "section title"))
        item_id, name, path = register(section.get("file"), "application/xhtml+xml")
        if path.suffix.lower() != ".xhtml":
            raise ValueError(f"Expected an .xhtml file: {name}")
        document = ElementTree.fromstring(path.read_text(encoding="utf-8-sig"))
        if document.tag != f"{{{XHTML}}}html" or document.find(f"{{{XHTML}}}body") is None:
            raise ValueError(f"Expected a full XHTML document with a body: {name}")
        section_paths.add(name)
        toc.append(f'<li><a href="content/{name}">{label}</a></li>')
        spine.append(f'<itemref idref="{item_id}"/>')

    for name in images:
        name = required_text(name, "image")
        media = IMAGES.get(Path(name).suffix.lower())
        if not media:
            raise ValueError(f"Expected a supported raster image: {name}")
        register(name, media)

    start = spec.get("start")
    landmarks = ""
    if start is not None:
        start = required_text(start, "start")
        if start not in section_paths:
            raise ValueError("start must exactly match one sections file.")
        landmarks = (f'<nav epub:type="landmarks" hidden="hidden"><ol><li>'
                     f'<a epub:type="bodymatter" href="content/{start}">Start of text</a>'
                     '</li></ol></nav>')

    manifest = "\n".join(f'<item id="{item}" href="{name}" media-type="{media}"/>'
                         for item, name, media, _ in files)
    creator = f"<dc:creator>{author}</dc:creator>" if author else ""
    modified = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    package = f'''<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book-id">urn:uuid:{uuid4()}</dc:identifier>
<dc:title>{title}</dc:title>{creator}<dc:language>{language}</dc:language>
<meta property="dcterms:modified">{modified}</meta>
</metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
{manifest}</manifest>
<spine>{''.join(spine)}</spine>
</package>'''
    navigation = f'''<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="{XHTML}" xmlns:epub="{EPUB}" lang="{language}" xml:lang="{language}">
<head><title>{title}</title></head>
<body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>{''.join(toc)}</ol></nav>
{landmarks}</body></html>'''
    container = '''<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="EPUB/book.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>'''
    stream = output.open("xb")
    try:
        with stream, ZipFile(stream, "w", compression=ZIP_DEFLATED) as archive:
            archive.writestr("mimetype", "application/epub+zip", compress_type=ZIP_STORED)
            archive.writestr("META-INF/container.xml", container)
            archive.writestr("EPUB/book.opf", package)
            archive.writestr("EPUB/nav.xhtml", navigation)
            for _, name, _, path in files:
                archive.write(path, f"EPUB/{name}")
    except Exception:
        output.unlink()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    options = parser.parse_args()
    try:
        pack(options.manifest, options.output)
    except (OSError, ValueError, ElementTree.ParseError) as error:
        parser.exit(1, f"Could not pack EPUB. {error}\n")
