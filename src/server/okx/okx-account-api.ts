import type { OkxRestClient } from './okx-rest-client';
import { first } from './okx-rest-client';
import { optNum, parsePosition, reqNum, type AccountBalance, type AccountConfig, type Position, type Raw } from './okx-types';

export interface SetLeverageParams {
  instId: string;
  lever: number;
  mgnMode: 'isolated' | 'cross';
  /** Only for isolated margin in long_short_mode. */
  posSide?: 'long' | 'short';
}

export class OkxAccountApi {
  constructor(private readonly rest: OkxRestClient) {}

  async config(): Promise<AccountConfig> {
    const r = first(await this.rest.get<Raw>('/api/v5/account/config', undefined, true), 'account/config');
    return { acctLv: r.acctLv, posMode: r.posMode, uid: r.uid };
  }

  /** Requires no open positions or pending orders. */
  async setPositionMode(posMode: 'net_mode' | 'long_short_mode'): Promise<void> {
    await this.rest.post('/api/v5/account/set-position-mode', { posMode });
  }

  async balance(ccy?: string): Promise<AccountBalance> {
    const r = first(await this.rest.get<Raw>('/api/v5/account/balance', { ccy }, true), 'account/balance');
    return {
      totalEq: reqNum(r.totalEq, 'totalEq'),
      details: (r.details as Raw[]).map((d) => ({
        ccy: d.ccy,
        eq: optNum(d.eq),
        availBal: optNum(d.availBal),
        availEq: optNum(d.availEq),
        upl: optNum(d.upl),
      })),
    };
  }

  async positions(instType = 'SWAP', instId?: string): Promise<Position[]> {
    return (await this.rest.get<Raw>('/api/v5/account/positions', { instType, instId }, true)).map(parsePosition);
  }

  /** Closed positions, newest first (realized PnL includes fees and funding). */
  positionsHistory(instId: string, instType = 'SWAP'): Promise<Raw[]> {
    return this.rest.get<Raw>('/api/v5/account/positions-history', { instType, instId }, true);
  }

  async setLeverage(params: SetLeverageParams): Promise<void> {
    if (!Number.isInteger(params.lever) || params.lever < 1) throw new Error(`Invalid leverage: ${params.lever}`);
    await this.rest.post('/api/v5/account/set-leverage', { ...params, lever: String(params.lever) });
  }
}
