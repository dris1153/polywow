import { usePoll } from '../lib/hooks';
import type { OutcomeStats } from '../lib/types';
import { Empty, Panel } from './ui';

const ROWS: [OutcomeStats['outcome'], string][] = [
  ['approve', 'LLM approved'],
  ['reduce', 'LLM half size'],
  ['veto', 'LLM veto'],
  ['jev_reject', 'Jev screened out'],
];
const MIN_RESOLVED = 50;

/** Is the AI worth keeping? Average net R of the hypothetical trades of what it approved versus what it refused. */
export function AiValueCard() {
  const { data } = usePoll<OutcomeStats[]>('/api/ai/stats', 60_000);
  const by = new Map((data ?? []).map((s) => [s.outcome, s]));
  const kept = [by.get('approve'), by.get('reduce')].filter((s): s is OutcomeStats => !!s && s.filled > 0);
  const refused = [by.get('veto'), by.get('jev_reject')].filter((s): s is OutcomeStats => !!s && s.filled > 0);
  const mean = (xs: OutcomeStats[]) => xs.reduce((a, s) => a + (s.avgNetR ?? 0) * s.filled, 0) / Math.max(1, xs.reduce((a, s) => a + s.filled, 0));
  const enough = kept.reduce((a, s) => a + s.resolved, 0) >= MIN_RESOLVED && refused.reduce((a, s) => a + s.resolved, 0) >= MIN_RESOLVED;

  return (
    <Panel title="AI value (shadow trades)">
      {!data || data.length === 0 ? (
        <Empty>No candidate has been reviewed yet. Shadow results appear after the AI gate has judged candidates and their hypothetical trades have played out.</Empty>
      ) : (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="label text-left"><th className="py-1 font-medium">Decision</th><th className="font-medium">Reviewed</th><th className="font-medium">Resolved</th><th className="font-medium">Filled</th><th className="font-medium">Avg net R</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ROWS.map(([key, label]) => {
                const s = by.get(key);
                return (
                  <tr key={key}>
                    <td className="py-1.5">{label}</td>
                    <td className="num">{s?.reviewed ?? 0}</td>
                    <td className="num">{s?.resolved ?? 0}</td>
                    <td className="num">{s?.filled ?? 0}</td>
                    <td className={`num ${(s?.avgNetR ?? 0) >= 0 ? 'text-long' : 'text-short'}`}>{s?.avgNetR == null ? '-' : s.avgNetR.toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-mute">
            {enough
              ? mean(kept) > mean(refused)
                ? `Approved trades averaged ${mean(kept).toFixed(2)}R against ${mean(refused).toFixed(2)}R for refused ones: the AI is adding value so far.`
                : `Refused trades averaged ${mean(refused).toFixed(2)}R against ${mean(kept).toFixed(2)}R for approved ones: the AI is not adding value; consider AI_GATE_MODE=off.`
              : `Not enough data to judge: at least ${MIN_RESOLVED} resolved hypothetical trades are needed on each side.`}
          </p>
        </>
      )}
    </Panel>
  );
}
