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
    <main className="grid min-h-screen place-items-center px-4">
      <form onSubmit={submit} className="card glow-hover flex w-full max-w-sm flex-col gap-4 p-8">
        <div>
          <h1 className="display text-5xl leading-none">Polywow</h1>
          <p className="label mt-3">Control room</p>
        </div>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Dashboard password"
          aria-label="Dashboard password"
          autoFocus
          className="rounded-lg border border-line-strong bg-bg px-3 py-2.5 outline-none focus:border-accent"
        />
        {error && (
          <p role="alert" className="text-sm text-short">
            {error}
          </p>
        )}
        <button disabled={busy || !password} className="rounded-lg bg-accent px-3 py-2.5 font-medium text-accent-ink transition hover:brightness-110 disabled:opacity-40">
          Enter
        </button>
      </form>
    </main>
  );
}
