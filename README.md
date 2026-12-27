<h1 align="center">sessions</h1>

<p align="center">
  Search and memory across your AI coding sessions.<br/>
  One index over <strong>Claude Code</strong>, <strong>Codex</strong>, <strong>Pi</strong>, and <strong>OpenCode</strong> — fuzzy-find and resume past sessions from the CLI, give agents recall over prior work via MCP, and see where your tokens go.
</p>

<p align="center">
  <a href="https://github.com/nicknisi/sessions/actions/workflows/ci.yml"><img src="https://github.com/nicknisi/sessions/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/nicknisi/sessions/releases/latest"><img src="https://img.shields.io/github/v/release/nicknisi/sessions" alt="Latest Release" /></a>
</p>

## Why

Every AI coding session leaves a transcript behind. Claude Code buries them in `~/.claude/projects/`, Codex and Pi have their own layouts, OpenCode keeps everything in a SQLite database — and everything in them (what you tried, what you decided, what broke) is effectively write-only.

`sessions` builds a full-text search index over all of it and makes that history useful in three ways:

- **Search & resume (CLI)** — fuzzy-find any past session across all four tools, ranked by relevance, and jump back in.
- **Agent memory (MCP)** — agents search your history, pull a repo-scoped context primer when you return to a codebase, and answer "what did I do last week?" via bundled skills.
- **Usage reports** — a token/cost dashboard across tools, models, and projects.

## Install

### Homebrew

```sh
brew install nicknisi/formulae/sessions
```

Or, equivalently:

```sh
brew tap nicknisi/formulae
brew install sessions
```

### npm (macOS, Linux, Windows)

```sh
npm install -g @nicknisi/sessions
```

Or run one-off without installing:

```sh
npx @nicknisi/sessions wrapped
```

### From source

```sh
git clone https://github.com/nicknisi/sessions && cd sessions
bun install && bun run build
```

The compiled binary is at `dist/sessions`. Requires [Bun](https://bun.sh) when building from source. The Homebrew install is a standalone binary — no runtime needed.

### Dependencies

- **fzf** (optional but recommended) — used for fuzzy selection. If fzf is not installed, a built-in numbered list selector is used as a fallback. Install with `brew install fzf`.
- **Ollama** (optional) — enables semantic recall (see below). If Ollama is not running, search stays purely lexical. Install from [ollama.com](https://ollama.com).

### Semantic recall

Search is lexical by default (full-text ranking over titles, paths, commands, and messages). When an embedding endpoint is available, `sessions` adds an **optional** semantic lane that fuses with — never replaces — the lexical results, so a paraphrase like "flaky tests" can surface a session about "intermittent CI failures".

- **Providers**: the lane defaults to [Ollama](https://ollama.com) on `http://localhost:11434` (override with `SESSIONS_OLLAMA_URL`) using `nomic-embed-text` (override with `SESSIONS_OLLAMA_MODEL`; `ollama pull nomic-embed-text` to install it). Set `SESSIONS_EMBED_PROVIDER` to opt into a remote endpoint instead: `openai` for any OpenAI-compatible `/embeddings` API (default `https://api.openai.com/v1`, model `text-embedding-3-small`) or `tei` for [Text Embeddings Inference](https://github.com/huggingface/text-embeddings-inference) (default `http://localhost:8080`, model read from its `/info`). `SESSIONS_EMBED_URL`, `SESSIONS_EMBED_MODEL` (openai only) and `SESSIONS_EMBED_API_KEY` (sent as `Authorization: Bearer`) configure the remote providers; the key is required only for the real OpenAI endpoint, where `OPENAI_API_KEY` is used as a fallback.
- **Absence is first-class**: no endpoint, an unreachable server, the model not pulled, an unknown `SESSIONS_EMBED_PROVIDER`, or a malformed URL all degrade to identical lexical behavior. Nothing is contacted unless a provider is detected or named — there is no flag.
- **Threshold**: `SESSIONS_EMBED_THRESHOLD` (a number in `(0, 1)`) overrides the cosine floor below which a nearest-vector match is ignored; the default is `0.45`. Cosine values are model-specific. With `intfloat/multilingual-e5-small`, unrelated sessions already score about `0.77`–`0.88`, so `0.45` filters nothing. On two small mixed Korean/English corpora I measured, the true paraphrase hit ranked first every time but beat the best unrelated session by only `0.02`–`0.08`, and the bands overlapped across the two corpora, so no single floor separated them (`0.84` missed a true hit on both). Treat it as a per-corpus value to measure for your own model, not a recommended setting.
- **Privacy**: the default Ollama lane contacts only `localhost`; nothing leaves your machine, and no model is bundled in the binary. A remote provider sends the embedded session text (title, first prompt, files touched, and the first few user messages, capped at 2000 characters per session) and your query text to the configured endpoint — and only when you set `SESSIONS_EMBED_PROVIDER` yourself.

## Quick Setup

After installing, run:

```sh
sessions setup
```

This automatically:

1. Copies the plugin and skills to `~/.local/share/sessions/plugin/`
2. Detects which AI tools you have installed (Claude Code, Cursor, Codex)
3. Adds the MCP server config to each tool
4. Registers the plugin so skills are discoverable

```
❯ sessions setup

sessions setup

  ✓ Plugin installed to ~/.local/share/sessions/plugin/
  ✓ MCP server added to Claude Code
  ✓ Plugin registered with Claude Code
  ✓ MCP server added to Cursor
  ✓ Plugin registered with Cursor

  Skills available:
    /context           Context primer for the current repo
    /weekly-summary    Summarize your past week's AI sessions
    /standup           Yesterday + today activity for standups
    /recall            What did I do on a specific project?
    /session-metrics   Usage dashboard with tool breakdown
    /session-reflect   Reflect on prompting, corrections, and delegation
    /memory            Triage durable facts mined from past sessions

  Run `sessions setup` again after upgrading to update skills.
```

After upgrading sessions (e.g., `brew upgrade sessions`), run `sessions setup` again to update the skills to the latest version.

To remove the plugin, the MCP config, and the SessionStart hook: `sessions uninstall`. It removes only what the installer created — durable data in `~/.local/share/sessions` (the memory store and the transcript archive) is left alone.

## CLI: search & resume

```sh
sessions                     # Browse all sessions with fzf
sessions <query>             # Full-text search across session content
sessions --here              # Scope to current git repo only
sessions --tool claude       # Filter to Claude Code sessions only
sessions --errored           # Only sessions that hit an error
sessions --file src/auth.ts  # Only sessions that touched this file
sessions context             # Print a context primer for the current repo
sessions why <target>        # Why does this code exist? Correlate it to past sessions
sessions continue [<session>] # Pick a session back up in any agent, against today's code
sessions digest <session>    # Print one session's arc as compact markdown
sessions report              # Usage report (HTML dashboard, opens in browser)
sessions memory mine         # Mine past sessions for durable facts (JSON on stdout)
sessions memory mine --since-last # ...only transcripts changed since the last mine
sessions memory report       # Recurrence report: violations, repeats, fuzzy paraphrase pairs
sessions memory pending      # Count + preview the candidates awaiting triage
sessions memory approve <id> # Keep a mined candidate as a durable memory
sessions memory approve <id> --always-on          # ...and exempt it from topic filtering
sessions memory approve <id> --no-always-on       # ...or explicitly revoke that exemption
sessions memory approve <id> --scope group:authkit # ...and scope it to a project group
sessions memory approve <id> --scope repo:.        # ...or bind it to this repo (imports arrive unbound)
sessions memory reject <id>  # Dismiss a candidate; it stops being emitted
sessions memory snooze <id>  # Hide a candidate without rejecting it
sessions memory merge <id> <id>...  # Fold paraphrases into the first id
sessions memory export       # Write approved memories as a portable bundle (JSON)
sessions memory import <p>   # Merge another author's bundle in as candidates
sessions memory import --from pi-hermes  # ...or import another agent's memory store
sessions vault status          # Durable transcript archive: counts, bytes, vault-only sessions
sessions vault inspect <target>  # One archived session by original path or session id
```

### Options

| Flag / Command                  | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `context`                       | Print a markdown context primer for the current repo (see [Context primer](#context-primer))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `digest <session>`              | Print one session's arc as compact markdown (~8k chars): each genuine user turn with its exchange's final assistant reply. Accepts a JSONL file path or a session id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `continue [<session>]`          | Pick a past session back up in any agent with a brief of its arc, whether its work landed, and what changed since in the files it touched (see [Continue](#continue-pick-up-where-a-session-left-off)). `--in <tool>` picks the agent; `--print` prints the brief                                                                                                                                                                                                                                                                                                                                                                                      |
| `why <target>`                  | Explain why code exists by correlating a file, `path:line`, commit-ish, or free-text topic to the AI sessions behind it (see [Why](#why-explain-code)). Read-only on git and the index                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `report`                        | Generate a usage report (see [Usage reports](#usage-reports))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `memory mine`                   | Mine past sessions for durable facts worth remembering and print the candidate batch as JSON. `--repo <path>` scopes to one repo container (default: the current repo); `--all` mines every repo; `--since-last` mines only transcripts whose mtime or size changed since the previous mine, so a repeat run over an unchanged corpus emits an empty batch                                                                                                                                                                                                                                                                                             |
| `memory report`                 | Read-only recurrence report over the memory store: VIOLATIONS (approved memories still being re-corrected after their `lastSeen` date), REPEATS (corrections spanning sessions and dates that were never triaged), and FUZZY (middling-similarity paraphrase pairs to confirm in `/memory`). `--repo <path>` / `--all` scope the report like `mine`; `--since YYYY-MM-DD` filters cluster evidence; `--json` emits the machine-readable batch; `--no-snapshot` skips appending to the trend history. Each run appends a dated snapshot to `~/.local/share/sessions/memory-recurrence-snapshots.jsonl`, and the TREND section shows deltas between runs |
| `memory pending`                | Print the untriaged backlog as JSON: the true candidate count plus the first five texts. Reads the store only — it never mines, which is what makes it cheap enough for `/weekly-summary` to call                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `memory <action>`               | Record a triage decision by the `id` from the mine's batch: `approve <id>`, `reject <id>` (never emitted again), or `snooze <id>` (hidden until the snooze expires **and** a later `merge` adds a phrasing that was not there before). `approve` also takes `--always-on` (budgeted — see [Topic filtering and standing constraints](#topic-filtering-and-standing-constraints)), `--no-always-on` to explicitly revoke it, `--scope group:<name>` — see [Project groups](#project-groups) — and `--scope repo:<path>`, which binds a memory to one repo (the path is resolved to its repo container, so any worktree or subdirectory of it works)     |
| `memory export`                 | Write approved memories as a portable JSON bundle on stdout; `--out <path>` writes a file. Approved records only, with session paths and repo paths stripped — no local paths leave the machine                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `memory import <path>`          | Merge a bundle from another author in as candidates to triage. Never lands as approved and never overwrites your own approve/reject decisions. A `repo`-scoped memory arrives with no repo key — export strips local paths — so bind it to one of your repos when you approve it: `--scope repo:.`. Import says how many need it                                                                                                                                                                                                                                                                                                                       |
| `memory import --from <source>` | Import the durable facts another agent on this machine has stored, as candidates to triage: `pi-hermes` (its structured store, or MEMORY.md/USER.md/failures.md), `claude` (global and repo CLAUDE.md/AGENTS.md plus the per-project memory store), or `all`. `--repo <path>` sets the repo context (default: cwd). Long consolidated entries split at their own sentence boundaries to fit the memory band; entries already in the store count as known, not duplicates. `codex` stores hold command permissions, not facts, so it imports nothing. See [Other agents' memory stores](#other-agents-memory-stores)                                    |
| `vault status`                  | Report on the durable transcript archive: per-tool counts, total bytes, and how many archived sessions are vault-only (their source file is gone). See [Transcript vault](#transcript-vault)                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `vault inspect <target>`        | Show one archived session by its original file path or session id: the manifest entry plus whether the session is live, archived, or both                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `setup`                         | Install plugin and configure MCP for detected tools (`--hooks` opts into auto-injection)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `uninstall`                     | Remove plugin, MCP config, and the SessionStart hook from all tools. Durable data in `~/.local/share/sessions` (the memory store and the transcript archive) is preserved                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `cleanup`                       | Full reset: uninstall plugin + clear search index. The transcript archive is untouched — a cleared index rebuilds from the vault                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `--here`                        | Scope to the current git repo (default: all projects)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `--tool <name>`                 | Filter by tool: `claude`, `codex`, `pi`, or `opencode`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `--errored`                     | Only show sessions that hit an error                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `--fork`                        | Copy a command that forks the picked session (new session, same history) instead of resuming it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `--file <path>`                 | Only sessions that touched or read this path (substring match; repeatable — every path must match). Newest first when no query is given                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `--mcp`                         | Start as an MCP server (stdio transport)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `--clear-cache`                 | Remove the search index (rebuilds on next use)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `--no-color`                    | Disable colored output                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `-h`, `--help`                  | Show help                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

### Browsing

With no arguments, `sessions` scans all session directories, extracts the first user prompt from each conversation, and pipes the results into fzf for fuzzy selection:

```
● my-project       claude  today     Refactor the auth middleware to use JWT
● my-project       pi      2d        Help me debug the flaky integration test
● api-server       codex   1w        Add rate limiting to the /api/v2 endpoints
○ old-project      claude  2025-03   Set up the initial project structure
```

- **●** (green) — the project directory still exists
- **○** (red) — the project directory has been deleted

### Searching

Pass a query to run a full-text search across all sessions:

```sh
sessions "rate limit"
```

The CLI uses the same search index as the MCP server: results are ranked by relevance (BM25) rather than recency, matching uses porter stemming (`refactor` matches `refactoring`), and multi-word queries match sessions containing _any_ of the terms with the closest matches first. Search covers both your messages and the assistant's replies; system-injected content (`<system-reminder>`, etc.) is stripped from your messages so you only match what you actually typed. Search is message-granular: each matching session is shown with the best-matching message's snippet and its `msg#N` index, then piped into fzf.

Korean, Japanese and Chinese text is searchable too. The main index splits on spaces and punctuation, which leaves an unspaced run of Han, Kana or Hangul as one token (searching `검색` would miss `검색을`, and `検索` would miss `全文検索機能`). So text that contains CJK is also indexed as overlapping two-character sequences in a side index, and a query is matched against both. This adds hits and drops none, and a corpus without CJK text is indexed and searched exactly as before. A one-character query matches words that begin or end with it. There is no word segmentation, so a short word can also match inside an unrelated longer one that contains the same two characters, and ranking across the two indexes is approximate. On a synthetic corpus where half the sessions mixed Korean, Japanese and Chinese with English, the index file grew from 10,428 KB to 18,160 KB; on an English-only corpus it went from 9,216 KB to 9,256 KB.

### After selection

When you pick a session, `sessions` displays the resume command and copies it to your clipboard:

```
  my-project (claude)
  Refactor the auth middleware to use JWT

  cd /Users/you/Developer/my-project && claude --resume abc123
  (copied to clipboard)
```

Each tool resumes directly: `claude --resume <id>`, `codex resume <uuid>`, `pi --session <file>`, `opencode --session <id>`. Pass `--fork` to copy a command that forks the session instead (a new session with the same history, leaving the original untouched): `claude --resume <id> --fork-session`, `codex fork <uuid>`, `pi --fork <file>`, `opencode --session <id> --fork`. To carry a session into a _different_ agent, use [`sessions continue`](#continue-pick-up-where-a-session-left-off).

## Continue: pick up where a session left off

Resuming a session replays its transcript as if the code froze when it ended. Come back a week later and the agent trusts file contents that have since changed. `sessions continue` starts a **new** session instead, in any agent, whose first prompt is a bounded brief (~3k tokens):

- **What happened**: the session's digest, with each exchange's message index for drilling in.
- **Whether its work landed**: commits touching its files authored during the session or within two hours of it, or a warning that none did.
- **What changed since**: for every file it edited, the commits that touched it afterwards, uncommitted edits in the checkout now, and deletions. Files it only read are flagged when they have moved too.
- **Standing memory** for the repo, and an instruction to re-read moved files and report status before changing anything.

```sh
sessions continue                    # the newest session in this repo
sessions continue <session>          # a transcript path, session id, or bare Pi/Codex uuid
sessions continue <session> --in codex   # carry a Claude Code session into Codex (or claude, pi, opencode)
sessions continue <session> --print  # print the brief instead of launching
```

It launches in the session's directory when that still exists, otherwise the current one, and prints the brief instead of launching when stdin or stdout isn't a terminal. Git is read-only here too: `log`, `diff`, and `ls-files`. Agents get the same brief from the MCP tool `get_handoff_brief`, so "continue the session where we fixed the parser" works from inside any agent.

## Why: explain code

`sessions why <target>` answers "why does this code exist" by correlating a git commit to the AI coding sessions that produced it. It is **read-only** on both sides: git is consulted with `log`/`blame`/`show` only, and nothing is ever written to any repository — no hooks, no trailers, no branches.

```sh
sessions why src/cache.ts          # commits that last touched a file, and their sessions
sessions why src/cache.ts:142      # the commit that last changed one line (git blame)
sessions why HEAD~2                 # one commit and the sessions that produced it
sessions why "jwt auth refactor"   # sessions in this repo matching a topic (no git)
sessions why src/cache.ts --json   # emit the structured evidence as JSON
```

**Forms.** The target is a file path (optionally `path:line`), a commit-ish (sha, tag, `HEAD~n`), or free text. A path resolves to the commit that last touched it (or, with a line, the commit that last changed that line via `git blame`); a commit-ish resolves directly; free text searches this repo's sessions with no git at all.

**Confidence.** Each correlated session is tagged `files+time` (it edited the committed files inside its time window) or `time-only` (same repo and window, no file overlap). Results carry the commit (subject, author time, files, trailers), per-session excerpts, an overlapping-files list, and a ready-to-run resume command. An empty result is a result, not an error.

The same correlation is exposed to agents as the read-only MCP tool `why_did_this_change` and the `/why` skill.

## Agent memory

`sessions` includes an [MCP](https://modelcontextprotocol.io/) server that gives AI agents searchable access to your past conversations — across every tool, not just the one they're running in. `sessions setup` configures it automatically; for manual setup, add to your MCP configuration (e.g., `~/.claude/.mcp.json`):

```json
{
  "mcpServers": {
    "sessions": {
      "command": "sessions",
      "args": ["--mcp"]
    }
  }
}
```

### MCP tools

The MCP server exposes thirteen tools. `search_sessions` and `grep_sessions` leave out the calling agent's own live session when they can identify it (Claude Code's session id, or the lone session of the caller's agent that started alongside the server):

| Tool                    | Description                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_sessions`       | Ranked, top-k search across sessions by keyword; each result includes snippets, files/commands, an errored flag, a resume command, and `messageHits` — the specific matching messages (index, role, snippet). `files` and `commands` are capped at 10 and 5, with `fileCount`/`commandCount` reporting the true totals. A `files` filter answers "which sessions touched this file?" (newest first) |
| `grep_sessions`         | Exhaustive literal-or-regex match over every indexed message — for "every time I said X", counts, or exact patterns where ranked search would miss some. Returns `totalHits`/`totalSessions` and hit snippets; each hit's `msgIndex` feeds `get_session_messages` directly                                                                                                                          |
| `get_session_messages`  | Retrieve messages from a specific session, paginated by offset and limit — pass a `messageHits[].index` from search (or a `grep_sessions` hit's `msgIndex`, or an `exchanges[].index` from the digest) as the offset. `include_tools` annotates each turn with the assistant's tool calls                                                                                                           |
| `get_session_digest`    | The arc of one session in a single bounded call (~2k tokens): every genuine user turn paired with its exchange's final assistant reply. Long sessions elide middle exchanges, never the ends                                                                                                                                                                                                        |
| `get_handoff_brief`     | Everything needed to continue a past session against today's code in one bounded call: its digest, whether its work landed, what changed since in the files it touched, and the repo's memory, as markdown plus structured `drift`. The MCP face of [`sessions continue`](#continue-pick-up-where-a-session-left-off)                                                                               |
| `get_activity_digest`   | Compact digest of sessions in a date range, grouped by day and project — for weekly summaries                                                                                                                                                                                                                                                                                                       |
| `get_session_metrics`   | Usage metrics for a date range: tool/project breakdown, daily activity, active hours                                                                                                                                                                                                                                                                                                                |
| `get_context_primer`    | Repo-scoped primer (recent sessions in detail + older headlines) for re-injecting prior work                                                                                                                                                                                                                                                                                                        |
| `why_did_this_change`   | Correlate a file, `path:line`, commit-ish, or free-text topic to the AI sessions behind it. Returns the resolved commit (subject, author time, files, trailers) and the sessions that produced it, each tagged `files+time` or `time-only`, with excerpts and a resume command. Read-only on git and the index — never writes to any repository                                                     |
| `get_memory`            | Approved standing instructions and durable facts for this repo, its project groups, and cross-repo workflow rules — a bounded set of short sentences to read before starting a task. An optional `topic` narrows the result to what is relevant to the task at hand; memory approved with `--always-on` are returned regardless and come first                                                      |
| `get_memory_sources`    | Inventory every memory store the agents on this machine keep — pi-hermes-memory, Claude Code's global/per-project memory and CLAUDE.md/AGENTS.md files, Codex's rules and goals — with entry counts, durable-fact counts, and last-updated dates. Pure discovery for "what does each agent know?"                                                                                                   |
| `review_agent_memories` | Read the CONTENTS of those stores with provenance: source agent and store, scope, a durable flag (importable fact vs audit-only material), and a `similarTo` flag when an entry substantially overlaps a memory sessions already holds. Secret/injection text is withheld with a count. Filter by `agent`, narrow by `topic`; capped at 50 entries with `total`/`truncated` reporting the rest      |
| `get_memory_recurrence` | Read-only recurrence report over the memory store: VIOLATIONS (approved memories re-corrected after their `lastSeen` date), REPEATS (corrections spanning multiple sessions and dates that were never triaged), and FUZZY (middling-similarity paraphrase pairs for human confirmation). Each finding carries session links. `repo` defaults to the current repo; `all` crosses repos               |

Together these support the recall flow the bundled skills teach: `search_sessions` (ranked) or `grep_sessions` (exhaustive) localizes the hit to a message, the digest gives a session's whole arc in one call, and targeted message reads expand only the exchanges that matter — no paging full transcripts.

The `get_activity_digest` tool supports a `detail` parameter: `"compact"` (default) returns topics and file paths only, `"highlights"` adds first and last user messages for substantive sessions (best for summaries), and `"full"` includes all user messages per session.

### Skills

The plugin bundles skills that compose the MCP tools (and, for `/memory`, the CLI) into repeatable workflows:

| Skill              | Trigger                                                        | What it does                                                                                                    |
| ------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `/context`         | "what was I doing here", "catch me up"                         | Repo-scoped primer: prior decisions, dead ends, the open thread                                                 |
| `/recall`          | "what did I do on [project]"                                   | Searches by topic or file, digests the best candidates, expands only the matched exchanges                      |
| `/standup`         | "standup", "what did I do yesterday"                           | Yesterday + today in compact format, terse bullets for Slack                                                    |
| `/weekly-summary`  | "summarize my week", "weekly recap"                            | Fetches full digest for the past 7 days, writes structured report, then nudges toward any new memory candidates |
| `/session-metrics` | "session stats", "which tool do I use most"                    | Tool/project breakdown, daily activity, active hours heatmap                                                    |
| `/session-reflect` | "reflect on my workflow", "why do I keep correcting the agent" | Cited interaction patterns and workflow experiments, with no automatic memory or instruction changes            |
| `/memory`          | "triage memory", "review memory"                               | Runs the mine, clusters paraphrases, merges them, and walks approve / reject / snooze                           |

Skills work with Claude Code, Cursor, Codex, and any agent that supports the skills.sh format.

### Project groups

A memory's scope is normally derived: a fact seen in one repo container is `repo`-scoped, one seen across unrelated containers is `workflow`-scoped. A **project group** is the tier in between — a fact true of several related repos, but not of everything.

Group membership cannot be derived from your session history, so it comes from a config file at `~/.local/share/sessions/groups.json` (or `$SESSIONS_DATA_DIR/groups.json`). Nothing writes it for you; create it yourself:

```json
{
  "groups": {
    "authkit": ["~/Developer/authkit-*"],
    "workos-cli": ["~/Developer/cli/*"]
  }
}
```

Each group maps a name to a list of path globs matched against the resolved repo container. `~` expands to your home directory, and a subdirectory of a match counts as a member — working in `~/Developer/authkit-session/packages/core` puts you in `authkit`.

Then assign a group at triage time:

```bash
sessions memory approve <id> --scope group:authkit
```

The file is never read from inside a repo, and it is never required. If it is missing, malformed, or does not mention a memory's group, retrieval quietly degrades to repo-plus-workflow rather than failing — but that also means a group memory with no matching config is silently never returned, so check the file if a group memory is not showing up.

### Topic filtering and standing constraints

`get_memory` takes an optional `topic`. When present, the returned set is narrowed to memory whose text overlaps the topic, so an agent about to work on authentication does not spend context on your build conventions. Omitting `topic` returns everything, exactly as before.

Some facts must never be filtered out — "canary is the mainline branch" has to reach the agent whether or not the task description mentions branching. Approve those with `--always-on`:

```bash
sessions memory approve <id> --always-on
```

An always-on memory is returned for every topic and sorts first, so an agent that truncates drops the conditional tail rather than the invariants. It still respects state and scope: rejected, snoozed, and out-of-scope memories are never returned. Approving again without the flag does not clear it — omission is not a decision; clearing takes an explicit `--no-always-on`.

The set is budgeted: at most 20 always-on memories totalling 2,000 characters. The cap is what keeps the flag's promise credible — standing constraints only cut through if there are few enough of them to always be read — so a grant past it is refused with instructions to free a slot (`--no-always-on`). A store already over budget (hand-edited, or written before the cap existed) is still served in full, and `get_memory` says so: truncating a standing constraint would be exactly the silent suppression the flag exists to prevent.

### Content scanning

Memory text is scanned at every boundary it can cross. Secret material (API keys, tokens, private-key blocks), prompt-injection phrasing ("ignore previous instructions…"), and invisible Unicode characters never enter the store or reach an agent: the mine drops the turn, `import` withholds the record and says so on stderr, `approve` refuses with the finding named, and `get_memory` withholds any pre-existing approved row while reporting its id — so you can `reject` it or re-approve a clean rephrasing with `--as`. The withheld text itself is never served, not even in the warning.

Facts _about_ secret handling are deliberately not flagged — "set `DATABASE_URL` through doppler, never in `.env`" and "never pipe `$GITHUB_TOKEN` through curl" are exactly the memories worth keeping. The scanner matches secret material and hijack phrasing, not secret vocabulary: a prohibition legitimately names the thing it prohibits.

### Other agents' memory stores

Sessions are only half of what an agent remembers. Each harness also keeps its own store beside the conversation, and if you hop between agents those stores scatter: pi-hermes-memory writes a categorized SQLite store plus `MEMORY.md`/`USER.md`/`failures.md`; Claude Code injects a global `~/.claude/CLAUDE.md`, per-repo `CLAUDE.md`/`AGENTS.md` files, and a per-project `memory/` directory; Codex records command-permission rules. Three surfaces make them visible and portable, all read-only against the source stores:

- **`get_memory_sources`** (MCP) inventories every store it can see for the current repo: what it is, how many entries it holds, how many of those are durable facts, and when it was last updated. This is the "what does each agent know about me?" answer.
- **`review_agent_memories`** (MCP) reads their contents with provenance. Every entry carries its source agent and store, a sessions-style scope, and a `durable` flag — `true` for standing facts (importable), `false` for audit-only material like Codex's allow/deny rules or Claude's agent research notes. Entries that substantially overlap a memory sessions already stores are flagged in `similarTo`, so redundancy and near-conflicts between agents are visible. The content scanner gates this surface too: flagged text is withheld with a count, never served. These entries are untriaged source material, not binding instructions — `get_memory` remains the binding surface.
- **`sessions memory import --from <pi-hermes|claude|all>`** (CLI) lands another store's durable facts in your own store as candidates, through the same gates as a bundle import: the text band, the content scan, and candidate-until-approved. Long consolidated entries (pi-hermes averages ~1,100 characters per row) split at their own enumeration and sentence boundaries to fit the 240-character band; fragments that can't be reshaped are counted, never silently dropped. Entries already in the store are reported as known, and a pi-hermes fact recorded against a bare project name arrives unbound — bind it with `approve <id> --scope repo:.` like any import.

The workflow this enables: switch agents for a project, run `get_memory_sources` to see what the old harness learned, `review_agent_memories` to audit it, and `memory import --from` to carry the facts worth keeping — then triage with `/memory` as usual. Codex keeps permission decisions rather than facts, so `--from codex` reports that and imports nothing.

### Context primer

When you return to a codebase, the primer answers "where did I leave off?" — recent sessions in detail, older ones as headlines, including the branch you were on and the last exchange of each session. It's available three ways:

- **On demand from an agent** — the `/context` skill or the `get_context_primer` MCP tool
- **On demand from the shell** — `sessions context` prints it as markdown (`--full` widens detail; `--limit`/`--days`/`--tool` filter; `--worktree` narrows to the current worktree; `--out <path>` writes to a file)
- **Automatically at session start** — opt-in, below

#### Auto-injecting context at session start (opt-in)

You can have a small primer injected automatically at the start of every Claude Code session via a [SessionStart hook](https://docs.claude.com/en/docs/claude-code/hooks):

```bash
sessions setup --hooks    # enable auto-injection (Claude Code)
```

Run without `--hooks` and `setup` will ask interactively (when on a TTY); it is **off by default** because it costs a small number of tokens on every session. The hook runs `sessions context --hook` — a tiny primer (the 3 most recent sessions for the current repo). In a fresh repo with no history, or outside a git repo, it injects nothing and never blocks session start.

To turn it off, run `sessions uninstall` (which also removes the plugin and MCP config). The hook lives in `~/.claude/settings.json` under `hooks.SessionStart`; enabling and disabling preserve any other hooks you have configured.

> Codex and Cursor are not yet supported — their session-start hook contracts are still being confirmed. The hook also requires `sessions` to be on your `PATH` at session start.

## Usage reports

`sessions report` reads your local Claude Code, Codex, Pi, and OpenCode logs and produces a token/cost usage report. By default it renders a self-contained HTML dashboard and opens it in your browser; JSON is available for piping and `--format text` prints a summary straight to the terminal.

```sh
sessions report                              # HTML dashboard, opens in your browser
sessions report --format text --today        # quick terminal summary
sessions report --out ./report.html          # save the dashboard instead of opening it
sessions report --format json --stdout       # print JSON to stdout (for piping)
sessions report --days 30 --tool claude      # last 30 days, Claude Code only
sessions report --this-month                 # current month to date
sessions report --month 2026-05              # a specific calendar month
sessions report --here                       # current project only
```

Parsed transcripts are cached against their mtime and size, so only what changed is re-read; a bounded period additionally skips files last written before the window. Pass `--no-cache` to force a full read.

The selected period is shown prominently at the top of both outputs (and in the JSON `period`).

### Report options

| Flag                                                                        | Description                                                                                                                                     |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `--format json\|html\|both\|text`                                           | What to emit. Default `html`. `text` prints to stdout and writes no file.                                                                       |
| `--out <path>`                                                              | Save output instead of opening in the browser. For `both`, a directory → `usage-report.json` + `report.html`; for a single format, a file path. |
| `--here`                                                                    | Restrict to the current project.                                                                                                                |
| `--from YYYY-MM-DD` / `--to YYYY-MM-DD`                                     | Inclusive local-date range. Default: all time.                                                                                                  |
| `--days N`                                                                  | Last `N` days (instead of `--from`/`--to`).                                                                                                     |
| `--today` / `--this-week` / `--this-month` / `--last-month` / `--this-year` | Convenience presets that resolve to a date range.                                                                                               |
| `--month YYYY-MM`                                                           | A specific calendar month.                                                                                                                      |
| `--tool claude\|codex\|pi\|opencode`                                        | Restrict to one tool. Default: all four.                                                                                                        |
| `--tz <IANA>`                                                               | Timezone for day/hour bucketing. Default: `$TIMEZONE`, else `America/Chicago`.                                                                  |
| `--stdout`                                                                  | Print the JSON to stdout and skip the JSON file (HTML is still written if requested).                                                           |
| `--offline`                                                                 | Skip the pricing refresh; use cached/embedded pricing data.                                                                                     |
| `--refresh-pricing`                                                         | Force a pricing refresh even if the cache is fresh.                                                                                             |
| `--no-cache`                                                                | Bypass the incremental parse cache and re-read every transcript.                                                                                |

### What's in the report

Both outputs are built from the same data:

- **Summary** — total cost, tokens, sessions, messages, active days, current/longest streak, peak hour, and most-used model.
- **Pace** — spend per active day, a straight-line projection to the end of the period, and the equally long window immediately before it. Only for a bounded period; an all-time report has nothing to pace against.
- **Cache** — hit rate, read and write volume, and what the prompt cache saved against uncached input rates.
- **Breakdowns** — by tool, provider, model, and project.
- **Weekly trend and model mix** — cost per week, and cost per week stacked by model, so a shift between models is visible while it happens.
- **Subagents** — spend by dispatched agent type with the cost of a single dispatch of each, plus the costliest individual dispatches. Roughly half of a heavy Task user's tokens land here; they are counted in every total above, and this says who spent them.
- **Sessions** — the distribution of session spend (median, p90, max across every session), and the most expensive ones named with their title or opening prompt, pulled read-only from the search index when one exists.
- **Daily series** — per-day tokens/cost/sessions/messages with an hourly histogram.
- **Insights** — a weekly trend plus hour-of-day and weekday activity profiles.

In the HTML, every stat, section heading, and table column explains itself on hover — what is counted, what is excluded, and what the cost is an estimate of.

The JSON is a sessions-owned `UsageReport` (`{ "generator": "sessions", "version": 1, ... }`). The HTML is fully self-contained (inline SVG charts, no external assets) and adapts to light/dark.

Cost is estimated from [LiteLLM](https://github.com/BerriAI/litellm) pricing data, fetched at most once per day and cached locally, with an embedded snapshot as the offline fallback — a failed fetch never blocks the report. Pi sessions use the cost recorded in their own logs; OpenCode sessions use their recorded cost when present (Anthropic) and fall back to estimated pricing otherwise (OpenAI). A model with no published price is billed at the newest rate in its own family and flagged as an estimate in the report; one in no known family is counted at `$0`, loudly. Token totals exclude cache reads (replayed context, mostly free reuse).

## Wrapped

`sessions wrapped` turns your year of AI coding into a scroll-through story and opens it in your browser: hidden `<thinking>` confessions behind your back, your beg-to-thank ratio and Irish goodbye rate, 15-minute rebounds between rival agents, caveman one-word commands vs wall-of-text manifestos, tokens, estimated API-rate spend, streaks, rhythm, and your coding personality. On every slide (and in the final master Share Studio), export full-graphic **Braun Swiss × Hardware** PNG cards (**Spec Sheet**, **4-Key Pad**, **Caught On Tape**, **Movie Poster**, **Job Title**, and **Toxic Friend**) in **Bone**, **Slate Dark**, or **Signal Invert** finishes across **4:5 Feed** (`1080×1350`, default), **16:9 X**, **1.91:1 LinkedIn**, or **9:16 Story**, with Zine censor bars hiding private repos by default and 1-click cycling through your real verbatim quotes and bespoke AI awards. **Stealth Mode** is ON by default for exported PNGs and captions (hiding private repo and file names behind NDA redaction bars with a 1-click reveal toggle). Every image carries `npx @nicknisi/sessions wrapped` so anyone who sees it can run their own.

No install needed (macOS, Linux, and Windows):

```sh
npx @nicknisi/sessions wrapped
npx @nicknisi/sessions wrapped --year 2025
```

No Node.js? Use the checksum-verified shell fallback (macOS / Linux):

```sh
curl -fsSL https://sessions.engineering/wrapped | sh
curl -fsSL https://sessions.engineering/wrapped | sh -s -- --year 2025   # pass options after --
```

With `sessions` installed:

```sh
sessions wrapped                     # this year, fast AI verdict on by default (<=25s, fails open)
sessions wrapped --no-roast          # deterministic slides without an AI roast
sessions wrapped --offline           # purely offline (skips AI roast and pricing refresh)
sessions wrapped --no-stealth        # include real repo/file names on share cards and roast digest
sessions wrapped --reel              # open on the condensed highlight reel instead of every slide
sessions wrapped --year 2025         # a past calendar year
sessions wrapped --stdout            # the underlying JSON, for piping
sessions wrapped --extras roast.json # inject your own extra slides
```

Before the browser opens, a screenshot-sized summary card prints in the terminal right away (~3s on a warm cache). The page opens with the full story deck ready to tap, click, scroll, or arrow through like stories (pass `--reel` if you want the condensed highlight cut).

The fun slides are **dynamically selected**: every candidate stat is scored for how notable it is in _your_ data, and only the top ones render — a daylight coder never sees a 3 AM slide. All stats are computed locally from your event logs and search index; on interactive runs the optional AI roast sends only a redacted stats-only digest to an agent CLI you already have installed (`--no-roast` or `--offline` skips it completely). Because AI tools prune old transcripts, the page discloses when its data starts if that's later than January 1. Token and cost math match `sessions report` exactly.

### Fast AI verdict (default on, fails open)

By default on interactive runs, `sessions wrapped` hands a compact, **stats-only** digest (with private repo and file names redacted unless `--no-stealth` is set, and never raw transcript prose) to an agent CLI you already have installed (`claude`, then `codex`, then `pi` — override with `--roast-with <tool>`). It runs with stripped, ephemeral, low-latency flags (no tools, no MCP, no persisted session, low effort / fast model) under a **25-second hard timeout** while your terminal summary card is already on screen. Every model-written line is stamped `"improvised by <tool> from your stats"`, and one click swaps back to the deterministic tagline. It fails open cleanly when no CLI is installed, offline (`--offline`), or opted out (`--no-roast`).

`--extras <path>` is the manual version: a JSON array of up to six slides (`[{"headline": "...", "title"?, "subline"?, "footnote"?}]`) injected into the story.

## Plugins

`sessions` supports local JavaScript/TypeScript plugins so additional coding agents can plug into search, MCP, digests, `continue`, `vault`, `report`, and `wrapped` without modifying core.

Plugins live in `~/.local/share/sessions/plugins/` (override with `SESSIONS_PLUGINS_DIR`) as either a single `.ts`/`.js`/`.mjs` file or a directory containing `index.ts`/`index.js`/`index.mjs`. Bun's runtime is embedded in the compiled binary, so TypeScript plugins load directly without a separate build step.

```sh
sessions plugin list                     # show installed plugins, tools, and commands
sessions plugin add ./path/to/plugin     # symlink a local plugin (validates on load)
sessions plugin add ./path/to/plugin --copy
sessions plugin remove <name>            # remove an installed plugin
```

A plugin's default export is a `SessionsPlugin` object or a factory `(ctx) => SessionsPlugin` (see `src/plugins/types.ts`):

- **`tools`**: session sources returning normalized transcripts (`discover`, `ownsPath`, `stat`, `read`, plus optional `usage`, `collectSubagentText`, `buildResumeCommand`, and `launchArgs`). Normalized transcripts lower into the same JSONL format core parses, so FTS search, extractors, digests, previews, and vault archiving work uniformly.
- **`commands`**: extra CLI subcommands exposed as `sessions <name> ...` (reserved built-in command and tool names cannot be shadowed).
- **`setupClients`**: optional `sessions setup` / `sessions uninstall` hooks for wiring MCP and skills into the agent.
- **`providerLabels`**: display labels for custom providers in `report` and `wrapped`.

Plugin loading fails open (a broken plugin warns to stderr without affecting built-in tools), skips loading during `fzf --preview` for built-in paths, and redirects stdout-writing `console.*` methods (`log`, `info`, `debug`, `dir`, `table`, `group`, etc.) to stderr under `--mcp` (direct `process.stdout.write` remains outside the console guard).

## How it works

### Session discovery

`sessions` reads JSONL session files (and OpenCode's SQLite database) from these locations:

| Tool        | Location                              |
| ----------- | ------------------------------------- |
| Claude Code | `~/.claude/projects/<project>/`       |
| Pi          | `~/.pi/agent/sessions/`               |
| Codex       | `~/.codex/sessions/`                  |
| OpenCode    | `~/.local/share/opencode/opencode.db` |

Each session file is parsed to extract:

- **Working directory** — read from the session metadata to determine which project the session belongs to
- **First user prompt** — the initial message you sent, cleaned of system-injected tags
- **Custom title** — if the session was renamed in Claude Code, that title is used instead
- **Message count** — total user + assistant messages in the session
- **Timestamps** — first and last timestamps for session duration and date-range queries
- **Subagent content** — for Claude Code, user messages from subagent sidecar files are folded into the search index

### Extra session folders

Tools that run Pi with their own session directory can be indexed too. Set `SESSIONS_PI_EXTRA_DIRS` to a `:`-separated list of folders (like `PATH`); a leading `~` is your home directory and `*` (or `?`) matches within a path segment. For example, to include Riker's coding workers:

```sh
export SESSIONS_PI_EXTRA_DIRS='~/.riker/jobs/*/session'
```

Each folder may hold transcripts directly or in Pi's one-subfolder-per-project layout; only `*.jsonl` files are read. Folders that don't exist and globs that match nothing are skipped. The default is none. Sessions found this way are ordinary Pi sessions: search, grep, digests, primers, `why`, and usage reports all include them, and a session's Pi name (`pi --name`) is its title.

### Search index

Both the CLI and the MCP server share a SQLite + FTS5 index at `~/.cache/sessions/index.db`. Messages are indexed individually, so a hit localizes to the exact message that matched — not just the session. The index is built automatically on first use (under a minute for a few thousand sessions) and updated incrementally on subsequent runs by checking file modification times — only new or changed sessions are re-indexed.

Long-lived MCP servers coalesce concurrent refreshes and reuse a freshness check for five seconds, so a burst of related tool calls does not walk the full session tree repeatedly. Set `SESSIONS_REFRESH_INTERVAL_MS=0` on the MCP process to require a source scan before every call.

To clear the index and force a full rebuild:

```sh
sessions --clear-cache
```

### Transcript vault

The search index is a disposable cache: it prunes rows when source transcripts vanish, and any schema change drops every table and rebuilds from whatever files still exist. Vendors garbage-collect transcripts on a rolling schedule (Claude Code deletes them after 30 days by default), so left to the index alone, history is lost.

The **vault** is the durable copy. On every index refresh, each parseable transcript is archived to `~/.local/share/sessions/archive/` (raw bytes, one file per session, latest snapshot per file). This directory is the same durable-data convention that `sessions uninstall` already leaves alone, and it is **on by default** — the point is that archiving happens before anyone remembers to enable it. Set `SESSIONS_ARCHIVE_DIR` to relocate it, or `SESSIONS_ARCHIVE=0` to skip it for a run (the curl one-liner does this, so a one-off wrapped leaves no copy behind).

The vault is also a **discovery source**: a session whose source file is gone is re-indexed from its vault copy under its original path, so search, resume commands, and message reads keep working. OpenCode is the one exception to raw-bytes archiving — its sessions are SQLite rows with no files, so a normalized JSONL export (the same shape the parser reads) is archived instead.

Inspect the archive:

```sh
sessions vault status              # per-tool counts, total bytes, vault-only sessions
sessions vault inspect <target>    # one session by original path or session id
```

`status` reports how many archived sessions are vault-only (their source file is already gone). `inspect` takes either the original file path or the session id and prints the manifest entry plus whether the session is live, archived, or both.

To rebuild the search index from scratch (the vault is untouched, so archived history survives):

```sh
sessions --clear-cache
```

### Scoping with `--here`

When `--here` is passed, `sessions` resolves the current git repo root and only shows sessions whose working directory falls under that root. This works with bare repo worktrees — if a `.git` file points to a `.bare` directory, the parent is used as the repo root.

Sessions that ran in a linked git worktree count toward the repo it belongs to, wherever the worktree lives. The main checkout is recorded when the session is indexed, so `--here`, project filters, the context primer, and `why` keep finding those sessions after the worktree is removed, and `search_sessions` results carry a `repo` field naming the main checkout. A sibling that only shares a name prefix (`app-v2` next to `app`) stays separate.

## Development

```sh
bun install                  # Install dependencies
bun run dev                  # Run directly without compiling
bun run build                # Compile to dist/sessions
bun run typecheck            # Type-check with tsc
bun run lint                 # Lint with oxlint
bun run format               # Format with oxfmt
bun run format:check         # Check formatting without writing
bun run eval                 # Search ranking eval against the golden fixture
```

Search ranking is gated by a frozen golden eval fixture (`src/eval/`): recall@5, MRR, and negative-abstention thresholds run in CI, and the ranking constants in `cache.ts` move only against that fixture. See [docs/EVAL.md](docs/EVAL.md) for the discipline and how to log a real miss as a new golden.

### Cross-compilation

The release workflow compiles binaries for four platforms:

| Target                    | Artifact                 |
| ------------------------- | ------------------------ |
| macOS ARM (Apple Silicon) | `sessions-darwin-arm64`  |
| macOS x86_64 (Intel)      | `sessions-darwin-x86_64` |
| Linux x86_64              | `sessions-linux-x86_64`  |
| Linux ARM64 (aarch64)     | `sessions-linux-arm64`   |

Binaries are compiled with `bun build --compile --minify` and distributed as `.tar.gz` archives attached to GitHub Releases.

### Release process

Releases are automated with [release-please](https://github.com/googleapis/release-please):

1. Push commits to `main` using [conventional commit](https://www.conventionalcommits.org/) messages
2. Release-please opens a version-bump PR with an auto-generated changelog
3. Merge the PR to trigger the release pipeline
4. Binaries are built, attached to the GitHub Release, and the Homebrew formula is auto-updated

## License

MIT
