import { fmtPct, fmtUsd } from '../lib/format';

/** Today's PnL against the engine's daily loss limit: the bar fills as the loss approaches the limit. */
export function DailyLossMeter({ dayStart, equity, limitPct }: { dayStart: number | null; equity: number | null; limitPct: number }) {
  if (dayStart === null || equity === null) return <p className="text-sm text-mute">No equity snapshot for today yet.</p>;
  const pnl = equity - dayStart;
  const pct = (pnl / dayStart) * 100;
  const used = Math.max(0, Math.min(1, -pct / limitPct));
  return (
    <div>
      <p className={`font-mono text-2xl font-semibold ${pnl >= 0 ? 'text-long' : 'text-short'}`}>
        {fmtUsd(pnl)} <span className="text-sm">{fmtPct(pct)}</span>
      </p>
      <div className="mt-2 h-2 rounded bg-line" role="meter" aria-valuemin={0} aria-valuemax={limitPct} aria-valuenow={Math.max(0, -pct)} aria-label="Daily loss used">
        <div className={`h-2 rounded ${used > 0.66 ? 'bg-short' : used > 0.33 ? 'bg-veto' : 'bg-accent'}`} style={{ width: `${used * 100}%` }} />
      </div>
      <p className="mt-1 text-xs text-mute">Trading halts at -{limitPct}% for the UTC day ({fmtUsd(dayStart * (limitPct / 100))} from the day-start equity).</p>
    </div>
  );
}
