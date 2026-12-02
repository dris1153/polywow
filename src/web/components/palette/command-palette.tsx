import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { post } from '../../lib/api';
import { buildCommands, filterCommands, type Command } from '../../lib/commands';
import { requestDialog } from '../../lib/dialog-bus';
import { setNotifications, useNotificationsOn } from '../../lib/notify';
import { pairRows } from '../../lib/pairs';
import { setThemePref, useThemePref } from '../../lib/theme';
import { useCycleView } from '../../state/cycle-store';
import { useDashboard } from '../../state/dashboard-store';

/** Opens with Ctrl/Cmd+K or "/" (outside text fields). Native <dialog>: focus trap and Escape are built in. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { engine, status } = useDashboard();
  const { live, events } = useCycleView();
  const notifications = useNotificationsOn();
  const theme = useThemePref();
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);

  const pairs = useMemo(() => pairRows(events).map((r) => r.instId), [events]);
  const commands = useMemo(
    () => buildCommands({ engine, live, scanning: status?.scanning ?? false, pairs, navigate: (h) => (location.hash = h), post, openDialog: requestDialog, notifications, setNotifications: (on) => void setNotifications(on), theme, setTheme: setThemePref }),
    [engine, live, status?.scanning, pairs, notifications, theme],
  );
  const shown = useMemo(() => filterCommands(commands, query), [commands, query]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setQuery('');
      setIndex(0);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    void c.run();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') (e.preventDefault(), setIndex((i) => Math.min(shown.length - 1, i + 1)));
    if (e.key === 'ArrowUp') (e.preventDefault(), setIndex((i) => Math.max(0, i - 1)));
    if (e.key === 'Enter') (e.preventDefault(), run(shown[index]));
  };

  let lastGroup = '';
  return (
    <dialog ref={ref} onClose={onClose} aria-label="Command palette" className="mx-auto mt-[12vh] w-[min(36rem,94vw)] rounded-[var(--radius-card)] border border-line-strong p-0 shadow-2xl">
      <input
        value={query}
        onChange={(e) => (setQuery(e.target.value), setIndex(0))}
        onKeyDown={onKey}
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={shown[index] ? `cmd-${shown[index]!.id}` : undefined}
        aria-label="Type a command or a pair"
        placeholder="Type a page, a pair or an action…"
        className="w-full border-b border-line bg-transparent px-4 py-3.5 text-base outline-none"
      />
      <ul id="palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto py-1">
        {shown.length === 0 && <li className="px-4 py-6 text-center text-sm text-mute">Nothing matches.</li>}
        {shown.map((c, i) => {
          const header = c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          return (
            <li key={c.id} role="presentation">
              {header && <p className="label px-4 pt-3 pb-1">{header}</p>}
              <div
                id={`cmd-${c.id}`}
                role="option"
                aria-selected={i === index}
                onMouseEnter={() => setIndex(i)}
                onClick={() => run(c)}
                className={`flex cursor-pointer items-baseline justify-between gap-3 px-4 py-2 text-sm ${i === index ? 'bg-raised shadow-[inset_2px_0_0_var(--color-accent)]' : ''}`}
              >
                <span>{c.label}</span>
                {c.hint && <span className="text-xs text-faint">{c.hint}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="label border-t border-line px-4 py-2">↑↓ move · Enter run · Esc close</p>
    </dialog>
  );
}
