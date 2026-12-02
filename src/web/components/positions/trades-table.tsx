import { fmtDateTime, fmtR, fmtUsd } from '../../lib/format';
import type { Trade } from '../../lib/types';
import { EmptyFox } from '../game/empty-fox';
import { Chip, Panel } from '../ui';

const STATUS_TONE = { closed: 'info', open: 'pass', pending: 'veto', expired: 'reject', failed: 'error' } as const;

const Th = ({ children, className = '' }: { children?: React.ReactNode; className?: string }) => <th className={`label px-3 py-2 text-left font-medium ${className}`}>{children}</th>;

/** Trades the engine placed. R is the realised PnL over the planned risk of the trade. */
export function TradesTable({ trades }: { trades: Trade[] | null }) {
  return (
    <Panel title="Engine trades">
      {!trades || trades.length === 0 ? (
        <EmptyFox line="trades" />
      ) : (
        <>
        <ul className="divide-y divide-line sm:hidden">
          {trades.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-4 py-1 text-sm">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2">
                  <a href={`#/?pair=${t.instId}`} className="py-2.5 font-medium hover:text-accent max-sm:min-w-11">
                    {t.instId.replace('-USDT-SWAP', '')}
                  </a>
                  <span className={`font-mono text-xs uppercase ${t.direction === 'long' ? 'text-long' : 'text-short'}`}>{t.direction}</span>
                  <Chip tone={STATUS_TONE[t.status]}>{t.status}</Chip>
                </p>
                <p className="num mt-0.5 text-xs text-mute">
                  {fmtDateTime(t.createdAt)}
                  {t.closeReason ?? t.note ? ` · ${t.closeReason ?? t.note}` : ''}
                </p>
              </div>
              <div className="text-right">
                <p className={`num ${(t.pnlUsd ?? 0) >= 0 ? 'text-long' : 'text-short'}`}>{t.pnlUsd === null ? '-' : fmtUsd(t.pnlUsd)}</p>
                <p className="num text-xs text-mute">{t.pnlUsd !== null && t.riskUsd > 0 ? fmtR(t.pnlUsd / t.riskUsd) : '-'}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <Th>Opened</Th>
                <Th>Pair</Th>
                <Th>Side</Th>
                <Th>Status</Th>
                <Th>Exit</Th>
                <Th className="text-right">PnL</Th>
                <Th className="text-right">R</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {trades.map((t) => (
                <tr key={t.id} className="transition-colors hover:bg-raised/50">
                  <td className="num px-3 py-2.5 text-xs text-mute">{fmtDateTime(t.createdAt)}</td>
                  <td className="px-3 py-2.5 font-medium">
                    <a href={`#/?pair=${t.instId}`} className="hover:text-accent">
                      {t.instId.replace('-USDT-SWAP', '')}
                    </a>
                  </td>
                  <td className={`px-3 py-2.5 font-mono text-xs uppercase ${t.direction === 'long' ? 'text-long' : 'text-short'}`}>{t.direction}</td>
                  <td className="px-3 py-2.5">
                    <Chip tone={STATUS_TONE[t.status]}>{t.status}</Chip>
                  </td>
                  <td className="px-3 py-2.5 text-mute">{t.closeReason ?? t.note ?? ''}</td>
                  <td className={`num px-3 py-2.5 text-right ${(t.pnlUsd ?? 0) >= 0 ? 'text-long' : 'text-short'}`}>{t.pnlUsd === null ? '-' : fmtUsd(t.pnlUsd)}</td>
                  <td className="num px-3 py-2.5 text-right">{t.pnlUsd !== null && t.riskUsd > 0 ? fmtR(t.pnlUsd / t.riskUsd) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Panel>
  );
}
