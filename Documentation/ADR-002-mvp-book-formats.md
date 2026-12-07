# ADR 002 Book formats for the MVP

**Status** Accepted  
**Date** 2026-12-03

## Context

The reader lets users browse the original book, jump to a chapter, and start RSVP from a paragraph or sentence selected in context. Import therefore depends on being able to recover the book’s section structure, text, and reading order.

## Decision

Use reflowable EPUB 3 as the primary book format and accept PDFs that support the same navigation and text selection workflow. Require usable section destinations and readable text in recoverable order at import. Defer TXT import for the MVP.

## Consequences

Readers get the same route from chapter navigation to RSVP in either supported format. For PDF, the importer must verify navigation and text independently. A PDF can display correctly while lacking usable chapter destinations or an extractable reading order. Import failures should explain which capability is missing.

## Alternatives considered

- **Accept PDFs for page viewing and make chapter navigation optional.** This would admit more files and require an additional workflow for books with limited navigation.
- **Include TXT with inferred chapters.** This would support plain-text reading, with chapter detection dependent on how each author formats headings. TXT carries no standard chapter structure or cover representation.

## When to revisit

Revisit this decision if the product adds a page-based PDF mode or plain-text reading as a separate workflow.

## MVP requirements

### File acceptance

Every imported book must be readable by the app and provide accessible text for the material intended for playback. The app must be able to recover the reading order and map text selections back to the displayed book. Covers and illustrations may be images.

| Format | Required file properties |
| --- | --- |
| **EPUB 3** | A readable EPUB package with a spine that orders the content documents, a usable table of contents that links to the chapters or sections, and extractable text in the reflowable reading content. [W3C EPUB specification](https://www.w3.org/TR/epub-33/) |
| **PDF** | Renderable pages, chapter or section destinations recoverable from bookmarks or tagged headings, and extractable text in recoverable reading order. A scanned PDF can qualify if it already supplies a usable text layer and meets the same navigation requirements. [PDF bookmarks](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF2) · [PDF reading order](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF3) |

If a file cannot support the required chapter navigation or text selection, decline the import and identify the missing capability. For example, a PDF can contain selectable text and still lack the structure needed for chapter navigation.

### Reader behavior

1. **View the book.** Show front matter where available. Reflow EPUB and PDF text to fit the screen. Display PDF text in one continuous scroll in logical reading order and retain page numbers for navigation.
2. **Jump to the main text or a section.** Offer a section list with working chapter or section destinations. Use a source marker for **Start of text** when available, such as an EPUB `bodymatter` landmark or a PDF chapter destination that identifies the main text. If the start is ambiguous, let the user choose a destination from the section list. [EPUB navigation landmarks](https://www.w3.org/TR/epub-33/#sec-nav-landmarks)
3. **Choose a paragraph or sentence.** Let the user select a paragraph or a specific sentence in the book view. Treat line wraps and inline styling as part of the same sentence when the source text continues through them.
4. **Start RSVP at the selection.** Begin at the first playable word of the selected paragraph or sentence. Keep the book pane visible during playback and let the reader follow or jump back to the current reading position.

### Acceptance scenarios

| Given | When | Then |
| --- | --- | --- |
| An EPUB with a cover, credits, a main-text landmark, and chapter links | The user opens the book and chooses **Start of text** | The front matter is available in the book view, and the reader jumps to the main text. |
| A chapter contains a sentence that spans styled text or a line wrap | The user selects the sentence and starts RSVP | Playback starts at the first word of the complete selected sentence. The book pane stays visible and can show the current reading position in context. |
| A PDF has usable chapter bookmarks and selectable text in the correct column order | The user opens a chapter and chooses a paragraph | The correct PDF page is visible, and RSVP begins at the paragraph’s first word in reading order. |
| A PDF has selectable text but no usable chapter bookmarks or tagged headings | The user imports the PDF | The app declines the import and explains that usable chapter navigation is missing. |
| A scanned PDF has chapter bookmarks and its reading pages consist entirely of page images | The user imports the PDF | The app declines the import and explains that the reading text needs an extractable text layer. |

## Related project notes

[RSVP and ORP implementation guide](RSVP-ORP.md) · [ADR 001 Web MVP and Android delivery](ADR-001-web-mvp-and-android.md)
