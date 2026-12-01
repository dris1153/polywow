import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { TONE_CLASS, type Tone } from '../lib/reasons';

export function Panel({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-line bg-panel ${className}`}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <h2 className="text-xs font-semibold tracking-wide text-mute uppercase">{title}</h2>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Chip({ tone = 'info', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASS[tone]}`}>
      {children}
    </span>
  );
}

const VARIANT = {
  primary: 'bg-accent text-bg hover:brightness-110',
  ghost: 'border border-line text-ink hover:bg-raised',
  danger: 'bg-short text-white hover:brightness-110',
} as const;

export function Button({ variant = 'ghost', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANT }) {
  return <button {...props} className={`rounded-md px-3 py-1.5 text-sm font-medium transition disabled:opacity-40 ${VARIANT[variant]} ${className}`} />;
}

/** Native <dialog>: focus trap, Escape to close and a backdrop for free. */
export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(28rem,92vw)] rounded-lg border border-line p-0">
      <div className="p-5">
        <h2 className="mb-3 text-base font-semibold">{title}</h2>
        {open && children}
      </div>
    </dialog>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-sm text-mute">{children}</p>;
