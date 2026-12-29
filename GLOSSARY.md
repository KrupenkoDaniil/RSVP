# RSVP Reader

Readers keep books in a library and return to a specific word across reading sessions.

## Language

**Reading copy**:
The edition prepared for reading in RSVP Reader, with its text, navigation, illustrations and page references.
_Avoid_: Converted PDF, text extract

**Guest session**:
A period of signed-out reading confined to one tab. Its books, positions and annotations survive a refresh and expire when the reader closes the tab or signs in.
_Avoid_: Guest account, anonymous profile

**Reading data**:
One reader’s **Reading position**, completion state and **Reader annotations** for a particular book.
_Avoid_: Book contents, account preferences

**Device copy**:
The complete **Reading copy** and its **Reading data** saved together for offline use by one account on a device.
_Avoid_: Offline book, synced book

**Reading block**:
A numbered passage in the reading order of a **Reading copy**, such as a paragraph, heading or list item. A single paragraph can span several printed pages.
_Avoid_: Screen page, line of text

**Passage selection**:
The text between two places in a **Reading copy**. Two selections are identical when they start and end at the same places, even if the same words appear elsewhere.
_Avoid_: Matching quote, current sentence

**Reader annotation**:
A **Highlight** or a **Passage note** on a **Passage selection**, including the full quotation. Overlapping selections can each have their own annotation.
_Avoid_: Bookmark, chapter marker

**Highlight**:
A passage marked by the reader without a written comment. Adding a comment turns the **Highlight** into a **Passage note**.
_Avoid_: Chapter marker

**Passage note**:
A reader’s written comment attached to a selected passage.
_Avoid_: Highlight with a note

**Automatic bookmark**:
The single place the reader last stopped in a book, recorded by their **Reading position**. Publisher bookmarks in a PDF belong to the book’s navigation.
_Avoid_: Personal bookmark list, reader annotation

**Reading position**:
The exact word or paused formula where a reader can resume in a particular edition of a book.
_Avoid_: Page number, percentage read

**Pending position**:
The latest **Reading position** on a device that still needs to be saved to the reader’s account.
_Avoid_: Last synced position

**Position conflict**:
A disagreement between a **Pending position** and a newer **Reading position** saved to the same account for the same book.
_Avoid_: Sync failure
