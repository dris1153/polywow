import type { Route } from '../../lib/hooks';
import { fmtUsd } from '../../lib/format';
import { useDashboard } from '../../state/dashboard-store';
import { EngineControls } from '../engine-controls';
import { EnvSwitch } from '../env-switch';
import { CycleScrubber } from '../workspace/cycle-scrubber';

const TITLES: Record<Route['page'], string> = {
  workspace: 'Workspace',
  pair: 'Pair',
  positions: 'Positions',
  log: 'Log',
  gate: 'Licence gate',
  compare: 'Compare',
};

/** Top strip: page title, the cycle scrubber on the workspace, then equity and the engine controls. */
export function TopStrip({ route }: { route: Route }) {
  const { status } = useDashboard();
  return (
    <header className="z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur sm:sticky sm:top-0 sm:px-6">
      <h1 className="display text-2xl leading-none sm:text-3xl">{TITLES[route.page]}</h1>
      <div className="order-last min-w-0 basis-full sm:order-none sm:basis-0 sm:flex-1">{route.page === 'workspace' && <CycleScrubber />}</div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-5 gap-y-2 sm:ml-0">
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
