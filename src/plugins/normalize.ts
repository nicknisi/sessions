// Serialization and extraction for normalized plugin transcripts.
//
// `serializeNormalizedSession` lowers a `NormalizedSession` into the exact JSONL
// line shapes `src/parser.ts` and `src/extract-thinking.ts` already understand, plus
// a compact `_sessions` metadata tag on `tool_use` blocks so `extract-files`,
// `extract-commands`, and `extract-errors` work uniformly across every plugin —
// including when a session is later read back from the durable transcript vault
// after the plugin or live source is gone.

import { asJsonObject, asJsonString, jsonStrings, tryParse, type JsonObject } from '../extract-util';
import type { NormalizedSession, NormalizedToolCall } from './types';

function serializeToolBlock(call: NormalizedToolCall): JsonObject {
  const meta: JsonObject = {};
  if (call.kind) meta.kind = call.kind;
  if (call.paths && call.paths.length > 0) meta.paths = call.paths;
  if (call.command) meta.command = call.command;
  if (call.error) meta.error = call.error;

  const block: JsonObject = {
    type: 'tool_use',
    name: call.name,
    input: call.input ?? {},
  };
  if (Object.keys(meta).length > 0) block._sessions = meta;
  return block;
}

/** Lower a `NormalizedSession` into JSONL lines compatible with core parser + vault. */
export function serializeNormalizedSession(session: NormalizedSession): string[] {
  const lines: string[] = [];

  const header: JsonObject = { type: 'session', cwd: session.cwd };
  if (session.timestamp) header.timestamp = session.timestamp;
  if (session.branch) header.branch = session.branch;
  if (session.resumeCommand) header.resumeCommand = session.resumeCommand;
  lines.push(JSON.stringify(header));

  if (session.title && session.title.trim()) {
    lines.push(JSON.stringify({ type: 'custom-title', customTitle: session.title.trim() }));
  }

  for (const m of session.messages) {
    if (m.role === 'user') {
      if (!m.text.trim()) continue;
      const line: JsonObject = {
        type: 'message',
        promptSource: m.genuine === false ? null : 'typed',
        message: {
          role: 'user',
          content: [{ type: 'text', text: m.text }],
        },
      };
      if (m.timestamp) line.timestamp = m.timestamp;
      lines.push(JSON.stringify(line));
      continue;
    }

    const content: JsonObject[] = [];
    if (m.thinking && m.thinking.trim()) {
      content.push({ type: 'thinking', thinking: m.thinking });
    }
    if (m.text && m.text.trim()) {
      content.push({ type: 'text', text: m.text });
    }
    if (m.tools) {
      for (const call of m.tools) {
        content.push(serializeToolBlock(call));
      }
    }
    if (content.length === 0) continue;

    const line: JsonObject = {
      type: 'message',
      message: {
        role: 'assistant',
        content,
      },
    };
    if (m.timestamp) line.timestamp = m.timestamp;
    lines.push(JSON.stringify(line));
  }

  return lines;
}

/** Read an optional per-session `resumeCommand` stored on line 1 of a normalized transcript. */
export function extractNormalizedResumeCommand(lines: string[]): string {
  for (const line of lines.slice(0, 3)) {
    const d = tryParse(line);
    if (d?.type !== 'session') continue;
    const cmd = asJsonString(d.resumeCommand);
    if (cmd?.trim()) return cmd.trim();
  }
  return '';
}

/** Read normalized assistant `tool_use` blocks carrying `_sessions` extractor metadata. */
export function normalizedToolMetas(lines: string[]): Array<{ name: string; meta: JsonObject }> {
  const out: Array<{ name: string; meta: JsonObject }> = [];
  for (const line of lines) {
    const d = tryParse(line);
    if (!d || d.type !== 'message') continue;
    const msg = asJsonObject(d.message);
    if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.content)) continue;
    for (const raw of msg.content) {
      const block = asJsonObject(raw);
      if (!block || block.type !== 'tool_use') continue;
      const meta = asJsonObject(block._sessions);
      if (!meta) continue;
      out.push({ name: asJsonString(block.name) ?? 'tool', meta });
    }
  }
  return out;
}

export function extractNormalizedFilesEdited(lines: string[], push: (p: string) => void): void {
  for (const { meta } of normalizedToolMetas(lines)) {
    const kind = asJsonString(meta.kind);
    if (kind !== 'edit' && kind !== 'write') continue;
    for (const p of jsonStrings(meta.paths)) if (p) push(p);
  }
}

export function extractNormalizedFilesRead(lines: string[], push: (p: string) => void): void {
  for (const { meta } of normalizedToolMetas(lines)) {
    const kind = asJsonString(meta.kind);
    if (kind !== 'read' && kind !== 'search') continue;
    for (const p of jsonStrings(meta.paths)) if (p) push(p);
  }
}

export function extractNormalizedCommands(lines: string[], push: (c: string) => void): void {
  for (const { meta } of normalizedToolMetas(lines)) {
    if (asJsonString(meta.kind) !== 'exec') continue;
    const cmd = asJsonString(meta.command);
    if (cmd?.trim()) push(cmd.trim());
  }
}

export function extractNormalizedErrors(lines: string[], push: (m: string) => void): void {
  for (const { meta } of normalizedToolMetas(lines)) {
    const err = asJsonString(meta.error);
    if (err?.trim()) push(err.trim());
  }
}
