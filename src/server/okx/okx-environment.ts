import type { AppConfig, OkxCredentials, OkxEnv } from '../config';

export interface OkxWsHosts {
  public: string;
  private: string;
  business: string;
}

/** The only place where demo and live differ: header, WS host and key set. */
export interface OkxEnvironment {
  env: OkxEnv;
  restHost: string;
  wsHosts: OkxWsHosts;
  credentials: OkxCredentials;
  extraHeaders: Record<string, string>;
}

// Regional accounts use ws<region>.okx.com; the plain host is ws.okx.com. Demo has a single documented host.
function liveWsHost(restHost: string): string {
  const sub = new URL(restHost).hostname.replace(/\.?okx\.com$/, '');
  return !sub || sub === 'openapi' || sub === 'www' ? 'ws.okx.com' : `ws${sub}.okx.com`;
}

export function buildOkxEnvironment(config: Pick<AppConfig, 'okxRestHost' | 'okxCredentials'>, env: OkxEnv): OkxEnvironment {
  const credentials = config.okxCredentials[env];
  if (!credentials) throw new Error(`Missing OKX credentials for ${env}`);

  const host = env === 'demo' ? 'wspap.okx.com' : liveWsHost(config.okxRestHost);
  const ws = (kind: keyof OkxWsHosts) => `wss://${host}/ws/v5/${kind}`;

  return {
    env,
    restHost: config.okxRestHost.replace(/\/$/, ''),
    wsHosts: { public: ws('public'), private: ws('private'), business: ws('business') },
    credentials,
    extraHeaders: env === 'demo' ? { 'x-simulated-trading': '1' } : {},
  };
}
