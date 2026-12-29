# RSVP reader implementation plan

## Build target

The [web MVP](../rsvp-reader/README.md) imports EPUB and PDF directly. It syncs original files, settings and progress. Highlights and notes still live in the browser. Milestones 1–5 describe that baseline. The [two-file design](ADR-004-reading-copies-and-annotations.md) and [Android delivery](ADR-001-web-mvp-and-android.md) are the next deliverables.

**Start with 6A.** Open the Harbor reading copy in the web reader, restore the saved word and display the note from its separate file. This proves the shared position model before we change the importers or the live API.

| Order | Deliverable | Evidence needed to proceed |
| --- | --- | --- |
| 6A → 6B → 6C | Shared file readers, browser conversion and reading behavior | Both source formats open from the converted book alone and personal edits survive a local round trip. |
| 7A → 7B → 7C | Private book delivery, independent reading data sync and reconversion | Two signed-in web sessions resume and edit the same book independently. A different account cannot access it. |
| 8 | Web release | Production services and physical Android Chrome pass the release checks. |
| 9A → 9B → 9C | Installable Android app, offline library and automatic sync | A reader restarts in airplane mode, edits a downloaded book and sees the change on the web after reconnecting. |
| 10 | Android release | A signed APK passes installation, upgrade and device checks. |

Use the [PRD](PRD.md) for behavior, [SDD](SDD.md) for boundaries and [glossary](../GLOSSARY.md) for terminology. Run each check before marking it complete. Record the commands, environment, results and outstanding checks in [Verification](../rsvp-reader/VERIFICATION.md).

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

### 6. Define and prove the two file formats

#### 6A. Open the Harbor examples in the web reader

- [x] Draft [version 1 of both formats](FILE-FORMATS.md) and verify the [Harbor examples](FILE-FORMATS.md#worked-example--the-same-source-converted-twice). The [verification log](../rsvp-reader/VERIFICATION.md) records two archives and three reading data snapshots. Repeat from the workspace root with `python3 Documentation/examples/harbor/check.py`.
- [ ] Add a TypeScript reader in [web/src/books](../rsvp-reader/web/src/books/) for the manifest, block groups and assets. Read the private snapshot separately. Reuse this reader on Android. Keep the EPUB and PDF importers available while the new path is being proved.
- [ ] Share valid and deliberately invalid examples between client and server tests. Reject unsupported versions, duplicate or unsafe entries, oversized expanded content, bad checksums, invalid references, mismatched book identities and broken text ranges. Keep the last verified copy intact. Follow the [validation rules](FILE-FORMATS.md#validation-before-publication).
- [ ] Connect the decoded blocks to the book pane and playback engine. Resolve bookmarks and annotation endpoints by copy checksum, block number and UTF-16 offset. Keep the existing source-unit positions distinguishable from these new locations. Exclude compatibility with earlier development builds.
- **Check.** Open the corrected Harbor archive with `resolved.json` through an internal test fixture. With the source EPUB unavailable, resume at `here` in block 7, show the cross-paragraph note and highlight the second “Wait here.” Corrupt one group and verify the previously verified copy still opens.

#### 6B. Convert EPUB and PDF in the browser

- [ ] Prototype conversion with the existing importers. Preserve the [format acceptance rules](ADR-002-mvp-book-formats.md), reading order, metadata, navigation, page references, links, footnotes, images and zoomable figures. Keep originals private during validation.
- [ ] Simulate a missing diagram and a flattened superscript. Check that each failure identifies its source location and leaves the library unchanged. Drop decorative styling alone and verify that the book opens with a warning.
- [ ] Import a video lesson with a complete transcript and illustrated steps. Verify that it plays as text and shows the figures without the video. Remove the essential fallback and verify the reader sees the affected section and reason for rejection.
- [ ] Compare source and converted sizes, combined server storage, conversion time and peak phone memory on English and Russian books, including illustrated and multi-column PDFs.
- [ ] Set separate converted-size limits from these measurements. Test the 100 MiB source boundary and a valid 80 MiB source that produces a 125 MiB reading copy on a device and server with sufficient capacity.
- [ ] Write the manifest, compressed block groups and embedded assets from each accepted import. Verify the completed archive with the 6A reader. Retain the original source identity and compute a separate checksum for the reading copy.
- **Check.** Convert one qualifying EPUB and one qualifying PDF, close the originals and reopen each archive. Compare chapter navigation, text order, figures and RSVP playback against the source. Keep the rejection fixtures from milestones 2–3.

#### 6C. Save reading data and prove the reading flow locally

- [ ] Round-trip the automatic bookmark, completion, highlights, notes and complete formatted quotations through `reading-data.json`. Use stable annotation IDs. Test note edits without changing the reading copy’s bytes.
- [ ] Test a highlight beginning midway through one paragraph and ending midway through another across a download group boundary. Reopen on a narrower screen and check both endpoints and the full quotation. Verify a sentence spanning two printed pages plays as one sentence and page lookup still reaches the original break.
- [ ] Check that offsets 4 to 9 select `train` in `The train arrived.` and that selections preserve emoji and combining marks. Copy a three-paragraph selection across a diagram. Verify blank lines, selected caption text and one annotation with the diagram unmarked.
- [ ] Highlight a paragraph and a sentence inside it. Convert the sentence highlight into a note. Save and reopen locally. Verify that the paragraph highlight and sentence note both survive. Repeat with partially overlapping ranges.
- [ ] Tap the overlap to select the shorter annotation and the exposed text to select the longer one. Repeat with the note covering the longer passage and with a different screen width.
- [ ] Overlap two equal-length passages and verify that the earlier start wins after editing and reopening. Cover a paragraph highlight with shorter annotations and remove it through **Highlights and notes**. Verify that each shorter annotation survives.
- [ ] Tap a marked footnote link and check its destination. Tap marked prose elsewhere in the second sentence and use **Play from here**. Verify playback starts at that sentence in sentence mode and at the paragraph start in paragraph mode.
- [ ] Expand a quotation containing emphasis, H₂O, a superscript, a link and inline code with the chapter unavailable. Verify formatting and exact endpoints, including a selection that starts inside a styled phrase.
- [ ] Play a numbered list in order, skip decorative bullets and retain step numbers. Check that playback skips captions, footnotes and tables unless selected.
- [ ] Play “The experiment succeeded¹ in July.” Verify playback skips the marker. Tap it to read the footnote in place. Play a selection from the footnote and confirm it stops at the selection end with the main bookmark intact. Repeat with a caption and a two-row table. Check the saved quotation preserves the grid.
- [ ] Verify **Pause at formulas** defaults to off. Play a short inline formula in one frame. Test a standalone equation and an oversized inline formula with pausing off and on. Both stay in the book pane. Check that **Play** resumes at the first following word.
- [ ] With pausing enabled, play three consecutive equations across a download group boundary. Verify a single stop at the first equation and one press of **Play** to reach the next word. Repeat at the end of the book and verify completion. Step by word and sentence in both directions without triggering a formula pause.
- [ ] Select prose across an image-based equation and a labeled diagram. Expand the saved quotation with the chapter unavailable. Check that the equation appears in order, the diagram stays out of the quotation and its formula labels never pause playback.
- [ ] With pausing enabled, check automatic scrolling with **Follow text** on. Turn it off, browse elsewhere and verify the pause preserves that view. Use **Jump to current word** to reach the equation. Reopen the book on a wider screen and verify the reader restores the paused equation.
- **Check.** Reopen each converted book with its saved reading data. Highlight the second occurrence of a repeated sentence, convert it to a note and reopen. Verify only the note appears at that occurrence and playback resumes at the saved word. Run the existing reader suite against the converted flow.

### 7. Implement server sync for books and reading data

#### 7A. Publish and serve private reading copies

- [ ] Publish verified browser conversions. Resume interrupted transfers only for the owning account. Accept EPUB and PDF as user imports and keep the internal files out of import and export flows. Exclude migration of pre-release libraries from this milestone.
- [ ] Extend [the library](../rsvp-reader/server/library/) to track original and converted object keys, sizes and checksums separately. Keep the original private during validation. Authorize signed transfers for the owner and publish only verified entries. Test interrupted deletion, abandoned uploads and slow verification against [audit items 7–9](SHOULD-FIX.md).
- [ ] Load the group containing the requested block first and preload the next during playback. Test a connection drop at the boundary of loaded content. Resume from the first unavailable passage once it loads.
- **Check.** Confirm an imported book opens on a second signed-in web client with just the requested group and assets fetched first. Reject damaged archives, incomplete uploads and a different account’s requests.

#### 7B. Sync private reading data independently

- [ ] Extend [reading state](../rsvp-reader/server/reading_state/) and the [web client](../rsvp-reader/web/src/api.ts) together. Validate block and formula positions against their reading copies. Keep progress revision checks and the reader’s conflict choice. Apply individual annotation edits and generate the private per-book snapshot with its own revision.
- [ ] Independently add a note and a highlight at identical endpoints on two devices. Vary creation and sync order. Verify both devices keep the note alone at those endpoints and preserve an overlapping highlight on a different range. Repeat with unrelated edits in two tabs.
- [ ] Check for deleted entries before replaying queued writes. Delete and reimport identical source bytes and verify a stale edit cannot reach the new entry.
- [ ] Test guest refresh, new tab, tab close, sign-in, independent import of identical bytes and sign-out. Verify that only refresh preserves the guest library across these events and that guest edits never enter an account or a transfer prompt.
- [ ] Automatically sync each account’s reading data. Preserve pending account edits across restart. Test that a delayed older edit cannot overwrite a newer note or undo a later deletion.
- [ ] Interrupt an upload after conversion. Verify **Waiting to sync** on the importing device, continue reading and add a note. Reconnect and confirm the second device receives the verified book and the note exactly once.
- **Check.** Change a note on one web client, restart and verify the other client receives it without downloading book assets. Repeat after a disconnect and account switch. Check the same signed-in flows on packaged Android in milestone 9.

#### 7C. Keep saved passages attached after reconversion

- [ ] Run the [Harbor recovery sequence](FILE-FORMATS.md#worked-example--the-same-source-converted-twice) through the server and web reader. Keep each referenced copy available while a bookmark or annotation still needs it.
- [ ] Reconvert the same source with a shifted passage, a repeated passage and a missing equation. Verify unique matches move automatically. Check that **Continue reading** restores the old word or formula until the reader chooses a new location. Verify the new bookmark syncs independently of unresolved notes.
- [ ] Remove a quoted passage during reconversion. Check **Passage needs review** after restart and on another device. Inspect the prior passage, move the note and verify its ID and comment survive. Repeat with a highlight and test explicit deletion.
- **Check.** Import on one device and resume on another. Edit a note independently of the book transfer. Test interrupted uploads, concurrent edits, retries and account switching. Verify that a second account cannot access either file.

### 8. Verify and release the web MVP

- [ ] Serve the Vite build at `/` and route `/api/` to Django on Gunicorn under one public HTTPS origin. Check production email delivery, session and CSRF behavior, and signed storage transfers with app-scoped CORS.
- [ ] Run the build, migration checks, Vitest, Django/DRF tests, and Playwright flows. Verify the full EPUB and PDF reading workflows in desktop Chrome and Firefox and on a phone running Chrome. Include English and Russian text, keyboard operation, and narrow-layout checks.
- **Release gate.** Compare results with PRD acceptance and ADR 002. Record the fixture, browser, and outcome of each release check, including playback timing and any visible stalls. Evaluate reading speed and comprehension in the separate pilot.

### 9. Build the Android app

#### 9A. Install and run the shared reader

- [ ] Add the Capacitor Android project and a reproducible debug APK build. Reuse the web reader, playback engine and file validators.
- [ ] Connect the existing app-session requests in [api.ts](../rsvp-reader/web/src/api.ts) to the backend from the packaged origin. Replace memory-only token storage with secure session persistence. Implement [Android account access](PRD.md#android-account-access), switching accounts and sign-out.
- [ ] Support file selection, import, library management, account settings, playback and annotations. Handle system Back, rotation, background pause and process restart.
- **Check.** Install a debug APK on a physical phone. Sign in, import an EPUB and a PDF, resume a web-synced book and verify the same Harbor positions and quotations used in 6A.

#### 9B. Reopen verified downloads offline

- [ ] Implement [Android offline reading](PRD.md#packaged-android-app). Download and remove the complete reading copy and its `reading-data.json` together. Sync edits independently when the owning account reconnects.
- [ ] Restart the phone in airplane mode after the server session expires. Open a verified download with the phone screen lock enabled and disabled. Verify there is no app unlock prompt or screen-lock notice. Simulate a failed connection, then a confirmed sign-in requirement. Verify only the latter locks the library.
- [ ] Interrupt the first upload after local conversion, add a note and restart in airplane mode. Resume the **Waiting to sync** book and verify the note and position. Sign out offline, restart and reconnect. Verify the prior server session ends and the library stays closed. Sign in again as the owner and confirm the book and edits sync exactly once.
- [ ] Switch from account A to B online with an edit pending for A. Verify B cannot read or sync A’s data. Sign back into A and confirm the edit syncs. Repeat with explicit sign-out and verify synced files are cleared, downloads require retrieval again and pending work survives only for A.
- [ ] Verify the size beside **Download** matches the converted book’s byte count after rounding, including when conversion makes the book larger than the source.
- [ ] Interrupt a download at 95% and corrupt one previously downloaded group. Resume and verify that only missing or damaged parts transfer. Test removal of an incomplete download and confirm the account copy survives.
- **Check.** Cold-launch in airplane mode. Verify that the active reader can reopen complete downloads and local imports awaiting upload. A partial download exposes no reading data offline.

#### 9C. Sync edits and corrections across devices

- [ ] Publish a corrected copy during an interrupted download. Verify that Android reuses only parts matching the new manifest. Repeat with a complete download and confirm automatic updates keep the previous copy readable through an interruption.
- [ ] On mobile data, sync a note and progress while a corrected diagram waits for Wi-Fi. Verify that **Update now** fetches only the requested book’s correction. Test automatic retrieval on Wi-Fi and with mobile data enabled for corrections.
- [ ] Edit a note on the web during phone playback. Check that it appears within seconds and preserves playback and any draft. Save a note offline, background the app, reconnect and verify background upload or retry at the next launch if Android deferred it.
- [ ] Delete a book on the web while the phone has unsynced changes in airplane mode. Verify silent removal on reconnect, including queued changes. Reimport the same source and check that the discarded edits never appear.
- [ ] Create a note on Android and verify it survives restart and appears on the web. Edit it on the web and verify the downloaded copy receives it automatically. Check that neither edit transfers book assets.
- [ ] In airplane mode, edit a note and advance the reading position. Request removal, verify the warning and cancel. Confirm both edits and the book survive. Repeat and choose **Remove and discard changes**. Restart, reconnect and verify that the device sends neither change. Download again and verify the last synced note and position.
- **Check.** Open notes online for two books. Download one and interrupt the second download. Restart in airplane mode and verify that only the complete download exposes notes. Resume reading, inspect a diagram and edit a note. Reconnect and verify the edit on the web. Remove the download, check both local files are gone, and verify that the account still has the book and notes online.

### 10. Verify and deliver Android

- [ ] Test the full reading and account flows on a physical Android phone. Compare playback cadence, cold launch and memory with Chrome on the lowest-end supported phone. Cover English and Russian, low storage, session expiry and account isolation.
- [ ] Document build and signing steps. Produce a signed release APK and verify clean installation and upgrade with existing books and pending edits.
- **Release gate.** Record device results and the tested build version in the verification log. Confirm that an interrupted update or sync leaves the reader’s work recoverable.
