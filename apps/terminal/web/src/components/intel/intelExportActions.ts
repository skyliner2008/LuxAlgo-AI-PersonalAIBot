import {
  buildIntelExportFilename,
  formatIntelSnapshotCsv,
  formatIntelSnapshotJson,
  upsertEdgeComparison,
  type EdgeComparisonEntry,
} from "../../intelExport";
import type { IntelSummaryData } from "./intelTypes";

export function buildEdgeComparisonEntry(
  id: string,
  label: string,
  fallbackDsl: string,
  activeSymbol: string,
  raw: Record<string, unknown>,
): EdgeComparisonEntry {
  const r = raw as {
    query?: { dsl?: string };
    n?: number;
    successes?: number;
    estimate?: number | null;
    ci95?: [number, number] | null;
    guards?: { lowSample?: boolean; refused?: boolean };
    stability?: { firstHalf?: { estimate?: number | null }; secondHalf?: { estimate?: number | null } };
  };
  return {
    id,
    label,
    dsl: String(r.query?.dsl ?? fallbackDsl),
    symbol: activeSymbol.toUpperCase(),
    n: typeof r.n === "number" ? r.n : 0,
    successes: typeof r.successes === "number" ? r.successes : 0,
    estimate: typeof r.estimate === "number" ? r.estimate : null,
    ci95: Array.isArray(r.ci95) && r.ci95.length === 2 ? [Number(r.ci95[0]), Number(r.ci95[1])] : null,
    firstHalf: typeof r.stability?.firstHalf?.estimate === "number" ? r.stability.firstHalf.estimate : null,
    secondHalf: typeof r.stability?.secondHalf?.estimate === "number" ? r.stability.secondHalf.estimate : null,
    lowSample: Boolean(r.guards?.lowSample),
    refused: Boolean(r.guards?.refused),
    capturedAt: new Date().toISOString(),
  };
}

export function seedEdgeComparisonsFromSnapshot(
  prev: EdgeComparisonEntry[],
  snap: NonNullable<IntelSummaryData["edgeStats"]["snapshot"]>,
): EdgeComparisonEntry[] {
  const nowIso = new Date().toISOString();
  let next = prev;
  for (const e of [...snap.edges].reverse()) {
    next = upsertEdgeComparison(next, {
      id: `snap:${e.id}`,
      label: e.title,
      dsl: e.dsl,
      symbol: snap.resolvedSymbol,
      n: e.n,
      successes: e.rate !== null ? Math.round(e.rate * e.n) : 0,
      estimate: e.rate,
      ci95: e.ci95,
      firstHalf: null,
      secondHalf: null,
      lowSample: e.status.toLowerCase().includes("low"),
      refused: e.status.toLowerCase().includes("refus"),
      capturedAt: nowIso,
    });
  }
  return next;
}

export function downloadIntelSnapshot(
  data: IntelSummaryData,
  activeSymbol: string,
  edgeComparisons: EdgeComparisonEntry[],
  ext: "csv" | "json",
): string {
  const payload = {
    symbol: activeSymbol,
    ...(data.fetchedAt ? { fetchedAt: data.fetchedAt } : {}),
    ...(data.health ? { health: data.health as Record<string, { ok: boolean; error?: string } | undefined> } : {}),
    edgeSnapshot: data.edgeStats.snapshot,
    edgeComparisons,
    whale: {
      resolvedUnderlying: data.whale.resolvedUnderlying,
      topEvents: data.whale.topEvents,
    },
    trackers: data.trackers,
  };
  const body = ext === "csv" ? formatIntelSnapshotCsv(payload) : formatIntelSnapshotJson(payload);
  const mime = ext === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8";
  const filename = buildIntelExportFilename(activeSymbol, ext);
  const blob = new Blob([body], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return filename;
}
