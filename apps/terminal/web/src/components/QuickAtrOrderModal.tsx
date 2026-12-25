import { useEffect, useMemo, useState } from "react";
import { Calculator, Send, ShieldAlert, TrendingDown, TrendingUp, X } from "lucide-react";
import type { MarketBar } from "@luxalgo-ai/shared";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  ATR_RISK_PRESETS,
  computeAtrOrderPreview,
  formatMtfPrice,
  summarizeMtfConfluence,
  type MtfTrendState,
} from "../mtfAnalysis";

interface QuickAtrOrderModalProps {
  symbol: string;
  livePrice: number;
  bars: MarketBar[];
  equity: number;
  guardrailNotionalCap?: number;
  killSwitchOn: boolean;
  trends: MtfTrendState[];
  onApplyToTicket: (payload: {
    side: "buy" | "sell";
    notional: string;
    slPct: string;
    tpPct: string;
  }) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onClose: () => void;
}

export function QuickAtrOrderModal({
  symbol,
  livePrice,
  bars,
  equity,
  guardrailNotionalCap,
  killSwitchOn,
  trends,
  onApplyToTicket,
  onRefresh,
  onToast,
  onClose,
}: QuickAtrOrderModalProps) {
  const { t } = useI18n();
  const confluence = useMemo(() => summarizeMtfConfluence(trends), [trends]);
  const [side, setSide] = useState<"buy" | "sell">(confluence === "bear" ? "sell" : "buy");
  const [riskPct, setRiskPct] = useState<number>(0.75);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const preview = useMemo(
    () => computeAtrOrderPreview(bars, livePrice, equity, riskPct, guardrailNotionalCap),
    [bars, livePrice, equity, riskPct, guardrailNotionalCap],
  );

  const targetTp = side === "buy" ? preview.longTp : preview.shortTp;
  const targetSl = side === "buy" ? preview.longSl : preview.shortSl;

  const handleApply = () => {
    onApplyToTicket({
      side,
      notional: String(preview.notionalUsd),
      slPct: preview.slPct.toFixed(2),
      tpPct: preview.tpPct.toFixed(2),
    });
    onToast("ok", `${t("term.atr.appliedToast")} ${symbol} ($${preview.notionalUsd.toLocaleString()})`);
    onClose();
  };

  const handleSubmit = async () => {
    if (killSwitchOn) return;
    setSubmitting(true);
    try {
      const res = await api.placeOrder({
        action: side,
        symbol,
        notional: preview.notionalUsd,
        orderType: "market",
        takeProfit: targetTp,
        stopLoss: targetSl,
        price: livePrice,
      });
      if (!res.ok) {
        const blockReasons =
          res.riskCheck && !res.riskCheck.approved
            ? res.riskCheck.reasons.join("; ")
            : res.signalRecord?.decisions
                ?.filter((d) => d.outcome === "reject")
                .map((d) => `${d.rule}: ${d.reason ?? "blocked"}`)
                .join("; ") ||
              res.signalRecord?.error ||
              res.error ||
              t("term.atr.rejected");
        onToast("warn", `${t("term.atr.blocked")}: ${blockReasons}`);
      } else {
        onToast(
          "ok",
          `${side.toUpperCase()} ${symbol} $${preview.notionalUsd.toLocaleString()} @ ${formatMtfPrice(livePrice)}`,
        );
        await onRefresh();
        onClose();
      }
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const confluenceBadgeClass =
    confluence === "bull"
      ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
      : confluence === "bear"
        ? "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/40"
        : "bg-slate-800 text-slate-300 ring-1 ring-slate-700";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t("term.atr.title")}
    >
      <div className="flex w-full max-w-md flex-col overflow-hidden rounded-xl border border-cyan-500/35 bg-[#0c111b] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#090d16] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Calculator className="h-4 w-4 shrink-0 text-cyan-400" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-100">{t("term.atr.title")}</div>
              <div className="truncate font-mono text-[11px] text-slate-400">
                {symbol} · ${formatMtfPrice(livePrice)} · ATR(14) {formatMtfPrice(preview.atr14)} ({preview.atrPct.toFixed(2)}%)
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("term.cancel")}
            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3 p-4 text-xs">
          {/* Confluence Summary */}
          <div className="flex items-center justify-between rounded-md border border-slate-800 bg-[#101624] px-3 py-2">
            <span className="text-[11px] text-slate-400">{t("term.mtf.confluence")}</span>
            <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${confluenceBadgeClass}`}>
              {confluence === "bull"
                ? t("term.mtf.bull")
                : confluence === "bear"
                  ? t("term.mtf.bear")
                  : t("term.mtf.mixed")}
            </span>
          </div>

          {/* Side Toggle */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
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
              type="button"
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

          {/* Risk % Presets */}
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
              <span>{t("term.atr.riskPct")}</span>
              <span className="font-mono text-slate-300">R:R 1 : {preview.riskReward.toFixed(1)}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {ATR_RISK_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setRiskPct(pct)}
                  className={`rounded-md py-1.5 font-mono text-xs font-semibold transition ${
                    Math.abs(riskPct - pct) < 1e-6
                      ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50"
                      : "bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                  }`}
                >
                  {pct.toFixed(2).replace(/0$/, "")}%
                </button>
              ))}
            </div>
          </div>

          {/* Sizing & Bracket Preview */}
          <div className="grid grid-cols-2 gap-2 rounded-md border border-slate-800 bg-[#090d16] p-3 font-mono tabular-nums">
            <div>
              <div className="text-[10px] text-slate-500">{t("term.notional")}</div>
              <div className="text-sm font-bold text-slate-100">${preview.notionalUsd.toLocaleString()}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-slate-500">{t("term.atr.estRisk")}</div>
              <div className="text-sm font-bold text-amber-300">${preview.riskUsd.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[10px] text-emerald-500">{t("term.takeProfit")}</div>
              <div className="text-xs font-semibold text-emerald-300">
                ${formatMtfPrice(targetTp)} (+{preview.tpPct.toFixed(2)}%)
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-rose-500">{t("term.stopLoss")}</div>
              <div className="text-xs font-semibold text-rose-300">
                ${formatMtfPrice(targetSl)} (-{preview.slPct.toFixed(2)}%)
              </div>
            </div>
          </div>

          {preview.cappedByLimit && (
            <div className="flex items-center gap-1.5 rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>{t("term.atr.cappedNote")}</span>
            </div>
          )}

          {/* Actions */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={handleApply}
              className="rounded-md border border-slate-700 bg-slate-900 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
            >
              {t("term.atr.applyBtn")}
            </button>
            <button
              type="button"
              disabled={submitting || killSwitchOn}
              onClick={() => void handleSubmit()}
              className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition disabled:opacity-40 ${
                side === "buy"
                  ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                  : "bg-rose-500 text-white hover:bg-rose-400"
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              {killSwitchOn
                ? t("term.blockedKill")
                : submitting
                  ? t("term.routing")
                  : t("term.atr.submitPaper")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
