// Public contract for `sessions` plugins (O3 in-process JS/TS plugins).
//
// Plugins live in `~/.local/share/sessions/plugins/` (`<name>.{ts,js,mjs}` or
// `<name>/index.{ts,js,mjs}`) and are dynamically imported by the compiled binary.
// To keep core refactors safe and plugins small, plugins return normalized session
// data instead of hooking into internal parser/extractor passes.

import type { JsonObject } from '../extract-util';

export type PluginColor = 'purple' | 'green' | 'blue' | 'yellow' | 'cyan' | 'red' | 'gray';

export type NormalizedToolKind = 'edit' | 'write' | 'read' | 'search' | 'exec' | 'fetch' | 'other';

/** One tool call normalized out of a plugin's native session format. */
export interface NormalizedToolCall {
  name: string;
  /** Canonical category so shared extractors index edited/read files and commands. */
  kind?: NormalizedToolKind;
  /** File paths edited (for kind 'edit'|'write') or read/searched (for kind 'read'|'search'). */
  paths?: string[];
  /** Shell command text (for kind 'exec'). */
  command?: string;
  /** Tool arguments for display summaries (`get_session_messages --include-tools`). */
  input?: JsonObject;
  /** Non-empty error message when this tool call failed. */
  error?: string;
}

/** One conversation turn in a normalized plugin session. */
export interface NormalizedMessage {
  role: 'user' | 'assistant';
  /** ISO-8601 timestamp when known. */
  timestamp?: string;
  text: string;
  /** For user turns: `false` marks system/skill/rule injections (default `true`). */
  genuine?: boolean;
  /** Assistant reasoning/thinking text (indexed into `session_fts.thinking`). */
  thinking?: string;
  /** Assistant tool calls belonging to this turn. */
  tools?: NormalizedToolCall[];
}

/** Normalized transcript returned by `PluginTool.read()`. */
export interface NormalizedSession {
  cwd: string;
  /** Session start timestamp (ISO-8601). */
  timestamp?: string;
  /** Optional custom or generated session title. */
  title?: string;
  /** Optional git branch recorded in the session. */
  branch?: string;
  /** Optional per-session resume command (e.g. `open https://...` for cloud sessions). */
  resumeCommand?: string;
  messages: NormalizedMessage[];
}

/** One discovered session handle returned by `PluginTool.discover()`. */
export interface DiscoveredPluginSession {
  /** Unique path-like handle owned by this plugin (basename is used as sessionId). */
  path: string;
}

/** Target passed to `PluginTool.buildResumeCommand()`. */
export interface PluginResumeTarget {
  tool: string;
  cwd: string;
  sessionId: string;
  filePath: string;
}

/** Usage event emitted by `PluginTool.usage()` for `report` and `wrapped`. */
export interface PluginUsageEvent {
  provider: string;
  model: string;
  modelLabel?: string;
  timestamp: string;
  sessionId: string;
  projectPath?: string;
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    cacheWrite1h?: number;
  };
  /** Pre-computed USD cost if authoritative; omit to price via LiteLLM rates. */
  costUSD?: number;
  speed?: 'standard' | 'fast';
  agent?: { id: string; type: string };
  branch?: string;
  dedupKey?: string;
}

export interface PluginUsageOptions {
  since?: string;
  /** True when invoked with `--offline` (plugins must not make network calls). */
  offline?: boolean;
}

/** A session source registered by a plugin (e.g. `my-agent`, `my-agent-cloud`). */
export interface PluginTool {
  /** Lowercase kebab-case tool id (must not collide with built-in tools). */
  id: string;
  /** Human label shown in `report`, `wrapped`, and `continue` (e.g. "My Agent"). */
  label: string;
  color?: PluginColor;

  /** Discover available sessions. Keep fast; respect `ctx.isMcp()` and fail open on any cache refresh. */
  discover(): DiscoveredPluginSession[] | Promise<DiscoveredPluginSession[]>;

  /** Whether `filePath` is owned by this tool (used by session-io, preview, and vault). */
  ownsPath(filePath: string): boolean;

  /** Cache-invalidation metadata for one session handle, or null if no longer present. */
  stat(filePath: string): { mtimeMs: number; size: number } | null;

  /** Read one session into the normalized transcript format, or null if unreadable/missing. */
  read(filePath: string): NormalizedSession | null;

  /** Optional subagent user text folded into parent search recall. */
  collectSubagentText?(filePath: string): string;

  /** Optional token/cost usage events for `sessions report` and `sessions wrapped`. */
  usage?(opts: PluginUsageOptions): PluginUsageEvent[] | Promise<PluginUsageEvent[]>;

  /** Build the shell command to resume (or fork) a session. */
  buildResumeCommand?(target: PluginResumeTarget, opts: { fork?: boolean }): string;

  /** Build argv for `sessions continue --in <id>` to launch interactively with a brief. */
  launchArgs?(prompt: string): string[];

  /** Release any open DB handles on cache clear or shutdown. */
  close?(): void;
}

/** Optional CLI subcommand exposed as `sessions <name> ...` (e.g. `sessions my-agent sync`). */
export interface PluginCommand {
  name: string;
  description: string;
  run(argv: string[], ctx: PluginContext): void | Promise<void>;
}

/** Status of a plugin setup/uninstall action (mirrors `src/mcp-config.ts`). */
export type PluginSetupStatus = 'added' | 'unchanged' | 'refused' | 'failed';

export interface PluginSetupActionResult {
  status: PluginSetupStatus;
  detail?: string;
  /** Optional manual instructions printed when `status === 'refused'`. */
  manualCommand?: string;
}

export interface PluginSkillLinkSummary {
  linked: number;
  unchanged: number;
  refused: string[];
  skillsDir: string;
}

export interface PluginSetupContext {
  homeDir: string;
  dataDir: string;
  /** Path to `sessions`'s installed plugin skills directory (`~/.local/share/sessions/plugin/skills`). */
  pluginSkillsDir: string;
  /** Resolved `sessions` CLI binary path or `'sessions'`. */
  sessionsCommand: string;
}

/** Optional `sessions setup` / `sessions uninstall` hook for configuring the host agent. */
export interface PluginSetupClient {
  id: string;
  name: string;
  detect(ctx: PluginSetupContext): boolean;
  wireMcp?(ctx: PluginSetupContext): PluginSetupActionResult;
  unwireMcp?(ctx: PluginSetupContext): PluginSetupActionResult;
  linkSkills?(ctx: PluginSetupContext): PluginSkillLinkSummary;
  unlinkSkills?(ctx: PluginSetupContext): string[];
}

/** Map of provider id -> display label (e.g. `{ windsurf: 'Windsurf' }`). */
export interface PluginProviderLabels {
  [provider: string]: string;
}

/** Context handed to plugin factories and CLI commands. */
export interface PluginContext {
  homeDir: string;
  dataDir: string;
  pluginsDir: string;
  /** True when running inside the stdio `--mcp` server (plugins should avoid slow network I/O). */
  isMcp(): boolean;
  /** Log a warning to stderr (never stdout, safe in `--mcp` mode). */
  warn(message: string): void;
}

/** Root plugin definition exported as `export default`. */
export interface SessionsPlugin {
  name: string;
  version?: string;
  description?: string;
  tools?: PluginTool[];
  commands?: PluginCommand[];
  setupClients?: PluginSetupClient[];
  providerLabels?: PluginProviderLabels;
}

export type PluginFactory = (ctx: PluginContext) => SessionsPlugin | Promise<SessionsPlugin>;

export type PluginModuleExport = SessionsPlugin | PluginFactory;
