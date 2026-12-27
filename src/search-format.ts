// src/search-format.ts
import { basename } from 'node:path';
import type { MessageHit, SessionResult, Tool } from './types';
import { buildPluginResumeCommand, findPluginTool } from './plugins/registry';
import { extractNormalizedResumeCommand } from './plugins/normalize';
import { readSessionLines } from './session-io';

/** What a resume command needs from a session — a SessionResult satisfies it as-is. */
export interface ResumeTarget {
  tool: Tool;
  cwd: string;
  sessionId: string;
  /** The transcript. Pi resumes by file, which also reaches sessions outside its default dir. */
  filePath: string;
}

const TRAILING_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One literal shell word: single quotes stop every expansion, and an embedded quote is closed, escaped, reopened. */
const shellQuote = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

/**
 * The exact resume affordance the CLI (clipboard), the MCP (returned field) and `why` use.
 * `fork` starts a new session with the same history instead, leaving the original as it is.
 */
export function buildResumeCommand(s: ResumeTarget, opts: { fork?: boolean } = {}): string {
  const cd = `cd ${shellQuote(s.cwd)}`;
  const fork = opts.fork === true;
  switch (s.tool) {
    case 'claude':
      return `${cd} && claude --resume ${s.sessionId}${fork ? ' --fork-session' : ''}`;
    case 'opencode':
      return `${cd} && opencode --session ${s.sessionId}${fork ? ' --fork' : ''}`;
    case 'pi':
      return `${cd} && pi ${fork ? '--fork' : '--session'} ${shellQuote(s.filePath)}`;
    case 'codex': {
      // The index's codex id is the file stem, `rollout-<timestamp>-<uuid>`; the CLI takes the uuid.
      const id = TRAILING_UUID.exec(s.sessionId)?.[0];
      return id ? `${cd} && codex ${fork ? 'fork' : 'resume'} ${id}` : cd;
    }
    default: {
      const pluginTool = findPluginTool(s.tool);
      if (pluginTool) {
        const custom = buildPluginResumeCommand(pluginTool, s, opts);
        if (custom) return custom;
      }
      // Fall back to a per-session resumeCommand embedded in the normalized header
      // (keeps cloud session URLs working even when read from the vault).
      const embedded = extractNormalizedResumeCommand(readSessionLines(s.filePath, s.tool));
      if (embedded) return embedded;
      return cd;
    }
  }
}

/**
 * Payload caps for the search projection. Bounding at the producer is this file's own
 * convention — messageHits is already capped at 3 upstream (src/cache.ts).
 *
 * These two arrays were the whole payload problem: on a default search_sessions(limit:20)
 * the serialized result was ~243,000 characters, 84% of it `commands`. `filePath` is
 * returned on every result, so anything that needs the full list can read the session.
 */
export const MAX_COMMANDS = 5;
export const MAX_FILES = 10;

export interface FormattedResult {
  sessionId: string;
  tool: Tool;
  date: string;
  createdAt: string;
  project: string;
  title: string | null;
  snippet: string;
  messageCount: number;
  /** At most MAX_FILES entries; fileCount carries the true total. */
  files: string[];
  /** Total files touched, before truncation — so a capped list never reads as complete. */
  fileCount: number;
  /** At most MAX_COMMANDS entries; commandCount carries the true total. */
  commands: string[];
  /** Total commands run, before truncation. */
  commandCount: number;
  errored: boolean;
  exists: boolean;
  filePath: string;
  resumeCommand: string;
  /** Pi /tree in-file fork count; 0 for other tools and unbranched sessions. */
  branches: number;
  /** BASENAME of the /fork parent session file ('' when none) — agents don't need
   *  the absolute path, and the stored path is deliberately unresolved. */
  forkedFrom: string;
  /** Message-level matches (≤3, best first); each index feeds get_session_messages(offset).
   *  Present whenever the source result carries hits (indexed search always does — it may
   *  be empty for metadata-only matches); absent for the no-index scanner fallback. */
  messageHits?: MessageHit[];
  /** The main checkout when the session ran in a linked git worktree; absent otherwise. */
  repo?: string;
}

/** Single source of truth for the search-result payload shared across surfaces. */
export function formatResult(r: SessionResult): FormattedResult {
  const out: FormattedResult = {
    sessionId: r.sessionId,
    tool: r.tool,
    date: r.date,
    createdAt: r.createdAt,
    project: r.cwd,
    title: r.customTitle || null,
    snippet: r.displayText,
    messageCount: r.messageCount,
    files: r.files.slice(0, MAX_FILES),
    fileCount: r.files.length,
    commands: r.commands.slice(0, MAX_COMMANDS),
    commandCount: r.commands.length,
    errored: r.errored,
    exists: r.exists,
    filePath: r.filePath,
    resumeCommand: buildResumeCommand(r),
    branches: r.branches,
    forkedFrom: r.forkedFrom ? basename(r.forkedFrom) : '',
  };
  if (r.messageHits) out.messageHits = r.messageHits;
  if (r.repo) out.repo = r.repo;
  return out;
}
