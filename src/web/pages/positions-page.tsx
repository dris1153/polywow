import { DailyLossMeter } from '../components/daily-loss-meter';
import { EquityChart } from '../components/equity-chart';
import { OpenPositions } from '../components/positions/open-positions';
import { TradesTable } from '../components/positions/trades-table';
import { Stat } from '../components/stat';
import { Empty, Panel } from '../components/ui';
import { fmtUsd } from '../lib/format';
import { usePoll } from '../lib/hooks';
import type { PositionRow, Trade } from '../lib/types';
import { useDashboard } from '../state/dashboard-store';

const DAY_MS = 86_400_000;
const DAILY_LIMIT_PCT = 3;

export function PositionsPage() {
  const { status, engine } = useDashboard();
  const positions = usePoll<PositionRow[]>('/api/positions', 5000);
  const trades = usePoll<Trade[]>('/api/trades?limit=100', 10_000);
  const equity = usePoll<{ ts: number; equity: number }[]>('/api/equity?days=7', 30_000);

  const dayStartTs = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  const dayStart = equity.data?.find((p) => p.ts >= dayStartTs)?.equity ?? null;
  const active = new Map((trades.data ?? []).filter((t) => t.status === 'open').map((t) => [t.instId, t]));
  const closed = (trades.data ?? []).filter((t) => t.status === 'closed');
  const total = closed.reduce((a, t) => a + (t.pnlUsd ?? 0), 0);
  const wins = closed.filter((t) => (t.pnlUsd ?? 0) > 0).length;

  return (
    <div className="space-y-4">
      {engine && !engine.enabled && (
        <p className="card px-4 py-3 text-sm text-mute">The execution engine is off (EXECUTION=0): positions are read straight from the exchange and equity history is not recorded.</p>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <section className="card p-5">
          <Stat label="Equity (USDT)" value={fmtUsd(status?.equity)} note={`${positions.data?.length ?? 0} open positions`} />
        </section>
        <section className="card p-5">
          <p className="label mb-3">Today</p>
          <DailyLossMeter dayStart={dayStart} equity={status?.equity ?? null} limitPct={DAILY_LIMIT_PCT} />
        </section>
        <section className="card p-5">
          <Stat label="Engine trades, last 100" value={fmtUsd(total)} tone={total >= 0 ? 'long' : 'short'} note={`${closed.length} closed, ${closed.length ? Math.round((wins / closed.length) * 100) : 0}% winners`} />
        </section>
      </div>
      <Panel title="Equity, last 7 days">{equity.data && equity.data.length > 1 ? <EquityChart points={equity.data} /> : <Empty>The curve appears once the engine has recorded a few 5-minute snapshots.</Empty>}</Panel>
      <OpenPositions positions={positions.data} active={active} />
      <TradesTable trades={trades.data} />
    </div>
  );
}
