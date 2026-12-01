import { describe, expect, it } from 'vitest';
import { buildOkxEnvironment } from './okx-environment';

const creds = { apiKey: 'k', apiSecret: 's', passphrase: 'p' };
const config = { okxRestHost: 'https://openapi.okx.com', okxCredentials: { demo: creds, live: { ...creds, apiKey: 'live-k' } } };

describe('buildOkxEnvironment', () => {
  it('demo adds the simulated-trading header and uses the demo WS host', () => {
    const env = buildOkxEnvironment(config, 'demo');
    expect(env.extraHeaders).toEqual({ 'x-simulated-trading': '1' });
    expect(env.wsHosts).toEqual({
      public: 'wss://wspap.okx.com/ws/v5/public',
      private: 'wss://wspap.okx.com/ws/v5/private',
      business: 'wss://wspap.okx.com/ws/v5/business',
    });
    expect(env.credentials.apiKey).toBe('k');
  });

  it('live has no extra header, the live WS host and the live key', () => {
    const env = buildOkxEnvironment(config, 'live');
    expect(env.extraHeaders).toEqual({});
    expect(env.wsHosts.private).toBe('wss://ws.okx.com/ws/v5/private');
    expect(env.credentials.apiKey).toBe('live-k');
  });

  it('derives regional live WS hosts and trims a trailing slash', () => {
    const eea = buildOkxEnvironment({ ...config, okxRestHost: 'https://eea.okx.com/' }, 'live');
    expect(eea.wsHosts.public).toBe('wss://wseea.okx.com/ws/v5/public');
    expect(eea.restHost).toBe('https://eea.okx.com');
  });

  it('maps the bare okx.com host to the plain live WS host', () => {
    expect(buildOkxEnvironment({ ...config, okxRestHost: 'https://okx.com' }, 'live').wsHosts.public).toBe('wss://ws.okx.com/ws/v5/public');
    expect(buildOkxEnvironment({ ...config, okxRestHost: 'https://www.okx.com' }, 'live').wsHosts.public).toBe('wss://ws.okx.com/ws/v5/public');
  });

  it('refuses an environment without credentials', () => {
    expect(() => buildOkxEnvironment({ ...config, okxCredentials: { demo: creds, live: null } }, 'live')).toThrow(/Missing OKX credentials/);
  });
});
