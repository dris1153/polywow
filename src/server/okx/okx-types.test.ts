import { describe, expect, it } from 'vitest';
import { optNum, parseAll, parseCandleRow, parseInstrument, parsePosition, parseTicker, reqNum } from './okx-types';

describe('number parsing', () => {
  it('treats empty and missing values as null instead of 0', () => {
    expect(optNum('')).toBeNull();
    expect(optNum(undefined)).toBeNull();
    expect(optNum('abc')).toBeNull();
    expect(optNum('0')).toBe(0);
    expect(optNum('12.5')).toBe(12.5);
  });

  it('reqNum fails loudly', () => {
    expect(() => reqNum('', 'liqPx')).toThrow(/liqPx/);
    expect(reqNum('3', 'x')).toBe(3);
  });

  it('keeps a missing liquidation price null on positions', () => {
    const pos = parsePosition({ instId: 'X', pos: '-2', avgPx: '', liqPx: '', markPx: '10', upl: '', lever: '3', margin: '', cTime: '1', uTime: '2' });
    expect(pos).toMatchObject({ pos: -2, avgPx: null, liqPx: null, upl: null, markPx: 10, lever: 3 });
  });

  it('rejects candles, instruments and tickers with missing mandatory numbers', () => {
    expect(() => parseCandleRow(['1', '1', '2', '0.5', '', '1', '1', '1', '1'])).toThrow(/candle.close/);
    expect(() => parseInstrument({ instId: 'X', ctVal: '', lotSz: '1', minSz: '1', tickSz: '1' })).toThrow(/ctVal/);
    expect(parseTicker({ instId: 'X', last: '5', bidPx: '', askPx: '', vol24h: '1', ts: '1' })).toMatchObject({ bidPx: null, askPx: null });
  });

  it('parseAll skips unparsable rows instead of failing the whole list', () => {
    const rows = [
      { instId: 'A', ctVal: '1', lotSz: '1', minSz: '1', tickSz: '1', lever: '10', listTime: '1' },
      { instId: 'PREMARKET', ctVal: '', lotSz: '', minSz: '', tickSz: '' },
    ];
    expect(parseAll(rows, parseInstrument).map((i) => i.instId)).toEqual(['A']);
  });
});
