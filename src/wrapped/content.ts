// Index-backed content stats for wrapped — the fun-metric raw material that
// only message text can provide. All queries go through getIndexDb() (which
// refreshes first) and scope to the wrapped period by joining message_fts to
// sessions on file_path. Phrase counts use LIKE, never MATCH: porter stemming
// makes phrase queries fuzzy ("wait" matches "waiting") and MATCH counts rows
// anyway — LIKE over stored text is exact and case-insensitive for ASCII.

import type { Database } from 'bun:sqlite';
import { z } from 'zod';

import { getIndexDb } from '../cache.ts';
import { significanceScore, isTrivia, hasArtifact } from '../significance.ts';
import { resolveProject } from '../report/project.ts';
import { localDate, localHour } from '../report/parsers/util.ts';
import { junkCwdSql } from './exclude.ts';
import type {
  PhraseStat,
  WrappedBranchStats,
  WrappedContentStats,
  WrappedConversationalTics,
  WrappedFilesReadStats,
  WrappedMannersStats,
  WrappedPiForkStats,
  WrappedPromptHabits,
  WrappedReboundStats,
  WrappedSessionOfYear,
  WrappedThinkingStats,
} from './types.ts';

/** Named SQLite bind parameters: keys are `$name` placeholders. */
interface SqlParams {
  [name: string]: string;
}

/** Index tool names ('claude') differ from report ToolIds ('claude-code'). */
interface IndexToolNames {
  [toolId: string]: string;
}
const INDEX_TOOL: IndexToolNames = { 'claude-code': 'claude', codex: 'codex', pi: 'pi', opencode: 'opencode' };

interface PhraseSpec {
  id: string;
  role: 'user' | 'assistant';
  /** OR-composed LIKE patterns. */
  patterns: string[];
}

// Messages-containing counts (not occurrences) — dispute-proof and cheap.
// user rows in message_fts are genuine turns only; msg_index >= 0 excludes
// subagent sentinel rows.
const PHRASES: PhraseSpec[] = [
  { id: 'absolutelyRight', role: 'assistant', patterns: ['%absolutely right%'] },
  { id: 'interrupts', role: 'user', patterns: ['%request interrupted%'] },
  { id: 'please', role: 'user', patterns: ['%please%'] },
  { id: 'thanks', role: 'user', patterns: ['%thanks%', '%thank you%'] },
  { id: 'actually', role: 'user', patterns: ['%actually%'] },
  { id: 'tryAgain', role: 'user', patterns: ['%try again%'] },
  { id: 'noWait', role: 'user', patterns: ['%no, wait%', '%no wait%', '%actually wait%'] },
  { id: 'swears', role: 'user', patterns: ['%fuck%', '%shit%', '%wtf%', '%damn%'] },
  { id: 'userSorry', role: 'user', patterns: ['%sorry%', '%apolog%'] },
  { id: 'assistantApology', role: 'assistant', patterns: ['%apolog%'] },
  { id: 'ultrathink', role: 'user', patterns: ['%ultrathink%'] },
  { id: 'quickQuestion', role: 'user', patterns: ['%quick question%', '%real quick%', '%just a quick%'] },
  { id: 'oneMoreThing', role: 'user', patterns: ['%one more thing%', '%one last thing%'] },
  { id: 'shouldWork', role: 'user', patterns: ['%should work%'] },
  {
    id: 'stillBroken',
    role: 'user',
    patterns: ['%still not working%', '%still broken%', '%still failing%', '%same error%'],
  },
  { id: 'areYouSure', role: 'user', patterns: ['%are you sure%'] },
  { id: 'hallucinate', role: 'user', patterns: ['%hallucinat%'] },
  { id: 'perfectExclaim', role: 'assistant', patterns: ['%perfect!%'] },
  { id: 'greatCatch', role: 'assistant', patterns: ['%great catch%', '%good catch%'] },
  { id: 'myBad', role: 'assistant', patterns: ['%my mistake%', '%good point%', '%fair point%'] },
];

// Vocabulary mining: words we never crown. Common English + generic dev terms —
// the survivors are the user's own vocabulary, which is the whole joke.
const STOPWORDS = new Set(
  (
    'the and for that this with have from what when where which will would could should there their they them then than ' +
    'been being because before after about above below into over under again further once here both each more most other ' +
    'some such only same very just also them these those your yours ours mine hers his its our you are was were has had ' +
    'does did doing done can cannot cant dont wont isnt arent wasnt didnt doesnt shouldnt couldnt wouldnt not but who whom ' +
    'why how all any few nor too own so as of in on at by to up if or an is it be do we me my no us am let lets like want ' +
    'need make makes made making sure look looks looking looked see seen saw says said say going goes went get gets got ' +
    'getting give gives gave take takes took keep keeps kept still right left good great okay yes yeah nope now new old ' +
    'one two three first second next last thing things something anything everything nothing way ways use uses used using ' +
    'work works worked working well better best actually please thanks thank sorry wait maybe probably think thought ' +
    'know known knows knew come comes came back down out off between through during without within instead really always ' +
    'never sometimes often already currently point start starts started end ends ended run runs ran running ' +
    // dev-generic — true for every developer, so never distinctive
    'file files code test tests testing function functions error errors bug bugs fix fixes fixed line lines change ' +
    'changes changed update updates updated add adds added remove removes removed delete deleted create creates created ' +
    'build builds built command commands branch commit commits push pull merge main master repo repository project ' +
    'projects folder directory path paths name names type types value values string number list array object data ' +
    'component components page pages user users server client api call calls called check checks checked version case ' +
    'issue issues problem problems result results output input example examples question questions answer time times ' +
    'true false null undefined const import export return async await class method methods module script json html css ' +
    'text item items set sets setting settings config options option flag flags default logic implement implementation ' +
    'implemented feature features support supported supports current existing based instead different single multiple ' +
    'able available actual specific proper properly correct correctly wrong empty missing invalid valid every each ' +
    // agent-era plumbing — true of every heavy agent user, so never distinctive.
    // These are the tools and nouns of the medium itself, not the user's subject,
    // including the assistant/model names that show up in nearly every transcript.
    'read write edit grep bash tool tools agent agents subagent skill skills task tasks context summary session ' +
    'sessions review prompt prompts message messages model models token tokens directory search output plan mode ' +
    'claude codex opus sonnet haiku gemini anthropic openai full'
  )
    .split(/\s+/)
    .filter(Boolean),
);

interface PhraseCountRow {
  [id: string]: number | null;
}

interface ThinkingQueryRow {
  sessions: number | null;
  chars: number | null;
  gossipUser: number | null;
  feltStuck: number | null;
  admittedConfused: number | null;
  secretOops: number | null;
  calledUgly: number | null;
  caughtOverengineering: number | null;
  sensedFrustration: number | null;
}

// "Sessions started within the period." Overlap semantics would import an
// entire December-spanning session into the new year (message_fts rows carry
// no timestamps to filter individually), and would let a prior-year session
// win session-of-the-year. The explicit '?' guard documents intent even though
// lexical comparison already excludes the sentinel. Known skew, disclosed in
// docs: these are UTC-sliced dates while event stats bucket in local tz.
//
// message_count > 0 drops empty sessions (a launched-then-quit shell, or a
// menu-bar app's health-check probe) — they carry no content but would still
// count as "drive-bys" and inflate the indexedSessions denominator. junkCwdSql
// drops automated probe/eval/throwaway sessions that aren't the user's own
// coding (see exclude.ts). Both apply to every content query, so the per-session
// tables (drive-bys, abandoned, errors, files, commands) and the FTS censuses
// (phrases, monologue, vocabulary) all count the same real sessions.
const PERIOD_WHERE =
  `s.created_at >= $from AND s.created_at <= $to AND s.created_at != '?' AND s.message_count > 0` + junkCwdSql('s.cwd');

/** Single-pass phrase census: one scan over message_fts instead of 20 separate
 *  LIKE table scans (measured 11x faster on a 523 MB index.db). */
function phraseCounts(db: Database, from: string, to: string, tool: string | null): PhraseStat[] {
  const params: SqlParams = { $from: from, $to: to };
  const cols: string[] = [];
  for (const spec of PHRASES) {
    const likes = spec.patterns
      .map((pat, i) => {
        const key = `$p_${spec.id}_${i}`;
        params[key] = pat;
        return `m.text LIKE ${key}`;
      })
      .join(' OR ');
    cols.push(`SUM(CASE WHEN m.role = '${spec.role}' AND (${likes}) THEN 1 ELSE 0 END) AS "${spec.id}"`);
  }
  let sql =
    `SELECT ${cols.join(', ')} FROM message_fts m JOIN sessions s ON s.file_path = m.file_path ` +
    `WHERE ${PERIOD_WHERE} AND m.msg_index >= 0`;
  if (tool) {
    sql += ` AND s.tool = $tool`;
    params['$tool'] = tool;
  }
  const row = db.query<PhraseCountRow, SqlParams>(sql).get(params);
  return PHRASES.map((spec) => ({
    id: spec.id,
    role: spec.role,
    count: Number(row?.[spec.id] ?? 0),
  }));
}

/** Single-pass census over hidden assistant reasoning blocks (`session_fts.thinking`). */
function thinkingStats(db: Database, from: string, to: string, tool: string | null): WrappedThinkingStats | null {
  const params: SqlParams = { $from: from, $to: to };
  let sql =
    `SELECT COUNT(*) AS sessions, SUM(LENGTH(f.thinking)) AS chars, ` +
    `SUM(CASE WHEN f.thinking LIKE '%the user%' THEN 1 ELSE 0 END) AS gossipUser, ` +
    `SUM(CASE WHEN f.thinking LIKE '%rabbit hole%' OR f.thinking LIKE '%going in circles%' OR f.thinking LIKE '%stuck%' THEN 1 ELSE 0 END) AS feltStuck, ` +
    `SUM(CASE WHEN f.thinking LIKE '%confus%' THEN 1 ELSE 0 END) AS admittedConfused, ` +
    `SUM(CASE WHEN f.thinking LIKE '%oops%' OR f.thinking LIKE '%whoops%' OR f.thinking LIKE '%uh oh%' THEN 1 ELSE 0 END) AS secretOops, ` +
    `SUM(CASE WHEN f.thinking LIKE '%hack%' OR f.thinking LIKE '%ugly%' OR f.thinking LIKE '%kludge%' THEN 1 ELSE 0 END) AS calledUgly, ` +
    `SUM(CASE WHEN f.thinking LIKE '%overkill%' OR f.thinking LIKE '%overengineer%' OR f.thinking LIKE '%too complex%' THEN 1 ELSE 0 END) AS caughtOverengineering, ` +
    `SUM(CASE WHEN f.thinking LIKE '%frustrat%' OR f.thinking LIKE '%annoy%' THEN 1 ELSE 0 END) AS sensedFrustration ` +
    `FROM session_fts f JOIN sessions s ON s.file_path = f.file_path ` +
    `WHERE ${PERIOD_WHERE} AND LENGTH(f.thinking) > 0`;
  if (tool) {
    sql += ` AND s.tool = $tool`;
    params['$tool'] = tool;
  }
  const row = db.query<ThinkingQueryRow, SqlParams>(sql).get(params);
  const sessions = Number(row?.sessions ?? 0);
  if (sessions === 0) return null;
  return {
    sessions,
    chars: Number(row?.chars ?? 0),
    gossipUser: Number(row?.gossipUser ?? 0),
    feltStuck: Number(row?.feltStuck ?? 0),
    admittedConfused: Number(row?.admittedConfused ?? 0),
    secretOops: Number(row?.secretOops ?? 0),
    calledUgly: Number(row?.calledUgly ?? 0),
    caughtOverengineering: Number(row?.caughtOverengineering ?? 0),
    sensedFrustration: Number(row?.sensedFrustration ?? 0),
  };
}

// Harness echoes and automated benchmark prompts that look like short user
// turns in raw logs — never crown them as the user's own catchphrases.
const HARNESS_SHORT_NOISE = new Set([
  'tool loaded',
  'tool_loaded',
  'say hi',
  'say ok',
  'ping',
  'begin',
  'begin the task',
  'begin the long task',
  'begin a short task',
  'try to keep working',
  'also remember to mention x',
  'do the first part',
  'do the second part',
  'do a little work',
  'establish a safe point',
  'continue from where you left off',
]);

const VERBATIM_BAD =
  /[\n\r`{}[\]<>\\/]|https?:|@|\$|^[a-z0-9_-]+:|command-name|tool_loaded|local-command|interrupt|\.(ts|tsx|js|jsx|mjs|cjs|json|md|py|rs|go|sh|yaml|yml|toml|sql|css|html)\b|[0-9a-f]{12,}/i;

function scoreVerbatimQuote(t: string): number {
  if (t.length < 28 || t.length > 110) return -1;
  if (!/^[A-Za-z"']/.test(t)) return -1;
  if (VERBATIM_BAD.test(t)) return -1;
  const lo = t.toLowerCase();
  if (HARNESS_SHORT_NOISE.has(lo.replace(/[.!?]+$/g, '').trim())) return -1;
  if (/^(begin|do the |also remember to mention|establish a safe point|try to keep working)\b/.test(lo)) return -1;
  const words = t.split(/\s+/);
  if (words.length < 5 || words.length > 22) return -1;
  let s = 1;
  if (
    /\b(guessing|unslop|lame|stupid|insane|trust|cut off|confident|why|actually|honestly|embarrass|lazy|broken|weird|hate|love|stop)\b/i.test(
      lo,
    )
  )
    s += 4;
  if (t.endsWith('?') || t.endsWith('!')) s += 2;
  if (/^[A-Z]/.test(t)) s += 1;
  if (t.length >= 36 && t.length <= 82) s += 2;
  return s;
}

export interface PromptMineResult {
  habits: WrappedPromptHabits;
  tics: WrappedConversationalTics;
  verbatimQuotes: string[];
  pleaseShort: number;
  thanksShort: number;
}

/** Mine behavioral prompt habits, conversational tics, and clean verbatim quotes in one pass. */
export function minePromptHabits(texts: { text: string; startedAt?: string }[], tz = 'UTC'): PromptMineResult | null {
  if (texts.length === 0) return null;
  let oneWord = 0;
  let cavemanUnder15 = 0;
  let wallOver2k = 0;
  let allCapsRage = 0;
  let multiQ = 0;
  let broDude = 0;
  let sorryAfterEsc = 0;
  let swearsShort = 0;
  let swearsNight = 0;
  let userNight = 0;
  let swearsDay = 0;
  let userDay = 0;
  let pleaseShort = 0;
  let thanksShort = 0;
  let famousJust = 0;
  let againLoop = 0;
  let guardrails = 0;
  let trustCheck = 0;
  let hardNo = 0;
  let commitOrders = 0;
  let shipOrders = 0;
  const lazyCounts = new Map<string, number>();
  const quotePool = new Map<string, { text: string; score: number }>();

  for (const r of texts) {
    const raw = r.text.trim();
    if (!raw) continue;
    const len = raw.length;
    const lo = raw.toLowerCase();

    const trimmedLo = lo.replace(/[.!?]+$/g, '').trim();
    const isHarnessNoise =
      !trimmedLo || trimmedLo.startsWith('/') || HARNESS_SHORT_NOISE.has(trimmedLo) || raw.includes('```');
    const normShort = len <= 36 ? trimmedLo : '';
    const isShortNoise = !normShort || isHarnessNoise;
    if (len <= 15 && !isShortNoise) {
      cavemanUnder15++;
      if (normShort.length >= 2) lazyCounts.set(normShort, (lazyCounts.get(normShort) ?? 0) + 1);
    }
    if (!/\s/.test(raw) && !isShortNoise && len >= 2 && len <= 20) oneWord++;
    if (len >= 2000) wallOver2k++;

    // Conversational tics on genuine human-length prompts (<400 chars).
    if (len < 400 && !isHarnessNoise) {
      if (len < 120 && /\bjust\b/.test(lo)) famousJust++;
      if (len < 120 && /\bagain\b/.test(lo)) againLoop++;
      if (/\b(don['’]?t|do not|never)\b/.test(lo)) guardrails++;
      if (/\b(is that true|are you sure|double check|verify)\b/.test(lo)) trustCheck++;
      if (/^no([,!.\s]|$)/.test(lo)) hardNo++;
      if (len < 100 && /\bcommit\b/.test(lo)) commitOrders++;
      if (/\b(ship it|lgtm|pr it|pr this)\b/.test(lo)) shipOrders++;
    }

    // Mine clean, punchy verbatim quotes (local only — never sent to AI).
    const qScore = scoreVerbatimQuote(raw);
    if (qScore >= 4) {
      const key = lo.replace(/[^a-z0-9]+/g, ' ').trim();
      const prev = quotePool.get(key);
      if (!prev || qScore > prev.score) quotePool.set(key, { text: raw, score: qScore });
    }

    // ALL-CAPS rage: exclude code fences, env assignments (=), and paths (/).
    if (len >= 12 && len <= 300 && !raw.includes('```') && !raw.includes('=') && !raw.includes('/')) {
      const letters = raw.match(/[a-zA-Z]/g);
      if (letters && letters.length >= 10) {
        const upper = letters.filter((ch) => ch >= 'A' && ch <= 'Z').length;
        if (upper / letters.length >= 0.75) allCapsRage++;
      }
    }

    if (/\?{2,}/.test(raw) && len < 400) multiQ++;
    if (/\b(bro|dude|man|bruh)\b/.test(lo) && len < 300) broDude++;
    if (/^sorry[, ]+continue\b/.test(lo) && len < 80) sorryAfterEsc++;

    const isSwear = len < 1000 && /\b(fuck\w*|shit\w*|wtf|damn|bullshit|crap|hell)\b/.test(lo);
    if (isSwear) swearsShort++;
    if (len < 1000 && /\bplease\b/.test(lo)) pleaseShort++;
    if (len < 1000 && /\b(thanks|thank you|thx|ty)\b/.test(lo)) thanksShort++;

    if (r.startedAt) {
      const ms = Date.parse(r.startedAt);
      if (!Number.isNaN(ms)) {
        const hr = localHour(r.startedAt, tz);
        const night = hr >= 22 || hr <= 4;
        if (night) {
          userNight++;
          if (isSwear) swearsNight++;
        } else {
          userDay++;
          if (isSwear) swearsDay++;
        }
      }
    }
  }

  const topCaveman = [...lazyCounts.entries()]
    .filter(([, count]) => count >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([text, count]) => ({ text, count }));

  const verbatimQuotes = [...quotePool.values()]
    .sort((a, b) => b.score - a.score || a.text.length - b.text.length)
    .slice(0, 8)
    .map((q) => q.text);

  return {
    habits: {
      totalUser: texts.length,
      oneWord,
      cavemanUnder15,
      wallOver2k,
      allCapsRage,
      multiQ,
      broDude,
      sorryAfterEsc,
      swearsShort,
      nightSwearRate: userNight >= 30 ? swearsNight / userNight : null,
      daySwearRate: userDay >= 30 ? swearsDay / userDay : null,
      topCaveman,
    },
    tics: {
      famousJust,
      againLoop,
      guardrails,
      trustCheck,
      hardNo,
      commitOrders,
      shipOrders,
    },
    verbatimQuotes,
    pleaseShort,
    thanksShort,
  };
}

/** Pull up to 6 clean, expressive verbatim sentences from hidden <thinking> blocks.
 *  Strictly local (never sent off-device) and scrubbed of code/paths/URLs. */
function mineLeakedThoughts(db: Database, from: string, to: string, tool?: string): string[] {
  const toolWhere = tool ? ' AND s.tool = $tool' : '';
  const params: SqlParams = tool ? { $from: from, $to: to, $tool: tool } : { $from: from, $to: to };
  const rows = db
    .query<{ thinking: string }, SqlParams>(
      `SELECT sf.thinking AS thinking
       FROM session_fts sf JOIN sessions s ON s.file_path = sf.file_path
       WHERE ${PERIOD_WHERE}${toolWhere}
         AND (LOWER(sf.thinking) LIKE '%the user%' OR LOWER(sf.thinking) LIKE '%oops%'
              OR LOWER(sf.thinking) LIKE '%ugly%' OR LOWER(sf.thinking) LIKE '%hacky%'
              OR LOWER(sf.thinking) LIKE '%frustrated%')
       ORDER BY s.started_at DESC LIMIT 80`,
    )
    .all(params);
  const scored: { text: string; score: number }[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const sents = r.thinking.split(/(?<=[.!?])\s+/);
    for (const s of sents) {
      const t = s.trim();
      if (t.length < 32 || t.length > 118) continue;
      if (!/^[A-Z]/.test(t) || VERBATIM_BAD.test(t)) continue;
      const lo = t.toLowerCase();
      if (!/\b(the user|frustrated|oops|ugly|hacky|my mistake)\b/.test(lo)) continue;
      if (/\b(let me|i need to|i should|i will|i'll|next i'm|going to)\b/.test(lo)) continue;
      const key = lo.replace(/[^a-z0-9]+/g, ' ').trim();
      if (seen.has(key)) continue;
      seen.add(key);
      let sc = 1;
      if (/\b(frustrated|oops|ugly|hacky|nothing preceding|confusion|confused|annoyed|mad)\b/.test(lo)) sc += 3;
      if (lo.startsWith('the user ')) sc += 2;
      if (t.length <= 86) sc += 1;
      scored.push({ text: t, score: sc });
      break;
    }
  }
  return scored
    .sort((a, b) => b.score - a.score || a.text.length - b.text.length)
    .slice(0, 6)
    .map((x) => x.text);
}

/** Strip the noise that isn't the user's own voice before mining vocabulary. */
export function cleanForMining(text: string): string {
  return (
    text
      .replace(/```[\s\S]*?```/g, ' ') // fenced code
      .replace(/`[^`]*`/g, ' ') // inline code
      .replace(/<[^>\n]{1,80}>/g, ' ') // tags/markers
      .replace(/\[request interrupted[^\]]*\]/gi, ' ')
      .replace(/https?:\/\/\S+/g, ' ') // urls
      // Paths. Segments are bounded: an unbounded [\w.-]+ prefix backtracks
      // quadratically on long slash-free runs (unfenced base64url/hex pastes).
      .replace(/[\w.-]{1,256}\/[\w./-]{1,512}/g, ' ')
  );
}

export function mineWords(
  texts: { text: string; file: string }[],
  limit: number,
): { word: string; count: number; sessions: number }[] {
  const counts = new Map<string, { count: number; files: Set<string> }>();
  for (const { text, file } of texts) {
    const words = cleanForMining(text.toLowerCase()).match(/[a-z][a-z'-]{3,}/g);
    if (!words) continue;
    // Count each word at most once per message. cleanForMining strips fenced/
    // inline code and paths, but an unfenced log or stack-trace paste still leaks
    // its vocabulary wholesale — dedup-per-message so one dump can't crown a word
    // it repeats 200 times. `count` is therefore "messages containing the word".
    const seen = new Set<string>();
    for (const raw of words) {
      const w = raw.replace(/['-]/g, '');
      if (w.length < 4 || STOPWORDS.has(w) || seen.has(w)) continue;
      seen.add(w);
      let e = counts.get(w);
      if (!e) {
        e = { count: 0, files: new Set() };
        counts.set(w, e);
      }
      e.count++;
      e.files.add(file);
    }
  }
  return [...counts.entries()]
    .map(([word, e]) => ({ word, count: e.count, sessions: e.files.size }))
    .filter((w) => w.count >= 10 && w.sessions >= 5) // spread across sessions, not one rant
    .sort((a, b) => b.count - a.count || b.sessions - a.sessions)
    .slice(0, limit);
}

// Agent plumbing — commands every transcript is full of regardless of the
// human's habits. Filtering them makes "featuring: git status" possible;
// "featuring: ls" says nothing about anyone.
const PLUMBING = new Set([
  'ls',
  'cd',
  'cat',
  'find',
  'grep',
  'rg',
  'echo',
  'pwd',
  'head',
  'tail',
  'wc',
  'which',
  'mkdir',
  'rm',
  'cp',
  'mv',
  'touch',
  'sed',
  'awk',
  'sort',
  'uniq',
  'tr',
  'cut',
  'xargs',
  'chmod',
  'true',
  'test',
  'sleep',
  'date',
  'env',
  'export',
]);

/** Normalize a shell command to its "family": first two tokens (`git status`),
 *  or one for bare commands. Keeps `git status -sb` and `git status` together. */
export function commandFamily(cmd: string): string {
  const tokens = cmd.trim().split(/\s+/);
  const first = tokens[0] ?? '';
  const second = tokens[1] ?? '';
  if (!first) return '';
  if (!second || second.startsWith('-') || second.includes('/') || second.includes('=')) return first;
  return `${first} ${second}`;
}

interface SessionRow {
  file_path: string;
  cwd: string;
  tool: string;
  session_id: string;
  created_at: string;
  started_at: string;
  date: string;
  first_prompt: string;
  custom_title: string;
  message_count: number;
  files_touched: string;
  files_read: string;
  commands: string;
  errored: number;
  error_count: number;
  closing_user: string;
  closing_assistant: string;
  branch: string;
  branches: number;
  repo: string;
}

// Stored arrays were written by this index from string columns, but the JSON
// is untrusted at read time: non-string elements degrade to null and drop out.
const stringListSchema = z.array(z.string().nullable().catch(null)).catch([]);

function parseArr(json: string): string[] {
  try {
    return stringListSchema.parse(JSON.parse(json)).filter((x): x is string => x !== null);
  } catch {
    return [];
  }
}

export interface ContentOptions {
  from: string;
  to: string;
  /** Report ToolId; mapped to the index's tool naming. */
  tool?: string;
  /** Timezone for night vs day prompt-habit comparison. */
  tz?: string;
  /** Days of silence before a project counts as abandoned. */
  abandonedAfterDays?: number;
  /** Index-build progress, for a first run that has to build it. */
  onProgress?: (done: number, total: number) => void;
}

export async function computeContentStats(opts: ContentOptions): Promise<
  WrappedContentStats & {
    sessionOfYear: WrappedSessionOfYear | null;
  }
> {
  // Wrapped never searches, so it skips the embedding pass a fresh index would
  // otherwise spend minutes on; the next search refresh fills it in.
  const db = await getIndexDb({ embed: false, onProgress: opts.onProgress });
  const tool = opts.tool
    ? ((Object.hasOwn(INDEX_TOOL, opts.tool) ? INDEX_TOOL[opts.tool] : undefined) ?? opts.tool)
    : null;
  const params: SqlParams = { $from: opts.from, $to: opts.to };
  let toolWhere = '';
  if (tool) {
    toolWhere = ' AND s.tool = $tool';
    params['$tool'] = tool;
  }

  const rows = db
    .query<SessionRow, SqlParams>(
      `SELECT file_path, cwd, tool, session_id, created_at, started_at, date, first_prompt, custom_title, message_count,
              files_touched, files_read, commands, errored, error_count, closing_user, closing_assistant,
              branch, branches, repo
       FROM sessions s WHERE ${PERIOD_WHERE}${toolWhere}`,
    )
    .all(params);

  const phrases = phraseCounts(db, opts.from, opts.to, tool);
  const thinking = thinkingStats(db, opts.from, opts.to, tool);
  const leakedThoughts = thinking ? mineLeakedThoughts(db, opts.from, opts.to, tool ?? undefined) : [];

  // Monologue asymmetry — the data picks the punchline, copy must not assume a direction.
  const mono = db
    .query<{ role: string; avg: number; max: number }, SqlParams>(
      `SELECT m.role AS role, AVG(LENGTH(m.text)) AS avg, MAX(LENGTH(m.text)) AS max
       FROM message_fts m JOIN sessions s ON s.file_path = m.file_path
       WHERE ${PERIOD_WHERE}${toolWhere} AND m.msg_index >= 0 GROUP BY m.role`,
    )
    .all(params);
  const user = mono.find((r) => r.role === 'user');
  const assistant = mono.find((r) => r.role === 'assistant');

  // Vocabulary + prompt-habit mining over genuine user prompts in one scan.
  // Note: message_fts does not store per-prompt timestamps, so we omit
  // startedAt here rather than misattributing session start times to mid-session prompts.
  const userTexts = db
    .query<{ text: string; file_path: string }, SqlParams>(
      `SELECT m.text AS text, m.file_path AS file_path
       FROM message_fts m JOIN sessions s ON s.file_path = m.file_path
       WHERE ${PERIOD_WHERE}${toolWhere} AND m.role = 'user' AND m.msg_index >= 0`,
    )
    .all(params);
  const words = mineWords(
    userTexts.map((r) => ({ text: r.text, file: r.file_path })),
    5,
  );
  const minedPrompts = minePromptHabits(
    userTexts.map((r) => ({ text: r.text })),
    opts.tz ?? 'UTC',
  );

  // Per-session JSON columns → league tables + relationship/branch/rebound stats.
  const fileCounts = new Map<string, number>();
  const commandCounts = new Map<string, number>();
  const projectAgg = new Map<string, { sessions: number; lastSeen: string }>();
  const errByWeekday = Array.from({ length: 7 }, () => 0);
  let sessionsErrored = 0;
  let totalErrors = 0;
  let driveBys = 0;
  let best: { score: number; row: SessionRow; files: number } | null = null;
  const messageCounts: number[] = [];

  let totalRead = 0;
  let totalTouched = 0;
  let readOnlySessions = 0;
  let branchTracked = 0;
  let branchOnMain = 0;
  let worktrees = 0;
  let piForkSessions = 0;
  let piForkBranches = 0;
  let piForkMax = 0;
  let politeClosings = 0;
  let totalClosings = 0;
  let ghostedEdits = 0;
  let endedOnError = 0;
  const timeline: { tool: string; proj: string; ms: number; day: string }[] = [];

  for (const r of rows) {
    // Depth measures engaged sessions; drive-bys would drag a bimodal median
    // into the trivia lobe and describe neither mode.
    if (r.message_count > 2) messageCounts.push(r.message_count);
    if (r.message_count <= 2) driveBys++;
    if (r.errored) sessionsErrored++;
    totalErrors += r.error_count;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.created_at)) {
      const wd = new Date(`${r.created_at}T00:00:00Z`).getUTCDay();
      errByWeekday[wd] = errByWeekday[wd]! + r.error_count;
    }

    const touched = parseArr(r.files_touched);
    const readFiles = parseArr(r.files_read);
    totalTouched += touched.length;
    totalRead += readFiles.length;
    if (readFiles.length > 0 && touched.length === 0) readOnlySessions++;

    for (const f of new Set(touched)) {
      fileCounts.set(f, (fileCounts.get(f) ?? 0) + 1);
    }
    for (const c of new Set(parseArr(r.commands).map(commandFamily))) {
      if (c && !PLUMBING.has(c.split(' ')[0]!)) commandCounts.set(c, (commandCounts.get(c) ?? 0) + 1);
    }

    if (r.branch) {
      branchTracked++;
      const b = r.branch.toLowerCase();
      if (b === 'main' || b === 'master') branchOnMain++;
    }
    if (r.repo) worktrees++;
    if (r.branches > 0) {
      piForkSessions++;
      piForkBranches += r.branches;
      if (r.branches > piForkMax) piForkMax = r.branches;
    }

    const cu = r.closing_user.toLowerCase();
    const ca = r.closing_assistant.toLowerCase();
    if (cu) {
      totalClosings++;
      if (/\b(thanks|thank you|ty|thx|awesome|perfect|great|nice|lgtm|looks good)\b/.test(cu)) politeClosings++;
    }
    if (touched.length > 0 && !/\b(committed|pushed|merged|pr #?\d+|pull request)\b/.test(ca)) ghostedEdits++;
    if (r.message_count > 2 && /\b(error|failed|cannot|unable to)\b/.test(ca)) endedOnError++;

    // Key by resolved project (repo), not raw cwd — otherwise a stale worktree
    // or subdir (…/cli/some-branch) reads as the whole repo being abandoned even
    // when …/cli/main is active. Repo granularity matches the projects card.
    const projName = resolveProject(r.cwd);
    const proj = projectAgg.get(projName);
    if (!proj) {
      projectAgg.set(projName, { sessions: 1, lastSeen: r.date });
    } else {
      proj.sessions++;
      if (r.date > proj.lastSeen) proj.lastSeen = r.date;
    }

    if (r.started_at) {
      const ms = Date.parse(r.started_at);
      if (!Number.isNaN(ms)) {
        timeline.push({ tool: r.tool, proj: projName, ms, day: localDate(r.started_at, opts.tz ?? 'UTC') });
      }
    }

    const scorable = {
      messageCount: r.message_count,
      filesTouchedCount: touched.length,
      closingText: `${r.closing_user} ${r.closing_assistant}`,
      createdAt: r.created_at,
    };
    if (!isTrivia(scorable)) {
      const score = significanceScore(scorable);
      if (!best || score > best.score) best = { score, row: r, files: scorable.filesTouchedCount };
    }
  }

  // Tool infidelity: switching to a different agent on the same project within 15 min.
  // Track the previous session per project so interleaved work on another repo does not mask a switch.
  timeline.sort((a, b) => a.ms - b.ms);
  let within15m = 0;
  const dayTools = new Map<string, Set<string>>();
  const prevByProject = new Map<string, { tool: string; ms: number }>();
  for (const cur of timeline) {
    let set = dayTools.get(cur.day);
    if (!set) {
      set = new Set();
      dayTools.set(cur.day, set);
    }
    set.add(cur.tool);
    const prev = prevByProject.get(cur.proj);
    if (prev && prev.tool !== cur.tool && cur.ms - prev.ms <= 15 * 60_000) within15m++;
    prevByProject.set(cur.proj, { tool: cur.tool, ms: cur.ms });
  }
  let twoTimingDays = 0;
  for (const set of dayTools.values()) if (set.size >= 2) twoTimingDays++;

  const rebounds: WrappedReboundStats | null = within15m > 0 || twoTimingDays > 0 ? { within15m, twoTimingDays } : null;

  const manners: WrappedMannersStats | null =
    totalClosings > 0 || (minedPrompts?.pleaseShort ?? 0) > 0 || ghostedEdits > 0
      ? {
          pleaseShort: minedPrompts?.pleaseShort ?? 0,
          thanksShort: minedPrompts?.thanksShort ?? 0,
          begToThankRatio:
            (minedPrompts?.pleaseShort ?? 0) > 0 && (minedPrompts?.thanksShort ?? 0) > 0
              ? Math.round((minedPrompts!.pleaseShort / minedPrompts!.thanksShort) * 10) / 10
              : null,
          politeClosings,
          totalClosings,
          ghostedEdits,
          endedOnError,
        }
      : null;

  const branches: WrappedBranchStats | null =
    branchTracked > 0 || worktrees > 0 ? { tracked: branchTracked, onMain: branchOnMain, worktrees } : null;

  const filesRead: WrappedFilesReadStats | null = totalRead > 0 ? { totalRead, totalTouched, readOnlySessions } : null;

  const piForks: WrappedPiForkStats | null =
    piForkSessions > 0 ? { sessions: piForkSessions, branches: piForkBranches, maxInSession: piForkMax } : null;

  // Most-abandoned: meaningfully used, then silent for 90+ days before period end.
  const cutoff = new Date(Date.parse(`${opts.to}T00:00:00Z`) - (opts.abandonedAfterDays ?? 90) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  let abandoned: { name: string; sessions: number; lastSeen: string } | null = null;
  for (const [name, agg] of projectAgg) {
    if (agg.sessions >= 10 && agg.lastSeen < cutoff) {
      if (!abandoned || agg.sessions > abandoned.sessions) {
        abandoned = { name, sessions: agg.sessions, lastSeen: agg.lastSeen };
      }
    }
  }

  const top = <K>(m: Map<K, number>, n: number): { name: K; sessions: number }[] =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([name, sessions]) => ({ name, sessions }));

  const maxErr = Math.max(...errByWeekday);
  messageCounts.sort((a, b) => a - b);
  const mid = Math.floor(messageCounts.length / 2);
  const depthMedian =
    messageCounts.length === 0
      ? null
      : messageCounts.length % 2 === 1
        ? messageCounts[mid]!
        : (messageCounts[mid - 1]! + messageCounts[mid]!) / 2;

  const sessionOfYear: WrappedSessionOfYear | null = best
    ? {
        title: cleanTitle(best.row.custom_title || best.row.first_prompt || 'untitled'),
        project: resolveProject(best.row.cwd),
        date: best.row.created_at,
        messageCount: best.row.message_count,
        filesTouched: best.files,
        shipped: hasArtifact(`${best.row.closing_user} ${best.row.closing_assistant}`),
      }
    : null;

  return {
    indexedSessions: rows.length,
    phrases,
    monologue: user
      ? {
          userAvg: Math.round(user.avg),
          assistantAvg: Math.round(assistant?.avg ?? 0),
          longestUser: user.max,
        }
      : null,
    driveBys: rows.length > 0 ? { count: driveBys, total: rows.length } : null,
    abandoned,
    errors:
      rows.length > 0
        ? {
            sessionsErrored,
            totalErrors,
            cursedWeekday: maxErr > 0 ? errByWeekday.indexOf(maxErr) : null,
            cursedCount: maxErr > 0 ? maxErr : 0,
          }
        : null,
    topFiles: top(fileCounts, 5).map((f) => ({ name: shortPath(f.name), sessions: f.sessions })),
    topCommands: top(commandCounts, 5),
    words,
    depthMedian,
    thinking,
    manners,
    prompts: minedPrompts?.habits ?? null,
    rebounds,
    branches,
    filesRead,
    piForks,
    tics: minedPrompts?.tics ?? null,
    verbatimQuotes: minedPrompts?.verbatimQuotes ?? [],
    leakedThoughts,
    allProjects: [...projectAgg.keys()].filter((p) => p.length >= 2),
    sessionOfYear,
  };
}

/** First prompts arrive as raw markdown; a display title shouldn't. */
export function cleanTitle(raw: string): string {
  const cleaned = raw
    .replace(/[#*`>_|]+/g, ' ')
    .replace(/[\u2600-\u27bf]|\ufe0f/gu, ' ') // status emoji (checkmarks, warnings) + variation selector
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 72 ? `${cleaned.slice(0, 72).trimEnd()}…` : cleaned || 'untitled';
}

/** Last two path segments — enough to recognize a file without the noise. */
export function shortPath(p: string): string {
  const parts = p.split('/').filter(Boolean);
  return parts.slice(-2).join('/');
}
