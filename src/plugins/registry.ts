// Runtime loader and registry for O3 in-process JS/TS plugins.
//
// Plugins live in `getPluginsDir()` (`~/.local/share/sessions/plugins/` by default,
// override via `SESSIONS_PLUGINS_DIR`). Loading is idempotent per directory,
// fail-open (a broken plugin warns to stderr and never breaks built-in tools),
// and safe under `--mcp` (`console.*` stdout methods are redirected to stderr so
// console logging cannot corrupt the stdio JSON-RPC stream; direct process.stdout.write
// remains outside the console guard).

import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Console } from 'node:console';
import { z } from 'zod';

import { C } from '../colors';
import { getDataDir, getHome, getPluginsDir } from '../paths';
import { serializeNormalizedSession } from './normalize';
import type {
  DiscoveredPluginSession,
  PluginColor,
  PluginCommand,
  PluginContext,
  PluginFactory,
  PluginResumeTarget,
  PluginSetupClient,
  PluginTool,
  PluginUsageEvent,
  PluginUsageOptions,
  SessionsPlugin,
} from './types';

export const BUILTIN_TOOL_IDS = ['claude', 'codex', 'pi', 'opencode'] as const;

const RESERVED_TOOL_IDS = new Set<string>([...BUILTIN_TOOL_IDS, 'claude-code']);

const RESERVED_COMMANDS = new Set<string>([
  'context',
  'why',
  'digest',
  'continue',
  'report',
  'wrapped',
  'memory',
  'vault',
  'setup',
  'uninstall',
  'cleanup',
  'index',
  'plugin',
  'help',
]);

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export interface LoadedPluginRecord {
  plugin: SessionsPlugin;
  entryPath: string;
}

export interface PluginLoadError {
  entryPath: string;
  reason: string;
}

export const DEFAULT_PLUGIN_INIT_TIMEOUT_MS = 10_000;

export interface LoadPluginsOptions {
  /** Force reload even if already loaded for the current plugins directory. */
  force?: boolean;
  /** Redirect `console.*` stdout methods to stderr so `--mcp` stdout stays clean. */
  mcpSafe?: boolean;
  /** Deadline in ms for each plugin import and factory call (default 10s). */
  initTimeoutMs?: number;
}

// Runtime validation schemas for untrusted plugin exports (avoids `typeof` checks).
const fnSchema = z.custom<Function>((v) => v instanceof Function);
const factorySchema = z.custom<PluginFactory>((v) => v instanceof Function);

const pluginToolSchema = z.object({
  id: z.string().regex(ID_RE),
  label: z.string().min(1),
  color: z.enum(['purple', 'green', 'blue', 'yellow', 'cyan', 'red', 'gray']).optional(),
  discover: fnSchema,
  ownsPath: fnSchema,
  stat: fnSchema,
  read: fnSchema,
  collectSubagentText: fnSchema.optional(),
  usage: fnSchema.optional(),
  buildResumeCommand: fnSchema.optional(),
  launchArgs: fnSchema.optional(),
  close: fnSchema.optional(),
});

const pluginCommandSchema = z.object({
  name: z.string().regex(ID_RE),
  description: z.string(),
  run: fnSchema,
});

const pluginSetupClientSchema = z.object({
  id: z.string().regex(ID_RE),
  name: z.string().min(1),
  detect: fnSchema,
  wireMcp: fnSchema.optional(),
  unwireMcp: fnSchema.optional(),
  linkSkills: fnSchema.optional(),
  unlinkSkills: fnSchema.optional(),
});

const sessionsPluginSchema = z.object({
  name: z.string().min(1),
  version: z.string().optional(),
  description: z.string().optional(),
  tools: z.array(pluginToolSchema).optional(),
  commands: z.array(pluginCommandSchema).optional(),
  setupClients: z.array(pluginSetupClientSchema).optional(),
  providerLabels: z.record(z.string(), z.string()).optional(),
});

const moduleExportSchema = z.object({
  default: z.union([factorySchema, sessionsPluginSchema]),
});

const discoveredSessionSchema = z.object({
  path: z.string().min(1),
});

const usageEventSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  modelLabel: z.string().optional(),
  timestamp: z.string().min(1),
  sessionId: z.string().min(1),
  projectPath: z.string().optional(),
  tokens: z.object({
    input: z.number().finite(),
    output: z.number().finite(),
    cacheRead: z.number().finite(),
    cacheWrite: z.number().finite(),
    cacheWrite1h: z.number().finite().optional(),
  }),
  costUSD: z.number().finite().optional(),
  speed: z.enum(['standard', 'fast']).optional(),
  agent: z.object({ id: z.string().min(1), type: z.string().min(1) }).optional(),
  branch: z.string().optional(),
  dedupKey: z.string().optional(),
});

// ——— Module state ———

let _loadedDir: string | null = null;
let _loading: Promise<void> | null = null;
let _mcpGuardActive = false;

const _plugins: LoadedPluginRecord[] = [];
const _errors: PluginLoadError[] = [];
const _tools = new Map<string, PluginTool>();
const _commands = new Map<string, PluginCommand>();
const _setupClients: PluginSetupClient[] = [];
const _providerLabels = new Map<string, string>();
const _warnedKeys = new Set<string>();

function warnOnce(key: string, msg: string): void {
  if (_warnedKeys.has(key)) return;
  _warnedKeys.add(key);
  process.stderr.write(`sessions: ${msg}\n`);
}

/** Redirect stdout-writing `console.*` methods to stderr under `--mcp`.
 *  Direct `process.stdout.write` remains unguarded because MCP stdio owns stdout. */
export function enableMcpConsoleGuard(): void {
  if (_mcpGuardActive) return;
  _mcpGuardActive = true;
  const sc = new Console({ stdout: process.stderr, stderr: process.stderr });
  console.log = sc.log.bind(sc);
  console.info = sc.info.bind(sc);
  console.debug = sc.debug.bind(sc);
  console.dir = sc.dir.bind(sc);
  console.dirxml = sc.dirxml.bind(sc);
  console.table = sc.table.bind(sc);
  console.group = sc.group.bind(sc);
  console.groupCollapsed = sc.groupCollapsed.bind(sc);
  console.groupEnd = sc.groupEnd.bind(sc);
  console.count = sc.count.bind(sc);
  console.countReset = sc.countReset.bind(sc);
  console.time = sc.time.bind(sc);
  console.timeLog = sc.timeLog.bind(sc);
  console.timeEnd = sc.timeEnd.bind(sc);
  console.assert = sc.assert.bind(sc);
  console.trace = sc.trace.bind(sc);
}

export function createPluginContext(): PluginContext {
  return {
    homeDir: getHome(),
    dataDir: getDataDir(),
    pluginsDir: getPluginsDir(),
    isMcp: () => _mcpGuardActive,
    warn: (message: string) => {
      process.stderr.write(`sessions plugin: ${message}\n`);
    },
  };
}

const ENTRY_CANDIDATES = ['index.ts', 'index.js', 'index.mjs'] as const;

/** Find loadable plugin entry files under `dir`, sorted deterministically. */
export function discoverPluginEntries(dir: string = getPluginsDir()): string[] {
  if (!existsSync(dir)) return [];
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return [];
  }

  const entries: string[] = [];
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    let st;
    try {
      st = statSync(full); // follows symlinks
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      for (const candidate of ENTRY_CANDIDATES) {
        const entry = join(full, candidate);
        if (existsSync(entry)) {
          entries.push(entry);
          break;
        }
      }
      continue;
    }
    if (st.isFile() && /\.(ts|js|mjs)$/.test(name) && !name.endsWith('.d.ts') && !/\.test\.(ts|js|mjs)$/.test(name)) {
      entries.push(full);
    }
  }
  return entries;
}

/** Close all loaded plugin tools and clear the in-memory registry. */
export function resetPlugins(): void {
  closePluginTools();
  _loadedDir = null;
  _loading = null;
  _plugins.length = 0;
  _errors.length = 0;
  _tools.clear();
  _commands.clear();
  _setupClients.length = 0;
  _providerLabels.clear();
  _warnedKeys.clear();
}

/** Close open DB/file handles held by plugin tools (e.g. on `--clear-cache`). */
export function closePluginTools(): void {
  for (const tool of _tools.values()) {
    try {
      tool.close?.();
    } catch {}
  }
}

function registerValidatedPlugin(plugin: SessionsPlugin, entryPath: string): void {
  if (plugin.tools) {
    for (const tool of plugin.tools) {
      if (RESERVED_TOOL_IDS.has(tool.id)) {
        _errors.push({ entryPath, reason: `tool id "${tool.id}" is reserved for a built-in tool` });
        warnOnce(`reserved-tool:${tool.id}`, `plugin ${plugin.name}: ignoring reserved tool id "${tool.id}"`);
        continue;
      }
      if (_tools.has(tool.id)) {
        _errors.push({ entryPath, reason: `duplicate tool id "${tool.id}"` });
        warnOnce(`dup-tool:${tool.id}`, `plugin ${plugin.name}: ignoring duplicate tool id "${tool.id}"`);
        continue;
      }
      _tools.set(tool.id, tool);
    }
  }

  if (plugin.commands) {
    for (const cmd of plugin.commands) {
      if (RESERVED_COMMANDS.has(cmd.name)) {
        _errors.push({ entryPath, reason: `command "${cmd.name}" is reserved for a built-in command` });
        warnOnce(`reserved-cmd:${cmd.name}`, `plugin ${plugin.name}: ignoring reserved command "${cmd.name}"`);
        continue;
      }
      if (_commands.has(cmd.name)) {
        _errors.push({ entryPath, reason: `duplicate command "${cmd.name}"` });
        warnOnce(`dup-cmd:${cmd.name}`, `plugin ${plugin.name}: ignoring duplicate command "${cmd.name}"`);
        continue;
      }
      _commands.set(cmd.name, cmd);
    }
  }

  if (plugin.setupClients) {
    for (const client of plugin.setupClients) {
      _setupClients.push(client);
    }
  }

  if (plugin.providerLabels) {
    for (const [id, label] of Object.entries(plugin.providerLabels)) {
      if (!_providerLabels.has(id)) _providerLabels.set(id, label);
    }
  }

  _plugins.push({ plugin, entryPath });
}

function withInitTimeout<T>(promise: Promise<T>, timeoutMs: number, stage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`${stage} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function importOnePlugin(entryPath: string, ctx: PluginContext, initTimeoutMs: number): Promise<void> {
  let mod: object;
  try {
    // SAFETY: dynamic import() resolves to an ES module namespace object.
    mod = (await withInitTimeout(import(pathToFileURL(entryPath).href), initTimeoutMs, 'import')) as object;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    _errors.push({ entryPath, reason: `import failed: ${reason}` });
    warnOnce(`load:${entryPath}`, `failed to load plugin ${basename(entryPath)}: ${reason}`);
    return;
  }

  const parsedMod = moduleExportSchema.safeParse(mod);
  if (!parsedMod.success) {
    _errors.push({ entryPath, reason: 'default export must be a SessionsPlugin object or factory function' });
    warnOnce(
      `shape:${entryPath}`,
      `failed to load plugin ${basename(entryPath)}: invalid default export (expected SessionsPlugin or factory)`,
    );
    return;
  }

  let candidate: object;
  if (parsedMod.data.default instanceof Function) {
    try {
      const factory = parsedMod.data.default;
      candidate = await withInitTimeout(
        Promise.resolve().then(() => factory(ctx)),
        initTimeoutMs,
        'factory',
      );
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      _errors.push({ entryPath, reason: `factory threw: ${reason}` });
      warnOnce(`init:${entryPath}`, `plugin ${basename(entryPath)} failed to initialize: ${reason}`);
      return;
    }
  } else {
    candidate = parsedMod.data.default;
  }

  const validated = sessionsPluginSchema.safeParse(candidate);
  if (!validated.success) {
    const reason = validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    _errors.push({ entryPath, reason: `invalid plugin definition: ${reason}` });
    warnOnce(`invalid:${entryPath}`, `plugin ${basename(entryPath)} has invalid definition: ${reason}`);
    return;
  }

  // SAFETY: sessionsPluginSchema verified every field and function signature boundary.
  registerValidatedPlugin(candidate as SessionsPlugin, entryPath);
}

/** Load all plugins from `getPluginsDir()`. Idempotent per directory unless `force: true`. */
export async function loadPlugins(opts: LoadPluginsOptions = {}): Promise<void> {
  if (opts.mcpSafe) enableMcpConsoleGuard();

  const dir = getPluginsDir();
  if (!opts.force && _loadedDir === dir) return;
  if (_loading && !opts.force) {
    await _loading;
    if (_loadedDir === dir) return;
  }

  resetPlugins();
  const ctx = createPluginContext();
  const entries = discoverPluginEntries(dir);

  const initTimeoutMs = opts.initTimeoutMs ?? DEFAULT_PLUGIN_INIT_TIMEOUT_MS;
  const run = (async () => {
    for (const entry of entries) {
      await importOnePlugin(entry, ctx, initTimeoutMs);
    }
    _loadedDir = dir;
  })();

  _loading = run;
  try {
    await run;
  } finally {
    if (_loading === run) _loading = null;
  }
}

/** Convenience alias for callers that just want plugins ready before reading the registry. */
export async function ensurePluginsLoaded(opts: LoadPluginsOptions = {}): Promise<void> {
  await loadPlugins(opts);
}

// ——— Registry queries & fail-open execution helpers ———

export function getLoadedPlugins(): LoadedPluginRecord[] {
  return [..._plugins];
}

export function getPluginErrors(): PluginLoadError[] {
  return [..._errors];
}

export function getPluginTools(): PluginTool[] {
  return [..._tools.values()];
}

export function findPluginTool(id: string): PluginTool | undefined {
  return _tools.get(id);
}

export function findPluginToolForPath(filePath: string): PluginTool | undefined {
  for (const tool of _tools.values()) {
    try {
      if (tool.ownsPath(filePath)) return tool;
    } catch (err) {
      warnOnce(`owns:${tool.id}`, `plugin tool "${tool.id}" ownsPath() failed: ${String(err)}`);
    }
  }
  return undefined;
}

export function findPluginCommand(name: string): PluginCommand | undefined {
  return _commands.get(name);
}

export function getPluginCommands(): PluginCommand[] {
  return [..._commands.values()];
}

export function getPluginSetupClients(): PluginSetupClient[] {
  return [..._setupClients];
}

export function getPluginToolLabel(id: string): string | undefined {
  return _tools.get(id)?.label;
}

export function getPluginProviderLabel(id: string): string | undefined {
  return _providerLabels.get(id);
}

export function getPluginToolColor(id: string): string {
  const color: PluginColor | undefined = _tools.get(id)?.color;
  switch (color) {
    case 'purple':
      return C.purple;
    case 'green':
      return C.green;
    case 'blue':
      return C.blue;
    case 'yellow':
      return C.yellow;
    case 'cyan':
      return C.cyan;
    case 'red':
      return C.red;
    case 'gray':
      return C.gray;
    default:
      return C.cyan;
  }
}

export function validToolIds(): string[] {
  return [...BUILTIN_TOOL_IDS, ..._tools.keys()];
}

export function isBuiltinTool(id: string): boolean {
  return id === 'claude' || id === 'codex' || id === 'pi' || id === 'opencode';
}

export function isValidTool(id: string): boolean {
  return isBuiltinTool(id) || _tools.has(id);
}

export interface PluginDiscoverResult {
  ok: boolean;
  sessions: DiscoveredPluginSession[];
}

/** Fail-open discovery across a single plugin tool, distinguishing failures from empty results
 *  and filtering malformed entries so contract violations cannot escape into core callers. */
export async function discoverPluginToolResult(tool: PluginTool): Promise<PluginDiscoverResult> {
  let raw: DiscoveredPluginSession[];
  try {
    raw = await tool.discover();
  } catch (err) {
    warnOnce(`discover:${tool.id}`, `plugin tool "${tool.id}" discover() failed: ${String(err)}`);
    return { ok: false, sessions: [] };
  }
  if (!Array.isArray(raw)) {
    warnOnce(`discover-shape:${tool.id}`, `plugin tool "${tool.id}" discover() returned a non-array value`);
    return { ok: false, sessions: [] };
  }
  const sessions: DiscoveredPluginSession[] = [];
  for (const item of raw) {
    const parsed = discoveredSessionSchema.safeParse(item);
    if (!parsed.success) {
      warnOnce(`discover-entry:${tool.id}`, `plugin tool "${tool.id}" discover() returned a malformed entry (skipped)`);
      continue;
    }
    sessions.push(parsed.data);
  }
  return { ok: true, sessions };
}

/** Fail-open discovery across a single plugin tool. */
export async function discoverFromPluginTool(tool: PluginTool): Promise<DiscoveredPluginSession[]> {
  return (await discoverPluginToolResult(tool)).sessions;
}

/** Fail-open stat for a plugin tool. */
export function statPluginSession(tool: PluginTool, filePath: string): { mtimeMs: number; size: number } | null {
  try {
    return tool.stat(filePath);
  } catch (err) {
    warnOnce(`stat:${tool.id}`, `plugin tool "${tool.id}" stat() failed: ${String(err)}`);
    return null;
  }
}

export interface PluginReadResult {
  ok: boolean;
  lines: string[];
}

/** Fail-open read + normalization preserving whether the plugin read succeeded. */
export function readPluginSessionResult(tool: PluginTool, filePath: string): PluginReadResult {
  try {
    const normalized = tool.read(filePath);
    if (!normalized) return { ok: false, lines: [] };
    return { ok: true, lines: serializeNormalizedSession(normalized) };
  } catch (err) {
    warnOnce(`read:${tool.id}`, `plugin tool "${tool.id}" read() failed: ${String(err)}`);
    return { ok: false, lines: [] };
  }
}

/** Fail-open read + normalization to JSONL lines for a plugin tool. */
export function readPluginSessionLines(tool: PluginTool, filePath: string): string[] {
  return readPluginSessionResult(tool, filePath).lines;
}

/** Fail-open subagent text collection for a plugin tool. */
export function collectPluginSubagentText(tool: PluginTool, filePath: string): string {
  if (!tool.collectSubagentText) return '';
  try {
    return tool.collectSubagentText(filePath);
  } catch (err) {
    warnOnce(`subagent:${tool.id}`, `plugin tool "${tool.id}" collectSubagentText() failed: ${String(err)}`);
    return '';
  }
}

/** Fail-open usage extraction for a plugin tool with runtime shape validation. */
export async function collectPluginUsage(tool: PluginTool, opts: PluginUsageOptions): Promise<PluginUsageEvent[]> {
  if (!tool.usage) return [];
  let raw: PluginUsageEvent[];
  try {
    raw = await tool.usage(opts);
  } catch (err) {
    warnOnce(`usage:${tool.id}`, `plugin tool "${tool.id}" usage() failed: ${String(err)}`);
    return [];
  }
  if (!Array.isArray(raw)) {
    warnOnce(`usage-shape:${tool.id}`, `plugin tool "${tool.id}" usage() returned a non-array value`);
    return [];
  }
  const events: PluginUsageEvent[] = [];
  for (const item of raw) {
    const parsed = usageEventSchema.safeParse(item);
    if (!parsed.success) {
      warnOnce(`usage-entry:${tool.id}`, `plugin tool "${tool.id}" usage() returned a malformed event (skipped)`);
      continue;
    }
    events.push(parsed.data);
  }
  return events;
}

/** Fail-open resume command builder for a plugin tool. */
export function buildPluginResumeCommand(
  tool: PluginTool,
  target: PluginResumeTarget,
  opts: { fork?: boolean } = {},
): string | null {
  if (!tool.buildResumeCommand) return null;
  try {
    return tool.buildResumeCommand(target, opts);
  } catch (err) {
    warnOnce(`resume:${tool.id}`, `plugin tool "${tool.id}" buildResumeCommand() failed: ${String(err)}`);
    return null;
  }
}
