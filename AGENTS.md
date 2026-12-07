# RSVP project guide

Open the `RSVP/` workspace root for work that spans the app and its design docs. The runnable app lives in `rsvp-reader/`, with React and TypeScript on Vite and a Django/DRF backend. Use relative paths and the project’s npm and Python dependency manifests so the setup works across machines.

## Read by task

| Question | Start here |
| --- | --- |
| What should the reader do? | [PRD](PRD.md) for scope, acceptance and release gates. |
| Where does a change belong? | [SDD](SDD.md) for boundaries, [ADR 001](ADR-001-web-mvp-and-android.md) for delivery, [ADR 003](ADR-003-backend-for-accounts-and-private-books.md) for accounts and storage. |
| Why did a book fail to import? | [ADR 002](ADR-002-mvp-book-formats.md) and `rsvp-reader/web/src/books/` for file acceptance. Use the [book preparation skill](.agents/skills/rsvp-prepare-book/SKILL.md) to repair or convert a file. |
| How does RSVP playback work? | [RSVP and ORP notes](RSVP-ORP.md) for background and the reference algorithm. The shipped engine is `rsvp-reader/web/src/playback.ts`. |
| How do I run, verify, or release it? | [App README](rsvp-reader/README.md) for commands and environment, [implementation plan](PLAN.md) for milestones, [verification log](rsvp-reader/VERIFICATION.md) for dated results and outstanding checks. |

The PRD and accepted ADRs describe intended behavior. Use current code and tests for what runs today. If they disagree, establish which behavior the task changes and update the relevant source of truth. `ui-prototypes/` contains standalone layout and annotation references. Edit `rsvp-reader/web/` to change the shipped interface.

## Code map

| Path under `rsvp-reader/` | Responsibility |
| --- | --- |
| `web/src/main.tsx`, `App.tsx`, `Auth.tsx`, `api.ts` | React entry point, book open and disposal, account and library flows, same-origin API and signed transfers. |
| `web/src/books/{open,epub,pdf,model}.ts` | Browser import and hashing, format checks, normalized units and blocks, section destinations and mapping to book text. |
| `web/src/Reader.tsx`, `SourceView.tsx`, `ReaderSettings.tsx`, `ui.tsx`, `style.css` | Dual-pane workspace, DOM selection mapping, continuous virtualized PDF view, settings and accessible controls. |
| `web/src/{playback,session,positions}.ts` | Unicode segmentation, ORP and dwell timing, player clock, per-unit preparation, steps and stable positions. |
| `web/src/{progress,preferences}.ts`, `annotations.tsx` | Progress synchronization, reader defaults and local highlights/notes. |
| `server/config/`, `server/accounts/`, `server/library/`, `server/reading_state/` | Django/DRF settings and routes, allauth email codes, owner-scoped book metadata and signed S3 transfers, preferences and revision-checked progress. |
| `deploy/`, `compose.yml` | Caddy serves static assets and routes `/api/` to Django/Gunicorn. Production uses PostgreSQL and private S3-compatible storage. |
| `web/e2e/`, `web/src/playback.test.ts`, `server/*/tests.py`, `tools/make_fixtures.py` | Browser workflows, deterministic engine tests, API contracts and reproducible sample books. |

## Contracts to preserve

- Parsing, selection and playback run in the browser. Keep EPUB/PDF specifics inside their adapters and keep the playback engine independent of React, document libraries and HTTP. The player accepts a clock for deterministic tests. Prepare word and sentence ranges per unit and keep per-word rendering work in the playback display.
- A position is `{ sha256, mappingVersion, unit, offset }`. `unit` is a zero-based EPUB spine index or PDF page index. `offset` counts UTF-16 code units in the adapter's logical text. Keep navigation, selection, playback, local annotations and saved progress aligned when changing text extraction. Review existing stored positions and client/server mapping-version compatibility before changing offsets.
- Keep both panes visible and preserve the active session across responsive layout changes. Preserve keyboard controls, named icon buttons and the difference between selecting a passage and playing it. Cover English and Russian when changing segmentation or import behavior. PDF extraction and validation visit all pages at import. `SourceView` virtualizes the mounted page text during reading.
- Import requires a nonempty `.epub` or `.pdf` up to 100 MiB. Reflowable EPUB 3 needs a valid spine, playable text and an EPUB 3 navigation document with working destinations. PDF needs playable text, recoverable reading order and bookmarks or tagged headings. Validate text, order and navigation independently. Preserve EPUB sanitization and its block on scripts and external resources.
- Use same-origin Django sessions and CSRF for the browser API. Scope library and reading-state access to the owner. `library/storage.py` signs create-only PUTs and verifies object type, size and SHA-256 before a book becomes available. The same bytes identify the book on every device.
- When changing a preference, check the TypeScript defaults and the DRF defaults and serializer together. Keep progress updates atomic and honor `expectedRevision` and HTTP 409. An open book keeps playing offline; retry the latest pending position on reconnect. Highlights and notes are browser-local and scoped to identity and book bytes.

## Develop and verify

- From `rsvp-reader/`, follow the README for Node.js 24, Python 3.13, `.env.example`, venv and migrations. SQLite is the local default. Django listens on `127.0.0.1:8000` and Vite proxies `/api`. Local file reading and the sample work with Vite alone. Use disposable settings, accounts and storage for integration checks.
- From `rsvp-reader/web/`, run `npm ci` on setup, `npm run build` for type-check and bundle, `npm test` for the engine, and `npm run test:e2e -- e2e/reader.spec.ts` for the browser reader. See the README for browser installation and library E2E setup. The mobile Playwright project emulates Chromium; the release gate includes a physical Android phone.
- From `rsvp-reader/`, run `python server/manage.py test accounts library reading_state` and `python server/manage.py makemigrations --check --dry-run` for API/schema changes. `python tools/make_fixtures.py` regenerates the project’s samples, including deliberately rejected files. Preserve the negative cases when changing acceptance.
- Keep `.env`, databases, generated build/test output and private books out of shared changes and reports. Add only synthetic or redistribution-safe test fixtures. Record commands, environment and actual results in `VERIFICATION.md` when updating milestone or release evidence.

Other agents can read this guide directly. For tools without automatic skill discovery, give them the linked `SKILL.md` and retain its supporting folder. Keep agent-specific entry files as short pointers to this guide if a tool requires one.
