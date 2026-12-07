# EPUB repair and reconstruction

## Choose an approach

- EPUB 3 with good text but a broken TOC or spine. Locate the OPF through `META-INF/container.xml`. Preserve the source package and files where possible. Repair OPF manifest and spine IDs, the order of reading items, and the EPUB 3 navigation document. An NCX can supply chapter labels and destinations during repair, but the output needs a manifest item with `properties="nav"` and an XHTML `nav epub:type="toc"`.
- EPUB 2 or otherwise usable reflowable content. Try a local Calibre conversion on a new path, then inspect the resulting spine and TOC. The EPUB 3 switch is insufficient if the exporter retains fixed positioning, misplaced headings or incorrect chapter targets.
- Fixed-layout or image-only EPUB. Recover the text from the source XHTML where it is meaningful. For image-only pages, apply local OCR with the correct language, checking page regions in source reading order. Rebuild the reading content as semantic XHTML with paragraphs, chapter headings and in-archive image assets. Changing rendition metadata by itself leaves a positioned or image-only reading document.
- PDF to EPUB. Use the PDF workflow to recover and check content and order before creating EPUB. Favor an editable source if available. Keep a page-to-section map until the output has been checked.

```sh
ebook-convert "source.epub" "book.rsvp.epub" --epub-version 3
```

## RSVP-specific requirements

- Use an OPF version beginning with `3.`, a reflowable package and readable XML/XHTML for every spine document the importer visits. Declare the real `dc:title`, `dc:creator` and `dc:language`. EPUB 3 packaging also needs a unique identifier and modification time.
- Use ordered XHTML spine entries and ensure there is playable text in the linear spine. Create labeled TOC entries from real section headings. Each path must resolve relative to the navigation document to a spine item. If it has a fragment, verify the exact `id` survives sanitization and points at the first relevant text. If the source unambiguously identifies the start of text, add an `epub:type="bodymatter"` landmark. Image covers and front matter can precede it.
- Use headings, paragraphs, lists, tables and inline emphasis to express structure. RSVP discards publisher styles, external resource links and executable content. For important illustrations use archive-relative `img` with alt text and PNG, JPEG, GIF, WebP, or AVIF files. Verify which tags, attributes and images the current adapter renders before relying on them. Never execute scripts from the source.
- When repackaging, put the uncompressed `mimetype` entry first, with bytes `application/epub+zip`, then the container XML, OPF, manifest items, and navigation document. Keep archive paths internal and unique. When unpacking a source book, inspect entry paths and sizes before extraction and use an isolated folder.

## Pack reviewed XHTML locally

Use [pack_epub.py](../scripts/pack_epub.py) when reconstructing a book from reviewed XHTML and you have no suitable EPUB editor or exporter. It builds a reflowable EPUB 3 with one TOC entry per listed spine file. For richer existing EPUBs, retain their original package structure and nested navigation through an editor. Each input XHTML file must be a complete UTF-8 XHTML document with a body. Use XML escaping and namespace declarations. Copy included raster images into the same work directory or a subdirectory with links relative to the referencing XHTML. The helper does not fetch resources or infer chapters.

Create a UTF-8 JSON manifest in that directory. List all spine files in reading order. Use portable names with ASCII letters, digits, underscores, hyphens and dots, with forward slashes between path components. `start` optionally identifies the XHTML file containing the start of main text. `images` and `author` are optional.

```json
{
  "title": "Example Book",
  "author": "Example Author",
  "language": "en",
  "sections": [
    {"title": "Title page", "file": "title.xhtml"},
    {"title": "Chapter 1", "file": "chapters/first.xhtml"}
  ],
  "start": "chapters/first.xhtml",
  "images": ["images/illustration.png"]
}
```

```sh
python .agents/skills/rsvp-prepare-book/scripts/pack_epub.py "work/book.json" "book.rsvp.epub"
```

Recheck chapter links and internal anchors in the actual app. Run EPUBCheck if available for packaging and standards diagnostics. Compare each repaired section against the source after extraction or OCR. [W3C EPUB 3.3](https://www.w3.org/TR/epub-33/) · [Calibre conversion CLI](https://manual.calibre-ebook.com/generated/en/ebook-convert.html) · [EPUBCheck](https://www.w3.org/publishing/epubcheck/).
