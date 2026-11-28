# Shared principles

Cross-cutting rules for all EcoBite work (client, services, tooling).

## Naming & structure

- Prefer clear domain names: `diet`, `ecosystem`, `species`, `landUse`, `worldTick` — avoid vague `manager` / `util` dumping grounds.
- Match existing directory conventions once the app scaffold exists; until then, propose a layout in the PR rather than inventing parallel trees.
- User-facing strings are localization-ready (no concatenated sentences that break translation).

## Testing

- Default: automated tests for logic that encodes ecology rules, reducers/selectors, API contracts, and pure transforms.
- UI: component tests for diet controls; keep 3D tests smoke-level until a device lab exists.
- Backend: contract tests for request/response schemas; migration tests for persistence.
- Name the gap: if a change is device-only, list manual checks in the PR (devices, OS versions, gestures, perf).
- Do not merge known-failing tests “temporarily” without an explicit skip reason and owner.

## Security

- Never commit secrets, service account keys, or production dump files.
- Treat all client input as hostile; sanitize and bound sizes.
- Dependency adds need a brief justification; prefer maintained libraries with mobile support.
- Restrict debug/dev menus in release builds.

## Mobile release hygiene

- Keep version/build numbers bumpable in one obvious place (once the project exists).
- Feature flags for incomplete simulation content — avoid shipping half-wired world behaviors silently.
- Changelog / release notes speak to players (what they can see on the sphere world), not only engineers.
- Respect store policies: privacy nutrition labels / data safety forms must match actual collection.
- Crash-free cold start and background/resume are release blockers for Three.js / WebGL-heavy builds.
- MVP persistence is **single autosave**; do not advertise multi-cloud saves until they exist.
- MVP food/health copy must not imply clinical or medical advice (mock attributes only).

## Agent & docs hygiene

- Update `principles/*` when a decision becomes durable; do not bury it only in a PR description.
- Keep `AGENTS.md` as a short **index** (invariants + pointers); link to PRD, principles, workflows, changelog, and component notes.
- Product truth lives in `docs/product/` — cite it; do not paste large PRD sections into agent context. If product intent is unclear, ask — don’t invent lore or mechanics.
- After merges to `main`, the agent-context workflow refreshes `CHANGELOG.agent.md` (last 50) and active component notes under `docs/agent/components/`. Prefer factual keep-in-minds over essays.

## Git & review

- Feature branches + PRs for human/agent feature work; `main` stays releasable.
- **Exception:** the agent-context bot may commit directly to `main` (changelog + component notes only) using `[agent-context][skip ci]`. Do not hand-push unrelated work that way.
- PRs explain user-visible impact and risk (perf, offline, data migration).
- Prefer focused diffs: agent-context-only, product-docs-only, or code — avoid mixing unrelated concerns when practical.
