import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const repoRoot = join(import.meta.dir, '..');
const pluginDir = join(repoRoot, 'plugin');
const outTsPath = join(repoRoot, 'src', 'plugin-files.ts');
const outBloodPluginPath = join(repoRoot, 'blood', 'plugin_embed.blood');
const outBloodBridgePath = join(repoRoot, 'blood', 'bridge_embed.blood');
const bridgeSrcPath = join(repoRoot, 'blood', 'plugin-bridge.ts');

function walk(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...walk(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function escapeBloodString(s: string): string {
  return (
    '"' +
    s
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\$/g, '$$$$')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n')
      .replace(/\t/g, '\\t') +
    '"'
  );
}

const files = walk(pluginDir).sort();
let out = '// Auto-generated from plugin/ directory. Do not edit manually.\n';
out += '// Regenerate with: bun run generate-plugin-embed\n\n';
out += '/** Plugin file contents keyed by repo-relative path. */\n';
out += 'export interface PluginFileMap {\n';
out += '  [path: string]: string;\n';
out += '}\n\n';
out += 'export const PLUGIN_FILES: PluginFileMap = {\n';

let bloodPlugin = '// Auto-generated from plugin/ directory. Do not edit manually.\n';
bloodPlugin += '// Regenerate with: bun run generate-plugin-embed\n';
bloodPlugin += 'namespace sessions_blood\n\n';
bloodPlugin += 'pub struct EmbeddedPluginFile {\n    pub rel_path: str\n    pub content: str\n}\n\n';
bloodPlugin += 'pub fn embedded_plugin_files() -> Vec<EmbeddedPluginFile> {\n    [\n';

for (const f of files) {
  const rel = relative(pluginDir, f).replace(/\\/g, '/');
  const content = readFileSync(f, 'utf-8');
  out += `  ${JSON.stringify(rel)}: ${JSON.stringify(content)},\n`;
  bloodPlugin += `        EmbeddedPluginFile { rel_path: ${escapeBloodString(rel)}, content: ${escapeBloodString(content)} },\n`;
}

out += '};\n';
bloodPlugin += '    ]\n}\n';

writeFileSync(outTsPath, out);
writeFileSync(outBloodPluginPath, bloodPlugin);

const bridgeSrc = readFileSync(bridgeSrcPath, 'utf-8');
const bloodBridge =
  '// Auto-generated from blood/plugin-bridge.ts. Do not edit manually.\n' +
  '// Regenerate with: bun run generate-plugin-embed\n' +
  'namespace sessions_blood\n\n' +
  `pub const EMBEDDED_PLUGIN_BRIDGE_TS: str = ${escapeBloodString(bridgeSrc)}\n`;
writeFileSync(outBloodBridgePath, bloodBridge);

// Format the TS output so regeneration never breaks `bun run format:check` in CI.
Bun.spawnSync(['bunx', 'oxfmt', outTsPath]);
process.stderr.write(
  `Generated ${outTsPath}, ${outBloodPluginPath}, ${outBloodBridgePath} (${files.length} plugin files)\n`,
);
