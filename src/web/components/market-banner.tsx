import { post } from '../lib/api';
import { fmtClock, fmtDuration, nextScanAt } from '../lib/format';
import { useNow } from '../lib/hooks';
import type { CycleSummary, Status } from '../lib/types';
import { Button } from './ui';

const VERDICT: Record<string, { text: string; tone: string }> = {
  bull: { text: 'BTC uptrend: long setups allowed', tone: 'text-long' },
  bear: { text: 'BTC downtrend: short setups allowed', tone: 'text-short' },
  chop: { text: 'BTC has no clear trend: no entries', tone: 'text-veto' },
  shock: { text: 'BTC volatility is extreme: no entries', tone: 'text-veto' },
  unknown: { text: 'Market state unknown: no entries', tone: 'text-mute' },
};

export function MarketBanner({ cycle, status, onScan }: { cycle: CycleSummary | null; status: Status | null; onScan: () => void }) {
  const now = useNow();
  const verdict = VERDICT[cycle?.regime ?? 'unknown']!;
  const scanning = status?.scanning ?? false;

  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-lg border border-line bg-panel px-5 py-4">
      <div>
        <p className="text-xs tracking-wide text-mute uppercase">Market</p>
        <p className={`text-xl font-semibold ${verdict.tone}`}>{verdict.text}</p>
        <p className="mt-0.5 max-w-xl text-xs text-mute">{cycle?.regimeFacts[0] ?? 'Waiting for the first scan...'}</p>
      </div>
      <div className="ml-auto flex items-center gap-8 text-sm">
        <div>
          <p className="text-xs text-mute">Last scan</p>
          <p className="font-mono">{cycle ? fmtClock(cycle.finishedAt) : '-'}</p>
          {cycle?.status === 'failed' && <p className="text-xs text-short">last cycle failed</p>}
          {cycle && cycle.dataErrors > 0 && <p className="text-xs text-veto">{cycle.dataErrors} pairs had data errors</p>}
        </div>
        <div>
          <p className="text-xs text-mute">Next scan</p>
          <p className="font-mono">{scanning ? 'scanning...' : fmtDuration(nextScanAt(now) - now)}</p>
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
      </div>
    </div>
  );
}
