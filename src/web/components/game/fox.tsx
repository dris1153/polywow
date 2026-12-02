import type { FoxMood } from '../../lib/game-state';

// Fixed colours: the face stays cream and the features dark in both themes.
const INK = '#1a1408';
const FACE = '#f4ecdb';

/** The mascot. One drawing; the mood only changes ears, eyes and small props. */
export function Fox({ mood, size = 56 }: { mood: FoxMood; size?: number }) {
  const sad = mood === 'sad';
  const asleep = mood === 'sleeping';
  const alert = mood === 'alert';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`Fox mascot, ${mood}`} className={asleep ? 'fox-breathe' : undefined}>
      <g fill="var(--color-accent)" transform={alert ? 'translate(0 -3)' : undefined}>
        <path d="M10 8 L26 20 L10 34 Z" transform={sad ? 'rotate(-14 18 24)' : undefined} />
        <path d="M54 8 L38 20 L54 34 Z" transform={sad ? 'rotate(14 46 24)' : undefined} />
      </g>
      <path d="M8 30 Q8 20 32 20 Q56 20 56 30 Q56 48 32 58 Q8 48 8 30 Z" fill="var(--color-accent)" />
      <path d="M19 40 Q32 33 45 40 Q40 52 32 57 Q24 52 19 40 Z" fill={FACE} />
      <circle cx="32" cy="52" r="2.6" fill={INK} className={mood === 'sniffing' ? 'fox-sniff' : undefined} />
      {asleep ? (
        <g fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round">
          <path d="M18 36 Q22 40 26 36" />
          <path d="M38 36 Q42 40 46 36" />
        </g>
      ) : (
        <g fill={INK}>
          <ellipse cx="22.5" cy="36" rx={alert ? 3.4 : 2.5} ry={alert ? 3.8 : 3} />
          <ellipse cx="41.5" cy="36" rx={alert ? 3.4 : 2.5} ry={alert ? 3.8 : 3} />
        </g>
      )}
      {sad && (
        <g stroke={INK} strokeWidth="1.6" strokeLinecap="round" fill="none">
          <path d="M17 30 L26 32" />
          <path d="M47 30 L38 32" />
          <path d="M23 41 Q22 45 23 47" stroke="var(--color-mute)" />
        </g>
      )}
      {asleep && (
        <text x="48" y="14" fontSize="10" fill="var(--color-faint)" fontFamily="var(--font-mono)">
          z
        </text>
      )}
      {alert && (
        <text x="50" y="12" fontSize="13" fontWeight="700" fill="var(--color-accent)" fontFamily="var(--font-mono)">
          !
        </text>
      )}
      {mood === 'shield' && <path d="M44 40 h14 v8 q0 7 -7 10 q-7 -3 -7 -10 z" fill="var(--color-panel)" stroke="var(--color-accent)" strokeWidth="2" />}
    </svg>
  );
}
