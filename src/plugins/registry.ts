// Runtime loader and registry for O3 in-process JS/TS plugins.
//
// Plugins live in `getPluginsDir()` (`~/.local/share/sessions/plugins/` by default,
// override via `SESSIONS_PLUGINS_DIR`). Loading is idempotent per directory,
// fail-open (a broken plugin warns to stderr and never breaks built-in tools),
// and safe under `--mcp` (console stdout calls are redirected to stderr so no
// plugin can corrupt the stdio JSON-RPC stream).

import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { format } from 'node:util';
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

export interface LoadPluginsOptions {
  /** Force reload even if already loaded for the current plugins directory. */
  force?: boolean;
  /** Redirect `console.log`/`info`/`debug` to stderr so `--mcp` stdout stays clean. */
  mcpSafe?: boolean;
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

/** Redirect console stdout methods to stderr so in-process plugins cannot corrupt `--mcp` stdio. */
export function enableMcpConsoleGuard(): void {
  if (_mcpGuardActive) return;
  _mcpGuardActive = true;
  const toStderr = (...args: Parameters<typeof format>): void => {
    process.stderr.write(format(...args) + '\n');
  };
  console.log = toStderr;
  console.info = toStderr;
  console.debug = toStderr;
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

async function importOnePlugin(entryPath: string, ctx: PluginContext): Promise<void> {
  let mod: object;
  try {
    // SAFETY: dynamic import() resolves to an ES module namespace object.
    mod = (await import(pathToFileURL(entryPath).href)) as object;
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
      candidate = await parsedMod.data.default(ctx);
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

  const run = (async () => {
    for (const entry of entries) {
      await importOnePlugin(entry, ctx);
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

export function isValidTool(id: string): boolean {
  return id === 'claude' || id === 'codex' || id === 'pi' || id === 'opencode' || _tools.has(id);
}

/** Fail-open discovery across a single plugin tool. */
export async function discoverFromPluginTool(tool: PluginTool): Promise<DiscoveredPluginSession[]> {
  try {
    return await tool.discover();
  } catch (err) {
    warnOnce(`discover:${tool.id}`, `plugin tool "${tool.id}" discover() failed: ${String(err)}`);
    return [];
  }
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

/** Fail-open read + normalization to JSONL lines for a plugin tool. */
export function readPluginSessionLines(tool: PluginTool, filePath: string): string[] {
  try {
    const normalized = tool.read(filePath);
    if (!normalized) return [];
    return serializeNormalizedSession(normalized);
  } catch (err) {
    warnOnce(`read:${tool.id}`, `plugin tool "${tool.id}" read() failed: ${String(err)}`);
    return [];
  }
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

/** Fail-open usage extraction for a plugin tool. */
export async function collectPluginUsage(tool: PluginTool, opts: PluginUsageOptions): Promise<PluginUsageEvent[]> {
  if (!tool.usage) return [];
  try {
    return await tool.usage(opts);
  } catch (err) {
    warnOnce(`usage:${tool.id}`, `plugin tool "${tool.id}" usage() failed: ${String(err)}`);
    return [];
  }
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
