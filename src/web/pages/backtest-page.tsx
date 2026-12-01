import { AiValueCard } from '../components/ai-value-card';
import { Chip, Empty, Panel } from '../components/ui';
import { fmtDateTime, fmtPct } from '../lib/format';
import { usePoll } from '../lib/hooks';
import type { BacktestReport, GateInfo } from '../lib/types';

const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const Stat = ({ label, value }: { label: string; value: string }) => (
  <div>
    <p className="text-xs text-mute">{label}</p>
    <p className="font-mono text-sm">{value}</p>
  </div>
);

export function BacktestPage() {
  const gate = usePoll<GateInfo>('/api/gate', 60_000);
  const id = gate.data?.latest?.id;
  const report = usePoll<{ report: BacktestReport }>(id ? `/api/backtest?id=${id}` : null, 300_000).data?.report;
  const g = gate.data;
  const folds = report?.walkForward.folds ?? [];
  const worst = Math.max(1, ...folds.map((f) => Math.abs(f.defaultTest.totalReturnPct)));

  return (
    <div className="space-y-4">
      <Panel title="Live trading gate">
        {!g ? <Empty>Loading...</Empty> : (
          <div className="flex flex-wrap items-center gap-6">
            <span className={`rounded px-4 py-2 text-2xl font-bold ${g.latest?.status === 'PASS' ? 'bg-long/15 text-long' : 'bg-short/15 text-short'}`}>{g.latest?.status ?? 'NO REPORT'}</span>
            <div className="min-w-0 flex-1 text-sm">
              <p>{g.allowed ? 'Live trading is allowed.' : `Live trading is blocked: ${g.reason}`}</p>
              <p className="mt-1 text-xs text-mute">Current config <code>{g.configHash}</code>{g.latest ? <>, latest report #{g.latest.id} for <code>{g.latest.configHash}</code> ({fmtDateTime(g.latest.createdAt)})</> : null}</p>
            </div>
          </div>
        )}
      </Panel>
      {report && (
        <>
          <Panel title={`Report: ${report.label}`}>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
              <Stat label="Data range" value={`${day(report.range.from)} to ${day(report.range.to)}`} />
              <Stat label="Pairs" value={String(report.pairs)} />
              <Stat label="Attempt" value={`#${report.attempt}`} />
              <Stat label="OOS trades" value={String(report.walkForward.pooledDefault.trades)} />
              <Stat label="OOS expectancy" value={`${report.walkForward.pooledDefault.expectancyR.toFixed(3)}R +/- ${report.walkForward.pooledDefault.expectancySe.toFixed(3)}`} />
              <Stat label="Profit factor" value={report.walkForward.pooledDefault.profitFactor.toFixed(2)} />
              <Stat label="Max drawdown" value={`${report.walkForward.pooledDefault.maxDrawdownPct.toFixed(1)}%`} />
              <Stat label="Win rate" value={`${(report.walkForward.pooledDefault.winRate * 100).toFixed(0)}%`} />
              <Stat label="Return (OOS)" value={fmtPct(report.walkForward.pooledDefault.totalReturnPct, 1)} />
            </div>
          </Panel>
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Gate checks">
              <ul className="space-y-2 text-sm">
                {report.gate.checks.map((c) => (
                  <li key={c.name} className="flex items-center gap-3">
                    <Chip tone={c.pass ? 'pass' : 'error'}>{c.pass ? 'pass' : 'fail'}</Chip>
                    <span className="flex-1">{c.name}</span>
                    <span className="font-mono text-xs text-mute">{c.value.toFixed(3)} vs {c.threshold}</span>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="Out-of-sample return per fold">
              <ul className="space-y-1.5">
                {folds.map((f) => (
                  <li key={f.testFrom} className="flex items-center gap-3 text-xs" title={`${f.defaultTest.trades} trades, expectancy ${f.defaultTest.expectancyR.toFixed(2)}R`}>
                    <span className="w-24 font-mono text-mute">{day(f.testFrom)}</span>
                    <span className="relative h-3 flex-1 rounded bg-line">
                      <span className={`absolute top-0 h-3 rounded ${f.defaultTest.totalReturnPct >= 0 ? 'left-1/2 bg-long' : 'right-1/2 bg-short'}`} style={{ width: `${(Math.abs(f.defaultTest.totalReturnPct) / worst) * 50}%` }} />
                    </span>
                    <span className="w-16 text-right font-mono">{fmtPct(f.defaultTest.totalReturnPct, 1)}</span>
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
