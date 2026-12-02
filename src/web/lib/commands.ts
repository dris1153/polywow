import type { ThemePref } from './theme';
import type { EngineStatus } from './types';

export type CommandGroup = 'Go to' | 'Actions' | 'Pairs';
export type DialogName = 'kill' | 'env';

export interface Command {
  id: string;
  label: string;
  group: CommandGroup;
  /** Extra words that should match the search without being shown. */
  keywords?: string;
  hint?: string;
  run(): void | Promise<void>;
}

/** What the palette may do. Destructive actions only open their normal confirmation dialog; nothing here confirms for the user. */
export interface CommandContext {
  engine: EngineStatus | null;
  live: boolean;
  scanning: boolean;
  /** Pairs of the selected cycle, best first. */
  pairs: string[];
  navigate(hash: string): void;
  post(path: string): Promise<unknown>;
  openDialog(name: DialogName): void;
  notifications: boolean;
  /** Asks the browser for permission when turning on, so it may not end up on. */
  setNotifications(on: boolean): void;
  theme: ThemePref;
  setTheme(theme: ThemePref): void;
}

const PAGES: [string, string, string][] = [
  ['Workspace', '#/', 'home funnel cycle'],
  ['Positions', '#/positions', 'pnl equity trades open'],
  ['Compare', '#/compare', 'versus side by side diff two pairs cycles'],
  ['Log', '#/log', 'timeline events history'],
  ['Licence gate', '#/gate', 'backtest ai live licence'],
];

export function buildCommands(ctx: CommandContext): Command[] {
  const out: Command[] = PAGES.map(([label, hash, keywords]) => ({ id: `go:${hash}`, label, group: 'Go to', keywords, run: () => ctx.navigate(hash) }));

  const engine = ctx.engine?.enabled ? ctx.engine : null;
  if (engine) {
    if (engine.state === 'running') out.push({ id: 'pause', label: 'Pause the engine', group: 'Actions', keywords: 'stop entries', hint: 'open positions keep being managed', run: () => void ctx.post('/api/engine/pause') });
    else out.push({ id: 'resume', label: 'Resume the engine', group: 'Actions', keywords: 'start entries', run: () => void ctx.post('/api/engine/resume') });
    out.push({ id: 'kill', label: 'Kill switch…', group: 'Actions', keywords: 'close everything emergency', hint: 'asks you to type KILL', run: () => ctx.openDialog('kill') });
    if (engine.state !== 'running' && (engine.activeTrades ?? 0) === 0) out.push({ id: 'env', label: 'Switch environment…', group: 'Actions', keywords: 'demo live', hint: 'asks for confirmation', run: () => ctx.openDialog('env') });
  }
  if (!ctx.scanning && ctx.live) out.push({ id: 'scan', label: 'Scan now', group: 'Actions', keywords: 'refresh run cycle', run: () => void ctx.post('/api/scan-now') });
  if (!ctx.live) out.push({ id: 'live', label: 'Back to the live cycle', group: 'Actions', keywords: 'latest now', run: () => ctx.navigate('#/') });

  out.push({ id: 'notify', label: ctx.notifications ? 'Turn notifications off' : 'Turn notifications on', group: 'Actions', keywords: 'alerts browser', hint: 'this tab only', run: () => ctx.setNotifications(!ctx.notifications) });

  for (const [value, label] of [['auto', 'Follow the system theme'], ['dark', 'Use the dark theme'], ['light', 'Use the light theme']] as const) {
    if (ctx.theme !== value) out.push({ id: `theme:${value}`, label, group: 'Actions', keywords: 'appearance colour mode', run: () => ctx.setTheme(value) });
  }

  for (const id of ctx.pairs) out.push({ id: `pair:${id}`, label: id.replace('-USDT-SWAP', ''), group: 'Pairs', keywords: id, hint: 'open its dossier', run: () => ctx.navigate(`#/?pair=${id}`) });
  return out;
}

/** Every word of the query must appear in the label or keywords; label matches rank first, shorter labels before longer ones. */
export function filterCommands(commands: Command[], query: string, limit = 40): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands.filter((c) => c.group !== 'Pairs').concat(commands.filter((c) => c.group === 'Pairs').slice(0, 8));
  const scored = commands.flatMap((c) => {
    const label = c.label.toLowerCase();
    const hay = `${label} ${(c.keywords ?? '').toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) return [];
    const inLabel = words.every((w) => label.includes(w));
    const starts = label.startsWith(words[0]!);
    return [{ c, score: (starts ? 0 : inLabel ? 1 : 2) * 1000 + label.length }];
  });
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((s) => s.c);
}
