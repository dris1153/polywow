import { describe, expect, it, vi } from 'vitest';
import { buildCommands, filterCommands, type CommandContext } from './commands';

const ctx = (over: Partial<CommandContext> = {}): CommandContext => ({
  engine: { enabled: true, state: 'running', activeTrades: 0 },
  live: true,
  scanning: false,
  pairs: ['ETH-USDT-SWAP', 'SOL-USDT-SWAP'],
  navigate: vi.fn(),
  post: vi.fn(async () => ({ ok: true })),
  openDialog: vi.fn(),
  notifications: false,
  setNotifications: vi.fn(),
  theme: 'auto',
  setTheme: vi.fn(),
  ...over,
});
const ids = (c: CommandContext) => buildCommands(c).map((x) => x.id);

describe('buildCommands availability', () => {
  it('offers Pause while running and Resume otherwise, never both', () => {
    expect(ids(ctx())).toContain('pause');
    expect(ids(ctx())).not.toContain('resume');
    const paused = ids(ctx({ engine: { enabled: true, state: 'paused', activeTrades: 0 } }));
    expect(paused).toContain('resume');
    expect(paused).not.toContain('pause');
  });

  it('hides every engine action when the engine is off', () => {
    const off = ids(ctx({ engine: { enabled: false } }));
    expect(off.filter((i) => ['pause', 'resume', 'kill', 'env'].includes(i))).toEqual([]);
    expect(off).toContain('scan');
  });

  it('offers the environment switch only when paused with nothing in flight', () => {
    expect(ids(ctx())).not.toContain('env');
    expect(ids(ctx({ engine: { enabled: true, state: 'paused', activeTrades: 2 } }))).not.toContain('env');
    expect(ids(ctx({ engine: { enabled: true, state: 'paused', activeTrades: 0 } }))).toContain('env');
  });

  it('scan now only on the live cycle while no scan runs; back to live only on a past cycle', () => {
    expect(ids(ctx({ scanning: true }))).not.toContain('scan');
    const past = ids(ctx({ live: false }));
    expect(past).not.toContain('scan');
    expect(past).toContain('live');
    expect(ids(ctx())).not.toContain('live');
  });
});

describe('commands never act on their own', () => {
  it('kill and environment switch only open their dialogs', () => {
    const c = ctx({ engine: { enabled: true, state: 'paused', activeTrades: 0 } });
    const cmds = buildCommands(c);
    cmds.find((x) => x.id === 'kill')!.run();
    cmds.find((x) => x.id === 'env')!.run();
    expect(c.openDialog).toHaveBeenNthCalledWith(1, 'kill');
    expect(c.openDialog).toHaveBeenNthCalledWith(2, 'env');
    expect(c.post).not.toHaveBeenCalled();
  });

  it('pair commands navigate to the dossier', () => {
    const c = ctx();
    buildCommands(c).find((x) => x.id === 'pair:ETH-USDT-SWAP')!.run();
    expect(c.navigate).toHaveBeenCalledWith('#/?pair=ETH-USDT-SWAP');
  });
});

describe('filterCommands', () => {
  const cmds = buildCommands(ctx());

  it('with an empty query lists pages and actions plus a few pairs', () => {
    const r = filterCommands(cmds, '');
    expect(r.some((c) => c.group === 'Go to')).toBe(true);
    expect(r.some((c) => c.group === 'Pairs')).toBe(true);
  });

  it('matches every word against label or hidden keywords, label matches first', () => {
    expect(filterCommands(cmds, 'pnl')[0]!.label).toBe('Positions');
    expect(filterCommands(cmds, 'eth')[0]!.label).toBe('ETH');
    expect(filterCommands(cmds, 'kill close')[0]!.id).toBe('kill');
    expect(filterCommands(cmds, 'zzzz')).toEqual([]);
  });

  it('offers the notification switch with the matching label and flips it', () => {
    const on = ctx();
    const cmd = buildCommands(on).find((x) => x.id === 'notify')!;
    expect(cmd.label).toBe('Turn notifications on');
    cmd.run();
    expect(on.setNotifications).toHaveBeenCalledWith(true);
    expect(buildCommands(ctx({ notifications: true })).find((x) => x.id === 'notify')!.label).toBe('Turn notifications off');
  });

  it('offers the other two themes but not the current one', () => {
    const c = ctx({ theme: 'dark' });
    expect(ids(c).filter((i) => i.startsWith('theme:'))).toEqual(['theme:auto', 'theme:light']);
    buildCommands(c).find((x) => x.id === 'theme:light')!.run();
    expect(c.setTheme).toHaveBeenCalledWith('light');
  });
});
