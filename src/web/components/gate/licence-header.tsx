import { fmtDateTime } from '../../lib/format';
import type { BacktestReport, GateInfo } from '../../lib/types';
import { Meter } from '../meter';

const Lock = ({ open }: { open: boolean }) => (
  <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d={open ? 'M8 11V8a4 4 0 0 1 7.5-2' : 'M8 11V8a4 4 0 0 1 8 0v3'} />
  </svg>
);

/** The live-trading licence: granted only while the latest backtest passed for the exact current config. */
export function LicenceHeader({ gate, report }: { gate: GateInfo | null; report: BacktestReport | undefined }) {
  if (!gate) return <section className="card p-6 text-sm text-mute">Loading the gate…</section>;
  const checks = report?.gate.checks ?? [];
  const passed = checks.filter((c) => c.pass).length;
  const granted = gate.allowed;

  return (
    <section className={`card flex flex-wrap items-center gap-x-8 gap-y-5 p-6 ${granted ? 'shadow-[var(--shadow-glow)]' : ''}`}>
      <div className={granted ? 'text-accent' : 'text-faint'}>
        <Lock open={granted} />
      </div>
      <div className="min-w-0 flex-1 basis-80">
        <p className="label">Live trading licence</p>
        <h2 className={`display mt-1 text-5xl leading-none ${granted ? 'text-accent' : 'text-ink'}`}>{granted ? 'Granted' : 'Not granted'}</h2>
        <p className="mt-2 max-w-xl text-sm text-mute">
          {granted ? 'The latest backtest passed for the current strategy and cost config.' : gate.reason}
        </p>
        <p className="num mt-2 text-xs text-faint">
          config {gate.configHash}
          {gate.latest ? ` · latest report #${gate.latest.id} for ${gate.latest.configHash} · ${fmtDateTime(gate.latest.createdAt)}` : ''}
        </p>
      </div>
      {checks.length > 0 && (
        <div className="w-full max-w-xs">
          <Meter label="Gate checks passed" value={passed / checks.length} valueText={`${passed} of ${checks.length}`} tone={granted ? 'long' : passed / checks.length > 0.5 ? 'veto' : 'short'} />
          <p className="mt-2 text-xs text-faint">While the licence is locked the bot stays in the practice yard (demo) and live is refused in code.</p>
        </div>
      )}
    </section>
  );
}
