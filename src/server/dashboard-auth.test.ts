import { describe, expect, it } from 'vitest';
import { LoginRateLimiter, checkPassword, createSessionToken, verifySessionToken } from './dashboard-auth';

const secret = 's'.repeat(32);

describe('session token', () => {
  it('verifies a fresh token', () => {
    expect(verifySessionToken(createSessionToken(secret), secret)).toBe(true);
  });

  it('rejects tampered payload, wrong secret, expiry and junk', () => {
    const now = 1_000_000;
    const token = createSessionToken(secret, now);
    const [payload, sig] = token.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ exp: now + 10 ** 12 })).toString('base64url');

    expect(verifySessionToken(`${forged}.${sig}`, secret, now)).toBe(false);
    expect(verifySessionToken(token, 'other'.repeat(8), now)).toBe(false);
    expect(verifySessionToken(token, secret, now + 8 * 24 * 3600 * 1000)).toBe(false);
    expect(verifySessionToken(`${payload}.${sig}.extra`, secret, now)).toBe(false);
    expect(verifySessionToken(undefined, secret)).toBe(false);
    expect(verifySessionToken('garbage', secret)).toBe(false);
  });
});

describe('checkPassword', () => {
  it('matches only the exact password', () => {
    expect(checkPassword('correct horse', 'correct horse')).toBe(true);
    expect(checkPassword('correct hors', 'correct horse')).toBe(false);
    expect(checkPassword('', 'correct horse')).toBe(false);
  });
});

describe('LoginRateLimiter', () => {
  it('blocks after max attempts and resets after the window', () => {
    const limiter = new LoginRateLimiter(3, 1000);
    expect([1, 2, 3, 4].map(() => limiter.allow('ip', 0))).toEqual([true, true, true, false]);
    expect(limiter.allow('other', 0)).toBe(true);
    expect(limiter.allow('ip', 1000)).toBe(true);
  });
});
