#!/usr/bin/env bun
// Stages the root `@nicknisi/sessions` npm package and its 5 platform binary
// version-tag packages (the `@openai/codex` optionalDependencies alias layout:
// one npm package name, zero postinstall scripts, OS/CPU filtered downloads).
//
// Usage:
//   bun scripts/stage-npm-packages.ts --version 1.35.0 --artifacts ./dist-release --out ./dist-npm

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

export interface PlatformSpec {
  id: string;
  os: string;
  cpu: string;
  tarball: string;
  binary: string;
}

export const NPM_PLATFORMS: readonly PlatformSpec[] = [
  { id: 'darwin-arm64', os: 'darwin', cpu: 'arm64', tarball: 'sessions-darwin-arm64.tar.gz', binary: 'sessions' },
  { id: 'darwin-x64', os: 'darwin', cpu: 'x64', tarball: 'sessions-darwin-x86_64.tar.gz', binary: 'sessions' },
  { id: 'linux-arm64', os: 'linux', cpu: 'arm64', tarball: 'sessions-linux-arm64.tar.gz', binary: 'sessions' },
  { id: 'linux-x64', os: 'linux', cpu: 'x64', tarball: 'sessions-linux-x86_64.tar.gz', binary: 'sessions' },
  { id: 'win32-x64', os: 'win32', cpu: 'x64', tarball: 'sessions-windows-x86_64.tar.gz', binary: 'sessions.exe' },
];

export const NPM_PACKAGE_NAME = '@nicknisi/sessions';

interface OptionalDepsMap {
  [name: string]: string;
}

export function buildRootManifest(version: string) {
  const optionalDependencies: OptionalDepsMap = {};
  for (const p of NPM_PLATFORMS) {
    optionalDependencies[`${NPM_PACKAGE_NAME}-${p.id}`] = `npm:${NPM_PACKAGE_NAME}@${version}-${p.id}`;
  }
  return {
    name: NPM_PACKAGE_NAME,
    version,
    description: 'Find, resume, recall, and wrap AI coding sessions (Claude Code, Codex, Pi, OpenCode)',
    license: 'MIT',
    type: 'module',
    bin: { sessions: 'bin/sessions.mjs' },
    files: ['bin/sessions.mjs', 'README.md'],
    engines: { node: '>=18' },
    repository: { type: 'git', url: 'git+https://github.com/nicknisi/sessions.git' },
    homepage: 'https://sessions.engineering',
    optionalDependencies,
  };
}

export function buildPlatformManifest(version: string, spec: PlatformSpec) {
  return {
    name: NPM_PACKAGE_NAME,
    version: `${version}-${spec.id}`,
    description: `Prebuilt ${spec.id} binary for ${NPM_PACKAGE_NAME}`,
    license: 'MIT',
    os: [spec.os],
    cpu: [spec.cpu],
    files: [`bin/${spec.binary}`],
    repository: { type: 'git', url: 'git+https://github.com/nicknisi/sessions.git' },
    homepage: 'https://sessions.engineering',
  };
}

export function stageNpmPackages(opts: { version: string; artifactsDir: string; outDir: string; repoRoot: string }) {
  const version = opts.version.replace(/^v/, '');
  rmSync(opts.outDir, { recursive: true, force: true });
  mkdirSync(opts.outDir, { recursive: true });

  const stagedPlatforms: string[] = [];
  for (const spec of NPM_PLATFORMS) {
    const tarballPath = join(opts.artifactsDir, spec.tarball);
    if (!existsSync(tarballPath)) {
      throw new Error(`missing release tarball: ${tarballPath}`);
    }
    const pkgDir = join(opts.outDir, `platform-${spec.id}`);
    const binDir = join(pkgDir, 'bin');
    mkdirSync(binDir, { recursive: true });
    const res = Bun.spawnSync(['tar', '-xzf', tarballPath, '-C', binDir, spec.binary]);
    if (res.exitCode !== 0) {
      throw new Error(`failed to extract ${spec.binary} from ${tarballPath}: ${res.stderr.toString()}`);
    }
    const binPath = join(binDir, spec.binary);
    if (spec.os !== 'win32') chmodSync(binPath, 0o755);
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify(buildPlatformManifest(version, spec), null, 2) + '\n');
    stagedPlatforms.push(pkgDir);
  }

  const rootDir = join(opts.outDir, 'root');
  mkdirSync(join(rootDir, 'bin'), { recursive: true });
  copyFileSync(join(opts.repoRoot, 'npm', 'bin', 'sessions.mjs'), join(rootDir, 'bin', 'sessions.mjs'));
  chmodSync(join(rootDir, 'bin', 'sessions.mjs'), 0o755);
  const readmePath = join(opts.repoRoot, 'README.md');
  if (existsSync(readmePath)) copyFileSync(readmePath, join(rootDir, 'README.md'));
  writeFileSync(join(rootDir, 'package.json'), JSON.stringify(buildRootManifest(version), null, 2) + '\n');

  return { rootDir, stagedPlatforms };
}

const pkgVersionSchema = z.object({ version: z.string().min(1) });

function parseCli(argv: string[]) {
  let version = '';
  let artifactsDir = '';
  let outDir = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--version') version = argv[++i] ?? '';
    else if (argv[i] === '--artifacts') artifactsDir = argv[++i] ?? '';
    else if (argv[i] === '--out') outDir = argv[++i] ?? '';
  }
  if (!version) {
    const pkg = pkgVersionSchema.parse(
      JSON.parse(readFileSync(resolve(import.meta.dir, '..', 'package.json'), 'utf8')),
    );
    version = pkg.version;
  }
  if (!artifactsDir || !outDir) {
    process.stderr.write('usage: bun scripts/stage-npm-packages.ts --version <ver> --artifacts <dir> --out <dir>\n');
    process.exit(1);
  }
  return { version, artifactsDir: resolve(artifactsDir), outDir: resolve(outDir) };
}

if (import.meta.main) {
  const args = parseCli(Bun.argv.slice(2));
  const { rootDir, stagedPlatforms } = stageNpmPackages({
    ...args,
    repoRoot: resolve(import.meta.dir, '..'),
  });
  process.stdout.write(`staged ${stagedPlatforms.length} platform packages + root at ${rootDir}\n`);
}
