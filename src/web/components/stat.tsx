import type { ReactNode } from 'react';

/** Big number with a mono label above and an optional note below: the building block of every summary strip. */
export function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'long' | 'short' | 'veto' }) {
  const color = tone === 'long' ? 'text-long' : tone === 'short' ? 'text-short' : tone === 'veto' ? 'text-veto' : 'text-ink';
  return (
    <div>
      <p className="label">{label}</p>
      <p className={`num mt-1 text-2xl leading-none font-medium ${color}`}>{value}</p>
      {note && <p className="mt-1.5 text-xs text-mute">{note}</p>}
    </div>
  );
}
