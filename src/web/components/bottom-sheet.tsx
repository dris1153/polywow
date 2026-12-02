import { useEffect, useRef, type ReactNode } from 'react';

/** Phone-only sheet on a native <dialog>: focus trap, Escape and backdrop for free; tapping the backdrop closes it. */
export function BottomSheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-0 mt-auto max-h-[90dvh] w-full max-w-full overflow-y-auto rounded-t-2xl border-t border-line-strong p-0 shadow-2xl"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-panel px-4 py-1.5">
        <h2 className="display text-xl">{title}</h2>
        <button onClick={onClose} aria-label={`Close ${title}`} className="grid size-11 place-items-center rounded-md text-mute hover:bg-raised hover:text-ink">
          ✕
        </button>
      </div>
      {open && <div className="p-4">{children}</div>}
    </dialog>
  );
}
