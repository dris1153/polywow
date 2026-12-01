import { describe, expect, it } from 'vitest';
import { buildPath } from './candle-fixtures';
import { classifyRegimeAt } from './market-regime';
import { buildSeries } from './pair-series';
import { strategyConfig as cfg } from './strategy-config';

const H4 = 4 * 3_600_000;
const regimeOf = (segments: Parameters<typeof buildPath>[2]) => {
  const candles = buildPath(0, 1000, segments, 7, H4);
  return classifyRegimeAt(buildSeries(candles), candles.length - 1, cfg.regime).regime;
};

describe('classifyRegimeAt', () => {
  it('bull in a steady 4H uptrend', () => {
    expect(regimeOf([{ bars: 300, drift: 0.002, noise: 0.01 }])).toBe('bull');
  });

  it('bear in a steady 4H downtrend', () => {
    expect(regimeOf([{ bars: 300, drift: -0.002, noise: 0.01 }])).toBe('bear');
  });

  it('chop when a long uptrend has just rolled over', () => {
    expect(regimeOf([{ bars: 250, drift: 0.002, noise: 0.01 }, { bars: 24, drift: -0.003, noise: 0.004 }])).toBe('chop');
  });

  it('shock when volatility jumps into the top percentile', () => {
    expect(regimeOf([{ bars: 280, drift: 0.002, noise: 0.004 }, { bars: 4, drift: 0.0, noise: 0.15 }])).toBe('shock');
  });

  it('unknown without enough history for EMA200', () => {
    expect(regimeOf([{ bars: 100, drift: 0.002 }])).toBe('unknown');
  });

  it('explains the verdict in plain language', () => {
    const candles = buildPath(0, 1000, [{ bars: 300, drift: 0.002, noise: 0.01 }], 7, H4);
    const { facts } = classifyRegimeAt(buildSeries(candles), candles.length - 1, cfg.regime);
    expect(facts[0]).toMatch(/uptrend/);
  });
});
