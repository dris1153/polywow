import { useSyncExternalStore } from 'react';
import type { CycleSummary, DecisionEvent } from './types';

export type NotifyKind = 'candidate' | 'halted' | 'kill' | 'failure' | 'order';
export interface Notice {
  id: string;
  kind: NotifyKind;
  title: string;
  body: string;
}

export const THROTTLE_MS = 5 * 60_000;
const SEEN_CAP = 500;

const pair = (instId: string | null) => (instId ?? '').replace('-USDT-SWAP', '');

/** Fixed wording only: pair names and counts, never reason text (it can carry model output). */
export function noticeForEvent(e: DecisionEvent): Notice | null {
  switch (e.reasonCode) {
    case 'ORDER_PLACED': return { id: e.id, kind: 'order', title: 'Order placed', body: pair(e.instId) };
    case 'ENGINE_HALTED': return { id: e.id, kind: 'halted', title: 'Engine halted', body: 'No new entries until you resume it.' };
    case 'KILL_SWITCH': return { id: e.id, kind: 'kill', title: 'Kill switch used', body: 'Pending entries cancelled, engine halted.' };
    case 'CYCLE_FAILED': return { id: e.id, kind: 'failure', title: 'Scan failed', body: 'The last scan cycle aborted.' };
    default: return null;
  }
}

export function noticesForCycle(c: CycleSummary): Notice[] {
  const out: Notice[] = [];
  if (c.status === 'failed') out.push({ id: `fail:${c.cycleId}`, kind: 'failure', title: 'Scan failed', body: 'The last scan cycle aborted.' });
  if (c.candidates.length > 0) out.push({ id: `cand:${c.cycleId}`, kind: 'candidate', title: c.candidates.length === 1 ? 'New candidate' : `${c.candidates.length} new candidates`, body: c.candidates.map((x) => pair(x.instId)).join(', ') });
  return out;
}

/** Shows each notice id at most once, and at most one per kind every 5 minutes (a bad data hour must not become spam). */
export function createNotifier(show: (n: Notice) => void, now: () => number = Date.now) {
  const seen = new Set<string>();
  const lastShown = new Map<NotifyKind, number>();
  return (n: Notice): boolean => {
    if (seen.has(n.id)) return false;
    seen.add(n.id);
    if (seen.size > SEEN_CAP) seen.delete(seen.values().next().value as string);
    const t = now();
    if (t - (lastShown.get(n.kind) ?? -Infinity) < THROTTLE_MS) return false;
    lastShown.set(n.kind, t);
    show(n);
    return true;
  };
}

const KEY = 'polywow.notify';
const listeners = new Set<() => void>();
let memory = false;
const readPref = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return memory;
  }
};
const writePref = (on: boolean) => {
  memory = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* kept in memory only */
  }
  listeners.forEach((l) => l());
};

export const notificationsSupported = () => typeof Notification !== 'undefined';

/** Turning on asks the browser for permission; the preference stays off unless it is granted. */
export async function setNotifications(on: boolean): Promise<'on' | 'off' | 'denied' | 'unsupported'> {
  if (!on) return (writePref(false), 'off');
  if (!notificationsSupported()) return 'unsupported';
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') return (writePref(false), 'denied');
  writePref(true);
  return 'on';
}

/** True only when the person opted in and the browser still allows it. */
export function useNotificationsOn(): boolean {
  const pref = useSyncExternalStore((cb) => (listeners.add(cb), () => listeners.delete(cb)), readPref);
  return pref && notificationsSupported() && Notification.permission === 'granted';
}

export function showNotice(n: Notice): void {
  if (notificationsSupported() && Notification.permission === 'granted') new Notification(n.title, { body: n.body, tag: n.id });
}
