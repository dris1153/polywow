/** Chart colours resolved from the CSS tokens once, so charts and CSS can never drift apart. */
const read = (name: string, fallback: string) => {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  } catch {
    return fallback;
  }
};

export interface ChartTheme {
  text: string;
  grid: string;
  border: string;
  up: string;
  down: string;
  accent: string;
  ema20: string;
  ema50: string;
  rsi: string;
  veto: string;
  mute: string;
  ink: string;
}

let cached: ChartTheme | undefined;

export function chartTheme(): ChartTheme {
  cached ??= {
    text: read('--color-mute', '#9a9ca3'),
    grid: read('--color-raised', '#171a20'),
    border: read('--color-line', '#24282f'),
    up: read('--color-long', '#46c585'),
    down: read('--color-short', '#ec6f63'),
    accent: read('--color-accent', '#cdae72'),
    ema20: read('--color-accent', '#cdae72'),
    ema50: read('--chart-ema50', '#7aa2d6'),
    rsi: read('--chart-rsi', '#a78bfa'),
    veto: read('--color-veto', '#e08a3c'),
    mute: read('--color-reject', '#626874'),
    ink: read('--color-ink', '#ece8df'),
  };
  return cached;
}

/** Drops the cached colours; the theme module calls it after switching tokens. */
export const resetChartTheme = () => {
  cached = undefined;
};

/** `#rrggbb` plus an alpha in 0-1, for series fills. */
export const withAlpha = (hex: string, alpha: number) => `${hex}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`;
