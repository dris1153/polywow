export const fmtPrice = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '-' : n >= 1000 ? n.toFixed(1) : n >= 1 ? n.toFixed(3) : n.toPrecision(4));
export const fmtUsd = (n: number | null | undefined, digits = 2) =>
  n == null || !Number.isFinite(n) ? '-' : `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const fmtPct = (n: number | null | undefined, digits = 2) => (n == null || !Number.isFinite(n) ? '-' : `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`);
export const fmtR = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '-' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}R`);
export const fmtClock = (ts: number) => new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
export const fmtDateTime = (ts: number) => new Date(ts).toLocaleString('en-GB', { hour12: false, month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });

export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

const HOUR_MS = 3_600_000;
const SCAN_DELAY_MS = 10_000;
/** Scans run at every 1H close + 10 s (UTC); this is the next one after `now`. */
export const nextScanAt = (now: number) => Math.floor((now - SCAN_DELAY_MS) / HOUR_MS) * HOUR_MS + HOUR_MS + SCAN_DELAY_MS;
