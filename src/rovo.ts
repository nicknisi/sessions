import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { asJsonObject, asJsonString, jsonStrings, tryParse } from './extract-util';

const CONTEXT = 'session_context.json';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Rovo snapshots can include workplace context. Never discover a store implicitly.
function root(): string | undefined {
  const dir = process.env.SESSIONS_ROVO_DIR;
  return dir && isAbsolute(dir) ? resolve(dir) : undefined;
}

export function isRovoPath(path: string): boolean {
  return basename(path) === CONTEXT && UUID.test(basename(dirname(path))) && dirname(dirname(path)) === root();
}

export function discoverRovoSessions(): { path: string; tool: 'rovo' }[] {
  const dir = root();
  if (!dir) return [];
  try {
    if (!lstatSync(dir).isDirectory()) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && UUID.test(entry.name) && rovoStat(join(dir, entry.name, CONTEXT)))
      .map((entry) => ({ path: join(dir, entry.name, CONTEXT), tool: 'rovo' }));
  } catch {
    return [];
  }
}

// Only a removed session directory can be recovered from the vault. An
// incomplete write, linked directory or inconsistent snapshot is not a deletion.
export function rovoSourceGone(path: string): boolean {
  if (!isRovoPath(path)) return false;
  try {
    const parent = lstatSync(dirname(dirname(path)), { throwIfNoEntry: false });
    return !parent || (parent.isDirectory() && !lstatSync(dirname(path), { throwIfNoEntry: false }));
  } catch {
    return false;
  }
}

// Both files contribute to the projection. Check again at read time, including
// for callers holding a path from an older index rather than a fresh scan.
export function rovoStat(path: string): { mtimeMs: number; size: number } | null {
  if (!isRovoPath(path)) return null;
  const dir = dirname(path);
  try {
    if (!lstatSync(dirname(dir)).isDirectory() || !lstatSync(dir).isDirectory()) return null;
    const context = lstatSync(path);
    const meta = lstatSync(join(dir, 'metadata.json'));
    if (!context.isFile() || !meta.isFile() || !context.size || !meta.size) return null;
    // Both JSON objects have to fit in memory before we can project their turns.
    if (meta.size > 256 * 1024 || context.size > 64 * 1024 * 1024) return null;
    // Keep the newest mtime for ordering. Like OpenCode, use the cache's
    // second field as a revision signal. Either file can change independently,
    // even when the other one has a newer timestamp. Stay exact in SQLite and JS.
    const revision = Bun.hash.wyhash([context.mtimeMs, context.size, meta.mtimeMs, meta.size].join(':'));
    return { mtimeMs: Math.max(context.mtimeMs, meta.mtimeMs), size: Number(BigInt.asUintN(53, revision)) };
  } catch {
    return null;
  }
}

// Export just the conversation to the shared parser and vault. A user-prompt
// part can also be injected context, so require a match in the typed prompts.
export function readRovoSession(path: string): string[] {
  if (!rovoStat(path)) return [];
  const dir = dirname(path);
  try {
    const meta = tryParse(readFileSync(join(dir, 'metadata.json'), 'utf8'));
    const ctx = tryParse(readFileSync(path, 'utf8'));
    if (!meta || !ctx || ctx.id !== basename(dir) || !Array.isArray(ctx.message_history)) return [];
    const cwd = asJsonString(meta.workspace_path) ?? asJsonString(ctx.workspace_path);
    if (!cwd || !isAbsolute(cwd) || /\p{Cc}/u.test(cwd)) return [];
    if (meta.id !== undefined && meta.id !== ctx.id) return [];
    if (ctx.workspace_path !== undefined && ctx.workspace_path !== cwd) return [];
    const prompts = new Set(jsonStrings(ctx.prompts));
    if (!prompts.size) return [];

    const lines = [JSON.stringify({ type: 'session', cwd })];
    const title = asJsonString(meta.title)
      ?.replace(/\p{Cc}+/gu, ' ')
      .trim();
    if (title) lines.push(JSON.stringify({ type: 'custom-title', customTitle: title }));
    let hasPrompt = false;
    for (const item of ctx.message_history) {
      const turn = asJsonObject(item);
      if (!turn || !Array.isArray(turn.parts)) continue;
      const user = turn.kind === 'request';
      if (!user && turn.kind !== 'response') continue;
      const content: { type: string; text: string }[] = [];
      let timestamp = asJsonString(turn.timestamp);
      for (const value of turn.parts) {
        const part = asJsonObject(value);
        if (part?.part_kind !== (user ? 'user-prompt' : 'text')) continue;
        const text = asJsonString(part.content);
        if (!text?.trim() || (user && !prompts.has(text))) continue;
        content.push({ type: 'text', text });
        timestamp ??= asJsonString(part.timestamp);
      }
      if (!content.length) continue;
      if (user) hasPrompt = true;
      if (!hasPrompt) continue;
      lines.push(
        JSON.stringify({
          type: 'message',
          timestamp,
          promptSource: user ? 'rovo' : undefined,
          message: { role: user ? 'user' : 'assistant', content },
        }),
      );
    }
    return hasPrompt ? lines : [];
  } catch {
    return [];
  }
}
