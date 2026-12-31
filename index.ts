import { spawn } from 'node:child_process';
import { basename } from 'node:path';
import { version } from './package.json';
import { parseArgs, getRepoRoot, toSearchOptions } from './src/cli';
import { C } from './src/colors';
import { scanSessions } from './src/scanner';
import { formatLine, formatLineage } from './src/display';
import { selectSession, selfArgv } from './src/select';
import { copyToClipboard } from './src/clipboard';
import { buildResumeCommand } from './src/search-format';
import type { Tool } from './src/types';

if (Bun.argv.includes('--version') || Bun.argv.includes('-v')) {
  process.stdout.write(`sessions ${version}\n`);
  process.exit(0);
}

if (Bun.argv.includes('--clear-cache')) {
  const { clearCache } = await import('./src/cache');
  clearCache();
  process.exit(0);
}

// Hidden: invoked by the selector's fzf --preview / builtin preview key. Reads one
// session file and prints a compact conversation rendering. Not for users directly.
if (Bun.argv[2] === '--preview' && Bun.argv[3]) {
  const { renderPreview } = await import('./src/preview');
  process.stdout.write((await renderPreview(Bun.argv[3])) + '\n');
  process.exit(0);
}

// Commands dispatch on the positional word only. Matching anywhere in argv
// (the old behavior) let a flag VALUE fire a command — `sessions wrapped
// --out cleanup` would have uninstalled the plugin and wiped the index.
const command = Bun.argv[2];

if (command === 'plugin') {
  const { runPluginCli } = await import('./src/plugins/cli');
  await runPluginCli(Bun.argv.slice(3));
  process.exit(0);
}

if (command === 'cleanup') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { clearCache } = await import('./src/cache');
  const { runUninstall } = await import('./src/setup');
  runUninstall();
  clearCache();
  process.exit(0);
}

if (Bun.argv.includes('--mcp')) {
  const { startMcpServer } = await import('./src/mcp');
  await startMcpServer();
  await new Promise(() => {});
}

if (command === 'setup') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { runSetup } = await import('./src/setup');
  runSetup({ hooks: Bun.argv.includes('--hooks') });
  process.exit(0);
}

if (command === 'uninstall') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { runUninstall } = await import('./src/setup');
  runUninstall();
  process.exit(0);
}

function openInBrowser(target: string): void {
  if (process.platform === 'win32') {
    Bun.spawnSync(['cmd', '/c', 'start', '', target]);
    return;
  }
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  Bun.spawnSync([opener, target]);
}

function indexInBackground(): void {
  if (process.env.SESSIONS_REFRESH === 'external') return;
  const [exe, ...args] = selfArgv();
  spawn(exe!, [...args, 'index'], { detached: true, stdio: 'ignore' }).unref();
}

if (command === 'report') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { parseReportArgs, runReport } = await import('./src/report/index.ts');
  const { renderReportTerminalCard } = await import('./src/report/terminal.ts');
  const opts = parseReportArgs(Bun.argv.slice(3));
  const res = await runReport(opts);
  if (!opts.stdout && opts.format !== 'text' && opts.format !== 'card' && process.stderr.isTTY) {
    process.stderr.write(renderReportTerminalCard(res.report, !process.env['NO_COLOR']));
  }
  if (!opts.stdout) {
    if (res.jsonPath) process.stderr.write(`wrote ${res.jsonPath}\n`);
    if (res.htmlPath) process.stderr.write(`wrote ${res.htmlPath}\n`);
  }
  if (res.htmlPath && !opts.out && !opts.stdout && !opts.noOpen) {
    openInBrowser(res.htmlPath);
  }
  indexInBackground();
  process.exit(0);
}

if (command === 'wrapped') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { parseWrappedArgs, runWrapped } = await import('./src/wrapped/index.ts');
  const { renderTerminalCard } = await import('./src/wrapped/terminal.ts');
  const opts = parseWrappedArgs(Bun.argv.slice(3));
  let printedCard = false;
  if (!opts.stdout && process.stderr.isTTY) {
    opts.onBeforeRoast = (data) => {
      printedCard = true;
      process.stderr.write(renderTerminalCard(data));
    };
  }
  const res = await runWrapped(opts);
  if (!printedCard && !opts.stdout && process.stderr.isTTY) {
    process.stderr.write(renderTerminalCard(res.data));
  }
  if (res.htmlPath) process.stderr.write(`wrote ${res.htmlPath}\n`);
  if (res.htmlPath && !opts.out && !opts.stdout) {
    openInBrowser(res.htmlPath);
  }
  indexInBackground();
  process.exit(0);
}

if (command === 'context') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { parseContextArgs, runContext } = await import('./src/context.ts');
  await runContext(parseContextArgs(Bun.argv.slice(3)));
  process.exit(0);
}

if (command === 'index') {
  const { refreshIndex } = await import('./src/cache');
  const result = await refreshIndex();
  // `total` counts every transcript file found, including those indexing skips (no cwd).
  process.stdout.write(`indexed ${result.updated} changed of ${result.total} transcript files\n`);
  process.exit(0);
}

if (command === 'digest') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { parseDigestArgs, runDigest } = await import('./src/digest.ts');
  await runDigest(parseDigestArgs(Bun.argv.slice(3)));
  process.exit(0);
}

if (command === 'continue') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { parseContinueArgs, runContinue } = await import('./src/continue.ts');
  await runContinue(parseContinueArgs(Bun.argv.slice(3)));
  process.exit(0);
}

if (command === 'memory') {
  const { runMemory } = await import('./src/memory/cli.ts');
  await runMemory(Bun.argv.slice(3));
  process.exit(0);
}

if (command === 'vault') {
  const { runVault } = await import('./src/vault/cli.ts');
  await runVault(Bun.argv.slice(3));
  process.exit(0);
}

if (command === 'why') {
  const { ensurePluginsLoaded } = await import('./src/plugins/registry');
  await ensurePluginsLoaded();
  const { runWhy } = await import('./src/why/cli.ts');
  await runWhy(Bun.argv.slice(3));
  process.exit(0);
}

// Load plugins before dispatching plugin subcommands or parsing `--tool` for interactive search.
const { createPluginContext, ensurePluginsLoaded, findPluginCommand } = await import('./src/plugins/registry');
await ensurePluginsLoaded();

if (command && !command.startsWith('-')) {
  const pluginCmd = findPluginCommand(command);
  if (pluginCmd) {
    await pluginCmd.run(Bun.argv.slice(3), createPluginContext());
    process.exit(0);
  }
}

const args = parseArgs(Bun.argv.slice(2));
const repoRoot = getRepoRoot(args.scopeHere);

if (args.searchQuery) {
  process.stderr.write(`${C.dim}  searching sessions...${C.reset}`);
}

const { searchSessions } = await import('./src/cache');
const { query, opts } = toSearchOptions(args, repoRoot);
let results;
try {
  results = await searchSessions(query, opts);
} catch {
  results = await scanSessions(repoRoot, args.toolFilter, args.searchQuery); // no-index fallback
}

if (results.length === 0) {
  if (args.searchQuery) process.stderr.write('\r\x1b[K');
  process.stderr.write(`${C.dim}No sessions found.${C.reset}\n`);
  process.exit(0);
}

const cols = parseInt(process.env.COLUMNS ?? '80', 10);
const lines = results.map((r) => formatLine(r, cols));

if (args.searchQuery) process.stderr.write('\r\x1b[K');

const selection = await selectSession(lines);
if (!selection) process.exit(0);

// TSV layout: filePath, cwd, tool, sessionId, exists, prompt, display
// (filePath leads so fzf --preview can reference {1}; the display column is what
// fzf shows and the builtin slices — both skip the leading metadata fields).
const parts = selection.split('\t');
const filePath = parts[0]!;
const fullPath = parts[1]!;
const tool = parts[2]!;
const sessionId = parts[3]!;
const exists = parts[4]!;
const prompt = parts[5]!;
const dirName = basename(fullPath);

process.stderr.write('\n');
process.stderr.write(`  ${C.bold}${dirName}${C.reset} ${C.dim}(${tool})${C.reset}\n`);
if (prompt) {
  process.stderr.write(`  ${C.dim}${prompt}${C.reset}\n`);
}
// Lineage (pi /tree forks + /fork parent) comes from the SessionResult, not the TSV
// fields — match the selection back to its result by sessionId+tool. Display-only:
// formatLineage basenames the raw parent path and never joins it back to the index.
const selected = results.find((r) => r.sessionId === sessionId && r.tool === tool);
const lineage = selected ? formatLineage(selected) : '';
if (lineage) {
  process.stderr.write(`  ${C.dim}${lineage}${C.reset}\n`);
}
process.stderr.write('\n');

// SAFETY: the TSV field was written by formatLine from a SessionResult's Tool, and the
// find() above matched it back to that same result.
const resumeCmd = buildResumeCommand({ tool: tool as Tool, cwd: fullPath, sessionId, filePath }, { fork: args.fork });

if (exists === 'deleted') {
  process.stderr.write(`  ${C.red}○${C.reset} ${C.bold}${fullPath}${C.reset} no longer exists\n`);
  process.stderr.write(`  ${C.dim}Recreate the directory first, then resume:${C.reset}\n`);
  process.stderr.write('\n');
}

process.stderr.write(`  ${C.cyan}${resumeCmd}${C.reset}\n`);

const copied = await copyToClipboard(resumeCmd);
if (copied) {
  process.stderr.write(`  ${C.dim}(copied to clipboard)${C.reset}\n`);
}

process.stderr.write('\n');
