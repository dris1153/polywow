import { DailyLossMeter } from '../components/daily-loss-meter';
import { EquityChart } from '../components/equity-chart';
import { Chip, Empty, Panel } from '../components/ui';
import { fmtDateTime, fmtPrice, fmtR, fmtUsd } from '../lib/format';
import { usePoll } from '../lib/hooks';
import type { PositionRow, Trade } from '../lib/types';
import { useDashboard } from '../state/dashboard-store';

const DAY_MS = 86_400_000;
const DAILY_LIMIT_PCT = 3;

/** Open R: how far the mark has moved from the entry in units of the planned stop distance. */
function rNow(p: PositionRow, t: Trade | undefined): number | null {
  if (!t || p.markPx === null) return null;
  const risk = Math.abs(t.entry - t.stopLoss);
  return risk > 0 ? ((p.markPx - t.entry) * (t.direction === 'long' ? 1 : -1)) / risk : null;
}

const Th = ({ children }: { children?: React.ReactNode }) => <th className="px-3 py-2 text-left text-xs font-medium text-mute">{children}</th>;
const Td = ({ children, className = '' }: { children?: React.ReactNode; className?: string }) => <td className={`px-3 py-2 ${className}`}>{children}</td>;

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
      {engine && !engine.enabled && <p className="rounded border border-line bg-panel px-4 py-2 text-sm text-mute">The execution engine is off (EXECUTION=0): positions below are read straight from the exchange and equity history is not recorded.</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="Equity (USDT)"><p className="font-mono text-2xl font-semibold">{fmtUsd(status?.equity)}</p><p className="mt-1 text-xs text-mute">{positions.data?.length ?? 0} open positions</p></Panel>
        <Panel title="Today vs daily loss limit"><DailyLossMeter dayStart={dayStart} equity={status?.equity ?? null} limitPct={DAILY_LIMIT_PCT} /></Panel>
        <Panel title="Closed trades (last 100)"><p className={`font-mono text-2xl font-semibold ${total >= 0 ? 'text-long' : 'text-short'}`}>{fmtUsd(total)}</p><p className="mt-1 text-xs text-mute">{closed.length} trades, {closed.length ? Math.round((wins / closed.length) * 100) : 0}% winners</p></Panel>
      </div>
      <Panel title="Equity, last 7 days">{equity.data && equity.data.length > 1 ? <EquityChart points={equity.data} /> : <Empty>The curve appears once the engine has recorded a few 5-minute snapshots.</Empty>}</Panel>
      <Panel title="Open positions">
        {!positions.data || positions.data.length === 0 ? <Empty>No open positions.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><Th>Pair</Th><Th>Side</Th><Th>Size</Th><Th>Entry</Th><Th>Mark</Th><Th>uPnL</Th><Th>R now</Th><Th>To stop / target</Th><Th /></tr></thead><tbody className="divide-y divide-line">
            {positions.data.map((p) => {
              const t = active.get(p.instId);
              const r = rNow(p, t);
              return (
                <tr key={p.instId}>
                  <Td><a href={`#/pair/${p.instId}`} className="hover:text-accent">{p.instId}</a></Td>
                  <Td className={p.pos > 0 ? 'text-long' : 'text-short'}>{p.pos > 0 ? 'LONG' : 'SHORT'}</Td>
                  <Td className="font-mono">{Math.abs(p.pos)}</Td>
                  <Td className="font-mono">{fmtPrice(p.avgPx)}</Td>
                  <Td className="font-mono">{fmtPrice(p.markPx)}</Td>
                  <Td className={`font-mono ${(p.upl ?? 0) >= 0 ? 'text-long' : 'text-short'}`}>{fmtUsd(p.upl)}</Td>
                  <Td className="font-mono">{fmtR(r)}</Td>
                  <Td className="font-mono text-xs text-mute">{t && p.markPx ? `${(((p.markPx - t.stopLoss) / p.markPx) * 100).toFixed(1)}% / ${(((t.takeProfit - p.markPx) / p.markPx) * 100).toFixed(1)}%` : '-'}</Td>
                  <Td>{p.engine ? <Chip tone="pass">engine</Chip> : <Chip>external</Chip>}</Td>
                </tr>
              );
            })}
          </tbody></table></div>
        )}
      </Panel>
      <Panel title="Recent trades">
        {!trades.data || trades.data.length === 0 ? <Empty>The engine has not traded yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><Th>Opened</Th><Th>Pair</Th><Th>Side</Th><Th>Status</Th><Th>Exit</Th><Th>PnL</Th><Th>R</Th></tr></thead><tbody className="divide-y divide-line">
            {trades.data.map((t) => (
              <tr key={t.id}>
                <Td className="font-mono text-xs text-mute">{fmtDateTime(t.createdAt)}</Td>
                <Td><a href={`#/pair/${t.instId}`} className="hover:text-accent">{t.instId.replace('-USDT-SWAP', '')}</a></Td>
                <Td className={t.direction === 'long' ? 'text-long' : 'text-short'}>{t.direction}</Td>
                <Td>{t.status}</Td>
                <Td className="text-mute">{t.closeReason ?? t.note ?? ''}</Td>
                <Td className={`font-mono ${(t.pnlUsd ?? 0) >= 0 ? 'text-long' : 'text-short'}`}>{t.pnlUsd === null ? '-' : fmtUsd(t.pnlUsd)}</Td>
                <Td className="font-mono">{t.pnlUsd !== null && t.riskUsd > 0 ? fmtR(t.pnlUsd / t.riskUsd) : '-'}</Td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </Panel>
    </div>
  );
}
