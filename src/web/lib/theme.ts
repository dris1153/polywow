import { useSyncExternalStore } from 'react';
import { resetChartTheme } from './chart-theme';

export type ThemePref = 'auto' | 'dark' | 'light';
export type Theme = 'dark' | 'light';

const KEY = 'polywow.theme';
const listeners = new Set<() => void>();

export const resolveTheme = (pref: ThemePref, systemLight: boolean): Theme => (pref === 'auto' ? (systemLight ? 'light' : 'dark') : pref);

const systemQuery = () => matchMedia('(prefers-color-scheme: light)');
const isPref = (v: string | null): v is ThemePref => v === 'auto' || v === 'dark' || v === 'light';

// Storage can be blocked (private windows); the choice then lasts until reload.
let pref: ThemePref = 'auto';
try {
  const stored = localStorage.getItem(KEY);
  if (isPref(stored)) pref = stored;
} catch {
  /* default */
}

const effective = (): Theme => resolveTheme(pref, systemQuery().matches);

function apply() {
  const theme = effective();
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f6f3ec' : '#0a0b0d');
  resetChartTheme();
  listeners.forEach((l) => l());
}

/** Call once before the first render so there is no flash of the wrong theme. */
export function initTheme(): void {
  apply();
  systemQuery().addEventListener('change', () => pref === 'auto' && apply());
}

export function setThemePref(next: ThemePref): void {
  pref = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* kept in memory only */
  }
  apply();
}

const subscribe = (cb: () => void) => (listeners.add(cb), () => listeners.delete(cb));
export const useThemePref = (): ThemePref => useSyncExternalStore(subscribe, () => pref);
/** The theme actually shown; charts read their colours once, so the app remounts on a change of this value. */
export const useTheme = (): Theme => useSyncExternalStore(subscribe, effective);
