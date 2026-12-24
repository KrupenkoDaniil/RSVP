# RSVP Reader

Readers keep books in a library and return to a specific word across reading sessions.

## Language

**Device copy**:
The complete book file saved on this device for a particular account or guest library. A book listed in an account library can lack a **Device copy**.
_Avoid_: Offline book, synced book

**Reading position**:
The exact word a reader can resume from in a particular edition of a book.
_Avoid_: Page number, percentage read

**Pending position**:
The latest **Reading position** on a device that still needs to be saved to the reader’s account.
_Avoid_: Last synced position

**Position conflict**:
A disagreement between a **Pending position** and a newer **Reading position** saved to the same account for the same book.
_Avoid_: Sync failure
