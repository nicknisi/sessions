import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearCache, closeDb, searchSessions } from './cache';
import { parseArgs } from './cli';
import { runGetSessionMessages, runSearchSessions } from './mcp';
import { GetSessionMessagesOutput, SearchSessionsOutput } from './mcp-schemas';
import { formatLine } from './display';
import { closingMessages } from './parser';
import { extractUserText } from './extract-util';
import { renderPreview } from './preview';
import { readRovoSession } from './rovo';
import { scanSessions } from './scanner';
import { buildResumeCommand } from './search-format';
import { readSessionLines } from './session-io';
import { inspectReport } from './vault/cli';
import { loadManifest } from './vault/archive';

const id = '0d612f56-d741-4d51-9704-fbb3e2aab030';
const snapshot = {
  id,
  prompts: ['Find a blueflower'],
  message_history: [
    {
      kind: 'request',
      timestamp: '2026-05-01T19:00:00Z',
      parts: [
        { part_kind: 'system-prompt', content: 'hiddenpolicy' },
        { part_kind: 'user-prompt', content: 'hiddencontext' },
        { part_kind: 'user-prompt', content: 'Find a blueflower' },
        { part_kind: 'tool-return', content: 'hiddentool' },
      ],
    },
    {
      kind: 'response',
      timestamp: '2026-05-02T11:00:00Z',
      parts: [
        { part_kind: 'thinking', content: 'hiddenthoughts' },
        { part_kind: 'tool-call', content: 'hiddencommand' },
        { part_kind: 'text', content: 'Periwinkle' },
      ],
    },
  ],
};
let tmp: string, root: string, dir: string, file: string, meta: string, cwd: string, vault: string;
const saved = new Map<string, string | undefined>();

beforeEach(() => {
  closeDb();
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'sessions-rovo-')));
  root = join(tmp, '.rovo/sessions');
  dir = join(root, id);
  file = join(dir, 'session_context.json');
  meta = join(dir, 'metadata.json');
  cwd = join(tmp, "a user's garden");
  vault = join(tmp, 'vault');
  mkdirSync(cwd);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(snapshot));
  writeFileSync(meta, JSON.stringify({ workspace_path: cwd, title: 'Flowers', unrelated: 'hiddenmetadata' }));
  for (const [key, value] of Object.entries({
    SESSIONS_CACHE_DIR: join(tmp, 'cache'),
    SESSIONS_CLAUDE_DIR: join(tmp, 'claude'),
    SESSIONS_CODEX_DIR: join(tmp, 'codex'),
    SESSIONS_PI_DIR: join(tmp, 'pi'),
    SESSIONS_PI_EXTRA_DIRS: '',
    SESSIONS_OPENCODE_DB: join(tmp, 'opencode.db'),
    SESSIONS_ARCHIVE_DIR: vault,
    SESSIONS_ARCHIVE: '1',
    SESSIONS_ROVO_DIR: root,
    SESSIONS_REFRESH_INTERVAL_MS: '0',
    SESSIONS_OLLAMA_URL: 'http://127.0.0.1:1',
  })) {
    saved.set(key, process.env[key]);
    process.env[key] = value;
  }
});

afterEach(() => {
  closeDb();
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(tmp, { recursive: true, force: true });
});

test('Rovo respects --no-color even when stderr is a terminal', () => {
  const result = Bun.spawnSync(
    [
      process.execPath,
      '-e',
      `
    Object.defineProperty(process.stderr, 'isTTY', { value: true });
    delete process.env.NO_COLOR;
    const { toolColor, disableColors } = await import('./colors');
    if (!toolColor.rovo) process.exit(1);
    disableColors();
    if (toolColor.rovo) process.exit(2);
  `,
    ],
    { cwd: import.meta.dir },
  );
  expect(result.exitCode).toBe(0);
});

test('preview strips terminal controls from messages and retains visible text', () => {
  const response = 'First\n\x1b[2J\x1b[HSecond\x07';
  writeFileSync(file, JSON.stringify(snapshot).replace('"Periwinkle"', JSON.stringify(response)));
  const preview = renderPreview(file);
  expect(preview).not.toContain('\x1b[2J');
  expect(preview).not.toContain('\x1b[H');
  expect(preview).not.toContain('\x07');
  expect(stripVTControlCharacters(preview)).toContain('First\n ai  Second');
});

test('equal-length changes to the older file refresh both the index and the vault', async () => {
  const setTitle = (title: string, time: number) => {
    writeFileSync(meta, JSON.stringify({ workspace_path: cwd, title }));
    utimesSync(meta, time, time);
  };
  const t = 1700000000;
  utimesSync(file, t + 10, t + 10);
  setTitle('Flowers', t);
  expect((await searchSessions('flowers'))[0]?.customTitle).toBe('Flowers');
  setTitle('Violets', t + 1);
  expect((await searchSessions('violets'))[0]?.customTitle).toBe('Violets');
  expect(readFileSync(loadManifest(vault)[file]!.vaultPath, 'utf8')).toContain('Violets');
  expect(inspectReport(vault, file).text).toContain('revision:');
  setTitle('Violets', t + 20);
  await searchSessions('');
  writeFileSync(file, JSON.stringify(snapshot).replace('Periwinkle', 'Cornflower'));
  utimesSync(file, t + 11, t + 11);
  expect(await searchSessions('cornflower')).toHaveLength(1);
  expect(await searchSessions('periwinkle')).toEqual([]);
});

test('validated Rovo prompts keep literal tags in both search paths and MCP', async () => {
  const prompt = 'Explain <command-name>blueflower</command-name>';
  writeFileSync(file, JSON.stringify(snapshot).replaceAll('Find a blueflower', prompt));
  expect(await searchSessions('blueflower')).toHaveLength(1);
  expect(await scanSessions('', 'rovo', 'blueflower')).toHaveLength(1);
  const result = GetSessionMessagesOutput.parse((await runGetSessionMessages({ filePath: file })).structuredContent);
  expect(result.messages[0]).toEqual({ role: 'user', text: prompt });
  expect(closingMessages(readSessionLines(file)).user).toBe(prompt);
  expect(extractUserText({ type: 'user', message: { content: prompt } })).toBe('Explain ');
  expect(await searchSessions('hiddencontext')).toEqual([]);
});

test('Rovo is opt-in; index and fallback share identity, scope and visible turns', async () => {
  delete process.env.SESSIONS_ROVO_DIR;
  expect(await searchSessions('')).toEqual([]);
  expect(await scanSessions('', 'rovo', '')).toEqual([]);
  expect(loadManifest(vault)).toEqual({});
  process.env.SESSIONS_ROVO_DIR = root;
  expect(parseArgs(['--tool', 'rovo']).toolFilter).toBe('rovo');
  const fields = {
    tool: 'rovo',
    sessionId: id,
    cwd,
    filePath: file,
    customTitle: 'Flowers',
    messageCount: 2,
    createdAt: '2026-05-01',
    date: '2026-05-02',
  };
  for (const query of ['blueflower', 'periwinkle', 'flowers']) {
    const indexed = await searchSessions(query, { tool: 'rovo', project: cwd });
    const scanned = await scanSessions(cwd, 'rovo', query);
    expect(indexed).toHaveLength(1);
    expect(scanned).toHaveLength(1);
    expect(indexed[0]).toMatchObject(fields);
    expect(scanned[0]).toMatchObject(fields);
  }
  expect(await searchSessions('hiddencontext')).toEqual([]);
  expect(await scanSessions('', 'rovo', 'hiddentool')).toEqual([]);
  expect(await scanSessions(cwd + '-other', 'rovo', '')).toEqual([]);
  expect(await searchSessions('', { tool: 'codex' })).toEqual([]);
  expect(renderPreview(file)).toContain('Periwinkle');
  expect(renderPreview(file)).not.toContain('hidden');
  const result = SearchSessionsOutput.parse(
    (await runSearchSessions({ tool: 'rovo', query: 'periwinkle' })).structuredContent,
  );
  expect(result.results[0]?.messageHits?.[0]?.index).toBe(1);
  const messages = GetSessionMessagesOutput.parse((await runGetSessionMessages({ filePath: file })).structuredContent);
  expect(messages.messages).toEqual([
    { role: 'user', text: 'Find a blueflower' },
    { role: 'assistant', text: 'Periwinkle' },
  ]);
});

test('changed snapshots replace hits; the vault preserves only the conversation under the original ID', async () => {
  expect(await searchSessions('periwinkle')).toHaveLength(1);
  expect(readFileSync(file, 'utf8')).toBe(JSON.stringify(snapshot));
  writeFileSync(file, JSON.stringify(snapshot).replace('Periwinkle', 'Iris'));
  expect(await searchSessions('periwinkle')).toEqual([]);
  expect(await searchSessions('iris')).toHaveLength(1);
  writeFileSync(meta, JSON.stringify({ workspace_path: cwd, title: 'Violets' }));
  expect((await searchSessions('violets'))[0]?.customTitle).toBe('Violets');
  const archived = loadManifest(vault)[file]!;
  expect(archived.sessionId).toBe(id);
  const filtered = readFileSync(archived.vaultPath, 'utf8');
  expect(filtered).not.toContain('hidden');
  expect(filtered).toBe(readSessionLines(file).join('\n'));
  rmSync(dir, { recursive: true });
  closeDb();
  clearCache();
  expect((await searchSessions('iris'))[0]?.sessionId).toBe(id);
  expect(readSessionLines(file).join('\n')).toBe(filtered);
  delete process.env.SESSIONS_ROVO_DIR;
  expect(await searchSessions('iris')).toEqual([]);
  expect(readSessionLines(file)).toEqual([]);
  expect(loadManifest(vault)[file]).toEqual(archived);
});

test('a late match in a multiline reply stays visible on one picker line', async () => {
  const reply = 'before '.repeat(45) + '\n\tPeriwinkle\t\n' + 'after '.repeat(30);
  writeFileSync(file, JSON.stringify(snapshot).replace('"Periwinkle"', JSON.stringify(reply)));
  const indexed = await searchSessions('periwinkle');
  const scanned = await scanSessions('', 'rovo', 'periwinkle');
  for (const result of [indexed[0]!, scanned[0]!]) {
    expect(result.displayText).toContain('Periwinkle');
    const line = formatLine(result, 180);
    expect(line).not.toContain('\n');
    expect(line.split('\t')).toHaveLength(7);
    expect(line.split('\t')[6]).toContain('Periwinkle');
  }
});

test('a broken or linked replacement never resurrects a previous vault entry', async () => {
  expect(await searchSessions('blueflower')).toHaveLength(1);
  const original = loadManifest(vault)[file]!;
  for (const value of [
    '{',
    JSON.stringify({ ...snapshot, id: 'different' }),
    JSON.stringify({ ...snapshot, workspace_path: tmp }),
  ]) {
    writeFileSync(file, value);
    expect(await searchSessions('blueflower')).toEqual([]);
    expect(readSessionLines(file)).toEqual([]);
  }
  rmSync(file);
  symlinkSync(original.vaultPath, file);
  expect(await searchSessions('blueflower')).toEqual([]);
  expect(readSessionLines(file)).toEqual([]);
  expect(loadManifest(vault)[file]).toEqual(original);
});

test('skip oversized files before JSON parsing', () => {
  truncateSync(meta, 256 * 1024 + 1);
  expect(readRovoSession(file)).toEqual([]);
  writeFileSync(meta, JSON.stringify({ workspace_path: cwd }));
  truncateSync(file, 64 * 1024 * 1024 + 1);
  expect(readRovoSession(file)).toEqual([]);
});

test('SESSIONS_ARCHIVE=0 skips the Rovo copy', async () => {
  process.env.SESSIONS_ARCHIVE = '0';
  expect(await searchSessions('blueflower')).toHaveLength(1);
  expect(loadManifest(vault)).toEqual({});
  rmSync(file);
  expect(await searchSessions('blueflower')).toEqual([]);
});

test('skip partial and mismatched sessions and reject symlinks', async () => {
  for (const text of [
    '{',
    '{}',
    JSON.stringify({ ...snapshot, id: 'other' }),
    JSON.stringify({ ...snapshot, prompts: [] }),
    JSON.stringify({ ...snapshot, message_history: {} }),
    JSON.stringify({ ...snapshot, prompts: ['unrelated'] }),
  ]) {
    writeFileSync(file, text);
    expect(readRovoSession(file)).toEqual([]);
  }
  writeFileSync(file, JSON.stringify(snapshot));
  for (const workspace_path of ['relative', cwd + '\tbad']) {
    writeFileSync(meta, JSON.stringify({ workspace_path }));
    expect(readRovoSession(file)).toEqual([]);
  }
  writeFileSync(meta, JSON.stringify({ workspace_path: cwd, id: 'different' }));
  expect(readRovoSession(file)).toEqual([]);
  rmSync(meta);
  expect(readRovoSession(file)).toEqual([]);
  const outside = join(tmp, 'metadata.json');
  writeFileSync(outside, JSON.stringify({ workspace_path: cwd }));
  symlinkSync(outside, meta);
  expect(readRovoSession(file)).toEqual([]);
  rmSync(meta);
  writeFileSync(meta, JSON.stringify({ workspace_path: cwd }));
  rmSync(file);
  mkdirSync(file);
  expect(readRovoSession(file)).toEqual([]);
  rmSync(file, { recursive: true });
  writeFileSync(outside, JSON.stringify(snapshot));
  symlinkSync(outside, file);
  expect(await searchSessions('')).toEqual([]);
  expect(loadManifest(vault)).toEqual({});
});

test('ignore directories outside the configured root, non-UUID folders and links to other stores', async () => {
  const nested = join(root, 'not-a-uuid');
  mkdirSync(nested);
  writeFileSync(join(nested, 'metadata.json'), JSON.stringify({ workspace_path: cwd }));
  writeFileSync(join(nested, 'session_context.json'), JSON.stringify({ ...snapshot, id: 'not-a-uuid' }));
  const alias = join(tmp, 'alias');
  mkdirSync(alias);
  symlinkSync(dir, join(alias, id), 'dir');
  expect(await scanSessions('', 'rovo', '')).toHaveLength(1);
  process.env.SESSIONS_ROVO_DIR = alias;
  expect(await scanSessions('', 'rovo', '')).toEqual([]);
  expect(readSessionLines(file)).toEqual([]);
  expect(readRovoSession(join(alias, id, 'session_context.json'))).toEqual([]);
});

test('resume restores the folder UUID in the quoted workspace', () => {
  const command = buildResumeCommand({ tool: 'rovo', sessionId: id, cwd, filePath: file });
  writeFileSync(join(tmp, 'rovo'), '#!/bin/sh\npwd\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
  const result = Bun.spawnSync(['/bin/sh', '-c', command], { env: { PATH: tmp } });
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toBe(`${cwd}\nrun\n--restore\n${id}\n`);
});
