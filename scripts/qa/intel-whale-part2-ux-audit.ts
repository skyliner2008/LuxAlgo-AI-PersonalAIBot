/**
 * Intel & Whale UX audit checks — part 2 (extracted from `intel-whale-ux-audit.ts`,
 * Wave 77, Cycle 448): 10 pure client-helper checks covering Market Pulse, Contract Audit,
 * Fed Cadence, Whale PCR/Pin/Tier, Insider Role, Edge Quality, Institutional Conviction, Rating Breadth.
 */
import { summarizeMarketPulse } from "../../apps/terminal/web/src/intelMarketPulse.js";
import { auditContractAwards } from "../../apps/terminal/web/src/contractAwardAudit.js";
import { auditFedCadence } from "../../apps/terminal/web/src/fedCadenceAudit.js";
import { computeWhalePcRatio, formatPcRatio } from "../../apps/terminal/web/src/whalePcRatio.js";
import { classifyInsiderRole, computeInsiderRoleMix } from "../../apps/terminal/web/src/insiderRoleMix.js";
import { gradeEdgeSampleQuality } from "../../apps/terminal/web/src/edgeSampleQuality.js";
import { computeRatingBreadth } from "../../apps/terminal/web/src/intelRatingBreadth.js";
import { computeWhalePinRisk } from "../../apps/terminal/web/src/whalePinRisk.js";
import { computeWhaleSizeTiers } from "../../apps/terminal/web/src/whaleSizeTier.js";
import { evaluateInstConviction } from "../../apps/terminal/web/src/intelInstConviction.js";

export async function runMarketPulseUXCheck(): Promise<string> {
  const bull = summarizeMarketPulse([
    { symbol: "NVDA", rating: "STRONG_BUY", rsi: 68 },
    { symbol: "MSFT", rating: "buy", rsi: 62 },
    { symbol: "AAPL", rating: "NEUTRAL", rsi: 50 },
    { symbol: "TSLA", rating: "SELL", rsi: 40 },
    { symbol: "BAD", rating: "UNKNOWN", rsi: 999 },
  ]);
  const bear = summarizeMarketPulse([
    { symbol: "BTCUSDT", rating: "STRONG_SELL", rsi: 28 },
    { symbol: "ETHUSDT", rating: "Strong Sell", rsi: 32 },
  ]);
  const empty = summarizeMarketPulse([]);
  if (
    bull.total !== 4 ||
    bull.skipped !== 1 ||
    bull.strongBuyCount !== 1 ||
    bull.bullCount !== 2 ||
    bull.neutralCount !== 1 ||
    bull.bearCount !== 1 ||
    bull.regime !== "risk_on" ||
    bull.avgRsi === null ||
    Math.abs(bull.avgRsi - 55) > 1e-6 ||
    bear.regime !== "risk_off" ||
    bear.avgScore !== -2 ||
    empty.regime !== "empty" ||
    empty.avgRsi !== null
  ) {
    throw new Error(`Unexpected MarketPulseUX: bull=${JSON.stringify(bull)} bear=${JSON.stringify(bear)} empty=${JSON.stringify(empty)}`);
  }
  return `bull=risk_on(50B/25N/25S,rsi=55.0,skip=1) bear=risk_off(-2.0) empty=ok`;
}

export async function runContractAuditUXCheck(): Promise<string> {
  const conc = auditContractAwards([
    { agency: "DoD", amountUsd: 150_000_000, actionDate: "2026-12-20", recipient: { name: "Lockheed", tickers: ["LMT"] } },
    { agency: "DoD", amountUsd: 50_000_000, actionDate: "2026-12-18", recipient: { name: "Raytheon", tickers: ["RTX"] } },
    { agency: "NASA", amountUsd: 50_000_000, actionDate: "2026-12-15", recipient: { name: "SpaceX", tickers: [] } },
    { agency: "DOE", amountUsd: null, actionDate: "2026-12-10", recipient: { name: "Lab", tickers: [] } },
  ]);
  const single = auditContractAwards([
    { agency: "DoD", amountUsd: 120_000_000, recipient: { name: "LMT", tickers: ["LMT"] } },
  ]);
  const empty = auditContractAwards([]);
  if (
    conc.totalContracts !== 4 ||
    conc.pricedContracts !== 3 ||
    conc.skippedUnpriced !== 1 ||
    conc.totalAwardUsd !== 250_000_000 ||
    conc.megaAwardCount !== 1 ||
    conc.topAgency?.agency !== "DoD" ||
    Math.abs((conc.topAgency?.sharePct ?? 0) - 80) > 1e-6 ||
    !conc.isConcentrated ||
    conc.largestAward?.label !== "LMT" ||
    single.isConcentrated ||
    empty.topAgency !== null
  ) {
    throw new Error(`Unexpected ContractAuditUX: conc=${JSON.stringify(conc)} single=${JSON.stringify(single)} empty=${JSON.stringify(empty)}`);
  }
  return `total=$250M top=DoD(80%,concentrated) mega=1 largest=LMT singleSafe=ok`;
}

export async function runFedCadenceUXCheck(): Promise<string> {
  const now = Date.parse("2026-12-26T12:00:00.000Z");
  const res = auditFedCadence([
    { type: "speech", date: "2026-12-25T12:00:00.000Z", speaker: "Powell" }, // 1d -> fresh
    { type: "minutes", date: "2026-12-21T12:00:00.000Z", speaker: "FOMC" }, // 5d -> recent
    { type: "statement", date: "2026-12-17T12:00:00.000Z", speaker: "Powell" }, // 9d -> aged
  ], now);
  const empty = auditFedCadence([], now);
  if (
    res.total !== 3 ||
    res.speechCount !== 1 ||
    res.minutesCount !== 1 ||
    res.statementCount !== 1 ||
    res.uniqueSpeakers !== 2 ||
    res.topSpeaker !== "Powell" ||
    res.latestTier !== "fresh" ||
    res.last7dCount !== 2 ||
    !res.activeWeek ||
    res.avgCadenceDays === null ||
    Math.abs(res.avgCadenceDays - 4) > 1e-6 ||
    empty.latestTier !== "unknown" ||
    empty.activeWeek
  ) {
    throw new Error(`Unexpected FedCadenceUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
  }
  return `total=3(S1/M1/St1) top=Powell cadence=4.0d active7d=2`;
}

export async function runWhalePcrUXCheck(): Promise<string> {
  const putHeavy = computeWhalePcRatio([
    { underlying: "SPY", events: 5, callBuyPremium: 100, callSellPremium: 0, putBuyPremium: 200, putSellPremium: 0 },
    { underlying: "QQQ", events: 3, callBuyPremium: 100, callSellPremium: 0, putBuyPremium: 150, putSellPremium: 0 },
  ]); // call=200 put=350 -> pcr=1.75 (extreme_put), mostExtreme=SPY (2.00)
  const callHeavy = computeWhalePcRatio([
    { underlying: "NVDA", events: 4, callBuyPremium: 400, callSellPremium: 0, putBuyPremium: 100, putSellPremium: 0 },
  ]); // pcr=0.25 (extreme_call)
  const inf = computeWhalePcRatio([
    { underlying: "IWM", events: 1, callBuyPremium: 0, callSellPremium: 0, putBuyPremium: 50, putSellPremium: 0 },
  ]);
  const empty = computeWhalePcRatio([]);
  if (
    putHeavy.regime !== "extreme_put" ||
    formatPcRatio(putHeavy.putCallRatio, putHeavy.ratioInfinite) !== "1.75" ||
    putHeavy.mostExtreme?.underlying !== "SPY" ||
    callHeavy.regime !== "extreme_call" ||
    formatPcRatio(callHeavy.putCallRatio) !== "0.25" ||
    !inf.ratioInfinite ||
    formatPcRatio(inf.putCallRatio, inf.ratioInfinite) !== "∞" ||
    empty.regime !== "empty"
  ) {
    throw new Error(
      `Unexpected WhalePcrUX: put=${JSON.stringify(putHeavy)} call=${JSON.stringify(callHeavy)} inf=${JSON.stringify(inf)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `put=1.75(extreme_put,max=SPY) call=0.25(extreme_call) inf=∞ empty=ok`;
}

export async function runInsiderRoleUXCheck(): Promise<string> {
  const vpNotC = classifyInsiderRole("Executive Vice President");
  const cfoVp = classifyInsiderRole("EVP & CFO");
  const owner = classifyInsiderRole("10% Owner");
  const dir = classifyInsiderRole("Independent Director");
  const cSuiteBuy = computeInsiderRoleMix([
    { code: "P", shares: 1000, pricePerShare: 100, insider: { title: "CEO" } },
    { code: "S", shares: 500, pricePerShare: 100, insider: { title: "Director" } },
    { code: "P", shares: 200, pricePerShare: 50, insider: { title: "10% Owner" } },
    { code: "M", shares: 900, pricePerShare: 10, insider: { title: "CFO" } }, // non-open-market ignored
  ]);
  const mixed = computeInsiderRoleMix([
    { code: "P", shares: 100, pricePerShare: 100, insider: { title: "Chief Financial Officer" } },
    { code: "S", shares: 100, pricePerShare: 100, insider: { title: "President" } },
  ]);
  const nonExec = computeInsiderRoleMix([
    { code: "S", shares: 100, pricePerShare: 20, insider: { title: "Vice President" } },
  ]);
  const empty = computeInsiderRoleMix([]);
  if (
    vpNotC !== "other" ||
    cfoVp !== "c_suite" ||
    owner !== "owner_10pct" ||
    dir !== "director" ||
    cSuiteBuy.totalFilings !== 3 ||
    cSuiteBuy.convictionTier !== "c_suite_buy" ||
    cSuiteBuy.cSuiteNetUsd !== 100_000 ||
    mixed.convictionTier !== "mixed" ||
    nonExec.convictionTier !== "non_exec" ||
    empty.convictionTier !== "empty"
  ) {
    throw new Error(
      `Unexpected InsiderRoleUX: buy=${JSON.stringify(cSuiteBuy)} mixed=${JSON.stringify(mixed)} nonExec=${JSON.stringify(nonExec)}`,
    );
  }
  return `cSuiteBuy=ok(net$100K) vpGuard=ok mixed=ok nonExec=ok empty=ok`;
}

export async function runEdgeQualUXCheck(): Promise<string> {
  const hi = gradeEdgeSampleQuality({
    n: 150,
    estimate: 0.62,
    ci95: [0.54, 0.70], // 16pp <= 25pp
    firstHalfEstimate: 0.60,
    secondHalfEstimate: 0.64, // 4pp <= 15pp
  });
  const mod = gradeEdgeSampleQuality({
    n: 45,
    estimate: 0.55,
    ci95: [0.40, 0.70], // 30pp > 25pp -> wide CI
    firstHalfEstimate: 0.45,
    secondHalfEstimate: 0.65, // 20pp > 15pp -> drift
  });
  const low = gradeEdgeSampleQuality({ n: 12, estimate: 0.5 });
  const refused = gradeEdgeSampleQuality({ n: 2, refused: true });
  const empty = gradeEdgeSampleQuality(null);
  if (
    hi.tier !== "high_conf" ||
    !hi.isActionable ||
    mod.tier !== "moderate" ||
    !mod.isWideCi ||
    !mod.isHalfSplitDrift ||
    mod.isActionable ||
    low.tier !== "low_sample" ||
    refused.tier !== "refused" ||
    empty.tier !== "empty"
  ) {
    throw new Error(
      `Unexpected EdgeQualUX: hi=${JSON.stringify(hi)} mod=${JSON.stringify(mod)} low=${JSON.stringify(low)} ref=${JSON.stringify(refused)}`,
    );
  }
  return `hiConf=150(16pp) mod=45(wide+drift) low=12 refused=ok empty=ok`;
}

export async function runInstConvUXCheck(): Promise<string> {
  const strongBull = evaluateInstConviction({
    whale: { grossTotal: 1_000_000, regime: "call_heavy" },
    insider: { totalFilings: 4, convictionTier: "c_suite_buy" },
    congress: { total: 3, bias: "buy" },
    contracts: { pricedContracts: 2, megaAwardCount: 1, totalAwardUsd: 50_000_000 },
  }); // 4/4 bull -> +100 strong_bull
  const singlePillar = evaluateInstConviction({
    whale: { grossTotal: 1_000_000, regime: "call_heavy" },
    insider: { totalFilings: 0, convictionTier: "empty" },
    congress: { total: 0, bias: "none" },
    contracts: { pricedContracts: 0 },
  }); // 1/1 bull -> +100 score, guarded to lean_bull (needs >=2 pillars for strong!)
  const strongBear = evaluateInstConviction({
    whale: { grossTotal: 500_000, regime: "extreme_put" },
    insider: { totalFilings: 3, convictionTier: "c_suite_sell" },
    congress: { total: 2, bias: "sell" },
    contracts: { pricedContracts: 1, megaAwardCount: 0, totalAwardUsd: 5_000_000 },
  }); // -3/4 = -75 strong_bear
  const empty = evaluateInstConviction({
    whale: {}, insider: {}, congress: {}, contracts: {},
  });
  if (
    strongBull.tier !== "strong_bull" ||
    Math.abs(strongBull.score - 100) > 1e-6 ||
    singlePillar.tier !== "lean_bull" ||
    strongBear.tier !== "strong_bear" ||
    Math.abs(strongBear.score - (-75)) > 1e-6 ||
    empty.tier !== "empty" ||
    empty.activeCount !== 0
  ) {
    throw new Error(
      `Unexpected InstConvUX: sb=${JSON.stringify(strongBull)} sp=${JSON.stringify(singlePillar)} bear=${JSON.stringify(strongBear)} e=${JSON.stringify(empty)}`,
    );
  }
  return `strongBull=+100(4/4) singleGuard=lean_bull strongBear=-75 empty=ok`;
}

export async function runRatingBreadthUXCheck(): Promise<string> {
  const conc = computeRatingBreadth([
    { symbol: "AAPL", exchange: "NASDAQ", rating: "STRONG_BUY", changePct: 4.5 },
    { symbol: "MSFT", exchange: "NASDAQ", rating: "BUY", changePct: 1.2 },
    { symbol: "NVDA", exchange: "nasdaq", rating: "STRONG_BUY", changePct: -0.5 },
    { symbol: "JPM", exchange: "NYSE", rating: "NEUTRAL", changePct: -2.0 },
  ]);
  const div = computeRatingBreadth([
    { symbol: "A", sector: "Tech", rating: "BUY", changePct: 2 },
    { symbol: "B", sector: "Energy", rating: "SELL", changePct: -1 },
    { symbol: "C", sector: "Health", rating: "NEUTRAL", changePct: 0 },
  ]);
  const empty = computeRatingBreadth([]);
  if (
    conc.groupDimension !== "exchange" ||
    conc.topGroupLabel !== "NASDAQ" ||
    Math.abs(conc.topGroupSharePct - 75) > 1e-6 ||
    conc.concentrationTier !== "concentrated" ||
    conc.strongConvictionCount !== 2 ||
    Math.abs(conc.strongConvictionPct - 50) > 1e-6 ||
    conc.advancers !== 2 ||
    conc.decliners !== 2 ||
    conc.topGainer?.symbol !== "AAPL" ||
    conc.topLoser?.symbol !== "JPM" ||
    Math.abs((conc.moverSpreadPct ?? 0) - 6.5) > 1e-6 ||
    div.groupDimension !== "sector" ||
    div.concentrationTier !== "diversified" ||
    empty.concentrationTier !== "empty"
  ) {
    throw new Error(`Unexpected RatingBreadthUX: conc=${JSON.stringify(conc)} div=${JSON.stringify(div)} empty=${JSON.stringify(empty)}`);
  }
  return `conc=NASDAQ(75%,2/2AD,strong=50%,spr=6.5%) sectorDiv=ok empty=ok`;
}

export async function runWhalePinUXCheck(): Promise<string> {
  const pin = computeWhalePinRisk(
    [
      { expiry: "2026-12-30", strike: 140, premium: 600_000 },
      { contract: "NVDA261230C00140000", premium: 400_000 }, // same pair via OCC parse
      { expiry: "2027-01-15", strike: 160, premium: 500_000 },
      { expiry: "2027-02-20", strike: 180, premium: 500_000 },
    ],
    139,
  );
  const empty = computeWhalePinRisk([], 139);
  if (
    pin.totalEvents !== 4 ||
    pin.distinctPairs !== 3 ||
    pin.topStrike !== 140 ||
    pin.topExpiry !== "2026-12-30" ||
    pin.topPremiumUsd !== 1_000_000 ||
    Math.abs(pin.pinSharePct - 50) > 1e-6 ||
    Math.abs(pin.nearSpotSharePct - 50) > 1e-6 ||
    pin.tier !== "high_pin" ||
    empty.tier !== "empty"
  ) {
    throw new Error(`Unexpected WhalePinUX: pin=${JSON.stringify(pin)} empty=${JSON.stringify(empty)}`);
  }
  return `highPin=$140(2026-12-30,50%,near=50%) pairs=3 empty=ok`;
}

export async function runWhaleTierUXCheck(): Promise<string> {
  const res = computeWhaleSizeTiers([
    { contract: "NVDA261230C00140000", premium: 1_200_000 }, // mega call
    { right: "put", premium: 500_000 }, // block put
    { right: "call", premium: 100_000 }, // sweep call
    { right: "call", premium: 0 }, // ignored
  ]);
  const empty = computeWhaleSizeTiers([]);
  if (
    res.totalEvents !== 3 ||
    res.skew !== "mega_led" ||
    res.dominantTier !== "mega" ||
    Math.abs(res.megaSharePct - (1_200_000 / 1_800_000) * 100) > 1e-6 ||
    res.buckets[0]?.bias !== "call" ||
    res.buckets[1]?.bias !== "put" ||
    res.buckets[2]?.bias !== "call" ||
    empty.skew !== "empty"
  ) {
    throw new Error(`Unexpected WhaleTierUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
  }
  return `mega=67%(call) block=28%(put) sweep=6%(call) empty=ok`;
}
