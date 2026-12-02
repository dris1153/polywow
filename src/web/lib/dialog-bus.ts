import { useEffect } from 'react';
import type { DialogName } from './commands';

const EVENT = 'polywow:open-dialog';

/** Lets the command palette ask a component (Kill, environment switch) to open its own confirmation dialog. */
export const requestDialog = (name: DialogName) => window.dispatchEvent(new CustomEvent(EVENT, { detail: name }));

export function useDialogRequest(name: DialogName, open: () => void): void {
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<DialogName>).detail === name && open();
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [name, open]);
}
