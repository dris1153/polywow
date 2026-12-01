import { reasonLabel } from '../lib/reasons';
import type { DecisionEvent } from '../lib/types';
import { Chip } from './ui';

const num = (v: unknown) => (typeof v === 'number' ? v : null);

/** Jev screen and LLM review of one candidate, read from the events the AI gate recorded. */
export function AiVerdictPanel({ events }: { events: DecisionEvent[] }) {
  const jev = events.find((e) => e.stage === 'jev');
  const llm = events.find((e) => e.stage === 'llm');
  if (!jev) return <p className="text-xs text-mute">No AI review (gate off, or this candidate came before it was enabled).</p>;

  const quality = num(jev.metrics.setupQuality);
  const contradiction = num(jev.metrics.contradiction);
  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="w-9 text-mute">Jev</span>
        {quality === null ? (
          <Chip tone="error">{reasonLabel(jev.reasonCode)}</Chip>
        ) : (
          <>
            <span className="h-1.5 w-20 rounded bg-line" title={`Setup quality ${quality.toFixed(2)} of 4`}>
              <span className={`block h-1.5 rounded ${jev.outcome === 'pass' ? 'bg-long' : 'bg-veto'}`} style={{ width: `${(quality / 4) * 100}%` }} />
            </span>
            <span className="font-mono">{quality.toFixed(1)}/4</span>
            <span className="text-mute">contradiction {contradiction === null ? '-' : `${Math.round(contradiction * 100)}%`}</span>
          </>
        )}
      </div>
      {llm && (
        <div className="flex items-start gap-2">
          <span className="w-9 text-mute">LLM</span>
          <div className="min-w-0 flex-1">
            <Chip tone={llm.outcome === 'reject' ? (llm.metrics.error ? 'error' : 'veto') : 'pass'}>{reasonLabel(llm.reasonCode)}</Chip>
            {llm.metrics.error ? (
              <p className="mt-1 text-mute">{llm.reasonText}</p>
            ) : (
              <>
                <p className="mt-1 text-ink/90">{String(llm.metrics.keyRisk ?? llm.reasonText)}</p>
                <p className="mt-0.5 text-mute">
                  confidence {Math.round((num(llm.metrics.confidence) ?? 0) * 100)}% , {num(llm.metrics.latencyMs) !== null ? `${((num(llm.metrics.latencyMs) ?? 0) / 1000).toFixed(1)}s` : ''} , ${num(llm.metrics.costUsd)?.toFixed(4) ?? '-'}
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
