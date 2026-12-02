import { useState } from 'react';
import { notificationsSupported, setNotifications, useNotificationsOn } from '../../lib/notify';

/** Opt-in switch for browser notifications (this tab only; nothing arrives once it is closed). */
export function NotifyToggle() {
  const on = useNotificationsOn();
  const [note, setNote] = useState<string | null>(null);
  const supported = notificationsSupported();
  return (
    <div>
      <label className="flex items-center gap-2 text-xs text-faint max-sm:min-h-11">
        <input
          type="checkbox"
          checked={on}
          disabled={!supported}
          onChange={async (e) => {
            const r = await setNotifications(e.target.checked);
            setNote(r === 'denied' ? 'Blocked in the browser settings' : null);
          }}
          className="accent-[var(--color-accent)]"
        />
        Notifications
      </label>
      {(note || !supported) && <p className="mt-1 text-[11px] text-short">{note ?? 'Not supported here'}</p>}
    </div>
  );
}
