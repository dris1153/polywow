import { post } from '../../lib/api';
import { fmtClock, fmtDateTime, fmtDuration, nextScanAt } from '../../lib/format';
import { useNow } from '../../lib/hooks';
import type { CycleSummary, Status } from '../../lib/types';
import { Button } from '../ui';

const VERDICT: Record<string, { text: string; tone: string }> = {
  bull: { text: 'BTC uptrend: long setups allowed', tone: 'text-long' },
  bear: { text: 'BTC downtrend: short setups allowed', tone: 'text-short' },
  chop: { text: 'BTC has no clear trend: no entries', tone: 'text-veto' },
  shock: { text: 'BTC volatility is extreme: no entries', tone: 'text-veto' },
  unknown: { text: 'Market state unknown: no entries', tone: 'text-mute' },
};

type Health = { label: string; tone: 'long' | 'veto' | 'short'; detail: string };

/** Honest status instead of an invented score: the cycle either ran clean, ran on partly bad data, or failed. */
function healthOf(c: CycleSummary | null): Health {
  if (!c) return { label: 'Waiting', tone: 'veto', detail: 'No scan yet' };
  if (c.status === 'failed') return { label: 'Failed', tone: 'short', detail: 'The cycle aborted' };
  if (c.dataErrors > 0) return { label: 'Degraded', tone: 'veto', detail: `${c.dataErrors} pairs had data errors` };
  return { label: 'Healthy', tone: 'long', detail: 'All data fresh' };
}

const RING = { long: 'var(--color-long)', veto: 'var(--color-veto)', short: 'var(--color-short)' };

function HealthRing({ health }: { health: Health }) {
  const r = 28;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-3">
      <svg width="68" height="68" viewBox="0 0 68 68" role="img" aria-label={`Cycle health: ${health.label}`}>
        <circle cx="34" cy="34" r={r} fill="none" stroke="var(--color-line)" strokeWidth="5" />
        <circle cx="34" cy="34" r={r} fill="none" stroke={RING[health.tone]} strokeWidth="5" strokeLinecap="round" className="ring-draw" strokeDasharray={`${c * (health.tone === 'long' ? 1 : health.tone === 'veto' ? 0.66 : 0.25)} ${c}`} transform="rotate(-90 34 34)" />
      </svg>
      <div>
        <p className="label">Cycle health</p>
        <p className="mt-0.5 text-sm font-medium">{health.label}</p>
        <p className="text-xs text-mute">{health.detail}</p>
      </div>
    </div>
  );
}

interface Props {
  summary: CycleSummary | null;
  live: boolean;
  status: Status | null;
  onScan: () => void;
  onBackToLive: () => void;
}

export function HeroVerdict({ summary, live, status, onScan, onBackToLive }: Props) {
  const now = useNow();
  const verdict = VERDICT[summary?.regime ?? 'unknown']!;
  const scanning = status?.scanning ?? false;

  return (
    <div className="card flex flex-wrap items-center gap-x-10 gap-y-4 px-6 py-5">
      <div className="min-w-0 flex-1 basis-80">
        <p className="label">{live ? 'Market now' : `Market at ${summary ? fmtDateTime(summary.startedAt) : '-'}`}</p>
        <p className={`display mt-1 text-4xl leading-tight ${verdict.tone}`}>{verdict.text}</p>
        <p className="mt-1 max-w-xl text-xs text-mute">{summary?.regimeFacts[0] ?? 'Waiting for the first scan...'}</p>
      </div>
      <HealthRing health={healthOf(summary)} />
      <div className="flex items-center gap-8 text-sm">
        <div>
          <p className="label">Scanned</p>
          <p className="num mt-1">{summary ? fmtClock(summary.finishedAt) : '-'}</p>
        </div>
        {live ? (
          <>
            <div>
              <p className="label">Next scan</p>
              <p className="num mt-1">{scanning ? 'scanning...' : fmtDuration(nextScanAt(now) - now)}</p>
            </div>
            <Button
              disabled={scanning}
              onClick={() => {
                void post('/api/scan-now').catch(() => undefined);
                onScan();
              }}
            >
              Scan now
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={onBackToLive}>
            Back to live
          </Button>
        )}
      </div>
    </div>
  );
}
