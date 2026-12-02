import { AiValueCard } from '../components/ai-value-card';
import { Badges } from '../components/game/badges';
import { LicenceHeader } from '../components/gate/licence-header';
import { Stat } from '../components/stat';
import { Chip, Panel } from '../components/ui';
import { fmtPct } from '../lib/format';
import { usePoll } from '../lib/hooks';
import type { BacktestReport, GateInfo } from '../lib/types';
import { useGame } from '../state/game-store';

const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);

export function GatePage() {
  const gate = usePoll<GateInfo>('/api/gate', 60_000);
  const id = gate.data?.latest?.id;
  const report = usePoll<{ report: BacktestReport }>(id ? `/api/backtest?id=${id}` : null, 300_000).data?.report;
  const folds = report?.walkForward.folds ?? [];
  const worst = Math.max(1, ...folds.map((f) => Math.abs(f.defaultTest.totalReturnPct)));
  const m = report?.walkForward.pooledDefault;
  const { badges } = useGame();

  return (
    <div className="space-y-4">
      <LicenceHeader gate={gate.data} report={report} />
      <Badges badges={badges} />
      {report && m && (
        <>
          <section className="card p-5">
            <p className="label mb-4">Report · {report.label}</p>
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4 xl:grid-cols-8">
              <Stat label="Data range" value={<span className="text-base">{day(report.range.from)}</span>} note={`to ${day(report.range.to)}`} />
              <Stat label="Pairs" value={report.pairs} />
              <Stat label="Attempt" value={`#${report.attempt}`} />
              <Stat label="OOS trades" value={m.trades} />
              <Stat label="Expectancy" value={`${m.expectancyR.toFixed(3)}R`} tone={m.expectancyR >= 0 ? 'long' : 'short'} note={`± ${m.expectancySe.toFixed(3)}`} />
              <Stat label="Profit factor" value={m.profitFactor.toFixed(2)} tone={m.profitFactor >= 1 ? 'long' : 'short'} />
              <Stat label="Max drawdown" value={`${m.maxDrawdownPct.toFixed(1)}%`} />
              <Stat label="Return (OOS)" value={fmtPct(m.totalReturnPct, 1)} tone={m.totalReturnPct >= 0 ? 'long' : 'short'} note={`win rate ${(m.winRate * 100).toFixed(0)}%`} />
            </div>
          </section>
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Gate checks">
              <ul className="space-y-2.5 text-sm">
                {report.gate.checks.map((c) => (
                  <li key={c.name} className="flex items-center gap-3">
                    <Chip tone={c.pass ? 'pass' : 'error'}>{c.pass ? '✓ pass' : '✗ fail'}</Chip>
                    <span className="flex-1">{c.name}</span>
                    <span className="num text-xs text-mute">
                      {c.value.toFixed(3)} <span className="text-faint">vs {c.threshold}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="Out-of-sample return per fold">
              <ul className="space-y-2">
                {folds.map((f) => (
                  <li key={f.testFrom} className="flex items-center gap-3 text-xs" title={`${f.defaultTest.trades} trades, expectancy ${f.defaultTest.expectancyR.toFixed(2)}R`}>
                    <span className="num w-24 text-mute">{day(f.testFrom)}</span>
                    <span className="relative h-2.5 flex-1 rounded-full bg-line">
                      <span className="absolute top-[-2px] bottom-[-2px] left-1/2 w-px bg-line-strong" />
                      <span className={`absolute top-0 h-2.5 rounded-full ${f.defaultTest.totalReturnPct >= 0 ? 'left-1/2 bg-long' : 'right-1/2 bg-short'}`} style={{ width: `${(Math.abs(f.defaultTest.totalReturnPct) / worst) * 50}%` }} />
                    </span>
                    <span className="num w-16 text-right">{fmtPct(f.defaultTest.totalReturnPct, 1)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </>
      )}
      <AiValueCard />
    </div>
  );
}
