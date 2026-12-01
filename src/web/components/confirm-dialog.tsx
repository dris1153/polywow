import { useState } from 'react';
import { Button, Dialog } from './ui';

interface Props {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  /** When set, the operator must type this word before the button works (used for the kill switch). */
  typeToConfirm?: string;
  danger?: boolean;
  onConfirm: () => Promise<string | null | void>;
  onClose: () => void;
}

/** Confirmation with an inline result: a refusal from the server stays visible instead of vanishing. */
export function ConfirmDialog({ open, title, message, confirmLabel, typeToConfirm, danger, onConfirm, onClose }: Props) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const refusal = await onConfirm();
      if (refusal) setError(refusal);
      else onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={title} onClose={() => (setTyped(''), setError(null), onClose())}>
      <p className="text-sm text-mute">{message}</p>
      {typeToConfirm && (
        <label className="mt-4 block text-sm">
          Type <b className="font-mono">{typeToConfirm}</b> to continue
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus className="mt-1 w-full rounded border border-line bg-bg px-2 py-1.5 font-mono" />
        </label>
      )}
      {error && <p className="mt-3 rounded bg-short/15 px-3 py-2 text-sm text-short">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'primary'} disabled={busy || (typeToConfirm !== undefined && typed !== typeToConfirm)} onClick={run}>
          {busy ? 'Working...' : confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
