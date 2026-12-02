import { useState } from 'react';
import { post } from '../lib/api';
import { useDialogRequest } from '../lib/dialog-bus';
import { useDashboard } from '../state/dashboard-store';
import { ConfirmDialog } from './confirm-dialog';
import { Button } from './ui';

const PILL = {
  running: 'bg-long/15 text-long',
  paused: 'bg-veto/15 text-veto',
  halted: 'bg-short/15 text-short',
} as const;

export function EngineControls() {
  const { engine, reload } = useDashboard();
  const [killing, setKilling] = useState(false);
  const [busy, setBusy] = useState(false);
  useDialogRequest('kill', () => setKilling(true));

  if (!engine) return null;
  if (!engine.enabled || !engine.state) {
    return (
      <span title="Start the server with EXECUTION=1 to place orders" className="rounded bg-raised px-2 py-1 text-xs text-mute">
        Execution off
      </span>
    );
  }

  const toggle = async () => {
    setBusy(true);
    await post(engine.state === 'running' ? '/api/engine/pause' : '/api/engine/resume').catch(() => undefined);
    reload();
    setBusy(false);
  };

  return (
    <div className="flex items-center gap-2">
      <span title={engine.haltReason ?? undefined} className={`rounded px-2 py-1 text-xs font-semibold uppercase ${PILL[engine.state]}`}>
        {engine.state}
      </span>
      <Button disabled={busy} onClick={toggle}>
        {engine.state === 'running' ? 'Pause' : 'Resume'}
      </Button>
      <Button variant="danger" onClick={() => setKilling(true)}>
        Kill
      </Button>
      <ConfirmDialog
        open={killing}
        danger
        title="Kill switch"
        message="Cancels every pending entry, closes every position the engine opened at market, and halts the engine. Positions it did not open are left alone."
        confirmLabel="Kill everything"
        typeToConfirm="KILL"
        onClose={() => setKilling(false)}
        onConfirm={async () => {
          const r = await post<{ ok: boolean; flat?: boolean }>('/api/engine/kill', { confirm: 'KILL' });
          reload();
          return r.flat === false ? 'Some trades could not be closed yet; the engine keeps retrying and stays halted.' : null;
        }}
      />
    </div>
  );
}
