import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from './api';

export interface Polled<T> {
  data: T | null;
  error: string | null;
  reload: () => void;
}

/** GET `path` now and every `ms` while the tab is visible. A null path pauses it. */
export function usePoll<T>(path: string | null, ms: number): Polled<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return;
    let live = true;
    const load = () =>
      api<T>(path).then(
        (d) => live && (setData(d), setError(null)),
        (e: Error) => live && setError(e.message),
      );
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), ms);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [path, ms, tick]);

  return { data, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/** Current time, re-rendered every `ms`. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export type Route = { page: 'workspace' } | { page: 'pair'; instId: string } | { page: 'positions' } | { page: 'log' } | { page: 'gate' } | { page: 'compare' };

export function parseRoute(hash: string): Route {
  const [, page, arg] = (hash.split('?')[0] ?? '').split('/');
  if (page === 'pair' && arg) return { page: 'pair', instId: decodeURIComponent(arg) };
  if (page === 'positions' || page === 'log' || page === 'gate' || page === 'compare') return { page };
  if (page === 'timeline') return { page: 'log' }; // old links
  if (page === 'backtest') return { page: 'gate' };
  return { page: 'workspace' };
}

/** Query part of the hash (`#/?cycle=ID&pair=X`), re-read on every navigation. */
export function useHashQuery(): URLSearchParams {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return new URLSearchParams(hash.split('?')[1] ?? '');
}

/** Sets or clears query keys in the hash without changing the page path. */
export function setHashQuery(changes: Record<string, string | null>): void {
  const [path = '#/', query = ''] = location.hash.split('?');
  const q = new URLSearchParams(query);
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) q.delete(k);
    else q.set(k, v);
  }
  const text = q.toString();
  location.hash = `${path || '#/'}${text ? `?${text}` : ''}`;
}

export function useRoute(): Route {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parseRoute(hash);
}

/** Keeps the latest callback without re-subscribing effects that use it. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

const PHONE = '(max-width: 639px)';

/** True below Tailwind's `sm` breakpoint; only for structural switches (sheet instead of pane), styling stays in CSS. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(PHONE);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => matchMedia(PHONE).matches,
  );
}
