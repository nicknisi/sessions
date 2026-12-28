import { describe, test, expect } from 'bun:test';
import { join } from 'node:path';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import {
  buildPlatformManifest,
  buildRootManifest,
  NPM_PLATFORMS,
  stageNpmPackages,
} from '../scripts/stage-npm-packages.ts';
import { isDirectRun, isOneOffNpxRun, resolveNativeBinary } from '../npm/bin/sessions.mjs';

// Guards the release build matrix so a target or artifact name can never
// silently drop or drift. mise's `github:` backend selects an asset by the
// os/arch tokens in its filename, so every compile target must ship a tarball
// named `sessions-<os>-<arch>` with the tokens mise recognizes.
const workflow = readFileSync(join(import.meta.dir, '..', '.github', 'workflows', 'release.yml'), 'utf8');

// (runner OS, blood --target flag or empty for native, published artifact base name)
const EXPECTED: ReadonlyArray<readonly [string, string, string]> = [
  ['macos-latest', '', 'sessions-darwin-arm64'],
  ['macos-latest', 'macos-x64', 'sessions-darwin-x86_64'],
  ['ubuntu-latest', '', 'sessions-linux-x86_64'],
  ['ubuntu-24.04-arm', '', 'sessions-linux-arm64'],
  ['windows-latest', '', 'sessions-windows-x86_64'],
];

const POSIX_EXPECTED = EXPECTED.filter(([, , a]) => !a.includes('windows')).map(([os, , a]) => [os, a] as const);

describe('release matrix', () => {
  for (const [os, target, artifact] of EXPECTED) {
    test(`${os}${target ? ` (${target})` : ''} -> ${artifact}`, () => {
      expect(workflow).toContain(`os: ${os}`);
      if (target) expect(workflow).toContain(`target: ${target}`);
      expect(workflow).toContain(`artifact: ${artifact}`);
    });
  }

  test('every matrix entry has exactly one artifact', () => {
    const artifacts = [...workflow.matchAll(/^\s*artifact: (\S+)/gm)].map((m) => m[1]);
    expect(artifacts.sort()).toEqual(EXPECTED.map(([, , a]) => a).sort());
  });

  test('linux arm64 counterpart matches x86_64 naming convention', () => {
    const linux = EXPECTED.filter(([, , a]) => a.startsWith('sessions-linux-'));
    expect(linux.map(([, , a]) => a).sort()).toEqual(['sessions-linux-arm64', 'sessions-linux-x86_64']);
  });
});

// Guards the Homebrew tap update step. The formula sha256 for each artifact is
// keyed by the exact published tarball name, and every substitution must match
// exactly once so a missing tap branch (e.g. the coordinated Linux ARM64
// branch) fails the release instead of silently publishing a stale checksum.
describe('homebrew formula update', () => {
  const TARBALLS = POSIX_EXPECTED.map(([, a]) => `${a}.tar.gz`);

  test('computes a sha256 for every published artifact', () => {
    for (const tarball of TARBALLS) {
      expect(workflow).toContain(`shasum -a 256 ${tarball}`);
    }
  });

  test('maps each exact artifact filename to its checksum', () => {
    for (const tarball of TARBALLS) {
      expect(workflow).toContain(`'${tarball}': os.environ[`);
    }
    // Exactly four artifact keys, no broad arch/os regex that could collide.
    const keys = [...workflow.matchAll(/'(sessions-[^']+\.tar\.gz)':/g)].map((m) => m[1]);
    expect(keys.sort()).toEqual([...TARBALLS].sort());
  });

  test('requires exactly one substitution per artifact', () => {
    expect(workflow).toContain('if n != 1:');
    expect(workflow).toContain('pattern.subn(');
  });

  test('accepts the coordinated Linux ARM64 placeholder', () => {
    expect(workflow).toContain('PLACEHOLDER_');
    expect(workflow).toContain('SHA_LINUX_ARM64');
    expect(workflow).toContain('sessions-linux-arm64.tar.gz');
  });
});

// Guards the curl one-liner (site/public/wrapped). It builds the tarball name from
// uname, so its os/arch words must produce exactly the names the matrix publishes,
// and it refuses to run without the release's checksums.txt.
describe('curl one-liner', () => {
  const script = readFileSync(join(import.meta.dir, '..', 'site', 'public', 'wrapped'), 'utf8');

  test('every os/arch the script can pick is a published artifact', () => {
    expect(script).toContain('asset="sessions-$os-$arch.tar.gz"');
    const oses = [...script.matchAll(/\bos=(\w+)/g)].map((m) => m[1]);
    const arches = [...script.matchAll(/\barch=(\w+)/g)].map((m) => m[1]);
    const names = new Set(oses.flatMap((os) => arches.map((arch) => `sessions-${os}-${arch}`)));
    expect([...names].sort()).toEqual(POSIX_EXPECTED.map(([, a]) => a).sort());
  });

  test('the release attaches checksums.txt for every tarball', () => {
    expect(workflow).toContain('sha256sum *.tar.gz > checksums.txt');
    expect(workflow).toMatch(/files: \|\n\s+\*\.tar\.gz\n\s+checksums\.txt/);
    expect(script).toContain('$base/checksums.txt');
  });
});

describe('npm packaging (@nicknisi/sessions)', () => {
  test('workflow stages and publishes @nicknisi/sessions via npm OIDC trusted publishing', () => {
    expect(workflow).toContain('publish-npm:');
    expect(workflow).toContain('id-token: write');
    expect(workflow).toContain('node-version: 24');
    expect(workflow).not.toContain('secrets.NPM_TOKEN');
    expect(workflow).not.toContain('NODE_AUTH_TOKEN');
    expect(workflow).not.toContain('registry-url:');
    expect(workflow).toContain('bun scripts/stage-npm-packages.ts');
    expect(workflow).toContain('--provenance --tag platform');
    expect(workflow).toContain('npm publish ./dist-npm/root --access public --provenance');

    const setup = readFileSync(join(import.meta.dir, '..', 'scripts', 'setup-trusted-publishing.sh'), 'utf8');
    expect(setup).toContain('PKG="@nicknisi/sessions"');
    expect(setup).toContain('REPO="nicknisi/sessions"');
    expect(setup).toContain('WORKFLOW="release.yml"');
    expect(setup).toContain('npm trust github "$PKG" --file "$WORKFLOW" --repo "$REPO" --allow-publish --yes');
  });

  test('launcher detects direct execution through node_modules/.bin symlinks', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'sessions-bin-link-'));
    try {
      const realFile = join(tmp, 'sessions.mjs');
      const linkFile = join(tmp, 'sessions');
      writeFileSync(realFile, '#!/usr/bin/env node\n');
      symlinkSync(realFile, linkFile);
      const url = pathToFileURL(realFile).href;
      expect(isDirectRun(realFile, url)).toBe(true);
      expect(isDirectRun(linkFile, url)).toBe(true);
      expect(isDirectRun(join(tmp, 'other.mjs'), url)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('root manifest uses zero-postinstall optionalDependencies aliases for all 5 platforms', () => {
    const root = buildRootManifest('1.35.0');
    expect(root.name).toBe('@nicknisi/sessions');
    expect(root.bin).toEqual({ sessions: 'bin/sessions.mjs' });
    expect('scripts' in root).toBe(false);
    expect(Object.keys(root.optionalDependencies).sort()).toEqual([
      '@nicknisi/sessions-darwin-arm64',
      '@nicknisi/sessions-darwin-x64',
      '@nicknisi/sessions-linux-arm64',
      '@nicknisi/sessions-linux-x64',
      '@nicknisi/sessions-win32-x64',
    ]);
    expect(root.optionalDependencies['@nicknisi/sessions-win32-x64']).toBe('npm:@nicknisi/sessions@1.35.0-win32-x64');
  });

  test('platform manifests carry os/cpu constraints and matching binary path', () => {
    for (const spec of NPM_PLATFORMS) {
      const m = buildPlatformManifest('1.35.0', spec);
      expect(m.os).toEqual([spec.os]);
      expect(m.cpu).toEqual([spec.cpu]);
      expect(m.files).toEqual([`bin/${spec.binary}`]);
      expect(m.version).toBe(`1.35.0-${spec.id}`);
    }
  });

  test('stageNpmPackages unpacks all 5 platform tarballs and copies the launcher shim', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'sessions-npm-stage-'));
    try {
      const art = join(tmp, 'art');
      const raw = join(tmp, 'raw');
      const out = join(tmp, 'out');
      mkdirSync(art, { recursive: true });
      mkdirSync(raw, { recursive: true });
      for (const spec of NPM_PLATFORMS) {
        const binPath = join(raw, spec.binary);
        writeFileSync(binPath, `fake-${spec.id}`);
        const res = Bun.spawnSync(['tar', '-czf', join(art, spec.tarball), '-C', raw, spec.binary]);
        expect(res.exitCode).toBe(0);
      }
      const { rootDir, stagedPlatforms } = stageNpmPackages({
        version: 'v1.35.0',
        artifactsDir: art,
        outDir: out,
        repoRoot: join(import.meta.dir, '..'),
      });
      expect(stagedPlatforms).toHaveLength(5);
      const stagedPkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));
      expect(stagedPkg.version).toBe('1.35.0');
      const winBin = readFileSync(join(out, 'platform-win32-x64', 'bin', 'sessions.exe'), 'utf8');
      expect(winBin).toBe('fake-win32-x64');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('launcher resolves platform binary and prints curl fallback when optionalDependency is missing', () => {
    const ok = resolveNativeBinary({
      platform: 'darwin',
      arch: 'arm64',
      resolvePath: () => '/fake/node_modules/@nicknisi/sessions-darwin-arm64/package.json',
      fileExists: () => true,
    });
    expect(ok).toEqual({ binaryPath: '/fake/node_modules/@nicknisi/sessions-darwin-arm64/bin/sessions' });

    const missing = resolveNativeBinary({
      platform: 'linux',
      arch: 'x64',
      resolvePath: () => {
        throw new Error('MODULE_NOT_FOUND');
      },
    });
    expect('error' in missing && missing.error).toContain('curl -fsSL https://sessions.engineering/wrapped | sh');
    expect('error' in missing && missing.error).toContain('--omit=optional');

    expect(isOneOffNpxRun('/Users/x/.npm/_npx/123/node_modules/@nicknisi/sessions/bin', ['wrapped'])).toBe(true);
    expect(isOneOffNpxRun('/usr/local/lib/node_modules/@nicknisi/sessions/bin', ['wrapped'])).toBe(false);
  });
});
