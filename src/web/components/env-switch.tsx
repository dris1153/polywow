import { useState } from 'react';
import { post } from '../lib/api';
import { useDialogRequest } from '../lib/dialog-bus';
import { useDashboard } from '../state/dashboard-store';
import { ConfirmDialog } from './confirm-dialog';
import { Button } from './ui';

export function EnvBadge() {
  const { status } = useDashboard();
  if (!status) return null;
  const live = status.env === 'live';
  return <span className={`rounded px-2 py-1 text-xs font-bold tracking-wider ${live ? 'bg-live text-white' : 'bg-accent/15 text-accent'}`}>{live ? 'LIVE' : 'DEMO'}</span>;
}

/** Why switching is not possible right now, or null when it is. */
export function blockedReason(engine: ReturnType<typeof useDashboard>['engine']): string | null {
  if (!engine?.enabled) return 'The execution engine is off (EXECUTION=0)';
  if (engine.state === 'running') return 'Pause the engine first';
  if ((engine.activeTrades ?? 0) > 0) return 'Trades are still open or pending';
  return null;
}

export function EnvSwitch() {
  const { status, engine, reload } = useDashboard();
  const [open, setOpen] = useState(false);
  useDialogRequest('env', () => setOpen(true));
  if (!status) return null;
  const target = status.env === 'demo' ? 'live' : 'demo';
  const blocked = blockedReason(engine);

  return (
    <>
      <Button className="max-sm:hidden" disabled={blocked !== null} title={blocked ?? `Switch to ${target.toUpperCase()}`} onClick={() => setOpen(true)}>
        {target === 'live' ? 'Go live' : 'Back to demo'}
      </Button>
      <ConfirmDialog
        open={open}
        danger={target === 'live'}
        title={`Switch to ${target.toUpperCase()}`}
        message={target === 'live' ? 'Orders will use REAL money. The server refuses this unless the latest backtest passed for the current strategy.' : 'Orders will go to the OKX demo account.'}
        confirmLabel={`Switch to ${target.toUpperCase()}`}
        onClose={() => setOpen(false)}
        onConfirm={async () => {
          const r = await post<{ ok: boolean; reason?: string }>('/api/engine/env', { env: target });
          reload();
          return r.ok ? null : (r.reason ?? 'Switch refused');
        }}
      />
    </>
  );
}
