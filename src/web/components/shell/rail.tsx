import type { ReactNode } from 'react';
import type { Route } from '../../lib/hooks';
import { IconCompare, IconFunnel, IconGate, IconLog, IconWallet } from '../icons';
import { EnvBadge } from '../env-switch';
import { GameHud } from '../game/game-hud';
import { NotifyToggle } from './notify-toggle';
import { StatusDots } from './status-dots';
import { ThemeToggle } from './theme-toggle';

const NAV: { page: Route['page']; href: string; label: string; icon: ReactNode }[] = [
  { page: 'workspace', href: '#/', label: 'Workspace', icon: <IconFunnel /> },
  { page: 'positions', href: '#/positions', label: 'Positions', icon: <IconWallet /> },
  { page: 'compare', href: '#/compare', label: 'Compare', icon: <IconCompare /> },
  { page: 'log', href: '#/log', label: 'Log', icon: <IconLog /> },
  { page: 'gate', href: '#/gate', label: 'Gate', icon: <IconGate /> },
];

/** Left rail: brand, environment, navigation, health dots. Icons only below `lg`. */
export function Rail({ route, onSignOut, onPalette }: { route: Route; onSignOut: () => void; onPalette: () => void }) {
  return (
    <aside className="sticky top-0 hidden h-screen sm:flex flex-col gap-6 border-r border-line bg-panel/60 px-3 py-5">
      <div className="flex flex-col items-center gap-3 lg:flex-row lg:items-baseline lg:gap-2.5 lg:px-2">
        <span className="display text-[26px] leading-none">
          <span className="hidden lg:inline">Polywow</span>
          <span className="lg:hidden">P</span>
        </span>
        <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
      </div>
      <div className="flex justify-center lg:justify-start lg:px-2">
        <EnvBadge />
      </div>
      <button
        onClick={onPalette}
        aria-label="Open the command palette (Ctrl+K)"
        title="Command palette (Ctrl+K)"
        className="flex items-center justify-center gap-2 rounded-lg border border-line-strong px-2.5 py-1.5 text-xs text-mute transition-colors hover:border-accent/60 hover:text-ink lg:justify-between"
      >
        <span className="hidden lg:inline">Search or jump</span>
        <kbd className="num rounded bg-raised px-1.5 py-0.5 text-[10px]">⌘K</kbd>
      </button>
      <nav aria-label="Main" className="flex flex-col gap-1">
        {NAV.map((n) => {
          const active = route.page === n.page;
          return (
            <a
              key={n.page}
              href={n.href}
              title={n.label}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center justify-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors duration-[var(--duration-fast)] lg:justify-start ${
                active ? 'bg-raised text-ink shadow-[inset_2px_0_0_var(--color-accent)]' : 'text-mute hover:bg-raised/60 hover:text-ink'
              }`}
            >
              {n.icon}
              <span className="hidden lg:inline">{n.label}</span>
            </a>
          );
        })}
      </nav>
      <div className="mt-auto hidden flex-col gap-4 lg:flex lg:px-2">
        <GameHud />
        <NotifyToggle />
        <ThemeToggle />
        <StatusDots />
        <button onClick={onSignOut} className="self-start text-xs text-faint hover:text-ink">
          Sign out
        </button>
      </div>
    </aside>
  );
}
