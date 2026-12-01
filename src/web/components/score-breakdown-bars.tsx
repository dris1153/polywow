export function ScoreRing({ score, size = 44 }: { score: number; size?: number }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  return (
    <svg width={size} height={size} role="img" aria-label={`Score ${score}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-line)" strokeWidth="4" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-accent)" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="fill-ink font-mono text-[11px] font-semibold">
        {Math.round(score)}
      </text>
    </svg>
  );
}

/** One bar per scoring component, scaled to the largest, so it is visible what made the score. */
export function ScoreBreakdownBars({ parts }: { parts: Record<string, number> }) {
  const entries = Object.entries(parts);
  const max = Math.max(1, ...entries.map(([, v]) => Math.abs(v)));
  return (
    <ul className="space-y-1.5">
      {entries.map(([name, value]) => (
        <li key={name} className="flex items-center gap-2 text-xs">
          <span className="w-24 truncate text-mute">{name}</span>
          <span className="h-1.5 flex-1 rounded bg-line">
            <span className={`block h-1.5 rounded ${value < 0 ? 'bg-short' : 'bg-accent'}`} style={{ width: `${(Math.abs(value) / max) * 100}%` }} />
          </span>
          <span className="w-8 text-right font-mono">{value}</span>
        </li>
      ))}
    </ul>
  );
}
