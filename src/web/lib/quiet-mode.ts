import { useSyncExternalStore } from 'react';

const KEY = 'polywow.quiet';
const listeners = new Set<() => void>();

// Storage can be blocked (private windows); the toggle then lasts until reload.
let memory = false;
const read = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return memory;
  }
};

export function setQuiet(on: boolean): void {
  memory = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* kept in memory only */
  }
  listeners.forEach((l) => l());
}

/** Quiet mode: no mascot, no jokes, plain status wording. */
export function useQuiet(): boolean {
  return useSyncExternalStore((cb) => (listeners.add(cb), () => listeners.delete(cb)), read);
}
