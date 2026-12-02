import { useDashboard } from '../../state/dashboard-store';

const Dot = ({ ok, label }: { ok: boolean | null; label: string }) => (
  <span title={label} className="flex items-center gap-1.5 text-[11px] text-mute">
    <span className={`size-1.5 rounded-full ${ok === null ? 'bg-reject' : ok ? 'bg-long' : 'bg-short'}`} />
    {label.split(':')[0]}
  </span>
);

const TWO_HOURS = 2 * 3_600_000;

/** Live feed, exchange clock sync and AI keys: the four things that silently break a bot. */
export function StatusDots() {
  const { status, wsUp } = useDashboard();
  const ai = status?.ai;
  const aiOn = ai && ai.mode !== 'off';
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      <Dot ok={wsUp} label={`Feed: ${wsUp ? 'connected' : 'reconnecting'}`} />
      <Dot ok={status ? status.okxSyncAgeMs < TWO_HOURS : null} label={`OKX: clock synced ${status ? Math.round(status.okxSyncAgeMs / 60000) : '?'} min ago`} />
      <Dot ok={aiOn ? ai.jev : null} label={`Jev: ${aiOn ? (ai.jev ? 'key set' : 'no key, candidates are rejected') : 'AI gate off'}`} />
      <Dot ok={aiOn && ai.mode === 'jev+llm' ? ai.llm : null} label={`LLM: ${ai?.mode === 'jev+llm' ? (ai.llm ? ai.model : 'no key, candidates are rejected') : 'not used'}`} />
    </div>
  );
}
