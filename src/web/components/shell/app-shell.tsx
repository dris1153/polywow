import type { ReactNode } from 'react';
import type { Route } from '../../lib/hooks';
import { useDashboard } from '../../state/dashboard-store';
import { BottomBar } from './bottom-bar';
import { NotificationsWatcher } from './notifications-watcher';
import { Rail } from './rail';
import { TopStrip } from './top-strip';

/** LIVE is the only red surface: an inset frame around the whole app, plus the badge in the rail. */
export function AppShell({ route, onSignOut, onPalette, children }: { route: Route; onSignOut: () => void; onPalette: () => void; children: ReactNode }) {
  const { status } = useDashboard();
  const live = status?.env === 'live';
  return (
    <div data-env={status?.env} className={`grid min-h-screen grid-cols-1 sm:grid-cols-[4.5rem_1fr] lg:grid-cols-[14rem_1fr] ${live ? 'ring-[3px] ring-inset ring-live/80' : ''}`}>
      <Rail route={route} onSignOut={onSignOut} onPalette={onPalette} />
      <BottomBar route={route} onSignOut={onSignOut} onPalette={onPalette} />
      <NotificationsWatcher />
      <div className="min-w-0">
        <TopStrip route={route} />
        <main className="mx-auto max-w-[1600px] p-4 pb-24 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
