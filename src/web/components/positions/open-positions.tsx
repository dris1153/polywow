import { fmtPrice, fmtR, fmtUsd } from '../../lib/format';
import type { PositionRow, Trade } from '../../lib/types';
import { Chip, Empty, Panel } from '../ui';
import { StopTargetTrack } from './stop-target-track';

/** Open R: how far the mark has moved from the entry in units of the planned stop distance. */
function rNow(p: PositionRow, t: Trade | undefined): number | null {
  if (!t || p.markPx === null) return null;
  const risk = Math.abs(t.entry - t.stopLoss);
  return risk > 0 ? ((p.markPx - t.entry) * (t.direction === 'long' ? 1 : -1)) / risk : null;
}

const Th = ({ children, className = '' }: { children?: React.ReactNode; className?: string }) => <th className={`label px-3 py-2 text-left font-medium ${className}`}>{children}</th>;

export function OpenPositions({ positions, active }: { positions: PositionRow[] | null; active: Map<string, Trade> }) {
  return (
    <Panel title={`Open positions${positions ? ` · ${positions.length}` : ''}`}>
      {!positions || positions.length === 0 ? (
        <Empty>No open positions.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <Th>Pair</Th>
                <Th>Side</Th>
                <Th className="text-right">Size</Th>
                <Th className="text-right">Entry</Th>
                <Th className="text-right">Mark</Th>
                <Th className="text-right">uPnL</Th>
                <Th className="text-right">R now</Th>
                <Th>Stop to target</Th>
                <Th>Owner</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {positions.map((p) => {
                const t = active.get(p.instId);
                const r = rNow(p, t);
                const upl = p.upl ?? 0;
                return (
                  <tr key={p.instId} className="transition-colors hover:bg-raised/50">
                    <td className="px-3 py-3 font-medium">
                      <a href={`#/?pair=${p.instId}`} className="hover:text-accent">
                        {p.instId.replace('-USDT-SWAP', '')}
                      </a>
                    </td>
                    <td className={`px-3 py-3 font-mono text-xs uppercase ${p.pos > 0 ? 'text-long' : 'text-short'}`}>{p.pos > 0 ? 'long' : 'short'}</td>
                    <td className="num px-3 py-3 text-right">{Math.abs(p.pos)}</td>
                    <td className="num px-3 py-3 text-right">{fmtPrice(p.avgPx)}</td>
                    <td className="num px-3 py-3 text-right">{fmtPrice(p.markPx)}</td>
                    <td className={`num px-3 py-3 text-right ${upl >= 0 ? 'text-long' : 'text-short'}`}>{fmtUsd(p.upl)}</td>
                    <td className="num px-3 py-3 text-right">{fmtR(r)}</td>
                    <td className="px-3 py-3">{t ? <StopTargetTrack entry={t.entry} stop={t.stopLoss} target={t.takeProfit} mark={p.markPx} /> : <span className="text-xs text-faint">no engine plan</span>}</td>
                    <td className="px-3 py-3">{p.engine ? <Chip tone="pass">engine</Chip> : <Chip>external</Chip>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
