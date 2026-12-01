#!/usr/bin/env node
// Thin zero-postinstall launcher for `@nicknisi/sessions` (modeled on
// `@openai/codex` and `ccusage`). Resolves the matching platform binary from
// optionalDependencies and execs it with inherited stdio.

import { spawn } from 'node:child_process';
import { chmodSync, existsSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const PLATFORM_PACKAGES = {
  'darwin-arm64': { pkg: '@nicknisi/sessions-darwin-arm64', bin: 'bin/sessions' },
  'darwin-x64': { pkg: '@nicknisi/sessions-darwin-x64', bin: 'bin/sessions' },
  'linux-arm64': { pkg: '@nicknisi/sessions-linux-arm64', bin: 'bin/sessions' },
  'linux-x64': { pkg: '@nicknisi/sessions-linux-x64', bin: 'bin/sessions' },
  'win32-x64': { pkg: '@nicknisi/sessions-win32-x64', bin: 'bin/sessions.exe' },
};

const FALLBACK_HINT =
  'Run without Node: curl -fsSL https://sessions.engineering/wrapped | sh\n' +
  'Or install via Homebrew: brew install nicknisi/formulae/sessions';

/**
 * Resolve the platform binary path or return an actionable error message.
 * Pure & injectable for unit tests.
 */
export function resolveNativeBinary({
  platform = process.platform,
  arch = process.arch,
  resolvePath = (id) => require.resolve(id),
  fileExists = existsSync,
} = {}) {
  const key = `${platform}-${arch}`;
  const spec = PLATFORM_PACKAGES[key];
  if (!spec) {
    return {
      error: `sessions: no prebuilt binary for ${key}.\n${FALLBACK_HINT}\n`,
    };
  }
  try {
    const pkgJson = resolvePath(`${spec.pkg}/package.json`);
    const binaryPath = path.join(path.dirname(pkgJson), spec.bin);
    if (fileExists(binaryPath)) return { binaryPath };
    return {
      error: `sessions: package ${spec.pkg} is installed, but ${spec.bin} is missing. Reinstall @nicknisi/sessions.\n${FALLBACK_HINT}\n`,
    };
  } catch {
    return {
      error:
        `sessions: missing optional native package "${spec.pkg}" for ${key}.\n` +
        `This happens when npm --omit=optional or a minimum-release-age policy skips platform binaries.\n` +
        `Retry without --omit=optional, or:\n${FALLBACK_HINT}\n`,
    };
  }
}

function ensureExecutable(binaryPath, platform = process.platform) {
  if (platform === 'win32') return;
  try {
    const mode = statSync(binaryPath).mode;
    if ((mode & 0o111) === 0) chmodSync(binaryPath, mode | 0o755);
  } catch {
    // Best-effort; spawn will report EACCES if truly non-executable.
  }
}

export function isOneOffNpxRun(dir = __dirname, argv = process.argv.slice(2)) {
  return argv[0] === 'wrapped' && (dir.includes('_npx') || dir.includes('bunx') || dir.includes('dlx'));
}

function main() {
  const resolved = resolveNativeBinary();
  if ('error' in resolved) {
    process.stderr.write(resolved.error);
    process.exit(1);
  }

  ensureExecutable(resolved.binaryPath);

  const args = process.argv.slice(2);
  const env = { ...process.env };
  // Mirror site/public/wrapped: one-off `npx @nicknisi/sessions wrapped` runs
  // skip duplicating transcripts into the archive unless the user opted in.
  if (env.SESSIONS_ARCHIVE === undefined && isOneOffNpxRun(__dirname, args)) {
    env.SESSIONS_ARCHIVE = '0';
  }

  const child = spawn(resolved.binaryPath, args, { stdio: 'inherit', env });
  const forward = (sig) => {
    if (!child.killed) child.kill(sig);
  };
  process.on('SIGINT', forward);
  process.on('SIGTERM', forward);
  child.on('error', (err) => {
    process.stderr.write(`sessions: failed to launch binary (${err.message})\n${FALLBACK_HINT}\n`);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 1);
  });
}

// Resolve symlinks so `npx`/`bunx`/`pnpm dlx` invocations through
// `node_modules/.bin/sessions` still detect direct execution.
export function isDirectRun(argv1 = process.argv[1], metaUrl = import.meta.url) {
  if (!argv1) return false;
  const selfPath = fileURLToPath(metaUrl);
  try {
    return realpathSync(argv1) === realpathSync(selfPath);
  } catch {
    return path.resolve(argv1) === path.resolve(selfPath);
  }
}

if (isDirectRun()) {
  main();
}
