import type { AppConfig } from '../config';
import { buildOkxEnvironment } from './okx-environment';
import { OkxMarketApi } from './okx-market-api';
import { OkxRestClient } from './okx-rest-client';

/** Real-market public endpoints: the demo environment lists only a subset of instruments. Placeholder keys are never sent. */
export async function createPublicMarketApi(config: Pick<AppConfig, 'okxRestHost'>, env: 'demo' | 'live' = 'live'): Promise<OkxMarketApi> {
  const placeholder = { apiKey: 'unused', apiSecret: 'unused', passphrase: 'unused' };
  const rest = new OkxRestClient(buildOkxEnvironment({ okxRestHost: config.okxRestHost, okxCredentials: { demo: placeholder, live: placeholder } }, env));
  await rest.syncTime();
  return new OkxMarketApi(rest);
}
