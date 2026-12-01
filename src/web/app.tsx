import { useEffect, useState } from 'react';
import { HeaderBar } from './components/header-bar';
import { LoginForm } from './login-form';
import { UNAUTHORIZED_EVENT } from './lib/api';
import { useRoute } from './lib/hooks';
import { BacktestPage } from './pages/backtest-page';
import { FunnelPage } from './pages/funnel-page';
import { PairPage } from './pages/pair-page';
import { PositionsPage } from './pages/positions-page';
import { TimelinePage } from './pages/timeline-page';
import { DashboardProvider } from './state/dashboard-store';

type AuthState = 'checking' | 'signedOut' | 'signedIn';

function Shell({ onSignOut }: { onSignOut: () => void }) {
  const route = useRoute();
  return (
    <div className="min-h-screen">
      <HeaderBar route={route} onSignOut={onSignOut} />
      <main className="mx-auto max-w-[1600px] p-5">
        {route.page === 'funnel' && <FunnelPage />}
        {route.page === 'pair' && <PairPage instId={route.instId} />}
        {route.page === 'positions' && <PositionsPage />}
        {route.page === 'timeline' && <TimelinePage />}
        {route.page === 'backtest' && <BacktestPage />}
      </main>
    </div>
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
      <Shell onSignOut={logout} />
    </DashboardProvider>
  );
}
