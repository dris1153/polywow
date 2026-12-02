import { useState, type ReactNode } from 'react';
import type { Route } from '../../lib/hooks';
import { requestDialog } from '../../lib/dialog-bus';
import { useDashboard } from '../../state/dashboard-store';
import { BottomSheet } from '../bottom-sheet';
import { GameHud } from '../game/game-hud';
import { IconFunnel, IconGate, IconLog, IconWallet } from '../icons';
import { EnvBadge, blockedReason } from '../env-switch';
import { Button } from '../ui';
import { NotifyToggle } from './notify-toggle';
import { StatusDots } from './status-dots';
import { ThemeToggle } from './theme-toggle';

const TABS: { page: Route['page']; href: string; label: string; icon: ReactNode }[] = [
  { page: 'workspace', href: '#/', label: 'Home', icon: <IconFunnel /> },
  { page: 'positions', href: '#/positions', label: 'Positions', icon: <IconWallet /> },
  { page: 'log', href: '#/log', label: 'Log', icon: <IconLog /> },
  { page: 'gate', href: '#/gate', label: 'Gate', icon: <IconGate /> },
];

const tab = 'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] transition-colors';

/** Phone navigation: four pages and a "More" sheet with everything the rail footer holds on larger screens. */
export function BottomBar({ route, onSignOut, onPalette }: { route: Route; onSignOut: () => void; onPalette: () => void }) {
  const { engine } = useDashboard();
  const [more, setMore] = useState(false);
  const blocked = blockedReason(engine);
  const after = (fn: () => void) => () => (setMore(false), fn());

  return (
    <>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
        {TABS.map((t) => (
          <a key={t.page} href={t.href} aria-current={route.page === t.page ? 'page' : undefined} className={`${tab} ${route.page === t.page ? 'text-accent' : 'text-mute'}`}>
            {t.icon}
            {t.label}
          </a>
        ))}
        <button onClick={() => setMore(true)} aria-haspopup="dialog" className={`${tab} text-mute`}>
          <span className="text-lg leading-none">⋯</span>
          More
        </button>
      </nav>
      <BottomSheet open={more} title="More" onClose={() => setMore(false)}>
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <EnvBadge />
            <Button disabled={blocked !== null} title={blocked ?? undefined} onClick={after(() => requestDialog('env'))}>
              Switch environment…
            </Button>
          </div>
          {blocked && <p className="-mt-2 text-xs text-faint">Environment switch: {blocked.toLowerCase()}.</p>}
          <a href="#/compare" onClick={() => setMore(false)} className="grid min-h-11 place-items-center rounded-lg border border-line-strong text-sm font-medium">
            Compare pairs or cycles
          </a>
          <Button onClick={after(onPalette)}>Search or jump</Button>
          <GameHud />
          <NotifyToggle />
          <ThemeToggle />
          <StatusDots />
          <button onClick={onSignOut} className="self-start text-sm text-faint hover:text-ink max-sm:min-h-11">
            Sign out
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
