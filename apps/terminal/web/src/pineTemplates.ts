export type PineTemplateId = "ema_cross" | "rsi_mean_rev" | "atr_breakout" | "smc_skeleton";

export interface PineStarterTemplate {
  id: PineTemplateId;
  labelEn: string;
  labelTh: string;
  source: string;
}

export const PINE_STARTER_TEMPLATES: readonly PineStarterTemplate[] = [
  {
    id: "ema_cross",
    labelEn: "EMA Cross",
    labelTh: "EMA Cross",
    source: `//@version=5
strategy("EMA 9/21 Cross", overlay=true, initial_capital=100000)
fastLen = input.int(9, "Fast EMA", minval=2)
slowLen = input.int(21, "Slow EMA", minval=5)
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close("Long")
plot(fast, "Fast EMA", color=color.aqua)
plot(slow, "Slow EMA", color=color.orange)`,
  },
  {
    id: "rsi_mean_rev",
    labelEn: "RSI Mean-Rev",
    labelTh: "RSI กลับตัว",
    source: `//@version=5
strategy("RSI Mean-Reversion", overlay=false, initial_capital=100000)
rsiLen = input.int(14, "RSI Length", minval=2)
os = input.int(30, "Oversold")
ob = input.int(70, "Overbought")
r = ta.rsi(close, rsiLen)
if ta.crossover(r, os)
    strategy.entry("Long", strategy.long)
if ta.crossunder(r, ob)
    strategy.close("Long")
plot(r, "RSI", color=color.purple)
hline(os, "OS", color=color.green)
hline(ob, "OB", color=color.red)`,
  },
  {
    id: "atr_breakout",
    labelEn: "ATR Breakout",
    labelTh: "ATR เบรกเอาต์",
    source: `//@version=5
strategy("ATR Band Breakout", overlay=true, initial_capital=100000)
len = input.int(20, "Basis Length", minval=5)
mult = input.float(1.5, "ATR Mult", step=0.1)
basis = ta.sma(close, len)
band = ta.atr(14) * mult
upper = basis + band
lower = basis - band
if ta.crossover(close, upper)
    strategy.entry("Long", strategy.long)
if ta.crossunder(close, lower)
    strategy.close("Long")
plot(upper, "Upper", color=color.green)
plot(basis, "Basis", color=color.gray)
plot(lower, "Lower", color=color.red)`,
  },
  {
    id: "smc_skeleton",
    labelEn: "SMC Skeleton",
    labelTh: "โครง SMC",
    source: `//@version=5
strategy("SMC Structure Skeleton", overlay=true, initial_capital=100000)
swingLen = input.int(5, "Swing Length", minval=2)
ph = ta.pivothigh(high, swingLen, swingLen)
pl = ta.pivotlow(low, swingLen, swingLen)
var float lastHigh = na
var float lastLow = na
if not na(ph)
    lastHigh := ph
if not na(pl)
    lastLow := pl
bosUp = not na(lastHigh) and ta.crossover(close, lastHigh)
bosDn = not na(lastLow) and ta.crossunder(close, lastLow)
if bosUp
    strategy.entry("Long", strategy.long)
if bosDn
    strategy.close("Long")
plot(lastHigh, "Swing High", color=color.teal)
plot(lastLow, "Swing Low", color=color.maroon)`,
  },
];

export function getPineTemplateById(id: string): PineStarterTemplate | null {
  const clean = typeof id === "string" ? id.trim() : "";
  return PINE_STARTER_TEMPLATES.find((tpl) => tpl.id === clean) ?? null;
}

/**
 * Returns true when applying a starter template would overwrite custom/modified code.
 * Empty editors, identical source, and unmodified starter templates switch immediately.
 */
export function needsTemplateOverwriteConfirm(currentCode: string, nextSource: string): boolean {
  const cur = typeof currentCode === "string" ? currentCode.trim() : "";
  const next = typeof nextSource === "string" ? nextSource.trim() : "";
  if (cur.length === 0 || cur === next) return false;
  return !PINE_STARTER_TEMPLATES.some((tpl) => tpl.source.trim() === cur);
}
