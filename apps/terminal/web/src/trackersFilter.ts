export type TrackerSourceFilter = "all" | "congress" | "insiders" | "contracts" | "fed";

export interface CongressLike {
  ticker?: string | null;
  side?: string;
  member?: { name?: string; party?: string | null; state?: string | null };
  amountRange?: { text?: string };
  assetDescription?: string;
  filedAt?: string;
}

export interface InsiderLike {
  ticker?: string | null;
  issuerName?: string;
  code?: string | null;
  insider?: { name?: string; title?: string | null };
  filedAt?: string;
}

export interface ContractLike {
  agency?: string;
  description?: string | null;
  actionDate?: string;
  recipient?: { name?: string; tickers?: ReadonlyArray<string> };
}

export interface FedLike {
  type?: string;
  title?: string;
  speaker?: string | null;
  date?: string;
}

export interface TrackerCounts {
  all: number;
  congress: number;
  insiders: number;
  contracts: number;
  fed: number;
}

export interface FilteredTrackersResult<C, I, K, F> {
  congress: C[];
  insiders: I[];
  contracts: K[];
  fed: F[];
  counts: TrackerCounts;
  totalVisible: number;
}

function tokenize(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((tok) => tok.length > 0);
}

function matchesTokens(tokens: readonly string[], parts: ReadonlyArray<string | null | undefined>): boolean {
  if (tokens.length === 0) return true;
  const haystack = parts.filter((p): p is string => typeof p === "string" && p.length > 0).join(" ").toLowerCase();
  return tokens.every((tok) => haystack.includes(tok));
}

export function filterTrackers<
  C extends CongressLike,
  I extends InsiderLike,
  K extends ContractLike,
  F extends FedLike,
>(
  data: {
    congress?: ReadonlyArray<C>;
    insiders?: ReadonlyArray<I>;
    contracts?: ReadonlyArray<K>;
    fed?: ReadonlyArray<F>;
  },
  options: { query?: string; source?: TrackerSourceFilter } = {},
): FilteredTrackersResult<C, I, K, F> {
  const tokens = tokenize(options.query ?? "");
  const source: TrackerSourceFilter = options.source ?? "all";

  const congressMatches = (data.congress ?? []).filter((c) =>
    matchesTokens(tokens, [c.ticker, c.side, c.member?.name, c.member?.party, c.member?.state, c.amountRange?.text, c.assetDescription, c.filedAt]),
  );
  const insiderMatches = (data.insiders ?? []).filter((ins) =>
    matchesTokens(tokens, [ins.ticker, ins.issuerName, ins.code, ins.insider?.name, ins.insider?.title, ins.filedAt]),
  );
  const contractMatches = (data.contracts ?? []).filter((ct) =>
    matchesTokens(tokens, [ct.agency, ct.description, ct.actionDate, ct.recipient?.name, ...(ct.recipient?.tickers ?? [])]),
  );
  const fedMatches = (data.fed ?? []).filter((f) =>
    matchesTokens(tokens, [f.type, f.title, f.speaker, f.date]),
  );

  const counts: TrackerCounts = {
    congress: congressMatches.length,
    insiders: insiderMatches.length,
    contracts: contractMatches.length,
    fed: fedMatches.length,
    all: congressMatches.length + insiderMatches.length + contractMatches.length + fedMatches.length,
  };

  const congress = source === "all" || source === "congress" ? congressMatches : [];
  const insiders = source === "all" || source === "insiders" ? insiderMatches : [];
  const contracts = source === "all" || source === "contracts" ? contractMatches : [];
  const fed = source === "all" || source === "fed" ? fedMatches : [];

  return {
    congress,
    insiders,
    contracts,
    fed,
    counts,
    totalVisible: congress.length + insiders.length + contracts.length + fed.length,
  };
}
