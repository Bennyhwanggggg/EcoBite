#!/usr/bin/env python3
"""Update EcoBite agent changelog + component notes after a PR merges to main."""

from __future__ import annotations

import argparse
import datetime as dt
import fnmatch
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
CONFIG_PATH = Path(__file__).resolve().parent / "agent_context_config.json"
RECENT_START = "<!-- agent-context:recent:start -->"
RECENT_END = "<!-- agent-context:recent:end -->"
MAX_RECENT = 12


def load_config() -> dict[str, Any]:
    return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))


def match_glob(path: str, pattern: str) -> bool:
    path = path.lstrip("./")
    if "**" in pattern:
        # pathlib-style: use fnmatch on full path and basename-friendly variants
        return fnmatch.fnmatch(path, pattern) or fnmatch.fnmatch(path, pattern.replace("**/", ""))
    return fnmatch.fnmatch(path, pattern)


def path_matches_any(path: str, globs: list[str]) -> bool:
    return any(match_glob(path, g) for g in globs)


def only_skip_paths(files: list[str], skip_globs: list[str]) -> bool:
    if not files:
        return True
    return all(path_matches_any(f, skip_globs) for f in files)


def affected_components(files: list[str], config: dict[str, Any]) -> list[str]:
    hit: list[str] = []
    for name, spec in config.get("components", {}).items():
        if not spec.get("active"):
            continue
        if any(path_matches_any(f, spec.get("path_globs", [])) for f in files):
            hit.append(name)
    return hit


def summarize_heuristic(title: str, body: str, files: list[str], components: list[str]) -> dict[str, str]:
    body = (body or "").strip()
    # Drop HTML / Cursor footer noise
    body = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    body = re.sub(r"<[^>]+>", "", body)
    lines = [ln.strip() for ln in body.splitlines() if ln.strip()]
    why = next((ln.lstrip("#- ").strip() for ln in lines if len(ln) > 20), "")
    if not why:
        why = f"Landed via merged PR: {title}"
    why = why[:240]

    buckets: dict[str, int] = {}
    for f in files:
        top = f.split("/", 1)[0] if "/" in f else f
        buckets[top] = buckets.get(top, 0) + 1
    top_paths = ", ".join(f"{k} ({v})" for k, v in sorted(buckets.items(), key=lambda x: -x[1])[:8])
    comps = ", ".join(components) if components else "shared/docs"
    keep = (
        f"Touched components: {comps}. "
        f"Top path buckets: {top_paths or '(none)'}. "
        "Re-read AGENTS.md index + component notes before follow-up work."
    )
    what = title.strip() or "Merged changes"
    if files:
        what = f"{what} ({len(files)} files)"
    return {"what": what[:300], "why": why, "keep": keep[:400]}


def summarize_llm(heuristic: dict[str, str], title: str, body: str, files: list[str]) -> dict[str, str]:
    api_key = os.environ.get("AGENT_CONTEXT_OPENAI_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if not api_key:
        return heuristic
    model = os.environ.get("AGENT_CONTEXT_OPENAI_MODEL", "gpt-4o-mini")
    prompt = {
        "model": model,
        "temperature": 0.2,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You summarize merged GitHub PRs for coding agents. "
                    "Reply with compact JSON keys what, why, keep (each one short sentence). "
                    "EcoBite is a mobile Three.js ecosystem game. No BiteSphere naming."
                ),
            },
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "title": title,
                        "body_excerpt": (body or "")[:4000],
                        "files": files[:200],
                        "fallback": heuristic,
                    }
                ),
            },
        ],
        "response_format": {"type": "json_object"},
    }
    req = urllib.request.Request(
        os.environ.get("AGENT_CONTEXT_OPENAI_BASE", "https://api.openai.com/v1/chat/completions"),
        data=json.dumps(prompt).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        content = payload["choices"][0]["message"]["content"]
        data = json.loads(content)
        return {
            "what": str(data.get("what") or heuristic["what"])[:300],
            "why": str(data.get("why") or heuristic["why"])[:240],
            "keep": str(data.get("keep") or heuristic["keep"])[:400],
        }
    except (urllib.error.URLError, TimeoutError, KeyError, IndexError, json.JSONDecodeError, TypeError) as exc:
        print(f"LLM summarize skipped: {exc}", file=sys.stderr)
        return heuristic


def split_changelog_entries(text: str) -> tuple[str, list[str]]:
    """Return (header_including_hr, list of ## entries newest-first)."""
    parts = re.split(r"(?m)^(?=## )", text)
    if not parts:
        return "", []
    header = parts[0]
    entries = [p for p in parts[1:] if p.strip()]
    return header, entries


def prepend_changelog(path: Path, date: str, summary: dict[str, str], pr_number: int | None, limit: int) -> bool:
    original = path.read_text(encoding="utf-8") if path.exists() else (
        "# Agent-relevant changelog\n\nLast **50** entries.\n\n---\n\n"
    )
    header, entries = split_changelog_entries(original)
    pr_bit = f" (PR #{pr_number})" if pr_number else ""
    new_entry = (
        f"## {date} — {summary['what']}{pr_bit}\n\n"
        f"- **What:** {summary['what']}\n"
        f"- **Why:** {summary['why']}\n"
        f"- **Keep in mind:** {summary['keep']}\n\n"
    )
    # Dedup if identical what already top
    if entries and summary["what"] in entries[0][:200]:
        print("Changelog already has similar top entry; skipping prepend")
        return False
    entries = [new_entry] + entries
    entries = entries[:limit]
    # Ensure header has separator
    if "---" not in header:
        header = header.rstrip() + "\n\n---\n\n"
    path.write_text(header + "".join(entries), encoding="utf-8")
    return True


def update_component_notes(path: Path, date: str, summary: dict[str, str], pr_number: int | None) -> bool:
    if not path.exists():
        print(f"Missing component notes: {path}", file=sys.stderr)
        return False
    text = path.read_text(encoding="utf-8")
    pr_bit = f" (PR #{pr_number})" if pr_number else ""
    bullet = f"- **{date}** — {summary['what']}{pr_bit}. {summary['keep']}"
    if RECENT_START not in text or RECENT_END not in text:
        text = text.rstrip() + f"\n\n## Recent landings\n\n{RECENT_START}\n{bullet}\n{RECENT_END}\n"
        path.write_text(text, encoding="utf-8")
        return True
    before, rest = text.split(RECENT_START, 1)
    mid, after = rest.split(RECENT_END, 1)
    lines = [ln for ln in mid.strip().splitlines() if ln.strip()]
    # Avoid exact duplicate top
    if lines and summary["what"] in lines[0]:
        return False
    lines = [bullet] + lines
    lines = lines[:MAX_RECENT]
    new_mid = "\n".join(lines) + "\n"
    path.write_text(before + RECENT_START + "\n" + new_mid + RECENT_END + after, encoding="utf-8")
    return True


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--title", required=True)
    p.add_argument("--body-file", default="")
    p.add_argument("--files-file", required=True)
    p.add_argument("--pr-number", type=int, default=0)
    p.add_argument("--date", default=dt.date.today().isoformat())
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--force-components", default="", help="Comma list; empty = auto from paths")
    return p.parse_args()


def main() -> int:
    args = parse_args()
    config = load_config()
    files = [
        ln.strip().lstrip("./")
        for ln in Path(args.files_file).read_text(encoding="utf-8").splitlines()
        if ln.strip()
    ]
    body = Path(args.body_file).read_text(encoding="utf-8") if args.body_file and Path(args.body_file).exists() else ""

    skip_globs = config.get("skip_if_only_paths", [])
    if only_skip_paths(files, skip_globs) and not args.force_components:
        print("Skipping: merged PR only touches agent-context bot output paths")
        return 0

    if args.force_components:
        components = [c.strip() for c in args.force_components.split(",") if c.strip()]
    else:
        components = affected_components(files, config)

    # Always changelog; component notes only for active hits.
    # If no component paths matched but PR changed principles/AGENTS/workflows/docs/product, still changelog.
    heuristic = summarize_heuristic(args.title, body, files, components)
    summary = summarize_llm(heuristic, args.title, body, files)
    print("Summary:", json.dumps(summary, indent=2))
    print("Components:", components or ["(changelog only)"])

    if args.dry_run:
        return 0

    changed = False
    changelog = ROOT / config["changelog_path"]
    if prepend_changelog(changelog, args.date, summary, args.pr_number or None, int(config.get("changelog_limit", 50))):
        changed = True
        print(f"Updated {changelog}")

    for name in components:
        notes = ROOT / config["components"][name]["notes"]
        if update_component_notes(notes, args.date, summary, args.pr_number or None):
            changed = True
            print(f"Updated {notes}")

    if not changed:
        print("No file changes written")
    # Signal to workflow via exit code is unnecessary; git status decides commit.
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
