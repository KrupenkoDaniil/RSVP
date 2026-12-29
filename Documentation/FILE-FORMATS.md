# RSVP Reader file formats

**First draft · version 1 · proposed for web and Android**

The [product decisions](ADR-004-reading-copies-and-annotations.md) determine what a reader can do. This draft specifies the bytes and fields both clients would exchange. Readers import EPUB or PDF through the Library. The two files below are internal. Neither requires the original to be present during reading.

| File | Scope | Changes when |
| --- | --- | --- |
| [`book.rsvp`](examples/harbor/after/book.rsvp) | One immutable reading copy of an edition | The converter produces different book bytes |
| [`reading-data.json`](examples/harbor/after/reading-data.json) | One account and library entry | The reader moves, finishes, annotates, or resolves a changed passage |

In the [Harbor example](#worked-example--the-same-source-converted-twice), the saved word stays in the earlier copy while a note moves to the corrected copy. Editing the note changes only the reading data.

## Identity and encoding

- The authenticated account and server-issued `bookId` (UUID) identify a private library entry. The server checks ownership for every file and write. Reimporting identical bytes within that account reopens the entry. Deleting and later reimporting creates a fresh ID. Queued writes always name the original entry.
- `sourceSha256` identifies the original EPUB or PDF bytes. `copySha256` identifies one exact ZIP byte sequence, including its manifest. All SHA-256 values are 64 lowercase hexadecimal characters. Compute the ZIP checksum after packaging and keep it in the library record and reading data. Embedding it inside the ZIP would change the bytes being hashed.
- Use UTF-8 JSON without a byte order mark. Object keys must be unique. Numbers used for IDs, counts, offsets, sizes and revisions are nonnegative integers exactly representable by both clients (at most 2⁵³ − 1). IDs for books and annotations are lowercase UUID strings. All ordered sequences are arrays. Omit optional fields unless a null value is explicitly defined.
- The file version describes how to interpret the fields. The copy checksum identifies which text an offset belongs to. A sync revision tracks changes to personal data. Recompressing a book can change its checksum while all text positions stay identical.
- Reject unknown formats, unsupported versions, invalid text, duplicate keys and invalid required fields before replacing any working copy. Development builds share one definition. The current app’s `{sha256, mappingVersion: 1, unit, offset}` uses source sections or pages. The new block positions require a coordinated API and client change. Never reinterpret an existing unit number as a block number.

## 1. Reading copy

```text
book.rsvp
  manifest.json
  blocks/0.json
  blocks/1.json
  assets/…          (only when referenced)
```

Use a ZIP archive with an uncompressed `manifest.json` first. Each block group is a separate Deflate entry. Assets may be stored directly or deflated. Embed all required resources. Keep account IDs, reading history, personal notes, credentials, signed transfer URLs and original files outside the archive.

### Manifest

All fields below are required. Empty arrays are valid for `pages` and `assets`.

| Field | Rule |
| --- | --- |
| `format`, `version` | Literal `"rsvp"` and integer `1`. |
| `sourceSha256`, `sourceFormat` | Source file identity and `"epub"` or `"pdf"`. |
| `title`, `author`, `language` | Nonempty title, author string (empty if unknown), reading language such as `en` or `ru`. Library renames live in the account record. |
| `start` | First reading destination as a text point. Use the main-text destination when reliably identified, otherwise the first playable passage. Preserve front matter in either case. |
| `contents` | Nonempty ordered array of `{label, depth, at}`. Top-level depth is zero. A child is at most one level deeper than the previous entry. Each target must resolve to the first block of its section. |
| `pages` | Ordered array of `{label, at}`. A printed page can start in the middle of a block. Printed labels never determine annotation offsets. |
| `groups` | Nonempty array of `{path, first, count, bytes, sha256}` in reading order. `first` is the first block ID, `count` is positive. Cover every block once with no gaps. |
| `assets` | Array of `{path, mediaType, bytes, sha256}` for embedded assets. Use relative paths under `assets/` and verify the declared media type against the file. |

`bytes` and `sha256` describe the **uncompressed entry bytes**, before parsing JSON or decoding images. Use the archive’s byte count for the online download size. The server publishes that count and the archive checksum alongside the library entry. An optional `metadata` object may include `cover` (asset path), `publisher`, `description`, `identifiers` (strings) and `sourceTitle`. Preserve additional source metadata as inert name/value pairs in `metadata.extra`.

**Selective loading.** Resolve a requested block against the group intervals in the manifest. For example, block 7 belongs to the group with `first: 6, count: 3`. Locate the entry through the ZIP directory or the server’s verified entry index. Retrieve that group and its assets, then preload the next group. Never split a reading block between groups. Reuse a group from an interrupted transfer only after checking its data against the new manifest. Verify the complete ZIP checksum before activating an Android download.

### Groups and blocks

Each `blocks/<number>.json` contains `{"blocks":[…]}`. A block requires `id`, `kind` and `text`. IDs start at zero and increase by one across the entire book. Each group’s IDs must agree with its manifest entry. Use the block text as the single string for display, selection and playback. Keep layout, styling, link destinations and embedded figures separate from those characters.

```json
{
  "id": 2,
  "kind": "paragraph",
  "text": "🚂 The train arrived.",
  "spans": [{"kind": "bold", "start": 7, "end": 12}]
}
```

| Block kind | Additional fields and reading behavior |
| --- | --- |
| `heading` | Required `level` from 1 to 6. Play the heading. |
| `paragraph`, `listItem` | Play in order. Preserve meaningful step numbers in the text. Optional `listDepth` and decorative `bullet` affect layout only. |
| `caption`, `footnote` | Play only on explicit selection. A footnote reference opens the destination in place. |
| `table` | For a clear grid, separate cells with a tab and rows with a newline in `text`. Provide `cells` as ordered `{row,column,start,end}` ranges. Rows and columns start at zero. Play selected cells in row order. For ambiguous grids omit `cells`, require `asset` and preserve recoverable selectable text. |
| `equation` | Standalone formula. Include its logical text where available and an `asset` when needed for fidelity. A block containing only a formula image can have empty text. |

Optional block fields are `spans`, `figures`, `language` and `linear`. Omitted arrays are empty. `linear` defaults to true. Preserve secondary material with `linear: false` and allow direct navigation. A table or equation uses `asset` for its zoomable image and `alt` for the source description when available. A `figures` entry has `{offset,asset,alt}` with an optional `captionBlock`. Anchor it before the character at that offset, or after the block at text length. Preserve array order for multiple figures at the same offset. A formula drawn inside a diagram belongs to that diagram.

**Inline spans** have `{kind,start,end}` within a block. Supported kinds are `italic`, `bold`, `sup`, `sub`, `code`, `link`, `footnoteRef` and `math`. Styles may overlap. A link has a local `target` text point or an external HTTPS `href` opened only by explicit action. Footnote references require a footnote target. Skip their markers during continuous playback. Use structured text and local assets throughout. Reject executable markup and remote rendering dependencies.

An inline `math` span may carry an `asset` path and `alt` text. Keep a short expression in one frame if it fits. For image-only inline math, use one U+FFFC object replacement character for its range. Standalone equations and oversized inline expressions appear only in the book pane. Consecutive book-pane formulas pause once at the first one when configured. See [playback rules](ADR-004-reading-copies-and-annotations.md#reading-order-and-playback).

## 2. Private reading data

The server generates a consistent snapshot from the owning account’s records. It applies individual edits independently. A snapshot lists the current state, while pending edits and their retry information stay in the device’s account-specific queue. View settings such as WPM live in preferences.

| Required field | Meaning |
| --- | --- |
| `format`, `version` | Literal `"rsvp-reading-data"` and integer `1`. |
| `bookId`, `sourceSha256` | Library entry and original edition. Both must match the owning account’s book. |
| `currentCopySha256` | Checksum of the active reading copy. An unresolved location can still point to a retained prior copy. |
| `revision` | Server snapshot revision for this account and library entry. Increase it for each committed change, including a new reading copy or a move between copies. |
| `progress` | `{revision, finished, position}`. Use a separate progress revision for conflict checks. An unread book starts with revision zero, `finished: false` and `position: null`. |
| `annotations` | Array of live highlights and notes for this account and book. Use an empty array when there are none. |
| `deletions` | Array of `{id, deletedAt}` for deleted annotations. A deleted item has no live entry and retains no comment or quotation in the snapshot. |

### Places and selections

A text point is `{"block":2,"offset":7}`. Count zero-based UTF-16 code units in the block’s stored logical text. Use the same bytes of text on both clients, regardless of line wrapping. Both endpoints must be grapheme boundaries. An offset splits neither a surrogate pair nor a letter and combining mark. In the example above `🚂` occupies two units. Offsets 7 through 12 select `train`, excluding offset 12.

Each position or annotation names its own `copySha256`. Resolve it only against a verified copy belonging to the same edition and account. Use `placement: "verified"` for a confirmed location or `"review"` for an unresolved location retained on an earlier copy.

- A word bookmark has `{kind:"word", copySha256, block, offset, placement}` with the offset at the word’s first character. Save just one position per book.
- A formula bookmark has `{kind:"formula", copySha256, block, offset, placement}`. Use offset zero for a standalone equation, including an image-only equation, or the start of the inline math span for an oversized expression. Restore the pause even if the frame is now wider. **Play** continues after that group.
- A highlight or note requires `id`, `kind` (`highlight` or `note`), `copySha256`, `start`, `end`, `quote`, `updatedAt` and `placement`. A note also requires a nonempty `comment` of at most 2,000 UTF-16 code units. A highlight omits `comment`. Converting a highlight to a note keeps the ID.
- Use independent points for `start` and `end`. Include the start, exclude the end and require a nonempty forward selection. An end can equal the block’s text length. A selection can cross chapters and group boundaries. An image-only equation belongs to a selection when its block lies strictly between the text endpoints. Preserve independent overlapping ranges. Enforce at most one live annotation per exact range within one copy for that owner.

### Quotations

`quote.text` holds the entire selection. Slice a single block directly. Across blocks, join the first suffix, intervening full text and final prefix with `\n\n`. Preserve table tabs and row breaks. Screen wrapping and printed page breaks never change the string. Skip illustrations, including their labels, and keep selected captions. Preserve selected equations in reading order.

`quote.spans` holds the clipped styles with offsets relative to the quotation, including the inserted blank lines. Use the same interval rules as in the book. Keep internal link destinations scoped to the annotation’s copy. For a selected equation stored as an image, embed the image once in `quote.images` using `{id,mediaType,base64,alt}` and reference that ID from the corresponding math span instead of an archive path. For standalone image equations with empty text, place U+FFFC at their quotation position. Check that each image belongs to the selected equation. A reader can expand the saved quotation without fetching its chapter.

### Edits and reconciliation

- Apply individual edits to the owner’s book. Compare progress writes against `progress.revision` using the existing `expectedRevision` rule. On a stale write return the current position and let the reader choose. A note edit increments the snapshot revision independently.
- Use UTC timestamps with millisecond precision for `updatedAt` and `deletedAt`. Order changes by the device save time. Use a consistent server tie-break for equal times. Prevent stale retries from reviving deletions. On independent creation at identical endpoints, prefer the note over a highlight. Keep a stable surviving ID across replicas. See [edit ordering](ADR-004-reading-copies-and-annotations.md#ordering-note-edits).
- Verify the active account, library entry and copy before applying pending writes. Check for deleted books before retrying. Persist pending edits through restart and preserve them across snapshot refresh. A personal edit must never require a new book transfer.
- The server supplies the private snapshot online. Android stores it for offline browsing with a complete verified book for that account. Apply [removal and discard rules](ADR-004-reading-copies-and-annotations.md#removing-an-android-download) to both files and any pending edits. Guest sessions stay outside this transfer.

## Worked example — The same source converted twice

Run this check from the project root with Python 3.13. It needs only the standard library.

```sh
python3 Documentation/examples/harbor/check.py
```

The [Harbor source EPUB](examples/harbor/source.epub) is synthetic. The earlier conversion deliberately omits a line and a repeated passage to simulate a past importer defect. A new import with a known omission would fail validation. The correction keeps the same library ID and source hash. The two ZIP files have different checksums.

| Snapshot | Automatic bookmark | Passage note | Highlight |
| --- | --- | --- | --- |
| [Before](examples/harbor/before/reading-data.json) · [Earlier copy](examples/harbor/before/book.rsvp) | Block 3, offset 5 on `here` | (1, 7) to (2, 6) | Block 3, `Wait here.` |
| [After conversion](examples/harbor/after/reading-data.json) · [Corrected copy](examples/harbor/after/book.rsvp) | Still on the earlier copy, pending review | (2, 7) to (3, 6) on the corrected copy | Still on the earlier copy, pending review |
| [After reader review](examples/harbor/resolved.json) | Block 7, offset 5 | Same note and ID | Block 7, offsets 0 to 10, same ID |

The note crosses a compressed group boundary in the earlier copy. The saved text is `train arrived.\n\nAt the`. The word **train** starts at offset 7 in the paragraph and offset 0 in the saved quote. The inserted paragraph shifts both book endpoints one block forward. The passage and context identify the new location uniquely.

The corrected text contains `Wait here.` twice, in blocks 4 and 7. Each occurrence follows “At the gate.” and precedes “The doors opened.” Both contexts fit. Preserve the earlier passage and show **Passage needs review**. **Continue reading** still opens the earlier word. In the resolved example the reader explicitly selects the second occurrence for both their bookmark and highlight. Either decision can be made separately. Retain earlier copies until every reference to them has been resolved.

## Validation before publication

1. Verify ownership, original identity, archive length and checksum using the authorized library record. Check the manifest, every listed payload and the assembled copy before marking a full download ready. For partial reading, verify retrieved groups and assets before use.
2. Reject duplicate, absolute or traversing entry paths, unexpected entries, encrypted entries, unsupported compression, external assets and invalid references. Bound entry counts, expanded bytes and decoded image dimensions before allocation. Apply the 100 MiB limit to the source. Choose production output budgets after the [planned measurements](PLAN.md#6-define-and-prove-the-two-file-formats).
3. Validate block order, navigation, ranges, references, playback roles and completeness. Decline content loss with the source location. A checksum can confirm intact bytes while a converter still omits text.
4. Validate snapshots against their owner and library entry. Check field types, IDs, revision bounds, deletion records, ranges, exact quotations and styles against the referenced copies. Hold an unresolved range for review instead of guessing. Keep the last verified files available if validation fails.

The [example checker](examples/harbor/check.py) exercises the sample files and recovery cases. It covers these fixtures only. Full client and server validators, measurements and cross-device tests belong to [milestones 6 and 7](PLAN.md#6-define-and-prove-the-two-file-formats).
