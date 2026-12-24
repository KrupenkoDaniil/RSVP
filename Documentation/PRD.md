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

## Offline reading

The web app starts online. If the connection drops, the reader can continue the open book. When connectivity returns, the app retries the latest pending position. If another device has saved a different position in the meantime, the reader chooses which position to keep.

Recovery of a pending position after restart and access to a private library while offline are separate capabilities. The first requires the same account to reconnect. [Reopening a private library offline](SHOULD-FIX.md#reading-and-local-data) is an open product decision.
