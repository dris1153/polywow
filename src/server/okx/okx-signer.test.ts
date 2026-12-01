import { describe, expect, it } from 'vitest';
import { signRest, signWsLogin } from './okx-signer';

// Expected values computed independently with: printf '<prehash>' | openssl dgst -sha256 -hmac secretkey123 -binary | base64
const secret = 'secretkey123';
const ts = '2020-12-08T09:08:57.715Z';

describe('okx signer', () => {
  it('signs a GET with the query string inside the request path', () => {
    expect(signRest(secret, ts, 'GET', '/api/v5/account/balance?ccy=BTC')).toBe('HKFRuUiXZl+3AQwLNsVho1HtrlAbAw2OULwjLm4o9GU=');
  });

  it('signs a POST including the raw JSON body', () => {
    const body = '{"instId":"BTC-USDT-SWAP","sz":"1"}';
    expect(signRest(secret, ts, 'POST', '/api/v5/trade/order', body)).toBe('B/ySeSc6sgqQSa1GnxRgZWKiwnGZDhygCMmIYY3sIKE=');
  });

  it('signs the WS login with a Unix-seconds timestamp', () => {
    expect(signWsLogin(secret, '1704876947')).toBe('OeY8Bm/ZY7yzL9grJ/WOMSgiTHFwVbvqikI6Y7ZR/Q0=');
  });
});
