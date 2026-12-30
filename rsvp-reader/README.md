# RSVP Reader

A web reader for reflowable EPUB 3 and qualifying PDFs. Open a book locally to browse and play it. Sign in to store books privately and sync your settings and reading position.

## Run locally

Install Node.js 24 and [uv](https://docs.astral.sh/uv/getting-started/installation/). The project selects Python 3.13, which `uv` downloads if needed. Copy `.env.example` to `.env`. Leave `DATABASE_URL` blank for SQLite. Django creates `server/db.sqlite3` when you run the migrations. To use a local PostgreSQL instance instead, set `DATABASE_URL` to its connection URL.

From this directory, sync the locked Python dependencies and start Django.

```sh
uv sync --locked
uv run --locked python server/manage.py migrate
uv run --locked python server/manage.py runserver 127.0.0.1:8000
```

Use a second terminal for the frontend.

```sh
cd web
npm ci
npm run dev
```

Open the Vite URL shown in the terminal. The Library saves imported books on this device automatically. Open the sample from an empty Library or at `/read`. With debug enabled, registration requires only a username and password and signs you in immediately. Choose **Existing email account** to access an older email account by code. Username-only accounts have no email recovery. Set `RSVP_USERNAME_SIGNUP=0` and restart Django to test verified-email registration and recovery. Production always uses verified email. Use separate development data because username-only accounts cannot sign in by email. Django prints local codes to its terminal by default. For private sync when signed in, set the bucket and AWS credentials or configure an S3-compatible endpoint in `.env`. Add the actual Vite browser origin to that bucket's CORS rules. Use the same host name in the browser and in those rules, including the port.

## Read a book

- Open a book, then use **Contents**, **Start of text** when available, or the section and page controls.
- In the book pane, click a passage to cue it, then press **Play**. Use **Reader settings** to choose a sentence or paragraph and control **Follow text**. Following is enabled by default and keeps the active passage centered during playback.
- PDF reading text scrolls continuously in the same style as EPUB. The source page numbers and chapter links remain available.
- Use **Space** to play or pause, arrows to move by word, and **Shift** with any arrow to move by sentence. **Shift + comma** (`<`) slows playback and **Shift + period** (`>`) speeds it up. The **Keyboard shortcuts** guide in settings lists the reader keys.
- Select text to reveal the highlighter and note icons. Open **Highlights and notes** in the book rail and choose **All**, **Quotes**, or **Notes** to revisit or manage your annotations. Annotations are saved per book in the current browser. Reopening a local file in that browser restores your last reading position.
- Use **Reader settings** to switch between ORP and centered text, change word size, or set adaptive timing. The playback dropdown also lets you pick a WPM preset.

## Install the Android preview

Use Node 24, JDK 21, Android SDK Platform 36 and Build-Tools 35.0.0. Point `ANDROID_HOME` at the SDK and put its `platform-tools` on PATH. The Gradle wrapper downloads its distribution on first build. From `rsvp-reader/web/` run

```sh
npm ci
npm run android:debug
adb devices
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Enable USB debugging under Developer options, connect a data cable and authorize the computer on the unlocked phone. Wait for the device to show as `device` before installing. Open **RSVP Reader** and choose **Try the sample** in an empty Library to open the read-only Harbor preview or open an EPUB or PDF. Android 7 or newer and an up-to-date Android System WebView are required.

Alternatively, copy the APK to Downloads, open it in Files, allow this source to install apps when prompted, and turn that permission off afterward. Keep the same signing key for updates. Uninstalling erases device-only books and edits. This debug APK is for testing.

Without an API origin the app reads locally. Guest books and notes stay on the device. A server-backed build requires the settings below.

## Packaged client API

Leave `VITE_APP_API_ORIGIN` unset for the website. For the Android bundle, build from `web/` with `VITE_APP_API_ORIGIN=https://reader.example.com npm run android:debug` using your deployment origin without a trailing slash. Set Django's `RSVP_APP_ORIGINS` to the exact WebView origin (for example `https://localhost`) and add that origin to the storage bucket's allowed origins for GET and PUT. Keep the website origin too. Do not add a wildcard.

Android keeps its allauth token and cached identity in native secure storage. Offline sign-out queues server revocation, removes linked local books and retains pending imports, progress and local annotations for the owner. Complete offline conversion and annotation sync remain future milestones. The website retains same-origin cookies and CSRF. Both clients send the expected account ID in `X-RSVP-Account` on signed-in requests. The server requires it on private data writes. Pending progress survives restart in local storage and retries after the same account reconnects.

## Verify

From the project directory, run `uv run --locked python server/manage.py test accounts library reading_state` and `uv run --locked python server/manage.py makemigrations --check --dry-run`. The tests use an in-memory database with the default SQLite configuration. If you opt into PostgreSQL, the role needs permission to create the test database.

From `web/`, run `npm run build`, `npm test`, and `npx playwright install firefox chromium`. Install desktop Google Chrome for the Chrome project. Run `npm run test:e2e` to check the reading flows. Use `RSVP_E2E_USERNAME=1` for the development signup and retry test with a disposable Django database. For the email-based library flows, set `RSVP_USERNAME_SIGNUP=0` on Django and start Django with a disposable S3-compatible bucket whose CORS allows `http://127.0.0.1:4173`. Set `DJANGO_EMAIL_BACKEND=django.core.mail.backends.filebased.EmailBackend`, set `EMAIL_FILE_PATH` to an absolute mail directory, and set `RSVP_E2E_MAIL_DIR` to the same directory for Playwright. The integration run writes disposable accounts and books.

The EPUB and PDF fixtures can be recreated with `uv run --locked python tools/make_fixtures.py`.

## Deploy

1. Set `DJANGO_DEBUG=0`, provide a production secret, and configure `RSVP_DOMAIN`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS`, `DATABASE_URL`, and SMTP in `.env`. Point DNS at the deployment host. Use a PostgreSQL endpoint accessible from the API container.
2. Create a private S3 bucket with public access blocked. Give the API role permission to list that bucket and read, create, or delete objects under `books/`. Keep its credentials server-side. Apply [the CORS example](deploy/s3-cors.json) with the exact app origin and [the conditional-write policy example](deploy/s3-conditional-writes.json) with your bucket name. Use a provider that enforces create-only PUTs with `If-None-Match: *`. Set `RSVP_STORAGE_ORIGIN` to the browser-facing origin that appears in signed URLs.
3. Build and start the app from this directory. The API image installs its Python dependencies from the same `uv.lock` used for local development.

```sh
docker compose build
docker compose run --rm api python manage.py migrate
docker compose run --rm api python manage.py createcachetable
docker compose up -d
```

Caddy serves the Vite build and proxies `/api/` to Django on Gunicorn over the same HTTPS origin. Check SMTP delivery and upload, download, and signed re-upload behavior with the actual production services before release.

See [verification results](VERIFICATION.md) for the fixture and browser matrix.
