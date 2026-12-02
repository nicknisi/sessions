import { describe, test, expect, beforeEach, afterAll } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gatherUsage, type ReportRoots } from './extract.ts';
import { archiveFile, saveManifest, type Manifest } from '../vault/archive.ts';

const tmp = mkdtempSync(join(tmpdir(), 'sessions-archive-roots-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let box = '';
let caseNo = 0;
let roots: ReportRoots;

type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;
interface JsonObject {
  [key: string]: JsonValue;
}

function line(sessionId: string, id: string, timestamp: string, agentId?: string): string {
  const message: JsonObject = {
    model: 'claude-opus-4-8',
    usage: { input_tokens: 100, output_tokens: 10 },
  };
  const rec: JsonObject = {
    type: 'assistant',
    sessionId,
    cwd: '/Users/x/Developer/sessions',
    timestamp,
    message,
  };
  if (id) {
    rec.requestId = 'req_' + id;
    message.id = 'msg_' + id;
  }
  if (agentId) {
    rec.agentId = agentId;
    rec.isSidechain = true;
  }
  return JSON.stringify(rec) + '\n';
}

function liveTranscript(rel: string, content: string): string {
  const p = join(roots.claudeCode, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, content);
  return p;
}

beforeEach(() => {
  box = join(tmp, `case${caseNo++}`);
  process.env.SESSIONS_CACHE_DIR = join(box, 'cache');
  const vault = join(box, 'archive');
  roots = { claudeCode: join(box, 'claude'), pi: join(box, 'no-pi'), codex: join(box, 'no-codex'), archive: vault };

  const manifest: Manifest = {};
  const archive = (path: string, sessionId: string) =>
    archiveFile({ path, tool: 'claude' }, { cwd: '/x', sessionId }, { mtime: 1, size: 1 }, manifest, vault);

  const gone = liveTranscript('proj/gone.jsonl', line('gone', 'g1', '2026-08-03T10:00:00Z'));
  liveTranscript('proj/gone/subagents/agent-a1.jsonl', line('gone', 'g2', '2026-08-03T11:00:00Z', 'a1'));
  archive(gone, 'gone');
  rmSync(gone);
  rmSync(join(roots.claudeCode, 'proj', 'gone'), { recursive: true });

  const both = liveTranscript('proj/both.jsonl', line('both', '', '2026-11-05T10:00:00Z'));
  archive(both, 'both');
  saveManifest(vault, manifest);
});

describe('report roots read the vault', () => {
  for (const noCache of [false, true]) {
    test(`counts an archive-only and a live+archived session once each (noCache=${noCache})`, async () => {
      const { events } = await gatherUsage(roots, undefined, { noCache });
      expect(events.map((e) => e.sessionId).sort()).toEqual(['both', 'gone', 'gone']);
      expect(events.find((e) => e.agent)?.agent?.id).toBe('a1');
    });
  }

  test('a since bound still reaches an archived session inside the window', async () => {
    const { events } = await gatherUsage(roots, undefined, { since: '2026-08-01', noCache: true });
    expect(events.filter((e) => e.sessionId === 'gone')).toHaveLength(2);
  });
});
