import { useI18n } from "../../i18n";
import {
  Calculator,
  Send,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  RISK_SIZE_PRESETS,
  computeNotionalFromRiskPct,
} from "../../orderPreview";
import type { GlobalAppState } from "../../types";
import { OrderTicketPreviewBars } from "./OrderTicketPreviewBars";

export interface OrderTicketPanelProps {
  state: GlobalAppState;
  activeSymbol: string;
  livePrice: number;
  side: "buy" | "sell";
  setSide: (v: "buy" | "sell") => void;
  orderType: "market" | "limit" | "stop" | "trailing_stop";
  setOrderType: (v: "market" | "limit" | "stop" | "trailing_stop") => void;
  notional: string;
  setNotional: (v: string) => void;
  quantity: string;
  setQuantity: (v: string) => void;
  limitPrice: string;
  setLimitPrice: (v: string) => void;
  stopPrice: string;
  setStopPrice: (v: string) => void;
  trailPercent: string;
  setTrailPercent: (v: string) => void;
  useBracket: boolean;
  setUseBracket: (v: boolean) => void;
  slPct: string;
  setSlPct: (v: string) => void;
  tpPct: string;
  setTpPct: (v: string) => void;
  submitting: boolean;
  handleSubmitOrder: () => Promise<void>;
  handleTriggerPineSignal: (action: "buy" | "sell") => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function OrderTicketPanel({
  state,
  activeSymbol,
  livePrice,
  side,
  setSide,
  orderType,
  setOrderType,
  notional,
  setNotional,
  quantity,
  setQuantity,
  limitPrice,
  setLimitPrice,
  stopPrice,
  setStopPrice,
  trailPercent,
  setTrailPercent,
  useBracket,
  setUseBracket,
  slPct,
  setSlPct,
  tpPct,
  setTpPct,
  submitting,
  handleSubmitOrder,
  handleTriggerPineSignal,
  onToast,
}: OrderTicketPanelProps) {
  const { t } = useI18n();
  return (
          <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
            <div className="flex items-center justify-between rounded-md border border-slate-800 bg-[#101522] px-3 py-2">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">{t("term.activeSymbol")}</div>
                <div className="font-mono text-sm font-bold text-slate-100">{activeSymbol}</div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-[10px] text-slate-400">{t("term.liveMark")}</div>
                <div className="text-sm font-bold text-emerald-400">${livePrice.toFixed(2)}</div>
              </div>
            </div>

            {/* Buy / Sell Segmented Toggle */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => setSide("buy")}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 font-semibold transition ${
                  side === "buy"
                    ? "bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30"
                    : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" /> {t("term.buyLong")}
              </button>
              <button
                onClick={() => setSide("sell")}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 font-semibold transition ${
                  side === "sell"
                    ? "bg-rose-500 text-white shadow-sm shadow-rose-500/30"
                    : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                }`}
              >
                <TrendingDown className="h-3.5 w-3.5" /> {t("term.sellShort")}
              </button>
            </div>

            {/* Order Type */}
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">{t("term.orderType")}</label>
              <div className="grid grid-cols-4 gap-1">
                {(["market", "limit", "stop", "trailing_stop"] as const).map((ot) => (
                  <button
                    key={ot}
                    onClick={() => setOrderType(ot)}
                    className={`rounded py-1 font-mono text-[10px] uppercase transition ${
                      orderType === ot
                        ? "bg-slate-700 font-semibold text-white ring-1 ring-slate-500"
                        : "bg-slate-900 text-slate-400 hover:bg-slate-800"
                    }`}
                  >
                    {ot === "trailing_stop" ? "Trail" : ot}
                  </button>
                ))}
              </div>
            </div>

            {/* Sizing */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.notional")}</label>
                <input
                  type="number"
                  value={notional}
                  onChange={(e) => {
                    setNotional(e.target.value);
                    setQuantity("");
                  }}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.exactQty")}</label>
                <input
                  type="number"
                  placeholder="auto"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Size-by-Risk (0.5% / 1% / 2%) Quick Calculator */}
            {(() => {
              const parsedSl = useBracket ? Number(slPct.replace(/,/g, "")) : 0;
              const cap = !state.execution.guardrails.unlimitedPositionSize
                ? state.execution.guardrails.maxPositionSize?.notional
                : undefined;
              const equity = state.execution.equity.equity;
              const slReady = Number.isFinite(parsedSl) && parsedSl > 0;
              return (
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="shrink-0 text-[10px] text-slate-400">
                    {t("term.riskSize.label")}
                    {!slReady ? ` (${t("term.riskSize.needSl")})` : ":"}
                  </span>
                  <div className="flex items-center gap-1">
                    {RISK_SIZE_PRESETS.map((pct) => {
                      const sized = computeNotionalFromRiskPct(equity, pct, parsedSl, cap);
                      const isActive = slReady && sized.valid && Number(notional) === sized.notionalUsd && !quantity.trim();
                      return (
                        <button
                          key={pct}
                          type="button"
                          disabled={!slReady || !sized.valid}
                          title={
                            sized.valid
                              ? `$${sized.notionalUsd.toLocaleString()} (risk $${Math.round(sized.riskBudgetUsd).toLocaleString()}${sized.cappedByGuardrail || sized.cappedByEquity ? ` · ${t("term.riskSize.capped")}` : ""})`
                              : t("term.riskSize.needSl")
                          }
                          onClick={() => {
                            if (!sized.valid) return;
                            setNotional(String(sized.notionalUsd));
                            setQuantity("");
                            const suffix = sized.cappedByGuardrail || sized.cappedByEquity ? ` (${t("term.riskSize.capped")})` : "";
                            onToast("ok", `${t("term.riskSize.applied")} $${sized.notionalUsd.toLocaleString()} (${pct}% risk${suffix})`);
                          }}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                            isActive
                              ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200"
                              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
                          }`}
                        >
                          {pct}%
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {orderType === "limit" && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.limitPrice")}</label>
                <input
                  type="number"
                  placeholder={livePrice.toFixed(2)}
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            {orderType === "stop" && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.stopPrice")}</label>
                <input
                  type="number"
                  placeholder={livePrice.toFixed(2)}
                  value={stopPrice}
                  onChange={(e) => setStopPrice(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            {orderType === "trailing_stop" && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.trailDist")}</label>
                <input
                  type="number"
                  step="0.1"
                  value={trailPercent}
                  onChange={(e) => setTrailPercent(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            {/* OCO Bracket TP/SL */}
            <div className="rounded-md border border-slate-800 bg-[#101522] p-2.5">
              <label className="flex cursor-pointer items-center justify-between text-[11px] font-medium text-slate-200">
                <span>{t("term.attachBracket")}</span>
                <input
                  type="checkbox"
                  checked={useBracket}
                  onChange={(e) => setUseBracket(e.target.checked)}
                  className="accent-emerald-500"
                />
              </label>
              {useBracket && (
                <>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] text-emerald-400">{t("term.takeProfit")}</span>
                      <input
                        type="number"
                        step="0.25"
                        value={tpPct}
                        onChange={(e) => setTpPct(e.target.value)}
                        className="mt-0.5 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-xs text-emerald-300"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-rose-400">{t("term.stopLoss")}</span>
                      <input
                        type="number"
                        step="0.25"
                        value={slPct}
                        onChange={(e) => setSlPct(e.target.value)}
                        className="mt-0.5 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-xs text-rose-300"
                      />
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center justify-end gap-1">
                    {([1.5, 2, 3] as const).map((rr) => (
                      <button
                        key={rr}
                        type="button"
                        onClick={() => {
                          const slNum = Number(slPct.replace(/,/g, ""));
                          if (Number.isFinite(slNum) && slNum > 0) {
                            setTpPct((slNum * rr).toFixed(2));
                          }
                        }}
                        className="rounded border border-slate-700/80 bg-[#090c13] px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
                      >
                        1:{rr}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <OrderTicketPreviewBars
              state={state}
              activeSymbol={activeSymbol}
              side={side}
              livePrice={livePrice}
              notional={notional}
              quantity={quantity}
              useBracket={useBracket}
              tpPct={tpPct}
              slPct={slPct}
            />

            <button
              disabled={submitting || state.execution.status.killSwitch.on}
              onClick={() => void handleSubmitOrder()}
              className={`flex w-full items-center justify-center gap-2 rounded-md py-2.5 font-semibold transition disabled:opacity-40 ${
                side === "buy"
                  ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                  : "bg-rose-500 text-white hover:bg-rose-400"
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              {state.execution.status.killSwitch.on
                ? t("term.blockedKill")
                : submitting
                  ? t("term.routing")
                  : side === "buy"
                    ? t("term.submitBuy")
                    : t("term.submitSell")}
            </button>

            {/* Pre-Trade Safety Summary */}
            <div className="space-y-1.5 rounded-md border border-slate-800/80 bg-[#090c12] p-2.5 text-[11px] text-slate-400">
              <div className="flex items-center gap-1.5 font-semibold text-slate-300">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                {t("term.safetyPipeline")}
              </div>
              <div className="flex justify-between font-mono">
                <span>{t("term.dailyFloorHeadroom")}</span>
                <span className="text-emerald-400">${state.risk.hud.dailyHeadroom.toLocaleString()}</span>
              </div>
              <div className="flex justify-between font-mono">
                <span>{t("term.maxDdHeadroom")}</span>
                <span className="text-cyan-400">${state.risk.hud.maxHeadroom.toLocaleString()}</span>
              </div>
              <div className="flex justify-between font-mono">
                <span>{t("term.maxPosCap")}</span>
                <span className="text-slate-200">
                  ${(state.execution.guardrails.maxPositionSize?.notional ?? 50000).toLocaleString()}
                </span>
              </div>
            </div>

            {/* One-Click Signal Simulation Trigger */}
            <div className="rounded-md border border-indigo-500/30 bg-indigo-950/20 p-2.5">
              <div className="mb-1.5 text-[11px] font-semibold text-indigo-300">
                {t("term.testClosedLoop")}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => void handleTriggerPineSignal("buy")}
                  className="rounded bg-emerald-500/15 py-1.5 font-mono text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25"
                >
                  {t("term.fireBuy")}
                </button>
                <button
                  onClick={() => void handleTriggerPineSignal("sell")}
                  className="rounded bg-rose-500/15 py-1.5 font-mono text-[11px] font-medium text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/25"
                >
                  {t("term.fireSell")}
                </button>
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                {t("term.modeLabel")} <strong className="text-slate-200">{t(`autonomy.${state.app.autonomyMode}`)}</strong>{" "}
                {t("term.modeHint")}
              </div>
            </div>
          </div>
  );
}
