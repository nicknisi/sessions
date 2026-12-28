// Rounded terminal summary card for `sessions report` — sister of src/wrapped/terminal.ts.
// Printed to stderr before opening the browser (and to stdout with `--format card`).
import { C } from '../colors.ts';
import type { UsageReport } from './schema.ts';

const INNER = 56;
const SPARKS = '▁▂▃▄▅▆▇█';

const fmtInt = (n: number): string => n.toLocaleString('en-US');

function fmtTokens(n: number): string {
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

const fmtUSD0 = (n: number): string => '$' + fmtInt(Math.round(n));
const width = (s: string): number => [...s].length;

function clip(s: string, max: number): string {
  const chars = [...s];
  return chars.length <= max ? s : chars.slice(0, Math.max(1, max - 1)).join('') + '…';
}

export function dailySparkline(daily: UsageReport['daily'], max = INNER): string {
  if (daily.length === 0) return '';
  const byCost = daily.some((d) => d.costUSD > 0);
  const vals = daily.map((d) => (byCost ? d.costUSD : d.messages)).slice(-max);
  const peak = Math.max(...vals, 1e-9);
  return vals.map((v) => (v <= 0 ? ' ' : SPARKS[Math.min(7, Math.floor((v / peak) * 7.999))])).join('');
}

export function renderReportTerminalCard(r: UsageReport, color = true): string {
  const purple = color ? C.purple : '';
  const gray = color ? C.gray : '';
  const bold = color ? C.bold : '';
  const reset = color ? C.reset : '';

  const rows: [string, string][] = [];
  const row = (plain: string, styled = plain) => rows.push([plain, styled]);
  const blank = () => row('');

  const brand = 'SESSIONS REPORT';
  const period =
    r.period.from === r.period.to
      ? r.period.from
      : r.period.from.slice(0, 4) === r.period.to.slice(0, 4)
        ? `${r.period.from} → ${r.period.to.slice(5)}`
        : `${r.period.from} → ${r.period.to}`;
  const gap = Math.max(1, INNER - brand.length - width(period));
  row(
    `${brand}${' '.repeat(gap)}${period}`,
    `${purple}${bold}${brand}${reset}${' '.repeat(gap)}${gray}${period}${reset}`,
  );
  blank();

  const s = r.summary;
  const stats: [string, string][] = [];
  if (s.totalCostUSD > 0) stats.push([fmtUSD0(s.totalCostUSD), 'at list prices']);
  else stats.push([fmtInt(s.messages), 'messages']);
  if (s.totalTokens > 0) stats.push([fmtTokens(s.totalTokens), 'tokens']);
  stats.push([fmtInt(s.sessions), 'sessions']);
  stats.push(
    s.longestStreakDays > 1 ? [`${s.longestStreakDays}-day`, 'streak'] : [fmtInt(s.activeDays), 'active days'],
  );

  const cell = 27;
  for (let i = 0; i < stats.length; i += 2) {
    const pair = stats.slice(i, i + 2);
    const plain = pair.map(([v, l]) => `${v} ${l}`.padEnd(cell)).join('');
    const styled = pair
      .map(([v, l]) => {
        const w = width(`${v} ${l}`);
        return `${purple}${bold}${v}${reset} ${gray}${l}${reset}${' '.repeat(Math.max(1, cell - w))}`;
      })
      .join('');
    row(plain.trimEnd(), styled.trimEnd());
  }

  const spark = dailySparkline(r.daily);
  if (spark) {
    blank();
    row(spark, `${purple}${spark}${reset}`);
  }

  const hasFooter = r.cache.cacheReadTokens > 0 || r.burn !== null || r.byModel.length > 0 || r.byProject.length > 0;
  if (hasFooter) blank();

  if (r.cache.cacheReadTokens > 0) {
    const pct = `${(r.cache.hitRate * 100).toFixed(1)}%`;
    const saved = fmtUSD0(r.cache.savedUSD);
    const plain = `${pct} cache hit · ${saved} saved`;
    row(
      plain,
      `${bold}${pct}${reset} ${gray}cache hit ·${reset} ${purple}${bold}${saved}${reset} ${gray}saved${reset}`,
    );
  }

  if (r.burn) {
    const b = r.burn;
    const perDay = `${fmtUSD0(b.dailyMeanUSD)}/day`;
    let tailPlain = '';
    let tailStyled = '';
    if (b.changePct !== null) {
      const sign = b.changePct >= 0 ? '+' : '';
      const pct = `${sign}${Math.round(b.changePct * 100)}%`;
      tailPlain = ` · ${pct} vs prior ${b.periodDays}d`;
      tailStyled = ` ${gray}·${reset} ${bold}${pct}${reset} ${gray}vs prior ${b.periodDays}d${reset}`;
    } else if (b.inProgress) {
      const proj = fmtUSD0(b.projectedUSD);
      tailPlain = ` · proj ${proj}`;
      tailStyled = ` ${gray}· proj${reset} ${bold}${proj}${reset}`;
    }
    row(`${perDay}${tailPlain}`, `${bold}${perDay}${reset}${tailStyled}`);
  }

  if (r.byModel.length > 0) {
    const m = r.byModel[0]!;
    const cost = fmtUSD0(m.costUSD);
    const prefix = 'top model:   ';
    const name = clip(m.label, Math.max(8, INNER - prefix.length - cost.length - 3));
    const plain = `${prefix}${name} (${cost})`;
    row(plain, `${gray}${prefix}${reset}${bold}${name}${reset} ${gray}(${cost})${reset}`);
  }

  if (r.byProject.length > 0) {
    const p = r.byProject[0]!;
    const cost = fmtUSD0(p.costUSD);
    const prefix = 'top project: ';
    const name = clip(p.label, Math.max(8, INNER - prefix.length - cost.length - 3));
    const plain = `${prefix}${name} (${cost})`;
    row(plain, `${gray}${prefix}${reset}${bold}${name}${reset} ${gray}(${cost})${reset}`);
  }

  const bar = '─'.repeat(INNER + 2);
  const lines = [`${gray}╭${bar}╮${reset}`];
  for (const [plain, styled] of rows) {
    lines.push(`${gray}│${reset} ${styled}${' '.repeat(Math.max(0, INNER - width(plain)))} ${gray}│${reset}`);
  }
  lines.push(`${gray}╰${bar}╯${reset}`);
  return lines.join('\n') + '\n';
}
