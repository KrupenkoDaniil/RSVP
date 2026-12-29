# RSVP reader product requirements

**Status** MVP choices confirmed

## Goal

Let readers open a book, find a passage in context, and read at an adjustable pace while keeping the book and the RSVP word visible together.

## MVP scope

Build a server-backed web reader for reflowable EPUB 3 and PDFs with usable section navigation and extractable text in recoverable order. Import and playback run in the browser. ADR 002 defines the format acceptance rules and import failure cases.

- Register with a verified email address. Sign in with a password or one-time email code. Update the account name, photo, and password from Account settings.
- Save each successful import to the Library automatically. Reopen the latest book, manage saved titles, and access highlights and notes. Show reading status from the saved position and playback completion.
- Reopen privately synced EPUB and PDF files from another device signed in to the same account.
- View the book and its front matter. Reflow EPUB and PDF reading text. Load PDF pages into the view as the reader scrolls.
- Jump to the main text when the book identifies it. Use the section list to open a chapter or section.
- Select a paragraph or sentence to cue its first playable word, then press Play. Keep the current passage highlighted during playback and after pausing.
- Choose stacked (RSVP above the book) or side-by-side (RSVP to the left) and save the layout as a reading preference. On narrow screens, show both panes stacked and restore the preferred layout when there is room.
- Use a dark workspace with white reading text and a red ORP letter. Choose centered RSVP or ORP alignment, set word size, and choose a pace from WPM presets.
- Pause or resume playback and move backward or forward by word or sentence.
- Follow the current sentence in the book pane or browse independently. Jump back to the current playback position when needed.

During development, debug servers default to immediate signup with just a username and password. Verified email remains the release requirement.

The native Android release and TXT import are deferred.

## Acceptance

- A qualifying EPUB and PDF each support the complete flow from local import to section navigation, selection, RSVP, and return to the book.
- The RSVP pane and book pane stay visible in both layouts. Switching layouts preserves the book, selected passage, and playback position.
- If the same sentence appears in two chapters, playback starts at the occurrence the reader selected. Inline styling and line wraps preserve sentence selection.
- For a qualifying PDF with columns, playback follows the source reading order when the playback range crosses a column boundary.
- An invalid import explains which required capability is missing, such as chapter navigation or extractable text.
- After signing in on another device, the reader can reopen the stored book and recover its reading position and preferences.
- Library, Account, and Reader are separate pages with shared navigation. After finishing a book, the Library shows it as finished.
- The reader can continue with an open book during a network outage. When the connection returns, the app retries saving the session’s latest unsaved position.

## Release requirements

| Choice | Requirement |
| --- | --- |
| Reading languages | English and Russian |
| Playback range | Continue through the book from the selection until paused or finished |
| Session continuity | Save each account’s EPUB and PDF files privately on the server, along with its preferences and reading position per book. |
| First release browser checks | Chrome and Firefox on desktop, plus Chrome on Android |
| Release gate | Verify the complete reading flow and reliable playback. Evaluate speed and comprehension in a separate pilot. |

## Planned library and reading data

- Readers import EPUB and PDF files up to 100 MiB and use account sync to move between devices. The first release keeps `.rsvp` and `reading-data.json` internal to the app. A converted book may exceed 100 MiB within the device and service limits.
- Accept audio, video and interactive material only when the source supplies a complete equivalent in text and images. If essential content depends on playing media or running an interaction, decline the import and explain where the alternative is missing.

- When a signed-in reader finishes converting a book, let them read it immediately. If the upload stalls, show **Waiting to sync** in the importing device’s Library. Keep the book and edits locally and retry automatically for their owner. Other devices see the book after the server verifies the upload.

- If conversion loses content or changes its meaning, stop the import, identify the affected chapter or page and explain the problem. Leave failed imports out of the Library. Allow minor styling loss with a warning.

- Guest imports, progress and annotations last for the current tab. Explain this on the first guest import. Refreshing keeps the session. A new tab starts empty. Closing the tab or signing in discards the session. Never upload guest data, offer to transfer it, or restore it into an account, even when the account opens the identical file.
- The reader automatically saves one resume point per book as reading progresses. This bookmark stays out of the interface.
- Readers can highlight or annotate a selection spanning multiple paragraphs. Reopening the book on another screen preserves both ends of the selection. A printed page break within a paragraph leaves sentence selection and playback uninterrupted. Readers can look up original page numbers where available.
- Each exact selection can have either a highlight or a note. **Add note** converts a highlight into a note. Selecting a note offers no conversion back to a highlight. Annotations on overlapping selections coexist. Editing a sentence note preserves a highlight covering its entire paragraph.
- Preserve complete visible characters and paragraph breaks when saving and copying quotations. Ignore line wrapping and page breaks within a paragraph. Selecting across a diagram marks the text on both sides as one passage, including any selected caption. The diagram stays unmarked.
- Draw shorter annotations above longer ones. For equal lengths, place the annotation that starts earlier in the book on top. Clicking or tapping selects the top annotation at that point. Readers can select the longer annotation on its exposed text and access every annotation through **Highlights and notes**, even when other marks cover it completely.
- Tapping a link inside an annotation follows the link. Tapping other marked text opens the annotation controls. **Play from here** starts playback at the tapped sentence or paragraph according to the reader’s selection setting.
- Preserve italics, bold, superscripts, subscripts, links and code formatting wherever the importer can identify them reliably. Save the full selected text and its formatting with each annotation. Readers can expand a short preview to see the formatted quotation online without fetching the chapter or offline with a complete Android download.
- Continuous RSVP playback includes headings, prose and list items in reading order. Skip decorative bullets and footnote markers and retain meaningful step numbers. Tapping a footnote marker shows the footnote in place while keeping the main passage visible and the bookmark unchanged.
- Readers can play selected caption, footnote or table text separately. Stop at the selection’s end and preserve the main reading position. Play selected cells in a clear grid left to right across each row, then down to the next row. Preserve row and column boundaries in quotations. Keep complex tables zoomable when cell order is uncertain.
- Show a short inline formula such as `E = mc²` in one RSVP frame. Keep standalone formulas and inline expressions too wide for a single frame in the book pane only.
- **Pause at formulas** in Reader settings defaults to off. When enabled, pause at book-pane-only formulas and show **Paused at formula**. With **Follow text** on, bring the formula into view. With it off, keep the reader’s view in place and let **Jump to current word** reveal the formula.
- Pause once at the first equation in a consecutive group. Reopening restores that pause. One press of **Play** resumes at the first playable word after the group or finishes the book if the group ends it. Manual word and sentence steps bypass formula pauses in both directions. Formulas inside diagrams never trigger pauses.
- Expanded quotations show selected equations in place, including equations supplied as images. A formula inside a diagram follows the diagram selection rule.
- For signed-in readers, automatically sync the book and its [reading data](ADR-004-reading-copies-and-annotations.md) through the server. Retry interrupted writes only for their owner. When devices independently create a note and a highlight on the same exact selection, keep the note even if the highlight is newer. For competing edits or deletions of the same note, keep the newest change by the time the reader made it.
- If reconversion leaves the saved word or paused formula missing or ambiguous, **Continue reading** opens the previous copy at the last verified position. Readers can open the corrected copy and choose a new resume point.
- Keep unmatched highlights and notes visible in **Highlights and notes** with **Passage needs review**. Readers can inspect the original passage, move the annotation to a new selection or delete it. Leave unresolved quotations and notes available until the reader decides.
- Importing the same source bytes again reopens the account’s existing book. Separate files, including PDF and EPUB editions of the same title, keep independent reading data.
- **Delete book** removes the account book and its reading data without confirmation. Other devices silently clear that entry and any unsynced edits when they learn of the deletion.

## Offline reading

### Web MVP

Readers start the web app online, including in Chrome on Android. Load the group containing the current passage first and fetch the next during playback. During an outage, continue through loaded material and pause at the first unavailable passage. When connectivity returns, retry the latest pending position. If another device has saved a different position in the meantime, the reader chooses which position to keep. Reopening the private library after a browser restart requires a connection.

### Packaged Android app

- Show the converted book’s actual download size alongside **Download** before the reader chooses to save it.

- Signed-in readers open a [reading copy](ADR-004-reading-copies-and-annotations.md) from their account online by default. Only the packaged Android app offers downloads for offline reading. Each book has one complete download including its images and diagrams. After setup, the reader can restart the phone in airplane mode, launch the app and resume a downloaded book.
- Online, readers can access their reading data from the server for any book in their account. Offline, they can access it only for books fully downloaded to that device. This includes the automatic bookmark, highlights, quotations and notes.
- For interrupted or damaged downloads, show **Download incomplete** with **Resume** and **Remove**. When resuming, check downloaded parts against the current reading copy and fetch only missing or changed parts. Show **Ready offline** once the complete book and its reading data pass verification.
- Keep downloaded books and their reading data up to date automatically in both directions. Save a new note on the device immediately and sync notes, highlights and progress over Wi-Fi or mobile data as soon as connectivity permits. Changes from another device appear locally without a manual refresh.
- By default, automatic corrections to downloaded book content wait for Wi-Fi. Readers can enable mobile data for automatic corrections in Settings or choose **Update now** for one book. The current download stays readable while the app verifies a replacement and checks annotation locations.
- Check for changes on launch, foreground return and reconnect. While the book is open online, show remote edits within a few seconds under normal conditions. Keep playback and in-progress typing uninterrupted. Retry pending edits in the background when connectivity returns and on the next launch if Android delays the retry.
- Save offline edits locally and sync them to the same account when the connection returns. Removing a download clears the local book and its reading data together. The server keeps the book and its last synced reading data.
- If the download has pending changes, warn the reader before removal. Show “This book has unsynced changes. Removing the download will permanently discard those changes.” **Cancel** keeps the book and all edits. **Remove and discard changes** works offline and permanently deletes the download and its pending changes.

### Android account access

- One account at a time can open its private library offline. After online setup, the reader can open the active library with or without a phone screen lock. The app shows no extra unlock prompt or screen-lock notice.
- A locally converted book marked **Waiting to sync** stays readable with its notes and progress after an offline restart, even before the first upload finishes.
- Downloaded books stay readable for as long as the phone is offline, even if the online session expires. On reconnect, check the account. If the server requires sign-in again, lock the library until its owner signs in. Preserve pending work through a network failure or session expiry.
- Switching accounts requires an online sign-in and immediately locks the previous library. The previous account’s unsynced work stays private until its owner signs in again.
- Before explicit sign-out, explain that downloaded books will need to be downloaded again. Sign-out works immediately offline and clears downloaded books and synced reading data from the phone. Preserve unsynced edits and imports for their owner. End the server session on reconnect. Only a fresh sign-in to the same account restores the pending work and resumes sync.
