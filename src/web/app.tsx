import { useEffect, useState } from 'react';
import { LoginForm } from './login-form';

type AuthState = 'checking' | 'signedOut' | 'signedIn';

export function App() {
  const [auth, setAuth] = useState<AuthState>('checking');

  useEffect(() => {
    fetch('/api/session')
      .then((res) => setAuth(res.ok ? 'signedIn' : 'signedOut'))
      .catch(() => setAuth('signedOut'));
  }, []);

  if (auth === 'checking') return null;
  if (auth === 'signedOut') return <LoginForm onSuccess={() => setAuth('signedIn')} />;

  async function logout() {
    await fetch('/api/logout', { method: 'POST' });
    setAuth('signedOut');
  }

  return (
    <main className="p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Polywow</h1>
        <button onClick={logout} className="text-sm text-slate-400 hover:text-slate-200">
          Sign out
        </button>
      </header>
      <p className="mt-6 text-slate-400">Dashboard pages arrive in the dashboard phase.</p>
    </main>
  );
}
