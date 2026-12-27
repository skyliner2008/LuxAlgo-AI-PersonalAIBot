import type { TradingViewQuoteView } from "../../types";
import type { WhaleNetFlowRow } from "../../whaleNetFlow";

export interface SourceHealth {
  ok: boolean;
  error?: string;
}

export interface IntelSummaryData {
  symbol: string;
  fetchedAt?: string;
  health?: {
    edgeStats?: SourceHealth;
    whale?: SourceHealth;
    trackers?: SourceHealth;
    tradingviewTa?: SourceHealth;
  };
  tradingviewTa?: TradingViewQuoteView | null;
  edgeStats: {
    status: { ready: boolean; error: string | null; presetCount: number; symbols: string[] };
    snapshot: {
      requestedSymbol: string;
      resolvedSymbol: string;
      edges: Array<{
        id: string;
        title: string;
        dsl: string;
        n: number;
        rate: number | null;
        ci95: [number, number] | null;
        status: string;
      }>;
      error?: string;
    };
    presets: Array<{ id: string; title: string; category: string; summary: string; outcome: string; where?: string }>;
  };
  whale: {
    requestedSymbol: string;
    resolvedUnderlying: string;
    topEvents: Array<{
      id: string;
      ts: number;
      underlying: string;
      contract: string;
      kind: string;
      side: string;
      premium: number;
      size: number;
      right?: string;
      strike?: number;
      expiry?: string;
      reasons?: string[];
      score: { total: number; reasons?: string[] };
    }>;
    gex: {
      spot: number;
      totalGex: number;
      zeroGamma: { level: number; method: string } | number | null;
    } | null;
    heatmap: {
      spot: number;
      totalGex: number;
      expiries: string[];
      strikes: number[];
      cells: number[][];
      strikeTotals: number[];
      spotRowIndex: number | null;
    } | null;
    maxPain: { expiries?: Array<{ maxPainStrike: number; expiry: string }> } | null;
    netFlow: WhaleNetFlowRow[];
    status: { underlyings: string[]; ticksStored?: number; eventsStored?: number };
  };
  trackers: {
    requestedSymbol: string;
    congress: Array<{
      id: string;
      chamber: string;
      filedAt: string;
      transactedAt: string;
      ticker: string | null;
      side: string;
      member: { name: string; party: string | null; state: string | null };
      amountRange: { text: string };
      assetDescription: string;
      provenance: { sourceUrl: string };
    }>;
    insiders: Array<{
      id: string;
      ticker: string | null;
      issuerName: string;
      filedAt: string;
      code: string | null;
      shares: number | null;
      pricePerShare: number | null;
      insider: { name: string; title: string | null };
      provenance: { sourceUrl: string };
    }>;
    contracts: Array<{
      id: string;
      agency: string;
      actionDate: string;
      amountUsd: number | null;
      description: string | null;
      recipient: { name: string; tickers: string[] };
      provenance: { sourceUrl: string };
    }>;
    fed: Array<{
      id: string;
      type: string;
      date: string;
      title: string;
      speaker: string | null;
      url: string;
    }>;
  };
}

export function formatQuotePrice(price: number): string {
  if (!Number.isFinite(price)) return "—";
  const dec = price > 0 && price < 10 ? 5 : 2;
  return price.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
