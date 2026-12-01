import { BacktestReportStore, configHash, isLiveAllowed } from '../backtest/backtest-gate';
import { defaultCostModel } from '../backtest/fill-simulator';
import { sendJson, type ApiRoute } from '../http-server';
import { strategyConfig } from '../strategy/strategy-config';

const intParam = (v: string | null) => (v !== null && /^\d+$/.test(v) ? Number(v) : undefined);

export function backtestRoutes(store: BacktestReportStore): ApiRoute[] {
  const query = (url: string | undefined) => new URL(url ?? '/', 'http://localhost').searchParams;
  return [
    { method: 'GET', path: '/api/backtests', handler: (req, res) => sendJson(res, 200, store.list(Math.min(intParam(query(req.url).get('limit')) ?? 20, 100))) },
    {
      method: 'GET',
      path: '/api/backtest',
      handler: (req, res) => {
        const id = intParam(query(req.url).get('id'));
        const report = id === undefined ? null : store.get(id);
        if (!report) return sendJson(res, 404, { error: 'Report not found' });
        sendJson(res, 200, { id, report });
      },
    },
    {
      // Whether live trading is currently permitted for the running strategy config; the engine enforces the same check.
      method: 'GET',
      path: '/api/gate',
      handler: (_req, res) => {
        const hash = configHash(strategyConfig, defaultCostModel);
        sendJson(res, 200, { configHash: hash, latest: store.latest(), ...isLiveAllowed(store, hash) });
      },
    },
  ];
}
