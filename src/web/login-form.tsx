import { useState, type FormEvent } from 'react';

export function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) onSuccess();
      else setError(res.status === 429 ? 'Too many attempts, wait a minute' : 'Invalid password');
    } catch {
      setError('Server unreachable');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto mt-32 flex w-80 flex-col gap-3">
      <h1 className="text-xl font-semibold">Polywow</h1>
      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Dashboard password"
        autoFocus
        className="rounded border border-slate-700 bg-slate-900 px-3 py-2 outline-none focus:border-sky-500"
      />
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button disabled={busy || !password} className="rounded bg-sky-600 px-3 py-2 font-medium hover:bg-sky-500 disabled:opacity-50">
        Sign in
      </button>
    </form>
  );
}
