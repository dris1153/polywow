import { emptyLine } from '../../lib/microcopy';
import { useQuiet } from '../../lib/quiet-mode';
import { Fox } from './fox';

/** Empty state: a sleeping fox and a dry line; Quiet mode shows the plain sentence only. */
export function EmptyFox({ line }: { line: Parameters<typeof emptyLine>[0] }) {
  const quiet = useQuiet();
  return (
    <div className="flex flex-col items-center gap-2 py-6 text-center">
      {!quiet && <Fox mood="sleeping" size={44} />}
      <p className="text-sm text-mute">{emptyLine(line, quiet)}</p>
    </div>
  );
}
