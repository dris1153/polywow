import type { Trace } from '../../lib/trace';
import { Panel } from '../ui';
import { TraceRow } from './trace-row';

/** Every funnel check for one pair in one cycle, in order, with the first failure marked. */
export function WhyTrace({ trace }: { trace: Trace }) {
  return (
    <Panel title="Why: step by step" right={<span className="label">{trace.stoppedAt ? 'stopped' : 'went through'}</span>}>
      <ol className="divide-y divide-line/60">
        {trace.steps.map((s) => (
          <TraceRow key={s.stage} step={s} stopped={s.stage === trace.stoppedAt} />
        ))}
      </ol>
    </Panel>
  );
}
