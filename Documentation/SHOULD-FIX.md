# Deferred audit work

These are findings 5–13 from the repository audit. The original numbers are stable so they can be referenced in future tasks. Check off each item after its verification passes.

## Reading and local data

- [ ] **5. Reopen a signed-in library offline.** [App.tsx](../rsvp-reader/web/src/App.tsx) falls back to guest storage when startup cannot reach Django. Define when an offline account is authorized, how it is locked, and what logout clears. Test a cold launch in airplane mode, then verify that signing out prevents access to the previous account's books. Pending progress recovery alone does not grant offline access.
- [ ] **6. Reduce peak PDF import memory.** [open.ts](../rsvp-reader/web/src/books/open.ts) loads the file and [pdf.ts](../rsvp-reader/web/src/books/pdf.ts) copies it before parsing. Measure a near-limit 100 MiB PDF on the lowest supported phone. Check whether hashing can finish before transferring the original buffer. Keep checksum verification, full-page validation and rejection fixtures intact. Compare peak memory and import time before and after.
- [ ] **10. Preserve notes edited in different tabs.** [annotations.tsx](../rsvp-reader/web/src/annotations.tsx) writes a whole list from each tab's snapshot. Merge edits against current storage and refresh other tabs. Create distinct notes in two tabs, edit and delete one, then reload both and verify the unrelated note survives.

## Storage and service reliability

- [ ] **7. Recover interrupted book deletion.** [Library views](../rsvp-reader/server/library/views.py) delete the object before the database transaction commits. Persist deletion intent, hide the book and retry object removal safely. Simulate a database failure after object deletion and verify that no available entry points to missing bytes.
- [ ] **8. Clean up abandoned uploads.** [Upload views](../rsvp-reader/server/library/views.py) can replace failed object keys or keep incomplete records indefinitely. Retain cleanup references and expire abandoned transfers after signed URLs lapse. Test interrupted uploads, failed verification, retry, repeated cleanup and protection of available books.
- [ ] **9. Keep verification from blocking the API.** [Storage verification](../rsvp-reader/server/library/storage.py) may stream a whole book while holding a database lock. Verify checksum support on the target provider. Move slow fallback work outside the transaction and recheck the object key and state before committing. Time a preferences request while both [workers](../rsvp-reader/server/Dockerfile) verify large books.

## Client structure and tests

- [ ] **11. Cover mobile account integration.** [Library tests](../rsvp-reader/web/e2e/library.spec.ts) skip private transfers and cross-device conflict resolution on mobile emulation. Run those scenarios with disposable accounts and storage, then repeat sign-in, profile changes, uploads, downloads and offline conflicts on physical Android. Record the device and results in [verification](../rsvp-reader/VERIFICATION.md).
- [ ] **12. Separate account and library work.** [App.tsx](../rsvp-reader/web/src/App.tsx) manages navigation, account transitions, transfers and synchronization. Extract account lifecycle and library synchronization as those areas change. Verify account switching during import, pending uploads and progress conflicts before and after extraction.
- [ ] **13. Avoid repeated shelf reads.** [App.tsx](../rsvp-reader/web/src/App.tsx) rebuilds the shelf and reads activity for every book on unrelated renders. Refresh on relevant library or activity changes. With 500 synthetic entries, check that changing word size avoids a full shelf scan and that the latest book still sorts first after reading.
