import { existsSync, readFileSync, statSync } from 'node:fs';
import { type Tool } from './types';
import { isOpencodePath, readOpencodeSession, opencodeStat } from './opencode';
import {
  findPluginTool,
  findPluginToolForPath,
  isBuiltinTool,
  readPluginSessionResult,
  statPluginSession,
} from './plugins/registry';
import {
  getArchiveDir,
  getManifestPath,
  loadManifest,
  subagentsDir,
  type Manifest,
  type VaultEntry,
} from './vault/archive';

// Generic session IO: every consumer (indexer, scanner, digest, MCP) reads a
// session as JSONL-style `lines[]` through here. JSONL tools read their file
// directly; OpenCode sessions — synthetic dbPath/sessionId paths with no real
// file — are reconstructed from the SQLite DB by src/opencode.ts.
//
// When a session's live source is gone (vendor GC, a deleted DB row), the read
// falls back to the transcript vault (src/vault/archive.ts): every parseable
// transcript was copied there on index, so identity, search, and message reads keep
// working under the original file_path. Reads try the live source first and only
// consult the vault when the original is missing.

// Lazy, process-lifetime cache of the vault manifest, invalidated when the manifest
// file's mtime changes. A concurrent refresh's vault write bumps that mtime, so a
// long-lived reader (the MCP server) re-reads it rather than declaring a path missing
// off a stale copy. Absent manifest → null cache and no vault fallback.
let _manifestCache: { mtimeMs: number; manifest: Manifest } | null = null;

export function vaultEntry(filePath: string): VaultEntry | null {
  const manifestPath = getManifestPath(getArchiveDir());
  let mtimeMs: number;
  try {
    mtimeMs = statSync(manifestPath).mtimeMs;
  } catch {
    _manifestCache = null;
    return null;
  }
  if (!_manifestCache || _manifestCache.mtimeMs !== mtimeMs) {
    _manifestCache = { mtimeMs, manifest: loadManifest(getArchiveDir()) };
  }
  const entry = _manifestCache.manifest[filePath];
  return entry ?? null;
}

/**
 * Read any session into `lines[]`. `tool` is optional: when omitted (call sites
 * that only carry a file_path, e.g. the MCP tools) OpenCode is detected from the
 * path shape. Falls back to the vault copy when the live source is gone.
 */
export interface SessionReadResult {
  lines: string[];
  /** True when a loaded plugin tool failed to read the live session (returned null or threw). */
  livePluginFailed: boolean;
}

/** Read any session into `lines[]` while distinguishing a failed live plugin read from a normal miss. */
export function readSessionLinesResult(filePath: string, tool?: Tool): SessionReadResult {
  let livePluginFailed = false;
  let cachedEntry: VaultEntry | null | undefined;
  const getVault = (): VaultEntry | null => {
    if (cachedEntry === undefined) cachedEntry = vaultEntry(filePath);
    return cachedEntry;
  };

  if (tool === 'opencode' || (tool === undefined && isOpencodePath(filePath))) {
    const lines = readOpencodeSession(filePath);
    if (lines.length > 0) return { lines, livePluginFailed: false };
    // DB row (or the whole DB) is gone — fall back to the vault export below.
  } else {
    const pluginTool = tool !== undefined ? findPluginTool(tool) : findPluginToolForPath(filePath);
    if (pluginTool) {
      const res = readPluginSessionResult(pluginTool, filePath);
      if (res.ok && res.lines.length > 0) return { lines: res.lines, livePluginFailed: false };
      livePluginFailed = !res.ok;
    } else {
      // Only read raw native files for built-in JSONL tools (or paths not owned by an
      // unavailable plugin in the vault manifest); unavailable plugins must read their
      // normalized vault copy instead of raw native bytes.
      const effectiveTool = tool ?? getVault()?.tool;
      if (effectiveTool === undefined || isBuiltinTool(effectiveTool)) {
        try {
          return { lines: readFileSync(filePath, 'utf-8').trimEnd().split('\n'), livePluginFailed: false };
        } catch {
          // Live source missing — fall back to the vault copy below.
        }
      }
    }
  }
  const entry = getVault();
  if (entry) {
    try {
      return { lines: readFileSync(entry.vaultPath, 'utf-8').trimEnd().split('\n'), livePluginFailed };
    } catch {}
  }
  return { lines: [], livePluginFailed };
}

export function readSessionLines(filePath: string, tool?: Tool): string[] {
  return readSessionLinesResult(filePath, tool).lines;
}

/** Cache-invalidation signal for a session: filesystem stat for JSONL tools, DB/plugin metadata for OpenCode and plugins. */
export function statSession(filePath: string, tool: Tool): { mtimeMs: number; size: number } | null {
  if (tool === 'opencode') {
    const s = opencodeStat(filePath);
    if (s) return s;
  } else if (isBuiltinTool(tool)) {
    try {
      const s = statSync(filePath);
      return { mtimeMs: s.mtimeMs, size: s.size };
    } catch {
      // Live source missing — fall back to the vault copy below.
    }
  } else {
    const pluginTool = findPluginTool(tool);
    if (pluginTool) {
      const s = statPluginSession(pluginTool, filePath);
      if (s) return s;
    }
    // Unavailable plugin (or missing live source) falls through to the normalized vault copy.
  }
  const entry = vaultEntry(filePath);
  if (entry) {
    try {
      const s = statSync(entry.vaultPath);
      return { mtimeMs: s.mtimeMs, size: s.size };
    } catch {}
  }
  return null;
}

/** A Claude session's subagent transcript dir, falling back to its vault copy when the live one is gone. */
export function resolveSubagentsDir(filePath: string): string | null {
  const live = subagentsDir(filePath);
  if (existsSync(live)) return live;
  const entry = vaultEntry(filePath);
  if (!entry) return null;
  const archived = subagentsDir(entry.vaultPath);
  return existsSync(archived) ? archived : null;
}
