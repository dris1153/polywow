import { fmtPct, fmtUsd } from '../lib/format';
import { Meter } from './meter';

/** Today's PnL against the engine's daily loss limit: the bar fills as the loss approaches the limit. */
export function DailyLossMeter({ dayStart, equity, limitPct }: { dayStart: number | null; equity: number | null; limitPct: number }) {
  if (dayStart === null || equity === null) return <p className="text-sm text-mute">No equity snapshot for today yet.</p>;
  const pnl = equity - dayStart;
  const pct = (pnl / dayStart) * 100;
  const used = Math.max(0, Math.min(1, -pct / limitPct));
  return (
    <div>
      <p className={`num text-2xl leading-none font-medium ${pnl >= 0 ? 'text-long' : 'text-short'}`}>
        {fmtUsd(pnl)} <span className="text-sm">{fmtPct(pct)}</span>
      </p>
      <div className="mt-3">
        <Meter label="Daily loss used" value={used} valueText={`${Math.round(used * 100)}% of ${limitPct}%`} tone={used > 0.66 ? 'short' : used > 0.33 ? 'veto' : 'accent'} />
      </div>
      <p className="mt-2 text-xs text-mute">Trading halts at -{limitPct}% for the UTC day ({fmtUsd(dayStart * (limitPct / 100))} from the day-start equity).</p>
    </div>
  );
}
