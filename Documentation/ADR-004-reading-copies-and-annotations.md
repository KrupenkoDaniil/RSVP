# ADR 004 Reading copies and personal annotations

**Status** Accepted for the offline design

Convert each accepted EPUB or PDF into a self-contained reading copy during import. The reader uses this copy online and offline so that passage selection, playback and annotations refer to the same text on every device. Store each reader’s annotations and progress separately so a note edit can sync independently of the book download.

## Files and ownership

The [first file format draft](FILE-FORMATS.md) specifies the archive and private reading data fields. Its [worked example](FILE-FORMATS.md#worked-example--the-same-source-converted-twice) tracks a saved passage through reconversion.

- Keep `.rsvp` and `reading-data.json` internal to RSVP Reader for the first release. Readers import EPUB or PDF and use account sync to read across devices. Standalone import and export of the two internal files are out of scope for this release.
- Package the reading copy as a ZIP-based `.rsvp` file. Use `manifest.json` to index separately compressed groups of reading blocks and the embedded assets. Test selective online retrieval and one complete Android download.
- Store one private `reading-data.json` on the server per account and book. Include the automatic reading position, completion and annotations. Save each annotation’s exact selected text and formatting alongside its range so readers can see the full quotation online without fetching the chapter. The reading position serves as the sole bookmark. Keep layout and pace in account preferences.
- Online, readers access their reading data from the server without downloading the whole book. Only the packaged Android app keeps a persistent offline copy of the file, paired with the complete reading copy for the same account and book. Mark the download ready only after both files are available and verified. Removing the download removes both local files and preserves both server files.
- Give each annotation a stable ID. Only selections with identical start and end positions count as the same range. That range holds either a highlight or a note per reader. Nested and partially overlapping ranges coexist. **Add note** converts a highlight into a note and retains its ID. A note offers no action to convert it back into a highlight.
- Draw shorter annotations above longer ones. When lengths match, place the earlier start on top. This keeps tap targets stable across devices and note edits. A click or tap follows a link first, then selects the topmost annotation if the text has no link. Readers can select a longer annotation on its exposed text or reach a fully covered one through **Highlights and notes**.
- Preserve the tapped location when opening annotation controls. **Play from here** uses the sentence or paragraph containing that location according to the reader’s selection setting.
- Sync the reading copy and personal data independently. The server applies individual edits to progress and annotation records and generates the current reading data file from those records. A signed-in reader’s changes sync automatically. When two devices edit the same note, keep only the newest version. Reading position conflicts still use the reader’s choice.
- Use the original file’s SHA-256 to identify an edition within an account. Verify the reading copy with its own checksum. Different source bytes create distinct library entries even when the titles match.
- Each signed-out browser tab has its own guest session. Reloading that tab preserves its books and edits. Closing it or signing in ends the session. A new tab starts empty. Never transfer guest data to an account or offer a transfer. An identical source hash cannot establish ownership.

## Reading order and playback

- Number selectable text blocks in one sequence across the entire reading copy. A paragraph that continues across a printed page break keeps one number. Chapter destinations point to their first block. Preserve source page labels as optional lookup references, including when a page starts midway through a paragraph.
- Store the automatic bookmark at the current word’s start or at the formula where playback paused. Derive word numbers during playback. Store each highlight or note as two independent positions, `start` and `end`, each with its own block number and offset. This preserves ranges across paragraphs, layout changes and download groups. See the [position model](SDD.md#planned-unified-format).
- Label headings, paragraphs, lists, captions, footnotes and tables. Continuous playback includes headings, prose and list items in order. Skip decorative bullets and preserve meaningful numbering such as “Step 3”. Skip captions, footnote markers, footnotes and tables during continuous playback. Keep footnote markers visible. Tapping one reveals its text in place and preserves the main passage and bookmark.
- Play selected caption, footnote or table text only to the end of the selection. Preserve the main bookmark throughout. For a clear grid, order selected cells left to right and top to bottom. Keep row and cell boundaries in saved quotations. Preserve a zoomable table when cell order is ambiguous.
- Preserve the location and extent of every identified formula. Show a short inline expression in one formatted RSVP frame when it fits comfortably. Standalone equations and oversized inline expressions appear exclusively in the book pane.
- **Pause at formulas** defaults to off. With it off, skip book-pane-only formulas. With it on, continuous playback pauses once at the first formula in a consecutive group and shows **Paused at formula** near the controls. **Follow text** brings the first formula into view when enabled. With it off, preserve the reader’s browsing location and let **Jump to current word** reveal the formula.
- Reopening a book paused at a formula restores the pause. One press of **Play** resumes at the first playable word after the group or marks the book finished if there is none. Manual word and sentence steps bypass formula pauses in either direction.
- Treat a formula printed inside a diagram as part of the diagram. Continuous playback skips the entire diagram without pausing for its labels.
- Count text offsets from zero in UTF-16 code units within each block. Include the start and exclude the end. Both endpoints must fall on boundaries between complete visible characters. See the [position model](SDD.md#planned-unified-format).
- Preserve italics, bold, superscripts, subscripts, links and code formatting wherever the importer can identify them reliably. Describe formatting with ranges over the logical text. Keep the same offsets when styles change.
- Save the complete selected text with a blank line between paragraphs. Ignore screen wraps and printed page breaks inside a paragraph. A selection across an illustration remains one annotation. Leave the image unmarked and include the caption text if selected. Shorten quotations only in the list preview and let readers expand them in place.
- Preserve selected equations in their original places in the expanded quotation. Embed an image-based equation in `reading-data.json` so the quotation can render independently of the chapter. Formulas that label a diagram stay with the diagram.

## Conversion and download failures

- Convert audio, video and interactive material only through a complete static alternative supplied by the book, such as a transcript with illustrated steps. Preserve the meaning and reading order of the material without running embedded scripts. Reject the import with the affected section or page if essential content lacks a usable alternative. The [source acceptance rules](ADR-002-mvp-book-formats.md) still apply.
- Apply the 100 MiB import limit to the original EPUB or PDF. A larger reading copy is eligible when the device and service can handle it. Establish separate output limits from the [conversion measurements](PLAN.md#6-define-and-prove-the-two-file-formats). Show the actual size of the converted book before the reader starts an Android download.
- Block an import when conversion loses a paragraph, illustration, diagram, table, footnote or formatting that affects meaning. Report the affected section or source page and explain the loss. For example, turning `x²` into `x2` changes the expression. Allow minor styling loss with a warning.
- A failed initial conversion creates no library entry. Keep the original privately alongside a successfully converted book during validation. The reader can select the source file again after a failed import.
- When local conversion succeeds but upload stalls, keep the usable book and pending edits in the importing account’s device library as **Waiting to sync**. Retry automatically for that owner. Publish to other devices only after server verification.
- On Android, show **Download incomplete** after an interruption or failed integrity check. Offer **Resume** and **Remove**. Check each available part against the current manifest, even if the server published a corrected copy during the interruption. Reuse parts whose checksums match and retrieve the rest. Verify the assembled copy and its reading data before enabling offline access.

## Automatic sync for Android downloads

Selecting **Download** also enables automatic updates for that book. Apply local edits immediately to the owning account’s reading data and send them to the server as soon as connectivity permits. Apply remote changes locally while preserving pending edits and honoring conflict rules. A note edit transfers independently of the book.

Check for changes at launch, on return to the foreground and on reconnect. While a book is open online, show remote edits within a few seconds under normal conditions. Preserve active typing and playback. Ask Android to retry queued writes in the background when connectivity returns. If the system delays the work, retry on the next launch for the owning account.

Sync notes, highlights and progress over mobile data or Wi-Fi as soon as connectivity permits. When the server publishes a corrected reading copy of the same edition, automatically fetch the changed book content over Wi-Fi by default. Readers can enable automatic corrections over mobile data in Settings or tap **Update now** for a single book. Waiting for Wi-Fi never delays personal edits.

Continue serving the verified device copy while checking the replacement and its passage locations. An interrupted update leaves the existing download readable. Keep the earlier copy available for ambiguous matches as described under [reconversion](#loading-and-reconversion).

## Deleting a book from the account

**Delete book** removes the book and its reading data from the account without a warning. When a device learns of that deletion, silently remove its copy, partial transfers and pending changes for that library entry, including unsynced notes. Check for account deletions before replaying pending edits on reconnect. A stale retry must never recreate a deleted entry or apply to a later import of the same source.

## Android account access

One account at a time can use the device library offline. The app opens the active library with or without a phone screen lock, without an extra prompt or notice. After a restart in airplane mode, the reader can resume complete downloads and locally converted books marked **Waiting to sync**, including their notes and positions.

Offline access has no time limit. Check the account on reconnect. Remote sign-out takes effect when the app learns of it. If the server requires authentication again, lock the library and preserve pending work for the owner. A network failure alone leaves the authorized device copy readable.

Switching accounts requires an online sign-in. Immediately lock the previous account’s library. Explicit sign-out takes effect locally even in airplane mode. Explain the need to download books again, clear downloads and synced reading data, and preserve pending edits and unuploaded imports for their owner. End the previous server session on reconnect. Reconnection alone cannot reopen the library or replay pending work after sign-out. See the [account access requirements](PRD.md#android-account-access).

## Removing an Android download

If the book has pending changes, require explicit confirmation before removal. Canceling preserves the download and its pending changes. Confirming removes the local reading copy, its `reading-data.json` and all queued changes for that account and book on this device. Discarding a pending edit or deletion leaves the server record intact. Reconnecting must never replay discarded changes.

## Ordering note edits

When devices independently create a highlight and a note on the identical range, keep the note regardless of which was created later. Overlapping ranges with different endpoints retain independent identities.

Use the time the reader saved the change on the device. The server breaks ties consistently. A deletion participates in the same ordering. Retain the deleted note’s ID and deletion time and discard its text. An earlier edit arriving late leaves the note deleted. A later intentional edit restores it. An inaccurate device clock can affect which edit wins.

## Loading and reconversion

- On the web, fetch the group containing the selected passage and its assets first. Preload the next group during playback. If connectivity drops, continue through the available content and pause at the first unavailable passage. Resume from there once it loads.
- When a revised converter changes the text, check each saved location against the corrected reading copy. Move a selection automatically only when its quotation and surrounding text identify a unique match. Keep the previous copy available while any bookmark or annotation still refers to it.
- If the saved word or paused formula has no unique match, **Continue reading** opens the last verified position in the previous copy. The reader can inspect the corrected copy and choose where to resume. That choice replaces the book’s sole automatic bookmark.
- Keep missing or ambiguous highlights and notes in **Highlights and notes** under **Passage needs review**. Preserve the quotation, comment and access to the original passage. Readers can leave it there, move the annotation to a new selection in the corrected copy or delete it. Moving it preserves the annotation ID and any written comment.

## Consequences

- Both clients use the same reading copy. The website supports interruptions during an open session. The packaged Android app owns full offline downloads and offline launch. This keeps private account access after a browser restart dependent on an online session check. See the [platform requirements](PRD.md#offline-reading).

- Start with browser conversion to reuse the existing importers. Include metadata, navigation, reading order, page references, links, footnotes, illustrations and captions. Let prose wrap to the screen. Keep complex tables, equations and labeled diagrams together and zoomable. Preserve selectable text and its reading order where the source supports it.
- Prepare all assets during conversion, including PDF figures that the current reader generates on demand. Flag incomplete conversions before declaring the copy ready. Test that the reader can open the result with the original file unavailable.
- Preserve the original file identity and the [position mapping](SDD.md#document-model-and-reading-positions). Test that a highlight on the second occurrence of a repeated sentence still selects that occurrence after conversion and download.
- Keep the private original alongside the reading copy during validation so a corrected converter can recover missing content. Measure combined server storage, download size, import time and peak phone memory on representative books before revisiting retention. Conversion can increase the size of illustrated books.
- During development, web, Android and the server target the same file definitions. Backward compatibility with earlier development builds is out of scope. Passage verification still applies when a converter changes the text of the same book.
