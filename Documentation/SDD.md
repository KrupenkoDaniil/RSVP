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
