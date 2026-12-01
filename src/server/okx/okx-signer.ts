import { createHmac } from 'node:crypto';

const hmacBase64 = (secret: string, message: string) => createHmac('sha256', secret).update(message).digest('base64');

/** REST: timestamp is ISO-8601 UTC with milliseconds; requestPath includes the query string. */
export function signRest(secret: string, timestamp: string, method: 'GET' | 'POST', requestPath: string, body = ''): string {
  return hmacBase64(secret, `${timestamp}${method}${requestPath}${body}`);
}

/** WebSocket login: timestamp is Unix SECONDS, unlike REST. */
export function signWsLogin(secret: string, timestampSeconds: string): string {
  return hmacBase64(secret, `${timestampSeconds}GET/users/self/verify`);
}
