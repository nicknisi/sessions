// The share card is painted by JavaScript that lives in a template string, so
// neither tsc nor oxlint ever looks at it. This harness runs that string against
// a stub DOM and a recording 2D context: it catches the reference errors and
// layout overflows a type checker structurally cannot, and it asserts the two
// aspect ratios and the reroll actually change what gets drawn.

import { describe, expect, test } from 'bun:test';
import { renderWrappedHtml } from './html.ts';
import type { WrappedData } from './types.ts';
import { SITE_HOST, WRAPPED_CMD } from '../site.ts';

const DAILY = Array.from({ length: 40 }, (_, i) => ({
  date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
  tokens: 1_000_000 * (i + 1),
  messages: 10 * (i + 1),
})).sort((a, b) => a.date.localeCompare(b.date));

const DATA: WrappedData = {
  generator: 'sessions',
  version: 1,
  generatedAt: '2026-12-31T12:00:00Z',
  year: 2026,
  period: { from: '2026-01-01', to: '2026-12-31' },
  dataBegins: null,
  tz: 'UTC',
  warnings: [],
  totals: {
    tokens: 1_200_000_000,
    cacheReadTokens: 400_000_000,
    costUSD: 4312.88,
    sessions: 2903,
    messages: 51_204,
    activeDays: 180,
    longestStreak: { days: 54, from: '2026-03-01', to: '2026-04-23' },
  },
  rhythm: {
    heat: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 3)),
    peakHour: 23,
    peakWeekday: 2,
    nightsPastMidnight: 40,
    latestNight: null,
  },
  daily: DAILY,
  biggestDay: { ...DAILY[10]!, medianTokens: 500_000, medianMessages: 20 },
  longestGap: null,
  projects: [{ name: 'sessions', tokens: 900_000_000, costUSD: 3000, sessions: 1800, share: 0.75 }],
  models: [],
  modelsTried: 3,
  tools: [],
  cacheHitRate: 0.82,
  longestSession: null,
  loops: null,
  sessionOfYear: null,
  content: null,
  fun: [],
  wordOfYear: null,
  // Deliberately long, to exercise the hero shrink and the tagline wrap.
  persona: {
    name: 'The Nocturnal Refactorer',
    tagline: 'You do your best thinking when everyone else has gone to bed, and it shows in the diffs.',
    axes: [{ label: 'CLOCK', value: '31% after dark', lean: 'night' }],
    flavor: null,
  },
  extras: [],
};

interface Painted {
  text: string;
  x: number;
  y: number;
  size: number;
}

/** A 2D context that records instead of rasterizing. `measureText` models a
 *  half-em average advance, which is close enough that wrap and shrink converge
 *  the same way they would on a real face. */
function makeCtx() {
  const painted: Painted[] = [];
  const state = {
    font: '400 16px sans-serif',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    letterSpacing: '0px',
    textBaseline: '',
  };
  const size = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 16);
  const ctx = {
    get font() {
      return state.font;
    },
    set font(v: string) {
      state.font = v;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v: string) {
      state.fillStyle = v;
    },
    get letterSpacing() {
      return state.letterSpacing;
    },
    set letterSpacing(v: string) {
      state.letterSpacing = v;
    },
    get textBaseline() {
      return state.textBaseline;
    },
    set textBaseline(v: string) {
      state.textBaseline = v;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(v: string) {
      state.strokeStyle = v;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(v: number) {
      state.lineWidth = v;
    },
    get globalAlpha() {
      return state.globalAlpha;
    },
    set globalAlpha(v: number) {
      state.globalAlpha = v;
    },
    setTransform: () => {},
    fillRect: () => {},
    beginPath: () => {},
    fill: () => {},
    stroke: () => {},
    roundRect: () => {},
    arc: () => {},
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => {},
    quadraticCurveTo: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    measureText: (t: string) => ({ width: t.length * size() * 0.5 }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillText: (text: string, x: number, y: number) => {
      painted.push({ text, x, y, size: size() });
    },
    // The decoration layer strokes rather than fills, so it stays out of the
    // painted log the layout assertions run against.
    strokeText: () => {},
  };
  return { ctx, painted };
}

/** The recording 2D context produced by makeCtx. */
type StubCtx = ReturnType<typeof makeCtx>['ctx'];

/** The only event this harness dispatches: a click carrying its element. */
interface StubEvent {
  target: StubEl;
}
type StubListener = (e: StubEvent) => void;

class StubEl {
  listeners: Record<string, StubListener[]> = {};
  attrs: Record<string, string> = {};
  props: Record<string, string> = {};
  style = { setProperty: (k: string, v: string) => (this.props[k] = v) };
  textContent = '';
  width = 0;
  height = 0;
  classNames = new Set<string>();
  ctx: StubCtx | null = null;
  classList = {
    add: (c: string) => this.classNames.add(c),
    remove: (c: string) => this.classNames.delete(c),
    toggle: (c: string, on?: boolean) => (on ? this.classNames.add(c) : this.classNames.delete(c)),
    contains: (c: string) => this.classNames.has(c),
  };
  addEventListener(ev: string, fn: StubListener): void {
    (this.listeners[ev] ??= []).push(fn);
  }
  getAttribute(k: string): string | null {
    return this.attrs[k] ?? null;
  }
  hasAttribute(k: string): boolean {
    return k in this.attrs;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  getContext(): StubCtx | null {
    return this.ctx;
  }
  toDataURL(): string {
    return 'data:image/png;base64,';
  }
  querySelectorAll(): StubEl[] {
    return [];
  }
  click(): void {
    for (const fn of this.listeners['click'] ?? []) fn({ target: this });
  }
}

interface StubPage {
  painted: Painted[];
  /** Per-slide share buttons, keyed `copy:<id>` / `save:<id>`. */
  slideButtons: Map<string, StubEl>;
  /** What the per-slide painter drew, newest canvas last. */
  slidePainted: Painted[][];
  canvas: StubEl;
  byId: Map<string, StubEl>;
  styles: StubEl[];
  finishes: StubEl[];
  aspects: StubEl[];
  swatches: StubEl[];
  slide: StubEl;
}

function runPage(data: WrappedData, opts?: { stealth?: boolean }): StubPage {
  const html = renderWrappedHtml(data, opts);
  const shareIds = [...html.matchAll(/data-copy="([^"]+)"/g)].map((m) => m[1]!);
  const slideButtons = new Map<string, StubEl>();
  for (const id of shareIds) {
    for (const kind of ['copy', 'save']) {
      const el = new StubEl();
      el.attrs[`data-${kind}`] = id;
      slideButtons.set(`${kind}:${id}`, el);
    }
  }
  const slidePainted: Painted[][] = [];
  const script = /<script>([\s\S]*?)<\/script>/.exec(html);
  if (!script) throw new Error('no inline script found in the wrapped page');
  const cardJson = /<script type="application\/json" id="wcard-data">([\s\S]*?)<\/script>/.exec(html);
  if (!cardJson) throw new Error('no share-card data found in the wrapped page');

  const { ctx, painted } = makeCtx();
  const byId = new Map<string, StubEl>();
  const mk = (id: string): StubEl => {
    const el = new StubEl();
    byId.set(id, el);
    return el;
  };
  const canvas = mk('wcard');
  canvas.ctx = ctx;
  mk('wcard-data').textContent = cardJson[1]!;
  mk('tip');
  mk('wc-flash');
  const slideJson = /<script type="application\/json" id="slide-shares">([\s\S]*?)<\/script>/.exec(html);
  if (slideJson) mk('slide-shares').textContent = slideJson[1]!;
  for (const id of [
    'wc-png',
    'wc-img',
    'wc-txt',
    'wc-eq',
    'wc-roast',
    'wc-roast-next',
    'wc-quote-next',
    'wc-stealth',
    'deck-theme',
    'tape-q-next',
    'tape-t-next',
    'tape-q-txt',
    'tape-t-txt',
  ])
    mk(id);

  const slide = mk('share');

  const styles = ['spec', 'keyboard', 'tape', 'movie', 'title', 'buddy'].map((s) => {
    const el = new StubEl();
    el.attrs['data-style'] = s;
    return el;
  });

  const finishes = ['bone', 'slate', 'signal'].map((f) => {
    const el = new StubEl();
    el.attrs['data-finish'] = f;
    return el;
  });
  finishes[0]!.classNames.add('on');

  const aspects = ['feed', 'x', 'wide', 'story'].map((a) => {
    const el = new StubEl();
    el.attrs['data-aspect'] = a;
    return el;
  });
  aspects[0]!.classNames.add('on');

  const swatches = Array.from({ length: 6 }, (_, i) => {
    const el = new StubEl();
    el.attrs['data-acc'] = String(i);
    return el;
  });

  const main = new StubEl();
  const doc = {
    documentElement: new StubEl(),
    body: new StubEl(),
    getElementById: (id: string) => byId.get(id) ?? null,
    querySelector: (sel: string) => (sel === 'main' ? main : null),
    querySelectorAll: (sel: string) =>
      sel === '.styles button'
        ? styles
        : sel === '.finishes button'
          ? finishes
          : sel === '.aspects button'
            ? aspects
            : sel === '.swatches .sw'
              ? swatches
              : sel === '[data-copy],[data-save]'
                ? [...slideButtons.values()]
                : [],
    createElement: (tag: string) => {
      const el = new StubEl();
      if (tag === 'canvas') {
        const rec = makeCtx();
        el.ctx = rec.ctx;
        slidePainted.push(rec.painted);
      }
      return el;
    },
    addEventListener: () => {},
    // A promise that never settles: the painter re-draws on fonts.ready, and a
    // resolved one would land after the test body and double the paint log.
    fonts: { ready: new Promise<void>(() => {}) },
  };
  const win = {
    matchMedia: () => ({ matches: false }),
    IntersectionObserver: class {
      observe(): void {}
    },
    requestAnimationFrame: () => 0,
    setTimeout: () => 0,
    clearTimeout: () => {},
    console: { log: () => {} },
  };

  const fn = new Function(
    'document',
    'window',
    'IntersectionObserver',
    'requestAnimationFrame',
    'setTimeout',
    'clearTimeout',
    'console',
    'navigator',
    script[1]!,
  );
  fn(doc, win, win.IntersectionObserver, win.requestAnimationFrame, win.setTimeout, win.clearTimeout, win.console, {});
  return { painted, canvas, byId, styles, finishes, aspects, swatches, slide, slideButtons, slidePainted };
}

describe('wrapped share card', () => {
  test('paints the payoff without throwing', () => {
    const { painted } = runPage(DATA);
    const all = painted.map((p) => p.text).join(' ');
    expect(all).toContain('SESSIONS WRAPPED');
    expect(all).toContain('2026');
    expect(all).toContain('The Nocturnal Refactorer');
    expect(all).toContain('2,903');
    expect(all).toContain('SESSIONS');
    expect(all).toContain('$4,313');
    expect(all).toContain('54');
    expect(all).toContain('180 active days');
    expect(all).toContain(WRAPPED_CMD);
    expect(all).toContain(SITE_HOST);
    expect(all).not.toContain('telemetry');
  });

  test('opens at 4:5 (1080 × 1350) and switches across 16:9, 1.91:1, and 9:16', () => {
    const { canvas, aspects, painted } = runPage(DATA);
    expect([canvas.width, canvas.height]).toEqual([2160, 2700]);
    const n0 = painted.length;
    aspects[1]!.click(); // 16:9 X
    expect([canvas.width, canvas.height]).toEqual([3200, 1800]);
    expect(painted.length).toBeGreaterThan(n0);
    aspects[2]!.click(); // 1.91:1 LinkedIn
    expect([canvas.width, canvas.height]).toEqual([2400, 1256]);
    aspects[3]!.click(); // 9:16 Story
    expect([canvas.width, canvas.height]).toEqual([2160, 3840]);
    expect(aspects[3]!.classNames.has('on')).toBe(true);
    expect(aspects[0]!.classNames.has('on')).toBe(false);
  });

  test('all 6 Braun/TE hardware styles stay inside canvas bounds across all 4 aspects', () => {
    const richData: WrappedData = {
      ...DATA,
      projects: [{ name: 'acme-secret-client', tokens: 900_000_000, costUSD: 3000, sessions: 1800, share: 0.75 }],
      fastMode: { events: 24_646, tokens: 173_000_000, shareOfClaude: 0.13 },
      subagents: {
        dispatches: 5027,
        replies: 73_822,
        shareOfReplies: 0.17,
        topTypes: [{ type: 'Explore', dispatches: 638 }],
      },
      content: {
        indexedSessions: 2000,
        phrases: [{ id: 'interrupts', count: 652, role: 'user' }],
        monologue: { userAvg: 1147, assistantAvg: 587, longestUser: 255_718 },
        driveBys: null,
        abandoned: null,
        errors: { sessionsErrored: 500, totalErrors: 15_262, cursedWeekday: 1, cursedCount: 3091 },
        topFiles: [{ name: 'billing/ledger.ts', sessions: 61 }],
        topCommands: [],
        words: [],
        depthMedian: 60,
        thinking: {
          sessions: 1000,
          chars: 33_200_000,
          gossipUser: 1902,
          feltStuck: 294,
          admittedConfused: 242,
          secretOops: 163,
          calledUgly: 105,
          caughtOverengineering: 88,
          sensedFrustration: 50,
        },
        manners: {
          pleaseShort: 446,
          thanksShort: 7,
          begToThankRatio: 63.7,
          politeClosings: 20,
          totalClosings: 5154,
          ghostedEdits: 1366,
          endedOnError: 380,
        },
        prompts: {
          totalUser: 23_194,
          oneWord: 819,
          cavemanUnder15: 2444,
          wallOver2k: 2824,
          allCapsRage: 23,
          multiQ: 31,
          broDude: 216,
          sorryAfterEsc: 18,
          swearsShort: 342,
          nightSwearRate: 0.0187,
          daySwearRate: 0.0144,
          topCaveman: [{ text: 'do it', count: 170 }],
        },
        rebounds: { within15m: 128, twoTimingDays: 128 },
        branches: { tracked: 2678, onMain: 1164, worktrees: 600 },
        verbatimQuotes: ['Sounds like we are just guessing right now.', 'Can you do an unslop pass on it?'],
        leakedThoughts: ['The user said ok with nothing preceding it.'],
      },
    };

    const dims: [number, number, number][] = [
      [0, 1080, 1350],
      [1, 1600, 900],
      [2, 1200, 628],
      [3, 1080, 1920],
    ];
    for (let sIdx = 0; sIdx < 6; sIdx++) {
      for (const [aIdx, W, H] of dims) {
        const { painted, styles, aspects } = runPage(richData);
        aspects[aIdx]!.click();
        const before = painted.length;
        styles[sIdx]!.click();
        const drawn = painted.slice(before);
        expect(drawn.length).toBeGreaterThan(5);
        const text = drawn.map((p) => p.text).join(' | ');
        expect(text).toContain(WRAPPED_CMD);
        expect(text).toContain(SITE_HOST);
        // Stealth ON by default: private client repo and filename never leak.
        expect(text).not.toContain('acme-secret-client');
        expect(text).not.toContain('ledger.ts');
        for (const p of drawn) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x + p.text.length * p.size * 0.5).toBeLessThanOrEqual(W + 2);
          expect(p.y).toBeGreaterThan(0);
          expect(p.y).toBeLessThanOrEqual(H);
        }
      }
    }
  });

  test('Stealth Mode redacts private repo names behind censor bars by default and reveals on toggle', () => {
    const secretData: WrappedData = {
      ...DATA,
      projects: [{ name: 'acme-secret-client', tokens: 900_000_000, costUSD: 3000, sessions: 1800, share: 0.75 }],
    };
    const { painted, byId } = runPage(secretData);
    const initial = painted.map((p) => p.text).join(' ');
    expect(initial).toContain('STEALTH ON');
    expect(initial).not.toContain('acme-secret-client');

    const n = painted.length;
    byId.get('wc-stealth')!.click();
    const revealed = painted
      .slice(n)
      .map((p) => p.text)
      .join(' ');
    expect(revealed).toContain('ACME-SECRET-CLIENT');
  });

  test('reroll swaps the comparison line for a different one', () => {
    const { painted, byId } = runPage(DATA);
    const isComparison = (t: string): boolean =>
      t.startsWith('THAT’S') || t.includes('YEARS OF') || t.includes('READS');
    const before = painted.filter((p) => isComparison(p.text)).map((p) => p.text);
    expect(before.length).toBeGreaterThan(0);
    const n = painted.length;
    byId.get('wc-eq')!.click();
    const after = painted
      .slice(n)
      .filter((p) => isComparison(p.text))
      .map((p) => p.text);
    expect(after.length).toBeGreaterThan(0);
    expect(after.join(' ')).not.toBe(before.join(' '));
  });

  test('a persona-less year leads with the biggest honest number', () => {
    const { painted } = runPage({ ...DATA, persona: null });
    const all = painted.map((p) => p.text).join(' | ');
    expect(all).toContain('1.20B');
    expect(all).toContain('YOUR 2026 IN REVIEW');
  });

  test('a local-model year shows replies instead of a $0 receipt', () => {
    const { painted } = runPage({
      ...DATA,
      totals: { ...DATA.totals, costUSD: 0, tokens: 0 },
    });
    const all = painted.map((p) => p.text).join(' | ');
    expect(all).toContain('REPLIES');
    expect(all).not.toContain('$0');
    expect(all).not.toContain('TOKENS');
  });

  test('the accent is pickable, not fixed to the deck rotation', () => {
    const { painted, swatches, slide } = runPage(DATA);
    const html = renderWrappedHtml(DATA);
    expect((html.match(/class="sw[ "]/g) ?? []).length).toBe(6);
    expect((html.match(/class="sw on"/g) ?? []).length).toBe(1);
    const n = painted.length;
    swatches[3]!.click();
    expect(painted.length).toBeGreaterThan(n);
    expect(slide.props['--a']).toBe('#65A30D');
    expect(swatches[3]!.classNames.has('on')).toBe(true);
  });

  test('prints the project site on the image across aspects', () => {
    const { aspects, painted } = runPage(DATA);
    expect(painted.map((p) => p.text).join(' | ')).toContain(SITE_HOST);

    for (const idx of [1, 2, 3]) {
      const before = painted.length;
      aspects[idx]!.click();
      expect(
        painted
          .slice(before)
          .map((p) => p.text)
          .join(' | '),
      ).toContain(SITE_HOST);
    }
  });

  test('an empty year has no share slide at all', () => {
    const html = renderWrappedHtml({
      ...DATA,
      totals: { ...DATA.totals, sessions: 0 },
    });
    expect(html).not.toContain('id="wcard-data"');
    expect(html).not.toContain('class="card sharecard"');
  });
});

describe('short reel', () => {
  const fun = (id: string, score: number) => ({
    id,
    kicker: 'k',
    title: 't',
    stats: [{ big: '12', label: 'x' }],
    score,
  });
  const RICH: WrappedData = {
    ...DATA,
    fun: [fun('friction', 0.5), fun('relationship', 0.9), fun('lies', 0.7)],
    wordOfYear: { word: 'refactor', count: 40, sessions: 10, runnersUp: [] },
  };
  const ids = (html: string, attr = '') =>
    [...html.matchAll(new RegExp(`<section class="card[^"]*" id="([^"]+)"${attr}`, 'g'))].map((m) => m[1]);

  test('keeps the hook, the headline, the two best fun cards, the word, the payoff and the share when reel mode is enabled', () => {
    const html = renderWrappedHtml(RICH, { full: false });
    expect(ids(html, ' data-reel')).toEqual([
      'cover',
      'tokens',
      'fun-relationship',
      'fun-lies',
      'word',
      'persona',
      'share',
    ]);
    // Everything else is still on the page, one click away.
    expect(ids(html).length).toBeGreaterThan(ids(html, ' data-reel').length + 2);
  });

  test('opens on the full deck by default and on the short reel when full: false', () => {
    const def = renderWrappedHtml(RICH);
    expect(def).toContain('<body>');
    expect(def).not.toContain('id="fullcut"');
    const short = renderWrappedHtml(RICH, { full: false });
    expect(short).toContain('<body class="reel">');
    expect(short).toMatch(/id="fullcut">▸ The full cut — all \d+ slides/);
  });

  test('a deck too short to cut has no reel', () => {
    const html = renderWrappedHtml({ ...DATA, totals: { ...DATA.totals, sessions: 0 } }, { full: false });
    expect(html).toContain('<body>');
    expect(ids(html, ' data-reel')).toEqual([]);
    expect(html).not.toContain('id="fullcut"');
  });
});

describe('per-slide images', () => {
  const RICH: WrappedData = {
    ...DATA,
    fun: [
      {
        id: 'friction',
        kicker: 'the friction reel',
        title: 'It wasn’t always pretty.',
        stats: [
          { big: '649', label: 'times you cut Claude off mid-task', sub: 'you hit Escape like it owed you money.' },
          { big: '11,609', label: 'errors weathered together' },
        ],
        score: 0.9,
      },
    ],
    wordOfYear: { word: 'refactor', count: 40, sessions: 10, runnersUp: ['real'] },
    extras: [{ headline: 'You paid $4k to be told you were right.', footnote: 'improvised by Claude from your stats' }],
  };

  test('every content slide gets copy and save buttons', () => {
    const { slideButtons } = runPage(RICH);
    const ids = [...new Set([...slideButtons.keys()].map((k) => k.split(':')[1]))].sort();
    expect(ids).toContain('tokens');
    expect(ids).toContain('cost');
    expect(ids).toContain('showedup');
    expect(ids).toContain('rhythm');
    expect(ids).toContain('projects');
    expect(ids).toContain('bigday');
    expect(ids).toContain('fun-friction');
    expect(ids).toContain('word');
    expect(ids).toContain('extra-0');
    expect(ids).toContain('persona');
  });

  test('save paints the slide’s words and the command, inside the poster', () => {
    const { slideButtons, slidePainted } = runPage(RICH);
    slideButtons.get('save:fun-friction')!.click();
    const painted = slidePainted.at(-1)!;
    const all = painted.map((p) => p.text).join(' | ');
    expect(all).toContain('THE FRICTION REEL');
    expect(all).toContain('649');
    expect(all).toContain('times you cut Claude off mid-task');
    expect(all).toContain('11,609');
    expect(all).toContain(WRAPPED_CMD);
    for (const p of painted) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + p.text.length * p.size * 0.5).toBeLessThanOrEqual(1080);
      expect(p.y).toBeLessThanOrEqual(1350);
    }
  });

  test('a roast slide keeps its provenance on the image', () => {
    const { slideButtons, slidePainted } = runPage(RICH);
    slideButtons.get('copy:extra-0')!.click();
    const all = slidePainted
      .at(-1)!
      .map((p) => p.text)
      .join(' ');
    expect(all).toContain('IMPROVISED BY CLAUDE');
  });

  test('Stealth Mode redacts raw prompt quotes on the loop poster', () => {
    const withLoop: WrappedData = {
      ...DATA,
      loops: {
        count: 5,
        medianMs: 60_000,
        longest: {
          durationMs: 45 * 60_000,
          steps: 120,
          tokens: 500_000,
          date: '2026-07-01',
          startClock: '2:15 AM',
          project: 'acme-secret-client',
          prompt: 'fix the secret customer billing endpoint',
        },
      },
    };
    const { slideButtons, slidePainted } = runPage(withLoop);
    slideButtons.get('save:loop')!.click();
    const all = slidePainted
      .at(-1)!
      .map((p) => p.text)
      .join(' ');
    expect(all).toContain('REDACTED IN STEALTH MODE');
    expect(all).not.toContain('secret customer billing');
  });
});

describe('Braun/TE story cards, real quotes, and bespoke awards', () => {
  test('Caught On Tape plays back real verbatim quotes + leaked thoughts, cycles quotes, and Toxic Friend renders #1 model', () => {
    const rich: WrappedData = {
      ...DATA,
      models: [
        {
          id: 'claude-opus-4-6',
          label: 'Opus 4.6',
          messages: 4000,
          tokens: 900_000_000,
          share: 0.75,
          firstSeen: '2026-01-01',
          firstTopDay: '2026-01-01',
        },
      ],
      content: {
        indexedSessions: 20,
        phrases: [{ id: 'interrupts', role: 'user', count: 120 }],
        monologue: null,
        driveBys: null,
        abandoned: null,
        errors: null,
        topFiles: [],
        topCommands: [],
        words: [],
        depthMedian: 10,
        verbatimQuotes: ['Sounds like we are just guessing right now.', 'Can you do an unslop pass on it?'],
        leakedThoughts: ['The user said ok with nothing preceding it.'],
      },
    };
    const { styles, byId, finishes, painted } = runPage(rich);
    const n1 = painted.length;
    styles[2]!.click(); // tape
    const t1 = painted
      .slice(n1)
      .map((p) => p.text)
      .join(' ');
    expect(t1).toContain('Sounds like we are just guessing right now.');
    expect(t1).toContain('The user said ok with nothing preceding it.');
    expect(t1).toContain(WRAPPED_CMD);

    const n1b = painted.length;
    byId.get('wc-quote-next')!.click();
    const t2 = painted
      .slice(n1b)
      .map((p) => p.text)
      .join(' ');
    expect(t2).toContain('Can you do an unslop pass on it?');

    finishes[1]!.click(); // slate dark finish

    const n2 = painted.length;
    styles[5]!.click(); // buddy
    const pAll = painted
      .slice(n2)
      .map((p) => p.text)
      .join(' | ');
    expect(pAll).toContain('TOXIC BEST FRIEND');
    expect(pAll).toContain('Opus 4.6');
    expect(pAll).toContain('120');
  });

  test('bespoke AI awards (Job Title + Movie Poster) lead Spec Sheet & Movie, cycle via wc-roast-next, and swap back', () => {
    const roasted: WrappedData = {
      ...DATA,
      extras: [
        {
          title: 'Chief Officer of 5am Hotfixes',
          headline: 'You paid $4k to hear you were right.',
          subline: 'And still never said thank you once.',
          footnote: 'improvised by Claude from your stats',
        },
        {
          title: 'Your Year As A Movie',
          headline: 'EVERYTHING EVERYWHERE ALL ON MAIN',
          subline: 'One developer, four buttons, and a Friday that refused to end.',
          footnote: 'improvised by Claude from your stats',
        },
      ],
    };
    const { painted, byId, styles } = runPage(roasted);
    const first = painted.map((p) => p.text).join(' ');
    expect(first).toContain('Chief Officer of 5am Hotfixes');
    expect(first).toContain('You paid $4k to hear you were right.');
    expect(first).toContain('And still never said thank you once.');
    expect(first).toContain('IMPROVISED BY CLAUDE');
    expect(first).not.toContain('best thinking');

    const n1 = painted.length;
    byId.get('wc-roast-next')!.click();
    const second = painted
      .slice(n1)
      .map((p) => p.text)
      .join(' ');
    expect(second).toContain('EVERYTHING EVERYWHERE ALL ON MAIN');

    const n2 = painted.length;
    styles[3]!.click(); // movie
    const mv = painted
      .slice(n2)
      .map((p) => p.text)
      .join(' ');
    expect(mv).toContain('EVERYTHING EVERYWHERE ALL ON MAIN');
    expect(mv).toContain('One developer, four buttons');
    expect(mv).toContain('IMPROVISED BY CLAUDE');

    styles[0]!.click();
    const n3 = painted.length;
    byId.get('wc-roast')!.click();
    const after = painted
      .slice(n3)
      .map((p) => p.text)
      .join(' ');
    expect(after).toContain('best thinking');
    expect(after).not.toContain('IMPROVISED BY');
  });

  test('hand-written extras are not treated as a roast', () => {
    const { painted } = runPage({ ...DATA, extras: [{ headline: 'A note from me.' }] });
    expect(painted.map((p) => p.text).join(' ')).not.toContain('A note from me.');
  });
});
