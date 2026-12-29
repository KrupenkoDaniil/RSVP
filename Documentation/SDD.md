# RSVP reader software design

**Status** Accepted for the web MVP

## Architecture

The browser imports and displays EPUB and PDF, maps text selections, and plays RSVP. A Django modular monolith owns identity, private book access, preferences, and saved progress. PostgreSQL holds metadata and reader state. Private object storage holds the original files. [ADR 003 Backend for accounts and private books](ADR-003-backend-for-accounts-and-private-books.md)

```mermaid
flowchart LR
  Reader["Reader [Person]"] -->|Opens books and controls playback| Web
  subgraph RSVP["RSVP reader [Software system]"]
    Web["Web reader [Container]<br/>React and TypeScript"]
    API["Backend [Container]<br/>Django and Django REST Framework"]
    Database[("Reader state and metadata [Container]<br/>PostgreSQL")]
    Files[("Private book files [Container]<br/>S3-compatible storage")]
    Web -->|Same-origin HTTPS API| API
    API -->|Queries and updates| Database
    API -->|Authorizes transfers and verifies uploads| Files
    Web -->|Transfers files using signed URLs| Files
  end
  API -->|Delivers sign-in codes| Email["Email delivery [External system]"]
```

## Modules and dependency rules

| Module | Responsibility |
| --- | --- |
| Import adapters | Open EPUB and PDF, validate the format rules in ADR 002, and expose ordered text, navigation, and locations in the rendered source. |
| Book view and selection | Render the book alongside RSVP, navigate sections, and convert a paragraph or sentence selection into a reading position. |
| Playback engine | Segment text, choose ORP, plan timing, and schedule words. Accept a clock for deterministic tests. |
| Reader session | Start playback from a selected position, return to the current word in the book, and coordinate preferences and progress with the API. |
| Accounts | Sign readers in with email codes and establish authenticated sessions. |
| Library | Manage account-owned book records, issue signed transfers, and confirm completed uploads. |
| Reading state | Validate and save preferences and per-book progress, including revision checks. |

Keep the playback engine independent of React, document libraries, and HTTP. Use EPUB and PDF adapters at the document boundary. Prepare text a section or page range at a time and keep per-word updates within the playback display. Treat imported content as untrusted. Keep EPUB scripting and remote resource loading blocked.

## Reader workspace

The workspace shows the RSVP word and the book at the same time. Store the reader’s stacked or side-by-side preference with existing settings. Reflow the same panes on layout changes so the book, selection, and playback session survive the switch. On narrow screens, temporarily stack the panes. The book pane follows the active passage by default and offers a jump to the current word when the reader browses independently.

Use dark surfaces, white reading text, and a red ORP letter. Center the playback group and keep pace in a separate WPM dropdown. Word and sentence steps use the same reading-position model. Place the book tools in a single vertical rail beside the text. Put Follow text, Selection type, and the keyboard shortcut guide in Reader settings. Use icon controls with accessible names and tooltips for the rail and selection actions.

The [stacked prototype](ui-prototypes/stacked.html) and [side-by-side prototype](ui-prototypes/side-by-side.html) demonstrate the shared controls using a sample book. The prototypes also explore local highlights and notes.

## Document model and reading positions

### Planned unified format

The [file format draft](FILE-FORMATS.md) defines the reading copy archive and the private reading data snapshot. Use the same [example files](examples/harbor/) to check both clients and the server.

The original file identifies the edition. Record the identity of the specific reading copy for each saved position and annotation range in `reading-data.json`. Reconverting the same source can shift block numbers or offsets. A bookmark may point to the corrected copy while an unresolved note still refers to the previous one. Keep both references valid independently and [resolve uncertain matches](ADR-004-reading-copies-and-annotations.md#loading-and-reconversion) before releasing the earlier copy.

Keep footnote references in the selectable text with a link to their target and exclude their markers from continuous playback. Display a tapped footnote in place. For separate caption, footnote and table playback, retain the main bookmark and stop at the selected end. Preserve row and cell boundaries for quotation display and traverse unambiguous grids in row order.

Keep the formula’s location and formatting in the reading copy. Decide whether inline math fits a single frame using the current display and word size. Present a fitting expression as one playback item. Render oversized inline expressions and standalone equations only in the book pane. These elements participate in reading order even when continuous playback skips them.

**Pause at formulas** defaults to off. When enabled, continuous playback pauses once at the first book-pane-only formula in a consecutive group and displays **Paused at formula**. If **Follow text** is on, bring the first equation into view. Otherwise leave the viewport where it is and make **Jump to current word** target the equation. On reopen, restore that pause. **Play** skips the remaining equations in the group and continues from the next playable word or finishes the book if none remains. Manual word and sentence stepping bypasses formula pauses. Labels inside a diagram belong to the diagram and never create playback stops.

Assign each selectable text block a number in one book-wide sequence. Include headings, paragraphs, list items, captions, footnotes and selectable table text. Keep a paragraph together when it spans printed pages. Chapter navigation points to the first block in the chapter. Index optional source page references by their starting positions, including those inside a paragraph. Screen layout and compressed group boundaries leave these positions intact.

Within a reading copy, a text position is a block number and a zero-based UTF-16 offset into the block’s logical text. Save the current word’s start as the automatic bookmark during ordinary playback. A formula pause records the specific formula so the reader can restore it even on a wider screen. Compute word indices for playback when needed.

Store inline formatting as ranges over the block text. Preserve reliably identified italics, bold, superscripts, subscripts, links and code. Copy the formatting that intersects the selected passage into the quotation, clipping it at the selection edges and adjusting offsets to the saved text. Both clients can render an expanded quotation directly from the reading data file.

In `reading-data.json`, each highlight or note has independent start and end positions and the complete selected text. Include the start and exclude the end. For example, offsets 4 and 9 select `train` in `The train arrived.`. An end offset can equal the block’s text length. Validate both endpoints at grapheme boundaries so a selection cannot split an emoji or separate a combining mark from its letter.

For a selection spanning paragraphs, take the suffix of the first paragraph, each complete intervening paragraph and the prefix of the last. Join them with `\n\n`. Screen wraps and printed page breaks within a paragraph add no separator. Omit illustrations and diagrams and retain any selected caption text. Preserve selected equations at their positions in the quotation. For an image-based equation, include its image in `reading-data.json` so the expanded quotation works with the chapter unavailable. Labels embedded in diagrams stay with the diagram.

Only an exact match of both endpoints identifies the same selection for a reader within a reading copy. Preserve distinct IDs for overlapping selections. See [ADR 004](ADR-004-reading-copies-and-annotations.md#reading-order-and-playback).

Draw longer annotations first and shorter ones last. For equal lengths, draw the later start first so the earlier start sits on top. Compare entire selections across blocks even when only part of the text is visible. Annotation type and edit time have no effect on layering. During sync, if devices independently create a note and a highlight at identical endpoints, preserve the note.

Follow links before checking for an annotation. Otherwise, select the top annotation at the tapped text position and retain that position for **Play from here**. Resolve the sentence or paragraph around the tap using the reader’s selection setting. Keep every annotation independently accessible in **Highlights and notes**, including fully covered ranges and ranges consisting entirely of link text.

### Current source adapters

Each adapter maps logical reading text to the displayed source. Use that mapping to start RSVP at the selected text and return from the current RSVP word to the book. A saved position must resolve when the book reopens on another device.

Save a shared reading position with the file’s SHA-256 hash, an EPUB spine item or PDF page, a UTF-16 offset into normalized logical text, and the mapping version. Keep format-specific anchors such as EPUB CFIs and PDF text-layer anchors inside their adapters. Each adapter translates between those anchors and the shared position.

For PDF, resolve section destinations from bookmarks or tagged headings. Check logical text order independently from navigation. Reflow the extracted text with the book pane’s typography and render only the pages near the viewport. Crop raster images and vector diagrams from those pages and place them near their text in the book pane. Each figure opens in an enlarged preview. RSVP skips figures and text explicitly marked as part of a figure. Retain original page numbers and text offsets for navigation, progress, and playback.

## Server data and API

| Data | Contract |
| --- | --- |
| Account | Use django-allauth Headless for email verification, password sign-in and reset, and one-time email sign-in. The owner-scoped profile stores the display name and a normalized JPEG. |
| Book | Store owner, title, format, SHA-256, object key, and upload status in PostgreSQL. The library API lists available books, renames and deletes owned books, starts and confirms uploads, and issues short-lived download URLs after checking ownership. Verify the object and checksum before marking the upload available. Prevent overwrites at the storage layer so saved positions continue to refer to the same bytes. |
| Preferences and progress | The settings API saves preferences per account. The progress API saves a reading position, completion state, and revision per account and book. An update compares the expected revision and increments it atomically. A stale request receives a conflict with the current saved position. |

Keep the open book’s bytes available to the active browser session. Save progress periodically and on playback transitions. Store each pending position with its base revision, account and book ID until acknowledged or resolved. Retry on reconnect and restore pending saves when the same account loads its library after a restart. If local storage is unavailable, retries last for the current session. A conflicting revision pauses retries until the reader chooses between positions.

The [device library](../rsvp-reader/web/src/books/library.ts) stores imported and downloaded files separately for guests and each account. A signed-in session can reopen a device copy during an outage. A book held only on the server still needs a download. At startup the client checks the session online. If that check fails, it displays the guest library. Local highlights and notes belong to the same reader and book on this device.

### Planned account sync

Separate [Android offline access](PRD.md#android-account-access) from permission to call the server. Across restarts, the active account can reopen verified downloads and completed local imports awaiting upload, regardless of the phone’s screen-lock setting. On reconnect, check the session before replaying edits. An explicit authentication rejection locks local access until the owner signs in again. A network failure leaves offline access intact. Account switching locks the previous library.

Explicit sign-out takes effect locally immediately. Clear device copies and synced data. Retain the owning account’s pending edits and complete imports awaiting upload. If offline, remember the sign-out across restarts and end the previous server session on reconnect. Scope this request to the previous session so a delayed retry cannot sign out a new session. Require a fresh sign-in by the owner before restoring pending work.

Check for [account book deletions](ADR-004-reading-copies-and-annotations.md#deleting-a-book-from-the-account) before retrying queued changes for a book. A confirmed deletion supersedes pending writes for that library entry on every device. Discard those writes and local copies silently. A failed connection or expired session cannot establish deletion.

Keep each successful signed-in conversion available locally until the server verifies its upload. For [Android downloads](ADR-004-reading-copies-and-annotations.md#automatic-sync-for-android-downloads), sync reading data in both directions independently of book transfers. Persist each edit locally before sending it. Merge incoming records with pending changes for the same owner. Verify each reusable asset or block group against the current manifest and verify the assembled reading copy before switching to it.

Under [ADR 004](ADR-004-reading-copies-and-annotations.md#files-and-ownership), the server stores the reading copy privately and maintains a separate `reading-data.json` for each account and book. Online clients request reading data from the server. Android makes the local file accessible offline only alongside a verified, complete book download for the same account. Removing that download clears both local files.

Sync signed-in edits automatically. Keep each pending edit until the server acknowledges it, the owning account deletes the book, or the reader explicitly [discards it when removing an Android download](ADR-004-reading-copies-and-annotations.md#removing-an-android-download). Clear queued writes for that account and book together with both local files. Resolve concurrent edits to a single note by keeping only its newest version. Guest sessions use temporary storage isolated by tab and never enter the account sync queue. A failed session check cannot turn pending account writes into guest data.

## Web deployment

Use one public HTTPS origin. Serve the Vite web app at `/` and route `/api/` to Django. Authenticate browser requests with a secure session cookie and CSRF protection. Use Vite’s API proxy during local development to preserve the same route layout.

The browser transfers book files directly to private object storage using signed URLs. Limit the bucket’s browser CORS policy to the app origins and transfer operations it needs. The packaged client uses the same API with an allauth app session and an explicit HTTPS server origin. Its token stays in memory. Django checks the client’s expected account against the authenticated user for private data writes. Development defaults to username and password signup. Release builds of the server retain verified email.

## Technology stack

| Area | Choice |
| --- | --- |
| Client | React, TypeScript, CSS, Vite, and npm. Use the browser Selection API, `Intl.Segmenter`, Web Crypto, and `requestAnimationFrame` for reader operations. |
| EPUB and PDF | EPUB.js for EPUB navigation and rendering. PDF.js for PDF text extraction, outlines, and structure. |
| API and data | Python 3.13, Django 5.2 LTS, Django REST Framework, Django ORM and migrations, PostgreSQL, and Boto3 for signed S3 transfers. |
| Sign-in | django-allauth Headless with email codes and a transactional email provider. |
| Testing | Vitest for the engine and positions. Django and DRF tests for account isolation, upload completion, and progress conflicts. Playwright for browser workflows, with release checks in desktop Chrome and Firefox and on an Android phone running Chrome. |
| Delivery | Vite static output and Django on Gunicorn behind one HTTPS routing endpoint, managed PostgreSQL, and private S3-compatible storage. |
| Future Android | Package the web client with Capacitor and reuse the server API. |
