import { EventEmitter } from 'node:events';
import type { OkxEnvironment } from './okx-environment';
import { signWsLogin } from './okx-signer';
import { OkxWsConnection, type WsPush, type WsStatus, type WsSubscription } from './okx-ws-connection';

export type WsKind = 'public' | 'private' | 'business';

/** Events: 'message' ({kind} & WsPush), 'status' ({kind, status}), 'reconnected' ({kind}), 'okx-error' ({kind, code, msg}). */
export class OkxWsManager extends EventEmitter {
  private readonly connections: Record<WsKind, OkxWsConnection>;

  constructor(environment: OkxEnvironment, nowMs: () => number = Date.now) {
    super();
    const { apiKey, apiSecret, passphrase } = environment.credentials;
    const make = (kind: WsKind) =>
      new OkxWsConnection({
        name: kind,
        url: environment.wsHosts[kind],
        login:
          kind === 'private'
            ? () => {
                const timestamp = String(Math.floor(nowMs() / 1000));
                return { apiKey, passphrase, timestamp, sign: signWsLogin(apiSecret, timestamp) };
              }
            : undefined,
      });

    this.connections = { public: make('public'), private: make('private'), business: make('business') };
    for (const [kind, conn] of Object.entries(this.connections) as [WsKind, OkxWsConnection][]) {
      conn.on('message', (push: WsPush) => this.emit('message', { kind, ...push }));
      conn.on('status', (status: WsStatus) => this.emit('status', { kind, status }));
      conn.on('reconnected', () => this.emit('reconnected', { kind }));
      conn.on('okx-error', (e: { code: string; msg: string }) => this.emit('okx-error', { kind, ...e }));
      conn.on('socket-error', () => {}); // close + reconnect is handled inside the connection
    }
  }

  /** Candle channels live on `business`, tickers on `public`, account/positions/orders on `private`. */
  subscribe(kind: WsKind, subs: WsSubscription[]): void {
    this.connections[kind].subscribe(subs);
  }

  unsubscribe(kind: WsKind, subs: WsSubscription[]): void {
    this.connections[kind].unsubscribe(subs);
  }

  statuses(): Record<WsKind, WsStatus> {
    return { public: this.connections.public.status, private: this.connections.private.status, business: this.connections.business.status };
  }

  close(): void {
    for (const conn of Object.values(this.connections)) conn.close();
    this.removeAllListeners();
  }
}
