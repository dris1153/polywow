import type { OkxEnv } from '../config';
import type { OrderRef, PlaceOrderParams } from '../okx/okx-trade-api';
import type { Instrument, OrderAck, Position, Raw } from '../okx/okx-types';
import type { ExecutionPort } from './execution-port';

// In-memory exchange for the execution tests, modelled on the responses captured from the OKX demo API
// (attached TP/SL becomes an `oco` algo after the fill; close-position removes it). Not used by production code.

const spec = (instId: string, ctVal: number): Instrument => ({ instId, ctVal, ctValCcy: 'X', ctType: 'linear', instCategory: '1', lotSz: 1, minSz: 1, maxMktSz: null, tickSz: 0.01, settleCcy: 'USDT', state: 'live', listTime: 0, maxLever: 100 });

export class FakeExchange implements ExecutionPort {
  env: OkxEnv = 'demo';
  equity = 10_000;
  availBal = 10_000;
  mode = 'net_mode';
  specMap = new Map([['ETH-USDT-SWAP', spec('ETH-USDT-SWAP', 1)], ['BTC-USDT-SWAP', spec('BTC-USDT-SWAP', 1)], ['SOL-USDT-SWAP', spec('SOL-USDT-SWAP', 1)]]);
  orders = new Map<string, Raw>();
  held: Position[] = [];
  algoList: Raw[] = [];
  history: { instId: string; cTime: number; closePx: number; pnlUsd: number }[] = [];
  placed: PlaceOrderParams[] = [];
  placedAlgos: Raw[] = [];
  amended: Raw[] = [];
  cancelled: string[] = [];
  closed: string[] = [];
  failPlace?: Error;
  failAlgo = false;
  failClose = false;
  netModeSet = false;
  private seq = 0;

  constructor(private readonly clock: () => number = Date.now) {}

  specs = async () => this.specMap;
  account = async () => ({ equity: this.equity, availBal: this.availBal });
  positions = async () => this.held;
  posMode = async () => this.mode;
  setNetMode = async () => void (this.netModeSet = true);
  pendingOrderCount = async () => [...this.orders.values()].filter((o) => o.state === 'live').length;
  setLeverage = async () => undefined;
  algos = async () => this.algoList;
  amendAlgo = async (p: Raw) => {
    this.amended.push(p);
    const a = this.algoList.find((x) => x.algoId === p.algoId);
    if (a) a.slTriggerPx = p.newSlTriggerPx;
  };
  placeAlgo = async (p: Raw) => {
    if (this.failAlgo) throw new Error('algo rejected');
    this.placedAlgos.push(p);
    this.algoList.push({ ...p, algoId: `a${this.seq++}`, state: 'live' });
  };
  order = async (ref: OrderRef) => this.orders.get(ref.clOrdId ?? '') ?? null;
  cancel = async (ref: OrderRef) => {
    this.cancelled.push(ref.clOrdId ?? '');
    const o = this.orders.get(ref.clOrdId ?? '');
    if (o && o.state === 'live') o.state = 'canceled';
  };
  lastClosed = async (instId: string, since: number) => this.history.find((h) => h.instId === instId && h.cTime >= since) ?? null;

  async place(p: PlaceOrderParams): Promise<OrderAck> {
    if (this.failPlace) throw this.failPlace;
    this.placed.push(p);
    const ordId = `o${this.seq++}`;
    this.orders.set(p.clOrdId, { ordId, clOrdId: p.clOrdId, instId: p.instId, state: 'live', accFillSz: '0', avgPx: '', sz: p.sz, side: p.side, attach: p.attachAlgoOrds?.[0] });
    return { clOrdId: p.clOrdId, ordId, sCode: '0', sMsg: '' };
  }

  /** The exchange fills a resting entry: order filled, position opened, attached stop/target becomes an oco algo. */
  fill(clOrdId: string, px: number, sz?: number): void {
    const o = this.orders.get(clOrdId)!;
    const size = sz ?? Number(o.sz);
    o.state = size < Number(o.sz) ? 'partially_filled' : 'filled';
    o.accFillSz = String(size);
    o.avgPx = String(px);
    o.fillTime = String(this.clock());
    const long = o.side === 'buy';
    this.held.push({ instId: o.instId, mgnMode: 'isolated', posSide: 'net', pos: long ? size : -size, avgPx: px, markPx: px, upl: 0, lever: 3, liqPx: null, margin: null, fundingFee: 0, posId: `p${this.seq++}`, cTime: this.clock(), uTime: this.clock(), closeOrderAlgo: [] });
    if (o.attach) this.algoList.push({ instId: o.instId, algoId: `a${this.seq++}`, state: 'live', ordType: 'oco', slTriggerPx: o.attach.slTriggerPx, tpTriggerPx: o.attach.tpTriggerPx });
  }

  mark(instId: string, px: number): void {
    const p = this.held.find((x) => x.instId === instId);
    if (p) p.markPx = px;
  }

  /** The position ends on the exchange (stop or target hit). */
  exit(instId: string, closePx: number, pnlUsd: number): void {
    const p = this.held.find((x) => x.instId === instId)!;
    this.history.unshift({ instId, cTime: p.cTime, closePx, pnlUsd });
    this.held = this.held.filter((x) => x !== p);
    this.algoList = this.algoList.filter((a) => a.instId !== instId);
  }

  async closePosition(instId: string): Promise<void> {
    if (this.failClose) throw new Error('close failed');
    this.closed.push(instId);
    const p = this.held.find((x) => x.instId === instId);
    if (p) this.exit(instId, p.markPx ?? p.avgPx ?? 0, 0);
  }
}
