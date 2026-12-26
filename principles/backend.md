# Backend principles

Durable decision rules for EcoBite services that support the mobile client. **MVP default:** client-local Three.js app with **single autosave** and **local meal and workout records** — introduce backend only when product needs sync, multi-device, accounts, or authoritative simulation.

## When to add backend

- Prefer **client-authoritative local simulation** for MVP (Three.js client owns ticks + visuals).
- Each new service needs a clear mobile client consumer and an offline/degraded story.
- Do not build a general-purpose web admin before the mobile loop is playable, unless explicitly requested.
- Cloud multi-slot saves, accounts, and CMS are **post-MVP** unless explicitly scoped.

## MVP persistence (client-local)

- **Single autosave** only: one durable local slot that resumes diet + world seed/state + sim time.
- Autosave should be debounced and crash-safe (write temp → replace); never block the render loop on disk I/O.
- Do not invent multi-slot cloud sync in MVP “for free.”
- Mock food/health attributes live with client state schemas; keep them versioned so later real models can migrate.

## API design (when a service exists)

- Design for **mobile networks**: small payloads, pagination/cursors, conditional requests (`ETag` / version fields), and idempotent writes.
- Version APIs explicitly (`/v1/...` or equivalent). Breaking changes need a migration path for installed apps.
- Use consistent error shapes (machine-readable code + human message). Never leak stack traces to clients.
- Prefer coarse-grained endpoints that match player actions (e.g. “update diet profile”, “fetch world snapshot”) over chatty resource micro-calls.
- Document auth requirements and rate limits next to the route definition.

## Auth & identity

- Mobile-safe auth only (secure token storage on device; short-lived access tokens; refresh rotation).
- No long-lived secrets in the app binary or repo.
- Authorize every mutating route; treat user IDs from tokens as source of truth — never trust client-supplied “as user X”.
- Plan for account deletion / data export when user data is stored (store-compliance readiness).

## Data & persistence (services)

- Separate **player profile / progress** from **simulation definition** (rules, parameters, content packs / glTF packs metadata).
- Migrations are forward-only and tested; never require manual prod DB edits as the happy path.
- Store units and ecology parameters in explicit schemas so clients and servers cannot silently disagree.
- Back up or export strategies before shipping sync of irreplaceable progress.

## Simulation services (if any)

- Define whether the server is **authoritative**, **validating**, or **advisory** — and keep that contract in one place.
- Determinism: document RNG seeding and tick rules so client replay / debug is possible alongside the Three.js presentation layer.
- Bound CPU/time per request; long sims belong in jobs/queues with progress the mobile client can poll or receive via push.
- Validate diet inputs server-side even if the client already validated — clients are untrusted.
- Log simulation version + parameter set with every persisted world snapshot for reproducibility.

## Observability & ops

- Structured logs with request/user/correlation IDs (no PII in plain logs).
- Health and readiness endpoints for deploy checks.
- Alert on error rate, latency, and queue depth — not only uptime.

## Out of scope

- Mobile rendering / Three.js / gesture UX → `principles/frontend.md`.
- App Store / Play release mechanics → `principles/shared.md`.
- Full product simulation design → PRD / tech design docs.
