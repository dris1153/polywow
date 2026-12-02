import { reasonLabel } from '../../lib/reasons';
import { fmtCheck, type TraceStep } from '../../lib/trace';
import { Chip } from '../ui';

const ICON = { pass: '✓', reject: '✗', error: '!', pending: '·' } as const;
const COLOR = { pass: 'text-long', reject: 'text-short', error: 'text-veto', pending: 'text-faint' } as const;

/** One pair at one stage: outcome, reason and, when recorded, the real value against its threshold. */
export function CompareCell({ step }: { step: TraceStep }) {
  if (step.status === 'pending') return <p className="text-xs text-faint">· not reached</p>;
  const c = step.check;
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-1.5">
        <span className={`num text-sm font-semibold ${COLOR[step.status]}`} aria-label={step.status}>
          {ICON[step.status]}
        </span>
        <Chip tone={step.tone}>{reasonLabel(step.reasonCode ?? '')}</Chip>
      </p>
      {c ? (
        <p className="num mt-1 text-xs text-mute">
          <span className={c.ok ? 'text-long' : 'text-short'}>{fmtCheck(c.unit, c.value)}</span>
          {c.kind === 'min' ? ' needs ≥ ' : ' needs ≤ '}
          {fmtCheck(c.unit, c.threshold)}
        </p>
      ) : (
        step.reasonText && <p className="mt-1 line-clamp-3 text-xs text-mute">{step.reasonText}</p>
      )}
    </div>
  );
}
