# Agent context (EcoBite)

Index for humans and agents extending durable repo guidance.

## Layout

```text
AGENTS.md                 # portable root contract
CLAUDE.md                 # Claude shim → AGENTS.md
.cursor/rules/            # Cursor always-apply + path-scoped rules
principles/               # durable decision rules (frontend / backend / shared)
workflows/                # lean multi-step playbooks
docs/agent/               # this index
```

## Extending

1. **Always-needed fact** → short update to `AGENTS.md` (or prune something else first).
2. **Durable decision rule** → `principles/{frontend,backend,shared}.md`.
3. **Cursor enforcement** → `.cursor/rules/*.mdc` with `alwaysApply` or `globs` (point at principles; don’t duplicate essays).
4. **Reusable recipe** → `workflows/<name>.md` + link from `workflows/README.md`.
5. **Product requirements** → PRD/tech-design docs — **not** here.

## MVP stack reminder

Locked direction: **Three.js (mobile-wrapped)**, low-poly animated glTF on a large sphere, **single autosave**, **mock** food/health attributes. Not Unity. Details live in `AGENTS.md` and `principles/frontend.md`.

## Inspiration (patterns, not copies)

- **AGENTS.md** open format / OpenAI skill routing — portable root + on-demand detail.
- **Firstmate** — one-owner rule; keep root lean; situational detail elsewhere.
- **No-Mistake** — invariants in root; area skills for deep maps (we use `principles/` for greenfield).
- **Lavish** — prefer reviewable artifacts over stale pasted playbooks; point to living owners.
