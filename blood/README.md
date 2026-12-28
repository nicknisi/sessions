# `sessions-blood`

Native [Blood](https://blood-lang.org/) implementation of the `sessions` MCP server (all 13 tools, dynamic `resources/list`, `resources/read`, and 4 prompts), incremental SQLite v14 indexer (`Claude Code`, `Codex`, `Pi`, `OpenCode`, and plugins), and out-of-process JSON-RPC 2.0 stdio plugin host.

## Build & test

Requires Blood (`0.0.23+`) and system `libsqlite3` (bundled in the macOS SDK; `libsqlite3-dev` on Linux).

```sh
cd blood
blood check
blood lint
blood test
blood build sessions_blood.main -o sessions-blood
```

## Usage

```sh
# MCP stdio server (drop-in replacement for `sessions --mcp`)
./sessions-blood --mcp

# Incremental SQLite v14 index refresh
./sessions-blood index

# For JS/TS plugins, install plugin-bridge.ts under data_dir() (or set SESSIONS_PLUGIN_BRIDGE)
mkdir -p ~/.local/share/sessions
install -m 0755 plugin-bridge.ts ~/.local/share/sessions/plugin-bridge.ts

# Manage out-of-process O1 JSON-RPC plugins (native plugin.json or JS/TS via plugin-bridge.ts)
./sessions-blood plugin add /path/to/plugin
./sessions-blood plugin list
./sessions-blood plugin remove <name>

# Benchmark & parity check against the Bun binary
python3 bench.py
```

## Architecture

- `sqlite.blood` + `shim.c`: thin C FFI wrapper over system `libsqlite3` (full FTS5 `UNINDEXED`, `porter unicode61`, `bm25()`, `snippet()`, WAL) plus POSIX time/timezone helpers.
- `parser.blood` + `extract.blood`: zero-DOM `std.json.Cursor` JSONL parsers and single-pass extractors for Claude Code, Codex, Pi, OpenCode, and normalized plugins.
- `search.blood`: two-phase BM25-first `search_sessions` (fetches FTS5 snippets only for top-K winners) and streaming SIMD-regex `grep_sessions`.
- `indexer.blood` + `opencode.blood`: incremental `(mtime, size)` SQLite v14 indexer with `SESSIONS_PI_EXTRA_DIRS` globs, vault manifest preservation, OpenCode v2/legacy ingestion, and chunked batch pruning.
- `analytics.blood` + `handoff.blood`: `get_activity_digest`, `get_session_metrics`, `get_context_primer`, `why_did_this_change`, `get_handoff_brief`, `identify_own_session`, and `resources/list`.
- `memory.blood` + `memory_extra.blood`: `get_memory`, `get_memory_sources`, `review_agent_memories`, and `get_memory_recurrence` with the secret/injection content scan gate.
- `plugins.blood` + `plugin-bridge.ts`: O1 JSON-RPC 2.0 stdio plugin host with static `plugin.json` manifests (zero spawn overhead during `--mcp` startup), direct TTY passthrough for plugin CLI commands, and a standalone zero-dependency Bun bridge so existing JS/TS `SessionsPlugin` modules work unchanged.
