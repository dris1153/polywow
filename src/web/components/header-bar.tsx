import type { Route } from '../lib/hooks';
import { fmtUsd } from '../lib/format';
import { useDashboard } from '../state/dashboard-store';
import { EngineControls } from './engine-controls';
import { EnvBadge, EnvSwitch } from './env-switch';

const TABS: { page: Route['page']; href: string; label: string }[] = [
  { page: 'funnel', href: '#/', label: 'Funnel' },
  { page: 'pair', href: '#/pair/BTC-USDT-SWAP', label: 'Pair' },
  { page: 'positions', href: '#/positions', label: 'Positions' },
  { page: 'timeline', href: '#/timeline', label: 'Timeline' },
  { page: 'backtest', href: '#/backtest', label: 'Backtest & AI' },
];

const Dot = ({ ok, label }: { ok: boolean | null; label: string }) => (
  <span title={label} className="flex items-center gap-1 text-xs text-mute">
    <span className={`size-2 rounded-full ${ok === null ? 'bg-reject' : ok ? 'bg-long' : 'bg-short'}`} />
    {label.split(':')[0]}
  </span>
);

const TWO_HOURS = 2 * 3_600_000;

export function HeaderBar({ route, onSignOut }: { route: Route; onSignOut: () => void }) {
  const { status, wsUp } = useDashboard();
  const ai = status?.ai;
  const aiOn = ai && ai.mode !== 'off';

  return (
    <header className={`sticky top-0 z-10 border-b border-line bg-bg/95 backdrop-blur ${status?.env === 'live' ? 'border-t-4 border-t-live' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-2.5">
        <span className="text-base font-semibold tracking-tight">Polywow</span>
        <EnvBadge />
        <nav className="flex gap-1">
          {TABS.map((t) => (
            <a key={t.page} href={t.href} aria-current={route.page === t.page ? 'page' : undefined} className={`rounded px-2.5 py-1 text-sm ${route.page === t.page ? 'bg-raised text-ink' : 'text-mute hover:text-ink'}`}>
              {t.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-4">
          <div className="hidden items-center gap-3 lg:flex">
            <Dot ok={wsUp} label={`Live feed: ${wsUp ? 'connected' : 'reconnecting'}`} />
            <Dot ok={status ? status.okxSyncAgeMs < TWO_HOURS : null} label={`OKX: clock synced ${status ? Math.round(status.okxSyncAgeMs / 60000) : '?'} min ago`} />
            <Dot ok={aiOn ? ai.jev : null} label={`Jev: ${aiOn ? (ai.jev ? 'key set' : 'no key, candidates are rejected') : 'AI gate off'}`} />
            <Dot ok={aiOn && ai.mode === 'jev+llm' ? ai.llm : null} label={`LLM: ${ai?.mode === 'jev+llm' ? (ai.llm ? ai.model : 'no key, candidates are rejected') : 'not used'}`} />
          </div>
          <span className="font-mono text-sm" title="USDT account equity">
            {fmtUsd(status?.equity)}
          </span>
          <EngineControls />
          <EnvSwitch />
          <button onClick={onSignOut} className="text-xs text-mute hover:text-ink">
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
