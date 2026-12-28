import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { type Tool, type SessionResult } from './types';
import {
  extractSessionMetadata,
  getCwdFromSession,
  firstPrompt,
  contentMatches,
  findMatchContext,
  getSessionMessages,
} from './parser';
import { cwdUnder } from './repo';
import { discoverOpencodeSessions } from './opencode';
import { discoverRovoSessions } from './rovo';
import { readSessionLines, sessionIdForPath } from './session-io';
import { getPiSessionsDir, getPiExtraDirs, PI_EXTRA_GLOBS } from './paths';

const home = homedir();
const CLAUDE_DIR = join(home, '.claude/projects');
const CODEX_DIR = join(home, '.codex/sessions');

// The Rovo projection includes only visible turns. Match replies and titles
// alongside prompts and keep the hit inside the picker's single-line preview.
function rovoMatch(lines: string[], title: string, query: string): string | null {
  for (const text of [title, ...getSessionMessages(lines).map((m) => m.text)]) {
    const pos = text.toLowerCase().indexOf(query);
    if (pos < 0) continue;
    const start = Math.max(0, pos - 30);
    const end = pos + query.length + 70;
    const snippet = text
      .slice(start, end)
      .replace(/\p{Cc}+/gu, ' ')
      .trim();
    return (start ? '…' : '') + snippet + (end < text.length ? '…' : '');
  }
  return null;
}

async function processSession(
  filePath: string,
  tool: Tool,
  repoRoot: string,
  searchAll: boolean,
  searchQuery: string,
): Promise<SessionResult | null> {
  const lines = readSessionLines(filePath, tool);
  if (lines.length === 0) return null;

  // Reject on cwd BEFORE the full metadata pass: getCwdFromSession returns as soon as
  // it sees the cwd (first line for Claude, session_meta for Codex), while
  // extractSessionMetadata always parses the whole transcript. That gap is load-bearing
  // for Codex, whose sessions live in one flat tree with no slug to pre-filter on — so
  // scanDir opens every Codex transcript on the machine and `cwdUnder` rejects nearly
  // all of them. Measured on a 297-session Codex corpus scoped to one repo (4 kept):
  // 371ms when the metadata pass ran first, 92ms with this gate ahead of it.
  const cwd = getCwdFromSession(lines, tool);
  if (!cwd) return null;
  // Boundary-aware: a sibling sharing a prefix (e.g. `dotfiles-v2`) is not under `repoRoot`.
  if (!searchAll && !cwdUnder(cwd, repoRoot)) return null;
  if (cwd.includes('.claude/worktrees') || cwd.includes('/.bare')) return null;

  const metadata = extractSessionMetadata(lines, tool);
  const sessionId = sessionIdForPath(filePath, tool);

  if (searchQuery) {
    if (tool !== 'rovo' && !contentMatches(lines, searchQuery)) return null;
    const displayText =
      tool === 'rovo' ? rovoMatch(lines, metadata.customTitle, searchQuery) : findMatchContext(lines, searchQuery);
    if (displayText === null) return null;
    return {
      date: metadata.date,
      createdAt: metadata.createdAt,
      cwd,
      tool,
      sessionId,
      displayText,
      customTitle: metadata.customTitle,
      messageCount: metadata.messageCount,
      filePath,
      exists: existsSync(cwd),
      files: [],
      commands: [],
      errored: false,
      // The no-index fallback does not parse pi topology or headers for lineage;
      // fork visibility is an indexed-search feature (zero-value defaults).
      branches: 0,
      forkedFrom: '',
    };
  }

  const displayText = metadata.customTitle || firstPrompt(lines, tool);
  return {
    date: metadata.date,
    createdAt: metadata.createdAt,
    cwd,
    tool,
    sessionId,
    displayText,
    customTitle: metadata.customTitle,
    messageCount: metadata.messageCount,
    filePath,
    exists: existsSync(cwd),
    files: [],
    commands: [],
    errored: false,
    branches: 0,
    forkedFrom: '',
  };
}

async function scanDir(
  sessionDir: string,
  prefix: string,
  tool: Tool,
  repoRoot: string,
  searchAll: boolean,
  searchQuery: string,
  /** Glob every transcript with this instead of walking slug dirs (extra Pi folders). */
  pattern = '',
): Promise<SessionResult[]> {
  if (!existsSync(sessionDir)) return [];
  const results: SessionResult[] = [];

  if (tool === 'codex' || pattern) {
    const glob = new Bun.Glob(pattern || '**/*.jsonl');
    for await (const path of glob.scan(sessionDir)) {
      const r = await processSession(join(sessionDir, path), tool, repoRoot, searchAll, searchQuery);
      if (r) results.push(r);
    }
  } else {
    let dirs: string[];
    try {
      dirs = await readdir(sessionDir);
    } catch {
      return [];
    }
    for (const dirname of dirs) {
      // Cheap loose pre-filter on the encoded slug — intentionally permissive so it
      // never skips a real descendant/worktree dir (the slug separator is ambiguous
      // here). The precise, boundary-aware cwd check in processSession (`cwdUnder`)
      // is what actually excludes siblings like `dotfiles-v2`; this is only an
      // optimization to avoid opening clearly-unrelated project dirs.
      if (!searchAll && !dirname.startsWith(prefix)) continue;
      const dirpath = join(sessionDir, dirname);
      const glob = new Bun.Glob('*.jsonl');
      for await (const path of glob.scan(dirpath)) {
        const r = await processSession(join(dirpath, path), tool, repoRoot, searchAll, searchQuery);
        if (r) results.push(r);
      }
    }
  }

  return results;
}

export async function scanSessions(
  repoRoot: string,
  toolFilter: Tool | '',
  searchQuery: string,
): Promise<SessionResult[]> {
  const searchAll = repoRoot === '';
  const claudePrefix = repoRoot ? repoRoot.replaceAll('/', '-') : '';
  const normalizedQuery = searchQuery.toLowerCase();

  const scans: Promise<SessionResult[]>[] = [];

  if (toolFilter === '' || toolFilter === 'claude') {
    scans.push(scanDir(CLAUDE_DIR, claudePrefix, 'claude', repoRoot, searchAll, normalizedQuery));
  }
  if (toolFilter === '' || toolFilter === 'pi') {
    const piPrefix = repoRoot ? `-${claudePrefix}-` : '--';
    // Resolved per call (not frozen at import) via the shared resolver so the
    // scanner honors the same SESSIONS_PI_DIR / PI_CODING_AGENT_* overrides as
    // the index and the report.
    scans.push(scanDir(getPiSessionsDir(), piPrefix, 'pi', repoRoot, searchAll, normalizedQuery));
    for (const dir of getPiExtraDirs()) {
      for (const pattern of PI_EXTRA_GLOBS) {
        scans.push(scanDir(dir, '', 'pi', repoRoot, searchAll, normalizedQuery, pattern));
      }
    }
  }
  if (toolFilter === '' || toolFilter === 'codex') {
    scans.push(scanDir(CODEX_DIR, '', 'codex', repoRoot, searchAll, normalizedQuery));
  }
  if (toolFilter === '' || toolFilter === 'opencode') {
    scans.push(scanDiscovered(discoverOpencodeSessions(), repoRoot, searchAll, normalizedQuery));
  }

  if (toolFilter === '' || toolFilter === 'rovo') {
    scans.push(scanDiscovered(discoverRovoSessions(), repoRoot, searchAll, normalizedQuery));
  }

  const all = (await Promise.all(scans)).flat();
  all.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
  return all;
}

async function scanDiscovered(
  sessions: { path: string; tool: Tool }[],
  repoRoot: string,
  searchAll: boolean,
  searchQuery: string,
): Promise<SessionResult[]> {
  const results: SessionResult[] = [];
  for (const s of sessions) {
    const r = await processSession(s.path, s.tool, repoRoot, searchAll, searchQuery);
    if (r) results.push(r);
  }
  return results;
}
