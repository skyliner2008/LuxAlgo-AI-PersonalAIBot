export interface EdgeComparisonEntry {
  id: string;
  label: string;
  dsl: string;
  symbol: string;
  n: number;
  successes: number;
  estimate: number | null;
  ci95: [number, number] | null;
  firstHalf: number | null;
  secondHalf: number | null;
  lowSample: boolean;
  refused: boolean;
  capturedAt: string;
}

export interface IntelExportInput {
  symbol: string;
  fetchedAt?: string;
  health?: Record<string, { ok: boolean; error?: string } | undefined>;
  edgeSnapshot?: {
    resolvedSymbol: string;
    edges: ReadonlyArray<{
      id: string;
      title: string;
      dsl: string;
      n: number;
      rate: number | null;
      ci95: [number, number] | null;
      status: string;
    }>;
  };
  edgeComparisons?: ReadonlyArray<EdgeComparisonEntry>;
  whale?: {
    resolvedUnderlying: string;
    topEvents: ReadonlyArray<{
      id: string;
      underlying: string;
      contract: string;
      kind: string;
      side: string;
      premium: number;
      size: number;
      score: { total: number };
    }>;
  };
  trackers?: {
    congress: ReadonlyArray<{
      filedAt: string;
      ticker: string | null;
      side: string;
      member: { name: string };
      amountRange: { text: string };
    }>;
    insiders: ReadonlyArray<{
      filedAt: string;
      ticker: string | null;
      code: string | null;
      shares: number | null;
      insider: { name: string };
    }>;
    contracts: ReadonlyArray<{
      actionDate: string;
      agency: string;
      amountUsd: number | null;
      recipient: { name: string; tickers: string[] };
    }>;
    fed: ReadonlyArray<{
      date: string;
      type: string;
      title: string;
      speaker: string | null;
    }>;
  };
}

export const MAX_EDGE_COMPARISONS = 6;

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(raw);
  const guarded = needsFormulaGuard ? `'${raw}` : raw;
  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export function upsertEdgeComparison(
  list: readonly EdgeComparisonEntry[],
  entry: EdgeComparisonEntry,
  max = MAX_EDGE_COMPARISONS,
): EdgeComparisonEntry[] {
  const keyId = entry.id.trim().toLowerCase();
  const keySym = entry.symbol.trim().toUpperCase();
  const without = list.filter(
    (item) => !(item.id.trim().toLowerCase() === keyId && item.symbol.trim().toUpperCase() === keySym),
  );
  return [entry, ...without].slice(0, Math.max(1, max));
}

export function removeEdgeComparison(
  list: readonly EdgeComparisonEntry[],
  id: string,
  symbol: string,
): EdgeComparisonEntry[] {
  const keyId = id.trim().toLowerCase();
  const keySym = symbol.trim().toUpperCase();
  return list.filter(
    (item) => !(item.id.trim().toLowerCase() === keyId && item.symbol.trim().toUpperCase() === keySym),
  );
}

export function computeStabilityDeltaPct(entry: Pick<EdgeComparisonEntry, "firstHalf" | "secondHalf">): number | null {
  if (
    entry.firstHalf === null ||
    entry.secondHalf === null ||
    !Number.isFinite(entry.firstHalf) ||
    !Number.isFinite(entry.secondHalf)
  ) {
    return null;
  }
  return Math.abs(entry.secondHalf - entry.firstHalf) * 100;
}

export function buildIntelExportFilename(
  symbol: string,
  ext: "csv" | "json",
  nowIso = new Date().toISOString(),
): string {
  const slug = symbol
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "market";
  const day = /^\d{4}-\d{2}-\d{2}/.test(nowIso) ? nowIso.slice(0, 10) : "snapshot";
  return `luxalgo-intel-${slug}-${day}.${ext}`;
}

export function formatIntelSnapshotCsv(input: IntelExportInput): string {
  const rows: string[] = [
    ["section", "symbol", "label", "detail", "metric", "sample", "ci_or_meta", "date"]
      .map(escapeCsvCell)
      .join(","),
  ];

  const push = (cols: unknown[]) => rows.push(cols.map(escapeCsvCell).join(","));

  for (const e of input.edgeSnapshot?.edges ?? []) {
    const rate = e.rate !== null && Number.isFinite(e.rate) ? `${(e.rate * 100).toFixed(1)}%` : "";
    const ci = e.ci95 ? `${(e.ci95[0] * 100).toFixed(1)}%-${(e.ci95[1] * 100).toFixed(1)}%` : "";
    push(["edge_snapshot", input.edgeSnapshot?.resolvedSymbol ?? input.symbol, e.title, e.dsl, rate, e.n, ci, input.fetchedAt ?? ""]);
  }

  for (const c of input.edgeComparisons ?? []) {
    const rate = c.estimate !== null && Number.isFinite(c.estimate) ? `${(c.estimate * 100).toFixed(1)}%` : "";
    const ci = c.ci95 ? `${(c.ci95[0] * 100).toFixed(1)}%-${(c.ci95[1] * 100).toFixed(1)}%` : "";
    push(["edge_compare", c.symbol, c.label, c.dsl, rate, c.n, ci, c.capturedAt]);
  }

  for (const ev of input.whale?.topEvents ?? []) {
    push(["whale_flow", ev.underlying, `${ev.kind} ${ev.side}`, ev.contract, Math.round(ev.premium), ev.size, `score=${ev.score.total}`, input.fetchedAt ?? ""]);
  }

  for (const tr of input.trackers?.congress ?? []) {
    push(["congress", tr.ticker ?? "", tr.member.name, tr.side, tr.amountRange.text, "", "", tr.filedAt]);
  }

  for (const ins of input.trackers?.insiders ?? []) {
    push(["insiders", ins.ticker ?? "", ins.insider.name, ins.code ?? "", ins.shares ?? "", "", "", ins.filedAt]);
  }

  for (const ct of input.trackers?.contracts ?? []) {
    push(["contracts", ct.recipient.tickers.join("/"), ct.recipient.name, ct.agency, ct.amountUsd ?? "", "", "", ct.actionDate]);
  }

  for (const fed of input.trackers?.fed ?? []) {
    push(["fed", "", fed.speaker ?? "", fed.type, fed.title, "", "", fed.date]);
  }

  return rows.join("\n");
}

export function formatIntelSnapshotJson(
  input: IntelExportInput,
  exportedAt = new Date().toISOString(),
): string {
  return JSON.stringify(
    {
      schema: "luxalgo-intel-snapshot-v1",
      exportedAt,
      symbol: input.symbol,
      fetchedAt: input.fetchedAt ?? null,
      health: input.health ?? {},
      edgeSnapshot: input.edgeSnapshot ?? null,
      edgeComparisons: input.edgeComparisons ?? [],
      whale: input.whale ?? null,
      trackers: input.trackers ?? null,
    },
    null,
    2,
  );
}
