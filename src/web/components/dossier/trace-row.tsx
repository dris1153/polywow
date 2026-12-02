import { STAGE_LABEL } from '../../lib/funnel';
import { reasonLabel } from '../../lib/reasons';
import { fmtCheck, type CheckInfo, type TraceStep } from '../../lib/trace';
import { Chip } from '../ui';

const ICON = { pass: '✓', reject: '✗', error: '!', pending: '·' } as const;
const ICON_COLOR = { pass: 'text-long', reject: 'text-short', error: 'text-veto', pending: 'text-faint' } as const;

/** Track from 0 to twice the threshold; the tick is the threshold, the fill is the real value. Always printed as text too. */
function CheckBar({ check, tone }: { check: CheckInfo; tone: string }) {
  const full = check.threshold * 2 || 1;
  const fill = Math.max(0, Math.min(1, check.value / full));
  return (
    <div className="mt-1.5">
      <div className="relative h-1.5 rounded-full bg-line" role="img" aria-label={`${fmtCheck(check.unit, check.value)} against ${check.kind === 'min' ? 'minimum' : 'maximum'} ${fmtCheck(check.unit, check.threshold)}`}>
        <div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${fill * 100}%` }} />
        <div className="absolute -top-1 bottom-[-4px] left-1/2 w-px bg-ink/70" />
      </div>
      <p className="num mt-1 text-xs text-mute">
        <span className={check.ok ? 'text-long' : 'text-short'}>{fmtCheck(check.unit, check.value)}</span>
        {check.kind === 'min' ? ' needs ≥ ' : ' needs ≤ '}
        {fmtCheck(check.unit, check.threshold)}
      </p>
    </div>
  );
}

export function TraceRow({ step, stopped }: { step: TraceStep; stopped: boolean }) {
  const pending = step.status === 'pending';
  return (
    <li className={`relative grid grid-cols-[1.25rem_5.5rem_1fr] gap-x-3 py-2 ${pending ? 'opacity-45' : ''} ${stopped ? 'rounded-lg bg-short/[0.07] px-2 shadow-[inset_2px_0_0_var(--color-short)]' : ''}`}>
      <span className={`num text-center text-sm font-semibold ${ICON_COLOR[step.status]}`} aria-hidden="true">
        {ICON[step.status]}
      </span>
      <span className="label pt-0.5">{STAGE_LABEL[step.stage]}</span>
      <div className="min-w-0">
        {pending ? (
          <span className="text-xs text-faint">not reached</span>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={step.tone}>{reasonLabel(step.reasonCode ?? '')}</Chip>
              {stopped && <span className="label !text-short">stopped here</span>}
            </div>
            {step.check ? <CheckBar check={step.check} tone={step.check.ok ? 'bg-long' : 'bg-short'} /> : step.reasonText && <p className="mt-1 text-xs text-mute">{step.reasonText}</p>}
          </>
        )}
      </div>
    </li>
  );
}
