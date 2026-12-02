import { useEffect, useState } from 'react';
import { CommandPalette } from './components/palette/command-palette';
import { AppShell } from './components/shell/app-shell';
import { LoginForm } from './login-form';
import { UNAUTHORIZED_EVENT } from './lib/api';
import { useRoute } from './lib/hooks';
import { useTheme } from './lib/theme';
import { ComparePage } from './pages/compare-page';
import { GatePage } from './pages/gate-page';
import { LogPage } from './pages/log-page';
import { PositionsPage } from './pages/positions-page';
import { WorkspacePage } from './pages/workspace-page';
import { CycleViewProvider } from './state/cycle-store';
import { DashboardProvider } from './state/dashboard-store';
import { GameProvider } from './state/game-store';

type AuthState = 'checking' | 'signedOut' | 'signedIn';

/** Old deep links `#/pair/X[?cycle=ID]` open the workspace with that pair selected. */
function PairRedirect({ instId }: { instId: string }) {
  useEffect(() => {
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
    q.set('pair', instId);
    location.replace(`#/?${q}`);
  }, [instId]);
  return null;
}

function Shell({ onSignOut }: { onSignOut: () => void }) {
  const route = useRoute();
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable);
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  return (
    <AppShell route={route} onSignOut={onSignOut} onPalette={() => setPaletteOpen(true)}>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      {route.page === 'workspace' && <WorkspacePage />}
      {route.page === 'pair' && <PairRedirect instId={route.instId} />}
      {route.page === 'positions' && <PositionsPage />}
      {route.page === 'log' && <LogPage />}
      {route.page === 'gate' && <GatePage />}
      {route.page === 'compare' && <ComparePage />}
    </AppShell>
  );
}

export function App() {
  const theme = useTheme();
  const [auth, setAuth] = useState<AuthState>('checking');

  useEffect(() => {
    fetch('/api/session')
      .then((res) => setAuth(res.ok ? 'signedIn' : 'signedOut'))
      .catch(() => setAuth('signedOut'));
    const onUnauthorized = () => setAuth('signedOut');
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  if (auth === 'checking') return null;
  if (auth === 'signedOut') return <LoginForm onSuccess={() => setAuth('signedIn')} />;

  async function logout() {
    await fetch('/api/logout', { method: 'POST' });
    setAuth('signedOut');
  }

  return (
    <DashboardProvider>
      <CycleViewProvider>
        <GameProvider>
          <Shell key={theme} onSignOut={logout} />
        </GameProvider>
      </CycleViewProvider>
    </DashboardProvider>
  );
}
