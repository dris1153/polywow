import { CandlestickSeries, ColorType, HistogramSeries, LineSeries, createChart, createSeriesMarkers, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type IPriceLine, type LineData, type Time, type UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef } from 'react';
import { ema, rsi } from '../../server/strategy/indicators';
import type { Candle } from '../../server/okx/okx-types';
import { chartTheme, withAlpha } from '../lib/chart-theme';
import type { SignalMarker } from '../lib/markers';

export interface PriceLineSpec {
  price: number;
  title: string;
  color: string;
}

const t = (ms: number) => (ms / 1000) as UTCTimestamp;
const finite = (times: number[], values: number[]): LineData[] => values.flatMap((v, i) => (Number.isFinite(v) ? [{ time: t(times[i]!), value: v }] : []));

interface Handles {
  chart: IChartApi;
  candles: ISeriesApi<'Candlestick'>;
  volume: ISeriesApi<'Histogram'>;
  ema20: ISeriesApi<'Line'>;
  ema50: ISeriesApi<'Line'>;
  rsi: ISeriesApi<'Line'>;
  markers: ISeriesMarkersPluginApi<Time>;
  lines: IPriceLine[];
  firstTs: number;
  count: number;
}

/** Candles with EMA20/50 and volume in the main pane, RSI(14) in a second pane, signal markers and entry/stop/target lines. */
export function PairChart({ candles, markers, lines, focusTs, height = 440 }: { candles: Candle[]; markers: SignalMarker[]; lines: PriceLineSpec[]; /** Open time of a candle to highlight (the signal candle of the cycle being inspected). */ focusTs?: number; height?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const h = useRef<Handles | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const th = chartTheme();
    const chart = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: th.text, fontFamily: 'Geist Mono Variable, ui-monospace, monospace', fontSize: 11, panes: { separatorColor: th.border } },
      grid: { vertLines: { color: th.grid }, horzLines: { color: th.grid } },
      rightPriceScale: { borderColor: th.border },
      timeScale: { borderColor: th.border, timeVisible: true },
    });
    const candleSeries = chart.addSeries(CandlestickSeries, { upColor: th.up, downColor: th.down, borderVisible: false, wickUpColor: th.up, wickDownColor: th.down });
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    const line = (color: string, pane = 0) => chart.addSeries(LineSeries, { color, lineWidth: 1, lastValueVisible: false, priceLineVisible: false }, pane);
    const rsiSeries = line(th.rsi, 1);
    rsiSeries.createPriceLine({ price: 70, color: th.mute, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
    rsiSeries.createPriceLine({ price: 30, color: th.mute, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
    h.current = { chart, candles: candleSeries, volume, ema20: line(th.ema20), ema50: line(th.ema50), rsi: rsiSeries, markers: createSeriesMarkers(candleSeries, []), lines: [], firstTs: 0, count: 0 };
    chart.panes()[1]?.setHeight(110);
    return () => {
      chart.remove();
      h.current = null;
    };
  }, []);

  useEffect(() => {
    const s = h.current;
    if (!s || candles.length === 0) return;
    const times = candles.map((c) => c.ts);
    const closes = candles.map((c) => c.close);
    const data = {
      candle: candles.map((c) => ({ time: t(c.ts), open: c.open, high: c.high, low: c.low, close: c.close })),
      volume: candles.map((c) => ({ time: t(c.ts), value: c.volQuote, color: withAlpha(c.close >= c.open ? chartTheme().up : chartTheme().down, 0.25) })),
      ema20: finite(times, ema(closes, 20)),
      ema50: finite(times, ema(closes, 50)),
      rsi: finite(times, rsi(closes, 14)),
    };
    const sameWindow = s.firstTs === candles[0]!.ts && candles.length - s.count <= 1 && candles.length >= s.count && s.count > 0;
    if (sameWindow) {
      // Only the last bar moved (or one more closed): patch it instead of redrawing 300 bars.
      s.candles.update(data.candle.at(-1)!);
      s.volume.update(data.volume.at(-1)!);
      for (const [series, points] of [[s.ema20, data.ema20], [s.ema50, data.ema50], [s.rsi, data.rsi]] as const) if (points.length) series.update(points.at(-1)!);
    } else {
      s.candles.setData(data.candle);
      s.volume.setData(data.volume);
      s.ema20.setData(data.ema20);
      s.ema50.setData(data.ema50);
      s.rsi.setData(data.rsi);
      s.chart.timeScale().fitContent();
    }
    s.firstTs = candles[0]!.ts;
    s.count = candles.length;
  }, [candles]);

  useEffect(() => {
    const own = markers.map((m) => ({ time: t(m.candleTs), position: m.direction === 'long' ? ('belowBar' as const) : ('aboveBar' as const), shape: m.direction === 'long' ? ('arrowUp' as const) : ('arrowDown' as const), color: m.color, text: '' }));
    const focus = focusTs === undefined || candles.every((c) => c.ts !== focusTs) ? [] : [{ time: t(focusTs), position: 'inBar' as const, shape: 'circle' as const, color: chartTheme().accent, text: 'cycle' }];
    h.current?.markers.setMarkers([...own, ...focus].sort((a, b) => Number(a.time) - Number(b.time)));
  }, [markers, candles, focusTs]);

  useEffect(() => {
    const s = h.current;
    if (!s) return;
    s.lines.forEach((l) => s.candles.removePriceLine(l));
    s.lines = lines.map((l) => s.candles.createPriceLine({ price: l.price, color: l.color, lineWidth: 1, lineStyle: 0, axisLabelVisible: true, title: l.title }));
  }, [lines]);

  return <div ref={host} style={{ height }} className="w-full" />;
}
