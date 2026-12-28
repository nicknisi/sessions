import { describe, test, expect } from 'bun:test';
import { aggregate } from './aggregate.ts';
import { computeFacets, computeBurn } from './facets.ts';
import { toUsageReport } from './schema.ts';
import { renderReportTerminalCard, dailySparkline } from './terminal.ts';
import type { UsageEvent } from './parsers/types.ts';

function sampleReport() {
  const events: UsageEvent[] = [
    {
      tool: 'claude-code',
      provider: 'anthropic',
      model: 'claude-opus-4-6',
      timestamp: '2026-06-01T14:30:00Z',
      sessionId: 's1',
      projectPath: '/Users/x/Developer/sessions',
      tokens: { input: 50_000, output: 10_000, cacheRead: 2_000_000, cacheWrite: 5_000 },
    },
    {
      tool: 'claude-code',
      provider: 'anthropic',
      model: 'claude-opus-4-6',
      timestamp: '2026-06-02T15:00:00Z',
      sessionId: 's2',
      projectPath: '/Users/x/Developer/sessions',
      tokens: { input: 100_000, output: 20_000, cacheRead: 5_000_000, cacheWrite: 10_000 },
    },
  ];
  const data = aggregate({
    events,
    prs: [],
    now: '2026-06-03T00:00:00Z',
    tz: 'UTC',
    exclude: new Set<string>(),
    priorDaily: [],
  });
  const report = toUsageReport(data, computeFacets(events, 'UTC'));
  report.period = { from: '2026-06-01', to: '2026-06-02' };
  report.burn = computeBurn(events, [], { from: '2026-06-01', to: '2026-06-02' }, '2026-06-03');
  return report;
}

describe('report terminal card', () => {
  test('is a closed box with every row the exact same width', () => {
    const card = renderReportTerminalCard(sampleReport(), false);
    const lines = card.trimEnd().split('\n');
    expect(lines[0]!.startsWith('╭')).toBe(true);
    expect(lines[0]!.endsWith('╮')).toBe(true);
    expect(lines.at(-1)!.startsWith('╰')).toBe(true);
    expect(lines.at(-1)!.endsWith('╯')).toBe(true);
    const w = [...lines[0]!].length;
    for (const l of lines) expect([...l].length).toBe(w);
  });

  test('carries headline totals, cache savings, pace, top model and project', () => {
    const card = renderReportTerminalCard(sampleReport(), false);
    expect(card).toContain('SESSIONS REPORT');
    expect(card).toContain('at list prices');
    expect(card).toContain('tokens');
    expect(card).toContain('cache hit');
    expect(card).toContain('saved');
    expect(card).toContain('/day');
    expect(card).toContain('top model:');
    expect(card).toContain('top project:');
    expect(card).toContain('sessions');
  });

  test('dailySparkline renders one glyph per day', () => {
    const s = dailySparkline(sampleReport().daily);
    expect([...s].length).toBe(2);
    expect(s[1]).toBe('█');
  });
});
