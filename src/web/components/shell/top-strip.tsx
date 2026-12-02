import type { Route } from '../../lib/hooks';
import { fmtUsd } from '../../lib/format';
import { useDashboard } from '../../state/dashboard-store';
import { EngineControls } from '../engine-controls';
import { EnvSwitch } from '../env-switch';
import { CycleScrubber } from '../workspace/cycle-scrubber';

const TITLES: Record<Route['page'], string> = {
  funnel: 'Funnel',
  pair: 'Pair',
  positions: 'Positions',
  timeline: 'Timeline',
  backtest: 'Backtest & AI',
};

/** Top strip: page title, the cycle scrubber on the workspace, then equity and the engine controls. */
export function TopStrip({ route }: { route: Route }) {
  const { status } = useDashboard();
  return (
    <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-bg/90 px-6 py-3 backdrop-blur">
      <h1 className="display text-3xl leading-none">{TITLES[route.page]}</h1>
      <div className="min-w-0 flex-1">{route.page === 'funnel' && <CycleScrubber />}</div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="text-right">
          <p className="label">Equity</p>
          <p className="num text-sm" title="USDT account equity">
            {fmtUsd(status?.equity)}
          </p>
        </div>
        <EngineControls />
        <EnvSwitch />
      </div>
    </header>
  );
}
