# `sessions-blood` — Native Blood Rewrite of `sessions`

A full 1:1 native [Blood](https://blood-lang.org/) implementation of `sessions` covering both the complete **13-tool MCP server** and the **full interactive & batch CLI**, sharing the exact SQLite v14 index (`~/.cache/sessions/index.db`), usage cache (`~/.cache/sessions/usage.db` v5), memory store (`~/.local/share/sessions/memory.db`), and session archive vault (`~/.local/share/sessions/archive/`).

## Features (1:1 CLI + MCP Parity)

- **MCP server (`sessions-blood --mcp`)**:
  - All 13 registered tools: `search_sessions`, `grep_sessions`, `get_session_messages`, `get_session_digest`, `get_handoff_brief`, `get_context_primer`, `get_session_metrics`, `get_activity_digest`, `why_did_this_change`, `get_memory`, `get_memory_sources`, `review_agent_memories`, and `get_memory_recurrence`, plus dynamic `resources/list` & `resources/read` and 4 prompts.
  - 5-second throttled incremental auto-refresh (skipped when `SESSIONS_REFRESH=external`).
  - Hybrid BM25 + NFKC-normalized CJK bigram side-index + optional Ollama/OpenAI/TEI semantic RRF reranking (`session_vectors` Float32 BLOBs).
- **Full CLI**:
  - **Search & interactive picker**: `sessions-blood [query]` with `--here`, `--tool`, `--errored`, `--file`, `--fork`, `--preview <path>`, `--clear-cache`, `--no-color` (`fzf` + native fallback picker, clipboard copy, resume/fork command launch).
  - **Context & handoff**: `context`, `digest`, `continue`, `why <target>`.
  - **Indexing & vault**: `index` (Claude Code, Codex, Pi + `SESSIONS_PI_EXTRA_DIRS`, OpenCode v2/legacy, O1 plugins, optional semantic embedding pass, and automatic vault archival respecting `SESSIONS_ARCHIVE=0`), `vault status`, `vault inspect`.
  - **Memory workflow**: `memory mine`, `pending`, `report`, `documented`, `approve`, `reject`, `snooze`, `merge`, `export`, `import` (portable v1 bundle or `--from pi-hermes|claude|codex|all`).
  - **Usage reports**: `report` (`--today`, `--this-week`, `--this-month`, `--last-month`, `--this-year`, `--month`, `--days`, `--from`/`--to`, `--here`, `--tool`, `--tz`, `--format html|json|both|text`, `--out`, `--stdout`, `--offline`, `--refresh-pricing`, `--no-cache`) with embedded LiteLLM pricing + runtime cache and self-contained interactive HTML dashboard (52-week heatmap, daily spend, stacked weekly model mix, hour/weekday charts, tool/provider/model/project/subagent/session tables, PNG share card).
  - **Year in review**: `wrapped` (`--year`, `--full`/`--reel`, `--tool`, `--tz`, `--extras`, `--roast`/`--no-roast`, `--roast-with`, `--stealth`/`--no-stealth`, `--out`, `--stdout`, `--offline`, `--refresh-pricing`) with 60-col terminal card, stats-only AI roast, and interactive HTML showcase with stealth redaction.
  - **Client wiring & plugins**: `setup [--hooks]`, `uninstall`, `cleanup` (with embedded `plugin/` assets for Claude, Cursor, Codex TOML, and Pi skills), and `plugin list|add|remove` (O1 JSON-RPC 2.0 stdio host + zero-dependency `plugin-bridge.ts`).

## Build, Test & Install

Requires the [Blood toolchain](https://blood-lang.org/) (`blood 0.0.25+`) and system `libsqlite3`.

```bash
cd blood
blood check
blood lint
blood test
blood build sessions_blood.main -o sessions-blood
cd ..
```

From the repository root, install the native binary and plugin bridge:

```bash
mkdir -p ~/.local/bin ~/.local/share/sessions
install -m 755 blood/sessions-blood ~/.local/bin/sessions-blood
install -m 644 blood/plugin-bridge.ts ~/.local/share/sessions/plugin-bridge.ts
```

Override the bridge path at runtime with `SESSIONS_PLUGIN_BRIDGE=/path/to/plugin-bridge.ts` if installed elsewhere.

## Benchmark

From the repository root, run the head-to-head Bun vs Blood MCP parity and latency suite (read-only against live `index.db` via `SESSIONS_REFRESH=external`):

```bash
python3 blood/bench.py
```
