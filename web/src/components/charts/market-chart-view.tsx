"use client";

import { PriceChart, type ChartMarker } from "@/components/charts/price-chart";
import { Empty, Panel } from "@/components/ui/layout";
import type { Rule } from "@/lib/rules";
import type { Candle } from "@/lib/types";

interface MarketChartViewProps {
  candles: Candle[];
  markers: ChartMarker[];
  symbol: string;
  exchange?: string;
  /** The rules the chart menu offers: the live ones (ADR-086). */
  rules: readonly Rule[];
}

/**
 * The stock page's chart panel: the QuantsPulse chart alone (ADR-082), with no links out to other charting sites.
 * Clean candles first; a rule's signals show once the member chooses one.
 */
export function MarketChartView({ candles, markers, symbol, exchange = "NSE", rules }: MarketChartViewProps) {
  return (
    <Panel title="QuantsPulse chart" meta={`${symbol} · ${exchange} daily`}>
      {candles.length ? (
        <PriceChart candles={candles} markers={markers} symbol={symbol} exchange={exchange} rules={rules} />
      ) : (
        <Empty title="No price history yet." />
      )}
    </Panel>
  );
}
