import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config';

const base = {
  DASHBOARD_PASSWORD: 'password12345',
  SESSION_SECRET: 'x'.repeat(32),
  OKX_DEMO_API_KEY: 'k',
  OKX_DEMO_API_SECRET: 's',
  OKX_DEMO_PASSPHRASE: 'p',
};

describe('loadConfig', () => {
  it('applies defaults for a minimal valid demo env', () => {
    const cfg = loadConfig(base);
    expect(cfg).toMatchObject({ okxEnv: 'demo', port: 3150, dataDir: './data', okxRestHost: 'https://openapi.okx.com' });
    expect(cfg.okxCredentials.live).toBeNull();
    expect(cfg.okxCredentials.demo).toEqual({ apiKey: 'k', apiSecret: 's', passphrase: 'p' });
  });

  it('reports every problem at once', () => {
    try {
      loadConfig({ OKX_ENV: 'paper', PORT: 'abc' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      const text = (err as ConfigError).problems.join('\n');
      expect(text).toMatch(/OKX_ENV/);
      expect(text).toMatch(/DASHBOARD_PASSWORD/);
      expect(text).toMatch(/SESSION_SECRET/);
      expect(text).toMatch(/PORT/);
    }
  });

  it('requires credentials for the selected env only', () => {
    expect(() => loadConfig({ ...base, OKX_ENV: 'live' })).toThrow(/OKX_LIVE_API_KEY/);
    expect(() => loadConfig(base)).not.toThrow();
  });

  it('only allows https okx.com REST hosts and defaults trustProxy to false', () => {
    expect(loadConfig({ ...base, OKX_REST_HOST: 'https://eea.okx.com' }).okxRestHost).toBe('https://eea.okx.com');
    expect(loadConfig(base).trustProxy).toBe(false);
    for (const host of ['http://openapi.okx.com', 'https://okx.com.evil.io', 'https://notokx.com', 'not a url']) {
      expect(() => loadConfig({ ...base, OKX_REST_HOST: host })).toThrow(/OKX_REST_HOST/);
    }
  });

  it('rejects a session secret equal to the dashboard password', () => {
    const same = 'z'.repeat(32);
    expect(() => loadConfig({ ...base, DASHBOARD_PASSWORD: same, SESSION_SECRET: same })).toThrow(/differ/);
  });

  it('rejects short secrets', () => {
    expect(() => loadConfig({ ...base, SESSION_SECRET: 'short' })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ ...base, DASHBOARD_PASSWORD: '123' })).toThrow(/DASHBOARD_PASSWORD/);
  });
});
