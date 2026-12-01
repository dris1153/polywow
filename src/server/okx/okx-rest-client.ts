import { signRest } from './okx-signer';
import { OkxRateLimiter } from './okx-rate-limiter';
import type { OkxEnvironment } from './okx-environment';

export class OkxApiError extends Error {
  constructor(
    readonly code: string,
    readonly msg: string,
    readonly httpStatus: number,
    /** Full data array: batch endpoints report per-item results. */
    readonly data: { sCode?: string; sMsg?: string }[] = [],
  ) {
    const failed = data.find((d) => d.sCode && d.sCode !== '0');
    super(`OKX error ${failed?.sCode ?? code}: ${failed?.sMsg || msg}`);
    this.sCode = failed?.sCode;
    this.sMsg = failed?.sMsg;
  }
  /** First failing per-item result (order endpoints). */
  readonly sCode?: string;
  readonly sMsg?: string;
}

/** A POST whose outcome is unknown (timeout, network, 5xx, bad body): the order may be live. Reconcile by clOrdId. */
export class OkxAmbiguousError extends Error {
  constructor(path: string, readonly cause: unknown) {
    super(`Outcome unknown for POST ${path}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new Error(`OKX returned no data for ${what}`);
  return row;
}

export type Query = Record<string, string | number | undefined>;

const TIMEOUT_MS = 10_000;
const RETRY_DELAYS_MS = [300, 1000];
const RATE_LIMIT_CODE = '50011';
const CLOCK_SKEW_CODES = new Set(['50102', '50112', '50113']);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class OkxRestClient {
  private offsetMs = 0;
  private disposed = false;

  constructor(
    readonly environment: OkxEnvironment,
    private readonly limiter = new OkxRateLimiter(),
  ) {}

  /** After dispose every request throws, so a stale client can never trade on the wrong environment. */
  dispose(): void {
    this.disposed = true;
  }

  /** Exchange time estimate; signatures are rejected (50102) when skew exceeds 30s. */
  nowMs(): number {
    return Date.now() + this.offsetMs;
  }

  async syncTime(): Promise<number> {
    const row = first(await this.get<{ ts: string }>('/api/v5/public/time'), 'public/time');
    const ts = Number(row.ts);
    if (!Number.isFinite(ts)) throw new Error('OKX returned an invalid server time');
    this.offsetMs = ts - Date.now();
    return this.offsetMs;
  }

  /** Only idempotent GETs are retried: network, HTTP 5xx, rate limit; one time resync on clock-skew errors. */
  async get<T>(path: string, query?: Query, auth = false): Promise<T[]> {
    let resynced = false;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.request<T>('GET', path, { query, auth });
      } catch (err) {
        if (err instanceof OkxApiError && CLOCK_SKEW_CODES.has(err.code) && !resynced && path !== '/api/v5/public/time') {
          resynced = true;
          await this.syncTime();
          continue;
        }
        const retryable = !(err instanceof OkxApiError) || err.httpStatus >= 500 || err.code === RATE_LIMIT_CODE;
        const delay = RETRY_DELAYS_MS[attempt];
        if (this.disposed || !retryable || delay === undefined) throw err;
        await sleep(delay);
      }
    }
  }

  /**
   * Never retried: a lost response must be reconciled by clOrdId, not blindly re-sent.
   * `expiresInMs` sets the OKX expTime header after rate-limit waiting, so a queued order cannot fill late.
   */
  post<T>(path: string, body: object, options: { expiresInMs?: number } = {}): Promise<T[]> {
    return this.request<T>('POST', path, { body, auth: true, expiresInMs: options.expiresInMs });
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    options: { query?: Query; body?: object; auth?: boolean; expiresInMs?: number },
  ): Promise<T[]> {
    const { query, body, auth = false, expiresInMs } = options;
    const queryString = new URLSearchParams(
      Object.entries(query ?? {}).filter((e): e is [string, string | number] => e[1] !== undefined).map(([k, v]) => [k, String(v)]),
    ).toString();
    const requestPath = queryString ? `${path}?${queryString}` : path;
    const bodyString = body ? JSON.stringify(body) : '';

    await this.limiter.acquire(path);
    if (this.disposed) throw new Error('OKX client disposed (environment switched or shut down)');

    // Timestamp is taken after any rate-limit wait so the signature window starts when the request is actually sent.
    const headers: Record<string, string> = { 'content-type': 'application/json', ...this.environment.extraHeaders };
    if (expiresInMs !== undefined) headers.expTime = String(this.nowMs() + expiresInMs);
    if (auth) {
      const { apiKey, apiSecret, passphrase } = this.environment.credentials;
      const timestamp = new Date(this.nowMs()).toISOString();
      headers['OK-ACCESS-KEY'] = apiKey;
      headers['OK-ACCESS-SIGN'] = signRest(apiSecret, timestamp, method, requestPath, bodyString);
      headers['OK-ACCESS-TIMESTAMP'] = timestamp;
      headers['OK-ACCESS-PASSPHRASE'] = passphrase;
    }

    let status: number;
    let text: string;
    try {
      const res = await fetch(`${this.environment.restHost}${requestPath}`, {
        method,
        headers,
        body: method === 'POST' ? bodyString : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = res.status;
      text = await res.text();
    } catch (cause) {
      if (method === 'POST') throw new OkxAmbiguousError(path, cause);
      throw cause;
    }

    let json: { code?: string; msg?: string; data?: T[] };
    try {
      json = JSON.parse(text);
    } catch {
      const detail = `OKX HTTP ${status} with non-JSON body for ${path}: ${text.slice(0, 100)}`;
      throw method === 'POST' ? new OkxAmbiguousError(path, new Error(detail)) : new Error(detail);
    }
    if (json.code !== '0') {
      if (method === 'POST' && status >= 500) throw new OkxAmbiguousError(path, new Error(`HTTP ${status} code ${json.code}`));
      throw new OkxApiError(json.code ?? String(status), json.msg ?? '', status, (json.data ?? []) as { sCode?: string; sMsg?: string }[]);
    }
    return json.data ?? [];
  }
}
