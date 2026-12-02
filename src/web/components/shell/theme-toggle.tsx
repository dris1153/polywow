import { setThemePref, useThemePref, type ThemePref } from '../../lib/theme';

const OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

/** Auto follows the system setting; the choice is remembered in this browser. */
export function ThemeToggle() {
  const pref = useThemePref();
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-lg border border-line-strong p-0.5 text-xs">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={pref === o.value}
          onClick={() => setThemePref(o.value)}
          className={`flex-1 rounded-md px-2 py-1 transition-colors max-sm:min-h-11 ${pref === o.value ? 'bg-raised text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]' : 'text-mute hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
