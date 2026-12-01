import { useCallback, useEffect, useRef, useState } from 'react';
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

export type Route = { page: 'funnel' } | { page: 'pair'; instId: string } | { page: 'positions' } | { page: 'timeline' } | { page: 'backtest' };

export function parseRoute(hash: string): Route {
  const [, page, arg] = hash.split('/');
  if (page === 'pair' && arg) return { page: 'pair', instId: decodeURIComponent(arg) };
  if (page === 'positions' || page === 'timeline' || page === 'backtest') return { page };
  return { page: 'funnel' };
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
