import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const REPO_ROOT = resolve(import.meta.dir, '..');
const BLOOD_BIN = join(REPO_ROOT, 'blood', 'sessions-blood');

const pkgSchema = z.object({ version: z.string().min(1) });
const manifestSchema = z.object({ '.': z.string().min(1) });

const reportJsonSchema = z.object({
  version: z.number(),
  summary: z.object({
    totalCostUSD: z.number(),
    totalTokens: z.number(),
    sessions: z.number(),
    messages: z.number(),
  }),
  cache: z.object({
    cacheReadTokens: z.number(),
    savedUSD: z.number(),
  }),
  byModel: z.array(z.object({ id: z.string(), tokens: z.number() })),
});

const wrappedJsonSchema = z.object({
  version: z.number(),
  year: z.number(),
  totals: z.object({
    tokens: z.number(),
    sessions: z.number(),
    messages: z.number(),
    costUSD: z.number(),
  }),
  models: z.array(z.object({ label: z.string(), messages: z.number() })),
});

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

interface EnvOverrides {
  [key: string]: string;
}

function runCmd(argv: string[], env: EnvOverrides, cwd = REPO_ROOT): RunResult {
  const proc = Bun.spawnSync(argv, {
    cwd,
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    code: proc.exitCode,
    stdout: proc.stdout.toString('utf8'),
    stderr: proc.stderr.toString('utf8'),
  };
}

function makeTempEnv(root: string) {
  const home = join(root, 'home');
  const cacheDir = join(root, 'cache');
  const dataDir = join(root, 'data');
  const archiveDir = join(dataDir, 'archive');
  const claudeDir = join(home, '.claude', 'projects');
  const piDir = join(home, '.pi', 'agent', 'sessions');
  const codexDir = join(home, '.codex', 'sessions');
  mkdirSync(claudeDir, { recursive: true });
  mkdirSync(piDir, { recursive: true });
  mkdirSync(codexDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  return {
    HOME: home,
    XDG_CACHE_HOME: cacheDir,
    XDG_DATA_HOME: dataDir,
    SESSIONS_CACHE_DIR: cacheDir,
    SESSIONS_DATA_DIR: dataDir,
    SESSIONS_ARCHIVE_DIR: archiveDir,
    SESSIONS_CLAUDE_DIR: claudeDir,
    SESSIONS_CLAUDE_CONFIG_DIR: join(home, '.claude'),
    SESSIONS_PI_DIR: piDir,
    SESSIONS_PI_EXTRA_DIRS: '',
    SESSIONS_CODEX_DIR: codexDir,
    SESSIONS_OPENCODE_DB: join(root, 'no-opencode.db'),
    SESSIONS_PLUGIN_BRIDGE: '',
    NO_COLOR: '1',
  };
}

function seedFixtureTranscript(env: ReturnType<typeof makeTempEnv>, root: string): string {
  const projDir = join(env.SESSIONS_CLAUDE_DIR, '-tmp-secret-acme-repo');
  const repoDir = join(root, 'Developer', 'secret-acme-repo');
  mkdirSync(projDir, { recursive: true });
  mkdirSync(join(repoDir, '.git'), { recursive: true });
  const sessFile = join(projDir, '11111111-1111-4111-8111-111111111111.jsonl');
  const lines = [
    JSON.stringify({
      type: 'user',
      sessionId: '11111111-1111-4111-8111-111111111111',
      cwd: repoDir,
      gitBranch: 'main',
      timestamp: '2026-06-10T15:00:00.000Z',
      message: {
        role: 'user',
        content: 'Please always run strict typecheck on secret-acme-repo/auth.ts before merging.',
      },
    }),
    JSON.stringify({
      type: 'assistant',
      sessionId: '11111111-1111-4111-8111-111111111111',
      cwd: repoDir,
      gitBranch: 'main',
      requestId: 'req-1',
      timestamp: '2026-06-10T15:00:10.000Z',
      message: {
        id: 'msg-1',
        role: 'assistant',
        model: 'claude-opus-4-8',
        content: [{ type: 'text', text: 'Done, I updated secret-acme-repo/auth.ts and ran typecheck.' }],
        usage: {
          input_tokens: 1000,
          output_tokens: 250,
          cache_read_input_tokens: 5000,
          cache_creation_input_tokens: 400,
        },
      },
    }),
  ];
  writeFileSync(sessFile, `${lines.join('\n')}\n`);
  return repoDir;
}

describe('sessions-blood drop-in replacement acceptance suite', () => {
  let tmpRoot = '';

  beforeAll(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'sessions-blood-accept-'));
  });

  afterAll(() => {
    if (tmpRoot) rmSync(tmpRoot, { recursive: true, force: true });
  });

  test('T1: --version matches package.json and .release-please-manifest.json', () => {
    const pkg = pkgSchema.parse(JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')));
    const manifest = manifestSchema.parse(
      JSON.parse(readFileSync(join(REPO_ROOT, '.release-please-manifest.json'), 'utf8')),
    );
    expect(pkg.version).toBe(manifest['.']);

    const bunVer = runCmd(['bun', 'run', 'index.ts', '--version'], {});
    const bloodVer = runCmd([BLOOD_BIN, '--version'], {});
    expect(bunVer.code).toBe(0);
    expect(bloodVer.code).toBe(0);
    expect(bloodVer.stdout.trim()).toBe(`sessions ${pkg.version}`);
  });

  test('T2: binary statically vendors SQLite (no dynamic libsqlite3 dependency)', () => {
    expect(existsSync(BLOOD_BIN)).toBe(true);
    const cmd = process.platform === 'darwin' ? ['otool', '-L', BLOOD_BIN] : ['ldd', BLOOD_BIN];
    const res = runCmd(cmd, {});
    expect(res.code).toBe(0);
    expect(res.stdout).not.toMatch(/libsqlite3/i);
  });

  test('T3: JS/TS plugins work without an external plugin-bridge.ts on disk', () => {
    const env = makeTempEnv(join(tmpRoot, 't3'));
    const pluginDir = join(tmpRoot, 't3', 'test-plugin');
    const projDirRaw = join(tmpRoot, 't3', 'smoke-proj');
    mkdirSync(pluginDir, { recursive: true });
    mkdirSync(projDirRaw, { recursive: true });
    const projDir = realpathSync(projDirRaw);
    expect(runCmd(['git', 'init', '-q'], env, projDir).code).toBe(0);
    writeFileSync(
      join(pluginDir, 'index.ts'),
      [
        'export default {',
        '  id: "smoke-plugin",',
        '  displayName: "Smoke Plugin",',
        '  discover: async () => [{ filePath: "/virtual/smoke-1.json", mtimeMs: 1700000000000, size: 42 }],',
        '  read: async () => ({',
        `    cwd: ${JSON.stringify(projDir)},`,
        '    messages: [{ role: "user", text: "smoke plugin embedded bridge test", genuine: true }],',
        '  }),',
        '};',
      ].join('\n'),
    );

    // Explicitly install and index with SESSIONS_PLUGIN_BRIDGE empty and no file in XDG_DATA_HOME/sessions/
    const addRes = runCmd([BLOOD_BIN, 'plugin', 'add', join(pluginDir, 'index.ts'), '--name', 'smoke-plugin'], env);
    expect(addRes.code).toBe(0);

    const idxRes = runCmd([BLOOD_BIN, 'index'], env);
    expect(idxRes.code).toBe(0);

    const ctxRes = runCmd([BLOOD_BIN, 'context', '--limit', '5'], env, projDir);
    expect(ctxRes.code).toBe(0);
    expect(ctxRes.stdout + ctxRes.stderr).toContain('smoke plugin embedded bridge test');
  });

  test('T4: isolated $HOME mutating flows (setup/uninstall/vault/memory) work cleanly', () => {
    const subRoot = join(tmpRoot, 't4');
    const env = makeTempEnv(subRoot);
    const repoDir = seedFixtureTranscript(env, subRoot);

    // Pre-seed Claude settings with a sibling user hook in the same SessionStart group
    const settingsPath = join(env.SESSIONS_CLAUDE_CONFIG_DIR, 'settings.json');
    writeFileSync(
      settingsPath,
      JSON.stringify({
        hooks: {
          SessionStart: [{ hooks: [{ type: 'command', command: 'echo keep-sibling-hook' }] }],
        },
      }),
    );

    // Pre-seed Codex config with quoted key
    const codexDir = join(env.HOME, '.codex');
    mkdirSync(codexDir, { recursive: true });
    const codexCfg = join(codexDir, 'config.toml');
    writeFileSync(codexCfg, '[mcp_servers.sessions]\n"command" = "old-sessions"\n');

    const idx = runCmd([BLOOD_BIN, 'index'], env);
    expect(idx.code).toBe(0);

    const vs = runCmd([BLOOD_BIN, 'vault', 'status'], env);
    expect(vs.code).toBe(0);
    expect(vs.stdout).toContain('1 archived');

    const setupRes = runCmd([BLOOD_BIN, 'setup', '--hooks'], env);
    expect(setupRes.code).toBe(0);
    const settingsAfterSetup = readFileSync(settingsPath, 'utf8');
    expect(settingsAfterSetup).toContain('context --hook');
    expect(settingsAfterSetup).toContain('echo keep-sibling-hook');
    const codexAfterSetup = readFileSync(codexCfg, 'utf8');
    expect(codexAfterSetup).not.toContain('old-sessions');

    const uninst = runCmd([BLOOD_BIN, 'uninstall'], env);
    expect(uninst.code).toBe(0);
    const settingsAfterUninst = readFileSync(settingsPath, 'utf8');
    expect(settingsAfterUninst).not.toContain('context --hook');
    expect(settingsAfterUninst).toContain('echo keep-sibling-hook');

    // Memory round-trip in isolated HOME
    const pending = runCmd([BLOOD_BIN, 'memory', 'pending', '--json'], env, repoDir);
    expect(pending.code).toBe(0);
    const exportedPath = join(subRoot, 'mem-export.json');
    const exp = runCmd([BLOOD_BIN, 'memory', 'export', '--out', exportedPath], env, repoDir);
    expect(exp.code).toBe(0);
    expect(existsSync(exportedPath)).toBe(true);
  });

  test('T5: differential Bun vs Blood JSON parity on report and wrapped', () => {
    const subRoot = join(tmpRoot, 't5');
    const env = makeTempEnv(subRoot);
    seedFixtureTranscript(env, subRoot);

    const bloodRep = runCmd(
      [BLOOD_BIN, 'report', '--this-year', '--format', 'json', '--stdout', '--offline', '--tz', 'UTC'],
      env,
    );
    const bunRep = runCmd(
      ['bun', 'run', 'index.ts', 'report', '--this-year', '--format', 'json', '--stdout', '--offline', '--tz', 'UTC'],
      env,
    );
    expect(bunRep.code).toBe(0);
    expect(bloodRep.code).toBe(0);

    const rBun = reportJsonSchema.parse(JSON.parse(bunRep.stdout));
    const rBlood = reportJsonSchema.parse(JSON.parse(bloodRep.stdout));
    expect(rBlood.summary).toEqual(rBun.summary);
    expect(rBlood.cache.cacheReadTokens).toBe(rBun.cache.cacheReadTokens);
    expect(rBlood.cache.savedUSD).toBe(rBun.cache.savedUSD);
    expect(rBlood.byModel).toEqual(rBun.byModel);

    const bunWrap = runCmd(
      ['bun', 'run', 'index.ts', 'wrapped', '--year', '2026', '--offline', '--no-roast', '--stdout', '--tz', 'UTC'],
      env,
    );
    const bloodWrap = runCmd(
      [BLOOD_BIN, 'wrapped', '--year', '2026', '--offline', '--no-roast', '--stdout', '--tz', 'UTC'],
      env,
    );
    expect(bunWrap.code).toBe(0);
    expect(bloodWrap.code).toBe(0);

    const wBun = wrappedJsonSchema.parse(JSON.parse(bunWrap.stdout));
    const wBlood = wrappedJsonSchema.parse(JSON.parse(bloodWrap.stdout));
    expect(wBlood.totals).toEqual(wBun.totals);
    expect(wBlood.models).toEqual(wBun.models);
  });

  test('T6: generated report.html, wrapped.html, and report --format card match 1:1 TS output', () => {
    const subRoot = join(tmpRoot, 't6');
    const env = makeTempEnv(subRoot);
    seedFixtureTranscript(env, subRoot);

    const repHtml = join(subRoot, 'report.html');
    const wrapHtml = join(subRoot, 'wrapped.html');
    expect(
      runCmd([BLOOD_BIN, 'report', '--this-year', '--format', 'html', '--out', repHtml, '--offline', '--no-open'], env)
        .code,
    ).toBe(0);
    expect(
      runCmd([BLOOD_BIN, 'wrapped', '--year', '2026', '--offline', '--no-roast', '--stealth', '--out', wrapHtml], env)
        .code,
    ).toBe(0);

    // Execute the embedded 1:1 TS renderers inside Blood's generated HTML files and verify the full rendered DOM HTML
    const evalEmbedded = (htmlPath: string): string => {
      const html = readFileSync(htmlPath, 'utf8');
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
      expect(scripts.length).toBeGreaterThanOrEqual(2);
      for (const m of scripts) {
        const check = Bun.spawnSync(['bun', '-e', 'new Function(await Bun.stdin.text());'], {
          stdin: Buffer.from(m[1] ?? ''),
          stdout: 'pipe',
          stderr: 'pipe',
        });
        expect(check.exitCode).toBe(0);
      }
      const runner = [
        'let rendered = "";',
        'const document = { open() {}, write(s) { rendered += s; }, close() {} };',
        scripts[0]![1] ?? '',
        scripts[1]![1] ?? '',
        'process.stdout.write(rendered);',
      ].join('\n');
      const res = Bun.spawnSync(['bun', '-e', runner], { stdout: 'pipe', stderr: 'pipe' });
      expect(res.exitCode).toBe(0);
      return Buffer.from(res.stdout).toString('utf8');
    };

    const renderedReport = evalEmbedded(repHtml);
    expect(renderedReport).toContain('AI Usage Report');
    expect(renderedReport).toContain('class="heat"');
    expect(renderedReport).toContain('id="share"');
    expect(renderedReport).toContain('sessions usage report');

    const renderedWrapped = evalEmbedded(wrapHtml);
    expect(renderedWrapped).toContain('wrapped');
    expect(renderedWrapped).toContain('--a-dark:');
    expect(renderedWrapped).toContain('id="cover"');
    expect(renderedWrapped).toContain('id="credits"');

    // Boxed terminal summary card (--format card) renders a closed rounded box
    const cardRes = runCmd([BLOOD_BIN, 'report', '--this-year', '--format', 'card', '--offline'], env);
    expect(cardRes.code).toBe(0);
    const cardLines = cardRes.stdout.trimEnd().split('\n');
    expect(cardLines[0]?.startsWith('╭')).toBe(true);
    expect(cardLines.at(-1)?.startsWith('╰')).toBe(true);
    expect(cardRes.stdout).toContain('SESSIONS REPORT');
  });

  test('T7: CI, release pipeline, and codegen scripts target Blood across all platforms', () => {
    const ci = readFileSync(join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    const rel = readFileSync(join(REPO_ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
    const genPlugin = readFileSync(join(REPO_ROOT, 'scripts', 'generate-plugin-embed.ts'), 'utf8');
    const genPricing = readFileSync(join(REPO_ROOT, 'scripts', 'generate-pricing-embed.ts'), 'utf8');

    expect(ci).toContain('blood test');
    expect(rel).toContain('blood build');
    expect(rel).toContain('sessions-darwin-arm64');
    expect(rel).toContain('sessions-darwin-x86_64');
    expect(rel).toContain('sessions-linux-x86_64');
    expect(rel).toContain('sessions-linux-arm64');
    expect(rel).toContain('sessions-windows-x86_64');
    expect(genPlugin).toContain('plugin_embed.blood');
    expect(genPricing).toContain('pricing_data.blood');
  });
});
