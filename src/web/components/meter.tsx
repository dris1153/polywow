/** Horizontal gauge, 0..1. `tone` colours the fill; the label and value are always printed so colour is never the only cue. */
export function Meter({ value, label, valueText, tone = 'accent' }: { value: number; label: string; valueText?: string; tone?: 'accent' | 'long' | 'veto' | 'short' }) {
  const fill = { accent: 'bg-accent', long: 'bg-long', veto: 'bg-veto', short: 'bg-short' }[tone];
  const v = Math.max(0, Math.min(1, value));
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="label">{label}</span>
        {valueText && <span className="num text-xs text-mute">{valueText}</span>}
      </div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={v} className="h-1.5 rounded-full bg-line">
        <div className={`h-1.5 rounded-full transition-[width] duration-[var(--duration-slow)] ease-[var(--ease-out)] ${fill}`} style={{ width: `${v * 100}%` }} />
      </div>
    </div>
  );
}
