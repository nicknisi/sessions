// CLI management for `sessions plugin list | add <path> | remove <name>`.
//
// Plugins live in `getPluginsDir()` (`~/.local/share/sessions/plugins/` by default).
// `add` symlinks a local plugin folder or file by default (`--copy` copies instead),
// then immediately loads it to validate its exports and print what it registered.

import { cpSync, existsSync, lstatSync, mkdirSync, readlinkSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';

import { C } from '../colors';
import { getPluginsDir } from '../paths';
import { getLoadedPlugins, getPluginErrors, loadPlugins } from './registry';

function die(msg: string): never {
  process.stderr.write(`${C.red}error:${C.reset} ${msg}\n`);
  process.exit(1);
}

function help(): never {
  process.stderr.write(`${C.bold}sessions plugin${C.reset} — manage local JS/TS plugins

Plugins live in ${getPluginsDir()} (override: SESSIONS_PLUGINS_DIR).
Each plugin is a directory with index.ts/js (or a single .ts/.js file) whose
default export is a SessionsPlugin object or factory function.

${C.bold}Usage:${C.reset}
  sessions plugin list                     Show installed plugins, tools, and commands
  sessions plugin add <path> [--copy]      Link (or copy) a local plugin into the plugins dir
  sessions plugin remove <name>            Remove an installed plugin by install name
`);
  process.exit(0);
}

export interface AddPluginOptions {
  copy?: boolean;
  name?: string;
}

export interface AddPluginResult {
  name: string;
  dest: string;
  mode: 'symlink' | 'copy';
}

/** Install a local plugin directory or single .ts/.js/.mjs file into `pluginsDir`. */
function isSafePluginName(name: string): boolean {
  return (
    name.length > 0 && !name.startsWith('.') && !name.includes('/') && !name.includes('\\') && !name.includes('..')
  );
}

export function addPlugin(
  sourcePath: string,
  opts: AddPluginOptions = {},
  pluginsDir: string = getPluginsDir(),
): AddPluginResult {
  const absSource = resolve(sourcePath);
  if (!existsSync(absSource)) {
    throw new Error(`plugin path does not exist: ${absSource}`);
  }

  const st = statSync(absSource);
  if (st.isDirectory()) {
    const hasEntry = ['index.ts', 'index.js', 'index.mjs'].some((f) => existsSync(join(absSource, f)));
    if (!hasEntry) {
      throw new Error(`plugin directory must contain index.ts, index.js, or index.mjs: ${absSource}`);
    }
  } else if (!/\.(ts|js|mjs)$/.test(absSource)) {
    throw new Error(`plugin file must end in .ts, .js, or .mjs: ${absSource}`);
  }

  let rawName = opts.name || basename(absSource);
  if (!isSafePluginName(rawName)) {
    throw new Error(`invalid plugin name "${rawName}": must be a plain file or directory name`);
  }
  if (!st.isDirectory()) {
    if (!/\.(ts|js|mjs)$/.test(rawName)) {
      rawName += extname(absSource);
    }
    if (rawName.endsWith('.d.ts') || /\.test\.(ts|js|mjs)$/.test(rawName)) {
      throw new Error(`invalid plugin file name "${rawName}": declaration and test files are not loaded`);
    }
  }
  const dest = join(pluginsDir, rawName);
  if (lstatSync(dest, { throwIfNoEntry: false })) {
    throw new Error(`plugin "${rawName}" already exists at ${dest} (remove it first)`);
  }

  mkdirSync(pluginsDir, { recursive: true });
  if (opts.copy) {
    cpSync(absSource, dest, { recursive: true });
    return { name: rawName, dest, mode: 'copy' };
  }
  symlinkSync(absSource, dest, st.isDirectory() ? 'dir' : 'file');
  return { name: rawName, dest, mode: 'symlink' };
}

/** Remove an installed plugin by directory/file name (or stem without extension). */
export function removePlugin(name: string, pluginsDir: string = getPluginsDir()): string | null {
  if (!isSafePluginName(name)) {
    throw new Error(`invalid plugin name "${name}": must be a plain file or directory name`);
  }
  const candidates = [name, `${name}.ts`, `${name}.js`, `${name}.mjs`];
  for (const candidate of candidates) {
    const dest = join(pluginsDir, candidate);
    if (!lstatSync(dest, { throwIfNoEntry: false })) continue;
    rmSync(dest, { recursive: true, force: true });
    return dest;
  }
  return null;
}

/** Render a human-readable summary of all loaded plugins and any load errors. */
export function formatPluginList(pluginsDir: string = getPluginsDir()): string {
  const loaded = getLoadedPlugins();
  const errors = getPluginErrors();
  const lines: string[] = [`plugins: ${pluginsDir}`];

  if (loaded.length === 0 && errors.length === 0) {
    lines.push('  (none installed)');
    return lines.join('\n');
  }

  for (const { plugin, entryPath } of loaded) {
    const ver = plugin.version ? ` v${plugin.version}` : '';
    const tools = plugin.tools?.map((t) => t.id).join(', ') || 'none';
    const cmds = plugin.commands?.map((c) => c.name).join(', ') || 'none';
    let linkNote = '';
    try {
      const top = relative(pluginsDir, entryPath).split(sep)[0];
      if (top && top !== '..') {
        const installed = join(pluginsDir, top);
        if (lstatSync(installed, { throwIfNoEntry: false })?.isSymbolicLink()) {
          linkNote = ` -> ${readlinkSync(installed)}`;
        }
      }
    } catch {}
    lines.push(`  • ${plugin.name}${ver} (${entryPath}${linkNote})`);
    lines.push(`    tools: ${tools} | commands: ${cmds}`);
  }

  for (const err of errors) {
    lines.push(`  ! ${err.entryPath}: ${err.reason}`);
  }

  return lines.join('\n');
}

export async function runPluginCli(argv: string[]): Promise<void> {
  const sub = argv[0];
  if (!sub || sub === '-h' || sub === '--help') help();

  if (sub === 'list' || sub === 'ls') {
    await loadPlugins({ force: true });
    process.stdout.write(formatPluginList() + '\n');
    return;
  }

  if (sub === 'add') {
    let target = '';
    let copy = false;
    let name: string | undefined;
    for (let i = 1; i < argv.length; i++) {
      const a = argv[i]!;
      if (a === '--copy') copy = true;
      else if (a === '--name') {
        name = argv[++i];
        if (!name) die('--name requires a value');
      } else if (a.startsWith('-')) die(`unknown option: ${a}`);
      else if (!target) target = a;
      else die('expected a single <path> argument');
    }
    if (!target) die('plugin add requires a <path>');

    let added: AddPluginResult;
    try {
      added = addPlugin(target, { copy, name });
    } catch (err) {
      die(err instanceof Error ? err.message : String(err));
    }

    await loadPlugins({ force: true });
    const errors = getPluginErrors().filter(
      (e) => e.entryPath === added.dest || e.entryPath.startsWith(added.dest + sep),
    );
    if (errors.length > 0) {
      rmSync(added.dest, { recursive: true, force: true });
      die(`plugin failed to load and was rolled back: ${errors[0]!.reason}`);
    }

    process.stderr.write(
      `  ${C.green}✓${C.reset} Installed plugin ${C.bold}${added.name}${C.reset} (${added.mode}) -> ${C.dim}${added.dest}${C.reset}\n`,
    );
    process.stdout.write(formatPluginList() + '\n');
    return;
  }

  if (sub === 'remove' || sub === 'rm') {
    const name = argv[1];
    if (!name) die('plugin remove requires a <name>');
    let removed: string | null;
    try {
      removed = removePlugin(name);
    } catch (err) {
      die(err instanceof Error ? err.message : String(err));
    }
    if (!removed) die(`no installed plugin matching "${name}" in ${getPluginsDir()}`);
    process.stderr.write(`  ${C.green}✓${C.reset} Removed plugin ${C.dim}${removed}${C.reset}\n`);
    return;
  }

  die(`unknown plugin subcommand: ${sub} (expected list, add, or remove)`);
}
