# Verification

### 2026-12-30 · Android debug preview

Arch Linux, Node 26.15.1, JDK 21, Android SDK 36. From web, `npm test` passed 15 tests including the format pilot and `npm run android:debug` built the APK. `npm run test:e2e -- e2e/reader.spec.ts --project=mobile-chromium` passed 15 cases. The Harbor browser check also passed. With a disposable SQLite database and RSVP_E2E_USERNAME=1, two mobile Chromium library checks passed and two email and storage checks were skipped. Android :app:lintDebug reported zero errors and four warnings. ADB installed and updated the local build on a Samsung SM-G991B and launched MainActivity. The built web assets opened Harbor on the saved word and displayed its note in Chromium. Device playback, account sync against a deployed backend and release signing remain unverified.

Verified on 5 December 2026. See [the implementation plan](../PLAN.md) and [product acceptance criteria](../PRD.md).

| Milestone | Check | Result |
| --- | --- | --- |
| Scaffold | Vite production build and `/api/health/` through the Vite proxy. Fresh PostgreSQL 18.7 migrations in the backend test database. | Passed. `migrate --check` and `makemigrations --check --dry-run` also passed. |
| EPUB reading | `the-measure-of-light.epub` for front matter, Start of text, styled repeated sentence in the second chapter, layout changes during playback, and jump back to the word. `russian.epub` for Cyrillic, keyboard stepping and blocked script and remote image requests. | Passed in desktop Chrome and Firefox and mobile Chromium emulation. |
| PDF reading | `tagged-columns.pdf` deliberately draws the right column first. The browser mapped selection into the tagged left column and played through to the right column. `untagged-bookmark.pdf` worked via its bookmark. | Passed in all three browser projects. |
| Import rejection | `selectable-no-navigation.pdf` contains text without usable destinations. `image-only.pdf` contains a bookmark and an image without a text layer. | Both reported their specific missing capability in all three browser projects. |
| Private library | Two distinct accounts, real allauth email codes captured locally, Django sessions, upload and download through signed URLs against a local S3 emulator. | Passed in desktop Chrome and Firefox. The signed re-upload returned 412. Django tests confirmed owner scoping on writes and rejected incomplete or mismatched uploads. |
| State and interruption | Reopened stored bytes in a separate session, restored the exact word and preferences, then continued playback offline. The stale retry left the second session’s newer revision intact. | Passed in desktop Chrome and Firefox. |
| HTTPS routing | Caddy served the production bundle at `/` and the API at `/api/` over loopback HTTPS. Chrome opened the EPUB and PDF under the deployed CSP. | Passed with Django production settings and the development WSGI server. Session cookie was Secure and HttpOnly. The email code endpoint rejected a missing CSRF token and accepted a valid one. Caddy and Compose configurations validated. |

The suite completed with 4 Vitest tests, 6 Django/DRF tests and 17 Playwright checks passing. Playwright skipped the library integration check on the emulated mobile project. The npm dependency audit reported zero advisories for the installed dependencies.

## Local SQLite development

Applied the migrations to a new `server/db.sqlite3`. The health endpoint and all 6 Django/DRF tests passed. Two simultaneous progress writes with the same expected revision returned one success and one conflict. Production settings still require a PostgreSQL connection URL.

## Passage sync and continuous PDF view

The updated build passed 4 Vitest tests, 6 Django/DRF tests, and 20 Playwright checks across desktop Chrome, Firefox, and mobile Chromium emulation. The desktop library tests restored the exact word and paragraph preference in another session. The 48-page PDF fixture verified continuous scrolling, a jump to page 40, playback stepping into page 41, and reopening at a saved word with its sentence highlighted. The mobile library test remains outside the emulated test matrix.

Visually checked native text selection over the playback highlight at desktop and phone widths. The production preview also passed landscape layout, visible keyboard focus, and last-page navigation checks.

## Centered playback and annotations

The build, 4 Vitest tests, 6 Django/DRF tests, and 30 reader browser tests passed across desktop Chrome, Firefox, and mobile Chromium emulation. Browser checks measured the active sentence and paragraph within 3 CSS pixels of the book pane’s center, verified page shortcuts after control focus and the Tab-only book focus indicator, and checked saving, reopening, and jumping to annotations, including a highlight that crosses PDF pages. Reviewed the selection toolbar and note editor visually at desktop and 375px widths.

## Reader settings and annotation library

The 6 December 2026 build passed all 4 Vitest and 6 Django/DRF tests. Playwright passed 38 browser checks across desktop Chrome, Firefox, and mobile Chromium emulation. They covered the vertical rail, default following, keyboard shortcuts, annotation filtering, keyboard tab navigation, and the selected tab after editing a note. The signed-in settings restore passed in both desktop browsers. Visually checked the populated annotation library and Reader settings at 1360px and 375px.

## Playback cadence

Fixed mode at 240 WPM targets a 250 ms dwell. The browser check measured six successive word changes using `the-measure-of-light.epub`. None of the sampled intervals showed a pause of 500 ms or more.

| Browser | Mean interval | Longest interval |
| --- | ---: | ---: |
| Google Chrome 158.0.8127.108 for Windows | 250.0 ms | 251.4 ms |
| Playwright Firefox 159 for Windows | 249.8 ms | 252.0 ms |
| Chromium 159 with Pixel 7 emulation, 393 × 852 viewport | 250.0 ms | 254.2 ms |

## Remaining release checks

- Public HTTPS under Gunicorn, real transactional SMTP delivery, and transfers against the production bucket with deployed CORS and its create-only policy.
- End-to-end reading and playback cadence on a physical Android phone running Chrome.
- The separate reading speed and comprehension pilot. Capacitor packaging and native Android device checks belong to the later Android release.

## 24 December 2026 — Account and sync fixes

Linux, Python 3.13.18, SQLite, Node 26.15.1 and Playwright mobile Chromium emulation. The browser test used disposable accounts and a local Django server. Run backend commands from `rsvp-reader/` and frontend commands from `web/`.

- `.venv/bin/python server/manage.py test accounts library reading_state` passed 14 tests. `RSVP_USERNAME_SIGNUP=0 .venv/bin/python server/manage.py test accounts` also passed seven tests. These cover browser and app signup, app session revocation, stale account rejection and email flows.
- `.venv/bin/python server/manage.py makemigrations --check --dry-run` detected no changes.
- `npm run build` succeeded and `npm test` passed seven tests, including simulated restart and conflict recovery and app token handling.
- `RSVP_E2E_USERNAME=1 npm run test:e2e -- --project=mobile-chromium --workers=1` passed 17 tests. Two email and storage integration scenarios were skipped. The development case holds the first upload while the second queues, returns simulated storage service failures and checks cross-tab logout. The PDF column test now polls every 40 ms after default polling missed a 200 ms word.

Physical Android WebView, production CORS, SMTP and signed transfers remain unverified in this run. The app session token is memory-only.

## 29 December 2026 — Draft reading format examples

From the repository root, `rsvp-reader/.venv/bin/python Documentation/examples/harbor/check.py` passed on Linux with Python 3.13.18. It checked two ZIP archives against their source fingerprint and entry checksums, three private snapshots, three saved positions and six formatted ranges. The fixtures cover a selection spanning compressed groups, UTF-16 offsets after an emoji, and a corrected copy whose repeated passage requires reader review.

This checks the [draft fixtures](../Documentation/FILE-FORMATS.md#worked-example--the-same-source-converted-twice). The app does not yet produce or read these files. Production validation, conversion fidelity, selective retrieval, sync and Android behavior remain open.

### 2026-12-30 · 6A Harbor pilot

Arch Linux, Node 26.15.1, Python 3.13. From web, npm test (11 passed), npm run build and
`npm run test:e2e -- e2e/harbor.spec.ts e2e/reader.spec.ts --project=mobile-chromium`
(16 passed). From the app root, `python server/manage.py test accounts library reading_state`
(15 passed). The Playwright fixture serves the corrected archive and resolved snapshot without the EPUB.
It checks the second occurrence, styled text and note. Unit tests retain the good copy on group damage.
The read-only pilot supports classic ZIP, PNG, 4096 entries and 8 MiB per entry with 100 MiB total.
Image quotations, formula pause and full conversion remain future work. The server test checks examples only.
