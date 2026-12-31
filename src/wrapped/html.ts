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
  { name: 'magenta', c: 'oklch(70% 0.24 350)', light: 'oklch(48% 0.22 350)' },
  { name: 'lime', c: 'oklch(86% 0.23 132)', light: 'oklch(44% 0.16 138)' },
  { name: 'cyan', c: 'oklch(80% 0.14 200)', light: 'oklch(44% 0.13 210)' },
  { name: 'cobalt', c: 'oklch(70% 0.17 262)', light: 'oklch(45% 0.18 262)' },
  { name: 'tangerine', c: 'oklch(76% 0.18 50)', light: 'oklch(50% 0.19 42)' },
  { name: 'red', c: 'oklch(68% 0.21 25)', light: 'oklch(48% 0.21 25)' },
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

type SlideKind = 'metric' | 'keyboard' | 'tape' | 'eras' | 'buddy' | 'away' | 'movie' | 'title' | 'award';

/** What a slide's own share image shows — every slide in the deck renders as a
 *  full-graphic Braun Swiss x TE Hardware poster, painted client-side. */
interface SlideShare {
  kind?: SlideKind;
  kicker: string;
  title?: string;
  titleRedacted?: string;
  hero: string;
  /** Redacted hero used when Stealth Mode is active (renders with Zine Censor Bar). */
  heroRedacted?: string;
  lede?: string;
  ledeRedacted?: string;
  /** The slide's joke line or secondary callout under the lede. */
  quip?: string;
  /** Omit or swap quip when Stealth Mode is active (e.g. raw prompt quotes). */
  quipRedacted?: string;
  /** Supporting [figure, label] pairs (raw + optional redacted variant). */
  rows: [string, string][];
  rowsRedacted?: [string, string][];
  /** Optional 4-key mechanical keycap set for the Keyboard slide. */
  keys?: { legend: string; legendRedacted?: string; sub: string; hi?: boolean }[];
  /** Optional 3-act eras for the Coding Eras slide. */
  eras?: { phase: string; title: string; summary: string }[];
  /** Optional censor badge label when Stealth Mode masks a private entity. */
  censorLabel?: string;
  /** Provenance that must travel with the image (e.g. model attribution). */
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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactText(text: string, secrets: string[]): string {
  let out = text;
  // Match longer secrets before shorter overlapping substrings, case-insensitively,
  // so full paths and mixed-case variants redact cleanly.
  const ordered = [...new Set(secrets.filter((s) => s.length >= 2))].sort((a, b) => b.length - a.length);
  for (const s of ordered) out = out.replace(new RegExp(escapeRegExp(s), 'gi'), '[REDACTED]');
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

function extraCard(x: WrappedExtra, i: number, secrets: string[], isFirstAiJobTitle = false): Card {
  const kickerTxt = x.title ?? 'guest appearance';
  const redTitle = x.title ? redactText(x.title, secrets) : undefined;
  const redHero = redactText(x.headline, secrets);
  const redLede = x.subline ? redactText(x.subline, secrets) : undefined;
  const isAi = Boolean(x.footnote?.startsWith('improvised by'));
  const isMovie = isAi && /movie|film/i.test(kickerTxt);
  const isJobTitle = isAi && isFirstAiJobTitle && !isMovie;
  const kind: SlideKind = isMovie ? 'movie' : isJobTitle ? 'title' : 'award';
  const cls = isMovie ? 'movie-card' : isJobTitle ? 'title-card' : 'award-card';
  return {
    id: `extra-${i}`,
    cls,
    share: {
      kind,
      kicker: kickerTxt,
      titleRedacted: redTitle && redTitle !== x.title ? redTitle : undefined,
      hero: x.headline,
      heroRedacted: redHero !== x.headline ? redHero : undefined,
      lede: x.subline,
      ledeRedacted: redLede && redLede !== x.subline ? redLede : undefined,
      rows: [],
      note: x.footnote,
    },
    body: isMovie
      ? `<div class="panel">${kicker('on the fly · your year as a movie')}<div class="${heroClass(x.headline, 'word')}"><span class="n">${esc(x.headline)}</span></div>${
          x.subline
            ? `<div class="oled"><span class="oled-lbl">★★★★★ · CRITIC PULL-QUOTE</span><p>${esc(x.subline)}</p></div>`
            : ''
        }${x.footnote ? foot(x.footnote) : ''}</div>`
      : isJobTitle
        ? `<div class="panel"><div class="badge-slot" aria-hidden="true"></div>${kicker('effective immediately · unofficial promotion')}<h2>${esc(kickerTxt)}</h2><div class="oled"><span class="oled-lbl">ROLE SUMMARY // HR REFUSED TO SIGN</span><p class="oled-head">${esc(x.headline)}</p>${
            x.subline ? `<p>${esc(x.subline)}</p>` : ''
          }</div>${x.footnote ? foot(x.footnote) : ''}</div>`
        : `<div class="panel">${kicker(kickerTxt)}<div class="${heroClass(x.headline, 'word')}"><span class="n">${esc(x.headline)}</span></div>${x.subline ? `<p class="lede">${esc(x.subline)}</p>` : ''}${x.footnote ? foot(x.footnote) : ''}</div>`,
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

type CardStyleId = 'spec' | 'keyboard' | 'tape' | 'movie' | 'title' | 'buddy';
type FinishId = 'bone' | 'slate' | 'signal';

interface KeySwitch {
  legend: string;
  legendRedacted?: string;
  count: string;
  sub: string;
  hi?: boolean;
}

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
  weeks: number[];
  styleStart: CardStyleId;
  finishStart: FinishId;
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
    accent: string;
    accentDark: string;
  }[];
  accentStart: number;
  /** All model-authored awards (title + headline + subline + forced provenance stamp). */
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
  /** 4 real physical mechanical keycaps (your actual top mashed commands). */
  keys: KeySwitch[];
  /** Real verbatim quotes you actually typed (local only, cycleable, Stealth-safe). */
  quotes: string[];
  quotesRedacted: string[];
  /** Real verbatim <thinking> notes overheard behind your back (local only, cycleable). */
  leaks: string[];
  leaksRedacted: string[];
  spec: {
    bigVal: string;
    bigLabel: string;
    title: string;
    meta1: string;
    meta2: string;
    fallbackHeadline: string;
    fallbackSub: string;
  };
  movie: {
    director: string;
    title: string;
    aiTitle: string | null;
    quote: string;
    aiQuote: string | null;
    cast: string;
    rating: string;
    stamp: string | null;
  };
  jobTitle: {
    title: string;
    headline: string;
    sub: string;
    reports: string;
  };
  buddy: {
    name: string;
    kicker: string;
    status: string;
    bio: string;
    relation: string;
  };
}

/** Build the 4 physical mechanical keycaps from genuine local commands + interrupts. */
function buildKeycaps(d: WrappedData, secrets: string[] = []): KeySwitch[] {
  const keys: KeySwitch[] = [];
  const pCount = (id: string): number => d.content?.phrases.find((x) => x.id === id)?.count ?? 0;
  const escCount = pCount('interrupts');
  if (escCount >= 10) {
    keys.push({ legend: 'ESC', count: `${fmtInt(escCount)}x`, sub: `INTERRUPTED ${fmtInt(escCount)}x`, hi: true });
  }
  const verbs = ['BARKED', 'MASHED', 'DEMANDED', 'TYPED'];
  const cavs = d.content?.prompts?.topCaveman ?? [];
  for (let i = 0; i < cavs.length && keys.length < 4; i++) {
    const c = cavs[i]!;
    const lbl = c.text.toUpperCase().slice(0, 14);
    const redRaw = redactText(c.text, secrets);
    const lblRed = redRaw !== c.text ? redRaw.toUpperCase().slice(0, 14) : undefined;
    keys.push({
      legend: lbl,
      legendRedacted: lblRed,
      count: `${fmtInt(c.count)}x`,
      sub: `${verbs[i % verbs.length]} ${fmtInt(c.count)}x`,
      hi: keys.length === 0,
    });
  }
  const fallbacks: KeySwitch[] = [
    {
      legend: 'SESSIONS',
      count: fmtInt(d.totals.sessions),
      sub: `${fmtInt(d.totals.sessions)} LOGGED`,
      hi: keys.length === 0,
    },
    {
      legend: d.totals.costUSD > 0 ? 'API BILL' : 'REPLIES',
      count: d.totals.costUSD > 0 ? fmtUSD(d.totals.costUSD) : fmtInt(d.totals.messages),
      sub: d.totals.costUSD > 0 ? 'LIST VALUE' : 'MESSAGES',
    },
    { legend: 'STREAK', count: `${d.totals.longestStreak?.days ?? d.totals.activeDays}d`, sub: 'CONSECUTIVE' },
    { legend: 'MODELS', count: fmtInt(d.modelsTried), sub: 'IN ROTATION' },
  ];
  for (const fb of fallbacks) {
    if (keys.length >= 4) break;
    keys.push(fb);
  }
  return keys.slice(0, 4);
}

/** Sample 44 normalized weekly heights (0.12..1) for the hardware LED bar meter. */
function weekBars(daily: { tokens: number; messages: number }[]): number[] {
  if (daily.length === 0) return [];
  const byTokens = daily.some((d) => d.tokens > 0);
  const vals = daily.map((d) => (byTokens ? d.tokens : d.messages));
  const max = Math.max(...vals, 1);
  const n = Math.min(44, Math.max(12, vals.length));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = Math.floor((i / n) * vals.length);
    const e = Math.max(s + 1, Math.floor(((i + 1) / n) * vals.length));
    let sum = 0;
    for (let j = s; j < e; j++) sum += vals[j] ?? 0;
    out.push(Math.round((0.12 + 0.88 * Math.sqrt(sum / (e - s) / max)) * 100) / 100);
  }
  return out;
}

function shareCardData(d: WrappedData, accentStart: number, stealthStart: boolean, secrets: string[]): ShareCard {
  const t = d.totals;
  const eq = equivalenceChoices(t.tokens, `${d.year}|sharecard`);
  const c = d.content;
  const th = c?.thinking;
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
  const styleStart: CardStyleId = 'spec';
  const latestTxt = d.rhythm.latestNight
    ? `${d.rhythm.latestNight.clock.toUpperCase()} ${WEEKDAYS[d.rhythm.latestNight.weekday]?.slice(0, 3).toUpperCase() ?? ''}`.trim()
    : hourLabel(d.rhythm.peakHour);

  const keys = buildKeycaps(d, secrets);
  const rawQuotes = c?.verbatimQuotes ?? [];
  const quotes = rawQuotes.length > 0 ? rawQuotes : [];
  const quotesRedacted = quotes.map((q) => redactText(q, secrets));
  const rawLeaks = c?.leakedThoughts ?? [];
  const leaks = rawLeaks.length > 0 ? rawLeaks : [];
  const leaksRedacted = leaks.map((l) => redactText(l, secrets));

  const movieRoast = roasts.find((r) => /movie|film/i.test(r.title));
  const fallbackPromo = hasPersona ? d.persona!.name : hero;

  const spec = {
    bigVal: hasPersona ? fmtInt(t.sessions) : hero,
    bigLabel: hasPersona ? '01 / TOTAL SESSIONS' : `01 / ${kickerText.toUpperCase()}`,
    title: fallbackPromo,
    meta1:
      t.costUSD > 0
        ? `${fmtUSD(t.costUSD)} API VALUE · ${fmtTokens(t.tokens)} TOKENS${d.cacheHitRate !== null ? ` · ${Math.round(d.cacheHitRate * 100)}% CACHE` : ''}`
        : `${fmtInt(t.messages)} REPLIES · ${fmtInt(t.activeDays)} ACTIVE DAYS · ${fmtInt(d.modelsTried)} MODELS`,
    meta2:
      d.rhythm.nightsPastMidnight > 0
        ? `${fmtInt(d.rhythm.nightsPastMidnight)} NIGHTS PAST MIDNIGHT · LAST AT ${latestTxt}`
        : `${fmtInt(t.longestStreak?.days ?? t.activeDays)} DAY STREAK · PEAK AT ${hourLabel(d.rhythm.peakHour).toUpperCase()}`,
    fallbackHeadline: hasRichDiary
      ? `It called its own code ugly in ${fmtInt(th!.calledUgly)} sessions and shipped it anyway.`
      : lede,
    fallbackSub: hasRichDiary
      ? `It also wrote notes on "the user" in ${fmtInt(th!.gossipUser)} sessions' hidden thinking blocks.`
      : `${fmtInt(t.activeDays)} active days · ${fmtInt(d.modelsTried)} ${plural(d.modelsTried, 'model')} tried`,
  };

  const topModel = d.models[0];
  const topTool = d.tools[0];
  const buddyName = topModel?.label ?? topTool?.label ?? (hasPersona ? d.persona!.name : 'Your AI');
  const interrupts = pCount('interrupts');
  const detMovieTitle =
    br && br.onMain >= 30
      ? 'EVERYTHING EVERYWHERE ALL ON MAIN'
      : d.rhythm.nightsPastMidnight >= 20
        ? 'NO COUNTRY FOR SLEEPING DEVS'
        : `THE ${d.year} TERMINAL CHRONICLES`;
  const detMovieQuote = `“One developer, ${fmtInt(t.sessions)} sessions, ${d.subagents ? `${fmtInt(d.subagents.dispatches)} unpaid subagents, ` : ''}and a terminal that refused to close.”`;
  const movie = {
    director: `A ${d.year} TERMINAL PRODUCTION · DIRECTED BY ${d.rhythm.latestNight ? d.rhythm.latestNight.clock.toUpperCase() : 'LATE-NIGHT'} YOU`,
    title: detMovieTitle,
    aiTitle: movieRoast ? movieRoast.line.toUpperCase() : null,
    quote: detMovieQuote,
    aiQuote: movieRoast ? movieRoast.subline || movieRoast.line : null,
    cast: `STARRING: ${buddyName.toUpperCase()}${interrupts >= 20 ? ' · THE ESCAPE KEY' : ''}${br && br.worktrees >= 10 ? ` · ${fmtInt(br.worktrees)} WORKTREES` : ''}`,
    rating: `RATED R FOR ${br && br.onMain >= 30 ? 'RECKLESS GIT CONDUCT' : 'UNSUPERVISED PROMPTING'}${d.longestSession ? ` · RUNTIME: ${fmtDurationShort(d.longestSession.durationMs).toUpperCase()}` : ''}`,
    stamp: movieRoast ? movieRoast.stamp : null,
  };

  const jobTitle = {
    title: fallbackPromo,
    headline: lede,
    sub: hasRichDiary
      ? `Shipped code the AI called ugly in ${fmtInt(th!.calledUgly)} sessions while burning ${fmtInt(t.sessions)} sessions across ${fmtInt(t.activeDays)} active days.`
      : `${fmtInt(t.sessions)} sessions logged across ${fmtInt(t.activeDays)} active days.`,
    reports: `REPORTS TO: NOBODY · DIRECT REPORTS: ${d.subagents ? `${fmtInt(d.subagents.dispatches)} SUBAGENTS` : `${fmtInt(d.modelsTried)} MODELS`}`,
  };

  const buddyShare = topModel ? Math.round(topModel.share * 100) : topTool ? Math.round(topTool.share * 100) : null;
  const buddyParts: string[] = [];
  if (interrupts >= 20 || (rb && rb.within15m >= 5)) {
    buddyParts.push(
      `You cut it off mid-sentence ${fmtInt(interrupts)} times${rb && rb.within15m >= 5 ? `, ran off to rival agents ${fmtInt(rb.within15m)} times inside 15 minutes` : ''}${hasRichDiary ? `, and caught it calling its own code ugly in ${fmtInt(th!.calledUgly)} sessions` : ''}.`,
    );
    buddyParts.push(
      `Yet ${d.rhythm.latestNight ? `every week at ${latestTxt}` : `across ${fmtInt(t.activeDays)} active days`}, you both pretended nothing happened and kept shipping anyway.`,
    );
  } else {
    buddyParts.push(
      buddyShare !== null
        ? `Carried ${buddyShare}% of your workload across ${fmtInt(t.sessions)} sessions${t.costUSD > 0 ? ` and ${fmtUSD(t.costUSD)} at API list prices` : ''}.`
        : `Sat beside you for ${fmtInt(t.sessions)} sessions across ${fmtInt(t.activeDays)} active days.`,
    );
    buddyParts.push(hasPersona ? d.persona!.tagline : 'Always open in another tab waiting for the next "continue."');
  }
  const buddy = {
    name: buddyName,
    kicker: topModel ? 'RIDE OR DIE // #1 MODEL' : 'RIDE OR DIE // #1 AGENT',
    status: d.rhythm.latestNight ? `STILL ANSWERING AT ${latestTxt}` : `${fmtInt(t.sessions)} SESSIONS TOGETHER`,
    bio: buddyParts.join(' '),
    relation:
      t.costUSD >= 1000
        ? 'Codependent, unreviewed, billing monthly.'
        : 'Complicated, unsupervised, still running locally.',
  };

  const SIGNAL_SWATCHES = [
    { name: 'safety orange', c: '#FF4500', accent: '#FF4500', accentDark: '#FF5A1F' },
    { name: 'klein blue', c: '#0047FF', accent: '#0047FF', accentDark: '#4C8DFF' },
    { name: 'signal crimson', c: '#DC143C', accent: '#DC143C', accentDark: '#FF4D6D' },
    { name: 'acid lime', c: '#65A30D', accent: '#65A30D', accentDark: '#A3E635' },
    { name: 'phosphor amber', c: '#D97706', accent: '#D97706', accentDark: '#FF9F1C' },
    { name: 'cobalt cyan', c: '#0284C7', accent: '#0284C7', accentDark: '#38BDF8' },
  ];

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
    weeks: weekBars(d.daily),
    styleStart,
    finishStart: 'bone',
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
    bg: '#F1EEE7',
    ink: '#121316',
    ink2: '#5A5C64',
    accentStart: 0,
    roasts,
    roast: roast ? { line: roast.line, subline: roast.subline, stamp: roast.stamp } : null,
    keys,
    quotes,
    quotesRedacted,
    leaks,
    leaksRedacted,
    spec,
    movie,
    jobTitle,
    buddy,
    palettes: SIGNAL_SWATCHES,
  };
}

function shareCardSlide(card: ShareCard, fullCut: number | null): Card {
  const styles: [CardStyleId, string][] = [
    ['spec', 'Spec Sheet'],
    ['keyboard', '4-Key Pad'],
    ['tape', 'Caught On Tape'],
    ['movie', 'Movie Poster'],
    ['title', 'Job Title'],
    ['buddy', 'Toxic Friend'],
  ];
  const finishes: [FinishId, string][] = [
    ['bone', 'Bone'],
    ['slate', 'Slate Dark'],
    ['signal', 'Signal Invert'],
  ];
  return {
    id: 'share',
    cls: 'sharecard',
    body: `<div class="panel center">${kicker('master share studio')}<h2>Pick your artifact. Export anywhere.</h2>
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
<button type="button" id="wc-stealth"${card.stealthStart ? ' class="on"' : ''}>${card.stealthStart ? 'Stealth: ON (censor bars)' : 'Stealth: OFF (showing repos)'}</button>
${card.equivalents.length > 1 ? `<button type="button" id="wc-eq">↻ Another comparison</button>` : ''}
${card.roasts.length > 1 ? `<button type="button" id="wc-roast-next">↻ Another award (1/${card.roasts.length})</button>` : ''}
${card.quotes.length > 1 ? `<button type="button" id="wc-quote-next">↻ Next real quote (1/${card.quotes.length})</button>` : ''}
${card.roast ? `<button type="button" id="wc-roast">↻ Tagline instead of roast</button>` : ''}
</div>
<div class="actions">
<span class="seg finishes" role="group" aria-label="Hardware finish">${finishes
      .map(
        ([id, label]) =>
          `<button type="button"${id === card.finishStart ? ' class="on"' : ''} data-finish="${id}">${label}</button>`,
      )
      .join('')}</span>
<span class="seg aspects" role="group" aria-label="Image shape">
<button type="button" class="on" data-aspect="feed">4:5 Feed</button>
<button type="button" data-aspect="x">16:9 X</button>
<button type="button" data-aspect="wide">1.91:1 LinkedIn</button>
<button type="button" data-aspect="story">9:16 Story</button>
</span>
<span class="swatches" role="group" aria-label="Signal colour">${card.palettes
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
    ...(d.content?.allProjects ?? []),
    ...(d.longestSession ? [d.longestSession.project] : []),
    ...(d.loops ? [d.loops.longest.project] : []),
    ...(d.sessionOfYear ? [d.sessionOfYear.project] : []),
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
    // --- FUN STORY CARDS FIRST (zero spreadsheet soup, every card shareable) ---
    const keycaps = buildKeycaps(d, secrets);
    const hasRealKeys =
      (d.content?.prompts?.topCaveman?.length ?? 0) >= 2 ||
      (d.content?.phrases.find((x) => x.id === 'interrupts')?.count ?? 0) >= 10;
    if (hasRealKeys) {
      cards.push({
        id: 'keyboard',
        cls: 'hw-card',
        share: {
          kind: 'keyboard',
          kicker: 'your 4-key keyboard',
          title: 'You turned frontier AI into a four-button soundboard.',
          hero: keycaps[0]!.legend,
          lede: 'Every other key on your laptop was strictly decorative.',
          keys: keycaps.map((k) => ({ legend: k.legend, legendRedacted: k.legendRedacted, sub: k.sub, hi: k.hi })),
          rows: [],
        },
        body: `<div class="panel">${kicker('your 4-key keyboard')}<h2>You turned frontier AI into a four-button soundboard.</h2>
<div class="macropad">
<div class="mp-bar"><span>MODEL: OP-4 · MACRO PAD // ${d.year}</span><span class="knob" aria-hidden="true"></span></div>
<div class="keygrid">${keycaps
          .map(
            (k) =>
              `<div class="keycap${k.hi ? ' hi' : ''}"><span class="kpip" aria-hidden="true"></span><span class="kleg">${esc(k.legend)}</span><span class="ksub">${esc(k.sub)}</span></div>`,
          )
          .join('')}</div>
</div>
<p class="lede">Every other key on your laptop was strictly decorative.</p>${foot('your actual top mashed commands · automated harness prompts excluded')}</div>`,
      });
    }

    const vQuotes = d.content?.verbatimQuotes ?? [];
    const lThoughts = d.content?.leakedThoughts ?? [];
    if (vQuotes.length > 0 || lThoughts.length > 0) {
      const q0 = vQuotes[0] ?? null;
      const t0 = lThoughts[0] ?? null;
      const q0Red = q0 ? redactText(q0, secrets) : undefined;
      const t0Red = t0 ? redactText(t0, secrets) : undefined;
      cards.push({
        id: 'tape',
        cls: 'hw-card',
        share: {
          kind: 'tape',
          kicker: 'caught on tape · verbatim',
          hero: q0 ?? '',
          heroRedacted: q0 && q0Red !== q0 ? q0Red : undefined,
          lede: t0 ?? undefined,
          ledeRedacted: t0 && t0Red !== t0 ? t0Red : undefined,
          rows: [],
        },
        body: `<div class="panel">${kicker('caught on tape · verbatim')}
<div class="tape-deck"><span class="reel" aria-hidden="true"></span><span class="tape-stat">● PLAYBACK · VERBATIM</span><span class="reel" aria-hidden="true"></span></div>
${q0 ? `<div class="quote-rail"><span class="q-lbl">ACTUALLY TYPED BY YOU</span><p class="q-big" id="tape-q-txt">“${esc(q0)}”</p></div>` : ''}
${t0 ? `<div class="leak-block"><span class="q-lbl">OVERHEARD IN HIDDEN &lt;THINKING&gt;</span><p class="q-leak" id="tape-t-txt">“${esc(t0)}”</p></div>` : ''}
<div class="actions">
${vQuotes.length > 1 ? `<button type="button" id="tape-q-next">↻ Next real quote (1/${vQuotes.length})</button>` : ''}
${lThoughts.length > 1 ? `<button type="button" id="tape-t-next">↻ Next leaked thought (1/${lThoughts.length})</button>` : ''}
</div>
${foot('100% real verbatim excerpts mined locally · never sent off-device')}</div>`,
      });
    }

    if (d.eras && d.eras.length >= 2) {
      cards.push({
        id: 'eras',
        cls: 'hw-card',
        share: {
          kind: 'eras',
          kicker: 'your coding eras',
          title: 'Three phases of questionable judgment.',
          hero: d.eras[0]!.title,
          eras: d.eras,
          rows: [],
        },
        body: `<div class="panel">${kicker('your coding eras')}<h2>Three phases of questionable judgment.</h2>
<ol class="eralist">${d.eras
          .map(
            (e, i) =>
              `<li style="--i:${i}"><span class="era-pill${i === 0 ? ' hi' : ''}">${esc(e.phase)}</span><h3>${esc(e.title)}</h3><p>${esc(e.summary)}</p></li>`,
          )
          .join('')}</ol>
${foot('derived locally from how your models, hours, and tools shifted across the year')}</div>`,
      });
    }

    if (d.models[0] || d.tools[0]) {
      const topM = d.models[0];
      const topT = d.tools[0];
      const bName = topM?.label ?? topT!.label;
      const bShare = topM ? Math.round(topM.share * 100) : Math.round(topT!.share * 100);
      const escN = d.content?.phrases.find((x) => x.id === 'interrupts')?.count ?? 0;
      const uglyN = d.content?.thinking?.calledUgly ?? 0;
      const bBio =
        escN >= 20
          ? `Carried ${bShare}% of your workload while you cut it off mid-sentence ${fmtInt(escN)} times${uglyN >= 5 ? ` and caught it calling its own code ugly in ${fmtInt(uglyN)} sessions` : ''}. Somehow you both kept showing up.`
          : `Carried ${bShare}% of your workload across ${fmtInt(d.totals.sessions)} sessions — always open in another tab waiting for your next "continue."`;
      const rel =
        d.totals.costUSD >= 1000
          ? 'Codependent, unreviewed, billing monthly.'
          : 'Complicated, unsupervised, still running locally.';
      cards.push({
        id: 'buddy',
        cls: 'hw-card',
        share: {
          kind: 'buddy',
          kicker: 'your toxic best friend',
          title: topM ? 'RIDE OR DIE // #1 MODEL' : 'RIDE OR DIE // #1 AGENT',
          hero: bName,
          lede: bBio,
          quip: rel,
          rows: [],
        },
        body: `<div class="panel">${kicker('your toxic best friend')}<div class="big bigword"><span class="n">${esc(bName)}</span></div><p class="lede">${esc(bBio)}</p><div class="oled"><span class="oled-lbl">RELATIONSHIP STATUS</span><p class="oled-head">${esc(rel)}</p></div>${foot('your #1 model / agent by volume this year')}</div>`,
      });
    }

    const hauntedFile = d.content?.topFiles[0] && d.content.topFiles[0].sessions >= 8 ? d.content.topFiles[0] : null;
    const ghostProj = d.content?.abandoned ?? null;
    if (ghostProj || hauntedFile) {
      const realTarget = ghostProj ? ghostProj.name : hauntedFile!.name;
      const redTarget = ghostProj ? 'CLASSIFIED REPO' : redactFileLabel(hauntedFile!.name);
      const awayLede = ghostProj
        ? `${fmtInt(ghostProj.sessions)} sessions of devotion, then silence after ${shortDate(ghostProj.lastSeen)}. You never looked back.`
        : `You crawled back to this file in ${fmtInt(hauntedFile!.sessions)} separate sessions and still aren’t sure what it does.`;
      cards.push({
        id: 'away',
        cls: 'hw-card',
        share: {
          kind: 'away',
          kicker: 'the one that got away',
          title: ghostProj ? 'Cold case · abandoned repo' : 'Cold case · haunted file',
          hero: realTarget,
          heroRedacted: redTarget,
          censorLabel: 'CENSORED IN STEALTH MODE',
          lede: awayLede,
          rows: [],
        },
        body: `<div class="panel">${kicker('the one that got away')}<h2>${ghostProj ? 'Then one day, you vanished.' : 'You could not quit this file.'}</h2><div class="big midword"><span class="n">${esc(realTarget)}</span></div><p class="lede">${esc(awayLede)}</p>${foot('redacted behind a black censor bar automatically when Stealth Mode is on')}</div>`,
      });
    }

    // Local-model years (Ollama, gpt-oss, etc.) report no billed tokens. Showing
    // a hero "0" / "$0" would read as broken, so the token and cost cards only
    // appear when there's a meter to report — the deck leans on the non-zero
    // signals (sessions, replies, rhythm, models, persona) instead.
    if (d.totals.tokens > 0) {
      const equiv = tokenEquivalence(d.totals.tokens, `${d.year}|tokencard`);
      cards.push({
        id: 'tokens',
        share: {
          kind: 'metric',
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
        share: {
          kind: 'metric',
          kicker: 'the damage',
          title: 'The bill you’re glad nobody audited.',
          hero: fmtUSD(d.totals.costUSD),
          lede: `at API list prices${costEq ? ` — ${costEq}` : ''}`,
          rows:
            cachePct !== null
              ? [[`${cachePct}%`, `cache hit rate (${fmtTokens(d.totals.cacheReadTokens)} re-read from cache)`]]
              : [],
        },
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
      cards.push({
        id: 'cost',
        share: {
          kind: 'metric',
          kicker: 'the damage',
          title: 'No price tag this year.',
          hero: 'UNPRICED',
          lede: `cost couldn’t be estimated — ${d.warnings.length} model(s) had no list price`,
          rows: [],
        },
        body: `<div class="panel center">${kicker('the damage')}<h2>No price tag this year.</h2><p class="lede">cost couldn’t be estimated — ${d.warnings.length} model(s) had no list price</p>${foot(`unpriced: ${d.warnings.map((w) => w.model).join(', ')}`)}</div>`,
      });
    }

    const streak = d.totals.longestStreak;
    cards.push({
      id: 'showedup',
      share: {
        kind: 'metric',
        kicker: 'attendance',
        title: 'You showed up.',
        hero: fmtInt(d.totals.sessions),
        lede: `${fmtInt(d.totals.messages)} replies across ${fmtInt(d.totals.activeDays)} active days`,
        quip: streak ? `longest streak: ${streak.days} ${plural(streak.days, 'day')}` : undefined,
        rows: [],
      },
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
      share: {
        kind: 'metric',
        kicker: 'your rhythm',
        title: 'You have a witching hour.',
        hero: hourLabel(d.rhythm.peakHour),
        lede: `busiest day: ${WEEKDAYS[d.rhythm.peakWeekday]!}s${
          d.rhythm.nightsPastMidnight > 0
            ? ` · past midnight on ${fmtInt(d.rhythm.nightsPastMidnight)} ${plural(d.rhythm.nightsPastMidnight, 'night')}`
            : ''
        }`,
        rows: [],
      },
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
        share: {
          kind: 'away',
          kicker: 'the obsessions',
          title: 'Where the year actually went.',
          hero: d.projects[0]!.name,
          heroRedacted: 'PRIMARY REPO',
          censorLabel: 'CENSORED IN STEALTH MODE',
          lede:
            topShare >= 25
              ? `ate ${topShare}% of your entire year across ${fmtInt(d.projects[0]!.sessions)} sessions`
              : `${fmtInt(d.projects[0]!.sessions)} sessions logged in your #1 project`,
          rows: [],
        },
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
      const sharePct = (share: number): string => {
        const p = Math.round(share * 100);
        return share > 0 && p < 1 ? '<1%' : `${p}%`;
      };
      const toolPillMetric = (t: { share: number; sessions: number }): string =>
        t.share > 0 || t.sessions === 0 ? sharePct(t.share) : `${t.sessions} sess`;
      const toolStrip =
        d.tools.length > 1
          ? `<div class="pills">${d.tools.map((t) => `<span class="pill">${esc(t.label)} ${toolPillMetric(t)}</span>`).join('')}</div>`
          : '';
      cards.push({
        id: 'models',
        share: {
          kind: 'metric',
          kicker: 'the cast',
          title: 'Every voice in the room.',
          hero: prettyModel(d.models[0]!.label),
          lede: `${fmtInt(d.modelsTried)} ${plural(d.modelsTried, 'model')} auditioned · ${prettyModel(d.models[0]!.label)} took #1`,
          rows: d.models.slice(1, 3).map((m) => [`${Math.round(m.share * 100)}%`, prettyModel(m.label)]),
        },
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
      const bd = d.biggestDay;
      const byTokens = bd.tokens > 0;
      const value = byTokens ? bd.tokens : bd.messages;
      const median = byTokens ? bd.medianTokens : bd.medianMessages;
      const noun = byTokens ? 'tokens' : 'messages';
      const ratio = median > 0 ? value / median : 0;
      cards.push({
        id: 'bigday',
        share: {
          kind: 'metric',
          kicker: 'the bender',
          title: `Then there was ${formatDate(bd.date)}.`,
          hero: byTokens ? fmtTokens(value) : fmtInt(value),
          lede: `${noun} in a single day${ratio >= 2 ? ` — ${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}× your median day` : ''}`,
          rows: [],
        },
        body: `${echo(shortDate(bd.date))}<div class="panel center">${kicker('the bender')}<h2>Then there was ${esc(formatDate(bd.date))}.</h2>${bigNum(value, byTokens ? 'tok' : 'int')}<p class="lede">${noun} in a single day${
          ratio >= 2 ? ` — <b>${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}×</b> your median day` : ''
        }</p></div>`,
      });
    }

    if (d.longestGap && d.longestGap.days >= 7) {
      cards.push({
        id: 'vanish',
        share: {
          kind: 'metric',
          kicker: 'the disappearance',
          title: 'And then one day — nothing.',
          hero: `${d.longestGap.days} days`,
          lede: `of total silence, ${shortDate(d.longestGap.from)} → ${shortDate(d.longestGap.to)}`,
          rows: [],
        },
        body: `${echo(`${d.longestGap.days}d`)}<div class="panel center">${kicker('the disappearance')}<h2>And then one day — nothing.</h2>${bigNum(d.longestGap.days, 'int')}<p class="lede">days of total silence, <b>${esc(shortDate(d.longestGap.from))}</b> → <b>${esc(shortDate(d.longestGap.to))}</b> — the agents waited</p>${foot('your longest gap between active days · touching grass, presumably')}</div>`,
      });
    }

    const soy = d.sessionOfYear;
    const ls = d.longestSession && d.longestSession.durationMs >= 3_600_000 ? d.longestSession : null;
    if (soy || ls) {
      cards.push({
        id: 'magnum',
        share: {
          kind: 'metric',
          kicker: 'your magnum opus',
          hero: ls ? fmtDuration(ls.durationMs) : fmtInt(soy!.messageCount),
          lede: ls
            ? `your longest sitting — ${fmtInt(ls.replies)} ${plural(ls.replies, 'reply', 'replies')} on ${formatDate(ls.date)}`
            : `${fmtInt(soy!.messageCount)} messages · ${fmtInt(soy!.filesTouched)} files touched`,
          rows: [],
        },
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

    const firstAiJobIdx = d.extras.findIndex(
      (x) => Boolean(x.footnote?.startsWith('improvised by')) && !/movie|film/i.test(x.title ?? ''),
    );
    for (const [i, x] of d.extras.entries()) cards.push(extraCard(x, i, secrets, i === firstAiJobIdx));

    if (d.persona) {
      const pa = d.persona;
      cards.push({
        id: 'persona',
        cls: 'persona',
        share: {
          kind: 'title',
          kicker: `${d.year} · coding archetype`,
          hero: pa.name,
          lede: pa.tagline,
          rows: pa.axes.slice(0, 3).map((a) => [a.value, a.label]),
        },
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
  if (empty) {
    const firstAiJobIdx = d.extras.findIndex(
      (x) => Boolean(x.footnote?.startsWith('improvised by')) && !/movie|film/i.test(x.title ?? ''),
    );
    for (const [i, x] of d.extras.entries()) cards.push(extraCard(x, i, secrets, i === firstAiJobIdx));
  }

  // The share slide sits after the payoff and before the credits, and adopts
  // the accent its position in the rotation would have given it, so the image
  // matches the slide the reader is looking at while they save it.
  const shareCard = empty ? null : shareCardData(d, cards.length % ACCENTS.length, stealthDefault, secrets);
  // The credits slide is pushed below, so the full deck is one longer than now.
  const fullLength = cards.length + (shareCard ? 1 : 0) + 1;
  const reel = reelIds(d, [...cards.map((c) => c.id), 'share']);
  // Full deck by default so nothing is hidden behind a button; pass `{ full: false }`
  // (or `--reel`) to open on the short reel with a "full cut" expand button (skipped on empty years).
  const openReel = opts.full === false;
  const useReel = !empty && openReel && fullLength - reel.size >= 3;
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
      const liveCls = c.id === 'cover' ? ' live' : '';
      return `<section class="card ${c.cls ?? ''}${liveCls}" id="${c.id}"${inReel(c.id)} style="--a:${accent.light};--a-dark:${accent.c}">${c.body}${share}</section>`;
    })
    .join('\n');

  const slideShares = {
    meta: {
      bg: '#F1EEE7',
      ink: '#121316',
      ink2: '#5A5C64',
      year: String(d.year),
      cta: WRAPPED_CMD,
      host: SITE_HOST,
      stealthStart: stealthDefault,
      file: `sessions-wrapped-${d.year}`,
      hours: hourlyProfile(d.rhythm.heat),
      quotes: d.content?.verbatimQuotes ?? [],
      quotesRedacted: (d.content?.verbatimQuotes ?? []).map((q) => redactText(q, secrets)),
      leaks: d.content?.leakedThoughts ?? [],
      leaksRedacted: (d.content?.leakedThoughts ?? []).map((l) => redactText(l, secrets)),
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
<button type="button" id="deck-theme" class="deck-theme" aria-label="Toggle Bone or Slate hardware finish">Finish: Bone</button>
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
:root{--bg:#F1EEE7;--panel:#E5E1D7;--screen:#141518;--screen-ink:#F4F5F7;--screen-muted:#8E94A4;--ink:#121316;--muted:#5A5C64;--faint:#767880;--rule:#121316;--track:rgba(18,19,22,.15);--sig:#FF4500;--key-well:#CCC8BC;--key-side:#D9D5CA;--key-top:#FAF8F3;--mono:ui-monospace,SFMono-Regular,Menlo,monospace;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;--serif:Georgia,"Iowan Old Style",Charter,serif;}
body.slate{--bg:#16181B;--panel:#1E2127;--screen:#0B0C0F;--screen-ink:#F2F4F8;--screen-muted:#858B9B;--ink:#F2F4F8;--muted:#8C92A3;--faint:#656B7A;--rule:#343946;--track:rgba(255,255,255,.12);--sig:#FF5A1F;--key-well:#0B0C0E;--key-side:#23272F;--key-top:#2E333D;}
*{box-sizing:border-box}
html{background:var(--bg);scroll-snap-type:y proximity;overflow-x:clip;}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans);font-size:16px;line-height:1.5;overflow-x:clip;}
main{width:100%;}
.deck-theme{position:fixed;top:24px;right:18px;z-index:8;font-family:var(--mono);font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:7px 12px;border-radius:6px;background:var(--bg);color:var(--ink);border:1.5px solid var(--rule);cursor:pointer;}
.deck-theme:hover{background:var(--sig);color:#FAF8F3;border-color:var(--sig);}
.deck-theme:focus-visible{outline:2px solid var(--sig);outline-offset:2px;}
.card{position:relative;min-height:100svh;display:flex;align-items:center;justify-content:center;scroll-snap-align:start;overflow-x:clip;padding:48px 24px 72px;background:var(--bg);--a:var(--sig);}body.slate .card{--a:var(--a-dark,var(--sig));}
.card.movie-card{background:#FF4500;--ink:#121316;--muted:#381406;--faint:#4A1B08;--rule:#121316;--track:rgba(18,19,22,.22);--a:#121316;}
.card.movie-card .panel{background:#FF4500;}
.panel{position:relative;z-index:1;max-width:740px;width:100%;border:2px solid var(--rule);padding:36px 38px 32px;background:var(--bg);}
.panel::before,.panel::after{content:'';position:absolute;width:8px;height:8px;border-radius:50%;border:1.5px solid var(--rule);background:var(--panel);top:12px;}
.panel::before{left:12px;}.panel::after{right:12px;}
.panel.center{text-align:center;}
.echo{position:absolute;inset:auto -3% -5% auto;z-index:0;font-weight:900;font-size:clamp(8rem,30vw,22rem);line-height:.82;letter-spacing:-.04em;color:color-mix(in srgb,var(--ink) 5.5%,transparent);transform:rotate(-4deg);user-select:none;pointer-events:none;white-space:nowrap;}
.kicker{font-family:var(--mono);font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:.12em;color:var(--a);margin:0 0 14px;padding-bottom:10px;border-bottom:1.5px solid var(--track);}
h1{font-size:clamp(3rem,9vw,5.4rem);font-weight:900;line-height:.94;letter-spacing:-.035em;text-transform:uppercase;margin:14px 0;}
h1 .yr{color:var(--sig);}
h1 span{display:block;}
h2{font-size:clamp(1.6rem,4vw,2.35rem);font-weight:900;letter-spacing:-.025em;line-height:1.12;margin:0 0 18px;text-wrap:balance;}
.big{margin:8px 0 14px;}
.big .n{font-size:clamp(4rem,13vw,8.8rem);font-weight:900;letter-spacing:-.04em;line-height:.98;color:var(--a);}
.big.bigword .n{font-size:clamp(2.3rem,8vw,4.8rem);letter-spacing:-.025em;text-wrap:balance;overflow-wrap:break-word;color:var(--ink);}
.big.midword .n{font-size:clamp(1.8rem,5.5vw,3.1rem);letter-spacing:-.02em;line-height:1.12;text-wrap:balance;overflow-wrap:break-word;color:var(--ink);}
.big.punchline .n{font-size:clamp(1.35rem,4vw,2.05rem);font-weight:800;letter-spacing:-.015em;line-height:1.25;text-wrap:balance;overflow-wrap:break-word;color:var(--ink);}
.lede{font-size:clamp(1.02rem,2vw,1.22rem);color:var(--ink);margin:12px 0 0;text-wrap:balance;}
.lede em,.sl em{color:var(--muted);font-style:normal;}
.lede b{color:var(--a);font-weight:800;}
.foot{font-family:var(--mono);font-size:11px;color:var(--faint);margin:24px 0 0;padding-top:12px;border-top:1px solid var(--track);line-height:1.6;}
.foot a{color:var(--a);text-decoration:none;border-bottom:1px solid var(--a);}
.foot a:hover{border-bottom-color:currentColor;}
.brand{font-family:var(--mono);font-weight:800;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--a);margin:0;}
.hint{font-family:var(--mono);font-size:12px;color:var(--muted);margin-top:28px;}
.chev{display:inline-block;margin-left:6px;animation:bob 1.6s ease-in-out infinite;}
@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(5px)}}
/* Hardware OLED screen, OP-4 4-key macro pad, Tape Monitor, Coding Eras, Badge slot */
.oled{margin:18px 0 0;background:var(--screen);color:var(--screen-ink);border-radius:10px;padding:20px 22px;text-align:left;border:1.5px solid var(--rule);}
.oled-lbl{display:block;font-family:var(--mono);font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#FF6A2B;margin-bottom:8px;}
.oled-head{margin:0 0 6px;font-size:1.2rem;font-weight:800;line-height:1.25;color:var(--screen-ink);}
.oled p{margin:0;font-size:.98rem;color:var(--screen-muted);line-height:1.48;}
.badge-slot{width:92px;height:14px;border-radius:999px;background:var(--panel);border:1.5px solid var(--rule);margin:0 auto 18px;}
.macropad{background:var(--panel);border:1.5px solid var(--rule);border-radius:14px;padding:16px;margin:14px 0;}
.mp-bar{display:flex;align-items:center;justify-content:space-between;font-family:var(--mono);font-size:11px;font-weight:800;color:var(--muted);margin-bottom:14px;}
.knob{width:28px;height:28px;border-radius:50%;background:var(--ink);position:relative;display:inline-block;}
.knob::after{content:'';position:absolute;width:3px;height:11px;background:var(--sig);left:50%;top:3px;transform:translateX(-50%) rotate(35deg);transform-origin:bottom center;border-radius:2px;}
.keygrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;}
.keycap{position:relative;background:var(--key-well);border-radius:12px;padding:4px 4px 7px;text-align:left;}
.keycap::before{content:'';position:absolute;inset:4px 4px 7px;background:var(--key-top);border-radius:9px;border:1px solid var(--track);}
.keycap.hi::before{background:var(--sig);border-color:transparent;}
.keycap .kpip{position:relative;z-index:1;display:block;width:7px;height:7px;border-radius:50%;background:var(--sig);margin:8px 8px 0 auto;}
.keycap.hi .kpip{background:#FAF8F3;}
.keycap .kleg{position:relative;z-index:1;display:block;font-family:var(--mono);font-size:1.15rem;font-weight:900;color:var(--ink);padding:4px 12px 2px;letter-spacing:-.01em;}
.keycap.hi .kleg{color:#FAF8F3;}
.keycap .ksub{position:relative;z-index:1;display:block;font-family:var(--mono);font-size:11px;font-weight:800;color:var(--sig);padding:0 12px 10px;}
.keycap.hi .ksub{color:rgba(250,248,243,.86);}
.tape-deck{background:var(--screen);border-radius:10px;padding:18px 24px;display:flex;align-items:center;justify-content:space-between;margin:6px 0 20px;border:1.5px solid var(--rule);}
.tape-deck .reel{width:46px;height:46px;border-radius:50%;border:3px solid #FF6A2B;position:relative;display:inline-block;}
.tape-deck .reel::after{content:'';position:absolute;inset:12px;border-radius:50%;background:#FF6A2B;}
.tape-stat{font-family:var(--mono);font-size:12px;font-weight:800;letter-spacing:.08em;color:#4ADE80;}
.quote-rail{border-left:6px solid var(--sig);padding:4px 0 4px 18px;text-align:left;margin:0 0 18px;}
.q-lbl{display:block;font-family:var(--mono);font-size:11px;font-weight:800;letter-spacing:.09em;color:var(--muted);margin-bottom:6px;}
.q-big{margin:0;font-size:clamp(1.5rem,3.8vw,2.2rem);font-weight:900;line-height:1.16;letter-spacing:-.02em;color:var(--ink);}
.leak-block{border-top:1.5px solid var(--rule);padding-top:16px;text-align:left;}
.q-leak{margin:0;font-family:var(--serif);font-size:clamp(1.15rem,2.6vw,1.55rem);line-height:1.35;color:var(--ink);}
.eralist{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-direction:column;gap:0;text-align:left;}
.eralist li{border-top:1.5px solid var(--rule);padding:16px 0;}
.era-pill{display:inline-block;font-family:var(--mono);font-size:11px;font-weight:800;padding:3px 8px;border-radius:4px;background:var(--ink);color:var(--bg);margin-bottom:8px;}
.era-pill.hi{background:var(--sig);color:#FAF8F3;}
.eralist h3{margin:0 0 4px;font-size:1.3rem;font-weight:900;letter-spacing:-.02em;}
.eralist p{margin:0;font-size:.95rem;color:var(--muted);}
.statrow{display:flex;gap:32px;flex-wrap:wrap;margin:16px 0 20px;}
.stat{display:flex;flex-direction:column;}
.stat .n{font-size:clamp(2.1rem,5.5vw,3.4rem);font-weight:900;letter-spacing:-.03em;line-height:1.05;color:var(--a);}
.stat .l{font-family:var(--mono);font-size:11px;color:var(--muted);margin-top:4px;text-transform:uppercase;}
.substat{display:flex;align-items:baseline;gap:14px;margin:18px 0 0;padding-top:14px;border-top:1px solid var(--track);text-align:left;}
.panel.center .substat{justify-content:center;}
.substat .sn{font-family:var(--mono);font-size:clamp(1.4rem,3.6vw,2.1rem);font-weight:900;letter-spacing:-.02em;color:var(--a);white-space:nowrap;}
.substat .sl{font-size:.96rem;color:var(--ink);max-width:44ch;}
.badge{display:inline-block;font-family:var(--mono);font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:#FAF8F3;background:var(--sig);border-radius:3px;padding:2px 7px;vertical-align:2px;}
.pills{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;}
.pill{font-family:var(--mono);font-size:11.5px;font-weight:700;color:var(--ink);border:1.5px solid var(--rule);border-radius:6px;padding:4px 10px;}
.rank{list-style:none;margin:6px 0 14px;padding:0;display:flex;flex-direction:column;gap:11px;}
.rank li{display:grid;grid-template-columns:1.6em minmax(7em,14em) 1fr auto;gap:12px;align-items:center;}
.rank .pos{font-family:var(--mono);font-weight:900;font-size:1rem;color:var(--a);text-align:right;}
.rank .rname{font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rank .rtrack{height:12px;background:var(--panel);border:1px solid var(--track);border-radius:2px;overflow:hidden;}
.rank .rfill{display:block;height:100%;background:var(--a);transform-origin:left;}
.rank .rval{font-family:var(--mono);font-size:12px;color:var(--muted);}
.scrollx{overflow-x:auto;margin:8px 0 14px;padding-bottom:4px;}
.hm{display:grid;grid-template-columns:1.2em repeat(24,minmax(14px,1fr));gap:3px;min-width:520px;}
.hm-lbl,.hm-hr{font-family:var(--mono);font-size:9.5px;color:var(--faint);display:flex;align-items:center;}
.hm-hr{justify-content:flex-start;}
.hm-cell{aspect-ratio:1;border-radius:2px;background:color-mix(in srgb,var(--sig) var(--p),var(--panel));}
.hm-cell.pk-row,.hm-cell.pk-col{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ink) 28%,transparent);}
.hm-cell.peak{outline:2px solid var(--ink);outline-offset:-1px;}
.hm-lbl.on,.hm-hr.on{color:var(--sig);font-weight:800;}
.cal{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,10px);gap:3px;width:max-content;}
.cal-cell{width:10px;height:10px;border-radius:2px;background:color-mix(in srgb,var(--sig) var(--p),var(--panel));}
.cal-cell.streak{outline:1.5px solid var(--ink);outline-offset:-1px;}
.axes{display:flex;flex-direction:column;gap:10px;margin:22px auto 0;max-width:460px;}
.axis{display:grid;grid-template-columns:5.5em 1fr auto;gap:12px;align-items:baseline;border-top:1px solid var(--track);padding-top:10px;text-align:left;}
.axis .al{font-family:var(--mono);font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);}
.axis .av{font-weight:700;}
.axis .ax{font-family:var(--mono);font-size:11.5px;font-weight:800;color:var(--a);}
.tagline{margin-top:2px;}
.card.credits .panel{padding:24px 34px 22px;}
.creditlist{margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:7px;}
.creditlist div{display:flex;flex-direction:column;gap:1px;padding-top:6px;border-top:1px solid var(--track);}
.creditlist dt{font-family:var(--mono);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.12em;color:var(--muted);}
.creditlist dd{margin:0;font-size:clamp(1.05rem,2.2vw,1.32rem);font-weight:800;letter-spacing:-.01em;}
/* --- share studio -------------------------------------------------------- */
.card.sharecard{padding:34px 24px 40px;}
.card.sharecard .panel{max-width:860px;padding:22px 28px 20px;}
.card.sharecard h2{font-size:clamp(1.5rem,3.6vw,2.2rem);margin-bottom:8px;}
#wcard{display:block;margin:10px auto 0;max-width:100%;max-height:46svh;width:auto;height:auto;border-radius:8px;border:1.5px solid var(--rule);}
.actions{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:10px;flex-wrap:wrap;}
.actions button{font-family:var(--mono);font-size:10.5px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;padding:8px 13px;border-radius:6px;cursor:pointer;background:var(--bg);color:var(--ink);border:1.5px solid var(--rule);}
.actions button:hover{color:var(--sig);border-color:var(--sig);}
.actions button.primary{background:var(--sig);color:#FAF8F3;border-color:var(--sig);}
.actions button.primary:hover{filter:brightness(1.06);color:#FAF8F3;}
.actions button.on{background:var(--ink);color:var(--bg);border-color:var(--ink);}
.actions button:focus-visible{outline:2px solid var(--sig);outline-offset:2px;}
.seg{display:inline-flex;border:1.5px solid var(--rule);border-radius:6px;overflow:hidden;}
.seg button{border:0;border-radius:0;padding:8px 11px;}
.seg button+button{border-left:1.5px solid var(--rule);}
.seg button.on{background:var(--ink);color:var(--bg);}
.swatches{display:inline-flex;gap:7px;align-items:center;}
.actions .swatches .sw{width:22px;height:22px;padding:0;border-radius:50%;background:var(--c);border:2px solid transparent;box-shadow:inset 0 0 0 1px rgba(0,0,0,.2);transition:transform .15s;}
.actions .swatches .sw:hover{transform:scale(1.16);border-color:transparent;}
.actions .swatches .sw.on{border-color:var(--ink);transform:scale(1.16);}
#wc-flash{font-family:var(--mono);font-size:11px;color:var(--muted);}
/* Per-slide share bar on every card */
.slideshare{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:2;display:flex;gap:8px;}
.slideshare button{font-family:var(--mono);font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:7px 13px;border-radius:6px;cursor:pointer;background:var(--bg);color:var(--ink);border:1.5px solid var(--rule);}
.slideshare button:hover{background:var(--sig);color:#FAF8F3;border-color:var(--sig);}
.slideshare button:focus-visible{outline:2px solid var(--sig);outline-offset:2px;}
.bars{position:fixed;top:0;left:0;right:0;display:flex;gap:4px;padding:6px 14px 0;z-index:5;background:linear-gradient(var(--bg),transparent);}
.bars button{flex:1;height:14px;border:0;padding:0;background:none;cursor:pointer;}
.bars button::before{content:'';display:block;height:3px;border-radius:2px;background:var(--track);transition:background .2s;}
.bars button.past::before,.bars button.on::before{background:var(--sig);}
.bars button:focus-visible{outline:2px solid var(--ink);outline-offset:2px;}
body.reel .card:not([data-reel]),body.reel .bars button:not([data-reel]){display:none;}
.tip{position:fixed;pointer-events:none;background:var(--ink);color:var(--bg);font-family:var(--mono);font-size:11px;padding:4px 7px;border-radius:4px;opacity:0;transform:translate(-50%,-130%);white-space:nowrap;z-index:10;}
.card .panel>*,.card .echo{opacity:0;transform:translateY(14px);transition:opacity .55s ease-out,transform .55s ease-out;}
.card .echo{transform:rotate(-4deg) translateY(20px);transition-duration:.9s;}
.card.live .panel>*,.card.live .echo{opacity:1;transform:translateY(0);}
.card.live .echo{transform:rotate(-4deg);}
.card.live .panel>*:nth-child(2){transition-delay:.06s}
.card.live .panel>*:nth-child(3){transition-delay:.12s}
.card.live .panel>*:nth-child(4){transition-delay:.18s}
.card.live .panel>*:nth-child(5){transition-delay:.24s}
.card.live .panel>*:nth-child(n+6){transition-delay:.3s}
.card.live .rank li,.card.live .substat,.card.live .axis,.card.live .creditlist div,.card.live .eralist li{opacity:0;transform:translateY(10px);animation:rise .45s ease-out forwards;animation-delay:calc(.2s + var(--i,0)*.1s);}
@keyframes rise{to{opacity:1;transform:translateY(0)}}
@media (max-width:640px){.panel{padding:26px 20px;}.rank li{grid-template-columns:1.4em 1fr auto;}.rank .rtrack{display:none;}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;}.card .panel>*,.card .echo,.card.live .rank li,.card.live .substat,.card.live .axis,.card.live .creditlist div,.card.live .eralist li{opacity:1!important;transform:none!important;}}
`;

// Count-up + card reveal + tooltip + stories nav. textContent only — never innerHTML.
const JS = `(function(){
var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function fmt(n,kind){if(kind==='usd')return '$'+Math.round(n).toLocaleString('en-US');if(kind==='tok'){if(n>=1e9)return (n/1e9).toFixed(2)+'B';if(n>=1e6)return (n/1e6).toFixed(1)+'M';if(n>=1e3)return (n/1e3).toFixed(1)+'K';return String(Math.round(n));}return Math.round(n).toLocaleString('en-US');}
function countUp(el){var n=Number(el.getAttribute('data-n'));var kind=el.getAttribute('data-fmt');if(!isFinite(n)||!kind)return;if(reduce){el.textContent=fmt(n,kind);return;}var t0=null;function step(t){if(t0===null)t0=t;var p=Math.min(1,(t-t0)/1200);var e=1-Math.pow(1-p,3);el.textContent=fmt(n*e,kind);if(p<1)requestAnimationFrame(step);}requestAnimationFrame(step);}
var seen=new WeakSet();
var obs=new IntersectionObserver(function(entries){entries.forEach(function(en){if(!en.isIntersecting)return;var card=en.target;card.classList.add('live');dotFor(card.id);if(!seen.has(card)){seen.add(card);card.querySelectorAll('[data-n]').forEach(countUp);}});},{threshold:0.15});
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

// Canvas helpers & Braun Swiss x TE Hardware + Zine Censor Bars renderer.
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
function joinBeat(a,b){if(!b)return a;return /[.!?]$/.test(a)?a+' '+b:a+'. '+b;}

// Shared live state across the scroll deck, share studio, and per-slide exports.
var STEALTH=true,FINISH='bone',ACC_HEX='#FF4500',ACC_DARK='#FF5A1F',QUOTE_IDX=0,LEAK_IDX=0,REDRAW_STUDIO=null;

function hwTheme(fin,accL,accD){
var aL=accL||ACC_HEX||'#FF4500',aD=accD||ACC_DARK||'#FF5A1F';
if(fin==='slate')return {
bg:'#16181B',panel:'#1E2127',screen:'#0B0C0F',ink:'#F2F4F8',muted:'#8C92A3',
rule:'#343946',soft:'rgba(255,255,255,0.10)',accent:aD,
keyWell:'#0B0C0E',keySide:'#23272F',keyTop:'#2E333D',keyInk:'#F2F4F8',keySub:aD,
keyHiSide:'#9E3000',keyHiTop:aD,keyHiInk:'#111214',ledOff:'#2B303A',
screenInk:'#F2F4F8',screenMuted:'#858B9B',screenHi:aD,censorBg:'#08090B',censorInk:aD};
if(fin==='signal')return {
bg:aL,panel:'rgba(18,19,22,0.14)',screen:'#121316',ink:'#121316',muted:'#2C1308',
rule:'#121316',soft:'rgba(18,19,22,0.22)',accent:'#121316',
keyWell:'rgba(18,19,22,0.28)',keySide:'#22242A',keyTop:'#121316',keyInk:'#F4F1EA',keySub:aD,
keyHiSide:'#CFCAC0',keyHiTop:'#F4F1EA',keyHiInk:'#121316',ledOff:'rgba(18,19,22,0.24)',
screenInk:'#F4F1EA',screenMuted:'#999CA6',screenHi:aD,censorBg:'#121316',censorInk:'#F4F1EA'};
return {
bg:'#F1EEE7',panel:'#E5E1D7',screen:'#141518',ink:'#121316',muted:'#5A5C64',
rule:'#121316',soft:'rgba(18,19,22,0.18)',accent:aL,
keyWell:'#CCC8BC',keySide:'#D9D5CA',keyTop:'#FAF8F3',keyInk:'#121316',keySub:aL,
keyHiSide:'#B83200',keyHiTop:aL,keyHiInk:'#FAF8F3',ledOff:'#C9C4B8',
screenInk:'#F4F5F7',screenMuted:'#8D93A3',screenHi:aD,censorBg:'#121316',censorInk:'#F1EEE7'};}

// Braun Swiss hairline frame + registration pins + colophon
function drawHwFrame(c,W,H,T,leftLbl,rightLbl,footNote,cmd,host,S){
var m=Math.round((W>H?32:44)*S),hdrY=m+Math.round((W>H?52:70)*S),ftrY=H-m-Math.round((W>H?76:98)*S);
var padX=m+Math.round((W>H?28:38)*S),innerW=W-padX*2;
c.fillStyle=T.bg;c.fillRect(0,0,W,H);
c.strokeStyle=T.rule;c.lineWidth=2;rrect(c,m,m,W-m*2,H-m*2,0);c.stroke();
// Corner registration screws
var pinOff=m+Math.round(16*S),pins=[[pinOff,pinOff],[W-pinOff,pinOff],[pinOff,H-pinOff],[W-pinOff,H-pinOff]];
for(var p=0;p<4;p++){c.fillStyle=T.panel;c.beginPath();c.arc(pins[p][0],pins[p][1],5*S,0,Math.PI*2);c.fill();
c.strokeStyle=T.rule;c.lineWidth=1.5;c.stroke();}
// Top spec header
c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(m,hdrY);c.lineTo(W-m,hdrY);c.stroke();
var lSz=fitLine(c,leftLbl,innerW*0.58,Math.round((W>H?17:20)*S),800,Math.round(12*S),'mono');
c.font=mono(800,lSz);c.fillStyle=T.ink;c.fillText(leftLbl,padX,hdrY-Math.round((W>H?16:22)*S));
var rSz=fitLine(c,rightLbl,innerW*0.38,lSz,800,Math.round(12*S),'mono');
c.font=mono(800,rSz);c.fillStyle=T.accent;c.fillText(rightLbl,W-padX-c.measureText(rightLbl).width,hdrY-Math.round((W>H?16:22)*S));
// Bottom colophon strip
c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(m,ftrY);c.lineTo(W-m,ftrY);c.stroke();
var nSz=fitLine(c,footNote,innerW,Math.round((W>H?14:17)*S),700,Math.round(11*S),'mono');
c.font=mono(700,nSz);c.fillStyle=T.muted;c.fillText(footNote,padX,ftrY+Math.round((W>H?26:36)*S));
var hSz=Math.round((W>H?16:20)*S);c.font=mono(800,hSz);var hw=host?c.measureText(host).width:0;
var cSz=fitLine(c,cmd,innerW-(hw?hw+20*S:0),Math.round((W>H?18:22)*S),800,Math.round(12*S),'mono');
var botY=H-m-Math.round((W>H?18:24)*S);
c.font=mono(800,cSz);c.fillStyle=T.ink;c.fillText(cmd,padX,botY);
if(host&&padX+c.measureText(cmd).width+14*S<=W-padX-hw){
c.font=mono(800,hSz);c.fillStyle=T.accent;c.fillText(host,W-padX-hw,botY);}
return {m:m,padX:padX,top:hdrY,bot:ftrY,w:innerW};}

function drawBraunDial(c,cx,cy,R,T,hrs,darkDisc){
if(darkDisc){c.fillStyle=T.screen;c.beginPath();c.arc(cx,cy,R,0,Math.PI*2);c.fill();}
else{c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.arc(cx,cy,R,0,Math.PI*2);c.stroke();
c.strokeStyle=T.soft;c.lineWidth=1.5;c.beginPath();c.arc(cx,cy,R*0.62,0,Math.PI*2);c.stroke();}
var arr=hrs&&hrs.length===24?hrs:null;
for(var h=0;h<24;h++){var ang=(h/24)*Math.PI*2-Math.PI/2,v=arr?arr[h]:0.35;
var len=Math.max(6,v*(R-Math.max(22,R*0.24))),r0=Math.max(14,R*0.18);
var isNight=h>=22||h<=4;
c.strokeStyle=isNight?(darkDisc?T.screenHi:T.accent):(darkDisc?'#F4F5F7':T.ink);
c.lineWidth=isNight?Math.max(4,R*0.048):Math.max(2.5,R*0.032);
c.beginPath();c.moveTo(cx+Math.cos(ang)*r0,cy+Math.sin(ang)*r0);
c.lineTo(cx+Math.cos(ang)*(r0+len),cy+Math.sin(ang)*(r0+len));c.stroke();}
c.fillStyle=darkDisc?T.screenHi:T.bg;c.beginPath();c.arc(cx,cy,Math.max(10,R*0.14),0,Math.PI*2);c.fill();
if(!darkDisc){c.strokeStyle=T.rule;c.lineWidth=2;c.stroke();
c.fillStyle=T.accent;c.beginPath();c.arc(cx,cy,Math.max(4,R*0.05),0,Math.PI*2);c.fill();}}

function drawKeycap(c,x,y,w,h,legend,sub,hi,T,S){
var r0=Math.round(14*S),p1=Math.round(5*S),p2=Math.round(10*S);
c.fillStyle=T.keyWell;rrect(c,x,y,w,h,r0);c.fill();
c.fillStyle=hi?T.keyHiSide:T.keySide;rrect(c,x+p1,y+p1,w-p1*2,h-p1*2,Math.max(6,r0-3));c.fill();
c.fillStyle=hi?T.keyHiTop:T.keyTop;rrect(c,x+p2,y+Math.round(8*S),w-p2*2,h-Math.round(22*S),Math.max(5,r0-5));c.fill();
c.strokeStyle=T.soft;c.lineWidth=1.5;c.stroke();
// Tactile LED indicator pip
c.fillStyle=hi?T.keyHiInk:T.accent;c.beginPath();c.arc(x+w-Math.round(26*S),y+Math.round(26*S),Math.max(3.5,5*S),0,Math.PI*2);c.fill();
var legW=w-Math.round(56*S);
var lSz=fitLine(c,legend,legW,Math.round(Math.min(32,h*0.21)*S),900,Math.round(13*S),'mono');
c.font=mono(900,lSz);c.fillStyle=hi?T.keyHiInk:T.keyInk;
c.fillText(legend,x+Math.round(22*S),y+Math.round(h*0.42));
var sSz=fitLine(c,sub,w-Math.round(44*S),Math.round(Math.min(26,h*0.18)*S),800,Math.round(12*S),'mono');
c.font=mono(800,sSz);c.fillStyle=hi?T.keyHiInk:T.keySub;
c.fillText(sub,x+Math.round(22*S),y+h-Math.round(26*S));}

// Zine Sharpie Censor Bar (Stealth Mode = deliberate punk/classified visual)
function drawCensorBar(c,x,y,w,h,label,T,S){
c.save();c.translate(x,y);c.rotate(-0.012);
c.fillStyle=T.censorBg;c.fillRect(0,0,w,h);
var sz=fitLine(c,label,w-28*S,Math.round(Math.min(24,h*0.46)*S),800,Math.round(12*S),'mono');
c.font=mono(800,sz);c.fillStyle=T.censorInk;c.fillText(label,14*S,h*0.66);
c.restore();}

function drawTapeReels(c,x,y,w,h,T,S){
c.fillStyle=T.screen;rrect(c,x,y,w,h,Math.round(12*S));c.fill();
var cy=y+h/2,R=Math.min(h*0.36,w*0.11),rx1=x+w*0.24,rx2=x+w*0.76;
var rs=[rx1,rx2];
for(var i=0;i<2;i++){c.strokeStyle=T.screenHi;c.lineWidth=Math.max(2.5,3.5*S);
c.beginPath();c.arc(rs[i],cy,R,0,Math.PI*2);c.stroke();
c.strokeStyle='#383E4A';c.lineWidth=2;c.beginPath();c.arc(rs[i],cy,R*0.52,0,Math.PI*2);c.stroke();
for(var sp=0;sp<3;sp++){var a=sp*(Math.PI*2/3)+i*0.6;
c.beginPath();c.moveTo(rs[i]+Math.cos(a)*R*0.18,cy+Math.sin(a)*R*0.18);
c.lineTo(rs[i]+Math.cos(a)*R*0.52,cy+Math.sin(a)*R*0.52);c.stroke();}
c.fillStyle=T.screenHi;c.beginPath();c.arc(rs[i],cy,Math.max(5,R*0.14),0,Math.PI*2);c.fill();}
c.strokeStyle=T.screenHi;c.lineWidth=2;c.beginPath();c.moveTo(rx1,cy+R);c.lineTo(rx2,cy+R);c.stroke();
var tLbl='● VERBATIM';var tSz=fitLine(c,tLbl,w*0.34,Math.round(18*S),700,Math.round(12*S),'mono');
c.font=mono(700,tSz);c.fillStyle='#4ADE80';c.fillText(tLbl,x+(w-c.measureText(tLbl).width)/2,cy+tSz*0.35);}

function drawWeekMeter(c,x,y,w,h,weeks,T){
var arr=weeks&&weeks.length?weeks:[0.3,0.5,0.8,0.4,0.9,0.6,0.7,0.5,0.85,0.4,0.65,0.95];
var bw=w/arr.length;
for(var i=0;i<arr.length;i++){var bh=Math.max(3,Math.round(arr[i]*h));
c.fillStyle=arr[i]>0.72?T.accent:arr[i]>0.42?T.ink:T.ledOff;
c.fillRect(x+i*bw,y+h-bh,Math.max(2,bw-3),bh);}}

// --- Master Share Studio (6 original A+C/Zine styles x 3 finishes x 4 aspects) ---
var WCD=null,wcEl=document.getElementById('wcard');
try{var wj=document.getElementById('wcard-data');if(wj)WCD=JSON.parse(wj.textContent);}catch(e){}
if(WCD&&wcEl){(function(){
STEALTH=WCD.stealthStart!==false;FINISH=WCD.finishStart||'bone';
var eqIdx=WCD.eqStart||0,accIdx=WCD.accentStart||0,roastIdx=0,aspect='feed',style=WCD.styleStart||'spec',useRoast=!!(WCD.roasts&&WCD.roasts.length);
function PAL(){return WCD.palettes[accIdx]||WCD.palettes[0];}
function syncAcc(){var P=PAL();ACC_HEX=P.accent;ACC_DARK=P.accentDark;}
syncAcc();
function curRoast(){if(!useRoast||!WCD.roasts||!WCD.roasts.length)return null;
var r=WCD.roasts[roastIdx%WCD.roasts.length];
return {title:STEALTH&&r.titleRedacted?r.titleRedacted:r.title,
line:STEALTH&&r.lineRedacted?r.lineRedacted:r.line,
subline:STEALTH&&r.sublineRedacted?r.sublineRedacted:r.subline,
stamp:r.stamp};}
function roastPair(fbLine,fbSub){var r=curRoast();
if(r)return {title:r.title,line:r.line,sub:r.subline||'',stamp:r.stamp,isAi:true};
return {title:'',line:fbLine,sub:fbSub||'',stamp:'COUNTED LOCALLY · '+WCD.footer[0],isAi:false};}
function activeQuote(){var arr=STEALTH?WCD.quotesRedacted:WCD.quotes;
if(arr&&arr.length)return arr[QUOTE_IDX%arr.length];
return '';}
function activeLeak(){var arr=STEALTH?WCD.leaksRedacted:WCD.leaks;
if(arr&&arr.length)return arr[LEAK_IDX%arr.length];return '';}
function keyLeg(ky){return STEALTH&&ky.legendRedacted?ky.legendRedacted:ky.legend;}
var DIMS={feed:{w:1080,h:1350},x:{w:1600,h:900},wide:{w:1200,h:628},story:{w:1080,h:1920}};

// Style 1: SPEC SHEET — Braun Swiss grid + 24h dial + 44w LED meter + 4 physical keycaps + OLED verdict
function drawSpec(c,W,H,T){
var isWide=W>H,S=isWide?W/1200:1,SP=WCD.spec;
var rp=roastPair(SP.fallbackHeadline,SP.fallbackSub);
var repoTag=STEALTH?'STEALTH ON · CENSORED':'REPO: '+(WCD.topRepo||'LOCAL').toUpperCase();
var F=drawHwFrame(c,W,H,T,'SESSIONS WRAPPED // '+WCD.year,repoTag,(WCD.equivalents[eqIdx]||WCD.footer[0]).toUpperCase(),WCD.footer[1],WCD.host,S);
if(!isWide){
var r1B=F.top+(H>1500?460:404),splitX=Math.round(W*0.60);
c.strokeStyle=T.rule;c.lineWidth=2;
c.beginPath();c.moveTo(F.m,r1B);c.lineTo(W-F.m,r1B);c.moveTo(splitX,F.top);c.lineTo(splitX,r1B);c.stroke();
var lw=splitX-F.padX-22;
var blSz=fitLine(c,SP.bigLabel,lw,18,800,13,'mono');c.font=mono(800,blSz);c.fillStyle=T.accent;c.fillText(SP.bigLabel,F.padX,F.top+36);
var bvSz=fitLine(c,SP.bigVal,lw,154,900,56,'sans');c.font=sans(900,bvSz);c.fillStyle=T.ink;c.fillText(SP.bigVal,F.padX-4,F.top+44+bvSz*0.92);
var tTitle=rp.isAi&&rp.title&&!/movie|film/i.test(rp.title)?rp.title:SP.title;
var ttSz=fitLine(c,tTitle,lw,34,800,20,'sans');c.font=sans(800,ttSz);c.fillStyle=T.ink;c.fillText(tTitle,F.padX,r1B-112);
var m1Sz=fitLine(c,SP.meta1,lw,18,700,13,'mono');c.font=mono(700,m1Sz);c.fillStyle=T.muted;c.fillText(SP.meta1,F.padX,r1B-78);
var m2Sz=fitLine(c,SP.meta2,lw,18,700,13,'mono');c.font=mono(700,m2Sz);c.fillStyle=T.muted;c.fillText(SP.meta2,F.padX,r1B-50);
drawWeekMeter(c,F.padX,r1B-34,lw,24,WCD.weeks,T);
var dCx=splitX+(W-F.m-splitX)/2,dCy=F.top+(r1B-F.top)/2+12,dR=Math.min((W-F.m-splitX)*0.39,(r1B-F.top)*0.35);
c.font=mono(700,16);c.fillStyle=T.muted;c.fillText('24H POLAR DIAL',splitX+22,F.top+36);
drawBraunDial(c,dCx,dCy,dR,T,WCD.hours,false);
// Row 2: 4 Physical Mechanical Keycaps
var r2B=r1B+(H>1500?440:356);
c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(F.m,r2B);c.lineTo(W-F.m,r2B);c.stroke();
c.font=mono(800,17);c.fillStyle=T.muted;c.fillText('02 / MOST-PRESSED COMMAND SWITCHES',F.padX,r1B+36);
var kw=(F.w-20)/2,kh=Math.round((r2B-r1B-84)/2);
for(var k=0;k<4;k++){var ky=WCD.keys[k]||WCD.keys[0];
drawKeycap(c,F.padX+(k%2)*(kw+20),r1B+54+Math.floor(k/2)*(kh+14),kw,kh,keyLeg(ky),ky.count,!!ky.hi,T,1);}
// Row 3: Recessed OLED Verdict Screen + Stealth Censor Bar when topRepo exists
var oY=r2B+24,oH=F.bot-oY-24;
c.fillStyle=T.screen;rrect(c,F.padX,oY,F.w,oH,12);c.fill();
var oLbl=(rp.isAi?'03 / '+rp.stamp.replace(/^—\\s*/,''):'03 / '+WCD.footer[0]).toUpperCase();
var olSz=fitLine(c,oLbl,F.w-56,17,800,12,'mono');c.font=mono(800,olSz);c.fillStyle=T.screenHi;c.fillText(oLbl,F.padX+28,oY+38);
var hlSz=fit(c,rp.line,F.w-56,36,800,22,2,'sans');c.font=sans(800,hlSz);c.fillStyle=T.screenInk;
var hl=wrap(c,rp.line,F.w-56);for(var i=0;i<hl.length;i++)c.fillText(hl[i],F.padX+28,oY+84+i*hlSz*1.16);
if(rp.sub){var subY=oY+88+hl.length*hlSz*1.16;
var sSz=fit(c,rp.sub,F.w-56,22,500,15,3,'mono');c.font=mono(500,sSz);c.fillStyle=T.screenMuted;
var sl=wrap(c,rp.sub,F.w-56);for(var j=0;j<sl.length;j++)if(subY+j*sSz*1.28<oY+oH-14)c.fillText(sl[j],F.padX+28,subY+j*sSz*1.28);}
}else{
var midX=Math.round(W*0.48),lw2=midX-F.padX-Math.round(20*S),rx=midX+Math.round(20*S),rw=W-F.padX-rx;
c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(midX,F.top);c.lineTo(midX,F.bot);c.stroke();
var bl2=fitLine(c,SP.bigLabel,lw2,Math.round(16*S),800,Math.round(11*S),'mono');c.font=mono(800,bl2);c.fillStyle=T.accent;c.fillText(SP.bigLabel,F.padX,F.top+Math.round(30*S));
var bv2=fitLine(c,SP.bigVal,lw2*0.62,Math.round(108*S),900,Math.round(44*S),'sans');c.font=sans(900,bv2);c.fillStyle=T.ink;c.fillText(SP.bigVal,F.padX,F.top+Math.round(38*S)+bv2*0.9);
var dR2=Math.min(lw2*0.18,(F.bot-F.top)*0.22);
drawBraunDial(c,midX-dR2-Math.round(22*S),F.top+dR2+Math.round(34*S),dR2,T,WCD.hours,false);
var tt2=rp.isAi&&rp.title&&!/movie|film/i.test(rp.title)?rp.title:SP.title;
var tt2Sz=fitLine(c,tt2,lw2,Math.round(28*S),800,Math.round(16*S),'sans');c.font=sans(800,tt2Sz);c.fillStyle=T.ink;c.fillText(tt2,F.padX,F.top+Math.round(186*S));
var m1s=fitLine(c,SP.meta1,lw2,Math.round(15*S),700,Math.round(11*S),'mono');c.font=mono(700,m1s);c.fillStyle=T.muted;c.fillText(SP.meta1,F.padX,F.top+Math.round(216*S));
drawWeekMeter(c,F.padX,F.top+Math.round(230*S),lw2,Math.round(24*S),WCD.weeks,T);
var oY2=F.top+Math.round(268*S),oH2=F.bot-oY2-Math.round(16*S);
c.fillStyle=T.screen;rrect(c,F.padX,oY2,lw2,oH2,10);c.fill();
var hl2Sz=fit(c,rp.line,lw2-32*S,Math.round(22*S),800,Math.round(14*S),2,'sans');c.font=sans(800,hl2Sz);c.fillStyle=T.screenInk;
var hl2=wrap(c,rp.line,lw2-32*S);for(var i2=0;i2<hl2.length;i2++)c.fillText(hl2[i2],F.padX+16*S,oY2+Math.round(30*S)+i2*hl2Sz*1.16);
if(rp.sub){var subY2=oY2+Math.round(34*S)+hl2.length*hl2Sz*1.16,subLimit=oY2+oH2-Math.round(34*S);
if(subY2+14*S<subLimit){var s2Sz=fit(c,rp.sub,lw2-32*S,Math.round(15*S),500,Math.round(11*S),2,'mono');c.font=mono(500,s2Sz);c.fillStyle=T.screenMuted;
var sl2=wrap(c,rp.sub,lw2-32*S);for(var j2=0;j2<sl2.length;j2++)if(subY2+j2*s2Sz*1.24<subLimit)c.fillText(sl2[j2],F.padX+16*S,subY2+j2*s2Sz*1.24);}}
var st2=fitLine(c,rp.stamp,lw2-32*S,Math.round(14*S),700,Math.round(11*S),'mono');c.font=mono(700,st2);c.fillStyle=T.screenHi;c.fillText(rp.stamp,F.padX+16*S,oY2+oH2-Math.round(12*S));
c.font=mono(800,Math.round(16*S));c.fillStyle=T.muted;c.fillText('02 / TOP 4 COMMAND SWITCHES',rx,F.top+Math.round(30*S));
var kw2=(rw-Math.round(14*S))/2,kh2=Math.round((F.bot-F.top-Math.round(72*S))/2);
for(var k2=0;k2<4;k2++){var ky2=WCD.keys[k2]||WCD.keys[0];
drawKeycap(c,rx+(k2%2)*(kw2+Math.round(14*S)),F.top+Math.round(46*S)+Math.floor(k2/2)*(kh2+Math.round(12*S)),kw2,kh2,keyLeg(ky2),ky2.count,!!ky2.hi,T,S*0.85);}}}

// Style 2: 4-KEY PAD — Teenage Engineering OP-4 hardware macro pad
function drawKeyboard(c,W,H,T){
var isWide=W>H,S=isWide?W/1200:1;
var F=drawHwFrame(c,W,H,T,'SESSIONS // '+WCD.year+' HARDWARE','YOUR 4-KEY KEYBOARD','YOUR ACTUAL TOP 4 MASHED COMMANDS · COUNTED LOCALLY',WCD.footer[1],WCD.host,S);
var head='You turned frontier AI into a four-button soundboard.';
if(!isWide){
var hSz=fit(c,head,F.w,58,900,32,2,'sans');c.font=sans(900,hSz);c.fillStyle=T.ink;
var hl=wrap(c,head,F.w);for(var i=0;i<hl.length;i++)c.fillText(hl[i],F.padX,F.top+76+i*hSz*1.12);
var trayY=F.top+208,trayH=F.bot-trayY-106;
c.fillStyle=T.panel;rrect(c,F.padX,trayY,F.w,trayH,20);c.fill();c.strokeStyle=T.rule;c.lineWidth=2;c.stroke();
c.font=mono(800,17);c.fillStyle=T.muted;c.fillText('MODEL: OP-4 · MACRO PAD // '+WCD.year,F.padX+28,trayY+52);
// Rotary encoder knob
c.fillStyle=T.ink;c.beginPath();c.arc(F.padX+F.w-54,trayY+48,28,0,Math.PI*2);c.fill();
c.strokeStyle=T.accent;c.lineWidth=4;c.beginPath();c.moveTo(F.padX+F.w-54,trayY+48);c.lineTo(F.padX+F.w-36,trayY+32);c.stroke();
var kw=(F.w-76)/2,kh=Math.round((trayH-128)/2);
for(var k=0;k<4;k++){var ky=WCD.keys[k]||WCD.keys[0];
drawKeycap(c,F.padX+28+(k%2)*(kw+20),trayY+92+Math.floor(k/2)*(kh+18),kw,kh,keyLeg(ky),ky.sub,!!ky.hi,T,1.15);}
var cap='Every other key on your laptop was strictly decorative.';
var cSz=fitLine(c,cap,F.w,30,400,18,'serif');c.font=serif(400,cSz);c.fillStyle=T.muted;c.fillText(cap,F.padX,F.bot-38);
}else{
var lw=Math.round(F.w*0.36),rx=F.padX+lw+Math.round(24*S),rw=F.w-lw-Math.round(24*S);
var hSz2=fit(c,head,lw,Math.round(44*S),900,Math.round(24*S),4,'sans');c.font=sans(900,hSz2);c.fillStyle=T.ink;
var hl2=wrap(c,head,lw);for(var i2=0;i2<hl2.length;i2++)c.fillText(hl2[i2],F.padX,F.top+Math.round(64*S)+i2*hSz2*1.12);
var c2='Every other key on your laptop was strictly decorative.';
var c2Sz=fit(c,c2,lw,Math.round(22*S),400,Math.round(14*S),3,'serif');c.font=serif(400,c2Sz);c.fillStyle=T.muted;
var cl2=wrap(c,c2,lw);for(var j2=0;j2<cl2.length;j2++)c.fillText(cl2[j2],F.padX,F.bot-Math.round(78*S)+j2*c2Sz*1.26);
var tH=F.bot-F.top-Math.round(32*S);
c.fillStyle=T.panel;rrect(c,rx,F.top+Math.round(16*S),rw,tH,16);c.fill();c.strokeStyle=T.rule;c.lineWidth=2;c.stroke();
var kw2=(rw-Math.round(52*S))/2,kh2=Math.round((tH-Math.round(62*S))/2);
for(var k2=0;k2<4;k2++){var ky2=WCD.keys[k2]||WCD.keys[0];
drawKeycap(c,rx+Math.round(18*S)+(k2%2)*(kw2+Math.round(16*S)),F.top+Math.round(36*S)+Math.floor(k2/2)*(kh2+Math.round(14*S)),kw2,kh2,keyLeg(ky2),ky2.sub,!!ky2.hi,T,S*0.9);}}}

// Style 3: CAUGHT ON TAPE — 100% REAL verbatim user quote + REAL leaked <thinking>
function drawTape(c,W,H,T){
var isWide=W>H,S=isWide?W/1200:1,qTxt=activeQuote(),lTxt=activeLeak();
var F=drawHwFrame(c,W,H,T,'SESSIONS // TAPE MONITOR','VERBATIM PLAYBACK','100% REAL LOCAL TRANSCRIPTS · NEVER SENT OFF-DEVICE',WCD.footer[1],WCD.host,S);
if(!isWide){
drawTapeReels(c,F.padX,F.top+24,F.w,H>1500?250:196,T,1);
var qTop=F.top+(H>1500?312:256),qH=lTxt?330:520;
c.fillStyle=T.accent;c.fillRect(F.padX,qTop,12,qH);
c.font=mono(800,18);c.fillStyle=T.muted;c.fillText(qTxt?'ACTUALLY TYPED BY YOU:':'NO QUOTE CAPTURED:',F.padX+32,qTop+24);
var qDisp=qTxt?'\u201c'+qTxt+'\u201d':'No verbatim prompt captured this year.',qSz=fit(c,qDisp,F.w-44,qTxt?70:44,qTxt?900:600,28,4,'sans');
c.font=sans(qTxt?900:600,qSz);c.fillStyle=qTxt?T.ink:T.muted;
var ql=wrap(c,qDisp,F.w-44);for(var i=0;i<ql.length;i++)c.fillText(ql[i],F.padX+32,qTop+80+i*qSz*1.14);
if(lTxt){var lTop=qTop+qH+44;
c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(F.padX,lTop);c.lineTo(W-F.padX,lTop);c.stroke();
c.font=mono(800,18);c.fillStyle=T.accent;c.fillText('OVERHEARD IN HIDDEN <THINKING>:',F.padX,lTop+44);
var lDisp='\u201c'+lTxt+'\u201d',lSz=fit(c,lDisp,F.w,46,400,24,4,'serif');
c.font=serif(400,lSz);c.fillStyle=T.ink;
var ll=wrap(c,lDisp,F.w);for(var j=0;j<ll.length;j++)c.fillText(ll[j],F.padX,lTop+104+j*lSz*1.26);}
if(STEALTH&&WCD.topRepo)drawCensorBar(c,F.padX,F.bot-64,340,38,'REPO CENSORED BY STEALTH',T,0.85);
}else{
var lw=Math.round(F.w*0.36),rx=F.padX+lw+Math.round(28*S),rw=F.w-lw-Math.round(28*S);
drawTapeReels(c,F.padX,F.top+Math.round(22*S),lw,Math.round((F.bot-F.top)*0.48),T,S*0.85);
if(lTxt){c.font=mono(800,Math.round(15*S));c.fillStyle=T.accent;c.fillText('OVERHEARD IN <THINKING>:',F.padX,F.top+Math.round((F.bot-F.top)*0.60));
var lD='\u201c'+lTxt+'\u201d',lS=fit(c,lD,lw,Math.round(24*S),400,Math.round(15*S),4,'serif');
c.font=serif(400,lS);c.fillStyle=T.ink;var ll2=wrap(c,lD,lw);
for(var j2=0;j2<ll2.length;j2++)c.fillText(ll2[j2],F.padX,F.top+Math.round((F.bot-F.top)*0.69)+j2*lS*1.24);}
c.fillStyle=T.accent;c.fillRect(rx,F.top+Math.round(22*S),Math.round(10*S),F.bot-F.top-Math.round(44*S));
c.font=mono(800,Math.round(16*S));c.fillStyle=T.muted;c.fillText(qTxt?'ACTUALLY TYPED BY YOU:':'NO QUOTE CAPTURED:',rx+Math.round(26*S),F.top+Math.round(44*S));
var qD2=qTxt?'\u201c'+qTxt+'\u201d':'No verbatim prompt captured this year.',qS2=fit(c,qD2,rw-Math.round(30*S),Math.round((qTxt?52:34)*S),qTxt?900:600,Math.round(20*S),4,'sans');
c.font=sans(qTxt?900:600,qS2);c.fillStyle=qTxt?T.ink:T.muted;var ql2=wrap(c,qD2,rw-Math.round(30*S));
for(var i2=0;i2<ql2.length;i2++)c.fillText(ql2[i2],rx+Math.round(26*S),F.top+Math.round(98*S)+i2*qS2*1.15);}}

// Style 4: MOVIE POSTER — Respects selected finish (Bone / Slate / Signal) & roast toggle
function drawMovie(c,W,H,T){
var isWide=W>H,S=isWide?W/1200:1,MV=WCD.movie;
var useAiMv=useRoast&&MV.aiTitle;
var rTag=useAiMv&&MV.stamp?MV.stamp.replace(/^—\\s*/,'').toUpperCase():'COUNTED LOCALLY · '+WCD.year;
var F=drawHwFrame(c,W,H,T,'ON THE FLY // YEAR AS A FILM',rTag,'STATS ONLY · ZERO TRANSCRIPT PROSE SENT',WCD.footer[1],WCD.host,S);
var dSz=fitLine(c,MV.director,F.w,Math.round((isWide?17:20)*S),800,Math.round(12*S),'mono');
c.font=mono(800,dSz);c.fillStyle=T.ink;c.fillText(MV.director,F.padX,F.top+Math.round((isWide?36:52)*S));
var titleTxt=useAiMv?MV.aiTitle:MV.title;
var quoteTxt=useAiMv&&MV.aiQuote?MV.aiQuote:MV.quote;
var tSz=fit(c,titleTxt,F.w,Math.round((isWide?66:H>1500?112:96)*S),900,Math.round((isWide?32:44)*S),isWide?2:4,'sans');
c.font=sans(900,tSz);c.fillStyle=T.ink;
var tl=wrap(c,titleTxt,F.w),y=F.top+Math.round((isWide?108:158)*S);
for(var i=0;i<tl.length;i++){c.fillText(tl[i],F.padX,y);y+=tSz*1.04;}
var boxY=Math.max(y+Math.round(14*S),F.bot-Math.round((isWide?196:390)*S)),boxH=Math.round((isWide?126:226)*S);
c.fillStyle=T.screen;rrect(c,F.padX,boxY,F.w,boxH,14);c.fill();
c.font=mono(800,Math.round((isWide?16:19)*S));c.fillStyle=T.screenHi;
c.fillText('\u2605\u2605\u2605\u2605\u2605  \u201cUNSUPERVISED MASTERPIECE\u201d',F.padX+Math.round(28*S),boxY+Math.round((isWide?36:48)*S));
var qSz=fit(c,quoteTxt,F.w-Math.round(56*S),Math.round((isWide?24:34)*S),400,Math.round((isWide?15:20)*S),3,'serif');
c.font=serif(400,qSz);c.fillStyle=T.screenInk;
var ql=wrap(c,quoteTxt,F.w-Math.round(56*S));
for(var j=0;j<ql.length;j++)c.fillText(ql[j],F.padX+Math.round(28*S),boxY+Math.round((isWide?74:102)*S)+j*qSz*1.28);
var c1Sz=fitLine(c,MV.cast,F.w,Math.round((isWide?15:18)*S),800,Math.round(11*S),'mono');
c.font=mono(800,c1Sz);c.fillStyle=T.ink;c.fillText(MV.cast,F.padX,F.bot-Math.round((isWide?42:68)*S));
var c2Sz=fitLine(c,MV.rating,F.w,c1Sz,700,Math.round(11*S),'mono');
c.font=mono(700,c2Sz);c.fillStyle=T.muted;c.fillText(MV.rating,F.padX,F.bot-Math.round((isWide?16:34)*S));}

// Style 5: JOB TITLE — Badge-notched Personnel Card + OLED "HR REFUSED TO SIGN"
function drawJobTitle(c,W,H,T){
var isWide=W>H,S=isWide?W/1200:1,JT=WCD.jobTitle;
var rp=roastPair(JT.headline,JT.sub);
var titleTxt=rp.isAi&&rp.title&&!/movie|film/i.test(rp.title)?rp.title:JT.title;
var F=drawHwFrame(c,W,H,T,'SESSIONS // PERSONNEL FILE','UNOFFICIAL PROMOTION',rp.stamp.toUpperCase(),WCD.footer[1],WCD.host,S);
var sW=Math.round(130*S),sH=Math.round(22*S);
c.fillStyle=T.panel;rrect(c,(W-sW)/2,F.top+Math.round(22*S),sW,sH,11);c.fill();c.strokeStyle=T.rule;c.lineWidth=2;c.stroke();
var kY=F.top+Math.round((isWide?76:106)*S);
c.font=mono(800,Math.round((isWide?17:20)*S));c.fillStyle=T.accent;c.fillText('EFFECTIVE IMMEDIATELY · NEW TITLE',F.padX,kY);
var tSz=fit(c,titleTxt,F.w,Math.round((isWide?58:H>1500?98:84)*S),900,Math.round((isWide?28:38)*S),isWide?2:3,'sans');
c.font=sans(900,tSz);c.fillStyle=T.ink;
var tl=wrap(c,titleTxt,F.w),y=kY+Math.round((isWide?56:88)*S);
for(var i=0;i<tl.length;i++){c.fillText(tl[i],F.padX,y);y+=tSz*1.06;}
var repReserve=Math.round((isWide?50:84)*S);
var oY=Math.min(Math.max(y+Math.round(12*S),F.bot-Math.round((isWide?196:388)*S)),F.bot-repReserve-Math.round((isWide?110:190)*S));
var oH=Math.max(Math.round((isWide?96:176)*S),F.bot-oY-repReserve);
c.fillStyle=T.screen;rrect(c,F.padX,oY,F.w,oH,14);c.fill();
c.font=mono(800,Math.round((isWide?15:18)*S));c.fillStyle=T.screenHi;
c.fillText('ROLE SUMMARY // HR REFUSED TO SIGN',F.padX+Math.round(28*S),oY+Math.round((isWide?32:42)*S));
var comb=joinBeat(rp.line,rp.sub);
var maxLines=Math.max(2,Math.floor((oH-Math.round((isWide?54:84)*S))/Math.round((isWide?24:36)*S)));
var dSz=fit(c,comb,F.w-Math.round(56*S),Math.round((isWide?21:30)*S),600,Math.round((isWide?13:17)*S),maxLines,'sans');
c.font=sans(600,dSz);c.fillStyle=T.screenInk;
var dl=wrap(c,comb,F.w-Math.round(56*S)),dStart=oY+Math.round((isWide?62:88)*S);
for(var j=0;j<dl.length;j++)if(dStart+j*dSz*1.28<oY+oH-Math.round(14*S))c.fillText(dl[j],F.padX+Math.round(28*S),dStart+j*dSz*1.28);
var repSz=fitLine(c,JT.reports,F.w,Math.round((isWide?15:18)*S),700,Math.round(11*S),'mono');
c.font=mono(700,repSz);c.fillStyle=T.muted;c.fillText(JT.reports,F.padX,F.bot-Math.round((isWide?18:34)*S));}

// Style 6: TOXIC BEST FRIEND — Braun 24h polar dial avatar + buddy-comedy tribute
function drawBuddy(c,W,H,T){
var isWide=W>H,S=isWide?W/1200:1,BD=WCD.buddy;
var F=drawHwFrame(c,W,H,T,'SESSIONS // BUDDY REPORT','TOXIC BEST FRIEND','YOUR #1 MODEL OF '+WCD.year+' · COUNTED LOCALLY',WCD.footer[1],WCD.host,S);
var avR=Math.round((isWide?86:124)*S),avCx=F.padX+avR,avCy=F.top+avR+Math.round((isWide?32:64)*S);
drawBraunDial(c,avCx,avCy,avR,T,WCD.hours,true);
var nx=avCx+avR+Math.round(36*S),nw=W-F.padX-nx;
c.font=mono(800,Math.round((isWide?16:19)*S));c.fillStyle=T.accent;c.fillText(BD.kicker,nx,avCy-Math.round((isWide?38:52)*S));
var nSz=fit(c,BD.name,nw,Math.round((isWide?64:86)*S),900,Math.round(30*S),2,'sans');
c.font=sans(900,nSz);c.fillStyle=T.ink;var nl=wrap(c,BD.name,nw);
for(var i=0;i<nl.length;i++)c.fillText(nl[i],nx,avCy+Math.round((isWide?18:24)*S)+i*nSz*1.04);
var sSz=fitLine(c,BD.status,nw,Math.round((isWide?15:18)*S),700,Math.round(12*S),'mono');
c.font=mono(700,sSz);c.fillStyle=T.muted;c.fillText(BD.status,nx,avCy+Math.round((isWide?60:78)*S));
var divY=avCy+avR+Math.round((isWide?26:52)*S);
c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(F.m,divY);c.lineTo(W-F.m,divY);c.stroke();
var bSz=fit(c,BD.bio,F.w,Math.round((isWide?26:38)*S),400,Math.round((isWide?16:22)*S),isWide?3:6,'serif');
c.font=serif(400,bSz);c.fillStyle=T.ink;var bl=wrap(c,BD.bio,F.w);
for(var j=0;j<bl.length;j++)c.fillText(bl[j],F.padX,divY+Math.round((isWide?44:74)*S)+j*bSz*1.36);
var relH=Math.round((isWide?86:118)*S),relY=F.bot-relH-Math.round((isWide?18:30)*S);
c.fillStyle=T.panel;rrect(c,F.padX,relY,F.w,relH,12);c.fill();
c.font=mono(800,Math.round((isWide?14:17)*S));c.fillStyle=T.accent;c.fillText('RELATIONSHIP STATUS',F.padX+Math.round(24*S),relY+Math.round((isWide?30:40)*S));
var rSz=fitLine(c,BD.relation,F.w-Math.round(48*S),Math.round((isWide?24:31)*S),800,Math.round(15*S),'sans');
c.font=sans(800,rSz);c.fillStyle=T.ink;c.fillText(BD.relation,F.padX+Math.round(24*S),relY+relH-Math.round((isWide?20:28)*S));}

function draw(){
syncAcc();
var dm=DIMS[aspect]||DIMS.feed,DPR=2,W=dm.w,H=dm.h;
wcEl.width=W*DPR;wcEl.height=H*DPR;
var c=wcEl.getContext('2d');if(!c)return;
c.setTransform(DPR,0,0,DPR,0,0);c.textBaseline='alphabetic';
var T=hwTheme(FINISH,ACC_HEX,ACC_DARK);
if(style==='keyboard')drawKeyboard(c,W,H,T);
else if(style==='tape')drawTape(c,W,H,T);
else if(style==='movie')drawMovie(c,W,H,T);
else if(style==='title')drawJobTitle(c,W,H,T);
else if(style==='buddy')drawBuddy(c,W,H,T);
else drawSpec(c,W,H,T);}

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
var b=document.getElementById('wc-roast-next');if(b)b.textContent='\u21bb Another award ('+(roastIdx+1)+'/'+WCD.roasts.length+')';
var t=document.getElementById('wc-roast');if(t)t.textContent='\u21bb Tagline instead of roast';draw();flash('Swapped award.');});
on('wc-quote-next',function(){if(!WCD.quotes||WCD.quotes.length<2)return;QUOTE_IDX=(QUOTE_IDX+1)%WCD.quotes.length;
var qTxt=WCD.quotes[QUOTE_IDX];var tEl=document.getElementById('tape-q-txt');if(tEl)tEl.textContent='\u201c'+qTxt+'\u201d';
var tBtn=document.getElementById('tape-q-next');if(tBtn)tBtn.textContent='\u21bb Next real quote ('+(QUOTE_IDX+1)+'/'+WCD.quotes.length+')';
var b=document.getElementById('wc-quote-next');if(b)b.textContent='\u21bb Next real quote ('+(QUOTE_IDX+1)+'/'+WCD.quotes.length+')';
draw();flash('Swapped real quote.');});
on('wc-stealth',function(){STEALTH=!STEALTH;var b=document.getElementById('wc-stealth');
if(b){b.classList.toggle('on',STEALTH);b.textContent=STEALTH?'Stealth: ON (censor bars)':'Stealth: OFF (showing repos)';}
draw();flash(STEALTH?'Private repo names censored.':'Showing repo names.');});
on('wc-eq',function(){eqIdx=(eqIdx+1)%WCD.equivalents.length;draw();flash('Swapped the comparison.');});
document.querySelectorAll('.styles button').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.styles button').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');style=b.getAttribute('data-style')||'spec';draw();});});
document.querySelectorAll('.finishes button').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.finishes button').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');FINISH=b.getAttribute('data-finish')||'bone';
document.body.classList.toggle('slate',FINISH==='slate');
var dt=document.getElementById('deck-theme');if(dt)dt.textContent=FINISH==='slate'?'Finish: Slate':'Finish: Bone';
draw();});});
document.querySelectorAll('.aspects button').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.aspects button').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');aspect=b.getAttribute('data-aspect')||'feed';draw();});});
var slide=document.getElementById('share');
document.querySelectorAll('.swatches .sw').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.swatches .sw').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');accIdx=Number(b.getAttribute('data-acc'))||0;syncAcc();
if(slide)slide.style.setProperty('--a',PAL().c);
draw();flash(PAL().name+'.');});});
var dtBtn=document.getElementById('deck-theme');
if(dtBtn)dtBtn.addEventListener('click',function(){
var isSlate=document.body.classList.toggle('slate');
FINISH=isSlate?'slate':'bone';dtBtn.textContent=isSlate?'Finish: Slate':'Finish: Bone';
document.querySelectorAll('.finishes button').forEach(function(o){o.classList.toggle('on',o.getAttribute('data-finish')===FINISH);});
draw();});
REDRAW_STUDIO=draw;
draw();
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(draw);})();}
else{
var dtOnly=document.getElementById('deck-theme');
if(dtOnly)dtOnly.addEventListener('click',function(){
var isSlate=document.body.classList.toggle('slate');
FINISH=isSlate?'slate':'bone';dtOnly.textContent=isSlate?'Finish: Slate':'Finish: Bone';});}

// --- per-slide full-graphic Braun/TE posters (every card shareable!) -------
var SS=null;
try{var sj=document.getElementById('slide-shares');if(sj)SS=JSON.parse(sj.textContent);}catch(e){}
if(SS&&!WCD)STEALTH=SS.meta.stealthStart!==false;

// Live cycle buttons right on the Caught On Tape slide (synced with Share Studio)
var tqBtn=document.getElementById('tape-q-next'),ttBtn=document.getElementById('tape-t-next');
if(tqBtn&&SS&&SS.meta.quotes&&SS.meta.quotes.length>1){tqBtn.addEventListener('click',function(){
QUOTE_IDX=(QUOTE_IDX+1)%SS.meta.quotes.length;
var el=document.getElementById('tape-q-txt');if(el)el.textContent='\u201c'+SS.meta.quotes[QUOTE_IDX]+'\u201d';
tqBtn.textContent='\u21bb Next real quote ('+(QUOTE_IDX+1)+'/'+SS.meta.quotes.length+')';
var wb=document.getElementById('wc-quote-next');if(wb)wb.textContent='\u21bb Next real quote ('+(QUOTE_IDX+1)+'/'+SS.meta.quotes.length+')';
if(REDRAW_STUDIO)REDRAW_STUDIO();});}
if(ttBtn&&SS&&SS.meta.leaks&&SS.meta.leaks.length>1){ttBtn.addEventListener('click',function(){
LEAK_IDX=(LEAK_IDX+1)%SS.meta.leaks.length;
var el=document.getElementById('tape-t-txt');if(el)el.textContent='\u201c'+SS.meta.leaks[LEAK_IDX]+'\u201d';
ttBtn.textContent='\u21bb Next leaked thought ('+(LEAK_IDX+1)+'/'+SS.meta.leaks.length+')';
if(REDRAW_STUDIO)REDRAW_STUDIO();});}

function slideCanvas(id){
var sh=SS&&SS.slides[id];if(!sh)return null;var M=SS.meta;
var W=1080,H=1350,DPR=2,cv=document.createElement('canvas');
cv.width=W*DPR;cv.height=H*DPR;var c=cv.getContext('2d');if(!c)return null;
c.setTransform(DPR,0,0,DPR,0,0);c.textBaseline='alphabetic';
var kind=sh.kind||'metric';
var T=hwTheme(FINISH,ACC_HEX,ACC_DARK);
var kickerTxt=(STEALTH&&sh.titleRedacted?sh.titleRedacted:sh.kicker).toUpperCase();
var hero=STEALTH&&sh.heroRedacted?sh.heroRedacted:sh.hero;
var lede=STEALTH&&sh.ledeRedacted?sh.ledeRedacted:sh.lede;
var quip=STEALTH&&sh.quipRedacted?sh.quipRedacted:sh.quip;
var sRows=STEALTH&&sh.rowsRedacted?sh.rowsRedacted:sh.rows;
var footNote=(sh.note?sh.note:'SESSIONS WRAPPED '+M.year+' · COUNTED LOCALLY').toUpperCase();
var F=drawHwFrame(c,W,H,T,'SESSIONS WRAPPED // '+M.year,kickerTxt,footNote,M.cta,M.host,1);

if(kind==='keyboard'&&sh.keys&&sh.keys.length){
var hSz=fit(c,sh.title||hero,F.w,58,900,32,2,'sans');c.font=sans(900,hSz);c.fillStyle=T.ink;
var hl=wrap(c,sh.title||hero,F.w);for(var i=0;i<hl.length;i++)c.fillText(hl[i],F.padX,F.top+76+i*hSz*1.12);
var trayY=F.top+208,trayH=F.bot-trayY-106;
c.fillStyle=T.panel;rrect(c,F.padX,trayY,F.w,trayH,20);c.fill();c.strokeStyle=T.rule;c.lineWidth=2;c.stroke();
c.font=mono(800,17);c.fillStyle=T.muted;c.fillText('MODEL: OP-4 · MACRO PAD // '+M.year,F.padX+28,trayY+52);
c.fillStyle=T.ink;c.beginPath();c.arc(F.padX+F.w-54,trayY+48,28,0,Math.PI*2);c.fill();
var kw=(F.w-76)/2,kh=Math.round((trayH-128)/2);
for(var k=0;k<Math.min(4,sh.keys.length);k++){var ky=sh.keys[k];
var kLeg=STEALTH&&ky.legendRedacted?ky.legendRedacted:ky.legend;
drawKeycap(c,F.padX+28+(k%2)*(kw+20),trayY+92+Math.floor(k/2)*(kh+18),kw,kh,kLeg,ky.sub,!!ky.hi,T,1.15);}
if(lede){var cSz=fitLine(c,lede,F.w,30,400,18,'serif');c.font=serif(400,cSz);c.fillStyle=T.muted;c.fillText(lede,F.padX,F.bot-38);}
return cv;}

if(kind==='tape'){
var qArr=STEALTH?M.quotesRedacted:M.quotes,lArr=STEALTH?M.leaksRedacted:M.leaks;
var qShow=(qArr&&qArr.length)?qArr[QUOTE_IDX%qArr.length]:hero;
var lShow=(lArr&&lArr.length)?lArr[LEAK_IDX%lArr.length]:(lede||'');
drawTapeReels(c,F.padX,F.top+24,F.w,196,T,1);
var qTop=F.top+256,qH=lShow?330:520;
c.fillStyle=T.accent;c.fillRect(F.padX,qTop,12,qH);
c.font=mono(800,18);c.fillStyle=T.muted;c.fillText(qShow?'ACTUALLY TYPED BY YOU:':'NO QUOTE CAPTURED:',F.padX+32,qTop+24);
var qD=qShow?'\u201c'+qShow+'\u201d':'No verbatim prompt captured this year.',qSz=fit(c,qD,F.w-44,qShow?70:44,qShow?900:600,28,4,'sans');
c.font=sans(qShow?900:600,qSz);c.fillStyle=qShow?T.ink:T.muted;
var ql=wrap(c,qD,F.w-44);for(var qi=0;qi<ql.length;qi++)c.fillText(ql[qi],F.padX+32,qTop+80+qi*qSz*1.14);
if(lShow){var lTop=qTop+qH+44;c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(F.padX,lTop);c.lineTo(W-F.padX,lTop);c.stroke();
c.font=mono(800,18);c.fillStyle=T.accent;c.fillText('OVERHEARD IN HIDDEN <THINKING>:',F.padX,lTop+44);
var lD='\u201c'+lShow+'\u201d',lSz=fit(c,lD,F.w,46,400,24,4,'serif');c.font=serif(400,lSz);c.fillStyle=T.ink;
var ll=wrap(c,lD,F.w);for(var li=0;li<ll.length;li++)c.fillText(ll[li],F.padX,lTop+104+li*lSz*1.26);}
return cv;}

if(kind==='eras'&&sh.eras&&sh.eras.length){
c.fillStyle=T.ink;c.font=sans(900,56);c.fillText('Three phases of',F.padX,F.top+78);
c.fillStyle=T.accent;c.fillText('questionable judgment.',F.padX,F.top+142);
var eTop=F.top+196,eH=Math.round((F.bot-eTop)/sh.eras.length);
for(var ei=0;ei<sh.eras.length;ei++){var er=sh.eras[ei],ey=eTop+ei*eH;
c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(F.m,ey);c.lineTo(W-F.m,ey);c.stroke();
c.fillStyle=ei===0?T.accent:T.ink;rrect(c,F.padX,ey+24,230,34,6);c.fill();
c.fillStyle=ei===0?'#FAF8F3':T.bg;c.font=mono(800,17);c.fillText(er.phase,F.padX+14,ey+47);
var etSz=fitLine(c,er.title,F.w,40,900,24,'sans');c.font=sans(900,etSz);c.fillStyle=T.ink;c.fillText(er.title,F.padX,ey+104);
var esSz=fit(c,er.summary,F.w,25,500,17,3,'sans');c.font=sans(500,esSz);c.fillStyle=T.muted;
var el=wrap(c,er.summary,F.w);for(var ej=0;ej<el.length;ej++)c.fillText(el[ej],F.padX,ey+146+ej*esSz*1.32);}
return cv;}

if(kind==='buddy'){
var avR=118,avCx=F.padX+avR,avCy=F.top+avR+56;
drawBraunDial(c,avCx,avCy,avR,T,M.hours,true);
var nx=avCx+avR+36,nw=W-F.padX-nx;
c.font=mono(800,19);c.fillStyle=T.accent;c.fillText(sh.title||'RIDE OR DIE',nx,avCy-44);
var nSz=fit(c,hero,nw,82,900,32,2,'sans');c.font=sans(900,nSz);c.fillStyle=T.ink;
var nl=wrap(c,hero,nw);for(var bi=0;bi<nl.length;bi++)c.fillText(nl[bi],nx,avCy+24+bi*nSz*1.04);
var dY=avCy+avR+48;c.strokeStyle=T.rule;c.lineWidth=2;c.beginPath();c.moveTo(F.m,dY);c.lineTo(W-F.m,dY);c.stroke();
if(lede){var bSz=fit(c,lede,F.w,36,400,22,6,'serif');c.font=serif(400,bSz);c.fillStyle=T.ink;
var bl=wrap(c,lede,F.w);for(var bj=0;bj<bl.length;bj++)c.fillText(bl[bj],F.padX,dY+70+bj*bSz*1.36);}
if(quip){var rY=F.bot-144;c.fillStyle=T.panel;rrect(c,F.padX,rY,F.w,114,12);c.fill();
c.font=mono(800,17);c.fillStyle=T.accent;c.fillText('RELATIONSHIP STATUS',F.padX+24,rY+38);
var rSz=fitLine(c,quip,F.w-48,30,800,17,'sans');c.font=sans(800,rSz);c.fillStyle=T.ink;c.fillText(quip,F.padX+24,rY+86);}
return cv;}

if(kind==='movie'){
c.font=mono(800,20);c.fillStyle=T.ink;c.fillText('A '+M.year+' TERMINAL PRODUCTION',F.padX,F.top+54);
var mSz=fit(c,hero.toUpperCase(),F.w,98,900,40,4,'sans');c.font=sans(900,mSz);c.fillStyle=T.ink;
var ml=wrap(c,hero.toUpperCase(),F.w),my=F.top+164;
for(var mi=0;mi<ml.length;mi++){c.fillText(ml[mi],F.padX,my);my+=mSz*1.06;}
if(lede){var oY=Math.max(my+28,F.bot-340),oH=230;
c.fillStyle=T.screen;rrect(c,F.padX,oY,F.w,oH,14);c.fill();
c.font=mono(800,19);c.fillStyle=T.screenHi;c.fillText('\u2605\u2605\u2605\u2605\u2605  CRITIC PULL-QUOTE',F.padX+28,oY+46);
var lSz=fit(c,lede,F.w-56,34,400,20,3,'serif');c.font=serif(400,lSz);c.fillStyle=T.screenInk;
var ll=wrap(c,lede,F.w-56);for(var mj=0;mj<ll.length;mj++)c.fillText(ll[mj],F.padX+28,oY+104+mj*lSz*1.28);}
return cv;}

// Generic Braun Swiss x TE Hardware poster (metric, away w/ censor bar, title, award)
var y=F.top+64;
if(kind==='title'){c.fillStyle=T.panel;rrect(c,(W-130)/2,F.top+24,130,20,10);c.fill();c.strokeStyle=T.rule;c.lineWidth=2;c.stroke();y=F.top+104;}
if(sh.title){var ts=fit(c,sh.title,F.w,36,800,22,2,'sans');c.font=sans(800,ts);c.fillStyle=T.muted;
var tl=wrap(c,sh.title,F.w);for(var ti=0;ti<tl.length;ti++){c.fillText(tl[ti],F.padX,y);y+=ts*1.2;}y+=14;}
if(STEALTH&&sh.censorLabel&&sh.heroRedacted){
drawCensorBar(c,F.padX,y,Math.min(F.w,580),82,sh.censorLabel,T,1.1);y+=118;
}else{
var hs=fit(c,hero,F.w,hero.length<=8?176:86,900,38,3,'sans');c.font=sans(900,hs);c.fillStyle=hero.length<=8?T.accent:T.ink;
var hl2=wrap(c,hero,F.w);for(var hi2=0;hi2<hl2.length;hi2++){y+=hs*1.04;c.fillText(hl2[hi2],F.padX,y);}y+=28;}
if(lede){var ls2=fit(c,lede,F.w,36,600,22,4,'sans');c.font=sans(600,ls2);c.fillStyle=T.ink;
var ll2=wrap(c,lede,F.w);for(var li2=0;li2<ll2.length;li2++){y+=ls2*1.26;c.fillText(ll2[li2],F.padX,y);}}
if(quip){y+=22;if(STEALTH&&sh.quipRedacted&&sh.quipRedacted.indexOf('REDACTED')>=0){
drawCensorBar(c,F.padX,y,F.w,54,quip,T,0.95);y+=76;
}else{var qs2=fit(c,quip,F.w,28,400,19,3,'serif');c.font=serif(400,qs2);c.fillStyle=T.muted;
var ql2=wrap(c,quip,F.w);for(var qi2=0;qi2<ql2.length;qi2++){y+=qs2*1.3;c.fillText(ql2[qi2],F.padX,y);}}}
if(sRows&&sRows.length){var rTop=Math.max(y+30,F.bot-sRows.length*116-24);
for(var ri=0;ri<Math.min(3,sRows.length);ri++){var ry=rTop+ri*110;if(ry+96>F.bot)break;
c.strokeStyle=T.soft;c.lineWidth=1.5;c.beginPath();c.moveTo(F.m,ry);c.lineTo(W-F.m,ry);c.stroke();
var r0Sz=fitLine(c,sRows[ri][0],220,46,900,24,'mono');c.font=mono(900,r0Sz);c.fillStyle=ri===0?T.accent:T.ink;c.fillText(sRows[ri][0],F.padX,ry+66);
var r1Sz=fit(c,sRows[ri][1],F.w-248,26,600,17,2,'sans');c.font=sans(600,r1Sz);c.fillStyle=T.ink;
var r1l=wrap(c,sRows[ri][1],F.w-248);for(var rj=0;rj<r1l.length;rj++)c.fillText(r1l[rj],F.padX+244,ry+54+rj*r1Sz*1.24);}}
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
