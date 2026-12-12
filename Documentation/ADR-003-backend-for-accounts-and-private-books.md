# ADR 003 Backend for accounts and private books

**Status** Accepted  
**Date** 2026-12-04

## Context

Readers sign in with an email code, store EPUB and PDF books privately, and resume across devices. An open session can continue offline and retry its progress save on reconnect.

## Decision

Use a single Python backend built with Django and Django REST Framework. Store account, book, preference, and progress records in PostgreSQL. Store book files in private S3-compatible object storage. Use django-allauth Headless for password and verified email-code flows. Authorize each book transfer before issuing a short-lived signed URL.

Keep document rendering, text selection, and RSVP playback in the web client. Use an atomic revision check when saving progress so that a stale retry cannot overwrite a newer saved position.

## Rationale and consequences

Django gives the project a single place for account permissions, library rules, and transactional state changes. Direct file transfers keep large book uploads and downloads out of Django request processing. The backend must verify uploads before listing books as available and test isolation between accounts.

## Alternatives considered

- **FastAPI or Fastify.** Either can support an application-owned API. Django integrates the ORM, migrations, account framework, and internal administration the library needs.
- **Supabase.** Managed authentication, data, and file storage cover the core use case. Django gives the application direct control over upload completion and progress conflict workflows.

## When to revisit

Revisit the backend boundaries if a future release adds server-side document processing or another workload that needs to scale independently.
