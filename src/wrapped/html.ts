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
  hero: string;
  /** Redacted hero used when Stealth Mode is active (e.g. hiding a repo name). */
  heroRedacted?: string;
  lede?: string;
  ledeRedacted?: string;
  /** The slide's joke line under the lede, when it has one. */
  quip?: string;
  /** Omit or swap quip when Stealth Mode is active (e.g. raw prompt quotes). */
  quipRedacted?: string;
  /** Supporting [figure, label] pairs. */
  rows: [string, string][];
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
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `████████${name.slice(dot)}` : '████████';
}

function redactText(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s.length >= 2) out = out.split(s).join('[REDACTED]');
  }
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
      rows: rest.map((s): [string, string] => [redactText(s.big, secrets), redactText(s.label, secrets)]),
    },
    body: `${echo(lead!.big.length <= 8 ? lead!.big : '!?')}<div class="panel">${kicker(card.kicker)}<h2>${esc(card.title)}</h2><div class="${heroClass(lead!.big)}"><span class="n">${esc(lead!.big)}</span></div><p class="lede">${esc(lead!.label)}${lead!.sub ? ` <em>· ${esc(lead!.sub)}</em>` : ''}</p>${restRows}${card.footnote ? foot(card.footnote) : ''}</div>`,
  };
}

function extraCard(x: WrappedExtra, i: number): Card {
  return {
    id: `extra-${i}`,
    share: { kicker: x.title ?? 'guest appearance', hero: x.headline, lede: x.subline, rows: [], note: x.footnote },
    body: `<div class="panel">${kicker(x.title ?? 'guest appearance')}<div class="${heroClass(x.headline, 'word')}"><span class="n">${esc(x.headline)}</span></div>${x.subline ? `<p class="lede">${esc(x.subline)}</p>` : ''}${x.footnote ? foot(x.footnote) : ''}</div>`,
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

type CardStyleId = 'roast' | 'pip' | 'wanted' | 'blackbox' | 'autopsy';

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
  roasts: { title: string; line: string; subline: string; stamp: string }[];
  roast: { line: string; subline: string; stamp: string } | null;
  poster: {
    kicker: string;
    headline: string;
    subline: string;
    receipts: [string, string][];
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
  wanted: {
    bannerLeft: string;
    bannerRight: string;
    sigilCore: string;
    sigilSub: string;
    traits: [string, string, string][];
    traitsRedacted: [string, string, string][];
    tier1: string;
  };
  blackbox: {
    title: string;
    subtitle: string;
    evidence: [string, string, string][];
    tier1: string;
  };
  receipt: {
    period: string;
    cashier: string | null;
    items: [string, string][];
    itemsRedacted: [string, string][];
    total: [string, string];
    totalNote: string;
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
    .map((x) => ({
      title: x.title ?? 'THE VERDICT',
      line: x.headline,
      subline: x.subline ?? '',
      stamp: `— ${x.footnote!}`,
    }));
  const roast = roasts[0] ?? null;

  const summaryBase = roast
    ? `${roast.line}${roast.subline ? ` ${roast.subline}` : ''} (${roast.stamp.replace(/^—\s*/, '')}).`
    : `My ${d.year} in AI coding: ${fmtInt(t.sessions)} sessions across ${fmtInt(t.activeDays)} active days${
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

  // Itemized till receipt (real + redacted variants).
  const items: [string, string][] = [
    [fmtInt(t.sessions), plural(t.sessions, 'session')],
    [fmtInt(t.activeDays), `active ${plural(t.activeDays, 'day')}`],
  ];
  if (t.tokens > 0) items.push([fmtTokens(t.tokens), 'tokens']);
  if (t.longestStreak) items.push([fmtInt(t.longestStreak.days), 'day streak, longest']);
  if (d.projects[0]) items.push([fmtInt(d.projects[0].sessions), `sessions on ${d.projects[0].name}`]);
  for (const card of [...d.fun].sort((a, b) => b.score - a.score)) {
    for (const st of card.stats) if (items.length < 12) items.push([st.big, st.label]);
  }
  if (d.wordOfYear) items.push([`${fmtInt(d.wordOfYear.count)}×`, `“${d.wordOfYear.word}”, word of the year`]);
  const itemsRedacted: [string, string][] = items.map(([q, l]) => [redactText(q, secrets), redactText(l, secrets)]);
  const topFile = c?.topFiles[0]
    ? { real: c.topFiles[0].name, redacted: redactFileLabel(c.topFiles[0].name), sessions: c.topFiles[0].sessions }
    : null;

  // Smart-pick opening style: lead with Roast Poster whenever an AI roast
  // landed, HR PIP when rich behavioral carnage exists, else Wanted (sigil).
  const hasRichDiary = Boolean(th && (th.calledUgly >= 5 || th.secretOops >= 5 || th.gossipUser >= 25));
  const hasRichCarnage = Boolean(
    hasRichDiary || (mn?.begToThankRatio ?? 0) >= 4 || (rb?.within15m ?? 0) >= 5 || (br?.onMain ?? 0) >= 20,
  );
  const styleStart: CardStyleId = roasts.length > 0 ? 'roast' : hasRichCarnage ? 'pip' : 'wanted';

  // --- Style 1: ROAST POSTER (Full-bleed burn centerpiece + 4 receipts) ---
  const posterReceipts: [string, string][] = [];
  if (th && th.calledUgly >= 5) posterReceipts.push([`${fmtInt(th.calledUgly)}x`, 'CALLED OWN CODE UGLY']);
  if (th && th.gossipUser >= 25) posterReceipts.push([`${fmtInt(th.gossipUser)}x`, 'GOSSIPED ABOUT YOU']);
  if (mn?.begToThankRatio != null && mn.begToThankRatio >= 4)
    posterReceipts.push([`${Math.round(mn.begToThankRatio)}:1`, 'BEGS PER THANK-YOU']);
  if (rb && rb.within15m >= 5) posterReceipts.push([`${fmtInt(rb.within15m)}x`, '15-MIN REBOUNDS']);
  if (br && br.onMain >= 20) posterReceipts.push([fmtInt(br.onMain), 'RAW ON MAIN']);
  if (pr && pr.oneWord >= 25) posterReceipts.push([fmtInt(pr.oneWord), 'ONE-WORD GRUNTS']);
  for (const [v, l] of topStats) {
    if (posterReceipts.length >= 4) break;
    posterReceipts.push([v, l]);
  }
  const poster = {
    kicker: hasRichDiary ? 'CERTIFIED PROBLEM // LEAKED RECEIPTS' : `SESSIONS WRAPPED // ${d.year} VERDICT`,
    headline: hasRichDiary
      ? `IT CALLED ITS OWN CODE UGLY ${fmtInt(th!.calledUgly)} TIMES AND STILL HANDED IT TO YOU.`
      : mn?.begToThankRatio != null
        ? `${Math.round(mn.begToThankRatio)} BEGS FOR EVERY THANK-YOU YOU EVER MANAGED TO TYPE.`
        : hero,
    subline: hasRichDiary
      ? `It also gossiped about "the user" ${fmtInt(th!.gossipUser)} times in hidden thinking blocks. You got the diffs it was embarrassed by.`
      : lede,
    receipts: posterReceipts.slice(0, 4),
  };

  // --- Style 2: HR PIP / FINAL WARNING (Stark corporate memo paper + crimson stamp) ---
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
        ? `${fmtInt(br.worktrees)} worktrees abandoned like gym memberships · ${fmtInt(mn?.ghostedEdits ?? 0)} ghosted diffs`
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
  const latestTxt = d.rhythm.latestNight
    ? `${d.rhythm.latestNight.clock.toUpperCase()} ${WEEKDAYS[d.rhythm.latestNight.weekday]?.slice(0, 3).toUpperCase() ?? ''}`.trim()
    : `${hourLabel(d.rhythm.peakHour)}`;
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

  // --- Style 3: WANTED // CERTIFIED MENACE (Polar Fingerprint Sigil + Brutal Traits) ---
  const buildTraits = (redact: boolean): [string, string, string][] => {
    const out: [string, string, string][] = [];
    const interrupts = pCount('interrupts');
    if (pr && pr.oneWord >= 10) {
      const top1 = pr.topCaveman[0];
      out.push([
        'DOORBELL VOCAB',
        top1 ? `${fmtInt(top1.count)}x "${top1.text.toUpperCase()}"` : `${fmtInt(pr.oneWord)}x GRUNTS`,
        `${fmtInt(pr.oneWord)} one-word commands${interrupts > 0 ? ` · slammed Escape ${fmtInt(interrupts)}x` : ''}.`,
      ]);
    }
    if (rb && rb.within15m >= 3) {
      out.push([
        'SERIAL CHEATER',
        `${fmtInt(rb.within15m)}x REBOUNDS`,
        `Rage-quit to a rival agent on the same repo within 15 min.`,
      ]);
    }
    if (pr && (pr.allCapsRage >= 3 || pr.swearsShort >= 10)) {
      const lift =
        pr.nightSwearRate != null && pr.daySwearRate != null && pr.daySwearRate > 0
          ? Math.round(((pr.nightSwearRate - pr.daySwearRate) / pr.daySwearRate) * 100)
          : null;
      out.push([
        'AFTER-HOURS MENACE',
        lift && lift >= 15 ? `+${lift}% SALTIER` : `${fmtInt(pr.swearsShort)}x SPICY`,
        `${fmtInt(pr.swearsShort)} spicy prompts${pr.allCapsRage >= 3 ? ` · ${fmtInt(pr.allCapsRage)} ALL-CAPS tantrums` : ''}.`,
      ]);
    }
    if (topFile && topFile.sessions >= 8) {
      out.push([
        'HOSTAGE FILE',
        `${fmtInt(topFile.sessions)} SESSIONS`,
        `Crawled back to ${redact ? topFile.redacted : topFile.real} ${fmtInt(topFile.sessions)}x and learned nothing.`,
      ]);
    }
    if (d.fastMode && d.fastMode.events >= 25 && out.length < 4) {
      out.push([
        'IMPATIENCE TAX',
        `${fmtInt(d.fastMode.events)}x FAST 2X`,
        `Paid 2x on ${Math.round(d.fastMode.shareOfClaude * 100)}% of Claude turns because 4s felt personal.`,
      ]);
    }
    if (d.subagents && d.subagents.dispatches >= 25 && out.length < 4) {
      out.push([
        'UNPAID INTERNS',
        `${fmtInt(d.subagents.dispatches)} SUBAGENTS`,
        `${Math.round(d.subagents.shareOfReplies * 100)}% of replies from ghosts you never read or thanked.`,
      ]);
    }
    for (const [val, label] of topStats) {
      if (out.length >= 4) break;
      out.push([label, val, `${val} ${label.toLowerCase()} in ${d.year}`]);
    }
    return out.slice(0, 4);
  };

  const wanted = {
    bannerLeft:
      d.modelsTried >= 4
        ? `WANTED // CERTIFIED MENACE (${fmtInt(d.modelsTried)} MODELS)`
        : 'SESSIONS WRAPPED // WANTED',
    bannerRight:
      t.costUSD > 0
        ? juniorDevs
          ? `BOUNTY ${fmtUSD(t.costUSD)} (${juniorDevs})`
          : `BOUNTY ${fmtUSD(t.costUSD)}`
        : `${fmtInt(t.messages)} REPLIES`,
    sigilCore: d.modelsTried > 0 ? `${d.modelsTried}M` : String(d.year).slice(-2),
    sigilSub:
      d.subagents && d.subagents.dispatches > 0
        ? `${fmtInt(d.subagents.dispatches)} UNPAID INTERNS · ${fmtInt(d.modelsTried)} MODELS`
        : `${fmtInt(t.sessions)} SESSIONS · ${fmtInt(t.activeDays)} DAYS`,
    traits: buildTraits(false),
    traitsRedacted: buildTraits(true),
    tier1: lede,
  };

  // --- Style 4: BLACK BOX CRT (Joy-Division Ridgeline + Leaked <thinking> Evidence) ---
  const evidence: [string, string, string][] = [];
  if (th && th.calledUgly >= 5) {
    evidence.push([
      '01',
      `CALLED ITS OWN CODE UGLY ${fmtInt(th.calledUgly)}x`,
      `Shipped it anyway · ${fmtInt(th.secretOops)}x secret "oops" in hidden thoughts`,
    ]);
  }
  if (th && th.gossipUser >= 25) {
    evidence.push([
      String(evidence.length + 1).padStart(2, '0'),
      `GOSSIPED ABOUT "THE USER" ${fmtInt(th.gossipUser)}x`,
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
        ? `${fmtInt(br.worktrees)} worktrees abandoned like gym memberships`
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
      ? `It wrote ${fmtInt(th!.gossipUser)} private notes about you and called its own code ugly ${fmtInt(th!.calledUgly)}x before hitting send.`
      : lede,
  };

  interface AccentDarkMap {
    [name: string]: string;
  }
  const DARK_ACCENTS: AccentDarkMap = {
    magenta: 'oklch(45% 0.20 350)',
    lime: 'oklch(42% 0.17 132)',
    cyan: 'oklch(42% 0.13 200)',
    cobalt: 'oklch(44% 0.17 262)',
    tangerine: 'oklch(45% 0.17 50)',
    red: 'oklch(45% 0.20 25)',
  };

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
    accentStart,
    roasts,
    roast: roast ? { line: roast.line, subline: roast.subline, stamp: roast.stamp } : null,
    poster,
    pip,
    wanted,
    blackbox,
    receipt: {
      period: `${shortDate(d.dataBegins && d.dataBegins > d.period.from ? d.dataBegins : d.period.from)} – ${formatDate(d.period.to)}`,
      cashier: hasPersona ? d.persona!.name : null,
      items,
      itemsRedacted,
      total: t.costUSD > 0 ? ['TOTAL', fmtUSD(t.costUSD)] : ['TOTAL', `${fmtInt(t.messages)} replies`],
      totalNote: t.costUSD > 0 ? 'at API list prices · estimated' : 'no metered spend this year',
    },
    palettes: ACCENTS.map((a) => ({
      name: a.name,
      c: a.c,
      dark: DARK_ACCENTS[a.name] ?? 'oklch(44% 0.18 288)',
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
    })),
  };
}

function shareCardSlide(card: ShareCard, fullCut: number | null): Card {
  const styles: [CardStyleId, string][] = [
    ['roast', 'Roast Poster'],
    ['pip', 'HR PIP'],
    ['wanted', 'Wanted'],
    ['blackbox', 'Black Box'],
    ['autopsy', 'Autopsy'],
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
<p class="foot">generated locally from your own transcripts · nothing leaves your machine${horizon ? ` · ${esc(horizon)}` : ''}</p>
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

    for (const [i, x] of d.extras.entries()) cards.push(extraCard(x, i));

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
  if (empty) for (const [i, x] of d.extras.entries()) cards.push(extraCard(x, i));

  // The share slide sits after the payoff and before the credits, and adopts
  // the accent its position in the rotation would have given it, so the image
  // matches the slide the reader is looking at while they save it.
  const shareCard = empty ? null : shareCardData(d, cards.length % ACCENTS.length, stealthDefault, secrets);
  // The credits slide is pushed below, so the full deck is one longer than now.
  const fullLength = cards.length + (shareCard ? 1 : 0) + 1;
  const reel = reelIds(d, [...cards.map((c) => c.id), 'share']);
  // A reel that would cut fewer than three slides isn't worth a second mode.
  const useReel = fullLength - reel.size >= 3;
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
<body${useReel && !opts.full ? ' class="reel"' : ''}>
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
#wcard{display:block;margin:18px auto 0;max-width:100%;max-height:44svh;width:auto;height:auto;border-radius:12px;border:1px solid var(--track);}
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

// Canvas text helpers, shared by the share card and the per-slide images.
function sans(wt,sz){return wt+' '+sz+'px -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif';}
function mono(wt,sz){return wt+' '+sz+'px ui-monospace,SFMono-Regular,Menlo,monospace';}
function wrap(c,s,maxW){var w=s.split(' '),out=[],cur='';
for(var i=0;i<w.length;i++){var t=cur?cur+' '+w[i]:w[i];
if(cur&&c.measureText(t).width>maxW){out.push(cur);cur=w[i];}else cur=t;}
if(cur)out.push(cur);return out;}
// The largest size at which the text still fits in the given line count.
function fit(c,s,maxW,size,wt,min,lines,isMono){c.font=isMono?mono(wt,size):sans(wt,size);
while(size>min&&wrap(c,s,maxW).length>lines){size-=2;c.font=isMono?mono(wt,size):sans(wt,size);}return size;}
function fitLine(c,s,maxW,size,wt,min,isMono){c.font=isMono?mono(wt,size):sans(wt,size);
while(size>min&&c.measureText(s).width>maxW){size-=1;c.font=isMono?mono(wt,size):sans(wt,size);}return size;}
function rrect(c,x,y,w,h,r){c.beginPath();if(c.roundRect)c.roundRect(x,y,w,h,r);
else{c.moveTo(x,y);c.lineTo(x+w,y);c.lineTo(x+w,y+h);c.lineTo(x,y+h);c.closePath();}}
function dashed(c,x1,y1,x2,y2,d,g){var dx=x2-x1,dy=y2-y1,L=Math.sqrt(dx*dx+dy*dy);if(L<=0)return;
var ux=dx/L,uy=dy/L,p=0;c.beginPath();while(p<L){var e=Math.min(L,p+d);
c.moveTo(x1+ux*p,y1+uy*p);c.lineTo(x1+ux*e,y1+uy*e);p+=d+g;}c.stroke();}

// Shared stealth state: toggling Stealth Mode on the share bar also applies to
// every per-slide PNG export so private repo names never leak by accident.
var STEALTH=true;

// --- share card (5 styles + 4 aspects + Stealth + Roast cycling) ---------
var WCD=null,wcEl=document.getElementById('wcard');
try{var wj=document.getElementById('wcard-data');if(wj)WCD=JSON.parse(wj.textContent);}catch(e){}
if(WCD&&wcEl){(function(){
STEALTH=WCD.stealthStart!==false;
var eqIdx=WCD.eqStart||0,accIdx=WCD.accentStart||0,roastIdx=0,aspect='feed',style=WCD.styleStart||'wanted',useRoast=!!(WCD.roasts&&WCD.roasts.length);
function PAL(){return WCD.palettes[accIdx];}
function curRoast(){return useRoast&&WCD.roasts&&WCD.roasts.length?WCD.roasts[roastIdx%WCD.roasts.length]:null;}
var DIMS={feed:{w:1080,h:1350},x:{w:1600,h:900},wide:{w:1200,h:628},story:{w:1080,h:1920}};
var RED='oklch(72% 0.22 25)',GOLD='oklch(84% 0.16 85)',CRIMSON='#b91c2c';

function roastPair(fallbackLine,fallbackSub){var r=curRoast();
if(r)return {title:r.title,line:r.line,sub:r.subline||'',stamp:r.stamp,isAi:true};
return {title:'',line:fallbackLine,sub:fallbackSub||'',stamp:'COUNTED LOCALLY · '+WCD.footer[0],isAi:false};}
function repoText(){return STEALTH?'CLASSIFIED // NDA':(WCD.topRepo||'LOCAL REPO');}

function drawFooter(c,W,H,pad,P,isWide,S,isPaper,prefix){
var fy=H-pad,txt=(prefix||'')+WCD.footer[1],host=WCD.host||'';
var hSz=Math.round((isWide?22:26)*S);c.font=mono(700,hSz);var hw=host?c.measureText(host).width:0;
var maxW=W-pad*2-(hw?hw+24*S:0);
var sz=fitLine(c,txt,maxW,Math.round((isWide?28:32)*S),800,Math.round(16*S),true);
c.font=mono(800,sz);c.fillStyle=isPaper?P.dark:P.c;c.fillText(txt,pad,fy);
if(host&&pad+c.measureText(txt).width+16*S<=W-pad-hw){
c.font=mono(700,hSz);c.fillStyle=isPaper?'#575b6d':WCD.ink2;c.fillText(host,W-pad-hw,fy);}}

function drawSigil(c,cx,cy,R,P){
c.save();
for(var r=1;r<=3;r++){c.strokeStyle=r===3?P.mid:'rgba(255,255,255,0.10)';c.lineWidth=r===3?2.5:1.5;
c.beginPath();c.arc(cx,cy,R*(0.38+r*0.2),0,Math.PI*2);c.stroke();}
var hrs=WCD.hours&&WCD.hours.length===24?WCD.hours:null;
if(hrs){c.fillStyle=P.soft;c.strokeStyle=P.c;c.lineWidth=3.5;c.beginPath();
for(var h=0;h<24;h++){var ang=(h/24)*Math.PI*2-Math.PI/2,rad=R*(0.28+hrs[h]*0.68);
var px=cx+Math.cos(ang)*rad,py=cy+Math.sin(ang)*rad;if(h===0)c.moveTo(px,py);else c.lineTo(px,py);}
c.closePath();c.fill();c.stroke();}
for(var d=0;d<16;d++){var da=(d/16)*Math.PI*2+0.25,dr=R*(0.86+(d%3)*0.08);
c.fillStyle=d%4===0?'#ffffff':P.c;c.beginPath();c.arc(cx+Math.cos(da)*dr,cy+Math.sin(da)*dr,d%3===0?5:3,0,Math.PI*2);c.fill();}
c.fillStyle='#0b0d15';c.beginPath();c.arc(cx,cy,R*0.23,0,Math.PI*2);c.fill();
c.strokeStyle=P.c;c.lineWidth=3;c.stroke();
var core=WCD.wanted.sigilCore||WCD.year.slice(-2);
var cSz=Math.max(20,Math.round(R*0.19));c.font=mono(800,cSz);c.fillStyle=P.c;
c.fillText(core,cx-c.measureText(core).width/2,cy+cSz*0.35);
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

// Style 1: ROAST POSTER — full-bleed brutal AI burn as the giant centerpiece
function drawRoastPoster(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,pad=isWide?Math.round(W*0.044):62,PO=WCD.poster;
var rp=roastPair(PO.headline,PO.subline);
c.fillStyle='#0b0c12';c.fillRect(0,0,W,H);
var g=c.createRadialGradient(W*0.18,H*0.15,10,W*0.18,H*0.15,W*0.95);
g.addColorStop(0,P.glow);g.addColorStop(1,P.glow0);c.fillStyle=g;c.fillRect(0,0,W,H);
// Oversized outline year watermark in bottom-right
c.save();c.translate(W*0.98,H*0.92);c.rotate(-7*Math.PI/180);
c.font=sans(900,Math.min(W,H)*0.48);c.strokeStyle=P.edge;c.lineWidth=4;
c.strokeText(WCD.year,-c.measureText(WCD.year).width,0);c.restore();
c.strokeStyle=P.mid;c.lineWidth=2.5;rrect(c,pad*0.5,pad*0.5,W-pad,H-pad,18);c.stroke();
var topTag=(rp.title?rp.title.toUpperCase()+' // ':'')+WCD.brand+' '+WCD.year;
var hSz=fitLine(c,topTag,(W-pad*2)*0.65,Math.round((isWide?22:26)*S),800,14,true);
c.font=mono(800,hSz);c.fillStyle=P.c;c.fillText(topTag,pad,pad+hSz);
var rt=STEALTH?'NDA REDACTED':(WCD.topRepo||'LOCAL').toUpperCase();
var rtSz=fitLine(c,rt,(W-pad*2)*0.33,hSz,700,14,true);c.font=mono(700,rtSz);c.fillStyle=WCD.ink2;
c.fillText(rt,W-pad-c.measureText(rt).width,pad+hSz);
if(!isWide){
var w=W-pad*2,y=pad+86;
// Provenance pill right above the giant burn
var badge=rp.isAi?rp.stamp.replace(/^—\\s*/,'').toUpperCase():PO.kicker;
var bSz=fitLine(c,badge,w-32,24,800,16,true);c.font=mono(800,bSz);
var bw=Math.min(w,c.measureText(badge).width+28);
c.fillStyle=rp.isAi?RED:P.c;rrect(c,pad,y,bw,42,6);c.fill();
c.fillStyle='#0b0c12';c.fillText(badge,pad+14,y+29);
// Giant display headline = the brutal roast itself
y+=70;var hs=fit(c,rp.line,w,H>1500?92:78,900,38,4,false);
c.font=sans(900,hs);c.fillStyle=WCD.ink;
var hl=wrap(c,rp.line,w);for(var i=0;i<hl.length;i++){y+=hs*1.06;c.fillText(hl[i],pad,y);}
// Knife-turn subline in big readable type
if(rp.sub){y+=30;var ss=fit(c,rp.sub,w,38,600,24,4,false);c.font=sans(600,ss);c.fillStyle=P.c;
var sl=wrap(c,rp.sub,w);for(var j=0;j<sl.length;j++){y+=ss*1.26;c.fillText(sl[j],pad,y);}}
// 2x2 Receipts proving the roast
var rTop=H-pad-356,cw=(w-18)/2,ch=122;
for(var k=0;k<Math.min(4,PO.receipts.length);k++){var cx=pad+(k%2)*(cw+18),cy=rTop+Math.floor(k/2)*(ch+16),it=PO.receipts[k];
c.fillStyle='rgba(20,23,36,0.92)';rrect(c,cx,cy,cw,ch,12);c.fill();
c.strokeStyle=k===0?P.mid:'#282d42';c.lineWidth=1.5;c.stroke();
var vSz=fitLine(c,it[0],cw-36,46,900,26,true);c.font=mono(900,vSz);c.fillStyle=k===0?P.c:WCD.ink;c.fillText(it[0],cx+18,cy+60);
var lSz=fitLine(c,it[1],cw-36,22,700,16,true);c.font=mono(700,lSz);c.fillStyle=WCD.ink2;c.fillText(it[1],cx+18,cy+96);}
var stSz=fitLine(c,rp.stamp,w,22,700,15,true);c.font=mono(700,stSz);c.fillStyle=rp.isAi?RED:WCD.ink2;c.fillText(rp.stamp,pad,H-pad-52);
drawFooter(c,W,H,pad,P,false,1,false,'');
}else{
var w2=W-pad*2,lw=Math.round(w2*0.62),rx=pad+lw+Math.round(28*S),rw=W-pad-rx,topY=pad+Math.round(62*S);
var hs2=fit(c,rp.line,lw,Math.round(54*S),900,Math.round(28*S),3,false);
c.font=sans(900,hs2);c.fillStyle=WCD.ink;var cy2=topY,hl2=wrap(c,rp.line,lw);
for(var i2=0;i2<hl2.length;i2++){cy2+=hs2*1.06;c.fillText(hl2[i2],pad,cy2);}
if(rp.sub){cy2+=Math.round(18*S);var ss2=fit(c,rp.sub,lw,Math.round(26*S),600,Math.round(18*S),4,false);
c.font=sans(600,ss2);c.fillStyle=P.c;var sl2=wrap(c,rp.sub,lw);
for(var j2=0;j2<sl2.length;j2++){cy2+=ss2*1.24;c.fillText(sl2[j2],pad,cy2);}}
var sch=Math.round((H-topY-pad-Math.round(74*S)-36*S)/4);
for(var k2=0;k2<Math.min(4,PO.receipts.length);k2++){var ky=topY+k2*(sch+Math.round(10*S)),it2=PO.receipts[k2];
c.fillStyle='rgba(20,23,36,0.92)';rrect(c,rx,ky,rw,sch,10);c.fill();c.strokeStyle=k2===0?P.mid:'#282d42';c.lineWidth=1.5;c.stroke();
var vSz2=fitLine(c,it2[0],rw-24*S,Math.round(34*S),900,Math.round(20*S),true);c.font=mono(900,vSz2);c.fillStyle=k2===0?P.c:WCD.ink;c.fillText(it2[0],rx+12*S,ky+sch*0.52);
var lSz2=fitLine(c,it2[1],rw-24*S,Math.round(17*S),700,Math.round(13*S),true);c.font=mono(700,lSz2);c.fillStyle=WCD.ink2;c.fillText(it2[1],rx+12*S,ky+sch*0.85);}
var stSz2=fitLine(c,rp.stamp,w2,Math.round(20*S),700,Math.round(14*S),true);
c.font=mono(700,stSz2);c.fillStyle=rp.isAi?RED:WCD.ink2;c.fillText(rp.stamp,pad,H-pad-Math.round(34*S));
drawFooter(c,W,H,pad,P,true,S,false,'');}}

// Style 2: HR PIP / FINAL WARNING — stark corporate memo paper + crimson stamp
function drawPip(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,pad=isWide?Math.round(W*0.04):58,PI=WCD.pip;
var rp=roastPair(PI.tier1,'');
c.fillStyle='#f4f1e8';c.fillRect(0,0,W,H);
var bandH=isWide?Math.round(H*0.23):198;c.fillStyle='#14151c';c.fillRect(0,0,W,bandH);
var hSz=fitLine(c,'HUMAN RESOURCES // '+WCD.brand+' '+WCD.year,(W-pad*2)*0.65,Math.round((isWide?21:25)*S),800,14,true);
c.font=mono(800,hSz);c.fillStyle='#e11d48';c.fillText('HUMAN RESOURCES // '+WCD.brand+' '+WCD.year,pad,pad+hSz*0.7);
var stTxt=PI.status+' · '+(STEALTH?'REDACTED':(WCD.topRepo||'LOCAL').toUpperCase());
var stSz=fitLine(c,stTxt,(W-pad*2)*0.34,hSz,700,14,true);c.font=mono(700,stSz);c.fillStyle='#d4d8e4';
c.fillText(stTxt,W-pad-c.measureText(stTxt).width,pad+hSz*0.7);
var tSz=fitLine(c,'PERFORMANCE IMPROVEMENT PLAN',W-pad*2,Math.round((isWide?42:54)*S),900,Math.round(22*S),false);
c.font=sans(900,tSz);c.fillStyle='#ffffff';c.fillText('PERFORMANCE IMPROVEMENT PLAN',pad,bandH-Math.round((isWide?24:36)*S));
if(!isWide){
var w=W-pad*2,y=bandH+48;
// Big stat left + angled crimson FINAL WARNING rubber stamp right (zero overlap)
var hlSz=fitLine(c,PI.heroLabel,w*0.64,22,800,15,true);c.font=mono(800,hlSz);c.fillStyle=CRIMSON;c.fillText(PI.heroLabel,pad,y);
var hbSz=fitLine(c,PI.heroBig,w*0.58,100,900,48,false);c.font=sans(900,hbSz);c.fillStyle='#171923';c.fillText(PI.heroBig,pad,y+90);
var stW=288,stX=W-pad-stW,stY=y+12;
c.strokeStyle=CRIMSON;c.lineWidth=4;rrect(c,stX,stY,stW,66,8);c.stroke();
c.strokeStyle=CRIMSON;c.lineWidth=1.5;rrect(c,stX+5,stY+5,stW-10,56,5);c.stroke();
c.font=mono(900,30);c.fillStyle=CRIMSON;var fw='FINAL WARNING';c.fillText(fw,stX+(stW-c.measureText(fw).width)/2,stY+44);
var hsSz=fitLine(c,PI.heroSub,w,23,700,16,true);c.font=mono(700,hsSz);c.fillStyle='#575b6d';c.fillText(PI.heroSub,pad,y+128);
// 3 HR Violation rows
y+=156;
for(var n=0;n<Math.min(3,PI.violations.length);n++){var ny=y+n*114,v=PI.violations[n];
c.fillStyle='#eae4d7';rrect(c,pad,ny,w,100,10);c.fill();c.fillStyle=n===0?CRIMSON:'#171923';c.fillRect(pad,ny,8,100);
var vtSz=fitLine(c,v[0],w*0.62,24,800,16,true);c.font=mono(800,vtSz);c.fillStyle=CRIMSON;c.fillText(v[0],pad+22,ny+38);
var vvSz=fitLine(c,v[1],w*0.32,26,900,18,true);c.font=mono(900,vvSz);c.fillStyle='#171923';c.fillText(v[1],W-pad-20-c.measureText(v[1]).width,ny+38);
var vdSz=fitLine(c,v[2],w-40,24,500,17,false);c.font=sans(500,vdSz);c.fillStyle='#3b3f51';c.fillText(v[2],pad+22,ny+78);}
// Full HR Manager Roast Note (headline + subline!)
y+=3*114+18;var boxH=H>1500?270:226;
c.fillStyle='#ebe5d8';rrect(c,pad,y,w,boxH,10);c.fill();c.strokeStyle=CRIMSON;c.lineWidth=2;c.stroke();
var noteLbl=rp.isAi?'HR MANAGER NOTE // '+rp.stamp.replace(/^—\\s*/,'').toUpperCase():'HR MANAGER NOTE // COUNTED LOCALLY';
var nlSz=fitLine(c,noteLbl,w-40,21,800,15,true);c.font=mono(800,nlSz);c.fillStyle=CRIMSON;c.fillText(noteLbl,pad+20,y+34);
var combined=rp.sub?rp.line+' '+rp.sub:rp.line;
var ns=fit(c,combined,w-40,30,700,20,4,false);c.font=sans(700,ns);c.fillStyle='#171923';
var nl=wrap(c,combined,w-40);for(var q=0;q<nl.length;q++)c.fillText(nl[q],pad+20,y+72+q*ns*1.22);
// Signature tear-off line
var perfY=H-148;c.strokeStyle='#b9b2a4';c.lineWidth=2.5;dashed(c,pad,perfY,W-pad,perfY,10,8);
var sgSz=fitLine(c,PI.signLine+' _______________________',w,22,700,15,true);
c.font=mono(700,sgSz);c.fillStyle='#575b6d';c.fillText(PI.signLine+' _______________________',pad,perfY+42);
drawFooter(c,W,H,pad,P,false,1,true,'');
}else{
var stubX=Math.round(W*0.64),mainW=stubX-pad-Math.round(24*S);
c.strokeStyle='#b9b2a4';c.lineWidth=2.5;dashed(c,stubX,bandH+10,stubX,H-10,10,8);
var y3=bandH+Math.round(38*S);
var hl2=fitLine(c,PI.heroLabel,mainW,Math.round(20*S),800,Math.round(13*S),true);c.font=mono(800,hl2);c.fillStyle=CRIMSON;c.fillText(PI.heroLabel,pad,y3);
y3+=Math.round(72*S);var hb2=fitLine(c,PI.heroBig,mainW*0.52,Math.round(76*S),900,Math.round(36*S),false);
c.font=sans(900,hb2);c.fillStyle='#171923';c.fillText(PI.heroBig,pad,y3);
var stW2=Math.round(212*S),stX2=pad+mainW-stW2,stY2=y3-Math.round(52*S);
c.strokeStyle=CRIMSON;c.lineWidth=3*S;rrect(c,stX2,stY2,stW2,Math.round(48*S),6*S);c.stroke();
c.font=mono(900,Math.round(21*S));c.fillStyle=CRIMSON;var fw2='FINAL WARNING';c.fillText(fw2,stX2+(stW2-c.measureText(fw2).width)/2,stY2+Math.round(31*S));
y3+=Math.round(42*S);var comb2=rp.sub?rp.line+' '+rp.sub:rp.line;
var ns2=fit(c,comb2,mainW,Math.round(24*S),700,Math.round(17*S),4,false);c.font=sans(700,ns2);c.fillStyle='#171923';
var nl2=wrap(c,comb2,mainW);for(var q2=0;q2<nl2.length;q2++){c.fillText(nl2[q2],pad,y3);y3+=ns2*1.22;}
var st2=fitLine(c,rp.stamp,mainW,Math.round(19*S),700,Math.round(13*S),true);c.font=mono(700,st2);c.fillStyle=CRIMSON;c.fillText(rp.stamp,pad,H-pad-Math.round(34*S));
var ctaSz=fitLine(c,WCD.footer[1],mainW,Math.round(28*S),800,Math.round(16*S),true);c.font=mono(800,ctaSz);c.fillStyle=P.dark;c.fillText(WCD.footer[1],pad,H-pad);
var sx2=stubX+Math.round(20*S),sw2=W-pad-sx2;
for(var ss=0;ss<Math.min(3,PI.violations.length);ss++){var sy2=bandH+Math.round((48+ss*118)*S),vr=PI.violations[ss];
var vt2=fitLine(c,vr[0],sw2,Math.round(18*S),800,Math.round(13*S),true);c.font=mono(800,vt2);c.fillStyle=CRIMSON;c.fillText(vr[0],sx2,sy2);
var vv2=fitLine(c,vr[1],sw2,Math.round(32*S),900,Math.round(20*S),true);c.font=mono(900,vv2);c.fillStyle='#171923';c.fillText(vr[1],sx2,sy2+Math.round(34*S));
var vd2=fit(c,vr[2],sw2,Math.round(17*S),500,Math.round(12*S),2,false);c.font=sans(500,vd2);c.fillStyle='#575b6d';
var vdl=wrap(c,vr[2],sw2);for(var vi2=0;vi2<vdl.length;vi2++)c.fillText(vdl[vi2],sx2,sy2+Math.round(58*S)+vi2*vd2*1.2);}
var hostSz=fitLine(c,WCD.host,sw2,Math.round(20*S),700,Math.round(14*S),true);c.font=mono(700,hostSz);c.fillStyle='#575b6d';c.fillText(WCD.host,sx2,H-pad);}}

// Style 3: WANTED // CERTIFIED MENACE — polar fingerprint sigil + brutal habits + full roast
function drawWanted(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,pad=isWide?Math.round(W*0.042):58,G=WCD.wanted;
var traits=STEALTH?G.traitsRedacted:G.traits,rp=roastPair(G.tier1,'');
c.fillStyle='#0a0c14';c.fillRect(0,0,W,H);
var g=c.createRadialGradient(W*0.5,H*0.28,10,W*0.5,H*0.28,W*0.72);
g.addColorStop(0,P.glow);g.addColorStop(1,P.glow0);c.fillStyle=g;c.fillRect(0,0,W,H);
c.strokeStyle=P.mid;c.lineWidth=3;rrect(c,pad*0.45,pad*0.45,W-pad*0.9,H-pad*0.9,22);c.stroke();
c.strokeStyle='rgba(255,255,255,0.09)';c.lineWidth=1.5;rrect(c,pad*0.62,pad*0.62,W-pad*1.24,H-pad*1.24,16);c.stroke();
var bl=G.bannerLeft+' · '+WCD.year,br=G.bannerRight;
var hSz=fitLine(c,bl,(W-pad*2)*0.64,Math.round((isWide?22:25)*S),800,14,true);
c.font=mono(800,hSz);c.fillStyle=GOLD;c.fillText(bl,pad,pad+hSz*0.9);
var brSz=fitLine(c,br,(W-pad*2)*0.34,hSz,800,14,true);c.font=mono(800,brSz);c.fillStyle=P.c;
c.fillText(br,W-pad-c.measureText(br).width,pad+hSz*0.9);
if(!isWide){
var w=W-pad*2,artY=pad+46,artH=H>1500?350:290;
c.fillStyle='#0e111d';rrect(c,pad,artY,w,artH,16);c.fill();c.strokeStyle=P.mid;c.lineWidth=2;c.stroke();
drawSigil(c,pad+170,artY+artH/2,118,P);
var ax=pad+322,aw=w-342;
var kSz=fitLine(c,WCD.kicker.toUpperCase(),aw,22,700,14,true);c.font=mono(700,kSz);c.fillStyle=P.c;c.fillText(WCD.kicker.toUpperCase(),ax,artY+42);
var hs=fit(c,WCD.hero,aw,50,900,28,2,false);c.font=sans(900,hs);c.fillStyle=WCD.ink;
var hl=wrap(c,WCD.hero,aw),ay=artY+92;for(var i=0;i<hl.length;i++){c.fillText(hl[i],ax,ay);ay+=hs*1.08;}
var ssSz=fitLine(c,G.sigilSub,aw,23,700,16,true);c.font=mono(700,ssSz);c.fillStyle=P.c;c.fillText(G.sigilSub,ax,artY+artH-62);
var rpSz=fitLine(c,'REPO: '+repoText(),aw,23,700,16,true);c.font=mono(700,rpSz);c.fillStyle=WCD.ink2;c.fillText('REPO: '+repoText(),ax,artY+artH-26);
var y=artY+artH+22,rowH=H>1500?144:120;
for(var t=0;t<Math.min(4,traits.length);t++){var ty=y+t*(rowH+10),tr=traits[t];
c.fillStyle='#131624';rrect(c,pad,ty,w,rowH,12);c.fill();
c.strokeStyle=t===0?P.mid:'rgba(255,255,255,0.08)';c.lineWidth=1.5;c.stroke();
var tSz=fitLine(c,tr[0],w*0.58,25,800,18,true);c.font=mono(800,tSz);c.fillStyle=GOLD;c.fillText(tr[0],pad+20,ty+38);
var bSz=fitLine(c,tr[1],w*0.36,25,800,18,true);c.font=mono(800,bSz);c.fillStyle=P.c;c.fillText(tr[1],W-pad-20-c.measureText(tr[1]).width,ty+38);
var ds=fit(c,tr[2],w-40,24,500,17,2,false);c.font=sans(500,ds);c.fillStyle=WCD.ink;
var dl=wrap(c,tr[2],w-40);for(var tl=0;tl<dl.length;tl++)c.fillText(dl[tl],pad+20,ty+74+tl*ds*1.2);}
// Full Roast / Tagline + Subline box at bottom
y+=4*(rowH+10)+12;
var comb=rp.sub?rp.line+' '+rp.sub:rp.line;
var vs=fit(c,comb,w,26,600,18,3,false);c.font=sans(600,vs);c.fillStyle=rp.isAi?WCD.ink:WCD.ink;
var vl=wrap(c,comb,w);for(var f=0;f<vl.length;f++)c.fillText(vl[f],pad,y+24+f*vs*1.24);
var eq=WCD.equivalents[eqIdx];
if(eq){var eqSz=fitLine(c,eq,w,21,500,15,false);c.font=sans(500,eqSz);c.fillStyle=WCD.ink2;c.fillText(eq,pad,H-pad-92);}
var stSz=fitLine(c,rp.stamp,w,23,700,15,true);c.font=mono(700,stSz);c.fillStyle=rp.isAi?RED:WCD.ink2;c.fillText(rp.stamp,pad,H-pad-52);
drawFooter(c,W,H,pad,P,false,1,false,'');
}else{
var sigR=Math.round(H*0.26),sigX=pad+sigR+Math.round(14*S),sigY=H*0.48;
drawSigil(c,sigX,sigY,sigR,P);
var rx=sigX+sigR+Math.round(34*S),rw=W-pad-rx,y2=pad+Math.round(56*S);
var hs2=fitLine(c,WCD.hero,rw,Math.round(40*S),900,Math.round(24*S),false);c.font=sans(900,hs2);c.fillStyle=WCD.ink;c.fillText(WCD.hero,rx,y2);
var comb2=rp.sub?rp.line+' '+rp.sub:rp.line;
var vs2=fit(c,comb2,rw,Math.round(21*S),600,Math.round(15*S),2,false);c.font=sans(600,vs2);c.fillStyle=rp.isAi?P.c:WCD.ink2;
var vl2=wrap(c,comb2,rw);for(var j2=0;j2<vl2.length;j2++)c.fillText(vl2[j2],rx,y2+Math.round((26+j2*24)*S));
var eq2=WCD.equivalents[eqIdx];if(eq2){var eqSz2=fitLine(c,eq2,rw,Math.round(18*S),500,Math.round(13*S),false);c.font=sans(500,eqSz2);c.fillStyle=WCD.ink2;c.fillText(eq2,rx,y2+Math.round(74*S));}
var trTop=y2+Math.round(88*S),trH=Math.round(56*S);
for(var t2=0;t2<Math.min(4,traits.length);t2++){var ty2=trTop+t2*(trH+Math.round(7*S)),tr2=traits[t2];
c.fillStyle='#131624';rrect(c,rx,ty2,rw,trH,10);c.fill();
var ttSz=fitLine(c,tr2[0],rw*0.56,Math.round(19*S),800,Math.round(13*S),true);c.font=mono(800,ttSz);c.fillStyle=GOLD;c.fillText(tr2[0],rx+12*S,ty2+Math.round(22*S));
var tbSz=fitLine(c,tr2[1],rw*0.40,Math.round(19*S),800,Math.round(13*S),true);c.font=mono(800,tbSz);c.fillStyle=P.c;c.fillText(tr2[1],W-pad-12*S-c.measureText(tr2[1]).width,ty2+Math.round(22*S));
var tdSz=fitLine(c,tr2[2],rw-24*S,Math.round(18*S),500,Math.round(13*S),false);c.font=sans(500,tdSz);c.fillStyle=WCD.ink;c.fillText(tr2[2],rx+12*S,ty2+Math.round(45*S));}
var stSz2=fitLine(c,rp.stamp,W-pad*2,Math.round(19*S),700,Math.round(13*S),true);
c.font=mono(700,stSz2);c.fillStyle=rp.isAi?RED:WCD.ink2;c.fillText(rp.stamp,pad,H-pad-Math.round(34*S));
drawFooter(c,W,H,pad,P,true,S,false,'');}}

// Style 4: BLACK BOX CRT — Joy-Division ridgeline + leaked <thinking> + full AI roast
function drawBlackBox(c,W,H,P){
var isWide=W>H,S=isWide?W/1200:1,pad=isWide?Math.round(W*0.04):60,B=WCD.blackbox;
var rp=roastPair(B.tier1,'');
c.fillStyle='#080a10';c.fillRect(0,0,W,H);
var g=c.createRadialGradient(W*0.5,H*0.35,20,W*0.5,H*0.35,W*0.72);
g.addColorStop(0,P.glow);g.addColorStop(1,P.glow0);c.fillStyle=g;c.fillRect(0,0,W,H);
c.fillStyle='rgba(255,255,255,0.025)';for(var sy=0;sy<H;sy+=6)c.fillRect(0,sy,W,1);
var hSz=fitLine(c,WCD.brand+' // '+B.title,(W-pad*2)*0.62,Math.round((isWide?22:25)*S),800,14,true);
c.font=mono(800,hSz);c.fillStyle=P.c;c.fillText(WCD.brand+' // '+B.title,pad,pad+hSz*0.85);
var led=STEALTH?'[OFFENDER: REDACTED]':('[REPO: '+(WCD.topRepo||'LOCAL')+']');
var lSz=fitLine(c,led,(W-pad*2)*0.36,hSz,800,14,true);c.font=mono(800,lSz);c.fillStyle=STEALTH?P.c:WCD.ink2;
c.fillText(led,W-pad-c.measureText(led).width,pad+hSz*0.85);
if(!isWide){
var w=W-pad*2,rTop=pad+54,rH=H>1500?420:290;
c.strokeStyle='rgba(255,255,255,0.12)';c.lineWidth=1.5;rrect(c,pad,rTop,w,rH,14);c.stroke();
drawRidges(c,pad+22,rTop+30,w-44,rH-46,P,14);
var y=rTop+rH+48,tSz=fitLine(c,B.subtitle,w,42,800,26,true);c.font=mono(800,tSz);c.fillStyle=WCD.ink;c.fillText(B.subtitle,pad,y);y+=20;
for(var ch=0;ch<Math.min(4,B.evidence.length);ch++){var cy=y+ch*104,it=B.evidence[ch];
c.fillStyle='#101422';rrect(c,pad,cy,w,92,10);c.fill();c.fillStyle=ch===0?P.c:'rgba(255,255,255,0.16)';c.fillRect(pad,cy,8,92);
var c1='['+it[0]+'] '+it[1],c1Sz=fitLine(c,c1,w-36,24,800,17,true);c.font=mono(800,c1Sz);c.fillStyle=P.c;c.fillText(c1,pad+22,cy+36);
var c2Sz=fitLine(c,it[2],w-36,23,500,17,false);c.font=sans(500,c2Sz);c.fillStyle=WCD.ink2;c.fillText(it[2],pad+22,cy+72);}
y+=4*104+18;var comb='> '+rp.line+(rp.sub?' '+rp.sub:'');
var vs=fit(c,comb,w,25,600,18,4,true);c.font=mono(600,vs);c.fillStyle=WCD.ink;
var vl=wrap(c,comb,w);for(var j=0;j<vl.length;j++)c.fillText(vl[j],pad,y+20+j*vs*1.26);
var stSz=fitLine(c,'# '+rp.stamp,w,23,700,15,true);c.font=mono(700,stSz);c.fillStyle=rp.isAi?RED:WCD.ink2;c.fillText('# '+rp.stamp,pad,H-pad-66);
c.fillStyle='#121625';rrect(c,pad,H-pad-44,w,60,10);c.fill();c.strokeStyle=P.mid;c.lineWidth=2;c.stroke();
drawFooter(c,W,H,pad+16,P,false,1,false,'$ ');
}else{
var rTop2=pad+Math.round(44*S),rW2=Math.round((W-pad*2)*0.39),rH2=H-rTop2-pad-Math.round(64*S);
c.strokeStyle='rgba(255,255,255,0.12)';c.lineWidth=1.5;rrect(c,pad,rTop2,rW2,rH2,12);c.stroke();
drawRidges(c,pad+14*S,rTop2+24*S,rW2-28*S,rH2-38*S,P,12);
var tx=pad+rW2+Math.round(26*S),tw=W-pad-tx,ty=rTop2+Math.round(32*S);
var rtSz=fitLine(c,B.subtitle,tw,Math.round(30*S),800,Math.round(20*S),true);c.font=mono(800,rtSz);c.fillStyle=WCD.ink;c.fillText(B.subtitle,tx,ty);
for(var c2=0;c2<Math.min(4,B.evidence.length);c2++){var cy3=ty+Math.round((40+c2*46)*S),it2=B.evidence[c2];
var ln='['+it2[0]+'] '+it2[1],lnSz=fitLine(c,ln,tw,Math.round(20*S),700,Math.round(14*S),true);
c.font=mono(700,lnSz);c.fillStyle=c2===0?P.c:WCD.ink;c.fillText(ln,tx,cy3);}
var comb2='> '+rp.line+(rp.sub?' '+rp.sub:'');
var vs2=fit(c,comb2,tw,Math.round(20*S),600,Math.round(14*S),3,true);
c.font=mono(600,vs2);c.fillStyle=WCD.ink2;var vl2=wrap(c,comb2,tw);for(var j2=0;j2<vl2.length;j2++)c.fillText(vl2[j2],tx,ty+Math.round((234+j2*24)*S));
var stSz2=fitLine(c,'# '+rp.stamp,W-pad*2,Math.round(19*S),700,Math.round(13*S),true);
c.font=mono(700,stSz2);c.fillStyle=rp.isAi?RED:WCD.ink2;c.fillText('# '+rp.stamp,pad,H-pad-Math.round(34*S));
drawFooter(c,W,H,pad,P,true,S,false,'$ ');}}

// Style 5: CAREER AUTOPSY — forensic evidence ledger + active AI roast on coroner manila paper
function drawAutopsy(){
var R=WCD.receipt,W=960,M=36,P=M+56,w=W-2*P,DPR=2,c=wcEl.getContext('2d');if(!c)return;
var PAPER='#f3ede0',INK='#181920',FADE='#5b5e6d';
var items=STEALTH&&R.itemsRedacted?R.itemsRedacted:R.items,rp=curRoast();
function ls(v){try{c.letterSpacing=v;}catch(e){}}
var fs=25,lh=36,gap=22;c.font=mono(700,fs);
var qw=0;for(var i=0;i<items.length;i++)qw=Math.max(qw,c.measureText(items[i][0]).width);
var lw=w-qw-gap;c.font=mono(500,fs);
var rows=items.map(function(it){return [it[0],wrap(c,it[1],lw)];});
function slip(dry){var y=M+50;
function mid(t,font,size,color,sp){ls(sp||'0px');c.font=font;if(!dry){c.fillStyle=color;c.fillText(t,P+(w-c.measureText(t).width)/2,y+size*0.78);}ls('0px');y+=size*1.35;}
function rule(){y+=10;if(!dry){c.fillStyle=FADE;for(var x=P;x<P+w;x+=14)c.fillRect(x,y,7,2);}y+=24;}
mid('SESSIONS WRAPPED',mono(800,36),36,INK,'6px');
mid('CAREER AUTOPSY \u00b7 '+WCD.year,mono(800,22),22,CRIMSON,'3px');
mid(R.period,mono(500,21),21,FADE);
if(R.cashier){y+=6;c.font=mono(600,21);var cl=wrap(c,'SUBJECT: '+R.cashier,w);for(var k=0;k<cl.length;k++)mid(cl[k],mono(600,21),21,INK);}
if(rp){rule();mid('CORONER\u2019S FINDING',mono(800,19),19,CRIMSON,'3px');
c.font=mono(700,22);var rl=wrap(c,'"'+rp.line+(rp.subline?' '+rp.subline:'')+'"',w);
for(var ri=0;ri<rl.length;ri++)mid(rl[ri],mono(700,22),22,INK);
mid(rp.stamp,mono(500,17),17,FADE);}
rule();
ls('2px');c.font=mono(800,18);if(!dry){c.fillStyle=CRIMSON;c.fillText('COUNT',P,y+14);c.fillText('EXHIBIT SEIZED',P+qw+gap,y+14);}ls('0px');y+=36;
for(var r=0;r<rows.length;r++){var q=rows[r][0],ls2=rows[r][1];
if(!dry){c.font=mono(700,fs);c.fillStyle=INK;c.fillText(q,P+qw-c.measureText(q).width,y+fs*0.78);
c.font=mono(500,fs);for(var j=0;j<ls2.length;j++)c.fillText(ls2[j],P+qw+gap,y+fs*0.78+j*lh);}
y+=(ls2.length-1)*lh+lh+6;}
rule();
c.font=mono(800,40);if(!dry){c.fillStyle=CRIMSON;c.fillText(R.total[0]==='TOTAL'?'DAMAGES':R.total[0],P,y+31);c.fillStyle=INK;c.fillText(R.total[1],P+w-c.measureText(R.total[1]).width,y+31);}y+=52;
c.font=mono(500,19);if(!dry){c.fillStyle=FADE;c.fillText(R.totalNote,P,y+15);}y+=30;
rule();
var weeks=WCD.strip.map(function(col){return Math.max.apply(null,col);}),units=0;
weeks.forEach(function(L){units+=(L>0?L:0)+1;});
if(units>0){var u=w/units,bx=P;if(!dry){c.fillStyle=INK;weeks.forEach(function(L){if(L>0){c.fillRect(bx,y,L*u-1,96);bx+=L*u;}bx+=u;});}y+=118;}
mid('CASE CLOSED \u00b7 HR HAS BEEN NOTIFIED',mono(800,21),21,CRIMSON,'3px');
y+=8;var cs=fitLine(c,WCD.footer[1],w,21,700,12,true);
mid(WCD.footer[1],mono(700,cs),cs,FADE,'1px');
mid(WCD.host,mono(500,18),18,FADE,'1px');
return y+50;}
var H=slip(true)+M;
wcEl.width=W*DPR;wcEl.height=Math.ceil(H*DPR);
c.setTransform(DPR,0,0,DPR,0,0);c.textBaseline='alphabetic';
c.fillStyle=WCD.bg;c.fillRect(0,0,W,H);
var z=9,t=18;c.fillStyle=PAPER;c.beginPath();c.moveTo(M,M+z);
for(var x=M;x<W-M;x+=t){c.lineTo(Math.min(x+t/2,W-M),M);c.lineTo(Math.min(x+t,W-M),M+z);}
c.lineTo(W-M,H-M-z);
for(var x2=W-M;x2>M;x2-=t){c.lineTo(Math.max(x2-t/2,M),H-M);c.lineTo(Math.max(x2-t,M),H-M-z);}
c.closePath();c.fill();
slip(false);}

function draw(){
if(style==='autopsy'){drawAutopsy();return;}
var dm=DIMS[aspect]||DIMS.feed,DPR=2,W=dm.w,H=dm.h;
wcEl.width=W*DPR;wcEl.height=H*DPR;
var c=wcEl.getContext('2d');if(!c)return;
c.setTransform(DPR,0,0,DPR,0,0);c.textBaseline='alphabetic';
var P=PAL();
if(style==='roast')drawRoastPoster(c,W,H,P);
else if(style==='pip')drawPip(c,W,H,P);
else if(style==='blackbox')drawBlackBox(c,W,H,P);
else drawWanted(c,W,H,P);}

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
b.classList.add('on');style=b.getAttribute('data-style')||'wanted';draw();});});
document.querySelectorAll('.aspects button').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.aspects button').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');aspect=b.getAttribute('data-aspect')||'feed';if(style==='autopsy'){style=WCD.styleStart||'wanted';}draw();});});
var slide=document.getElementById('share');
document.querySelectorAll('.swatches .sw').forEach(function(b){b.addEventListener('click',function(){
document.querySelectorAll('.swatches .sw').forEach(function(o){o.classList.remove('on');});
b.classList.add('on');accIdx=Number(b.getAttribute('data-acc'))||0;
if(slide)slide.style.setProperty('--a',PAL().c);
draw();flash(PAL().name+'.');});});
draw();
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(draw);})();}

// --- per-slide images (4:5 posters, Stealth-aware) -------------------------
var SS=null;
try{var sj=document.getElementById('slide-shares');if(sj)SS=JSON.parse(sj.textContent);}catch(e){}
if(SS&&!WCD)STEALTH=SS.meta.stealthStart!==false;
function slideCanvas(id){
var sh=SS&&SS.slides[id];if(!sh)return null;var M=SS.meta;
var sec=document.getElementById(id),A=(sec&&sec.style.getPropertyValue&&sec.style.getPropertyValue('--a'))||'oklch(70% 0.24 350)';
var W=1080,H=1350,P=84,DPR=2,w=W-2*P,cv=document.createElement('canvas');
cv.width=W*DPR;cv.height=H*DPR;var c=cv.getContext('2d');if(!c)return null;
function ls(v){try{c.letterSpacing=v;}catch(e){}}
c.setTransform(DPR,0,0,DPR,0,0);c.textBaseline='alphabetic';
c.fillStyle=M.bg;c.fillRect(0,0,W,H);
var g=c.createRadialGradient(W/2,H*1.05,0,W/2,H*1.05,W);
g.addColorStop(0,A.replace(')',' / 0.24)'));g.addColorStop(1,A.replace(')',' / 0)'));
c.fillStyle=g;c.fillRect(0,0,W,H);
var hero=STEALTH&&sh.heroRedacted?sh.heroRedacted:sh.hero;
var lede=STEALTH&&sh.ledeRedacted?sh.ledeRedacted:sh.lede;
var quip=STEALTH&&sh.quipRedacted?sh.quipRedacted:sh.quip;
if(hero.length<=8){c.save();c.translate(W*1.02,H*0.97);c.rotate(-8*Math.PI/180);
c.font=sans(900,H*0.36);c.strokeStyle=A.replace(')',' / 0.16)');c.lineWidth=5;
c.strokeText(hero,-c.measureText(hero).width,0);c.restore();}
ls('4px');c.font=mono(700,22);c.fillStyle=A;c.fillText('SESSIONS WRAPPED',P,P+22);
c.fillStyle=M.ink2;c.fillText(M.year,W-P-c.measureText(M.year).width,P+22);ls('0px');
var B=[];function add(text,font,size,lh,color,gap,sp){ls(sp||'0px');c.font=font;B.push([wrap(c,text,w),font,size,lh,color,gap,sp||'0px']);ls('0px');}
add(sh.kicker.toUpperCase(),mono(700,24),24,32,A,28,'5px');
if(sh.title)add(sh.title,sans(800,48),48,58,M.ink,30);
var hs=fit(c,hero,w,hero.length<=8?260:120,900,56,3);add(hero,sans(900,hs),hs,hs*1.05,A,26);
if(lede)add(lede,sans(600,38),38,48,M.ink,14);
if(quip)add(quip,sans(500,30),30,40,M.ink2,14);
for(var i=0;i<sh.rows.length;i++){add(sh.rows[i][0],sans(900,52),52,60,A,2);add(sh.rows[i][1],sans(500,28),28,36,M.ink,14);}
if(sh.note)add(sh.note,mono(500,22),22,30,M.ink2,0);
var total=0;B.forEach(function(b){total+=(b[0].length-1)*b[3]+b[2]*1.02+b[5];});
var top=P+70,band=H-P-70-top,y=top+Math.max(0,(band-total)/2);
B.forEach(function(b){c.font=b[1];c.fillStyle=b[4];ls(b[6]);
for(var j=0;j<b[0].length;j++){var t=b[0][j];c.fillText(t,P+(w-c.measureText(t).width)/2,y+b[2]*0.78+j*b[3]);}
ls('0px');y+=(b[0].length-1)*b[3]+b[2]*1.02+b[5];});
var cs=fitLine(c,M.cta,w,28,700,14,true);
c.font=mono(700,cs);c.fillStyle=M.ink2;c.fillText(M.cta,P+(w-c.measureText(M.cta).width)/2,H-P);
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
