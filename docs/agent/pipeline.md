# Agent-context auto-update pipeline

## Purpose

After a pull request **merges into `main`**, refresh agent-facing context so the next coding agent sees what just landed without reading the full git history.

## Trigger

Workflow: [`.github/workflows/agent-context-update.yml`](../../.github/workflows/agent-context-update.yml)

- Event: `pull_request` closed on `main` with `merged == true`.
- Runner script: [`.github/scripts/update_agent_context.py`](../../.github/scripts/update_agent_context.py)
- Component map: [`.github/scripts/agent_context_config.json`](../../.github/scripts/agent_context_config.json)

## What it does

1. **Capture** PR number, title, body summary, merge SHA, and changed paths (`gh` / event payload).
2. **Map** paths → components (`mobile` active now; `backend` stubbed).
3. **Prepend** an entry to [`CHANGELOG.agent.md`](../../CHANGELOG.agent.md) (`What` / `Why` / `Keep in mind`); trim to **50** entries.
4. **Revise** [`docs/agent/components/<component>.md`](components/) recent-landing sections for matched **active** components.
5. **Commit** directly to `main` as the Actions bot when there are file changes.

## Loop prevention

| Guard | Behavior |
| --- | --- |
| Trigger shape | `pull_request` merged — bot push to `main` does **not** re-fire this workflow |
| Commit marker | Bot message includes `[agent-context][skip ci]` |
| Author skip | Skip if the merged PR’s head commits are only from `github-actions[bot]` / marked agent-context |
| Path-only skip | If the merged PR touches **only** bot-owned outputs (`CHANGELOG.agent.md`, `docs/agent/components/**` recent sections), skip |
| No-op | If generated content is unchanged, do not commit |

## Scope today vs later

| Component | Now |
| --- | --- |
| `mobile` | Active — updates on mobile/frontend path hits |
| `backend` | Inactive stub — flip `active: true` in config when server code exists |
| Shared agent docs / principles | Changelog entry always; component files only when mapped paths hit |

## Secrets / LLM

Default summarization is **heuristic** (PR title + body excerpt + path buckets). Optional: set repo secret `AGENT_CONTEXT_OPENAI_API_KEY` (or `OPENAI_API_KEY`) to enrich the “Why / Keep in mind” lines via OpenAI-compatible chat completions. Without it, the pipeline still runs.

## Manual override

Agents/humans may edit changelog and component notes in a normal PR. Prefer durable decision rules in `principles/`; keep pipeline outputs factual and short.
