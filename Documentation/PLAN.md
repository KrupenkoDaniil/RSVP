# RSVP reader implementation plan

## Build target

Deliver the web MVP in the existing `rsvp-reader/` directory. Use the [PRD](PRD.md) for release behavior, the [SDD](SDD.md) for the design and stack, and ADRs 001–003 for delivery, format acceptance, and backend decisions. Reuse the [TypeScript playback reference](RSVP-ORP.md) and use the two HTML prototypes as UI references. Highlights and notes are stored per book in the reader’s browser.

Work in milestone order. Run the milestone’s check before marking it complete and record the result with the change. When resuming, inspect the checkout and start at the first milestone without current verification evidence.

The implementation records checks and outstanding release work in [Verification](rsvp-reader/VERIFICATION.md).

## Milestones

### 1. Scaffold the web app and API

- [x] Set up React, TypeScript, and Vite in `rsvp-reader/web/`. Set up Python 3.13, Django 5.2 LTS, Django REST Framework, and PostgreSQL in `rsvp-reader/server/`. Organize the backend into accounts, library, and reading state.
- [x] Configure Vite’s local `/api/` proxy, database migrations, and environment settings. Set up Vitest, Playwright, and Django/DRF tests.
- **Check.** The web app builds, it can reach Django through `/api/`, and migrations apply to a clean PostgreSQL database.

### 2. Build the EPUB reading flow

- [x] Port the playback engine into TypeScript independent of React and HTTP. Cover Unicode segmentation, ORP alignment, and timing with an injected clock. Use the shared position model from the SDD: file SHA-256, spine item or page, UTF-16 text offset, and mapping version.
- [x] Use EPUB.js to render reflowable EPUB 3, show front matter and contents, and jump to the start of text when marked. Keep scripting and remote resource loading blocked. Map rendered paragraph and sentence selections to the exact RSVP word.
- [x] Build the dark dual-pane reader in React from the prototypes. Include stacked and side-by-side layouts, narrow-screen fallback, centered playback controls, word and sentence stepping, WPM presets, word size and alignment, follow text, and jump to the current word.
- **Check.** Open a real EPUB and pick the second occurrence of a repeated sentence. Playback starts in the correct chapter, and switching layouts while playing preserves position. The book view can follow playback or show the current word on demand.

### 3. Prove and implement the PDF adapter

- [x] Use PDF.js to extract text and display it in a continuously scrolling reading pane. Recover chapter destinations from bookmarks or tagged headings and verify logical text order independently. Prove the mapping from rendered selection to the shared reading position on a tagged two-column fixture.
- [x] Route EPUB and PDF through the same navigation, selection, and playback flow. Report the missing capability when an import fails the ADR 002 rules.
- **Check.** A qualifying PDF plays through a column boundary in the correct order. A selectable PDF without usable section navigation and an image-only scan each produce the correct rejection reason.

### 4. Implement accounts and the private library

- [x] Use django-allauth Headless for one-time email codes. Use Django sessions and CSRF protection for the web app. Scope reads, writes, and signed transfer URLs to the owning account.
- [x] Store metadata and upload status in PostgreSQL and file bytes in private S3-compatible storage. Use Boto3 for short-lived signed transfers. Verify the object and checksum before making a book available, and prevent overwrites of finalized objects.
- **Check.** Two accounts can each use their own library. Neither can list the other’s books, obtain its signed links, or update its records. A failed or mismatched upload stays unavailable.

### 5. Persist state across devices and interruptions

- [x] Save reader preferences, including layout, and per-book reading positions. Reopen the stored bytes and resolve the saved position. Apply progress updates only when the expected revision matches and report conflicts with the current server position.
- [x] Keep the active book available during an outage. Retain the latest pending progress for that session and retry on reconnect.
- **Check.** A second signed-in device restores the book, exact position, and settings. Reading continues with the network disconnected. A stale offline retry leaves newer progress from another device intact.

### 6. Verify and release the web MVP

- [ ] Serve the Vite build at `/` and route `/api/` to Django on Gunicorn under one public HTTPS origin. Check production email delivery, session and CSRF behavior, and signed storage transfers with app-scoped CORS.
- [ ] Run the build, migration checks, Vitest, Django/DRF tests, and Playwright flows. Verify the full EPUB and PDF reading workflows in desktop Chrome and Firefox and on a phone running Chrome. Include English and Russian text, keyboard operation, and narrow-layout checks.
- **Release gate.** Compare results with PRD acceptance and ADR 002. Record the fixture, browser, and outcome of each release check, including playback timing and any visible stalls. Evaluate reading speed and comprehension in the separate pilot.

### 7. Package the later Android release

- [ ] Wrap the Vite build with Capacitor and connect it to the same backend with an app session. Pause playback when the app goes into the background.
- **Check.** On a representative Android phone, verify sign-in, book reopen, source selection, playback, offline continuation, and progress sync. Compare playback cadence, cold launch, and memory with the web app on the lowest-end supported device.
