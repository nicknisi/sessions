import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { UsageEvent } from './parsers/types.ts';
import type { ToolId } from './types.ts';
import {
  parseClaudeCodeFile,
  dedupeEvents,
  resolveAgentTypes,
  mergeAgentNames,
  type AgentName,
  type ClaudeUserTurn,
} from './parsers/claude-code.ts';
import { parsePiFile } from './parsers/pi.ts';
import { parseCodexFile } from './parsers/codex.ts';
import { parseOpencode } from './parsers/opencode.ts';
import { walkJsonl, pruneThreshold } from './parsers/walk.ts';
import { getOpencodeDbPath } from '../opencode.ts';
import { getPiSessionsDir, getPiExtraDirs, getArchiveDir } from '../paths.ts';
import { listArchived, subagentsDir } from '../vault/archive.ts';
import type { Tool } from '../types.ts';
import { collectPluginUsage, ensurePluginsLoaded, getPluginTools } from '../plugins/registry.ts';
import {
  openEventCache,
  statAll,
  planRefresh,
  putFile,
  pruneMissing,
  decodeRow,
  type FileParse,
  type FileStat,
} from './event-cache.ts';

export interface ReportRoots {
  claudeCode: string;
  /** Pi's own session dir, plus any SESSIONS_PI_EXTRA_DIRS folders. */
  pi: string | string[];
  codex: string;
  /** OpenCode's SQLite DB path (not a directory) — its sessions live in one DB. Optional so
   *  callers that predate OpenCode support (and tests) need not supply it. */
  opencode?: string;
  archive?: string;
}

export function defaultRoots(): ReportRoots {
  const home = homedir();
  return {
    claudeCode: join(home, '.claude', 'projects'),
    // Same resolution (SESSIONS_PI_DIR / PI_CODING_AGENT_* overrides included) as
    // the search index and scanner — one source of truth.
    pi: [getPiSessionsDir(), ...getPiExtraDirs()],
    codex: join(home, '.codex', 'sessions'),
    // Same resolution (env override included) as the search index — one source of truth.
    opencode: getOpencodeDbPath(),
    archive: getArchiveDir(),
  };
}

export interface GatherOptions {
  /** Local YYYY-MM-DD lower bound of the report period, when one is set. Files not
   *  written since then are skipped unread — see parsers/walk.ts. OpenCode reads a
   *  single SQLite database rather than a file tree, so it ignores this. */
  since?: string;
  /** Skip the incremental parse cache and read every file. */
  noCache?: boolean;
  /** Skip any network calls (e.g. plugin auto-sync). */
  offline?: boolean;
  /** Files parsed so far out of those needing a parse, per source tree. Cached
   *  path only; a warm run parses nothing and never calls it. */
  onProgress?: (done: number, total: number) => void;
}

/** A file-tree source: how to enumerate it, and how to parse one of its files. */
interface FileSource {
  root: string;
  files: AsyncIterable<string> | Iterable<string>;
  parseFile: (path: string) => Promise<FileParse>;
}

async function parsePiWithTypes(p: string): Promise<FileParse> {
  const events = await parsePiFile(p);
  // Register each Pi dispatch under its own (already final) type, so the
  // cross-file resolveAgentTypes pass confirms it instead of renaming it
  // to 'unknown' — Pi has no parent-record naming step to wait for.
  const agentTypes: Record<string, AgentName> = {};
  for (const e of events) if (e.agent) agentTypes[e.agent.id] = { type: e.agent.type, strong: true };
  return { events, agentTypes };
}

async function parseCodex(p: string): Promise<FileParse> {
  return { events: await parseCodexFile(p), agentTypes: {} };
}

function jsonlIn(dir: string): string[] {
  return [...new Bun.Glob('*.jsonl').scanSync({ cwd: dir, onlyFiles: true })].map((f) => join(dir, f));
}

function archiveSources(roots: ReportRoots, want: (t: ToolId) => boolean): FileSource[] {
  const archive = roots.archive;
  if (!archive || !existsSync(archive)) return [];
  const gone = listArchived(archive).filter((a) => !existsSync(a.path));
  const source = (tool: Tool, parseFile: FileSource['parseFile']): FileSource => {
    const files: string[] = [];
    for (const a of gone.filter((g) => g.tool === tool)) {
      files.push(a.vaultPath);
      if (tool === 'claude' && existsSync(subagentsDir(a.vaultPath))) files.push(...jsonlIn(subagentsDir(a.vaultPath)));
    }
    return { root: join(archive, tool), files, parseFile };
  };
  const out: FileSource[] = [];
  if (want('claude-code')) {
    out.push(source('claude', parseClaudeCodeFile));
    const legacy = join(archive, 'claude-subagents');
    if (existsSync(legacy))
      out.push({
        root: legacy,
        files: [...new Bun.Glob('**/*.jsonl').scanSync({ cwd: legacy, onlyFiles: true })]
          .filter((rel) => !existsSync(join(roots.claudeCode, rel)))
          .map((rel) => join(legacy, rel)),
        parseFile: parseClaudeCodeFile,
      });
  }
  if (want('pi')) out.push(source('pi', parsePiWithTypes));
  if (want('codex')) out.push(source('codex', parseCodex));
  return out;
}

function fileSources(roots: ReportRoots, want: (t: ToolId) => boolean): FileSource[] {
  const live = (root: string, parseFile: FileSource['parseFile']): FileSource => ({
    root,
    files: walkJsonl(root),
    parseFile,
  });
  const out: FileSource[] = [];
  if (want('claude-code')) out.push(live(roots.claudeCode, parseClaudeCodeFile));
  if (want('pi')) for (const root of [roots.pi].flat()) out.push(live(root, parsePiWithTypes));
  if (want('codex')) out.push(live(roots.codex, parseCodex));
  return [...out, ...archiveSources(roots, want)];
}

function merge(parses: FileParse[]): GatheredUsage {
  const collected: UsageEvent[] = [];
  const userTurns: ClaudeUserTurn[] = [];
  const agentTypes: Record<string, AgentName> = {};
  for (const p of parses) {
    collected.push(...p.events);
    if (p.userTurns) userTurns.push(...p.userTurns);
    mergeAgentNames(agentTypes, p.agentTypes);
  }
  const events = dedupeEvents(collected);
  resolveAgentTypes(events, agentTypes);
  return { events, userTurns };
}

async function gatherDirect(roots: ReportRoots, want: (t: ToolId) => boolean, since?: string): Promise<UsageEvent[]> {
  const threshold = pruneThreshold(since);
  const parses = await Promise.all(
    fileSources(roots, want).map(async (source) => {
      const files = (await statAll(source.files)).filter((f) => threshold === undefined || f.mtimeMs >= threshold);
      return Promise.all(files.map((f) => source.parseFile(f.path)));
    }),
  );
  return merge(parses.flat()).events;
}

export async function gatherEvents(
  roots: ReportRoots = defaultRoots(),
  tools?: Set<ToolId>,
  opts: GatherOptions = {},
): Promise<UsageEvent[]> {
  return (await gatherUsage(roots, tools, opts)).events;
}

export interface GatheredUsage {
  events: UsageEvent[];
  /** Claude human-typed turns from the same pass. Null when the uncached path
   *  ran, which does not collect them — callers that need turns walk instead. */
  userTurns: ClaudeUserTurn[] | null;
}

/** gatherEvents, plus the Claude user turns the cached parse already extracted. */
export async function gatherUsage(
  roots: ReportRoots = defaultRoots(),
  tools?: Set<ToolId>,
  opts: GatherOptions = {},
): Promise<GatheredUsage> {
  const want = (t: ToolId): boolean => !tools || tools.has(t);

  // OpenCode is one SQLite database, not a file tree, so it has nothing to
  // incrementally re-walk and stays on the direct path either way.
  const opencode: UsageEvent[] = want('opencode') && roots.opencode ? await parseOpencode(roots.opencode) : [];

  // User-installed O3 plugins emit UsageEvents directly (deduped via dedupeEvents so
  // forked/replayed responses never double-count).
  await ensurePluginsLoaded();
  const pluginRaw: UsageEvent[] = [];
  for (const pluginTool of getPluginTools()) {
    if (!want(pluginTool.id)) continue;
    const rawEvents = await collectPluginUsage(pluginTool, { since: opts.since, offline: opts.offline });
    for (const ev of rawEvents) {
      pluginRaw.push({ ...ev, tool: pluginTool.id });
    }
  }
  const pluginEvents = dedupeEvents(pluginRaw);

  const direct = async (): Promise<GatheredUsage> => ({
    events: [...(await gatherDirect(roots, want, opts.since)), ...opencode, ...pluginEvents],
    userTurns: null,
  });
  const db = opts.noCache ? null : openEventCache();
  if (!db) return direct();

  try {
    const threshold = pruneThreshold(opts.since);
    const inWindow = (mtimeMs: number) => threshold === undefined || mtimeMs >= threshold;
    const parses: FileParse[] = [];
    const livePaths = new Set<string>();
    const enumeratedRoots: string[] = [];

    for (const source of fileSources(roots, want)) {
      enumeratedRoots.push(source.root);
      // Enumerate the whole tree, not just the period: cheap (one stat per file)
      // and it keeps the cache complete, so today's bounded run does not throw
      // away the parse that tomorrow's unbounded run needs.
      const files = await statAll(source.files);
      for (const f of files) livePaths.add(f.path);

      const { stale, fresh } = planRefresh(db, files, source.root);
      // A stale file older than the period cannot hold an in-range event, so it
      // is left unparsed. It stays absent from the cache and will be picked up by
      // the first run whose window includes it.
      const toParse = stale.filter((f) => inWindow(f.mtimeMs));

      let done = 0;
      const parsed = await Promise.all(
        toParse.map(async (f): Promise<[FileStat, FileParse]> => {
          const p = await source.parseFile(f.path);
          opts.onProgress?.(++done, toParse.length);
          return [f, p];
        }),
      );
      db.transaction(() => {
        for (const [f, p] of parsed) putFile(db, f, p);
      })();

      for (const [, p] of parsed) parses.push(p);
      for (const row of fresh.values()) if (inWindow(row.mtime_ms)) parses.push(decodeRow(row));
    }

    // Full enumeration per root, so anything under a walked root that is not in
    // livePaths is genuinely gone. Roots we did not walk are left alone.
    pruneMissing(db, livePaths, enumeratedRoots);

    const { events, userTurns } = merge(parses);
    return { events: [...events, ...opencode, ...pluginEvents], userTurns };
  } catch {
    // Any cache-path failure falls back to a plain read rather than a bad report.
    return direct();
  } finally {
    try {
      db.close();
    } catch {}
  }
}
