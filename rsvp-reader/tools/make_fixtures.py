"""Generate the redistributable reading fixtures using the standard library."""
from pathlib import Path
import json
import re
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

ROOT = Path(__file__).resolve().parents[1]
TEST = ROOT / "web/e2e/fixtures"
SAMPLE = ROOT / "web/public/books"
PROTOTYPE = ROOT.parent / "ui-prototypes/reader.js"


def epub(path, title, author, language, chapters):
    def xhtml(title, markup):
        return f'''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="{language}">
<head><title>{escape(title)}</title></head><body>{markup}</body></html>'''

    nav = ''.join(f'<li><a href="sections/c{i}.xhtml#heading">{escape(name)}</a></li>'
                  for i, (name, _) in enumerate(chapters))
    items = ''.join(f'<item id="c{i}" href="sections/c{i}.xhtml" media-type="application/xhtml+xml"/>'
                    for i in range(len(chapters)))
    spine = ''.join(f'<itemref idref="c{i}"/>' for i in range(len(chapters)))
    with ZipFile(path, "w", ZIP_DEFLATED) as archive:
        archive.writestr("mimetype", "application/epub+zip", compress_type=ZIP_STORED)
        archive.writestr("META-INF/container.xml", '''<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>''')
        archive.writestr("EPUB/package.opf", f'''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book">urn:rsvp:{language}:reading-fixture</dc:identifier>
<dc:title>{escape(title)}</dc:title><dc:creator>{escape(author)}</dc:creator><dc:language>{language}</dc:language>
<meta property="dcterms:modified">2026-12-05T00:00:00Z</meta>
</metadata><manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
{items}</manifest><spine>{spine}</spine></package>''')
        archive.writestr("EPUB/nav.xhtml", xhtml(title, f'''
<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>{nav}</ol></nav>
<nav epub:type="landmarks" id="landmarks"><h2>Landmarks</h2><ol>
<li><a epub:type="bodymatter" href="sections/c1.xhtml#heading">Start of text</a></li>
</ol></nav>'''))
        for index, (name, body) in enumerate(chapters):
            archive.writestr(f"EPUB/sections/c{index}.xhtml",
                             xhtml(name, f'<section><h1 id="heading">{escape(name)}</h1>{body}</section>'))


def sample():
    script = PROTOTYPE.read_text(encoding="utf-8")
    chapters = [
        ("The Measure of Light", "<p>A short story about Nora and a day by the harbor.</p><p>RSVP Reader sample book</p>"),
    ]
    for name, content in re.findall(r'title: "([^"]+)",\s*paragraphs: \[(.*?)\]', script, flags=re.S):
        paragraphs = [json.loads(value) for value in re.findall(r'"(?:[^"\\]|\\.)*"', content)]
        body = "".join("<p>" + escape(text).replace("a notebook", "a <em>notebook</em>") + "</p>" for text in paragraphs)
        chapters.append((name, body))
    assert len(chapters) == 4
    epub(SAMPLE / "the-measure-of-light.epub", "The Measure of Light", "", "en", chapters)


def pdf(path, *, tagged=False, outline=False, scan=False, illustrated=False, diagrams=False):
    catalog = "<< /Type /Catalog /Pages 2 0 R"
    page = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 480] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >>"
    if illustrated:
        page += " /XObject << /Illustration 15 0 R >>"
    page += " >>"
    if outline:
        catalog += " /Outlines 6 0 R"
    if tagged:
        catalog += " /StructTreeRoot 8 0 R /MarkInfo << /Marked true >> /Lang (en)"
        page += " /StructParents 0 /Tabs /S"
    objects = {
        1: catalog + " >>",
        2: "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        3: page + " >>",
        5: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        14: "<< /Title (Harbor Field Notes) /Author (RSVP test fixture) >>",
    }

    def line(x, y, words, size=12):
        return f"BT /F1 {size} Tf 1 0 0 1 {x} {y} Tm ({words}) Tj ET\n"

    if scan:
        stream = "q 420 0 0 350 96 44 cm BI /W 2 /H 2 /CS /G /BPC 8 /F /AHx ID FFFFFFFF> EI Q\n"
    elif tagged:
        # Paint the right column first. The tag tree declares the left column first.
        stream = "/P <</MCID 2>> BDC\n" + line(330, 407, "Right column opens here.") + "EMC\n"
        stream += "/H1 <</MCID 0>> BDC\n" + line(55, 435, "Chapter 1", 20) + "EMC\n"
        stream += "/P <</MCID 1>> BDC\n" + line(55, 407, "Left column ends with harbor.") + "EMC\n"
    elif illustrated:
        pixels = "FF3500" * 4 + ">"
        objects[15] = ("<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB "
                       f"/BitsPerComponent 8 /Filter /ASCIIHexDecode /Length {len(pixels)} >>\nstream\n{pixels}\nendstream")
        stream = line(55, 435, "Before the image.")
        stream += "q 120 0 0 72 55 310 cm /Illustration Do Q\n"
        stream += line(55, 270, "After the image.")
    elif diagrams:
        stream = "q 1 g 0 0 612 480 re f Q\n"
        stream += line(55, 435, "Before the diagrams.")
        stream += "/Figure BMC\n"
        stream += "q 0 0.3 0.9 rg 60 336 32 38 re f 97 336 32 59 re f 55 328 m 138 328 l S Q\n"
        stream += line(62, 310, "Diagram label.")
        stream += "EMC\n"
        stream += line(55, 275, "Between the diagrams.")
        stream += "q 0.1 0.7 0.2 rg 60 142 25 42 re f 94 142 25 55 re f 55 136 m 133 136 l S Q\n"
        stream += line(55, 85, "After the diagrams.")
        stream += "q 55 57 m 500 57 l S Q\n"
    else:
        stream = line(55, 435, "This page contains selectable words.")
    objects[4] = f"<< /Length {len(stream)} >>\nstream\n{stream}endstream"

    if outline:
        objects[6] = "<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>"
        objects[7] = "<< /Title (Chapter 1) /Parent 6 0 R /Dest [3 0 R /Fit] >>"
    if tagged:
        objects.update({
            8: "<< /Type /StructTreeRoot /K [9 0 R] /ParentTree 13 0 R /ParentTreeNextKey 1 >>",
            9: "<< /Type /StructElem /S /Document /P 8 0 R /K [10 0 R 11 0 R 12 0 R] >>",
            10: "<< /Type /StructElem /S /H1 /P 9 0 R /Pg 3 0 R /K 0 >>",
            11: "<< /Type /StructElem /S /P /P 9 0 R /Pg 3 0 R /K 1 >>",
            12: "<< /Type /StructElem /S /P /P 9 0 R /Pg 3 0 R /K 2 >>",
            13: "<< /Nums [0 [10 0 R 11 0 R 12 0 R]] >>",
        })

    write_pdf(path, objects)


def write_pdf(path, objects):
    out = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
    size = max(objects) + 1
    offsets = [0] * size
    for number, body in sorted(objects.items()):
        offsets[number] = len(out)
        out.extend(f"{number} 0 obj\n{body}\nendobj\n".encode("ascii"))
    xref = len(out)
    out.extend(f"xref\n0 {size}\n0000000000 65535 f \n".encode("ascii"))
    for offset in offsets[1:]:
        out.extend((f"{offset:010} 00000 n \n" if offset else "0000000000 00000 f \n").encode("ascii"))
    out.extend(f"trailer\n<< /Size {size} /Root 1 0 R /Info 14 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii"))
    path.write_bytes(out)


def long_pdf(path):
    pages = range(1, 49)
    objects = {
        1: "<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R >>",
        2: f"<< /Type /Pages /Count {len(pages)} /Kids [{' '.join(f'{20 + page * 2} 0 R' for page in pages)}] >>",
        5: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        6: "<< /Type /Outlines /First 7 0 R /Last 8 0 R /Count 2 >>",
        7: "<< /Title (Chapter 1) /Parent 6 0 R /Next 8 0 R /Dest [22 0 R /Fit] >>",
        8: "<< /Title (Chapter 2) /Parent 6 0 R /Prev 7 0 R /Dest [100 0 R /Fit] >>",
        14: "<< /Title (A Long Walk) >>",
    }
    for page in pages:
        number = 20 + page * 2
        paragraphs = [f"Entry {page} opens with a view of the harbor. It was a quiet morning."]
        paragraphs.extend(["The cliffs fell away to the water. Each step brought the old lighthouse a little closer."] * 3)
        paragraphs.append(f"Last line on page {page}.")
        stream = "".join(f"BT /F1 12 Tf 1 0 0 1 48 {642 - index * 42} Tm ({text}) Tj ET\n"
                         for index, text in enumerate(paragraphs))
        objects[number] = (f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 680] "
                           f"/Contents {number + 1} 0 R /Resources << /Font << /F1 5 0 R >> >> >>")
        objects[number + 1] = f"<< /Length {len(stream)} >>\nstream\n{stream}endstream"
    write_pdf(path, objects)


if __name__ == "__main__":
    TEST.mkdir(parents=True, exist_ok=True)
    SAMPLE.mkdir(parents=True, exist_ok=True)
    sample()
    epub(TEST / "russian.epub", "Записки у моря", "Учебный пример", "ru", [
        ("Титульная страница", "<p>Учебный текст для проверки чтения.</p>"),
        ("Глава 1", "<p>На <em>берегу</em> сгущались сумерки. Тогда на маяке зажёгся свет.</p>"
         "<p>Ещё одна строка. Чуть позже лодка ушла из гавани.</p>"
         '<img src="https://example.invalid/cover.jpg" alt="External illustration"/>'
         '<script src="https://example.invalid/epub.js"></script><script>document.body.dataset.injected = "yes";</script>'),
    ])
    pdf(TEST / "tagged-columns.pdf", tagged=True)
    pdf(TEST / "selectable-no-navigation.pdf")
    pdf(TEST / "image-only.pdf", scan=True, outline=True)
    pdf(TEST / "untagged-bookmark.pdf", outline=True)
    pdf(TEST / "illustrated.pdf", outline=True, illustrated=True)
    pdf(TEST / "diagrams.pdf", outline=True, diagrams=True)
    long_pdf(TEST / "long-scroll.pdf")
