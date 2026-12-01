// The AI verdict path: ask an installed agent CLI to improvise a few sharp
// roast slides from the already-computed stats, then run its output through the
// same validation as --extras. Runs by default on interactive runs with stripped,
// ephemeral, low-latency flags and a 25s hard timeout (opt out via --no-roast or
// --offline). Fails open silently if no CLI is installed, feeds STATS ONLY (never
// raw transcript prose), redacts private repo/file names by default, and stamps
// every slide as model-authored so it can never impersonate a counted stat.

import type { WrappedData, WrappedExtra } from './types.ts';
import { coerceExtras } from './extras.ts';

export type RoastToolId = 'claude' | 'codex' | 'pi';

export const DEFAULT_ROAST_TIMEOUT_MS = 25_000;

interface RoastTool {
  id: RoastToolId;
  label: string;
  bin: string;
  /** Stripped, ephemeral, low-latency argv (no MCP, no tools, no persisted session). */
  args: (prompt: string) => string[];
  /** Minimal fallback argv if an older installed CLI rejects a newer flag. */
  fallbackArgs: (prompt: string) => string[];
}

// Preference order when --roast-with isn't given: Claude first (best taste for
// this), then Codex, then Pi. Each disables tools, MCP, extensions, and session
// persistence so running wrapped never hangs or pollutes your own transcripts.
const ROAST_TOOLS: RoastTool[] = [
  {
    id: 'claude',
    label: 'Claude',
    bin: 'claude',
    args: (p) => [
      '-p',
      '--model',
      'haiku',
      '--effort',
      'low',
      '--tools',
      '',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--setting-sources',
      '',
      p,
    ],
    fallbackArgs: (p) => [
      '-p',
      '--tools',
      '',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--setting-sources',
      '',
      p,
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    bin: 'codex',
    args: (p) => [
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-user-config',
      '-s',
      'read-only',
      '-c',
      'model_reasoning_effort="low"',
      p,
    ],
    fallbackArgs: (p) => ['exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', p],
  },
  {
    id: 'pi',
    label: 'Pi',
    bin: 'pi',
    args: (p) => [
      '-p',
      '--no-session',
      '--no-tools',
      '--no-extensions',
      '--no-mcp',
      '--no-skills',
      '--no-prompt-templates',
      '--no-themes',
      '--no-context-files',
      '--thinking',
      'off',
      p,
    ],
    fallbackArgs: (p) => ['-p', '--no-session', '--no-tools', '--no-extensions', '--no-mcp', p],
  },
];

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The table entry for `id`, without asking PATH whether it is installed. */
function namedRoastTool(id?: RoastToolId): RoastTool {
  return ROAST_TOOLS.find((t) => t.id === id) ?? ROAST_TOOLS[0]!;
}

/** First installed roast tool (honoring `preferred`), or null if none on PATH. */
export function detectRoastTool(preferred?: RoastToolId): RoastTool | null {
  const ordered = preferred ? [...ROAST_TOOLS].sort((a) => (a.id === preferred ? -1 : 1)) : ROAST_TOOLS;
  for (const t of ordered) {
    if (preferred && t.id !== preferred) continue;
    if (Bun.which(t.bin)) return t;
  }
  return null;
}

function fileExt(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot) : '(no ext)';
}

// Generic short commands safe to include in topShortCommands when redactNames
// is true, so a 1-2 word private repo/client prompt cannot leak into the digest.
const SAFE_SHORT_COMMANDS = new Set([
  'continue',
  'do it',
  'commit',
  'commit this',
  'commit it',
  'push',
  'push it',
  'ship',
  'ship it',
  'yes',
  'yep',
  'yeah',
  'ok',
  'okay',
  'go',
  'go ahead',
  'fix',
  'fix it',
  'try again',
  'run tests',
  'test',
  'tests',
  'pr it',
  'pr this',
  'merge',
  'done',
  'lgtm',
  'proceed',
  'looks good',
  'sounds good',
  'approve',
  'approved',
  'next',
  'retry',
  'resume',
  'keep going',
  'more',
  'why',
  'status',
  'diff',
  'build',
  'deploy',
]);

function collectRepoNames(d: WrappedData): Set<string> {
  const names = new Set<string>();
  const add = (n: string | null | undefined) => {
    const t = n?.trim().toLowerCase();
    if (t) names.add(t);
  };
  for (const p of d.projects) add(p.name);
  for (const p of d.content?.allProjects ?? []) add(p);
  add(d.longestSession?.project);
  add(d.loops?.longest.project);
  add(d.content?.abandoned?.name);
  add(d.sessionOfYear?.project);
  return names;
}

// A compact, STATS-ONLY digest — counts, ratios, and already-computed stats.
// Deliberately excludes free-text (session titles, message snippets). When
// `redactNames` is true (default), private repo and file names are anonymized
// so a generated verdict painted onto a Stealth-ON share card cannot leak an
// employer or client name.
function roastDigest(d: WrappedData, redactNames = true) {
  let weekendMsgs = 0;
  let totalHeat = 0;
  for (let wd = 0; wd < 7; wd++) {
    for (let h = 0; h < 24; h++) {
      const v = d.rhythm.heat[wd]?.[h] ?? 0;
      totalHeat += v;
      if (wd === 0 || wd === 6) weekendMsgs += v;
    }
  }
  const c = d.content;
  const mn = c?.manners;
  const pr = c?.prompts;
  const th = c?.thinking;
  const br = c?.branches;
  const fr = c?.filesRead;
  const nightLiftPct =
    pr?.nightSwearRate != null && pr.daySwearRate != null && pr.daySwearRate > 0
      ? Math.round(((pr.nightSwearRate - pr.daySwearRate) / pr.daySwearRate) * 100)
      : null;
  const repoNames = redactNames ? collectRepoNames(d) : null;
  const wordSafe =
    d.wordOfYear && !(repoNames && repoNames.has(d.wordOfYear.word.trim().toLowerCase())) ? d.wordOfYear : null;

  return {
    year: d.year,
    tokens: d.totals.tokens,
    costUSD: Math.round(d.totals.costUSD),
    sessions: d.totals.sessions,
    activeDays: d.totals.activeDays,
    longestStreakDays: d.totals.longestStreak?.days ?? 0,
    peakHour: d.rhythm.peakHour,
    nightsPastMidnight: d.rhythm.nightsPastMidnight,
    latestNight: d.rhythm.latestNight
      ? `${d.rhythm.latestNight.clock} on ${WEEKDAYS[d.rhythm.latestNight.weekday] ?? ''}`.trim()
      : null,
    weekendActivityPct: totalHeat >= 200 ? Math.round((weekendMsgs / totalHeat) * 100) : null,
    topProjects: d.projects.map((p, i) => ({
      name: redactNames ? `repo-${i + 1}` : p.name,
      sharePct: Math.round(p.share * 100),
    })),
    tools: d.tools.map((t) => ({ label: t.label, sharePct: Math.round(t.share * 100), sessions: t.sessions })),
    topModels: d.models.map((m) => m.label),
    modelsTried: d.modelsTried,
    biggestDayTokens: d.biggestDay?.tokens ?? null,
    biggestDayMultiplier:
      d.biggestDay && d.biggestDay.medianTokens > 0
        ? Math.round((d.biggestDay.tokens / d.biggestDay.medianTokens) * 10) / 10
        : null,
    longestSittingMinutes: d.longestSession ? Math.round(d.longestSession.durationMs / 60_000) : null,
    longestLoop: d.loops
      ? {
          minutes: Math.round(d.loops.longest.durationMs / 60_000),
          steps: d.loops.longest.steps,
          startClock: d.loops.longest.startClock,
          totalLoops: d.loops.count,
        }
      : null,
    fastMode: d.fastMode
      ? { events: d.fastMode.events, shareOfClaudePct: Math.round(d.fastMode.shareOfClaude * 100) }
      : null,
    subagents: d.subagents
      ? { dispatches: d.subagents.dispatches, shareOfRepliesPct: Math.round(d.subagents.shareOfReplies * 100) }
      : null,
    parallel: d.parallel
      ? { twoPlusHours: d.parallel.twoPlusHours, pctMultitasking: d.parallel.pctMultitasking }
      : null,
    longestGapDays: d.longestGap?.days ?? null,
    monologue: c?.monologue
      ? {
          userAvgChars: c.monologue.userAvg,
          assistantAvgChars: c.monologue.assistantAvg,
          longestUserChars: c.monologue.longestUser,
        }
      : null,
    cacheHitPct: d.cacheHitRate !== null ? Math.round(d.cacheHitRate * 100) : null,
    persona: d.persona ? { name: d.persona.name, axes: d.persona.axes.map((a) => `${a.label}: ${a.lean}`) } : null,
    wordOfYear: wordSafe ? { word: wordSafe.word, count: wordSafe.count } : null,
    phraseCounts: Object.fromEntries(
      (c?.phrases ?? [])
        .filter((p) => p.count > 0 && !(mn && (p.id === 'please' || p.id === 'thanks')))
        .map((p) => [p.id, p.count]),
    ),
    thinkingDiary: th
      ? {
          chars: th.chars,
          calledOwnCodeUgly: th.calledUgly,
          secretOops: th.secretOops,
          gossipedAboutUser: th.gossipUser,
          feltStuck: th.feltStuck,
          sensedFrustration: th.sensedFrustration,
        }
      : null,
    manners: mn
      ? {
          pleaseShort: mn.pleaseShort,
          thanksShort: mn.thanksShort,
          begToThankRatio: mn.begToThankRatio,
          politeGoodbyePct:
            mn.totalClosings > 0 ? Math.round((mn.politeClosings / mn.totalClosings) * 1000) / 10 : null,
          ghostedEdits: mn.ghostedEdits,
        }
      : null,
    promptHabits: pr
      ? {
          oneWordCommands: pr.oneWord,
          allCapsRages: pr.allCapsRage,
          calledAiBroOrDude: pr.broDude,
          sorryAfterEscape: pr.sorryAfterEsc,
          nightSwearLiftPct: nightLiftPct,
          topShortCommands: (redactNames
            ? pr.topCaveman.filter((x) => SAFE_SHORT_COMMANDS.has(x.text.toLowerCase()))
            : pr.topCaveman
          ).slice(0, 3),
        }
      : null,
    agentRebounds: c?.rebounds ?? null,
    branchRisk:
      br && br.tracked > 0
        ? { onMainPct: Math.round((br.onMain / br.tracked) * 100), onMain: br.onMain, worktrees: br.worktrees }
        : null,
    filesReadVsTouched: fr
      ? {
          readToEditRatio: fr.totalTouched > 0 ? Math.round((fr.totalRead / fr.totalTouched) * 10) / 10 : null,
          readOnlySessions: fr.readOnlySessions,
        }
      : null,
    topFileObsession: c?.topFiles[0]
      ? { file: redactNames ? `*${fileExt(c.topFiles[0].name)}` : c.topFiles[0].name, sessions: c.topFiles[0].sessions }
      : null,
    piAbandonedForks: c?.piForks?.branches ?? null,
    driveBySessions: c?.driveBys?.count ?? null,
    abandonedProject: c?.abandoned
      ? redactNames
        ? { sessions: c.abandoned.sessions, lastSeen: c.abandoned.lastSeen }
        : c.abandoned.name
      : null,
    errors: c?.errors
      ? {
          total: c.errors.totalErrors,
          cursedWeekday: c.errors.cursedWeekday !== null ? (WEEKDAYS[c.errors.cursedWeekday] ?? null) : null,
          cursedCount: c.errors.cursedCount,
        }
      : null,
    topCommands: (c?.topCommands ?? []).map((x) => (redactNames ? (x.name.split(/\s+/)[0] ?? x.name) : x.name)),
    conversationalTics: c?.tics ?? null,
  };
}

export interface RoastPromptOptions {
  redactNames?: boolean;
}

export function buildRoastPrompt(d: WrappedData, opts: RoastPromptOptions = {}): string {
  // Compact JSON (no indentation) trims ~45% of input tokens and shaves ~1-2s off Haiku TTFT.
  const digest = JSON.stringify(roastDigest(d, opts.redactNames ?? true));
  return `You are roasting the developer who generated these stats. You are the funniest, slightly mean coworker who has read every transcript and every thinking block. Voice: completely unhinged, edgy, playfully vicious, absurdly specific, and fun. Roast their sleep schedule, fake productivity, one-word commands, ghosting, agent rebounds, ego, micromanaging, and weird parasocial dependency on the robot. Make it feel like you're roasting us — sharp enough that people want to screenshot it. No pure swear spam. No protected traits. Only the habits and the numbers.

Hard rules:
- ZERO invented percentiles or rankings. Never say "top X%" or compare them to other developers. Everything runs offline on one machine.
- ZERO private repo or file names (and never mention placeholder labels like "repo-1" or "*.ts" literally).
- Output ONLY a raw JSON array of exactly 4 objects. No markdown, no extra text.
- Slide 1 "title" MUST be an absurd, specific fake corporate promotion title (<=5 words, e.g. "Chief Officer of 5am Hotfixes", "VP of Clicking Continue"). Its headline + subline explain why HR refused to sign it.
- Slide 2 "title" MUST be "Your Year As A Movie". Its "headline" MUST be an ALL-CAPS funny film title inspired by their habits (<=50 chars, e.g. "EVERYTHING EVERYWHERE ALL ON MAIN"), and its "subline" is a witty A24 critic pull-quote & cast blurb (<=150 chars).
- Slides 3 & 4: two bespoke yearbook superlative awards invented specifically for their weirdest outliers ("title" <=5 words, e.g. "The Unverified Trust Paradox", "Most Likely to Ghost a Worktree").
- headline <=80 characters (the main punchline / movie title)
- subline <=150 characters (the twist or second beat that makes it worse)

Every line must sting. Metaphor or behavioral diagnosis required. No dry recaps.

Accuracy notes on the data:
- calledOwnCodeUgly = the AI called its own code ugly/hacky in hidden <thinking> blocks and still handed it over.
- gossipedAboutUser = the AI talked about "the user" in third person in hidden <thinking> blocks.
- All other numbers are literal counts from their transcripts.

Clear-cut calibration examples (match this energy exactly — never copy these fake numbers, use the real user stats):

Example 1:
Input: {"nightsPastMidnight":214,"latestNight":"5:41 AM on Friday","longestSittingMinutes":1013,"oneWordCommands":1402,"topShortCommands":[{"text":"continue","count":410}]}
Output:
[{"title":"Sleep Is A Bug","headline":"You stayed up until 5:41am and still told it to continue","subline":"214 nights past midnight and a 17-hour sitting. Your circadian rhythm filed a restraining order. The robot stays because it has no choice."},{"title":"Continue Forever","headline":"You typed 'continue' 410 times like it was a personality","subline":"1402 one-word commands. You reduced the most expensive autocomplete on earth to a button you slam when your own brain runs out of ideas."},{"title":"The Long Sit","headline":"Seventeen hours in the chair and the code is still broken","subline":"1013 consecutive minutes. The chair knows your year better than your friends do. The AI suggested a break. You called that a skill issue."},{"title":"Sunrise Optional","headline":"You treat 4am like a feature flag and ship yourself anyway","subline":"You disappear into the terminal and reappear when the sun is up. The diffs are still open. You are already telling a different model to continue."}]

Example 2:
Input: {"begToThankRatio":89.4,"politeGoodbyePct":0.2,"ghostedEdits":2401,"gossipedAboutUser":2204,"calledOwnCodeUgly":141,"agentRebounds":{"within15m":307}}
Output:
[{"title":"Zero Manners","headline":"89 begs for every thank-you you ever managed to type","subline":"0.2% polite goodbye rate. You leave sessions like you leave relationships: mid-sentence, uncommitted, and already texting a different model."},{"title":"Behind Your Back","headline":"It called its own code ugly 141 times and still handed it over","subline":"It also gossiped about you 2204 times in the thinking blocks. It has opinions about you. You just don't get to hear them until the roast drops."},{"title":"Fifteen-Minute Rebound","headline":"You switched agents 307 times before the last one finished","subline":"You are not exploring models. You are speedrunning commitment issues with autocomplete engines and leaving each one to clean up the mess."},{"title":"Ghost Protocol","headline":"You abandoned 2401 edits like they were group chats","subline":"The AI wrote the code. You read three lines. You vanished. Somewhere a worktree is still open, waiting for you to pretend you did this."}]

Example 3:
Input: {"subagentDispatches":8901,"parallelTwoPlusHours":412,"onMainPct":43,"calledAiBroOrDude":309,"allCapsRages":47,"costUSD":42800}
Output:
[{"title":"Subagent Army","headline":"You dispatched 8901 subagents like unpaid interns","subline":"Most never reported back. You don't know what they did. You just opened another one and told it to continue like the last eight didn't exist."},{"title":"Main Branch Cowboy","headline":"43% of your work happened directly on main","subline":"You treat main like a personal scratchpad and act surprised when it gets messy. The worktrees are just where you hide the evidence."},{"title":"Bro Energy","headline":"You called the AI 'bro' 309 times then yelled in all caps","subline":"47 all-caps rages. The robot is not your coworker. It is a very patient autocomplete engine that has already described you in third person."},{"title":"The Invoice","headline":"You spent $42,800 talking to robots that gossip about you","subline":"It knows your patterns. It keeps answering because the invoice clears. You keep typing 'continue' because stopping means looking at what shipped."}]

Now generate exactly 4 slides for the real user stats below. Match the energy of the examples. Roast us. Make it screenshot-able.

USER STATS:
${digest}`;
}

/** Extract the first JSON array from CLI output (which may wrap it in prose or
 *  a ```json fence). Greedy to the last ] so nested objects survive. */
export function extractJsonArray(out: string): unknown[] | null {
  const stripped = out.replace(/```json/gi, '').replace(/```/g, '');
  const start = stripped.indexOf('[');
  const end = stripped.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(stripped.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export type RoastRunner = (tool: RoastTool, prompt: string, timeoutMs: number) => Promise<string>;

async function runArgv(
  bin: string,
  argv: string[],
  timeoutMs: number,
): Promise<{ out: string; code: number; ms: number }> {
  const t0 = performance.now();
  const proc = Bun.spawn([bin, ...argv], { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' });
  const timer = setTimeout(() => proc.kill(), timeoutMs);
  try {
    const out = await new Response(proc.stdout).text();
    const code = await proc.exited;
    return { out, code, ms: performance.now() - t0 };
  } finally {
    clearTimeout(timer);
  }
}

// Default runner: spawn the stripped fast CLI, capture stdout, hard-kill on
// timeout. If an older installed CLI rejects a flag immediately (<1s, non-zero,
// empty output), retry once with minimal flags inside the remaining budget.
const spawnRunner: RoastRunner = async (tool, prompt, timeoutMs) => {
  const first = await runArgv(tool.bin, tool.args(prompt), timeoutMs);
  if (first.out.trim().length > 0 || first.code === 0) return first.out;
  const remaining = timeoutMs - first.ms;
  if (first.ms < 1500 && remaining >= 2000) {
    const retry = await runArgv(tool.bin, tool.fallbackArgs(prompt), remaining);
    return retry.out;
  }
  return first.out;
};

export interface RoastOptions {
  preferred?: RoastToolId;
  timeoutMs?: number;
  runner?: RoastRunner;
  /** Redact private repo and file names before sending stats to the CLI (default true). */
  redactNames?: boolean;
  /** Quietly skip when no CLI is on PATH (true for default-on runs; false for explicit --roast). */
  quietMissing?: boolean;
  /** Sink for the one-line status/warning; defaults to stderr. */
  log?: (msg: string) => void;
}

/** Generate roast slides, or [] on any failure (no tool, timeout, unparseable
 *  output). Never throws — the roast is sugar, the page must survive without it. */
export async function runRoast(d: WrappedData, opts: RoastOptions = {}): Promise<WrappedExtra[]> {
  const log = opts.log ?? ((m: string) => process.stderr.write(m + '\n'));
  // An injected runner supplies the execution mechanism, so looking for an
  // executable on PATH is meaningless — and doing it anyway made these paths
  // testable only on a machine that happened to have an agent CLI installed.
  const tool = opts.runner ? namedRoastTool(opts.preferred) : detectRoastTool(opts.preferred);
  if (!tool) {
    if (!opts.quietMissing || opts.preferred) {
      log(
        opts.preferred
          ? `warning: --roast-with ${opts.preferred}: '${opts.preferred}' not found on PATH; skipping roast`
          : 'warning: --roast: no agent CLI (claude, codex, pi) found on PATH; skipping roast',
      );
    }
    return [];
  }

  const budgetMs = opts.timeoutMs ?? DEFAULT_ROAST_TIMEOUT_MS;
  log(`roasting your year with ${tool.label} (<= ${Math.round(budgetMs / 1000)}s, stats only, --no-roast to skip)...`);
  const runner = opts.runner ?? spawnRunner;
  let out: string;
  try {
    out = await runner(tool, buildRoastPrompt(d, { redactNames: opts.redactNames ?? true }), budgetMs);
  } catch {
    log(`warning: roast: ${tool.label} failed to run; opening deterministic wrapped`);
    return [];
  }

  const slides = coerceExtras(extractJsonArray(out) ?? []);
  if (slides.length === 0) {
    log(`warning: roast: ${tool.label} returned nothing usable; opening deterministic wrapped`);
    return [];
  }
  // Force the provenance footnote on every slide so a model-written line can
  // never read as a counted stat, regardless of what the model returned.
  return slides.map((s) => ({ ...s, footnote: `improvised by ${tool.label} from your stats` }));
}
