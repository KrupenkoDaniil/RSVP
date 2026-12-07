---
name: rsvp-prepare-book
description: Diagnose, repair, convert, and verify EPUB and PDF books for RSVP Reader. Use for a rejected import, EPUB 2 or fixed-layout EPUB, a scanned PDF, missing chapter navigation, or scrambled reading order when the requested output should open and play in this project.
---

# Prepare a book for RSVP Reader

Read the project’s `ADR-002-mvp-book-formats.md` and `rsvp-reader/web/src/books/{open,epub,pdf}.ts` if the import contract has changed. Start with the actual file and preserve it. Keep the book and temporary material local. Process only files the user has authorized you to open and use an authorized readable copy for encrypted or restricted material.

1. Check the input with the browser importer. If it opens and the reading checks below pass, retain the original bytes unless the user requests a different format. Identify the actual file type if its extension or signature looks wrong. For files over the 100 MiB limit, try reducing image size without compromising legibility. Use a readable source copy when the package is corrupt and essential content cannot be recovered.
2. Repair the smallest missing property. Use [the EPUB workflow](references/epub.md) for package, spine, navigation and reflow, or [the PDF workflow](references/pdf.md) for outlines, text extraction, OCR and reading order. Prefer a same-format repair where it preserves the book. For PDF with complex or unreliable order, use a reviewed reflowable EPUB 3 when the output format is open. If PDF output is required, repair the tags or export a properly tagged PDF from an existing or reconstructed editable document, then recheck it.
3. Write the result to a new *.rsvp.epub* or *.rsvp.pdf* path, or the path the user specified. Keep meaningful headings, illustrations, captions, footnotes, chapter order, language, title and author wherever the source supports them. Check the source to resolve ambiguity and report any material that remains unreadable or could not be carried over. Revised bytes have a different SHA-256 and open as a separate book in RSVP Reader.
4. Verify before delivery. Report the artifact, format, what you repaired, how you verified it, and any unresolved loss or ambiguity. A conversion is complete when the delivered file passes the actual importer and the reading checks. If a check is blocked, report the exact missing tool, source, or evidence.

## Check the actual importer

From the project root, use the application’s installed web dependencies and Playwright Chromium.

```sh
node .agents/skills/rsvp-prepare-book/scripts/check_import.mjs "/path/to/book.epub"
```

If needed, run `npm ci` and `npx playwright install chromium` from `rsvp-reader/web/`. This helper starts a loopback Vite server, runs `openBook` in Chromium and closes both when done. It requires no Django, sign-in or storage. Exit 0 means the import passed. Exit 1 reports the reader’s rejection. Exit 2 reports a validation setup or execution error. The JSON includes chapter labels, zero-based page/spine indexes and UTF-16 destination offsets. Use `--samples` before the file path only when you need to review body excerpts locally. If you cannot run the helper, use **Open book** in the local reader while signed out.

After import, verify that the Contents entries land at the intended passages across the book. Where the source identifies the start of text, try that shortcut too. Compare the text to the source at the start, middle, end and any uncertain pages, especially OCR text, columns, page boundaries, footnotes, and Russian characters. Check every text-bearing page or section for missing content when rebuilding or OCRing. Verify while signed out that selecting a sentence or paragraph cues the correct word and that playback crosses the affected boundary. An accepted import confirms the parser’s checks. The source comparison confirms coverage and reading order. Keep new files local unless the user asks to add them to a shared fixture set or sync them to a library.
