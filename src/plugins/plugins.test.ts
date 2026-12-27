import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { closeDb, refreshIndex, searchSessions, grepSessions, getContextPrimer } from '../cache';
import { buildSessionDigest } from '../digest';
import { extractCommands } from '../extract-commands';
import { extractErrors } from '../extract-errors';
import { extractFiles, extractFilesRead } from '../extract-files';
import { extractThinking } from '../extract-thinking';
import { createServer } from '../mcp';
import { renderPreview } from '../preview';
import { aggregate } from '../report/aggregate';
import { gatherEvents } from '../report/extract';
import { buildResumeCommand } from '../search-format';
import { readSessionLines } from '../session-io';
import { addPlugin, formatPluginList, removePlugin } from './cli';
import { serializeNormalizedSession } from './normalize';
import {
  discoverFromPluginTool,
  findPluginCommand,
  findPluginTool,
  getLoadedPlugins,
  getPluginErrors,
  getPluginProviderLabel,
  getPluginToolLabel,
  isValidTool,
  loadPlugins,
  resetPlugins,
} from './registry';

interface EnvSnapshot {
  [key: string]: string | undefined;
}

let tmp: string;
let savedEnv: EnvSnapshot;

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'sessions-plugins-test-'));
  savedEnv = {
    SESSIONS_HOME: process.env.SESSIONS_HOME,
    SESSIONS_DATA_DIR: process.env.SESSIONS_DATA_DIR,
    SESSIONS_CACHE_DIR: process.env.SESSIONS_CACHE_DIR,
    SESSIONS_ARCHIVE_DIR: process.env.SESSIONS_ARCHIVE_DIR,
    SESSIONS_PLUGINS_DIR: process.env.SESSIONS_PLUGINS_DIR,
    SESSIONS_CLAUDE_DIR: process.env.SESSIONS_CLAUDE_DIR,
    SESSIONS_PI_DIR: process.env.SESSIONS_PI_DIR,
    SESSIONS_PI_EXTRA_DIRS: process.env.SESSIONS_PI_EXTRA_DIRS,
    SESSIONS_CODEX_DIR: process.env.SESSIONS_CODEX_DIR,
    SESSIONS_OPENCODE_DB: process.env.SESSIONS_OPENCODE_DB,
  };
});

beforeEach(() => {
  closeDb();
  resetPlugins();
  const runDir = mkdtempSync(join(tmp, 'run-'));
  process.env.SESSIONS_HOME = join(runDir, 'home');
  process.env.SESSIONS_DATA_DIR = join(runDir, 'data');
  process.env.SESSIONS_CACHE_DIR = join(runDir, 'cache');
  process.env.SESSIONS_ARCHIVE_DIR = join(runDir, 'archive');
  process.env.SESSIONS_PLUGINS_DIR = join(runDir, 'plugins');
  process.env.SESSIONS_CLAUDE_DIR = join(runDir, 'claude');
  process.env.SESSIONS_PI_DIR = join(runDir, 'pi');
  delete process.env.SESSIONS_PI_EXTRA_DIRS;
  process.env.SESSIONS_CODEX_DIR = join(runDir, 'codex');
  process.env.SESSIONS_OPENCODE_DB = join(runDir, 'opencode.db');
});

afterAll(() => {
  closeDb();
  resetPlugins();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(tmp, { recursive: true, force: true });
});

function writeSamplePlugin(dir: string, repoDir: string, liveFlagFile: string): string {
  const pluginDir = join(dir, 'sample-agent');
  mkdirSync(pluginDir, { recursive: true });
  const entry = join(pluginDir, 'index.ts');
  writeFileSync(
    entry,
    `
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const REPO = ${JSON.stringify(repoDir)};
const LIVE_FLAG = ${JSON.stringify(liveFlagFile)};
const HANDLE = join(REPO, '.sample-store', 'sess-alpha');

export default function samplePlugin() {
  return {
    name: 'sample-agent',
    version: '1.0.0',
    description: 'Test O3 plugin',
    providerLabels: { 'sample-cloud': 'Sample Cloud' },
    commands: [
      {
        name: 'sample',
        description: 'Sample plugin command',
        run() {},
      },
    ],
    tools: [
      {
        id: 'sample',
        label: 'Sample Agent',
        color: 'cyan',
        ownsPath(p) {
          return p === HANDLE;
        },
        discover() {
          return existsSync(LIVE_FLAG) ? [{ path: HANDLE }] : [];
        },
        stat(p) {
          if (p !== HANDLE || !existsSync(LIVE_FLAG)) return null;
          return { mtimeMs: 1777051235000, size: 42 };
        },
        read(p) {
          if (p !== HANDLE || !existsSync(LIVE_FLAG)) return null;
          return {
            cwd: REPO,
            timestamp: '2026-04-24T17:17:56.000Z',
            title: 'Refactor widget cache',
            branch: 'feat/widget-cache',
            resumeCommand: "cd '" + REPO + "' && sample --resume sess-alpha",
            messages: [
              { role: 'user', timestamp: '2026-04-24T17:17:56.000Z', text: 'System rules injected', genuine: false },
              { role: 'user', timestamp: '2026-04-24T17:18:00.000Z', text: 'Fix the frobnitz cache invalidation race', genuine: true },
              {
                role: 'assistant',
                timestamp: '2026-04-24T17:18:10.000Z',
                text: 'Updated cache invalidation in src/widget.ts and ran bun test.',
                thinking: 'Checking whether the cache key includes generation id.',
                tools: [
                  { name: 'read', kind: 'read', paths: [join(REPO, 'src/readme.md')], input: { path: join(REPO, 'src/readme.md') } },
                  { name: 'edit', kind: 'edit', paths: [join(REPO, 'src/widget.ts')], input: { file_path: join(REPO, 'src/widget.ts') } },
                  { name: 'exec', kind: 'exec', command: 'bun test src/widget.test.ts', input: { command: 'bun test src/widget.test.ts' }, error: 'exit 1: assertion failed' },
                ],
              },
            ],
          };
        },
        usage() {
          return [
            {
              provider: 'sample-cloud',
              model: 'claude-sonnet-4-6',
              timestamp: '2026-04-24T17:18:10.000Z',
              sessionId: 'sess-alpha',
              projectPath: REPO,
              tokens: { input: 1000, output: 2000, cacheRead: 10000, cacheWrite: 500 },
              dedupKey: 'sample:req-1',
            },
            // Duplicate dedupKey must be collapsed by core dedupeEvents
            {
              provider: 'sample-cloud',
              model: 'claude-sonnet-4-6',
              timestamp: '2026-04-24T17:18:10.000Z',
              sessionId: 'sess-alpha',
              projectPath: REPO,
              tokens: { input: 1000, output: 2000, cacheRead: 10000, cacheWrite: 500 },
              dedupKey: 'sample:req-1',
            },
          ];
        },
        buildResumeCommand(target, opts) {
          return "cd '" + target.cwd + "' && sample --resume " + target.sessionId + (opts?.fork ? ' --fork' : '');
        },
        launchArgs(prompt) {
          return ['sample', '--', prompt];
        },
      },
    ],
  };
}
`,
  );
  return pluginDir;
}

describe('O3 plugin loader & safety guards', () => {
  test('loads valid plugins, skips broken ones, and rejects reserved tool/command names', async () => {
    const pluginsDir = process.env.SESSIONS_PLUGINS_DIR!;
    mkdirSync(pluginsDir, { recursive: true });

    // Broken plugin (syntax/runtime throw)
    writeFileSync(join(pluginsDir, '01-broken.ts'), `throw new Error('boom during import');`);

    // Reserved tool + command collision
    writeFileSync(
      join(pluginsDir, '02-reserved.ts'),
      `export default {
        name: 'reserved-test',
        tools: [{ id: 'claude', label: 'Fake', ownsPath: () => false, discover: () => [], stat: () => null, read: () => null }],
        commands: [{ name: 'report', description: 'hijack', run: () => {} }],
      };`,
    );

    // Valid single-file plugin whose discover() throws (fail-open)
    writeFileSync(
      join(pluginsDir, '03-flaky.ts'),
      `export default {
        name: 'flaky',
        tools: [{
          id: 'flaky',
          label: 'Flaky',
          ownsPath: () => false,
          discover: () => { throw new Error('disk offline'); },
          stat: () => null,
          read: () => null,
        }],
      };`,
    );

    await loadPlugins({ force: true });

    expect(getLoadedPlugins().map((p) => p.plugin.name)).toEqual(['reserved-test', 'flaky']);
    expect(findPluginTool('claude')).toBeUndefined();
    expect(findPluginCommand('report')).toBeUndefined();
    expect(findPluginTool('flaky')).toBeDefined();
    expect(isValidTool('flaky')).toBe(true);
    expect(isValidTool('nonexistent')).toBe(false);
    expect(getPluginErrors().length).toBeGreaterThanOrEqual(3);

    // Fail-open discover returns [] instead of throwing
    const flaky = findPluginTool('flaky')!;
    expect(await discoverFromPluginTool(flaky)).toEqual([]);
  });

  test('addPlugin (symlink + copy) and removePlugin manage the plugins directory cleanly', async () => {
    const srcRoot = mkdtempSync(join(tmp, 'src-plug-'));
    const repo = join(srcRoot, 'repo');
    mkdirSync(repo, { recursive: true });
    const flag = join(srcRoot, 'live');
    writeFileSync(flag, '1');
    const pluginDir = writeSamplePlugin(srcRoot, repo, flag);

    const added = addPlugin(pluginDir);
    expect(added.mode).toBe('symlink');
    expect(existsSync(added.dest)).toBe(true);

    await loadPlugins({ force: true });
    const listed = formatPluginList();
    expect(listed).toContain('sample-agent');
    expect(listed).toContain(`-> ${pluginDir}`);
    expect(listed).toContain('tools: sample');
    expect(listed).toContain('commands: sample');

    const removed = removePlugin('sample-agent');
    expect(removed).toBe(added.dest);
    expect(existsSync(added.dest)).toBe(false);

    // Also test --copy mode
    const copied = addPlugin(pluginDir, { copy: true, name: 'sample-copy' });
    expect(copied.mode).toBe('copy');
    expect(existsSync(join(copied.dest, 'index.ts'))).toBe(true);
    removePlugin('sample-copy');

    // Reject path traversal names on both add and remove
    expect(() => addPlugin(pluginDir, { name: '../escape' })).toThrow('invalid plugin name');
    expect(() => removePlugin('../escape')).toThrow('invalid plugin name');
    expect(() => removePlugin('.hidden')).toThrow('invalid plugin name');
  });
});

describe('O3 plugin end-to-end pipeline integration', () => {
  test('indexes, extracts files/commands/errors/thinking, digests, previews, archives to vault, reports usage, and serves via MCP', async () => {
    const repo = mkdtempSync(join(tmp, 'repo-'));
    const flag = join(repo, '.live');
    writeFileSync(flag, '1');

    const srcRoot = mkdtempSync(join(tmp, 'plugin-src-'));
    const pluginDir = writeSamplePlugin(srcRoot, repo, flag);
    addPlugin(pluginDir);
    await loadPlugins({ force: true });

    expect(getPluginToolLabel('sample')).toBe('Sample Agent');
    expect(getPluginProviderLabel('sample-cloud')).toBe('Sample Cloud');

    // 1. Index & search (embed: false keeps lexical assertions hermetic if Ollama is running locally)
    const ref = await refreshIndex({ embed: false });
    expect(ref.updated).toBe(1);

    const hits = await searchSessions('frobnitz', { tool: 'sample' });
    expect(hits).toHaveLength(1);
    const hit = hits[0]!;
    expect(hit.tool).toBe('sample');
    expect(hit.sessionId).toBe('sess-alpha');
    expect(hit.customTitle).toBe('Refactor widget cache');
    expect(hit.files).toEqual([join(repo, 'src/widget.ts'), join(repo, 'src/readme.md')]);
    expect(hit.commands).toEqual(['bun test src/widget.test.ts']);
    expect(hit.errored).toBe(true);

    // Non-genuine user injection must NOT be indexed into message_fts
    const injectedHits = await searchSessions('System rules injected', { tool: 'sample' });
    expect(injectedHits).toHaveLength(0);
    expect((await grepSessions('System rules injected', { tool: 'sample' })).totalHits).toBe(0);

    // 2. Extractors, digest, preview, resume
    const lines = readSessionLines(hit.filePath, 'sample');
    expect(extractFiles(lines, 'sample')).toEqual([join(repo, 'src/widget.ts')]);
    expect(extractFilesRead(lines, 'sample')).toEqual([join(repo, 'src/readme.md')]);
    expect(extractCommands(lines, 'sample')).toEqual(['bun test src/widget.test.ts']);
    expect(extractErrors(lines, 'sample').messages).toEqual(['exit 1: assertion failed']);
    expect(extractThinking(lines, 'sample')).toContain('generation id');

    const digest = buildSessionDigest(lines);
    expect(digest.exchangeCount).toBe(1);
    expect(digest.exchanges[0]!.user).toContain('frobnitz');

    const preview = await renderPreview(hit.filePath);
    expect(preview).toContain('sample');
    expect(preview).toContain('frobnitz');

    expect(buildResumeCommand(hit)).toBe(`cd '${repo}' && sample --resume sess-alpha`);
    expect(buildResumeCommand(hit, { fork: true })).toBe(`cd '${repo}' && sample --resume sess-alpha --fork`);

    // 3. Grep & context primer
    const grepRes = await grepSessions('frobnitz', { tool: 'sample' });
    expect(grepRes.totalHits).toBe(1);
    const primer = await getContextPrimer(
      { container: repo, gitCommonDir: join(repo, '.git'), currentWorktree: repo, branches: new Map([[repo, 'main']]) },
      { tool: 'sample' },
    );
    expect(primer.recent).toHaveLength(1);
    expect(primer.recent[0]!.branch).toBe('feat/widget-cache');

    // 4. Usage report & aggregation (deduped + custom labels)
    const emptyRoots = {
      claudeCode: join(tmp, 'empty-claude'),
      pi: join(tmp, 'empty-pi'),
      codex: join(tmp, 'empty-codex'),
      opencode: join(tmp, 'empty-oc.db'),
    };
    const events = await gatherEvents(emptyRoots, new Set(['sample']));
    expect(events).toHaveLength(1); // duplicate dedupKey collapsed
    const agg = aggregate({
      events,
      prs: [],
      now: '2026-04-25T00:00:00Z',
      tz: 'UTC',
      exclude: new Set(),
      priorDaily: [],
    });
    expect(agg.byTool).toHaveLength(1);
    expect(agg.byTool[0]!.label).toBe('Sample Agent');
    expect(agg.byProvider[0]!.label).toBe('Sample Cloud');
    expect(agg.summary.totalCostUSD).toBeGreaterThan(0);

    // 5. MCP protocol schema conformance with plugin tool
    const server = createServer();
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    const mcpSearch = await client.callTool({
      name: 'search_sessions',
      arguments: { query: 'frobnitz', tool: 'sample' },
    });
    expect(mcpSearch.isError).not.toBe(true);
    await Promise.all([client.close(), server.close()]);

    // 6. Vault durability: delete live source AND unload plugin -> vault copy still reads & resumes
    rmSync(flag);
    resetPlugins();
    const vaultLines = readSessionLines(hit.filePath, 'sample');
    expect(vaultLines.length).toBeGreaterThan(0);
    expect(buildResumeCommand(hit)).toBe(`cd '${repo}' && sample --resume sess-alpha`);
  });

  test('serializeNormalizedSession round-trips cleanly', () => {
    const lines = serializeNormalizedSession({
      cwd: '/tmp/proj',
      timestamp: '2026-04-24T10:00:00.000Z',
      title: 'Demo',
      resumeCommand: "open 'https://example.com/sessions/sess-1'",
      messages: [
        { role: 'user', text: 'hello', genuine: true },
        { role: 'assistant', text: 'hi', thinking: 'pondering' },
      ],
    });
    expect(lines.length).toBe(4);
    expect(extractThinking(lines, 'custom')).toBe('pondering');
  });
});
