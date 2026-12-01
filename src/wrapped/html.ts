// The wrapped page — a scroll-snap story, not a dashboard. Design rules from
// the Spotify Wrapped research: one stat per full-viewport card, payoffs late
// (persona is the climax), numerals as artwork, decoration behind flat text
// panels, a limited high-contrast palette (the report's OKLCH accents, one per
// card), self-relative comparisons only, hedged copy on disputable stats, and
// zero external requests. JS is textContent-only — never innerHTML.

import type { WrappedData, FunCard, WrappedExtra } from './types.ts';
import { prettyModel } from './model-name.ts';
import { equivalenceChoices, pickEquivalence } from '../equivalence.ts';
import { SITE_HOST, SITE_URL, WRAPPED_CMD } from '../site.ts';

// Re-exported so existing importers (and tests) keep resolving prettyModel here.
export { prettyModel } from './model-name.ts';

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** JSON destined for a <script> block: `<` is the only character that can close
 *  the block early, so it is the only one that has to go. */
const jsonForScript = <T>(v: T): string => JSON.stringify(v).replace(/</g, '\\u003c');

const fmtInt = (n: number): string => n.toLocaleString('en-US');
/** "1 day" / "2 days" — never "1 days". */
const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

function fmtTokens(n: number): string {
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

const fmtUSD = (n: number): string => '$' + Math.round(n).toLocaleString('en-US');

function fmtDuration(ms: number): string {
  const mins = Math.round(ms / 60_000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Seconds-capable variant — a median loop is often under a minute, and "0m"
 *  reads as a bug. */
function fmtDurationShort(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : fmtDuration(ms);
}

function hourLabel(h: number): string {
  if (h === 0) return '12 AM';
  if (h === 12) return '12 PM';
  return h < 12 ? h + ' AM' : h - 12 + ' PM';
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${MONTHS[m! - 1]} ${d}, ${y}`;
}

function shortDate(ymd: string): string {
  const [, m, d] = ymd.split('-').map(Number);
  return `${MONTHS[m! - 1]} ${d}`;
}

// Same accents as the report — wrapped and report read as one product. The
// page commits to dark (it's a mood); each card adopts one accent in rotation.
const ACCENTS = [
  { name: 'magenta', c: 'oklch(70% 0.24 350)' },
  { name: 'lime', c: 'oklch(86% 0.23 132)' },
  { name: 'cyan', c: 'oklch(80% 0.14 200)' },
  { name: 'cobalt', c: 'oklch(70% 0.17 262)' },
  { name: 'tangerine', c: 'oklch(76% 0.18 50)' },
  { name: 'red', c: 'oklch(68% 0.21 25)' },
] as const;

/** Reframe the raw token count as something human — the "minutes listened"
 *  move. The pool and the seeding live in `src/equivalence.ts`, shared with the
 *  report so the two products never compare the same number to different
 *  things on the same day. */
function tokenEquivalence(tokens: number, seed: string): string | null {
  const eq = pickEquivalence(tokens, seed);
  return eq ? `that’s ${eq.phrase}` : null;
}

/** The receipt's version of tokenEquivalence — the bill, in things. */
export function costEquivalence(costUSD: number): string | null {
  const scales: { unit: number; many: string }[] = [
    { unit: 1999, many: 'MacBook Airs' },
    { unit: 249, many: 'pairs of AirPods Pro' },
    { unit: 6, many: 'oat-milk lattes' },
  ];
  for (const s of scales) {
    const x = costUSD / s.unit;
    if (x >= 1.5) {
      const n = x >= 10 ? fmtInt(Math.round(x)) : x.toFixed(1);
      return `about ${n} ${s.many}`;
    }
  }
  return null;
}

/** Pick the type ramp that fits — hero numerals for short strings, then
 *  progressively smaller word ramps, so a long line (a roast punchline, an
 *  abandoned project's name) never becomes a wall of 9rem type that outgrows
 *  its viewport-height card. `min: 'word'` skips the numeral ramp for text
 *  that is never a number. */
export function heroClass(text: string, min: 'num' | 'word' = 'num'): string {
  const cp = [...text].length;
  if (cp <= 8 && min === 'num') return 'big';
  if (cp <= 28) return 'big bigword';
  if (cp <= 80) return 'big midword';
  return 'big punchline';
}

/** What a slide's own share image shows — the slide's words, poster-sized.
 *  Painted in the browser, like the share card. */
interface SlideShare {
  kicker: string;
  title?: string;
  titleRedacted?: string;
  hero: string;
  /** Redacted hero used when Stealth Mode is active (e.g. hiding a repo name). */
  heroRedacted?: string;
  lede?: string;
  ledeRedacted?: string;
  /** The slide's joke line under the lede, when it has one. */
  quip?: string;
  /** Omit or swap quip when Stealth Mode is active (e.g. raw prompt quotes). */
  quipRedacted?: string;
  /** Supporting [figure, label] pairs (raw + optional redacted variant). */
  rows: [string, string][];
  rowsRedacted?: [string, string][];
  /** Provenance that must travel with the image (a roast's "improvised by"). */
  note?: string;
}

interface Card {
  id: string;
  cls?: string;
  body: string;
  share?: SlideShare;
}

function kicker(text: string): string {
  return `<p class="kicker">${esc(text)}</p>`;
}

function foot(text: string): string {
  return `<p class="foot">${esc(text)}</p>`;
}

/** Oversized echo of the card's hero — the decoration layer, never the data. */
function echo(text: string): string {
  return `<div class="echo" aria-hidden="true">${esc(text)}</div>`;
}

function bigNum(n: number, fmt: 'int' | 'tok' | 'usd'): string {
  const rendered = fmt === 'usd' ? fmtUSD(n) : fmt === 'tok' ? fmtTokens(n) : fmtInt(n);
  return `<div class="big"><span class="n" data-n="${n}" data-fmt="${fmt}">${esc(rendered)}</span></div>`;
}

// The outline marks the busiest-HOUR column and busiest-DAY row — the same two
// marginals the caption names — so text and picture never disagree. (An earlier
// version outlined the single hottest cell, which could sit on a different
// hour/day than the caption's independently-computed marginals.)
function heatmap(heat: number[][], peakHour: number, peakWeekday: number): string {
  let max = 0;
  for (let wd = 0; wd < 7; wd++) {
    for (let h = 0; h < 24; h++) {
      if (heat[wd]![h]! > max) max = heat[wd]![h]!;
    }
  }
  if (max === 0) return '';
  let cells = '';
  for (let wd = 0; wd < 7; wd++) {
    cells += `<div class="hm-lbl${wd === peakWeekday ? ' on' : ''}">${DAY_LETTERS[wd]}</div>`;
    for (let h = 0; h < 24; h++) {
      const v = heat[wd]![h]!;
      const pct = v === 0 ? 0 : Math.round(12 + 78 * Math.sqrt(v / max));
      const band = (wd === peakWeekday ? ' pk-row' : '') + (h === peakHour ? ' pk-col' : '');
      const peak = wd === peakWeekday && h === peakHour ? ' peak' : '';
      cells += `<div class="hm-cell${band}${peak}" style="--p:${pct}%" data-tip="${esc(`${WEEKDAYS[wd]} ${hourLabel(h)} — ${fmtInt(v)} ${plural(v, 'reply', 'replies')}`)}"></div>`;
    }
  }
  let hours = '<div></div>';
  for (let h = 0; h < 24; h++) {
    hours += `<div class="hm-hr${h === peakHour ? ' on' : ''}">${h % 6 === 0 ? hourLabel(h).replace(' ', '') : ''}</div>`;
  }
  return `<div class="scrollx"><div class="hm">${cells}${hours}</div></div>`;
}

function streakStrip(daily: { date: string; tokens: number }[], streak: { from: string; to: string } | null): string {
  if (daily.length === 0) return '';
  const byDate = new Map(daily.map((d) => [d.date, d.tokens]));
  const max = Math.max(...daily.map((d) => d.tokens), 1);
  const first = daily[0]!.date;
  const last = daily[daily.length - 1]!.date;
  // Start the strip on the Sunday on/before the first active day.
  const start = new Date(`${first}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  let cells = '';
  const cur = new Date(start);
  while (cur.toISOString().slice(0, 10) <= last) {
    const ymd = cur.toISOString().slice(0, 10);
    const v = byDate.get(ymd) ?? 0;
    const pct = v === 0 ? 0 : Math.round(15 + 75 * Math.sqrt(v / max));
    const inStreak = streak && ymd >= streak.from && ymd <= streak.to ? ' streak' : '';
    cells += `<div class="cal-cell${inStreak}" style="--p:${pct}%" data-tip="${esc(`${formatDate(ymd)} — ${fmtTokens(v)} tokens`)}"></div>`;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return `<div class="scrollx"><div class="cal">${cells}</div></div>`;
}

function rankedList(rows: { name: string; value: number; detail: string }[], unit: 'tok' | 'usd' | 'count'): string {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `<ol class="rank">${rows
    .map((r, i) => {
      const pct = ((r.value / max) * 100).toFixed(1);
      const val = unit === 'usd' ? fmtUSD(r.value) : unit === 'count' ? fmtInt(r.value) : fmtTokens(r.value);
      return `<li style="--i:${rows.length - 1 - i}"><span class="pos">${i + 1}</span><span class="rname">${esc(r.name)}</span><span class="rtrack"><span class="rfill" style="width:${pct}%"></span></span><span class="rval" data-tip="${esc(r.detail)}">${val}</span></li>`;
    })
    .join('')}</ol>`;
}

function redactFileLabel(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? `████████${base.slice(dot)}` : '████████';
}

function redactText(text: string, secrets: string[]): string {
  let out = text;
  // Match longer secrets before shorter overlapping substrings so full paths
  // redact completely before partial labels.
  const ordered = [...new Set(secrets.filter((s) => s.length >= 2))].sort((a, b) => b.length - a.length);
  for (const s of ordered) out = out.split(s).join('[REDACTED]');
  return out;
}

function funCard(card: FunCard, secrets: string[]): Card {
  const [lead, ...rest] = card.stats;
  const restRows = rest
    .map(
      (s, i) =>
        `<div class="substat" style="--i:${i + 1}"><span class="sn">${esc(s.big)}</span><span class="sl">${esc(s.label)}${s.sub ? ` <em>· ${esc(s.sub)}</em>` : ''}</span></div>`,
    )
    .join('');
  const redHero = redactText(lead!.big, secrets);
  const redLede = redactText(lead!.label, secrets);
  const redQuip = lead!.sub ? redactText(lead!.sub, secrets) : undefined;
  const rawRows: [string, string][] = rest.map((s) => [s.big, s.label]);
  const redRows: [string, string][] = rest.map((s) => [redactText(s.big, secrets), redactText(s.label, secrets)]);
  const rowsChanged = redRows.some((r, idx) => r[0] !== rawRows[idx]![0] || r[1] !== rawRows[idx]![1]);
  return {
    id: `fun-${card.id}`,
    share: {
      kicker: card.kicker,
      title: card.title,
      hero: lead!.big,
      heroRedacted: redHero !== lead!.big ? redHero : undefined,
      lede: lead!.label,
      ledeRedacted: redLede !== lead!.label ? redLede : undefined,
      quip: lead!.sub,
      quipRedacted: redQuip !== lead!.sub ? redQuip : undefined,
      rows: rawRows,
      rowsRedacted: rowsChanged ? redRows : undefined,
    },
    body: `${echo(lead!.big.length <= 8 ? lead!.big : '!?')}<div class="panel">${kicker(card.kicker)}<h2>${esc(card.title)}</h2><div class="${heroClass(lead!.big)}"><span class="n">${esc(lead!.big)}</span></div><p class="lede">${esc(lead!.label)}${lead!.sub ? ` <em>· ${esc(lead!.sub)}</em>` : ''}</p>${restRows}${card.footnote ? foot(card.footnote) : ''}</div>`,
  };
}

function extraCard(x: WrappedExtra, i: number, secrets: string[]): Card {
  const kickerTxt = x.title ?? 'guest appearance';
  const redTitle = x.title ? redactText(x.title, secrets) : undefined;
  const redHero = redactText(x.headline, secrets);
  const redLede = x.subline ? redactText(x.subline, secrets) : undefined;
  return {
    id: `extra-${i}`,
    share: {
      kicker: kickerTxt,
      titleRedacted: redTitle && redTitle !== x.title ? redTitle : undefined,
      hero: x.headline,
      heroRedacted: redHero !== x.headline ? redHero : undefined,
      lede: x.subline,
      ledeRedacted: redLede && redLede !== x.subline ? redLede : undefined,
      rows: [],
      note: x.footnote,
    },
    body: `<div class="panel">${kicker(kickerTxt)}<div class="${heroClass(x.headline, 'word')}"><span class="n">${esc(x.headline)}</span></div>${x.subline ? `<p class="lede">${esc(x.subline)}</p>` : ''}${x.footnote ? foot(x.footnote) : ''}</div>`,
  };
}

// ---------------------------------------------------------------------------
// Share card
//
// The deck is a dozen-plus slides and the count changes per user — no cost card
// on a local-model year, no loop card on a quiet one. A share surface that
// varied the same way would be a screenshot lottery, so there is exactly one
// image, and it carries the payoff the deck has been building toward: the
// persona, the four numbers behind it, and the year as a strip.
//
// Everything is drawn on canvas in the reader's browser, same as the report's
// card, because the CLI is a compiled binary with no rasterizer. The layout is
// a block list rather than the report's hand-placed coordinates: two aspects
// and a user-swappable comparison line mean nothing can be pinned to a fixed y.
// ---------------------------------------------------------------------------

/** Five levels, matching the deck's calendar: 0 is a silent day, 4 is a peak. */
function stripLevels(daily: { date: string; tokens: number }[]): number[][] {
  if (daily.length === 0) return [];
  const byDate = new Map(daily.map((x) => [x.date, x.tokens]));
  const max = Math.max(...daily.map((x) => x.tokens), 1);
  const last = daily[daily.length - 1]!.date;
  const cur = new Date(`${daily[0]!.date}T00:00:00Z`);
  cur.setUTCDate(cur.getUTCDate() - cur.getUTCDay());
  const cols: number[][] = [];
  let col: number[] = [];
  while (cur.toISOString().slice(0, 10) <= last) {
    const v = byDate.get(cur.toISOString().slice(0, 10)) ?? 0;
    col.push(v === 0 ? 0 : Math.min(4, 1 + Math.floor(Math.sqrt(v / max) * 3.99)));
    if (col.length === 7) {
      cols.push(col);
      col = [];
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  // A partial final week still belongs on the strip; pad it out of range so the
  // painter skips the empty cells rather than drawing phantom silent days.
  if (col.length > 0) {
    while (col.length < 7) col.push(-1);
    cols.push(col);
  }
  return cols;
}

/** Normalize 24-hour circadian profile (0..1) from the 7x24 heatmap. */
function hourlyProfile(heat: number[][]): number[] {
  const totals = Array.from({ length: 24 }, (_, h) => {
    let sum = 0;
    for (let wd = 0; wd < 7; wd++) sum += heat[wd]?.[h] ?? 0;
    return sum;
  });
  const max = Math.max(...totals, 1);
  return totals.map((v) => Math.round((v / max) * 100) / 100);
}

/** Sample up to 14 weekly slices of 14 points from daily activity for the
 *  Joy-Division ridgeline terrain. Returns normalized 0..16 heights. */
function ridgeSlices(daily: { date: string; tokens: number; messages: number }[]): number[][] {
  if (daily.length === 0) return [];
  const byTokens = daily.some((d) => d.tokens > 0);
  const vals = daily.map((d) => (byTokens ? d.tokens : d.messages));
  const max = Math.max(...vals, 1);
  const rows = Math.min(14, Math.max(6, Math.ceil(vals.length / 14)));
  const cols = 14;
  const out: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const start = Math.floor((r / rows) * vals.length);
    const end = Math.max(start + 1, Math.floor(((r + 1) / rows) * vals.length));
    const slice = vals.slice(start, end);
    const row: number[] = [];
    for (let c = 0; c < cols; c++) {
      const idx = Math.min(slice.length - 1, Math.floor((c / cols) * slice.length));
      // Bell-curve taper at edges so the terrain frames cleanly like pulsar waves.
      const edge = Math.sin(((c + 0.5) / cols) * Math.PI);
      const norm = Math.sqrt((slice[idx] ?? 0) / max);
      row.push(Math.round((0.6 + norm * 14.5 * (0.35 + 0.65 * edge)) * 10) / 10);
    }
    out.push(row);
  }
  return out;
}

type CardStyleId = 'collage' | 'quote' | 'partner' | 'pip' | 'blackbox';

interface ShareCard {
  brand: string;
  host: string;
  year: string;
  kicker: string;
  hero: string;
  lede: string;
  /** [value, label] — four at most, shown on cards and fallbacks. */
  stats: [string, string][];
  equivalents: string[];
  eqStart: number;
  strip: number[][];
  hours: number[];
  ridges: number[][];
  styleStart: CardStyleId;
  stealthStart: boolean;
  topRepo: string | null;
  topFile: { real: string; redacted: string; sessions: number } | null;
  /** Bottom rule: [0] sits left, [1] sits right. */
  footer: string[];
  summary: string[];
  summaryRedacted: string[];
  eqSlot: number;
  filename: string;
  bg: string;
  ink: string;
  ink2: string;
  palettes: {
    name: string;
    c: string;
    dark: string;
    band: string;
    tape: string;
    coral: string;
    gold: string;
    blue: string;
    lime: string;
    glow: string;
    glow0: string;
    edge: string;
    mid: string;
    soft: string;
    heat: string[];
  }[];
  accentStart: number;
  /** All model-authored roasts (headline + subline + forced provenance stamp),
   *  so every card style shows the full setup+twist and users can cycle roasts. */
  roasts: {
    title: string;
    titleRedacted?: string;
    line: string;
    lineRedacted?: string;
    subline: string;
    sublineRedacted?: string;
    stamp: string;
  }[];
  roast: { line: string; subline: string; stamp: string } | null;
  collage: {
    banner: string;
    promotion: string;
    promotionLabel: string;
    stampVal: string;
    stampLabel: string;
    octVal: string;
    octLabel: string;
    quoteFallback: string;
    quoteSubFallback: string;
    bottom: [string, string][];
  };
  partner: {
    tape: string;
    name: string;
    monogram: string;
    story: string;
    aiStory: string | null;
    aiStamp: string | null;
  };
  pip: {
    status: string;
    heroBig: string;
    heroLabel: string;
    heroSub: string;
    violations: [string, string, string][];
    signLine: string;
    tier1: string;
  };
  blackbox: {
    title: string;
    subtitle: string;
    evidence: [string, string, string][];
    tier1: string;
  };
}

function shareCardData(d: WrappedData, accentStart: number, stealthStart: boolean, secrets: string[]): ShareCard {
  const t = d.totals;
  const eq = equivalenceChoices(t.tokens, `${d.year}|sharecard`);
  const c = d.content;
  const th = c?.thinking;
  const mn = c?.manners;
  const pr = c?.prompts;
  const rb = c?.rebounds;
  const br = c?.branches;
  const phrases = c?.phrases ?? [];
  const pCount = (id: string): number => phrases.find((x) => x.id === id)?.count ?? 0;

  const hasPersona = d.persona !== null;
  const kickerText = hasPersona ? `${d.year} — this year you were` : `your ${d.year} in review`;
  const hero = hasPersona ? d.persona!.name : t.tokens > 0 ? fmtTokens(t.tokens) : fmtInt(t.sessions);
  const lede = hasPersona
    ? d.persona!.tagline
    : t.tokens > 0
      ? 'tokens exchanged with your agents'
      : 'conversations with your agents';

  const stats: [string, string][] = [[fmtInt(t.sessions), 'SESSIONS']];
  if (t.tokens > 0) stats.push([fmtTokens(t.tokens), 'TOKENS']);
  if (t.costUSD > 0) stats.push([fmtUSD(t.costUSD), 'AT LIST PRICES']);
  else stats.push([fmtInt(t.messages), 'REPLIES']);
  stats.push([
    t.longestStreak ? `${t.longestStreak.days}` : `${t.activeDays}`,
    t.longestStreak ? 'DAY STREAK' : 'ACTIVE DAYS',
  ]);
  const topStats = stats.slice(0, 4);

  const roasts = d.extras
    .filter((x) => x.footnote?.startsWith('improvised by'))
    .map((x) => {
      const title = x.title ?? 'THE VERDICT';
      const titleRed = redactText(title, secrets);
      const lineRed = redactText(x.headline, secrets);
      const sub = x.subline ?? '';
      const subRed = redactText(sub, secrets);
      return {
        title,
        titleRedacted: titleRed !== title ? titleRed : undefined,
        line: x.headline,
        lineRedacted: lineRed !== x.headline ? lineRed : undefined,
        subline: sub,
        sublineRedacted: subRed !== sub ? subRed : undefined,
        stamp: `— ${x.footnote!}`,
      };
    });
  const roast = roasts[0] ?? null;

  // Deterministic summary lines — caption() prepends the active roast only when
  // curRoast() is enabled, so toggling "Tagline instead of roast" copies deterministic text.
  const summaryBase = `My ${d.year} in AI coding: ${fmtInt(t.sessions)} sessions across ${fmtInt(t.activeDays)} active days${
    t.tokens > 0 ? `, ${fmtTokens(t.tokens)} tokens` : ''
  }${t.costUSD > 0 ? `, ${fmtUSD(t.costUSD)} at API list prices` : ''}.`;
  const summary: string[] = [summaryBase];
  const summaryRedacted: string[] = [summaryBase];
  const eqSlot = 1;
  if (hasPersona) {
    const line = `Apparently I'm ${d.persona!.name}: ${d.persona!.tagline}`;
    summary.push(line);
    summaryRedacted.push(line);
  }
  if (d.projects[0]) summary.push(`Most of it went to ${d.projects[0].name}.`);
  const tail = `Run yours locally: ${WRAPPED_CMD}`;
  summary.push(tail);
  summaryRedacted.push(tail);

  const topFile = c?.topFiles[0]
    ? { real: c.topFiles[0].name, redacted: redactFileLabel(c.topFiles[0].name), sessions: c.topFiles[0].sessions }
    : null;

  const hasRichDiary = Boolean(th && (th.calledUgly >= 5 || th.secretOops >= 5 || th.gossipUser >= 25));
  const styleStart: CardStyleId = 'collage';

  // --- Style 1: STICKER COLLAGE (Warm cardstock + torn bands + 7 die-cut bento stickers) ---
  const latestTxt = d.rhythm.latestNight
    ? `${d.rhythm.latestNight.clock.toUpperCase()} ${WEEKDAYS[d.rhythm.latestNight.weekday]?.slice(0, 3).toUpperCase() ?? ''}`.trim()
    : `${hourLabel(d.rhythm.peakHour)}`;
  const fallbackPromo = hasPersona ? d.persona!.name : hero;
  const aiPromo =
    roasts[0] && roasts[0].title && roasts[0].title !== 'THE VERDICT' && !/partner in crime/i.test(roasts[0].title)
      ? roasts[0].title
      : null;
  const stampStat: [string, string] =
    mn?.begToThankRatio != null && mn.begToThankRatio >= 4
      ? [`${Math.round(mn.begToThankRatio)}:1`, 'BEGS PER THANK-YOU']
      : d.rhythm.nightsPastMidnight >= 10
        ? [fmtInt(d.rhythm.nightsPastMidnight), 'NIGHTS PAST MIDNIGHT']
        : t.longestStreak
          ? [`${t.longestStreak.days}d`, 'LONGEST STREAK']
          : [fmtInt(t.activeDays), 'ACTIVE DAYS'];
  const bottomTiles: [string, string][] = [];
  bottomTiles.push(t.costUSD > 0 ? [fmtUSD(t.costUSD), 'API LIST VALUE'] : [fmtInt(t.messages), 'REPLIES']);
  bottomTiles.push(t.tokens > 0 ? [fmtTokens(t.tokens), 'TOKENS'] : [fmtInt(t.activeDays), 'ACTIVE DAYS']);
  if (br && br.onMain >= 20) bottomTiles.push([fmtInt(br.onMain), 'RAW ON MAIN']);
  else if (rb && rb.within15m >= 5) bottomTiles.push([`${fmtInt(rb.within15m)}x`, '15-MIN REBOUNDS']);
  else if (t.longestStreak) bottomTiles.push([`${t.longestStreak.days}d`, 'DAY STREAK']);
  else bottomTiles.push([fmtInt(t.activeDays), 'ACTIVE DAYS']);

  const collage = {
    banner: `THAT'S A WRAP ON ${d.year}. WHAT A YEAR.`,
    promotion: aiPromo ?? fallbackPromo,
    promotionLabel: aiPromo
      ? 'YOUR UNOFFICIAL PROMOTION'
      : hasPersona
        ? 'YOUR CODING ARCHETYPE'
        : `YOUR ${d.year} IN REVIEW`,
    stampVal: stampStat[0],
    stampLabel: stampStat[1],
    octVal: fmtInt(t.sessions),
    octLabel: plural(t.sessions, 'SESSION').toUpperCase(),
    quoteFallback: hasRichDiary
      ? `It called its own code ugly in ${fmtInt(th!.calledUgly)} sessions and shipped it to you anyway.`
      : lede,
    quoteSubFallback: hasRichDiary
      ? `It also gossiped about "the user" in ${fmtInt(th!.gossipUser)} sessions' private thinking blocks.`
      : `${fmtInt(t.activeDays)} active days · ${fmtInt(d.modelsTried)} ${plural(d.modelsTried, 'model')} tried`,
    bottom: bottomTiles.slice(0, 3),
  };

  // --- Style 3: PARTNER IN CRIME (Editorial warm cardstock tribute to #1 model/tool) ---
  const topModel = d.models[0];
  const topTool = d.tools[0];
  const partnerName = topModel?.label ?? topTool?.label ?? (hasPersona ? d.persona!.name : 'Your AI');
  const partnerMono =
    partnerName
      .split(/[\s-]+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('')
      .slice(0, 3) || 'AI';
  const partnerShare = topModel ? Math.round(topModel.share * 100) : topTool ? Math.round(topTool.share * 100) : null;
  const partnerSentences: string[] = [];
  partnerSentences.push(
    partnerShare !== null
      ? `Through ${d.year}, ${partnerName} carried ${partnerShare}% of your workload across ${fmtInt(t.sessions)} sessions${t.costUSD > 0 ? ` and ${fmtUSD(t.costUSD)} at API list prices` : ''}.`
      : `Through ${d.year}, ${partnerName} sat beside you for ${fmtInt(t.sessions)} sessions across ${fmtInt(t.activeDays)} active days.`,
  );
  const interrupts = pCount('interrupts');
  if (interrupts >= 20 || (rb && rb.within15m >= 5)) {
    const bits: string[] = [];
    if (interrupts >= 20) bits.push(`cut it off mid-sentence ${fmtInt(interrupts)} times`);
    if (rb && rb.within15m >= 5)
      bits.push(`rebounded to a rival agent ${fmtInt(rb.within15m)} times inside 15 minutes`);
    if (d.rhythm.latestNight) bits.push(`still crawled back at ${latestTxt}`);
    partnerSentences.push(`Along the way you ${bits.join(', ')}.`);
  } else if (hasPersona) {
    partnerSentences.push(d.persona!.tagline);
  }
  if (hasRichDiary) {
    partnerSentences.push(
      `In private thinking blocks, it called its own code ugly in ${fmtInt(th!.calledUgly)} sessions and gossiped about "the user" in ${fmtInt(th!.gossipUser)} — and still kept answering because the invoice clears.`,
    );
  } else if (mn?.begToThankRatio != null && mn.begToThankRatio >= 4) {
    partnerSentences.push(
      `You logged ${Math.round(mn.begToThankRatio)} begs for every thank-you, ghosted ${fmtInt(mn.ghostedEdits)} diffs, and still expected it to pick up right where you vanished.`,
    );
  } else {
    partnerSentences.push(
      `Across ${fmtInt(t.activeDays)} active days and ${fmtInt(d.modelsTried)} ${plural(d.modelsTried, 'model')}, it stayed open in your terminal waiting for the next "continue."`,
    );
  }
  const partnerRoast = roasts.find((r) => /partner in crime/i.test(r.title));
  const partner = {
    tape: 'PARTNER IN CRIME',
    name: partnerName,
    monogram: partnerMono,
    story: partnerSentences.join(' '),
    aiStory: partnerRoast ? `${partnerRoast.line}${partnerRoast.subline ? ` ${partnerRoast.subline}` : ''}` : null,
    aiStamp: partnerRoast ? partnerRoast.stamp : null,
  };

  // --- Style 4: HR PIP / FINAL WARNING (Corporate memo paper + crimson stamp) ---
  const juniorDevs = t.costUSD >= 15_000 ? `${(t.costUSD / 60_000).toFixed(2)} junior devs` : null;
  const violations: [string, string, string][] = [];
  if (t.costUSD >= 500) {
    violations.push([
      '01 // COMPUTE ARSON',
      fmtUSD(t.costUSD),
      juniorDevs
        ? `Burned ${juniorDevs} at list prices${d.fastMode ? ` · ${fmtInt(d.fastMode.events)}x Fast 2x tax` : ''}`
        : `Estimated list-price burn across ${fmtInt(t.sessions)} sessions`,
    ]);
  }
  if ((br && br.onMain >= 10) || (mn && mn.ghostedEdits >= 10)) {
    violations.push([
      '02 // RECKLESS GIT CONDUCT',
      br && br.onMain >= 10 ? `${fmtInt(br.onMain)} ON MAIN` : `${fmtInt(mn!.ghostedEdits)} GHOSTED`,
      br && br.worktrees >= 10
        ? `${fmtInt(br.worktrees)} worktree sessions spun up · ${fmtInt(mn?.ghostedEdits ?? 0)} ghosted diffs`
        : `${fmtInt(mn?.ghostedEdits ?? 0)} edited diffs left uncommitted on read`,
    ]);
  }
  if ((pr && pr.oneWord >= 15) || pCount('interrupts') >= 20) {
    violations.push([
      '03 // HOSTILE TO ROBOTS',
      pr && pr.oneWord >= 15 ? `${fmtInt(pr.oneWord)} GRUNTS` : `${fmtInt(pCount('interrupts'))} ESCAPES`,
      `Cut it off ${fmtInt(pCount('interrupts'))}x · ${mn?.begToThankRatio != null ? `${Math.round(mn.begToThankRatio)}:1 beg-to-thank` : `${fmtInt(pr?.broDude ?? 0)}x called it "bro"`}`,
    ]);
  }
  while (violations.length < 3) {
    const st = topStats[violations.length] ?? [fmtInt(t.activeDays), 'ACTIVE DAYS'];
    violations.push([
      `0${violations.length + 1} // EXHIBIT`,
      st[0],
      `${st[0]} ${st[1].toLowerCase()} logged in ${d.year}`,
    ]);
  }
  const pip = {
    status: d.rhythm.nightsPastMidnight >= 20 || (br?.onMain ?? 0) >= 50 ? 'STATUS: COOKED' : 'STATUS: ON WATCH',
    heroBig:
      mn?.begToThankRatio != null
        ? `${Math.round(mn.begToThankRatio)} : 1`
        : t.costUSD > 0
          ? fmtUSD(t.costUSD)
          : fmtInt(t.sessions),
    heroLabel:
      mn?.begToThankRatio != null
        ? `BEGS PER THANK-YOU (${fmtInt(mn.pleaseShort)} PLEASE / ${fmtInt(mn.thanksShort)} THANKS)`
        : t.costUSD > 0
          ? 'EST. API LIST-PRICE DAMAGE'
          : 'UNSUPERVISED SESSIONS LOGGED',
    heroSub: d.rhythm.latestNight
      ? `LAST SPOTTED TYPING AT ${latestTxt} · ${fmtInt(d.rhythm.nightsPastMidnight)} NIGHTS PAST MIDNIGHT`
      : `${fmtInt(t.activeDays)} ACTIVE DAYS · ${fmtInt(t.messages)} REPLIES`,
    violations: violations.slice(0, 3),
    signLine: 'SIGN HERE TO SURRENDER YOUR API KEY:',
    tier1: hasPersona ? `${d.persona!.name}. ${d.persona!.tagline}` : lede,
  };

  // --- Style 5: BLACK BOX CRT (Joy-Division Ridgeline + Leaked <thinking> Evidence) ---
  const evidence: [string, string, string][] = [];
  if (th && th.calledUgly >= 5) {
    evidence.push([
      '01',
      `CALLED OWN CODE UGLY IN ${fmtInt(th.calledUgly)} SESSIONS`,
      `Shipped it anyway · secret "oops" in ${fmtInt(th.secretOops)} sessions' thoughts`,
    ]);
  }
  if (th && th.gossipUser >= 25) {
    evidence.push([
      String(evidence.length + 1).padStart(2, '0'),
      `GOSSIPED ABOUT "THE USER" IN ${fmtInt(th.gossipUser)} SESSIONS`,
      `${(th.chars / 1_000_000).toFixed(1)}M chars of private notes — none of them flattering`,
    ]);
  }
  if (d.loops && d.loops.longest.durationMs >= 10 * 60_000) {
    evidence.push([
      String(evidence.length + 1).padStart(2, '0'),
      `LEFT THE STOVE ON FOR ${fmtDuration(d.loops.longest.durationMs).toUpperCase()}`,
      `${fmtInt(d.loops.longest.steps)} unsupervised calls while you vanished from the chair`,
    ]);
  }
  if (c?.monologue && c.monologue.longestUser >= 5_000 && evidence.length < 4) {
    const gatsby = (c.monologue.longestUser / 210_000).toFixed(1);
    evidence.push([
      String(evidence.length + 1).padStart(2, '0'),
      c.monologue.longestUser >= 100_000
        ? `PASTED ${gatsby}x GREAT GATSBY INTO ONE BOX`
        : `PASTED ${fmtInt(c.monologue.longestUser)} CHARS IN ONE PROMPT`,
      `Then mashed one-word commands when your own thoughts ran out`,
    ]);
  }
  if (br && br.onMain >= 20 && evidence.length < 4) {
    evidence.push([
      String(evidence.length + 1).padStart(2, '0'),
      `${fmtInt(br.onMain)} SESSIONS RAW ON MAIN`,
      br.worktrees >= 10
        ? `${fmtInt(br.worktrees)} worktree sessions spun up alongside main`
        : `${Math.round((br.onMain / Math.max(1, br.tracked)) * 100)}% of tracked work — no branch to hide in`,
    ]);
  }
  for (const [val, label] of topStats) {
    if (evidence.length >= 4) break;
    evidence.push([
      String(evidence.length + 1).padStart(2, '0'),
      `${val} ${label}`,
      `Evidence logged across ${fmtInt(t.activeDays)} active days in ${d.year}`,
    ]);
  }
  const blackbox = {
    title: d.rhythm.latestNight ? `BLACK BOX // ${d.rhythm.latestNight.clock.toUpperCase()}` : `BLACK BOX // ${d.year}`,
    subtitle: 'NOT SHIPPING. LEAVING EVIDENCE.',
    evidence: evidence.slice(0, 4),
    tier1: hasRichDiary
      ? `It wrote private notes about you in ${fmtInt(th!.gossipUser)} sessions and called its own code ugly in ${fmtInt(th!.calledUgly)}.`
      : lede,
  };

  interface PaperColorway {
    band: string;
    tape: string;
    coral: string;
    gold: string;
    blue: string;
    lime: string;
    dark: string;
  }
  interface ColorwayMap {
    [name: string]: PaperColorway;
  }
  const COLORWAYS: ColorwayMap = {
    tangerine: {
      band: '#f8bc32',
      tape: '#f8bc32',
      coral: '#e8765c',
      gold: '#f8bc32',
      blue: '#4d94e8',
      lime: '#c4df4d',
      dark: '#9a4f00',
    },
    magenta: {
      band: '#e8765c',
      tape: '#f6b09f',
      coral: '#e8765c',
      gold: '#f8bc32',
      blue: '#4d94e8',
      lime: '#c4df4d',
      dark: '#9f2a1d',
    },
    cobalt: {
      band: '#4d94e8',
      tape: '#b7d5fc',
      coral: '#e8765c',
      gold: '#f8bc32',
      blue: '#4d94e8',
      lime: '#c4df4d',
      dark: '#1d4ed8',
    },
    lime: {
      band: '#c4df4d',
      tape: '#dcf084',
      coral: '#e8765c',
      gold: '#f8bc32',
      blue: '#4d94e8',
      lime: '#c4df4d',
      dark: '#4d6b00',
    },
    cyan: {
      band: '#38bdf8',
      tape: '#bae6fd',
      coral: '#fb7185',
      gold: '#fbbf24',
      blue: '#38bdf8',
      lime: '#a3e635',
      dark: '#0369a1',
    },
    red: {
      band: '#f43f5e',
      tape: '#fecdd3',
      coral: '#fb7185',
      gold: '#fbbf24',
      blue: '#60a5fa',
      lime: '#bef264',
      dark: '#be123c',
    },
  };
  const defaultColorway = COLORWAYS.tangerine!;
  const goldIdx = ACCENTS.findIndex((a) => a.name === 'tangerine');
  const startAcc = goldIdx >= 0 ? goldIdx : accentStart;

  return {
    brand: 'SESSIONS WRAPPED',
    host: SITE_HOST,
    year: String(d.year),
    kicker: kickerText,
    hero,
    lede,
    stats: topStats,
    equivalents: eq.options.map((o) => `That’s ${o.phrase}.`),
    eqStart: eq.start,
    strip: stripLevels(d.daily),
    hours: hourlyProfile(d.rhythm.heat),
    ridges: ridgeSlices(d.daily),
    styleStart,
    stealthStart,
    topRepo: d.projects[0]?.name ?? null,
    topFile,
    footer: [
      `${fmtInt(t.activeDays)} active days · ${fmtInt(d.projects.length)} ${plural(d.projects.length, 'project')}`,
      WRAPPED_CMD,
    ],
    summary,
    summaryRedacted,
    eqSlot,
    filename: `sessions-wrapped-${d.year}.png`,
    bg: 'oklch(13% 0.01 280)',
    ink: 'oklch(97% 0 0)',
    ink2: 'oklch(72% 0 0)',
    accentStart: startAcc,
    roasts,
    roast: roast ? { line: roast.line, subline: roast.subline, stamp: roast.stamp } : null,
    collage,
    partner,
    pip,
    blackbox,
    palettes: ACCENTS.map((a) => {
      const cw = COLORWAYS[a.name] ?? defaultColorway;
      return {
        name: a.name,
        c: a.c,
        dark: cw.dark,
        band: cw.band,
        tape: cw.tape,
        coral: cw.coral,
        gold: cw.gold,
        blue: cw.blue,
        lime: cw.lime,
        glow: a.c.replace(')', ' / 0.24)'),
        glow0: a.c.replace(')', ' / 0)'),
        edge: a.c.replace(')', ' / 0.16)'),
        mid: a.c.replace(')', ' / 0.50)'),
        soft: a.c.replace(')', ' / 0.16)'),
        heat: [
          'oklch(24% 0.01 280)',
          a.c.replace(')', ' / 0.32)'),
          a.c.replace(')', ' / 0.55)'),
          a.c.replace(')', ' / 0.78)'),
          a.c,
        ],
      };
    }),
  };
}

function shareCardSlide(card: ShareCard, fullCut: number | null): Card {
  const styles: [CardStyleId, string][] = [
    ['collage', 'Collage'],
    ['quote', 'Quote'],
    ['partner', 'Partner'],
    ['pip', 'HR PIP'],
    ['blackbox', 'Black Box'],
  ];
  return {
    id: 'share',
    cls: 'sharecard',
    body: `<div class="panel center">${kicker('take it with you')}<h2>Pick your crime scene. Share anywhere.</h2>
<div class="actions">
<span class="seg styles" role="group" aria-label="Card style">${styles
      .map(
        ([id, label]) =>
          `<button type="button"${id === card.styleStart ? ' class="on"' : ''} data-style="${id}">${label}</button>`,
      )
      .join('')}</span>
</div>
<canvas id="wcard" role="img" aria-label="Your wrapped, as a shareable image"></canvas>
<div class="actions">
<button type="button" id="wc-png" class="primary">Download PNG</button>
<button type="button" id="wc-img">Copy image</button>
<button type="button" id="wc-txt">Copy caption</button>
<button type="button" id="wc-stealth"${card.stealthStart ? ' class="on"' : ''}>${card.stealthStart ? 'Stealth: ON (repos redacted)' : 'Stealth: OFF (showing repos)'}</button>
${card.equivalents.length > 1 ? `<button type="button" id="wc-eq">↻ Another comparison</button>` : ''}
${card.roasts.length > 1 ? `<button type="button" id="wc-roast-next">↻ Another roast (1/${card.roasts.length})</button>` : ''}
${card.roast ? `<button type="button" id="wc-roast">↻ Tagline instead of roast</button>` : ''}
</div>
<div class="actions">
<span class="seg aspects" role="group" aria-label="Image shape">
<button type="button" class="on" data-aspect="feed">4:5 Feed</button>
<button type="button" data-aspect="x">16:9 X</button>
<button type="button" data-aspect="wide">1.91:1 LinkedIn</button>
<button type="button" data-aspect="story">9:16 Story</button>
</span>
<span class="swatches" role="group" aria-label="Card colour">${card.palettes
      .map(
        (p, i) =>
          `<button type="button" class="sw${i === card.accentStart ? ' on' : ''}" data-acc="${i}" style="--c:${p.c}" aria-label="${esc(p.name)}"></button>`,
      )
      .join('')}</span>
<span id="wc-flash" role="status" aria-live="polite"></span>
</div>
${fullCut ? `<div class="actions"><button type="button" id="fullcut">▸ The full cut — all ${fullCut} slides</button></div>` : ''}
<script type="application/json" id="wcard-data">${jsonForScript(card)}</script></div>`,
  };
}

/** Fun-card ids worth a slot in the short reel, best first — the deck's
 *  shareable moments, so the short cut leads with them. */
const REEL_FILL = ['loop', 'bigday', 'showedup', 'magnum', 'rhythm', 'projects'];
const REEL_MIN = 6;

/** Which slides the short reel keeps: the hook, the headline number, the two
 *  most notable fun cards, the word, any extras, the payoff, and the share.
 *  Topped up from REEL_FILL on a thin year so it never collapses to three. */
export function reelIds(d: WrappedData, cardIds: string[]): Set<string> {
  const have = new Set(cardIds);
  const keep = new Set<string>();
  const add = (id: string) => {
    if (have.has(id)) keep.add(id);
  };
  add('cover');
  add(d.totals.tokens > 0 ? 'tokens' : 'showedup');
  for (const c of [...d.fun].sort((a, b) => b.score - a.score).slice(0, 2)) add(`fun-${c.id}`);
  add('word');
  for (let i = 0; i < Math.min(2, d.extras.length); i++) add(`extra-${i}`);
  add('persona');
  add('share');
  for (const id of REEL_FILL) if (keep.size < REEL_MIN + 1) add(id);
  return keep;
}

export interface RenderOptions {
  /** Open on the whole deck instead of the short reel. */
  full?: boolean;
  /** Default Stealth Mode state for exported share cards and per-slide PNGs (default: true). */
  stealth?: boolean;
}

export function renderWrappedHtml(d: WrappedData, opts: RenderOptions = {}): string {
  const cards: Card[] = [];
  const empty = d.totals.sessions === 0;
  const stealthDefault = opts.stealth !== false;
  const secrets = [
    ...d.projects.map((p) => p.name),
    ...(d.content?.abandoned ? [d.content.abandoned.name] : []),
    ...(d.content?.topFiles.map((f) => f.name) ?? []),
  ].filter((s) => s.length >= 2);

  const horizon =
    d.dataBegins && d.dataBegins > d.period.from
      ? `data begins ${formatDate(d.dataBegins)} — older transcripts have been pruned by your tools`
      : null;

  cards.push({
    id: 'cover',
    cls: 'cover',
    body: `${echo(String(d.year))}<div class="panel center">
<p class="brand">sessions</p>
<h1><span>your</span> <span class="yr">${d.year}</span> <span>wrapped</span></h1>
<p class="lede">${esc(formatDate(d.period.from))} → ${esc(formatDate(d.period.to))}${d.period.to.slice(5) !== '12-31' ? ' · so far' : ''}</p>
${empty ? `<p class="lede">A quiet year — no sessions found. The mystery of you deepens.</p>` : `<p class="hint">tap, scroll, or press →<span class="chev">▾</span></p>`}
<p class="foot">counted locally from your own transcripts · stats-only AI roast optional (--no-roast)${horizon ? ` · ${esc(horizon)}` : ''}</p>
</div>`,
  });

  if (!empty) {
    // Local-model years (Ollama, gpt-oss, etc.) report no billed tokens. Showing
    // a hero "0" / "$0" would read as broken, so the token and cost cards only
    // appear when there's a meter to report — the deck leans on the non-zero
    // signals (sessions, replies, rhythm, models, persona) instead.
    if (d.totals.tokens > 0) {
      const equiv = tokenEquivalence(d.totals.tokens, `${d.year}|tokencard`);
      cards.push({
        id: 'tokens',
        share: {
          kicker: 'the year in tokens',
          title: 'You and your agents had a lot to say.',
          hero: fmtTokens(d.totals.tokens),
          lede: `tokens exchanged${equiv ? ` — ${equiv}` : ''}`,
          rows: [],
        },
        body: `${echo(fmtTokens(d.totals.tokens))}<div class="panel center">${kicker('the year in tokens')}<h2>You and your agents had a lot to say.</h2>${bigNum(d.totals.tokens, 'tok')}<p class="lede">tokens exchanged${equiv ? ` — ${esc(equiv)}` : ''}</p>${foot('input + output + cache writes · same math as sessions report')}</div>`,
      });
    }

    if (d.totals.costUSD > 0) {
      const cachePct = d.cacheHitRate !== null ? Math.round(d.cacheHitRate * 100) : null;
      const costEq = costEquivalence(d.totals.costUSD);
      cards.push({
        id: 'cost',
        body: `${echo(fmtUSD(d.totals.costUSD))}<div class="panel center">${kicker('the damage')}<h2>The bill you’re glad nobody audited.</h2>${bigNum(d.totals.costUSD, 'usd')}<p class="lede">what this year would have cost at API list prices${costEq ? ` — ${esc(costEq)}` : ''}</p>${
          cachePct !== null
            ? `<div class="substat" style="--i:1"><span class="sn">${cachePct}%</span><span class="sl">cache hit rate — ${fmtTokens(d.totals.cacheReadTokens)} tokens re-read from cache instead of full price</span></div>`
            : ''
        }${
          d.warnings.length > 0
            ? foot(
                `${d.warnings.length} model(s) had no pricing — the real number is higher: ${d.warnings.map((w) => w.model).join(', ')}`,
              )
            : foot('estimated from LiteLLM list prices · cache reads billed at cache rates')
        }</div>`,
      });
    } else if (d.totals.tokens > 0 && d.warnings.length > 0) {
      // Metered tokens but every model was unpriced → cost is 0 not because it
      // was free but because we couldn't price it. Surface that instead of
      // silently dropping the warning with the (hidden) $0 receipt card.
      cards.push({
        id: 'cost',
        body: `<div class="panel center">${kicker('the damage')}<h2>No price tag this year.</h2><p class="lede">cost couldn’t be estimated — ${d.warnings.length} model(s) had no list price</p>${foot(`unpriced: ${d.warnings.map((w) => w.model).join(', ')}`)}</div>`,
      });
    }

    const streak = d.totals.longestStreak;
    cards.push({
      id: 'showedup',
      body: `${echo(fmtInt(d.totals.sessions))}<div class="panel">${kicker('attendance')}<h2>You showed up.</h2>
<div class="statrow">
<div class="stat" style="--i:0"><span class="n" data-n="${d.totals.sessions}" data-fmt="int">${fmtInt(d.totals.sessions)}</span><span class="l">conversations</span></div>
<div class="stat" style="--i:1"><span class="n" data-n="${d.totals.messages}" data-fmt="int">${fmtInt(d.totals.messages)}</span><span class="l">replies</span></div>
<div class="stat" style="--i:2"><span class="n" data-n="${d.totals.activeDays}" data-fmt="int">${fmtInt(d.totals.activeDays)}</span><span class="l">active days</span></div>
</div>
${streakStrip(d.daily, streak ? { from: streak.from, to: streak.to } : null)}
${streak ? `<p class="lede">longest streak: <b>${streak.days} ${plural(streak.days, 'day')}</b> <em>(${esc(shortDate(streak.from))} – ${esc(shortDate(streak.to))})</em></p>` : ''}
</div>`,
    });

    cards.push({
      id: 'rhythm',
      body: `<div class="panel">${kicker('your rhythm')}<h2>You have a witching hour.</h2>
${heatmap(d.rhythm.heat, d.rhythm.peakHour, d.rhythm.peakWeekday)}
<p class="lede">busiest hour: <b>${esc(hourLabel(d.rhythm.peakHour))}</b> · busiest day: <b>${esc(WEEKDAYS[d.rhythm.peakWeekday]!)}s</b>${
        d.rhythm.nightsPastMidnight > 0
          ? ` <em>· past midnight on ${fmtInt(d.rhythm.nightsPastMidnight)} ${plural(d.rhythm.nightsPastMidnight, 'night')}</em>`
          : ''
      }</p>${foot(`local time (${d.tz}) · busiest hour and day are counted separately`)}</div>`,
    });

    if (d.projects.length > 0) {
      const topShare = Math.round((d.projects[0]?.share ?? 0) * 100);
      const byTokens = d.totals.tokens > 0;
      cards.push({
        id: 'projects',
        body: `<div class="panel">${kicker('the obsessions')}<h2>Where the year actually went.</h2>${rankedList(
          d.projects.map((p) => ({
            name: p.name,
            value: byTokens ? p.tokens : p.sessions,
            detail: byTokens
              ? `${fmtInt(p.sessions)} ${plural(p.sessions, 'session')} · ${fmtUSD(p.costUSD)}`
              : `${fmtInt(p.sessions)} ${plural(p.sessions, 'session')}`,
          })),
          byTokens ? 'tok' : 'count',
        )}${topShare >= 25 ? `<p class="lede"><b>${esc(d.projects[0]!.name)}</b> alone ate <b>${topShare}%</b> of everything.</p>` : ''}</div>`,
      });
    }

    if (d.models.length > 0) {
      // The adoption story features the newest model that actually took over —
      // "the week X arrived" beats restating the year-long #1.
      const adopters = d.models.filter((m) => m.firstTopDay && m.share >= 0.1);
      const newest = adopters.sort((a, b) => (a.firstSeen < b.firstSeen ? 1 : -1))[0];
      const takeover =
        newest && newest.firstTopDay === newest.firstSeen
          ? 'your daily #1 the day it landed'
          : newest
            ? `your daily #1 by <b>${esc(shortDate(newest.firstTopDay!))}</b>`
            : '';
      const story = newest
        ? `<p class="lede"><b>${esc(prettyModel(newest.label))}</b> arrived <b>${esc(shortDate(newest.firstSeen))}</b> — ${takeover}. ${newest.id === d.models[0]!.id ? 'It never looked back.' : 'The old guard held on.'}</p>`
        : '';
      // A tool you actually used must never read "0%": floor sub-1% shares to "<1%".
      const sharePct = (share: number): string => {
        const p = Math.round(share * 100);
        return share > 0 && p < 1 ? '<1%' : `${p}%`;
      };
      const toolStrip =
        d.tools.length > 1
          ? `<div class="pills">${d.tools.map((t) => `<span class="pill">${esc(t.label)} ${sharePct(t.share)}</span>`).join('')}</div>`
          : '';
      cards.push({
        id: 'models',
        body: `<div class="panel">${kicker('the cast')}<h2>Every voice in the room.</h2>${rankedList(
          d.models.slice(0, 5).map((m) => ({
            name: prettyModel(m.label),
            value: m.messages,
            detail: `${fmtTokens(m.tokens)} tokens · first seen ${shortDate(m.firstSeen)}`,
          })),
          'count',
        )}${story}${toolStrip}${foot(
          `ranked by replies · bars show reply volume${
            d.modelsTried > d.models.length
              ? ` · ${fmtInt(d.modelsTried)} models auditioned, ${d.models.length} made the cut`
              : ''
          }`,
        )}</div>`,
      });
    }

    if (d.biggestDay) {
      // Show tokens normally; on local-model years (no token meter) show messages
      // so the card is a real day, not a giant "0".
      const bd = d.biggestDay;
      const byTokens = bd.tokens > 0;
      const value = byTokens ? bd.tokens : bd.messages;
      const median = byTokens ? bd.medianTokens : bd.medianMessages;
      const noun = byTokens ? 'tokens' : 'messages';
      const ratio = median > 0 ? value / median : 0;
      cards.push({
        id: 'bigday',
        body: `${echo(shortDate(bd.date))}<div class="panel center">${kicker('the bender')}<h2>Then there was ${esc(formatDate(bd.date))}.</h2>${bigNum(value, byTokens ? 'tok' : 'int')}<p class="lede">${noun} in a single day${
          ratio >= 2 ? ` — <b>${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}×</b> your median day` : ''
        }</p></div>`,
      });
    }

    if (d.longestGap && d.longestGap.days >= 7) {
      cards.push({
        id: 'vanish',
        body: `${echo(`${d.longestGap.days}d`)}<div class="panel center">${kicker('the disappearance')}<h2>And then one day — nothing.</h2>${bigNum(d.longestGap.days, 'int')}<p class="lede">days of total silence, <b>${esc(shortDate(d.longestGap.from))}</b> → <b>${esc(shortDate(d.longestGap.to))}</b> — the agents waited</p>${foot('your longest gap between active days · touching grass, presumably')}</div>`,
      });
    }

    // A sitting under an hour isn't a superlative — drop the line, keep the card.
    const soy = d.sessionOfYear;
    const ls = d.longestSession && d.longestSession.durationMs >= 3_600_000 ? d.longestSession : null;
    if (soy || ls) {
      cards.push({
        id: 'magnum',
        body: `<div class="panel">${kicker('your magnum opus')}${
          soy
            ? `<h2>“${esc(soy.title)}”</h2><p class="lede">${esc(formatDate(soy.date))} · <b>${esc(soy.project)}</b> · ${fmtInt(soy.messageCount)} ${plural(soy.messageCount, 'message')} · ${fmtInt(soy.filesTouched)} ${plural(soy.filesTouched, 'file')}${soy.shipped ? ' · <span class="badge">shipped</span>' : ''}</p>`
            : ''
        }${
          ls
            ? `<div class="substat" style="--i:1"><span class="sn">${esc(fmtDuration(ls.durationMs))}</span><span class="sl">your longest sitting — ${fmtInt(ls.replies)} ${plural(ls.replies, 'reply', 'replies')}, ${esc(formatDate(ls.date))}, ${esc(ls.project)}</span></div>`
            : ''
        }${soy ? foot('ranked by substance: message volume, files edited, and whether something shipped') : ''}</div>`,
      });
    }

    // The loop — the longest stretch the machine ran with nobody home. The
    // sitting above measures endurance WITH you in the chair; this one measures
    // trust. Under ten minutes isn't a story (the JSON still carries it).
    if (d.loops && d.loops.longest.durationMs >= 10 * 60_000) {
      const lp = d.loops;
      const L = lp.longest;
      const dur = fmtDuration(L.durationMs);
      const ratio = lp.medianMs >= 1000 ? L.durationMs / lp.medianMs : null;
      cards.push({
        id: 'loop',
        share: {
          kicker: 'the loop',
          title: 'You hit enter. And walked away.',
          hero: dur,
          lede: `of unsupervised machine — ${fmtInt(L.steps)} model ${plural(L.steps, 'call')} back to back, zero human input`,
          quip: L.prompt ? `last known human words: “${L.prompt}”` : undefined,
          // Stealth Mode drops raw user prompt text from the exported loop poster.
          quipRedacted: L.prompt ? 'last known human words: [REDACTED IN STEALTH MODE]' : undefined,
          rows: [],
        },
        body: `${echo(dur)}<div class="panel center">${kicker('the loop')}<h2>You hit enter. And walked away.</h2><div class="${heroClass(dur, 'word')}"><span class="n">${esc(dur)}</span></div><p class="lede">of unsupervised machine — <b>${fmtInt(L.steps)}</b> model ${plural(L.steps, 'call')} back to back${
          L.tokens > 0 ? `, <b>${fmtTokens(L.tokens)}</b> tokens` : ''
        }, zero human input · from <b>${esc(L.startClock)}</b>, ${esc(formatDate(L.date))}, on <b>${esc(L.project)}</b></p>${
          L.prompt ? `<p class="lede">last known human words: <em>“${esc(L.prompt)}”</em></p>` : ''
        }${
          ratio !== null && ratio >= 3
            ? `<div class="substat" style="--i:1"><span class="sn">${esc(fmtDurationShort(lp.medianMs))}</span><span class="sl">your median loop — this one went ${fmtInt(Math.round(ratio))}× longer, and nobody stopped it</span></div>`
            : ''
        }${foot(`a loop = back-to-back model calls ≤ 30 min apart with no human turn in between · you set ${fmtInt(lp.count)} of them loose this year · Claude Code sessions only`)}</div>`,
      });
    }

    for (const card of d.fun) cards.push(funCard(card, secrets));

    if (d.wordOfYear) {
      const w = d.wordOfYear;
      cards.push({
        id: 'word',
        share: {
          kicker: 'your word of the year',
          hero: w.word,
          lede: `in ${fmtInt(w.count)} of your ${plural(w.count, 'message')} across ${fmtInt(w.sessions)} ${plural(w.sessions, 'session')}`,
          quip: w.runnersUp.length > 0 ? `also in rotation: ${w.runnersUp.join(', ')}` : undefined,
          rows: [],
        },
        body: `${echo(w.word)}<div class="panel center">${kicker('your word of the year')}<div class="big bigword"><span class="n">${esc(w.word)}</span></div><p class="lede">in <b>${fmtInt(w.count)}</b> of your ${plural(w.count, 'message')} across <b>${fmtInt(w.sessions)}</b> ${plural(w.sessions, 'session')}</p>${
          w.runnersUp.length > 0 ? `<p class="lede"><em>also in rotation: ${esc(w.runnersUp.join(', '))}</em></p>` : ''
        }${foot('mined from your own prompts · common words excluded')}</div>`,
      });
    }

    for (const [i, x] of d.extras.entries()) cards.push(extraCard(x, i, secrets));

    if (d.persona) {
      const pa = d.persona;
      cards.push({
        id: 'persona',
        cls: 'persona',
        body: `<div class="panel center">${kicker(`the reveal — this year you were`)}
<div class="big bigword"><span class="n">${esc(pa.name)}</span></div>
<p class="lede tagline">${esc(pa.tagline)}</p>
<div class="axes">${pa.axes
          .map(
            (a, i) =>
              `<div class="axis" style="--i:${i}"><span class="al">${esc(a.label)}</span><span class="av">${esc(a.value)}</span><span class="ax">${esc(a.lean)}</span></div>`,
          )
          .join('')}</div>
${pa.flavor ? `<p class="lede"><em>${esc(pa.flavor)}</em></p>` : ''}
${foot('a description of how you worked this year, not who you are · the next slide turns it into an image')}</div>`,
      });
    }
  }

  // Extras render even on an empty year — an agent-authored roast of a quiet
  // year is still a slide, and --stdout already includes them unconditionally.
  if (empty) for (const [i, x] of d.extras.entries()) cards.push(extraCard(x, i, secrets));

  // The share slide sits after the payoff and before the credits, and adopts
  // the accent its position in the rotation would have given it, so the image
  // matches the slide the reader is looking at while they save it.
  const shareCard = empty ? null : shareCardData(d, cards.length % ACCENTS.length, stealthDefault, secrets);
  // The credits slide is pushed below, so the full deck is one longer than now.
  const fullLength = cards.length + (shareCard ? 1 : 0) + 1;
  const reel = reelIds(d, [...cards.map((c) => c.id), 'share']);
  // Full deck by default so nothing is hidden behind a button; pass `{ full: false }`
  // (or `--reel`) to open on the short reel with a "full cut" expand button.
  const openReel = opts.full === false;
  const useReel = openReel && fullLength - reel.size >= 3;
  if (shareCard) cards.push(shareCardSlide(shareCard, useReel ? fullLength : null));

  const creditRows: [string, string][] = [];
  if (d.models[0]) creditRows.push(['starring', prettyModel(d.models[0].label)]);
  if (d.models[1]) creditRows.push(['the understudy', prettyModel(d.models[1].label)]);
  if (d.content?.topCommands[0]) {
    const tc = d.content.topCommands[0];
    creditRows.push(['featuring', `${tc.name} (${fmtInt(tc.sessions)} ${plural(tc.sessions, 'session')})`]);
  }
  if (d.projects[0]) creditRows.push(['on location', d.projects[0].name]);
  if (d.content?.topFiles[0]) creditRows.push(['set dressing', d.content.topFiles[0].name]);
  // Busiest month, straight from the daily series — the shooting schedule.
  const byMonth = new Map<string, number>();
  for (const day of d.daily) {
    const mo = day.date.slice(0, 7);
    byMonth.set(mo, (byMonth.get(mo) ?? 0) + day.tokens);
  }
  let peakMonth: { mo: string; tokens: number } | null = null;
  for (const [mo, tokens] of byMonth) {
    if (tokens > (peakMonth?.tokens ?? 0)) peakMonth = { mo, tokens };
  }
  if (peakMonth) {
    creditRows.push([
      'principal photography',
      `${MONTHS[Number(peakMonth.mo.slice(5)) - 1]} ${peakMonth.mo.slice(0, 4)} — ${fmtTokens(peakMonth.tokens)} tokens`,
    ]);
  }
  if (d.content?.errors && d.content.errors.totalErrors > 0) {
    const n = d.content.errors.totalErrors;
    creditRows.push(['stunts', `${fmtInt(n)} ${plural(n, 'error')}, all survived`]);
  }
  if (d.content?.abandoned) {
    creditRows.push([
      'in memoriam',
      `${d.content.abandoned.name} — last seen ${shortDate(d.content.abandoned.lastSeen)}`,
    ]);
  }
  creditRows.push(['directed by', 'you']);
  cards.push({
    id: 'credits',
    cls: 'credits',
    body: `<div class="panel center">${kicker('roll credits')}<dl class="creditlist">${creditRows
      .map(([k, v], i) => `<div style="--i:${i}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
      .join(
        '',
      )}</dl><p class="foot">sessions wrapped ${d.year} · generated ${esc(d.generatedAt.slice(0, 10))} · locally, with no telemetry<br /><a href="${SITE_URL}">${SITE_HOST}</a></p></div>`,
  });

  const inReel = (id: string): string => (useReel && reel.has(id) ? ' data-reel' : '');
  const sections = cards
    .map((c, i) => {
      const accent = ACCENTS[i % ACCENTS.length]!;
      const share = c.share
        ? `<div class="slideshare"><button type="button" data-copy="${c.id}">copy image</button><button type="button" data-save="${c.id}">save image</button></div>`
        : '';
      return `<section class="card ${c.cls ?? ''}" id="${c.id}"${inReel(c.id)} style="--a:${accent.c}">${c.body}${share}</section>`;
    })
    .join('\n');

  const slideShares = {
    meta: {
      bg: 'oklch(13% 0.01 280)',
      ink: 'oklch(97% 0 0)',
      ink2: 'oklch(72% 0 0)',
      year: String(d.year),
      cta: WRAPPED_CMD,
      host: SITE_HOST,
      stealthStart: stealthDefault,
      file: `sessions-wrapped-${d.year}`,
    },
    slides: Object.fromEntries(cards.filter((c) => c.share).map((c) => [c.id, c.share!])),
  };

  const bars = cards
    .map((c) => `<button type="button" data-for="${c.id}"${inReel(c.id)} aria-label="${esc(c.id)}"></button>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>sessions wrapped ${d.year}</title>
<style>${CSS}</style></head>
<body${useReel ? ' class="reel"' : ''}>
<main>
${sections}
</main>
<nav class="bars" aria-label="slides">${bars}</nav>
<div class="tip" id="tip"></div>
<script type="application/json" id="slide-shares">${jsonForScript(slideShares)}</script>
<script>${JS}</script>
</body></html>`;
}

const CSS = `
:root{--bg:oklch(13% 0.01 280);--panel:oklch(17% 0.012 280);--ink:oklch(97% 0 0);--muted:oklch(72% 0 0);--faint:oklch(45% 0 0);--track:oklch(24% 0.01 280);--mono:ui-monospace,SFMono-Regular,Menlo,monospace;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;}
*{box-sizing:border-box}
html{background:var(--bg);scroll-snap-type:y mandatory;}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:16px;line-height:1.5;}
main{width:100%;}
.card{position:relative;min-height:100svh;display:flex;align-items:center;justify-content:center;scroll-snap-align:start;overflow:hidden;padding:48px 24px;background:radial-gradient(120% 90% at 50% 110%,color-mix(in oklch,var(--a) 14%,transparent),transparent 60%),var(--bg);}
.panel{position:relative;z-index:1;max-width:680px;width:100%;}
.panel.center{text-align:center;}
.echo{position:absolute;inset:auto -4% -6% auto;z-index:0;font-weight:900;font-size:clamp(8rem,34vw,26rem);line-height:.8;letter-spacing:-.04em;color:transparent;-webkit-text-stroke:1.5px color-mix(in oklch,var(--a) 38%,transparent);transform:rotate(-6deg);user-select:none;pointer-events:none;white-space:nowrap;}
.kicker{font-family:var(--mono);font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.14em;color:var(--a);margin:0 0 14px;}
h1{font-size:clamp(3rem,9vw,5.6rem);font-weight:900;line-height:.95;letter-spacing:-.03em;text-transform:uppercase;margin:12px 0;}
h1 .yr{color:var(--a);text-shadow:0 0 70px color-mix(in oklch,var(--a) 45%,transparent);}
h1 span{display:block;}
h2{font-size:clamp(1.5rem,4vw,2.2rem);font-weight:800;letter-spacing:-.01em;line-height:1.15;margin:0 0 18px;text-wrap:balance;}
.big{margin:10px 0 14px;}
.big .n{font-size:clamp(4rem,14vw,9.5rem);font-weight:900;letter-spacing:-.04em;line-height:1;color:var(--a);text-shadow:0 0 70px color-mix(in oklch,var(--a) 40%,transparent);}
.big.bigword .n{font-size:clamp(2.4rem,9vw,5.5rem);letter-spacing:-.02em;text-wrap:balance;overflow-wrap:break-word;}
.big.midword .n{font-size:clamp(1.8rem,6vw,3.4rem);letter-spacing:-.015em;line-height:1.15;text-wrap:balance;overflow-wrap:break-word;}
.big.punchline .n{font-size:clamp(1.35rem,4.5vw,2.1rem);font-weight:800;letter-spacing:-.01em;line-height:1.3;text-wrap:balance;overflow-wrap:break-word;}
.lede{font-size:clamp(1.05rem,2.2vw,1.3rem);color:var(--ink);margin:10px 0 0;text-wrap:balance;}
.lede em,.sl em{color:var(--muted);font-style:normal;}
.lede b{color:var(--a);font-weight:800;}
.foot{font-family:var(--mono);font-size:11px;color:var(--faint);margin:26px 0 0;line-height:1.6;}
/* The deck had no link styles because it had no links. The credits card now
   carries one, and a default blue underline on this ground would be the only
   thing on the page that did not belong to it. */
.foot a{color:var(--a);text-decoration:none;border-bottom:1px solid color-mix(in oklch,var(--a) 40%,transparent);}
.foot a:hover{border-bottom-color:currentColor;}
.brand{font-family:var(--mono);font-weight:700;font-size:14px;color:var(--a);margin:0;}
.hint{font-family:var(--mono);font-size:12px;color:var(--muted);margin-top:34px;}
.chev{display:inline-block;margin-left:6px;animation:bob 1.6s ease-in-out infinite;}
@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(5px)}}
.statrow{display:flex;gap:36px;flex-wrap:wrap;margin:18px 0 22px;}
.stat{display:flex;flex-direction:column;}
.stat .n{font-size:clamp(2.2rem,6vw,3.6rem);font-weight:900;letter-spacing:-.03em;line-height:1.05;color:var(--a);}
.stat .l{font-family:var(--mono);font-size:11.5px;color:var(--muted);margin-top:4px;}
.substat{display:flex;align-items:baseline;gap:14px;margin:20px 0 0;text-align:left;}
.panel.center .substat{justify-content:center;}
.substat .sn{font-size:clamp(1.5rem,4vw,2.3rem);font-weight:900;letter-spacing:-.02em;color:var(--a);white-space:nowrap;}
.substat .sl{font-size:.98rem;color:var(--ink);max-width:44ch;}
.badge{display:inline-block;font-family:var(--mono);font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--bg);background:var(--a);border-radius:3px;padding:2px 7px;vertical-align:2px;}
.pills{display:flex;gap:8px;flex-wrap:wrap;margin-top:18px;}
.pill{font-family:var(--mono);font-size:11.5px;font-weight:600;color:var(--ink);border:1px solid var(--track);border-radius:999px;padding:4px 11px;}
.rank{list-style:none;margin:6px 0 14px;padding:0;display:flex;flex-direction:column;gap:12px;}
.rank li{display:grid;grid-template-columns:1.6em minmax(7em,14em) 1fr auto;gap:12px;align-items:center;}
.rank .pos{font-weight:900;font-size:1.15rem;color:var(--a);text-align:right;}
.rank .rname{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rank .rtrack{height:12px;background:var(--track);border-radius:0 3px 3px 0;overflow:hidden;}
.rank .rfill{display:block;height:100%;background:var(--a);border-radius:0 3px 3px 0;transform-origin:left;}
.rank .rval{font-family:var(--mono);font-size:12px;color:var(--muted);}
.scrollx{overflow-x:auto;margin:8px 0 14px;padding-bottom:4px;}
.hm{display:grid;grid-template-columns:1.2em repeat(24,minmax(14px,1fr));gap:3px;min-width:520px;}
.hm-lbl,.hm-hr{font-family:var(--mono);font-size:9.5px;color:var(--faint);display:flex;align-items:center;}
.hm-hr{justify-content:flex-start;}
.hm-cell{aspect-ratio:1;border-radius:2px;background:color-mix(in oklch,var(--a) var(--p),oklch(20% 0.01 280));}
.hm-cell.pk-row,.hm-cell.pk-col{box-shadow:inset 0 0 0 1px color-mix(in oklch,var(--ink) 30%,transparent);}
.hm-cell.peak{outline:2px solid var(--ink);outline-offset:-1px;}
.hm-lbl.on,.hm-hr.on{color:var(--a);font-weight:700;}
.cal{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,10px);gap:3px;width:max-content;}
.cal-cell{width:10px;height:10px;border-radius:2px;background:color-mix(in oklch,var(--a) var(--p),oklch(20% 0.01 280));}
.cal-cell.streak{outline:1.5px solid var(--ink);outline-offset:-1px;}
.axes{display:flex;flex-direction:column;gap:10px;margin:26px auto 0;max-width:430px;}
.axis{display:grid;grid-template-columns:5.5em 1fr auto;gap:12px;align-items:baseline;border-top:1px solid var(--track);padding-top:10px;text-align:left;}
.axis .al{font-family:var(--mono);font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);}
.axis .av{font-weight:700;}
.axis .ax{font-family:var(--mono);font-size:11.5px;font-weight:700;color:var(--a);}
.tagline{margin-top:2px;}
.card.persona{background:radial-gradient(130% 100% at 20% 0%,color-mix(in oklch,var(--a) 22%,transparent),transparent 55%),radial-gradient(130% 100% at 90% 100%,color-mix(in oklch,oklch(70% 0.24 350) 18%,transparent),transparent 55%),var(--bg);}
.creditlist{margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:14px;}
.creditlist div{display:flex;flex-direction:column;gap:2px;}
.creditlist dt{font-family:var(--mono);font-size:11px;text-transform:uppercase;letter-spacing:.14em;color:var(--muted);}
.creditlist dd{margin:0;font-size:clamp(1.2rem,3vw,1.7rem);font-weight:800;letter-spacing:-.01em;}
/* --- share card ---------------------------------------------------------- */
.card.sharecard .panel{max-width:820px;}
#wcard{display:block;margin:14px auto 0;max-width:100%;max-height:58svh;width:auto;height:auto;border-radius:12px;border:1px solid var(--track);}
.actions{display:flex;align-items:center;justify-content:center;gap:9px;margin-top:18px;flex-wrap:wrap;}
.actions button{font-family:var(--mono);font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:9px 14px;border-radius:8px;cursor:pointer;background:transparent;color:var(--muted);border:1px solid var(--track);}
.actions button:hover{color:var(--a);border-color:var(--a);}
.actions button.primary{background:var(--a);color:var(--bg);border-color:var(--a);}
.actions button.primary:hover{filter:brightness(1.08);color:var(--bg);}
.actions button.on{background:var(--track);color:var(--ink);border-color:var(--a);}
.actions button:focus-visible{outline:2px solid var(--a);outline-offset:2px;}
.seg{display:inline-flex;border:1px solid var(--track);border-radius:8px;overflow:hidden;}
.seg button{border:0;border-radius:0;padding:9px 12px;}
.seg button+button{border-left:1px solid var(--track);}
.seg button.on{background:var(--track);color:var(--ink);}
.swatches{display:inline-flex;gap:7px;align-items:center;}
.actions .swatches .sw{width:22px;height:22px;padding:0;border-radius:50%;background:var(--c);border:2px solid transparent;box-shadow:inset 0 0 0 1px oklch(100% 0 0 / .12);transition:transform .15s;}
.actions .swatches .sw:hover{transform:scale(1.16);border-color:transparent;}
.actions .swatches .sw.on{border-color:var(--ink);transform:scale(1.16);}
#wc-flash{font-family:var(--mono);font-size:11px;color:var(--muted);}
/* Per-slide share: quiet, bottom-centre, out of the panel's reveal choreography. */
.slideshare{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);z-index:2;display:flex;gap:8px;}
.slideshare button{font-family:var(--mono);font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:7px 12px;border-radius:8px;cursor:pointer;background:color-mix(in oklch,var(--bg) 70%,transparent);color:var(--muted);border:1px solid var(--track);}
.slideshare button:hover{color:var(--a);border-color:var(--a);}
.slideshare button:focus-visible{outline:2px solid var(--a);outline-offset:2px;}
/* Stories-style progress: one segment per slide, filled up to the current one. */
.bars{position:fixed;top:0;left:0;right:0;display:flex;gap:4px;padding:6px 14px 0;z-index:5;background:linear-gradient(var(--bg),transparent);}
.bars button{flex:1;height:14px;border:0;padding:0;background:none;cursor:pointer;}
.bars button::before{content:'';display:block;height:3px;border-radius:2px;background:oklch(100% 0 0 / .18);transition:background .2s;}
.bars button.past::before,.bars button.on::before{background:var(--ink);}
.bars button:focus-visible{outline:2px solid var(--ink);outline-offset:2px;}
body.reel .card:not([data-reel]),body.reel .bars button:not([data-reel]){display:none;}
.tip{position:fixed;pointer-events:none;background:var(--ink);color:var(--bg);font-family:var(--mono);font-size:11px;padding:4px 7px;border-radius:4px;opacity:0;transform:translate(-50%,-130%);white-space:nowrap;z-index:10;}
.card .panel>*,.card .echo{opacity:0;transform:translateY(18px);transition:opacity .7s ease-out,transform .7s ease-out;}
.card .echo{transform:rotate(-6deg) translateY(24px);transition-duration:1.1s;}
.card.live .panel>*,.card.live .echo{opacity:1;transform:translateY(0);}
.card.live .echo{transform:rotate(-6deg);}
.card.live .panel>*:nth-child(2){transition-delay:.08s}
.card.live .panel>*:nth-child(3){transition-delay:.16s}
.card.live .panel>*:nth-child(4){transition-delay:.26s}
.card.live .panel>*:nth-child(5){transition-delay:.36s}
.card.live .panel>*:nth-child(6){transition-delay:.46s}
.card.live .panel>*:nth-child(n+7){transition-delay:.56s}
.card.live .rank li,.card.live .substat,.card.live .axis,.card.live .creditlist div{opacity:0;transform:translateY(14px);animation:rise .6s ease-out forwards;animation-delay:calc(.3s + var(--i,0)*.18s);}
@keyframes rise{to{opacity:1;transform:translateY(0)}}
@media (max-width:640px){.rank li{grid-template-columns:1.4em 1fr auto;}.rank .rtrack{display:none;}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;}.card .panel>*,.card .echo,.card.live .rank li,.card.live .substat,.card.live .axis,.card.live .creditlist div{opacity:1!important;transform:none!important;}}
`;

// Count-up + card reveal + tooltip + stories nav. textContent only — never innerHTML.
const JS = `(function(){
var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function fmt(n,kind){if(kind==='usd')return '$'+Math.round(n).toLocaleString('en-US');if(kind==='tok'){if(n>=1e9)return (n/1e9).toFixed(2)+'B';if(n>=1e6)return (n/1e6).toFixed(1)+'M';if(n>=1e3)return (n/1e3).toFixed(1)+'K';return String(Math.round(n));}return Math.round(n).toLocaleString('en-US');}
function countUp(el){var n=Number(el.getAttribute('data-n'));var kind=el.getAttribute('data-fmt');if(!isFinite(n)||!kind)return;if(reduce){el.textContent=fmt(n,kind);return;}var t0=null;function step(t){if(t0===null)t0=t;var p=Math.min(1,(t-t0)/1200);var e=1-Math.pow(1-p,3);el.textContent=fmt(n*e,kind);if(p<1)requestAnimationFrame(step);}requestAnimationFrame(step);}
var seen=new WeakSet();
var obs=new IntersectionObserver(function(entries){entries.forEach(function(en){if(!en.isIntersecting)return;var card=en.target;card.classList.add('live');dotFor(card.id);if(!seen.has(card)){seen.add(card);card.querySelectorAll('[data-n]').forEach(countUp);}});},{threshold:0.45});
document.querySelectorAll('.card').forEach(function(c){obs.observe(c);});
// Stories navigation over whichever slides are showing (the reel or the full cut).
var bars=document.querySelectorAll('.bars button'),cur='cover';
function deck(){return [].slice.call(document.querySelectorAll(document.body.classList.contains('reel')?'.card[data-reel]':'.card'));}
function show(el){if(el)el.scrollIntoView({behavior:reduce?'auto':'smooth'});}
function dotFor(id){cur=id;var ids=deck().map(function(c){return c.id;}),at=ids.indexOf(id);
bars.forEach(function(b){var i=ids.indexOf(b.getAttribute('data-for'));b.classList.toggle('on',i===at);b.classList.toggle('past',i>=0&&i<at);});}
function go(step){var d=deck(),i=d.map(function(c){return c.id;}).indexOf(cur);show(d[Math.max(0,Math.min(d.length-1,i+step))]);}
bars.forEach(function(b){b.addEventListener('click',function(){show(document.getElementById(b.getAttribute('data-for')));});});
document.addEventListener('keydown',function(e){if(e.metaKey||e.ctrlKey||e.altKey)return;
var t=e.target&&e.target.closest?e.target.closest('button,a,input'):null;
var k=e.key,next=k==='ArrowRight'||k==='ArrowDown'||k==='PageDown'||(k===' '&&!t),prev=k==='ArrowLeft'||k==='ArrowUp'||k==='PageUp';
if(next||prev){e.preventDefault();go(next?1:-1);}});
// Tap the right of a slide for the next one, the left edge for the previous —
// except on anything that does something itself.
document.querySelector('main').addEventListener('click',function(e){
if(e.target.closest('button,a,canvas,.scrollx,.rank,.actions'))return;
if(window.getSelection&&String(window.getSelection())!=='')return;
go(e.clientX<window.innerWidth*0.3?-1:1);});
var fc=document.getElementById('fullcut');
if(fc)fc.addEventListener('click',function(){var hidden=document.querySelector('.card:not([data-reel])');
document.body.classList.remove('reel');var row=fc.parentNode;row.parentNode.removeChild(row);dotFor(cur);show(hidden);});
var tip=document.getElementById('tip');
document.addEventListener('mousemove',function(e){var el=e.target&&e.target.closest?e.target.closest('[data-tip]'):null;if(!el){tip.style.opacity='0';return;}tip.textContent=el.getAttribute('data-tip');tip.style.opacity='1';tip.style.left=e.clientX+'px';tip.style.top=e.clientY+'px';});

// Canvas text & tactile paper helpers, shared by the share card and per-slide images.
function sans(wt,sz){return wt+' '+sz+'px -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif';}
function serif(wt,sz){return wt+' '+sz+'px Georgia,"Iowan Old Style","Palatino Linotype",Charter,serif';}
function mono(wt,sz){return wt+' '+sz+'px ui-monospace,SFMono-Regular,Menlo,monospace';}
function mkFont(fam,wt,sz){return fam==='serif'?serif(wt,sz):fam==='mono'?mono(wt,sz):sans(wt,sz);}
function wrap(c,s,maxW){var w=String(s).split(' '),out=[],cur='';
function pushWord(word){if(c.measureText(word).width<=maxW){out.push(word);return;}
var chunk='';for(var k=0;k<word.length;k++){var nx=chunk+word[k];
if(chunk&&c.measureText(nx).width>maxW){out.push(chunk);chunk=word[k];}else chunk=nx;}
if(chunk)out.push(chunk);}
for(var i=0;i<w.length;i++){var t=cur?cur+' '+w[i]:w[i];
if(cur&&c.measureText(t).width>maxW){out.push(cur);cur='';if(c.measureText(w[i]).width>maxW)pushWord(w[i]);else cur=w[i];}
else if(!cur&&c.measureText(w[i]).width>maxW){pushWord(w[i]);}else cur=t;}
if(cur)out.push(cur);return out;}
function fit(c,s,maxW,size,wt,min,lines,fam){var f=fam===true?'mono':fam||'sans';c.font=mkFont(f,wt,size);
function tooBig(){var ls=wrap(c,s,maxW);if(ls.length>lines)return true;
for(var i=0;i<ls.length;i++)if(c.measureText(ls[i]).width>maxW)return true;return false;}
while(size>min&&tooBig()){size-=2;c.font=mkFont(f,wt,size);}return size;}
function fitLine(c,s,maxW,size,wt,min,fam){var f=fam===true?'mono':fam||'sans';c.font=mkFont(f,wt,size);
while(size>min&&c.measureText(s).width>maxW){size-=1;c.font=mkFont(f,wt,size);}return size;}
function rrect(c,x,y,w,h,r){c.beginPath();if(c.roundRect)c.roundRect(x,y,w,h,r);
else{c.moveTo(x,y);c.lineTo(x+w,y);c.lineTo(x+w,y+h);c.lineTo(x,y+h);c.closePath();}}
function dashed(c,x1,y1,x2,y2,d,g){var dx=x2-x1,dy=y2-y1,L=Math.sqrt(dx*dx+dy*dy);if(L<=0)return;
var ux=dx/L,uy=dy/L,p=0;c.beginPath();while(p<L){var e=Math.min(L,p+d);
c.moveTo(x1+ux*p,y1+uy*p);c.lineTo(x1+ux*e,y1+uy*e);p+=d+g;}c.stroke();}
function tornNoise(i,seed){var x=Math.sin(i*12.9898+seed*78.233)*43758.5453;return x-Math.floor(x);}
function drawPaperBg(c,W,H){c.fillStyle='#f4f1ea';c.fillRect(0,0,W,H);
// Subtle warm cotton cardstock grain
c.fillStyle='rgba(80,68,52,0.032)';
for(var i=0;i<160;i++){var gx=tornNoise(i,1)*W,gy=tornNoise(i,2)*H;c.fillRect(gx,gy,2,2);}}
function drawTornTop(c,W,yL,yR,color,seed){c.fillStyle=color;c.beginPath();c.moveTo(0,0);c.lineTo(W,0);
var steps=96;for(var i=steps;i>=0;i--){var t=i/steps,x=t*W,base=yL+(yR-yL)*t;
var jag=(tornNoise(i,seed)-0.5)*14+Math.sin(t*13+seed)*5;c.lineTo(x,Math.max(0,base+jag));}
c.closePath();c.fill();}
function drawTornBottom(c,W,H,bandH,color,seed){c.fillStyle=color;c.beginPath();c.moveTo(0,H);c.lineTo(W,H);
var steps=96;for(var i=steps;i>=0;i--){var t=i/steps,x=t*W;
var jag=(tornNoise(i,seed)-0.5)*13+Math.sin(t*11+seed)*5;c.lineTo(x,H-bandH+jag);}
c.closePath();c.fill();}
function setLift(c,on){try{if(on){c.shadowColor='rgba(18,16,12,0.14)';c.shadowBlur=18;c.shadowOffsetX=0;c.shadowOffsetY=6;}
else{c.shadowColor='rgba(0,0,0,0)';c.shadowBlur=0;c.shadowOffsetX=0;c.shadowOffsetY=0;}}catch(e){}}
// Die-cut tactile paper stickers (wavy ticket, postage stamp, octagon, notched coupon, scallop)
function drawWavyTicket(c,x,y,w,h,amp,waves,fill){c.save();setLift(c,true);c.fillStyle=fill;c.beginPath();
var r=14,n=waves*10;c.moveTo(x+r,y);
for(var i=0;i<=n;i++){var t=i/n;c.lineTo(x+r+(w-2*r)*t,y-Math.sin(t*waves*Math.PI*2)*amp);}
c.quadraticCurveTo(x+w,y,x+w,y+r);c.lineTo(x+w,y+h-r);c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
for(var j=n;j>=0;j--){var t2=j/n;c.lineTo(x+r+(w-2*r)*t2,y+h+Math.sin(t2*waves*Math.PI*2)*amp);}
c.quadraticCurveTo(x,y+h,x,y+h-r);c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);
c.closePath();c.fill();c.restore();}
function drawPostageStamp(c,x,y,w,h,notch,fill){c.save();setLift(c,true);c.fillStyle=fill;
var step=notch*2.7,nx=Math.max(4,Math.round(w/step)),ny=Math.max(4,Math.round(h/step));
var dx=w/nx,dy=h/ny;c.beginPath();c.moveTo(x,y);
for(var i=0;i<nx;i++){c.lineTo(x+i*dx+dx*0.28,y);c.quadraticCurveTo(x+i*dx+dx*0.5,y+notch*1.15,x+i*dx+dx*0.72,y);c.lineTo(x+(i+1)*dx,y);}
for(var j=0;j<ny;j++){c.lineTo(x+w,y+j*dy+dy*0.28);c.quadraticCurveTo(x+w-notch*1.15,y+j*dy+dy*0.5,x+w,y+j*dy+dy*0.72);c.lineTo(x+w,y+(j+1)*dy);}
for(var k=nx-1;k>=0;k--){c.lineTo(x+(k+1)*dx-dx*0.28,y+h);c.quadraticCurveTo(x+k*dx+dx*0.5,y+h-notch*1.15,x+k*dx+dx*0.28,y+h);c.lineTo(x+k*dx,y+h);}
for(var m=ny-1;m>=0;m--){c.lineTo(x,y+(m+1)*dy-dy*0.28);c.quadraticCurveTo(x+notch*1.15,y+m*dy+dy*0.5,x,y+m*dy+dy*0.28);c.lineTo(x,y+m*dy);}
c.closePath();c.fill();c.restore();}
function drawOctagon(c,x,y,w,h,cut,fill){c.save();setLift(c,true);c.fillStyle=fill;c.beginPath();
c.moveTo(x+cut,y);c.lineTo(x+w-cut,y);c.lineTo(x+w,y+cut);c.lineTo(x+w,y+h-cut);
c.lineTo(x+w-cut,y+h);c.lineTo(x+cut,y+h);c.lineTo(x,y+h-cut);c.lineTo(x,y+cut);
c.closePath();c.fill();c.restore();}
function drawNotchedTicket(c,x,y,w,h,nr,fill){c.save();setLift(c,true);c.fillStyle=fill;var r=20;c.beginPath();
c.moveTo(x+r,y);
var pts=[0.26,0.52,0.78];
for(var i=0;i<pts.length;i++){var cx=x+w*pts[i];c.lineTo(cx-nr,y);c.quadraticCurveTo(cx,y+nr*1.15,cx+nr,y);}
c.lineTo(x+w-r,y);c.quadraticCurveTo(x+w,y,x+w,y+r);c.lineTo(x+w,y+h-r);c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
for(var j=pts.length-1;j>=0;j--){var cx2=x+w*pts[j];c.lineTo(cx2+nr,y+h);c.quadraticCurveTo(cx2,y+h-nr*1.15,cx2-nr,y+h);}
c.lineTo(x+r,y+h);c.quadraticCurveTo(x,y+h,x,y+h-r);c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);
c.closePath();c.fill();c.restore();}
function drawScallopStamp(c,x,y,w,h,r,fill){c.save();setLift(c,true);c.fillStyle=fill;
var nx=Math.max(4,Math.round(w/(r*2.2))),ny=Math.max(4,Math.round(h/(r*2.2)));
var dx=w/nx,dy=h/ny;c.beginPath();c.moveTo(x,y);
for(var i=0;i<nx;i++)c.quadraticCurveTo(x+i*dx+dx*0.5,y-r*0.95,x+(i+1)*dx,y);
for(var j=0;j<ny;j++)c.quadraticCurveTo(x+w+r*0.95,y+j*dy+dy*0.5,x+w,y+(j+1)*dy);
for(var k=nx-1;k>=0;k--)c.quadraticCurveTo(x+k*dx+dx*0.5,y+h+r*0.95,x+k*dx,y+h);
for(var m=ny-1;m>=0;m--)c.quadraticCurveTo(x-r*0.95,y+m*dy+dy*0.5,x,y+m*dy);
c.closePath();c.fill();c.restore();}
function drawRoundedSticker(c,x,y,w,h,r,fill){c.save();setLift(c,true);c.fillStyle=fill;rrect(c,x,y,w,h,r);c.fill();c.restore();}
// Vector sticker icons (trophy, ribbon rosette, comic quote mark, geometric brand emblem)
function drawTrophy(c,cx,cy,S){c.save();c.translate(cx,cy);c.rotate(-0.08);
c.strokeStyle='#b45309';c.lineWidth=4*S;
c.beginPath();c.arc(-22*S,-12*S,11*S,Math.PI*0.5,Math.PI*1.5);c.stroke();
c.beginPath();c.arc(22*S,-12*S,11*S,-Math.PI*0.5,Math.PI*0.5);c.stroke();
c.fillStyle='#f59e0b';c.beginPath();c.moveTo(-22*S,-28*S);c.lineTo(22*S,-28*S);
c.quadraticCurveTo(20*S,4*S,0,10*S);c.quadraticCurveTo(-20*S,4*S,-22*S,-28*S);c.closePath();c.fill();
c.strokeStyle='#92400e';c.lineWidth=2.5*S;c.stroke();
c.fillStyle='#fde68a';c.fillRect(-13*S,-22*S,6*S,18*S);
c.fillStyle='#d97706';c.fillRect(-5*S,9*S,10*S,14*S);
c.fillStyle='#1f2430';rrect(c,-18*S,22*S,36*S,12*S,3*S);c.fill();
c.fillStyle='#fbbf24';c.fillRect(-10*S,26*S,20*S,4*S);c.restore();}
function drawRosette(c,cx,cy,S){c.save();c.translate(cx,cy);c.rotate(0.06);
c.fillStyle='#f6e6b4';c.beginPath();c.arc(0,0,34*S,0,Math.PI*2);c.fill();
c.fillStyle='#18191f';c.beginPath();c.moveTo(-12*S,16*S);c.lineTo(-18*S,40*S);c.lineTo(-8*S,34*S);c.lineTo(-2*S,42*S);c.lineTo(0,18*S);c.closePath();c.fill();
c.beginPath();c.moveTo(12*S,16*S);c.lineTo(18*S,40*S);c.lineTo(8*S,34*S);c.lineTo(2*S,42*S);c.lineTo(0,18*S);c.closePath();c.fill();
c.strokeStyle='#18191f';c.fillStyle='#f8bc32';c.lineWidth=2.8*S;c.beginPath();
for(var i=0;i<24;i++){var a=(i/24)*Math.PI*2,rad=(i%2===0?24:19)*S;var px=Math.cos(a)*rad,py=Math.sin(a)*rad;if(i===0)c.moveTo(px,py);else c.lineTo(px,py);}
c.closePath();c.fill();c.stroke();
c.fillStyle='#f6e6b4';c.beginPath();c.arc(0,0,12*S,0,Math.PI*2);c.fill();c.stroke();
c.fillStyle='#18191f';c.beginPath();
for(var j=0;j<10;j++){var a2=(j/10)*Math.PI*2-Math.PI/2,r2=(j%2===0?8:3.6)*S;var sx=Math.cos(a2)*r2,sy=Math.sin(a2)*r2;if(j===0)c.moveTo(sx,sy);else c.lineTo(sx,sy);}
c.closePath();c.fill();c.restore();}
function drawQuoteBadge(c,cx,cy,S,halo){c.save();c.translate(cx,cy);
c.fillStyle=halo;c.beginPath();c.arc(0,0,32*S,0,Math.PI*2);c.fill();
c.strokeStyle='#18191f';c.fillStyle='#18191f';c.lineWidth=4.5*S;
for(var q=-1;q<=1;q+=2){var ox=q*12*S;c.beginPath();c.arc(ox,7*S,7.5*S,0,Math.PI*2);c.fill();
c.beginPath();c.moveTo(ox-6*S,5*S);c.quadraticCurveTo(ox-7*S,-11*S,ox+5*S,-15*S);c.stroke();}
c.restore();}
function drawBrandMark(c,cx,cy,R,color){c.save();c.strokeStyle=color;c.lineWidth=Math.max(3,R*0.2);
c.beginPath();c.arc(cx,cy,R,0.3,Math.PI*1.92);c.stroke();
c.beginPath();c.arc(cx,cy,R*0.58,Math.PI*0.7,Math.PI*2.35);c.stroke();
c.fillStyle=color;c.beginPath();c.arc(cx,cy,R*0.22,0,Math.PI*2);c.fill();c.restore();}
function drawTape(c,rightEdge,y,txt,bg,ink,angle,maxW,S){
var sz=fitLine(c,txt,maxW-36*S,Math.round(28*S),700,Math.round(14*S),'mono');
c.font=mono(700,sz);var tw=c.measureText(txt).width+36*S,th=Math.round(sz*2.05);
var tx=Math.max(24*S,rightEdge-tw);
c.save();c.translate(tx,y);c.rotate(angle);
c.fillStyle=bg;c.fillRect(0,0,tw,th);
c.fillStyle=ink;c.font=mono(700,sz);c.fillText(txt,18*S,th*0.68);
c.restore();return th;}
function drawPaperFooter(c,W,H,bandH,bandColor,cmd,host,year,S,seed){
drawTornBottom(c,W,H,bandH,bandColor,seed);
var pad=Math.round((W>H?48:58)*S),topY=H-bandH;
var markR=Math.round((W>H?18:22)*S),brandY=topY+bandH*0.52;
drawBrandMark(c,pad+markR,brandY-markR*0.28,markR,'#17181d');
var wSz=Math.round((W>H?38:46)*S);c.font=sans(900,wSz);c.fillStyle='#17181d';
c.fillText('sessions',pad+markR*2+12*S,brandY+wSz*0.18);
var rt='SESSIONS WRAPPED '+year,rSz=fitLine(c,rt,(W-pad*2)*0.48,Math.round((W>H?28:34)*S),900,Math.round(16*S),'mono');
c.font=mono(900,rSz);c.fillStyle='#17181d';c.fillText(rt,W-pad-c.measureText(rt).width,brandY+rSz*0.15);
// Bottom subtle command + site host line inside the torn band
var subY=H-Math.round((W>H?16:22)*S);
var hSz=Math.round((W>H?17:20)*S);c.font=mono(700,hSz);var hw=host?c.measureText(host).width:0;
var cSz=fitLine(c,cmd,W-pad*2-(hw?hw+24*S:0),Math.round((W>H?18:22)*S),700,Math.round(12*S),'mono');
c.font=mono(700,cSz);c.fillStyle='rgba(23,24,29,0.78)';c.fillText(cmd,pad,subY);
if(host&&pad+c.measureText(cmd).width+16*S<=W-pad-hw){
c.font=mono(700,hSz);c.fillStyle='rgba(23,24,29,0.68)';c.fillText(host,W-pad-hw,subY);}}

// Shared stealth state: toggling Stealth Mode on the share bar also applies to
// every per-slide PNG export so private repo names never leak by accident.
var STEALTH=true;

// --- share card (5 styles + 4 aspects + Stealth + Roast cycling) ---------
var WCD=null,wcEl=document.getElementById('wcard');
try{var wj=document.getElementById('wcard-data');if(wj)WCD=JSON.parse(wj.textContent);}catch(e){}
if(WCD&&wcEl){(function(){
STEALTH=WCD.stealthStart!==false;
var eqIdx=WCD.eqStart||0,accIdx=WCD.accentStart||0,roastIdx=0,aspect='feed',style=WCD.styleStart||'collage',useRoast=!!(WCD.roasts&&WCD.roasts.length);
function PAL(){return WCD.palettes[accIdx];}
function curRoast(){if(!useRoast||!WCD.roasts||!WCD.roasts.length)return null;
var r=WCD.roasts[roastIdx%WCD.roasts.length];
return {title:STEALTH&&r.titleRedacted?r.titleRedacted:r.title,
line:STEALTH&&r.lineRedacted?r.lineRedacted:r.line,
subline:STEALTH&&r.sublineRedacted?r.sublineRedacted:r.subline,
stamp:r.stamp};}
var DIMS={feed:{w:1080,h:1350},x:{w:1600,h:900},wide:{w:1200,h:628},story:{w:1080,h:1920}};
var RED='oklch(72% 0.22 25)',CRIMSON='#b91c2c',INK='#18191f';

function roastPair(fallbackLine,fallbackSub){var r=curRoast();
if(r)return {title:r.title,line:r.line,sub:r.subline||'',stamp:r.stamp,isAi:true};
return {title:'',line:fallbackLine,sub:fallbackSub||'',stamp:'COUNTED LOCALLY · '+WCD.footer[0],isAi:false};}
function joinBeat(a,b){if(!b)return a;return /[.!?]$/.test(a)?a+' '+b:a+'. '+b;}

function drawFooter(c,W,H,pad,P,isWide,S,isPaper,prefix){
var fy=H-pad,txt=(prefix||'')+WCD.footer[1],host=WCD.host||'';
var hSz=Math.round((isWide?22:26)*S);c.font=mono(700,hSz);var hw=host?c.measureText(host).width:0;
var maxW=W-pad*2-(hw?hw+24*S:0);
var sz=fitLine(c,txt,maxW,Math.round((isWide?28:32)*S),800,Math.round(16*S),'mono');
c.font=mono(800,sz);c.fillStyle=isPaper?P.dark:P.c;c.fillText(txt,pad,fy);
if(host&&pad+c.measureText(txt).width+16*S<=W-pad-hw){
c.font=mono(700,hSz);c.fillStyle=isPaper?'#575b6d':WCD.ink2;c.fillText(host,W-pad-hw,fy);}}

function drawPartnerAvatar(c,cx,cy,R,P,monoTxt){
c.save();setLift(c,true);
c.fillStyle='#191d2b';c.beginPath();c.arc(cx,cy,R,0,Math.PI*2);c.fill();
setLift(c,false);
// Vibrant inner rings + 24h polar coding silhouette
c.strokeStyle=P.blue;c.lineWidth=4;c.beginPath();c.arc(cx,cy,R*0.92,0,Math.PI*2);c.stroke();
var hrs=WCD.hours&&WCD.hours.length===24?WCD.hours:null;
if(hrs){c.fillStyle='rgba(77,148,232,0.34)';c.strokeStyle='#93c5fd';c.lineWidth=3;c.beginPath();
for(var h=0;h<24;h++){var ang=(h/24)*Math.PI*2-Math.PI/2,rad=R*(0.30+hrs[h]*0.58);
var px=cx+Math.cos(ang)*rad,py=cy+Math.sin(ang)*rad;if(h===0)c.moveTo(px,py);else c.lineTo(px,py);}
c.closePath();c.fill();c.stroke();}
c.fillStyle=P.coral;c.beginPath();c.arc(cx,cy,R*0.36,0,Math.PI*2);c.fill();
var sz=Math.max(20,Math.round(R*0.34));c.font=serif(700,sz);c.fillStyle='#fffef9';
c.fillText(monoTxt,cx-c.measureText(monoTxt).width/2,cy+sz*0.34);
c.restore();}

function drawRidges(c,x,y,w,h,P,limit){
var rows=(WCD.ridges&&WCD.ridges.length?WCD.ridges:[[2,4,7,10,8,5,3,6,9,11,7,4,2,1]]).slice(0,limit);
var step=h/rows.length;
for(var r=0;r<rows.length;r++){var vals=rows[r],by=y+(r+1)*step;
c.beginPath();c.moveTo(x,by+5);
for(var i=0;i<vals.length;i++){c.lineTo(x+(i/(vals.length-1))*w,by-(vals[i]/16)*(step*3));}
c.lineTo(x+w,by+5);c.closePath();c.fillStyle='#080a10';c.fill();
c.beginPath();
for(var j=0;j<vals.length;j++){var px=x+(j/(vals.length-1))*w,py=by-(vals[j]/16)*(step*3);
if(j===0)c.moveTo(px,py);else c.lineTo(px,py);}
c.strokeStyle=(r===rows.length-1||r%4===0)?P.c:P.mid;c.lineWidth=r%4===0?3:2;c.stroke();}}

function paintStickerText(c,cx,cy,w,big,label,bigMax,bigMin,lblSize,bigLines,fam){
var f=fam||'serif';
var bs=fit(c,big,w,bigMax,700,bigMin,bigLines||2,f);c.font=mkFont(f,700,bs);
var bl=wrap(c,big,w);
var ls=fitLine(c,label,w,lblSize,700,Math.max(12,Math.round(lblSize*0.68)),'mono');c.font=mono(700,ls);
var ll=wrap(c,label,w);
var totH=bl.length*bs*1.12+12+ll.length*ls*1.22;
var y=cy-totH/2+bs*0.86;
c.font=mkFont(f,700,bs);c.fillStyle=INK;
for(var i=0;i<bl.length;i++){c.fillText(bl[i],cx-c.measureText(bl[i]).width/2,y);y+=bs*1.12;}
y+=8;c.font=mono(700,ls);c.fillStyle='rgba(24,25,31,0.82)';
for(var j=0;j<ll.length;j++){c.fillText(ll[j],cx-c.measureText(ll[j]).width/2,y);y+=ls*1.22;}}

// Style 1: STICKER COLLAGE — Warm cardstock + torn color bands + 7 die-cut bento stickers
function drawCollage(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,C=WCD.collage;
var rp=roastPair(C.quoteFallback,C.quoteSubFallback);
var promo=rp.isAi&&rp.title&&!/partner in crime/i.test(rp.title)?rp.title:C.promotion;
var promoLbl=rp.isAi&&rp.title&&!/partner in crime/i.test(rp.title)?'YOUR UNOFFICIAL PROMOTION':C.promotionLabel;
drawPaperBg(c,W,H);
drawTornTop(c,W,Math.round((isWide?44:74)*S),Math.round((isWide?12:18)*S),P.band,11);
var footH=Math.round((isWide?108:158)*S);
drawPaperFooter(c,W,H,footH,P.band,WCD.footer[1],WCD.host,WCD.year,S,29);
if(!isWide){
var pad=74,gw=W-pad*2,gap=24;
drawTape(c,W-58,82,C.banner,P.tape,INK,0.02,W-140,1);
// Vertical bento geometry centered cleanly between tape and torn bottom band
var topY=H>1500?270:196,availH=H-footH-topY-94;
var r1h=Math.round(availH*0.33),r2h=Math.round(availH*0.34),r3h=availH-r1h-r2h-gap*2;
// Row 1: Wide wavy coral Promotion + Postage-stamp gold wild stat
var w1L=Math.round(gw*0.61),w1R=gw-w1L-gap;
drawWavyTicket(c,pad,topY,w1L,r1h,7,4,P.coral);
paintStickerText(c,pad+w1L/2,topY+r1h/2+4,w1L-66,promo,promoLbl,52,26,20,3,'serif');
drawTrophy(c,pad+28,topY+16,1.15);
drawPostageStamp(c,pad+w1L+gap,topY,w1R,r1h,8,P.gold);
paintStickerText(c,pad+w1L+gap+w1R/2,topY+r1h/2+6,w1R-46,C.stampVal,C.stampLabel,62,30,19,2,'serif');
drawRosette(c,pad+w1L+gap+w1R-18,topY+14,1.05);
// Row 2: Chamfered blue Sessions octagon + Wide notched lime Quote/Roast ticket
var y2=topY+r1h+gap,w2L=Math.round(gw*0.34),w2R=gw-w2L-gap;
drawOctagon(c,pad,y2,w2L,r2h,24,P.blue);
paintStickerText(c,pad+w2L/2,y2+r2h/2+4,w2L-42,C.octVal,C.octLabel,64,30,20,1,'serif');
drawNotchedTicket(c,pad+w2L+gap,y2,w2R,r2h,18,P.lime);
var qTxt='\u201c'+rp.line+'\u201d';
var qLbl=rp.isAi?rp.stamp.replace(/^—\\s*/,'').toUpperCase():'YOUR '+WCD.year+' VERDICT';
paintStickerText(c,pad+w2L+gap+w2R/2,y2+r2h/2+6,w2R-56,qTxt,qLbl,34,19,17,4,'serif');
drawQuoteBadge(c,pad+w2L+gap+26,y2+6,1.05,P.lime);
// Row 3: 3 die-cut bottom stat tiles (coral rounded, gold scallop, blue wavy)
var y3=y2+r2h+gap,tw=Math.round((gw-gap*2)/3);
var b0=C.bottom[0]||[WCD.stats[0][0],WCD.stats[0][1]];
var b1=C.bottom[1]||[WCD.stats[1][0],WCD.stats[1][1]];
var b2=C.bottom[2]||[WCD.stats[2][0],WCD.stats[2][1]];
drawRoundedSticker(c,pad,y3,tw,r3h,18,P.coral);
paintStickerText(c,pad+tw/2,y3+r3h/2+4,tw-36,b0[0],b0[1],54,26,18,1,'serif');
drawScallopStamp(c,pad+tw+gap,y3,tw,r3h,10,P.gold);
paintStickerText(c,pad+tw+gap+tw/2,y3+r3h/2+4,tw-36,b1[0],b1[1],54,26,18,1,'serif');
drawWavyTicket(c,pad+(tw+gap)*2,y3,gw-(tw+gap)*2,r3h,6,3,P.blue);
paintStickerText(c,pad+(tw+gap)*2+(gw-(tw+gap)*2)/2,y3+r3h/2+4,tw-36,b2[0],b2[1],54,26,18,1,'serif');
// Subtle context + equivalent strip cleanly above torn bottom edge
var eq=WCD.equivalents[eqIdx];
var subLine=(rp.isAi&&rp.sub?rp.sub:eq||WCD.footer[0]);
if(!rp.isAi&&eq)subLine=eq+' · '+WCD.footer[0];
var sSz=fitLine(c,subLine,gw,21,600,14,'mono');c.font=mono(600,sSz);c.fillStyle='#575248';
c.fillText(subLine,pad+(gw-c.measureText(subLine).width)/2,H-footH-30);
}else{
// Landscape 16:9 / 1.91:1: crisp 2-row bento collage of die-cut stickers
var pad2=Math.round(52*S),gw2=W-pad2*2,gap2=Math.round(18*S);
drawTape(c,W-pad2,Math.round(28*S),C.banner,P.tape,INK,0.015,W*0.62,S*0.85);
var top2=Math.round(92*S),av2=H-footH-top2-Math.round(26*S);
var rh1=Math.round(av2*0.50),rh2=av2-rh1-gap2;
var c1=Math.round(gw2*0.42),c2=Math.round(gw2*0.24),c3=gw2-c1-c2-gap2*2;
drawWavyTicket(c,pad2,top2,c1,rh1,5*S,4,P.coral);
paintStickerText(c,pad2+c1/2,top2+rh1/2,c1-44*S,promo,promoLbl,Math.round(36*S),Math.round(20*S),Math.round(15*S),2,'serif');
drawTrophy(c,pad2+22*S,top2+12*S,0.82*S);
drawPostageStamp(c,pad2+c1+gap2,top2,c2,rh1,6*S,P.gold);
paintStickerText(c,pad2+c1+gap2+c2/2,top2+rh1/2,c2-28*S,C.stampVal,C.stampLabel,Math.round(42*S),Math.round(22*S),Math.round(14*S),1,'serif');
drawRosette(c,pad2+c1+gap2+c2-12*S,top2+12*S,0.75*S);
drawOctagon(c,pad2+c1+c2+gap2*2,top2,c3,rh1,16*S,P.blue);
paintStickerText(c,pad2+c1+c2+gap2*2+c3/2,top2+rh1/2,c3-30*S,C.octVal,C.octLabel,Math.round(44*S),Math.round(22*S),Math.round(15*S),1,'serif');
var y2w=top2+rh1+gap2,qW=Math.round(gw2*0.52),bW=Math.round((gw2-qW-gap2*3)/3);
drawNotchedTicket(c,pad2,y2w,qW,rh2,12*S,P.lime);
var qTxt2='\u201c'+rp.line+'\u201d';
var qLbl2=rp.isAi?rp.stamp.replace(/^—\\s*/,'').toUpperCase():WCD.footer[0].toUpperCase();
paintStickerText(c,pad2+qW/2,y2w+rh2/2+4*S,qW-44*S,qTxt2,qLbl2,Math.round(25*S),Math.round(15*S),Math.round(13*S),3,'serif');
drawQuoteBadge(c,pad2+20*S,y2w+4*S,0.78*S,P.lime);
var xB=pad2+qW+gap2;
for(var bi=0;bi<3;bi++){var bt=C.bottom[bi]||[WCD.stats[0][0],WCD.stats[0][1]],bx=xB+bi*(bW+gap2),bw3=bi===2?W-pad2-bx:bW;
if(bi===0)drawRoundedSticker(c,bx,y2w,bw3,rh2,14*S,P.coral);
else if(bi===1)drawScallopStamp(c,bx,y2w,bw3,rh2,7*S,P.gold);
else drawWavyTicket(c,bx,y2w,bw3,rh2,4*S,3,P.blue);
paintStickerText(c,bx+bw3/2,y2w+rh2/2+2*S,bw3-24*S,bt[0],bt[1],Math.round(34*S),Math.round(18*S),Math.round(13*S),1,'serif');}}}

// Style 2: QUOTE — Granola Card #3 editorial serif pull-quote poster with huge breathing room
function drawQuote(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,C=WCD.collage;
var rp=roastPair(C.quoteFallback,C.quoteSubFallback);
var band=P.coral,tapeBg='#f6b09f';
drawPaperBg(c,W,H);
drawTornTop(c,W,Math.round((isWide?42:72)*S),Math.round((isWide?10:16)*S),band,37);
var footH=Math.round((isWide?108:158)*S);
drawPaperFooter(c,W,H,footH,band,WCD.footer[1],WCD.host,WCD.year,S,53);
var pad=Math.round((isWide?76:86)*S),w=W-pad*2;
var tapeTxt=(rp.title?rp.title:'THE VERDICT').toUpperCase();
drawTape(c,W-Math.round(64*S),Math.round((isWide?42:102)*S),tapeTxt,tapeBg,INK,0.025,W*0.58,S);
// Giant editorial open-quote glyph
var qSz=Math.round((isWide?120:188)*S),qY=Math.round((isWide?174:395)*S);
c.font=serif(900,qSz);c.fillStyle=INK;c.fillText('\u201c',pad-Math.round(8*S),qY);
// Huge editorial serif headline
var headTxt=rp.line+'\u201d';
var hs=fit(c,headTxt,w,Math.round((isWide?52:H>1500?84:76)*S),400,Math.round((isWide?28:40)*S),isWide?3:4,'serif');
c.font=serif(400,hs);c.fillStyle=INK;
var hl=wrap(c,headTxt,w),y=qY+Math.round((isWide?26:52)*S);
for(var i=0;i<hl.length;i++){c.fillText(hl[i],pad,y);y+=hs*1.16;}
// Knife-turn subline in clean sans
if(rp.sub){y+=Math.round((isWide?14:26)*S);
var ss=fit(c,rp.sub,w,Math.round((isWide?25:34)*S),500,Math.round((isWide?17:22)*S),3,'sans');
c.font=sans(500,ss);c.fillStyle='#454139';
var sl=wrap(c,rp.sub,w);for(var j=0;j<sl.length;j++){c.fillText(sl[j],pad,y);y+=ss*1.32;}}
// Bold editorial attribution dash
y+=Math.round((isWide?18:36)*S);
var attr=rp.isAi?rp.stamp:'\u2014 '+WCD.hero+' \u00b7 '+WCD.footer[0];
var aSz=fitLine(c,attr,w,Math.round((isWide?26:34)*S),700,Math.round(16*S),'sans');
c.font=sans(700,aSz);c.fillStyle=INK;c.fillText(attr,pad,Math.min(H-footH-Math.round(34*S),y));}

// Style 3: PARTNER IN CRIME — Granola Card #2 editorial tribute to your #1 model/tool
function drawPartner(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,PA=WCD.partner;
var band=P.blue,tapeBg='#b7d5fc';
drawPaperBg(c,W,H);
drawTornTop(c,W,Math.round((isWide?42:72)*S),Math.round((isWide?10:16)*S),band,71);
var footH=Math.round((isWide?108:158)*S);
drawPaperFooter(c,W,H,footH,band,WCD.footer[1],WCD.host,WCD.year,S,89);
var pad=Math.round((isWide?72:82)*S),w=W-pad*2;
drawTape(c,W-Math.round(62*S),Math.round((isWide?40:98)*S),PA.tape,tapeBg,INK,0.02,W*0.52,S);
var avR=Math.round((isWide?78:106)*S),avCx=pad+avR,avCy=Math.round((isWide?196:410)*S);
drawPartnerAvatar(c,avCx,avCy,avR,P,PA.monogram);
var nx=avCx+avR+Math.round((isWide?36:44)*S),nw=W-pad-nx;
var nSz=fit(c,PA.name,nw,Math.round((isWide?66:84)*S),400,Math.round(34*S),2,'serif');
c.font=serif(400,nSz);c.fillStyle=INK;
var nl=wrap(c,PA.name,nw),ny=avCy-(nl.length-1)*nSz*0.52+nSz*0.32;
for(var i=0;i<nl.length;i++){c.fillText(nl[i],nx,ny+i*nSz*1.12);}
// Story body: AI Partner in Crime roast when present + enabled, else sharp deterministic 3-sentence bio
var useAi=useRoast&&PA.aiStory;
var body=useAi?PA.aiStory:PA.story;
var stamp=useAi?PA.aiStamp:('COUNTED LOCALLY \u00b7 '+WCD.footer[0]);
var by=avCy+avR+Math.round((isWide?46:84)*S);
var maxLines=isWide?4:H>1500?9:7;
var bSz=fit(c,body,w,Math.round((isWide?28:38)*S),500,Math.round((isWide?18:24)*S),maxLines,'sans');
c.font=sans(500,bSz);c.fillStyle='#22232a';
var bl=wrap(c,body,w);
for(var j=0;j<bl.length;j++){c.fillText(bl[j],pad,by+j*bSz*1.46);}
var stSz=fitLine(c,stamp,w,Math.round((isWide?18:22)*S),700,Math.round(13*S),'mono');
c.font=mono(700,stSz);c.fillStyle='#575248';
c.fillText(stamp,pad,H-footH-Math.round((isWide?24:36)*S));}

// Style 4: HR PIP / FINAL WARNING — stark corporate memo paper + crimson stamp
function drawPip(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,pad=isWide?Math.round(W*0.04):58,PI=WCD.pip;
var rp=roastPair(PI.tier1,'');
drawPaperBg(c,W,H);
var bandH=isWide?Math.round(H*0.23):198;c.fillStyle='#14151c';c.fillRect(0,0,W,bandH);
var hSz=fitLine(c,'HUMAN RESOURCES // '+WCD.brand+' '+WCD.year,(W-pad*2)*0.65,Math.round((isWide?21:25)*S),800,14,'mono');
c.font=mono(800,hSz);c.fillStyle='#e11d48';c.fillText('HUMAN RESOURCES // '+WCD.brand+' '+WCD.year,pad,pad+hSz*0.7);
var stTxt=PI.status+' \u00b7 '+(STEALTH?'REDACTED':(WCD.topRepo||'LOCAL').toUpperCase());
var stSz=fitLine(c,stTxt,(W-pad*2)*0.34,hSz,700,14,'mono');c.font=mono(700,stSz);c.fillStyle='#d4d8e4';
c.fillText(stTxt,W-pad-c.measureText(stTxt).width,pad+hSz*0.7);
var tSz=fitLine(c,'PERFORMANCE IMPROVEMENT PLAN',W-pad*2,Math.round((isWide?42:54)*S),900,Math.round(22*S),'sans');
c.font=sans(900,tSz);c.fillStyle='#ffffff';c.fillText('PERFORMANCE IMPROVEMENT PLAN',pad,bandH-Math.round((isWide?24:36)*S));
if(!isWide){
var w=W-pad*2,y=bandH+48;
var hlSz=fitLine(c,PI.heroLabel,w*0.64,22,800,15,'mono');c.font=mono(800,hlSz);c.fillStyle=CRIMSON;c.fillText(PI.heroLabel,pad,y);
var hbSz=fitLine(c,PI.heroBig,w*0.58,96,900,48,'sans');c.font=sans(900,hbSz);c.fillStyle='#171923';c.fillText(PI.heroBig,pad,y+88);
var stW=288,stX=W-pad-stW,stY=y+12;
c.strokeStyle=CRIMSON;c.lineWidth=4;rrect(c,stX,stY,stW,66,8);c.stroke();
c.strokeStyle=CRIMSON;c.lineWidth=1.5;rrect(c,stX+5,stY+5,stW-10,56,5);c.stroke();
c.font=mono(900,30);c.fillStyle=CRIMSON;var fw='FINAL WARNING';c.fillText(fw,stX+(stW-c.measureText(fw).width)/2,stY+44);
var hsSz=fitLine(c,PI.heroSub,w,23,700,16,'mono');c.font=mono(700,hsSz);c.fillStyle='#575b6d';c.fillText(PI.heroSub,pad,y+128);
y+=156;
for(var n=0;n<Math.min(3,PI.violations.length);n++){var ny=y+n*114,v=PI.violations[n];
c.fillStyle='#eae4d7';rrect(c,pad,ny,w,100,10);c.fill();c.fillStyle=n===0?CRIMSON:'#171923';c.fillRect(pad,ny,8,100);
var vtSz=fitLine(c,v[0],w*0.62,24,800,16,'mono');c.font=mono(800,vtSz);c.fillStyle=CRIMSON;c.fillText(v[0],pad+22,ny+38);
var vvSz=fitLine(c,v[1],w*0.32,26,900,18,'mono');c.font=mono(900,vvSz);c.fillStyle='#171923';c.fillText(v[1],W-pad-20-c.measureText(v[1]).width,ny+38);
var vdSz=fitLine(c,v[2],w-40,24,500,17,'sans');c.font=sans(500,vdSz);c.fillStyle='#3b3f51';c.fillText(v[2],pad+22,ny+78);}
y+=3*114+18;var boxH=H>1500?270:226;
c.fillStyle='#ebe5d8';rrect(c,pad,y,w,boxH,10);c.fill();c.strokeStyle=CRIMSON;c.lineWidth=2;c.stroke();
var noteLbl=rp.isAi?'HR MANAGER NOTE // '+rp.stamp.replace(/^—\\s*/,'').toUpperCase():'HR MANAGER NOTE // COUNTED LOCALLY';
var nlSz=fitLine(c,noteLbl,w-40,21,800,15,'mono');c.font=mono(800,nlSz);c.fillStyle=CRIMSON;c.fillText(noteLbl,pad+20,y+34);
var combined=joinBeat(rp.line,rp.sub);
var ns=fit(c,combined,w-40,30,700,20,4,'serif');c.font=serif(700,ns);c.fillStyle='#171923';
var nl=wrap(c,combined,w-40);for(var q=0;q<nl.length;q++)c.fillText(nl[q],pad+20,y+74+q*ns*1.24);
var perfY=H-148;c.strokeStyle='#b9b2a4';c.lineWidth=2.5;dashed(c,pad,perfY,W-pad,perfY,10,8);
var sgSz=fitLine(c,PI.signLine+' _______________________',w,22,700,15,'mono');
c.font=mono(700,sgSz);c.fillStyle='#575b6d';c.fillText(PI.signLine+' _______________________',pad,perfY+42);
drawFooter(c,W,H,pad,P,false,1,true,'');
}else{
var stubX=Math.round(W*0.64),mainW=stubX-pad-Math.round(24*S);
c.strokeStyle='#b9b2a4';c.lineWidth=2.5;dashed(c,stubX,bandH+10,stubX,H-10,10,8);
var y3=bandH+Math.round(38*S);
var hl2=fitLine(c,PI.heroLabel,mainW,Math.round(20*S),800,Math.round(13*S),'mono');c.font=mono(800,hl2);c.fillStyle=CRIMSON;c.fillText(PI.heroLabel,pad,y3);
y3+=Math.round(72*S);var hb2=fitLine(c,PI.heroBig,mainW*0.52,Math.round(74*S),900,Math.round(36*S),'sans');
c.font=sans(900,hb2);c.fillStyle='#171923';c.fillText(PI.heroBig,pad,y3);
var stW2=Math.round(212*S),stX2=pad+mainW-stW2,stY2=y3-Math.round(52*S);
c.strokeStyle=CRIMSON;c.lineWidth=3*S;rrect(c,stX2,stY2,stW2,Math.round(48*S),6*S);c.stroke();
c.font=mono(900,Math.round(21*S));c.fillStyle=CRIMSON;var fw2='FINAL WARNING';c.fillText(fw2,stX2+(stW2-c.measureText(fw2).width)/2,stY2+Math.round(31*S));
y3+=Math.round(42*S);var comb2=joinBeat(rp.line,rp.sub);
var ns2=fit(c,comb2,mainW,Math.round(24*S),700,Math.round(17*S),4,'serif');c.font=serif(700,ns2);c.fillStyle='#171923';
var nl2=wrap(c,comb2,mainW);for(var q2=0;q2<nl2.length;q2++){c.fillText(nl2[q2],pad,y3);y3+=ns2*1.22;}
var st2=fitLine(c,rp.stamp,mainW,Math.round(19*S),700,Math.round(13*S),'mono');c.font=mono(700,st2);c.fillStyle=CRIMSON;c.fillText(rp.stamp,pad,H-pad-Math.round(34*S));
var ctaSz=fitLine(c,WCD.footer[1],mainW,Math.round(28*S),800,Math.round(16*S),'mono');c.font=mono(800,ctaSz);c.fillStyle=P.dark;c.fillText(WCD.footer[1],pad,H-pad);
var sx2=stubX+Math.round(20*S),sw2=W-pad-sx2;
for(var ss=0;ss<Math.min(3,PI.violations.length);ss++){var sy2=bandH+Math.round((48+ss*118)*S),vr=PI.violations[ss];
var vt2=fitLine(c,vr[0],sw2,Math.round(18*S),800,Math.round(13*S),'mono');c.font=mono(800,vt2);c.fillStyle=CRIMSON;c.fillText(vr[0],sx2,sy2);
var vv2=fitLine(c,vr[1],sw2,Math.round(32*S),900,Math.round(20*S),'mono');c.font=mono(900,vv2);c.fillStyle='#171923';c.fillText(vr[1],sx2,sy2+Math.round(34*S));
var vd2=fit(c,vr[2],sw2,Math.round(17*S),500,Math.round(12*S),2,'sans');c.font=sans(500,vd2);c.fillStyle='#575b6d';
var vdl=wrap(c,vr[2],sw2);for(var vi2=0;vi2<vdl.length;vi2++)c.fillText(vdl[vi2],sx2,sy2+Math.round(58*S)+vi2*vd2*1.2);}
var hostSz=fitLine(c,WCD.host,sw2,Math.round(20*S),700,Math.round(14*S),'mono');c.font=mono(700,hostSz);c.fillStyle='#575b6d';c.fillText(WCD.host,sx2,H-pad);}}

// Style 5: BLACK BOX CRT — Dark hacker contrast: Joy-Division ridgeline + leaked <thinking> + full AI roast
function drawBlackBox(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,pad=isWide?Math.round(W*0.04):60,B=WCD.blackbox;
var rp=roastPair(B.tier1,'');
c.fillStyle='#080a10';c.fillRect(0,0,W,H);
var g=c.createRadialGradient(W*0.5,H*0.35,20,W*0.5,H*0.35,W*0.72);
g.addColorStop(0,P.glow);g.addColorStop(1,P.glow0);c.fillStyle=g;c.fillRect(0,0,W,H);
c.fillStyle='rgba(255,255,255,0.025)';for(var sy=0;sy<H;sy+=6)c.fillRect(0,sy,W,1);
var hSz=fitLine(c,WCD.brand+' // '+B.title,(W-pad*2)*0.62,Math.round((isWide?22:25)*S),800,14,'mono');
c.font=mono(800,hSz);c.fillStyle=P.c;c.fillText(WCD.brand+' // '+B.title,pad,pad+hSz*0.85);
var led=STEALTH?'[OFFENDER: REDACTED]':('[REPO: '+(WCD.topRepo||'LOCAL')+']');
var lSz=fitLine(c,led,(W-pad*2)*0.36,hSz,800,14,'mono');c.font=mono(800,lSz);c.fillStyle=STEALTH?P.c:WCD.ink2;
c.fillText(led,W-pad-c.measureText(led).width,pad+hSz*0.85);
if(!isWide){
var w=W-pad*2,rTop=pad+54,rH=H>1500?420:290;
c.strokeStyle='rgba(255,255,255,0.12)';c.lineWidth=1.5;rrect(c,pad,rTop,w,rH,14);c.stroke();
drawRidges(c,pad+22,rTop+30,w-44,rH-46,P,14);
var y=rTop+rH+48,tSz=fitLine(c,B.subtitle,w,42,800,26,'mono');c.font=mono(800,tSz);c.fillStyle=WCD.ink;c.fillText(B.subtitle,pad,y);y+=20;
for(var ch=0;ch<Math.min(4,B.evidence.length);ch++){var cy=y+ch*104,it=B.evidence[ch];
c.fillStyle='#101422';rrect(c,pad,cy,w,92,10);c.fill();c.fillStyle=ch===0?P.c:'rgba(255,255,255,0.16)';c.fillRect(pad,cy,8,92);
var c1='['+it[0]+'] '+it[1],c1Sz=fitLine(c,c1,w-36,24,800,17,'mono');c.font=mono(800,c1Sz);c.fillStyle=P.c;c.fillText(c1,pad+22,cy+36);
var c2Sz=fitLine(c,it[2],w-36,23,500,17,'sans');c.font=sans(500,c2Sz);c.fillStyle=WCD.ink2;c.fillText(it[2],pad+22,cy+72);}
y+=4*104+18;var comb='> '+joinBeat(rp.line,rp.sub);
var vs=fit(c,comb,w,25,600,18,4,'mono');c.font=mono(600,vs);c.fillStyle=WCD.ink;
var vl=wrap(c,comb,w);for(var j=0;j<vl.length;j++)c.fillText(vl[j],pad,y+20+j*vs*1.26);
var stSz=fitLine(c,'# '+rp.stamp,w,23,700,15,'mono');c.font=mono(700,stSz);c.fillStyle=rp.isAi?RED:WCD.ink2;c.fillText('# '+rp.stamp,pad,H-pad-66);
c.fillStyle='#121625';rrect(c,pad,H-pad-44,w,60,10);c.fill();c.strokeStyle=P.mid;c.lineWidth=2;c.stroke();
drawFooter(c,W,H,pad+16,P,false,1,false,'$ ');
}else{
var rTop2=pad+Math.round(44*S),rW2=Math.round((W-pad*2)*0.39),rH2=H-rTop2-pad-Math.round(64*S);
c.strokeStyle='rgba(255,255,255,0.12)';c.lineWidth=1.5;rrect(c,pad,rTop2,rW2,rH2,12);c.stroke();
drawRidges(c,pad+14*S,rTop2+24*S,rW2-28*S,rH2-38*S,P,12);
var tx=pad+rW2+Math.round(26*S),tw=W-pad-tx,ty=rTop2+Math.round(32*S);
var rtSz=fitLine(c,B.subtitle,tw,Math.round(30*S),800,Math.round(20*S),'mono');c.font=mono(800,rtSz);c.fillStyle=WCD.ink;c.fillText(B.subtitle,tx,ty);
for(var c2=0;c2<Math.min(4,B.evidence.length);c2++){var cy3=ty+Math.round((40+c2*46)*S),it2=B.evidence[c2];
var ln='['+it2[0]+'] '+it2[1],lnSz=fitLine(c,ln,tw,Math.round(20*S),700,Math.round(14*S),'mono');
c.font=mono(700,lnSz);c.fillStyle=c2===0?P.c:WCD.ink;c.fillText(ln,tx,cy3);}
var comb2='> '+joinBeat(rp.line,rp.sub);
var vs2=fit(c,comb2,tw,Math.round(20*S),600,Math.round(14*S),3,'mono');
c.font=mono(600,vs2);c.fillStyle=WCD.ink2;var vl2=wrap(c,comb2,tw);for(var j2=0;j2<vl2.length;j2++)c.fillText(vl2[j2],tx,ty+Math.round((234+j2*24)*S));
var stSz2=fitLine(c,'# '+rp.stamp,W-pad*2,Math.round(19*S),700,Math.round(13*S),'mono');
c.font=mono(700,stSz2);c.fillStyle=rp.isAi?RED:WCD.ink2;c.fillText('# '+rp.stamp,pad,H-pad-Math.round(34*S));
drawFooter(c,W,H,pad,P,true,S,false,'$ ');}}

function draw(){
var dm=DIMS[aspect]||DIMS.feed,DPR=2,W=dm.w,H=dm.h;
wcEl.width=W*DPR;wcEl.height=H*DPR;
var c=wcEl.getContext('2d');if(!c)return;
c.setTransform(DPR,0,0,DPR,0,0);c.textBaseline='alphabetic';
var P=PAL();
if(style==='quote')drawQuote(c,W,H,P);
else if(style==='partner')drawPartner(c,W,H,P);
else if(style==='pip')drawPip(c,W,H,P);
else if(style==='blackbox')drawBlackBox(c,W,H,P);
else drawCollage(c,W,H,P);}

var fl=document.getElementById('wc-flash'),ft=null;
function flash(m){if(!fl)return;fl.textContent=m;clearTimeout(ft);ft=setTimeout(function(){fl.textContent='';},2400);}
var BLOCKED='Clipboard blocked here \\u2014 use Download PNG.';
function caption(){var src=STEALTH&&WCD.summaryRedacted?WCD.summaryRedacted:WCD.summary;var p=src.slice();
var r=curRoast();if(r)p[0]=r.line+(r.subline?' '+r.subline:'')+' ('+r.stamp.replace(/^—\\s*/,'')+').';
if(WCD.equivalents.length)p.splice(WCD.eqSlot,0,WCD.equivalents[eqIdx]);return p.join(' ');}
function on(id,fn){var el=document.getElementById(id);if(el)el.addEventListener('click',fn);}
on('wc-png',function(){var a=document.createElement('a');a.download=WCD.filename.replace('.png','-'+style+'.png');
a.href=wcEl.toDataURL('image/png');a.click();flash('PNG saved to your downloads.');});
on('wc-img',function(){if(!navigator.clipboard||!window.ClipboardItem){flash(BLOCKED);return;}
wcEl.toBlob(function(b){navigator.clipboard.write([new ClipboardItem({'image/png':b})])
.then(function(){flash('Copied \\u2014 paste it anywhere.');}).catch(function(){flash(BLOCKED);});},'image/png');});
on('wc-txt',function(){if(!navigator.clipboard){flash(BLOCKED);return;}
navigator.clipboard.writeText(caption()).then(function(){flash('Caption copied.');}).catch(function(){flash(BLOCKED);});});
on('wc-roast',function(){useRoast=!useRoast;var b=document.getElementById('wc-roast');
if(b)b.textContent=useRoast?'\u21bb Tagline instead of roast':'\u21bb Roast instead of tagline';draw();});
on('wc-roast-next',function(){if(!WCD.roasts||WCD.roasts.length<2)return;useRoast=true;roastIdx=(roastIdx+1)%WCD.roasts.length;
var b=document.getElementById('wc-roast-next');if(b)b.textContent='\u21bb Another roast ('+(roastIdx+1)+'/'+WCD.roasts.length+')';
var t=document.getElementById('wc-roast');if(t)t.textContent='\u21bb Tagline instead of roast';draw();flash('Swapped roast.');});
on('wc-stealth',function(){STEALTH=!STEALTH;var b=document.getElementById('wc-stealth');
if(b){b.classList.toggle('on',STEALTH);b.textContent=STEALTH?'Stealth: ON (repos redacted)':'Stealth: OFF (showing repos)';}
draw();flash(STEALTH?'Private repo names redacted.':'Showing repo names.');});
on('wc-eq',function(){eqIdx=(eqIdx+1)%WCD.equivalents.length;draw();flash('Swapped the comparison.');});
document.querySelectorAll('.styles button').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.styles button').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');style=b.getAttribute('data-style')||'collage';draw();});});
document.querySelectorAll('.aspects button').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.aspects button').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');aspect=b.getAttribute('data-aspect')||'feed';draw();});});
var slide=document.getElementById('share');
document.querySelectorAll('.swatches .sw').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.swatches .sw').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');accIdx=Number(b.getAttribute('data-acc'))||0;
if(slide)slide.style.setProperty('--a',PAL().c);
draw();flash(PAL().name+'.');});});
draw();
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(draw);})();}

// --- per-slide images (warm editorial torn-paper 4:5 posters, Stealth-aware) ---
var SS=null;
try{var sj=document.getElementById('slide-shares');if(sj)SS=JSON.parse(sj.textContent);}catch(e){}
if(SS&&!WCD)STEALTH=SS.meta.stealthStart!==false;
function slideCanvas(id){
var sh=SS&&SS.slides[id];if(!sh)return null;var M=SS.meta;
var BANDS=['#f8bc32','#e8765c','#4d94e8','#c4df4d'];
var TAPES=['#fbe09a','#f6b09f','#b7d5fc','#dcf084'];
var hCode=0;for(var hi=0;hi<id.length;hi++)hCode=(hCode*31+id.charCodeAt(hi))&0xff;
var band=BANDS[hCode%BANDS.length],tapeBg=TAPES[hCode%TAPES.length];
var W=1080,H=1350,P=84,DPR=2,w=W-2*P,footH=158,cv=document.createElement('canvas');
cv.width=W*DPR;cv.height=H*DPR;var c=cv.getContext('2d');if(!c)return null;
c.setTransform(DPR,0,0,DPR,0,0);c.textBaseline='alphabetic';
drawPaperBg(c,W,H);
drawTornTop(c,W,72,16,band,17+hCode);
drawPaperFooter(c,W,H,footH,band,M.cta,M.host,M.year,1,41+hCode);
var kickerTxt=(STEALTH&&sh.titleRedacted?sh.titleRedacted:sh.kicker).toUpperCase();
var hero=STEALTH&&sh.heroRedacted?sh.heroRedacted:sh.hero;
var lede=STEALTH&&sh.ledeRedacted?sh.ledeRedacted:sh.lede;
var quip=STEALTH&&sh.quipRedacted?sh.quipRedacted:sh.quip;
var sRows=STEALTH&&sh.rowsRedacted?sh.rowsRedacted:sh.rows;
drawTape(c,W-64,96,kickerTxt,tapeBg,'#18191f',0.02,W*0.64,1);
var B=[];function add(text,font,size,lh,color,gap){c.font=font;B.push([wrap(c,text,w),font,size,lh,color,gap]);}
if(sh.title)add(sh.title,sans(700,42),42,52,'#4a463d',26);
var hs=fit(c,hero,w,hero.length<=8?210:96,700,44,3,'serif');add(hero,serif(700,hs),hs,hs*1.08,'#18191f',28);
if(lede)add(lede,sans(600,36),36,48,'#24252d',16);
if(quip)add(quip,serif(400,30),30,42,'#4a463d',18);
for(var i=0;i<sRows.length;i++){add(sRows[i][0],serif(700,48),48,56,'#b91c2c',4);add(sRows[i][1],sans(500,26),26,34,'#24252d',14);}
if(sh.note)add(sh.note,mono(700,20),20,28,'#6a6458',0);
var total=0;B.forEach(function(b){total+=(b[0].length-1)*b[3]+b[2]*1.02+b[5];});
var top=210,bandMid=H-footH-36-top,y=top+Math.max(0,(bandMid-total)/2);
B.forEach(function(b){c.font=b[1];c.fillStyle=b[4];
for(var j=0;j<b[0].length;j++){var t=b[0][j];c.fillText(t,P,y+b[2]*0.78+j*b[3]);}
y+=(b[0].length-1)*b[3]+b[2]*1.02+b[5];});
return cv;}
// The resting label is read once, so a second click mid-confirmation can't adopt "saved" as it.
document.querySelectorAll('[data-copy],[data-save]').forEach(function(b){var label=b.textContent;b.addEventListener('click',function(){
var save=b.hasAttribute('data-save'),id=b.getAttribute(save?'data-save':'data-copy'),cv=slideCanvas(id);if(!cv)return;
function say(m){b.textContent=m;setTimeout(function(){b.textContent=label;},1800);}
if(save){var a=document.createElement('a');a.download=SS.meta.file+'-'+id+'.png';a.href=cv.toDataURL('image/png');a.click();say('saved \\u2713');return;}
if(!navigator.clipboard||!window.ClipboardItem){say('use save');return;}
cv.toBlob(function(bl){navigator.clipboard.write([new ClipboardItem({'image/png':bl})])
.then(function(){say('copied \\u2713');}).catch(function(){say('use save');});},'image/png');});});

console.log('sessions wrapped \\u2014 generated locally from your own session logs. No telemetry.');
})();`;
