# ADR 001 Web MVP and Android delivery

**Status** Accepted  
**Date** 2026-12-03

## Context

The MVP is a browser reader that presents one word at a time in centered RSVP or with a fixed optimal recognition point (ORP). It needs Unicode-aware tokenization, consistent word timing, and responsive playback controls. A later Android release should reuse the same reading behavior and layout. [RSVP and ORP implementation guide](RSVP-ORP.md)

## Decision

- **Web MVP.** Use **React + TypeScript + Vite**. Build the reader interface and playback controls as React components, with CSS for layout and styling. Implement tokenization, ORP selection, dwell planning, and playback in TypeScript. Use Vite for development and production builds. Its `dist/` output is the static web client for the Django-backed application. Text processing and playback run in the browser. [ADR 003 Backend for accounts and private books](ADR-003-backend-for-accounts-and-private-books.md) · [Vite deployment guide](https://vite.dev/guide/static-deploy.html)
- **Web deployment.** Use one public HTTPS origin. Serve the Vite app at `/` and route `/api/` to Django. This supports browser sessions with CSRF protection. Private book transfers use signed URLs from the object store.
- **Future Android release.** Add **Capacitor** to the same project when Android work begins. Point Capacitor’s `webDir` at `dist/` and package the built reader in the Android WebView. Use Android Studio for the Android build. Connect Android lifecycle events to the shared playback controls so playback pauses when the app goes into the background. [Capacitor setup](https://capacitorjs.com/docs/getting-started) · [Capacitor for Android](https://capacitorjs.com/docs/android) · [App lifecycle API](https://capacitorjs.com/docs/apis/app)

Keep the reading algorithms independent of React and the DOM. React components and Android lifecycle handlers should call the same playback engine.

## Rationale and consequences

React organizes the book view, navigation, and playback controls into components. Scope per-word updates to the playback display so the book view can stay responsive. Sharing the web app between the browser and Android keeps one tokenizer, one timing policy, and one ORP layout.

The Android release adds a native build and device testing. WebView startup and memory use matter separately from steady-state playback. In the reference implementation, the ORP view reads text bounds after updating the word. Profile that layout work if playback shows timing drift or stalls. [Android WebView startup](https://developer.android.com/develop/ui/views/layout/webapps/optimize-webview-startup) · [Browser layout costs](https://web.dev/articles/avoid-large-complex-layouts-and-layout-thrashing)

## Alternatives considered

- **Vanilla TypeScript with Vite.** The runnable reference uses this stack. Its TypeScript reading engine can be reused by the React app. [RSVP and ORP implementation guide](RSVP-ORP.md)
- **Separate origins for the web app and API.** This allows the public endpoints to be hosted independently and adds cross-origin configuration for authenticated browser requests.
- **Installable PWA.** Suitable if Android users only need home-screen installation and a standalone launch. Capacitor is the chosen path for a separately packaged Android release. [PWA installation guide](https://web.dev/learn/pwa/installation/)
- **Separate native Android reader.** Kotlin can provide a native reader screen. It would require a second rendering implementation and cross-platform checks for timing and alignment.

## When to revisit

Before the Android release, compare the same passage and settings in Chrome and the Capacitor WebView on the lowest-end phone you plan to support. Check word dwell variation, visible stalls, cold launch time, and memory. Revisit the Android stack if profiling identifies a persistent WebView bottleneck that prevents the app from meeting a release requirement. Benchmark a small native reader screen before replacing the shared implementation. [Profile Android WebViews](https://developer.chrome.com/docs/devtools/remote-debugging/webviews/)
