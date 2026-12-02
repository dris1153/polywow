import { useEffect, useState } from 'react';
import { AppShell } from './components/shell/app-shell';
import { LoginForm } from './login-form';
import { UNAUTHORIZED_EVENT } from './lib/api';
import { useRoute } from './lib/hooks';
import { BacktestPage } from './pages/backtest-page';
import { PositionsPage } from './pages/positions-page';
import { TimelinePage } from './pages/timeline-page';
import { WorkspacePage } from './pages/workspace-page';
import { CycleViewProvider } from './state/cycle-store';
import { DashboardProvider } from './state/dashboard-store';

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
  return (
    <AppShell route={route} onSignOut={onSignOut}>
      {route.page === 'funnel' && <WorkspacePage />}
      {route.page === 'pair' && <PairRedirect instId={route.instId} />}
      {route.page === 'positions' && <PositionsPage />}
      {route.page === 'timeline' && <TimelinePage />}
      {route.page === 'backtest' && <BacktestPage />}
    </AppShell>
  );
}

export function App() {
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
        <Shell onSignOut={logout} />
      </CycleViewProvider>
    </DashboardProvider>
  );
}
