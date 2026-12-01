import { AreaSeries, ColorType, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef } from 'react';

export function EquityChart({ points }: { points: { ts: number; equity: number }[] }) {
  const host = useRef<HTMLDivElement>(null);
  const series = useRef<{ chart: IChartApi; area: ISeriesApi<'Area'> } | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const chart = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8393a7' },
      grid: { vertLines: { visible: false }, horzLines: { color: '#17212c' } },
      rightPriceScale: { borderColor: '#232f3e' },
      timeScale: { borderColor: '#232f3e', timeVisible: true },
    });
    series.current = { chart, area: chart.addSeries(AreaSeries, { lineColor: '#2dd4bf', topColor: '#2dd4bf55', bottomColor: '#2dd4bf05', lineWidth: 2 }) };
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
