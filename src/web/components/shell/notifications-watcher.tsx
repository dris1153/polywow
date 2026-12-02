import { useEffect, useMemo } from 'react';
import { createNotifier, noticeForEvent, noticesForCycle, showNotice, useNotificationsOn } from '../../lib/notify';
import { subscribe } from '../../lib/socket';
import type { CycleSummary, DecisionEvent } from '../../lib/types';

/** Renders nothing. While notifications are on, turns live socket events into browser notifications. */
export function NotificationsWatcher() {
  const on = useNotificationsOn();
  const send = useMemo(() => createNotifier(showNotice), []);

  useEffect(() => {
    if (!on) return;
    const offDecision = subscribe('decision', (d) =>
      (d as DecisionEvent[]).forEach((e) => {
        const n = noticeForEvent(e);
        if (n) send(n);
      }),
    );
    const offCycle = subscribe('cycle', (d) => noticesForCycle(d as CycleSummary).forEach(send));
    return () => {
      offDecision();
      offCycle();
    };
  }, [on, send]);
  return null;
}
