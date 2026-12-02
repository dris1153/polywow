import { AreaSeries, ColorType, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef } from 'react';
import { chartTheme, withAlpha } from '../lib/chart-theme';

export function EquityChart({ points }: { points: { ts: number; equity: number }[] }) {
  const host = useRef<HTMLDivElement>(null);
  const series = useRef<{ chart: IChartApi; area: ISeriesApi<'Area'> } | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const th = chartTheme();
    const chart = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: th.text, fontFamily: 'Geist Mono Variable, ui-monospace, monospace', fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: th.grid } },
      rightPriceScale: { borderColor: th.border },
      timeScale: { borderColor: th.border, timeVisible: true },
    });
    series.current = { chart, area: chart.addSeries(AreaSeries, { lineColor: th.accent, topColor: withAlpha(th.accent, 0.3), bottomColor: withAlpha(th.accent, 0.02), lineWidth: 2 }) };
    return () => {
      chart.remove();
      series.current = null;
    };
  }, []);

  useEffect(() => {
    series.current?.area.setData(points.map((p) => ({ time: (p.ts / 1000) as UTCTimestamp, value: p.equity })));
    series.current?.chart.timeScale().fitContent();
  }, [points]);

  return <div ref={host} className="h-64 w-full" />;
}
