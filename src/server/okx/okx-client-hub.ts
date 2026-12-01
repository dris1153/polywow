import type { AppConfig, OkxEnv } from '../config';
import { OkxAccountApi } from './okx-account-api';
import { buildOkxEnvironment } from './okx-environment';
import { OkxMarketApi } from './okx-market-api';
import { OkxRestClient } from './okx-rest-client';
import { OkxTradeApi } from './okx-trade-api';
import { OkxWsManager } from './okx-ws-manager';

export interface OkxClients {
  env: OkxEnv;
  rest: OkxRestClient;
  market: OkxMarketApi;
  account: OkxAccountApi;
  trade: OkxTradeApi;
  ws: OkxWsManager;
}

export type LiveGuard = () => { allowed: boolean; reason: string };

const TIME_SYNC_INTERVAL_MS = 60 * 60 * 1000;

function dispose(clients: OkxClients | undefined): void {
  clients?.ws.close();
  clients?.rest.dispose();
}

/**
 * Owns the current clients. Always read `hub.clients` instead of caching it: after switchTo() the old
 * set is disposed and throws on use. A failed start/switch leaves the previous set untouched (check `clients.env`).
 */
export class OkxClientHub {
  private current?: OkxClients;
  private syncTimer?: NodeJS.Timeout;
  private generation = 0;
  private lastSyncAt = 0;

  /** `liveGuard` decides whether live trading is permitted (the backtest gate). Without one, live is refused: fail closed. */
  constructor(
    private readonly config: Pick<AppConfig, 'okxRestHost' | 'okxCredentials'>,
    private readonly liveGuard?: LiveGuard,
  ) {}

  private assertLiveAllowed(): void {
    const verdict = this.liveGuard?.();
    if (!verdict?.allowed) throw new Error(`Live trading is blocked: ${verdict?.reason ?? 'no gate configured'}`);
  }

  get clients(): OkxClients {
    if (!this.current) throw new Error('OKX clients not started');
    return this.current;
  }

  /** Milliseconds since the last successful exchange time sync. */
  get syncAgeMs(): number {
    return Date.now() - this.lastSyncAt;
  }

  async start(env: OkxEnv): Promise<OkxClients> {
    if (env === 'live') this.assertLiveAllowed();
    const generation = ++this.generation;
    const rest = new OkxRestClient(buildOkxEnvironment(this.config, env));
    await rest.syncTime();
    if (generation !== this.generation) {
      rest.dispose();
      throw new Error('OKX start superseded by a newer start/switch/close');
    }

    const next: OkxClients = {
      env,
      rest,
      market: new OkxMarketApi(rest),
      account: new OkxAccountApi(rest),
      trade: new OkxTradeApi(rest, env === 'live' ? () => this.assertLiveAllowed() : undefined),
      ws: new OkxWsManager(rest.environment, () => rest.nowMs()),
    };
    clearInterval(this.syncTimer);
    dispose(this.current);
    this.current = next;
    this.lastSyncAt = Date.now();
    this.syncTimer = setInterval(() => {
      rest.syncTime().then(
        () => (this.lastSyncAt = Date.now()),
        (err) => console.warn('OKX time sync failed:', err instanceof Error ? err.message : err),
      );
    }, TIME_SYNC_INTERVAL_MS);
    this.syncTimer.unref();
    return next;
  }

  switchTo(env: OkxEnv): Promise<OkxClients> {
    return this.start(env);
  }

  close(): void {
    this.generation++;
    clearInterval(this.syncTimer);
    dispose(this.current);
    this.current = undefined;
  }
}
