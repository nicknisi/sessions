#!/usr/bin/env bun
/**
 * Standalone compatibility bridge allowing JS/TS `SessionsPlugin` modules
 * (`export default plugin | (ctx) => plugin`) to run unchanged as O1
 * out-of-process JSON-RPC 2.0 stdio plugins under `sessions-blood`.
 *
 * Intentionally has zero third-party imports so it can be installed anywhere
 * (e.g. ~/.local/share/sessions/plugin-bridge.ts) without a node_modules tree.
 *
 * Modes:
 *   bun run plugin-bridge.ts <entry>                       -> JSON-RPC 2.0 stdio server
 *   bun run plugin-bridge.ts --manifest <entry>            -> print static plugin.json manifest
 *   bun run plugin-bridge.ts --command <entry> <cmd> [..]  -> run plugin CLI subcommand with TTY
 */
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { format } from 'node:util';

type RpcId = string | number | null;

interface BridgeCtx {
  homeDir: string;
  dataDir: string;
  pluginsDir: string;
  isMcp(): boolean;
  warn(message: string): void;
}

interface StatInfo {
  mtimeMs: number;
  size: number;
}

interface DiscoveredItem {
  path: string;
}

interface ResumeTarget {
  tool: string;
  cwd: string;
  sessionId: string;
  filePath: string;
}

interface BridgePluginTool {
  id: string;
  label?: string;
  color?: string;
  pathPrefixes?: string[];
  discover(): DiscoveredItem[] | Promise<DiscoveredItem[]>;
  stat(filePath: string): StatInfo | null;
  read(filePath: string): object | null;
  collectSubagentText?(filePath: string): string;
  buildResumeCommand?(target: ResumeTarget, opts: { fork?: boolean }): string;
  launchArgs?(prompt: string): string[];
  usage?(opts: { since?: string; offline?: boolean }): object[] | Promise<object[]>;
  close?(): void;
}

interface BridgePluginCommand {
  name: string;
  description?: string;
  run(argv: string[], ctx: BridgeCtx): void | Promise<void>;
}

interface BridgePlugin {
  name: string;
  version?: string;
  description?: string;
  tools?: BridgePluginTool[];
  commands?: BridgePluginCommand[];
  providerLabels?: Record<string, string>;
}

interface RpcRequest {
  jsonrpc?: string;
  id?: RpcId;
  method?: string;
  params?: {
    homeDir?: string;
    dataDir?: string;
    pluginsDir?: string;
    isMcp?: boolean;
    toolId?: string;
    filePath?: string;
    target?: ResumeTarget;
    fork?: boolean;
    prompt?: string;
    since?: string;
    offline?: boolean;
  };
}

type RpcResultPayload =
  | { ok: true; name?: string }
  | { sessions: Array<{ path: string; mtimeMs: number; size: number }> }
  | { found: boolean; mtimeMs: number; size: number }
  | { found: true; session: object }
  | { found: false }
  | { text: string }
  | { command: string }
  | { args: string[] }
  | { events: object[] };

type RpcResponse =
  | { jsonrpc: '2.0'; id: RpcId; result: RpcResultPayload }
  | { jsonrpc: '2.0'; id: RpcId; error: { code: number; message: string } };

function isNonEmptyString(v: string | undefined | null): v is string {
  return Object.prototype.toString.call(v) === '[object String]' && (v ?? '').length > 0;
}

function defaultCtx(
  isMcpFlag: boolean,
  overrides?: { homeDir?: string; dataDir?: string; pluginsDir?: string },
): BridgeCtx {
  const homeDir = overrides?.homeDir || process.env.SESSIONS_HOME || homedir();
  const dataDir = overrides?.dataDir || process.env.SESSIONS_DATA_DIR || join(homeDir, '.local', 'share', 'sessions');
  const pluginsDir = overrides?.pluginsDir || process.env.SESSIONS_PLUGINS_DIR || join(dataDir, 'plugins');
  return {
    homeDir,
    dataDir,
    pluginsDir,
    isMcp: () => isMcpFlag,
    warn: (msg: string) => {
      process.stderr.write(`sessions plugin: ${msg}\n`);
    },
  };
}

function redirectConsoleToStderr(): void {
  const write = (...items: Array<string | number | boolean | object | null | undefined>) => {
    process.stderr.write(format(...items) + '\n');
  };
  console.log = write;
  console.info = write;
  console.debug = write;
}

interface ImportedModule {
  default?: BridgePlugin | ((ctx: BridgeCtx) => BridgePlugin | Promise<BridgePlugin>);
}

async function loadPlugin(entryPath: string, ctx: BridgeCtx): Promise<BridgePlugin> {
  const abs = resolve(entryPath);
  // SAFETY: dynamic ESM import returns a module namespace object whose default export
  // is validated below before use as a BridgePlugin or factory.
  const mod = (await import(pathToFileURL(abs).href)) as ImportedModule;
  const exp = mod?.default;
  if (!exp) throw new Error(`plugin ${abs} has no default export`);
  const plugin = exp instanceof Function ? await exp(ctx) : exp;
  if (!plugin || !isNonEmptyString(plugin.name)) {
    throw new Error(`plugin ${abs} default export missing required string field "name"`);
  }
  return plugin;
}

const args = process.argv.slice(2);

if (args[0] === '--manifest') {
  const entry = args[1];
  if (!entry) {
    process.stderr.write('usage: plugin-bridge.ts --manifest <entry>\n');
    process.exit(2);
  }
  redirectConsoleToStderr();
  const absEntry = resolve(entry);
  const bridgePath = resolve(process.argv[1] ?? '');
  const plugin = await loadPlugin(absEntry, defaultCtx(true));
  const manifest = {
    name: plugin.name,
    version: plugin.version ?? '',
    description: plugin.description ?? '',
    command: ['bun', 'run', bridgePath, absEntry],
    entry: absEntry,
    tools: (plugin.tools ?? []).map((t) => ({
      id: t.id,
      label: t.label ?? t.id,
      color: t.color ?? 'gray',
      pathPrefixes: Array.isArray(t.pathPrefixes) ? t.pathPrefixes : [],
    })),
    commands: (plugin.commands ?? []).map((c) => ({
      name: c.name,
      description: c.description ?? '',
    })),
    providerLabels: plugin.providerLabels ?? {},
  };
  process.stdout.write(JSON.stringify(manifest, null, 2) + '\n');
  process.exit(0);
}

if (args[0] === '--command') {
  const entry = args[1];
  const cmdName = args[2];
  if (!entry || !cmdName) {
    process.stderr.write('usage: plugin-bridge.ts --command <entry> <cmd> [-- args...]\n');
    process.exit(2);
  }
  const rest = args[3] === '--' ? args.slice(4) : args.slice(3);
  const ctx = defaultCtx(false);
  const plugin = await loadPlugin(entry, ctx);
  const cmd = (plugin.commands ?? []).find((c) => c.name === cmdName);
  if (!cmd) {
    process.stderr.write(`plugin ${plugin.name}: unknown command "${cmdName}"\n`);
    process.exit(1);
  }
  await cmd.run(rest, ctx);
  process.exit(0);
}

// Default: newline-delimited JSON-RPC 2.0 server over stdio.
const rawEntry = args[0];
if (!rawEntry) {
  process.stderr.write('usage: plugin-bridge.ts <entry>\n');
  process.exit(2);
}
const pluginEntry: string = rawEntry;

redirectConsoleToStderr();

let loadedPlugin: BridgePlugin | null = null;
const toolsById = new Map<string, BridgePluginTool>();

async function ensureLoaded(initParams?: RpcRequest['params']): Promise<BridgePlugin> {
  if (loadedPlugin) return loadedPlugin;
  const ctx = defaultCtx(Boolean(initParams?.isMcp), {
    homeDir: initParams?.homeDir,
    dataDir: initParams?.dataDir,
    pluginsDir: initParams?.pluginsDir,
  });
  loadedPlugin = await loadPlugin(pluginEntry, ctx);
  for (const t of loadedPlugin.tools ?? []) {
    toolsById.set(t.id, t);
  }
  return loadedPlugin;
}

function writeResponse(resp: RpcResponse): void {
  process.stdout.write(JSON.stringify(resp) + '\n');
}

async function handleRequest(req: RpcRequest): Promise<void> {
  const id = req.id;
  const method = req.method ?? '';
  const params = req.params ?? {};

  try {
    if (method === 'initialize') {
      const p = await ensureLoaded(params);
      if (id !== undefined) writeResponse({ jsonrpc: '2.0', id, result: { ok: true, name: p.name } });
      return;
    }

    if (method === 'shutdown') {
      for (const t of toolsById.values()) {
        try {
          t.close?.();
        } catch {}
      }
      if (id !== undefined) writeResponse({ jsonrpc: '2.0', id, result: { ok: true } });
      process.exit(0);
    }

    await ensureLoaded();
    const toolId = params.toolId ?? '';
    const tool = toolsById.get(toolId);
    if (!tool) {
      if (id !== undefined) {
        writeResponse({ jsonrpc: '2.0', id, error: { code: -32602, message: `unknown toolId: ${toolId}` } });
      }
      return;
    }

    let result: RpcResultPayload;
    switch (method) {
      case 'tool/discover': {
        const discovered = (await tool.discover()) ?? [];
        const sessions = discovered.map((d) => {
          const st = tool.stat(d.path);
          return {
            path: d.path,
            mtimeMs: st ? st.mtimeMs : 0,
            size: st ? st.size : 0,
          };
        });
        result = { sessions };
        break;
      }
      case 'tool/stat': {
        const st = tool.stat(params.filePath ?? '');
        result = st ? { found: true, mtimeMs: st.mtimeMs, size: st.size } : { found: false, mtimeMs: 0, size: 0 };
        break;
      }
      case 'tool/read': {
        const session = tool.read(params.filePath ?? '');
        result = session ? { found: true, session } : { found: false };
        break;
      }
      case 'tool/subagentText': {
        const text = tool.collectSubagentText ? tool.collectSubagentText(params.filePath ?? '') : '';
        result = { text: text ?? '' };
        break;
      }
      case 'tool/buildResumeCommand': {
        const target = params.target ?? { tool: toolId, cwd: '', sessionId: '', filePath: '' };
        const command = tool.buildResumeCommand ? tool.buildResumeCommand(target, { fork: Boolean(params.fork) }) : '';
        result = { command: command ?? '' };
        break;
      }
      case 'tool/launchArgs': {
        const launch = tool.launchArgs ? tool.launchArgs(params.prompt ?? '') : [];
        result = { args: launch ?? [] };
        break;
      }
      case 'tool/usage': {
        const events = tool.usage ? await tool.usage({ since: params.since, offline: Boolean(params.offline) }) : [];
        result = { events: events ?? [] };
        break;
      }
      default:
        if (id !== undefined) {
          writeResponse({ jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method: ${method}` } });
        }
        return;
    }

    if (id !== undefined) writeResponse({ jsonrpc: '2.0', id, result });
  } catch (err) {
    if (id !== undefined) {
      writeResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
      });
    }
  }
}

let buffer = '';
let requestQueue: Promise<void> = Promise.resolve();

function enqueueLine(line: string): void {
  requestQueue = requestQueue.then(async () => {
    try {
      // SAFETY: JSON-RPC 2.0 frames arriving over stdin are validated field-by-field
      // inside handleRequest before invoking any plugin method.
      const msg = JSON.parse(line) as RpcRequest;
      await handleRequest(msg);
    } catch (err) {
      writeResponse({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: err instanceof Error ? err.message : 'parse error' },
      });
    }
  });
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  buffer += chunk;
  while (true) {
    const nl = buffer.indexOf('\n');
    if (nl < 0) break;
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (line) enqueueLine(line);
  }
});

process.stdin.on('end', () => {
  const trailing = buffer.trim();
  buffer = '';
  if (trailing) enqueueLine(trailing);
  void requestQueue.finally(() => {
    for (const t of toolsById.values()) {
      try {
        t.close?.();
      } catch {}
    }
    process.exit(0);
  });
});
