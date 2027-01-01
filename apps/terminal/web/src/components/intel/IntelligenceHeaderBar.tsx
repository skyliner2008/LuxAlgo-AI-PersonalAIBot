import {
  AlertTriangle,
  BarChart3,
  Building2,
  Download,
  Flame,
  Newspaper,
  Radar,
  RefreshCw,
  Timer,
  TrendingUp,
} from "lucide-react";
import type { EntityDivergenceResult, SignalStance } from "../../entityDivergence";
import { useI18n } from "../../i18n";
import type { IntelSummaryData, SourceHealth } from "./intelTypes";

export type IntelSubTab = "edge" | "whale" | "trackers" | "tv" | "news" | "lab";

interface IntelligenceHeaderBarProps {
  activeSymbol: string;
  subTab: IntelSubTab;
  onSelectSubTab: (tab: IntelSubTab) => void;
  data: IntelSummaryData | null;
  loading: boolean;
  confluence: EntityDivergenceResult;
  onExport: (ext: "csv" | "json") => void;
  onRefresh: () => void;
}

export function IntelligenceHeaderBar({
  activeSymbol,
  subTab,
  onSelectSubTab,
  data,
  loading,
  confluence,
  onExport,
  onRefresh,
}: IntelligenceHeaderBarProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0c1018] px-5 py-2.5">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
          <Radar className="h-4 w-4 text-cyan-400" />
          <span>{t("intel.title")}</span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-emerald-300">{activeSymbol}</span>
        </div>

        <div className="flex rounded-md border border-slate-800 bg-[#080b11] p-0.5 text-xs">
          <button
            onClick={() => onSelectSubTab("edge")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
              subTab === "edge" ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> {t("intel.subEdge")}
          </button>
          <button
            onClick={() => onSelectSubTab("whale")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
              subTab === "whale" ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Flame className="h-3.5 w-3.5" /> {t("intel.subWhale")}
          </button>
          <button
            onClick={() => onSelectSubTab("trackers")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
              subTab === "trackers" ? "bg-amber-500/20 text-amber-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" /> {t("intel.subTrackers")}
          </button>
          <button
            onClick={() => onSelectSubTab("tv")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
              subTab === "tv" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" /> {t("intel.subTv")}
          </button>
          <button
            onClick={() => onSelectSubTab("news")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
              subTab === "news" ? "bg-rose-500/20 text-rose-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Newspaper className="h-3.5 w-3.5" /> News & Macro
          </button>
          <button
            onClick={() => onSelectSubTab("lab")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
              subTab === "lab" ? "bg-violet-500/20 text-violet-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Timer className="h-3.5 w-3.5" /> Market Lab
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {data?.health && (() => {
          const entries = [data.health.edgeStats, data.health.whale, data.health.trackers, data.health.tradingviewTa].filter(
            (x): x is SourceHealth => Boolean(x),
          );
          const degraded = entries.filter((x) => !x.ok).length;
          const timeLabel = data.fetchedAt
            ? new Date(data.fetchedAt).toLocaleTimeString([], { hour12: false })
            : "";
          return (
            <>
              <span
                className={`hidden items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[10px] sm:inline-flex ${
                  degraded > 0
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                }`}
              >
                {degraded > 0 && <AlertTriangle className="h-3 w-3 shrink-0" />}
                {degraded > 0
                  ? `${entries.length - degraded}/${entries.length} ${t("intel.partialBadge")}`
                  : `${entries.length}/${entries.length} ${t("intel.freshBadge")}`}
                {timeLabel && <span className="text-slate-400">· {timeLabel}</span>}
              </span>
              {confluence.activeSources >= 2 && (() => {
                const sLabel = (st: SignalStance) =>
                  st === "bull" ? t("intel.div.bull") : st === "bear" ? t("intel.div.bear") : st === "neutral" ? "—" : "n/a";
                const tip = `${t("intel.div.whale")}: ${sLabel(confluence.whale)} · ${t("intel.div.ta")}: ${sLabel(confluence.tvTa)} · ${t("intel.div.gov")}: ${sLabel(confluence.gov)} (${confluence.govBuyCount}B/${confluence.govSellCount}S)`;
                const cls =
                  confluence.verdict === "aligned_bull"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : confluence.verdict === "aligned_bear"
                      ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                      : confluence.verdict === "divergent"
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                        : "border-slate-700 bg-slate-800/80 text-slate-300";
                return (
                  <span
                    title={tip}
                    className={`hidden items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[9.5px] font-bold xl:inline-flex ${cls}`}
                  >
                    {t(`intel.div.${confluence.verdict}`)} ({confluence.bullSources}B/{confluence.bearSources}S)
                  </span>
                );
              })()}
            </>
          );
        })()}
        <button
          type="button"
          disabled={!data}
          onClick={() => onExport("csv")}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-40"
        >
          <Download className="h-3 w-3" /> {t("intel.export.csv")}
        </button>
        <button
          type="button"
          disabled={!data}
          onClick={() => onExport("json")}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
        >
          <Download className="h-3 w-3" /> {t("intel.export.json")}
        </button>
        <button
          onClick={onRefresh}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> {t("intel.refresh")}
        </button>
      </div>
    </div>
  );
}
