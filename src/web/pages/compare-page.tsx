import { useMemo } from 'react';
import { CompareCell } from '../components/compare/compare-cell';
import { SideHeader } from '../components/compare/side-header';
import { Button } from '../components/ui';
import { diffTraces, parseSides, sideParams, type Side } from '../lib/compare';
import { STAGE_LABEL } from '../lib/funnel';
import { setHashQuery, useHashQuery } from '../lib/hooks';
import { buildTrace } from '../lib/trace';
import { useSideData } from '../state/use-side-data';

/** Two pairs, two cycles, or both at once, stage by stage. Both sides live in the URL so a comparison can be shared. */
export function ComparePage() {
  const query = useHashQuery();
  const { a, b } = parseSides(query);
  const dataA = useSideData(a.cycle);
  const dataB = useSideData(b.cycle);
  const traceA = useMemo(() => buildTrace(dataA.events, a.pair ?? ''), [dataA.events, a.pair]);
  const traceB = useMemo(() => buildTrace(dataB.events, b.pair ?? ''), [dataB.events, b.pair]);
  const diff = useMemo(() => diffTraces(traceA, traceB), [traceA, traceB]);

  const change = (key: 'a' | 'b') => (next: Side) => setHashQuery(sideParams(key, next));
  const ready = a.pair !== null && b.pair !== null;
  const same = ready && a.pair === b.pair && dataA.id === dataB.id;

  return (
    <div className="space-y-4">
      <section className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <p className="label">Compare</p>
          <p className="mt-1 text-sm">
            {!ready ? 'Choose a pair for each side. Change the cycle too to compare the same pair over time.' : same ? 'Both sides are the same pair in the same cycle.' : diff.firstDiff ? <>They first differ at <b>{STAGE_LABEL[diff.firstDiff]}</b>.</> : 'No difference in any stage they reached.'}
          </p>
        </div>
        <Button onClick={() => setHashQuery({ ...sideParams('a', b), ...sideParams('b', a) })} disabled={!a.pair && !b.pair}>
          Swap sides
        </Button>
      </section>
      <section className="card">
        <div className="grid grid-cols-2 gap-3 border-b border-line p-4 sm:gap-6">
          <SideHeader name="A" side={a} summary={dataA.summary} events={dataA.events} trace={traceA} onChange={change('a')} />
          <SideHeader name="B" side={b} summary={dataB.summary} events={dataB.events} trace={traceB} onChange={change('b')} />
        </div>
        {ready && (
          <ol className="divide-y divide-line/60">
            {diff.rows.map((r) => (
              <li key={r.stage} className={`px-4 py-2.5 ${r.differs ? 'bg-accent/[0.06]' : ''} ${r.stage === diff.firstDiff ? 'shadow-[inset_2px_0_0_var(--color-accent)]' : ''}`}>
                <p className="label mb-1.5">
                  {STAGE_LABEL[r.stage]}
                  {r.differs && <span className="ml-2 !text-accent">differs</span>}
                </p>
                <div className="grid grid-cols-2 gap-3 sm:gap-6">
                  <CompareCell step={r.a} />
                  <CompareCell step={r.b} />
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
