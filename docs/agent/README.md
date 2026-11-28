# Agent context (EcoBite)

Index for humans and agents extending durable repo guidance. Start at root [`AGENTS.md`](../../AGENTS.md).

## Layout

```text
AGENTS.md                      # portable root contract + directory index
CLAUDE.md                      # Claude shim → AGENTS.md
CHANGELOG.agent.md             # last 50 agent-relevant landings
.cursor/rules/                 # Cursor always-apply + path-scoped rules
principles/                    # durable decision rules (frontend / backend / shared)
workflows/                     # lean multi-step playbooks
docs/product/                  # PRD + tech design (product truth)
docs/agent/components/         # living architecture notes per component
docs/agent/pipeline.md         # post-merge auto-update pipeline
.github/workflows/agent-context-update.yml
.github/scripts/update_agent_context.py
```

## Extending

1. **Always-needed fact / index link** → short update to `AGENTS.md`.
2. **Durable decision rule** → `principles/{frontend,backend,shared}.md`.
3. **Cursor enforcement** → `.cursor/rules/*.mdc` (`alwaysApply` or `globs`); point at principles.
4. **Reusable recipe** → `workflows/<name>.md` + link from `workflows/README.md`.
5. **Product requirements** → `docs/product/` (do not paste the PRD into principles).
6. **Architecture snapshot** → `docs/agent/components/<component>.md` (pipeline also prepends recent landings).

## Pipeline scope

- **Active:** mobile frontend component notes + always-on agent changelog.
- **Later:** set `backend.active` in `.github/scripts/agent_context_config.json` when server code exists.
- Details: [`pipeline.md`](pipeline.md).

## MVP stack reminder

Locked: **Three.js (mobile-wrapped)**, low-poly animated glTF on a large sphere, **single autosave**, **mock** food/health attributes. **Not Unity.** Product detail: [`../product/ecobite-prd-and-tech-design.md`](../product/ecobite-prd-and-tech-design.md).
