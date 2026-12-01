import { EventEmitter } from 'node:events';
import WebSocket from 'ws';

export interface WsSubscription {
  channel: string;
  instId?: string;
  instType?: string;
}

export interface WsLoginArgs {
  apiKey: string;
  passphrase: string;
  timestamp: string;
  sign: string;
}

export interface WsConnectionOptions {
  name: string;
  url: string;
  /** Builds fresh login args per (re)connect; present only for the private connection. */
  login?: () => WsLoginArgs;
  /** Send `ping` after this much silence (OKX drops idle connections at 30s). */
  idleMs?: number;
  /** Reconnect if nothing (not even pong) arrives this long after the ping. */
  pongTimeoutMs?: number;
  /** Abort a login that gets no reply (reconnect re-signs with a fresh timestamp). */
  loginTimeoutMs?: number;
}

export type WsStatus = 'idle' | 'connecting' | 'open' | 'closed';

export interface WsPush {
  arg: { channel: string; instId?: string; instType?: string };
  data: any[];
  action?: string;
}

const SUBSCRIBE_CHUNK = 20;
const MAX_BACKOFF_MS = 30_000;
const HANDSHAKE_TIMEOUT_MS = 10_000;
// Consecutive rejected logins before giving up: a bad key or secret must not hammer OKX forever.
const MAX_LOGIN_FAILURES = 3;

const subKey = (s: WsSubscription) => `${s.channel}|${s.instId ?? ''}|${s.instType ?? ''}`;

/** Events: 'message' (WsPush), 'status' (WsStatus), 'reconnected' (after a gap: refetch state via REST), 'okx-error' ({code, msg}), 'socket-error' (Error). */
export class OkxWsConnection extends EventEmitter {
  status: WsStatus = 'idle';
  private ws?: WebSocket;
  private readonly subs = new Map<string, WsSubscription>();
  private ready = false;
  private stopped = false;
  private backoffMs = 1000;
  private idleTimer?: NodeJS.Timeout;
  private pongTimer?: NodeJS.Timeout;
  private reconnectTimer?: NodeJS.Timeout;
  private reconnectPending = false;
  private everReady = false;
  private loginFailures = 0;
  private loginTimer?: NodeJS.Timeout;

  constructor(private readonly options: WsConnectionOptions) {
    super();
  }

  /** Connects lazily: OKX closes connections that never subscribe, so call this with the first subscription. */
  subscribe(subs: WsSubscription[]): void {
    if (this.stopped) throw new Error(`OKX WS ${this.options.name} is closed`);
    const added = subs.filter((s) => !this.subs.has(subKey(s)));
    for (const s of added) this.subs.set(subKey(s), s);
    if (!this.ws && !this.reconnectPending) this.connect();
    else if (this.ready && added.length > 0) this.send('subscribe', added);
  }

  unsubscribe(subs: WsSubscription[]): void {
    const present = subs.filter((s) => this.subs.delete(subKey(s)));
    if (this.ready && present.length > 0) this.send('unsubscribe', present);
  }

  close(): void {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.loginTimer);
    this.clearTimers();
    this.ws?.terminate();
    this.setStatus('closed');
  }

  private setStatus(status: WsStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.emit('status', status);
  }

  private connect(): void {
    this.reconnectPending = false;
    this.setStatus('connecting');
    this.ready = false;
    const ws = new WebSocket(this.options.url, { handshakeTimeout: HANDSHAKE_TIMEOUT_MS });
    this.ws = ws;

    ws.on('open', () => {
      if (this.options.login) {
        ws.send(JSON.stringify({ op: 'login', args: [this.options.login()] }));
        this.loginTimer = setTimeout(() => this.failLogin('login timeout'), this.options.loginTimeoutMs ?? 10_000);
      } else {
        this.onReady();
      }
      this.armIdle();
    });
    ws.on('message', (raw) => this.onMessage(raw.toString()));
    ws.on('error', (err) => this.emit('socket-error', err));
    ws.on('close', () => {
      this.clearTimers();
      clearTimeout(this.loginTimer);
      this.ready = false;
      this.ws = undefined;
      if (this.stopped) return;
      this.setStatus('closed');
      this.reconnectPending = true;
      this.reconnectTimer = setTimeout(() => this.connect(), this.backoffMs);
      this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    });
  }

  private failLogin(reason: string, code = 'login'): void {
    clearTimeout(this.loginTimer);
    this.loginFailures++;
    this.emit('okx-error', { code, msg: reason });
    if (this.loginFailures >= MAX_LOGIN_FAILURES) {
      this.emit('okx-error', { code: 'login-abandoned', msg: `gave up after ${MAX_LOGIN_FAILURES} failed logins` });
      this.close();
      return;
    }
    this.ws?.terminate(); // the close handler reconnects with a fresh signature
  }

  private onReady(): void {
    clearTimeout(this.loginTimer);
    this.loginFailures = 0;
    this.ready = true;
    this.backoffMs = 1000;
    this.setStatus('open');
    this.send('subscribe', [...this.subs.values()]);
    if (this.everReady) this.emit('reconnected');
    this.everReady = true;
  }

  private onMessage(text: string): void {
    this.armIdle();
    if (text === 'pong') return;
    let msg: any;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (msg.event === 'login') {
      if (msg.code === '0') this.onReady();
      else this.failLogin(msg.msg ?? 'login rejected', msg.code);
    } else if (msg.event === 'error') {
      this.emit('okx-error', { code: msg.code, msg: msg.msg });
    } else if (msg.arg && msg.data) {
      this.emit('message', msg as WsPush);
    }
  }

  private send(op: 'subscribe' | 'unsubscribe', subs: WsSubscription[]): void {
    if (subs.length === 0 || this.ws?.readyState !== WebSocket.OPEN) return;
    for (let i = 0; i < subs.length; i += SUBSCRIBE_CHUNK) {
      this.ws.send(JSON.stringify({ op, args: subs.slice(i, i + SUBSCRIBE_CHUNK) }));
    }
  }

  private armIdle(): void {
    const idleMs = this.options.idleMs ?? 25_000;
    this.clearTimers();
    this.idleTimer = setTimeout(() => {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send('ping');
      this.pongTimer = setTimeout(() => this.ws?.terminate(), this.options.pongTimeoutMs ?? 10_000);
    }, idleMs);
  }

  private clearTimers(): void {
    clearTimeout(this.idleTimer);
    clearTimeout(this.pongTimer);
  }
}
