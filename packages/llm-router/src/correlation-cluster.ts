/**
 * Pure exchange-prefixed / quoted symbol correlation-cluster classifier extracted from
 * `risk-guards.ts` (Wave 77, Cycle 445) so `portfolio-vol-budget.ts`, `risk-guards.ts`,
 * and `order-admission.ts` form a strict acyclic DAG. Exact parity with Mobile
 * `QuantCorrelationAndOrderGuards.resolveCorrelationCluster`.
 */

const CLUSTER_FX_ANTI_USD = new Set(["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "EURUSDT", "GBPUSDT"]);
const CLUSTER_FX_LONG_USD = new Set(["USDJPY", "USDCHF", "USDCAD", "USDTHB", "USDSGD", "USDCNH"]);
const CLUSTER_CRYPTO_MAJOR = new Set([
  "BTC", "ETH", "SOL", "BNB", "AVAX", "ADA", "XRP", "DOGE", "MATIC", "POL",
  "DOT", "LINK", "LTC", "BCH", "SUI", "TON", "ARB", "OP", "NEAR", "TRX",
]);
const CLUSTER_METALS = new Set([
  "XAU", "XAG", "GOLD", "SILVER", "XPT", "XPD", "GLD", "SLV", "GC", "GC1", "SI", "SI1",
]);
const CLUSTER_US_TECH_MEGA = new Set([
  "NVDA", "AMD", "AVGO", "TSM", "SMCI", "INTC", "MU", "QCOM", "ARM",
  "AAPL", "MSFT", "GOOG", "GOOGL", "META", "AMZN", "TSLA", "NFLX",
  "QQQ", "TQQQ", "SOXL", "XLK", "SMH",
]);
const CLUSTER_US_INDEX = new Set([
  "SPY", "SPX", "SP500", "ES", "ES1", "IVV", "VOO", "DIA", "DJI", "IWM", "RUT", "NQ", "NQ1", "VTI",
]);
const CLUSTER_ENERGY = new Set([
  "WTI", "USO", "CL", "CL1", "USOIL", "UKOIL", "BRENT", "XOM", "CVX", "XLE", "NG", "UNG",
]);
const CLUSTER_THAI_SET = new Set([
  "PTT", "PTTEP", "PTTGC", "AOT", "DELTA", "ADVANC", "KBANK", "SCB", "BBL",
  "CPALL", "GULF", "BDMS", "SCC", "SET", "SET50", "TDEX",
]);
const QUOTE_SUFFIXES = ["USDT", "USDC", "BUSD", "PERP", "USD"] as const;
const CLUSTER_HIDDEN_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

/**
 * Maps exchange-prefixed / quoted symbols to canonical correlation clusters
 * (exact parity with Mobile `QuantPaperEngine.resolveCorrelationCluster`).
 */
export function resolveCorrelationCluster(rawSymbol: string): string {
  const trimmed = (typeof rawSymbol === "string" ? rawSymbol : "")
    .replace(CLUSTER_HIDDEN_CHARS_RE, "")
    .trim()
    .toUpperCase();
  if (!trimmed) return "";
  const isThaiSet = trimmed.startsWith("SET:") || trimmed.endsWith(".BK") || trimmed.endsWith(".BKK");
  const colonIdx = trimmed.lastIndexOf(":");
  const afterColon = colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : trimmed;
  const noBk = afterColon.replace(/\.(BK|BKK)$/, "");
  const compact = noBk.replace(/[/\-_!\s]/g, "");

  if (CLUSTER_FX_ANTI_USD.has(compact)) return "FX_ANTI_USD";
  if (CLUSTER_FX_LONG_USD.has(compact)) return "FX_LONG_USD";
  if (isThaiSet) return "THAI_SET";

  let base = compact;
  for (const suffix of QUOTE_SUFFIXES) {
    if (base.endsWith(suffix) && base.length - suffix.length >= 2) {
      base = base.slice(0, base.length - suffix.length);
      break;
    }
  }
  if (CLUSTER_CRYPTO_MAJOR.has(base)) return "CRYPTO_MAJOR";
  if (CLUSTER_METALS.has(base)) return "METALS";
  if (CLUSTER_US_TECH_MEGA.has(base)) return "US_TECH_MEGA";
  if (CLUSTER_US_INDEX.has(base)) return "US_INDEX";
  if (CLUSTER_ENERGY.has(base)) return "ENERGY";
  if (CLUSTER_THAI_SET.has(base)) return "THAI_SET";
  return base;
}
