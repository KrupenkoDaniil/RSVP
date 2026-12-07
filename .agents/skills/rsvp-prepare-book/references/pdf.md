# PDF repair and conversion

Diagnose three independent capabilities in the importer: usable text, reading order, and navigation. A visible table of contents, page numbering, an image of a paragraph, or a searchable title page supplies limited evidence about the actual reading pages.

## Preserve PDF when possible

- **Text and order work, navigation is missing.** Add an internal outline using the source TOC or actual section headings. Map printed page labels to physical PDF pages, including front matter, and check every target. Preserve the pages, existing metadata and any valid outlines. Fix broken entries that target non-playable reading pages. With local `pypdf`, a navigation-only repair can use `PdfWriter(clone_from=source)` and `writer.add_outline_item(title, page_number=physical_page - 1)` for verified one-based page numbers. Use `parent=` for nesting or an explicit fit coordinate when a heading starts within a page. Write to a new path. Inspect protected or signed documents before rewriting and use an authorized readable copy. [pypdf writer documentation](https://pypdf.readthedocs.io/en/stable/modules/PdfWriter.html#pypdf.PdfWriter.add_outline_item).
- **Scan or mixed scan.** Apply OCR on reading pages with missing text. Match OCR languages to the book and check that language packs are installed. For example, use the following for mixed English and Russian pages with a good existing text layer where present. A page containing only a digital header can be skipped in this mode. Check for partial pages and choose targeted processing or reconstruct them if needed. Keep physical page order and compare outlines after OCR. Choose deskewing or rotation only where they improve the result. [OCRmyPDF cookbook](https://ocrmypdf.readthedocs.io/en/stable/cookbook.html) · [Installation, including WSL](https://ocrmypdf.readthedocs.io/en/stable/installation.html).
- **Text comes out scrambled.** Inspect the page text and regions with a PDF viewer or a local tool such as Poppler or PyMuPDF. A PDF’s content stream order can differ from the order a person sees. The app prefers a usable tag tree covering the non-artifact text. Its untagged fallback checks the order of the existing text stream with geometric constraints. It does not reconstruct arbitrary layouts. For PDF output, re-export from an editable source with real reading order, text and navigation, or repair the PDF's tags using an appropriate editor. Check the whole reading order after export. OCR alone never guarantees column order.

```sh
ocrmypdf --mode skip --output-type pdf --optimize 0 -l eng+rus "source.pdf" "book.ocr.pdf"
```

The importer accepts bookmarks or tagged `H`/`H1`–`H6` headings, checking navigation separately from order. Use real section titles and playable targets. Leave intentionally non-text pages as front matter or illustrations and review them against the source. The app offers **Start of text** for recognized Chapter 1 labels in English or Russian. Keep original labels where possible. Contents remains available when there is no unambiguous start marker.

## Reflow when PDF order cannot be made reliable

1. Prefer text from the original editable source, then from extraction, then from local OCR where needed. For complex pages, extract or OCR separate regions in verified reading order rather than concatenating whole-page lines. Use the visual source to check every affected page.
2. Reconstruct paragraphs and headings. Check columns, repeated headers/footers, line-break hyphens, character encoding, captions, equations, tables and footnotes. Preserve meaningful illustrations with their captions. Keep printed page references when they matter. Document any loss or uncertainty and leave illegible material identified rather than supplying guessed text.
3. Use [the EPUB workflow](epub.md) for the reflowable EPUB 3 output. Check passage selection and playback where columns and pages originally changed. A PDF viewer’s success and PDF/A export by themselves cannot validate RSVP.
