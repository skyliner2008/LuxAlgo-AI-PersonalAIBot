import {
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Shield,
  ShieldOff,
} from "lucide-react";
import { api } from "../../api";
import { useI18n } from "../../i18n";
import type { ExecutionVenueId, GlobalAppState } from "../../types";

interface ExecutionSummaryCardsProps {
  state: GlobalAppState;
  activeVenueId: ExecutionVenueId;
  resetEquity: string;
  setResetEquity: (val: string) => void;
  venueBusy: boolean;
  killOn: boolean;
  isPaused: boolean;
  handleSwitchVenue: (venueId: ExecutionVenueId) => Promise<void>;
  handleTestVenue: (venueId: ExecutionVenueId) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function ExecutionSummaryCards({
  state,
  activeVenueId,
  resetEquity,
  setResetEquity,
  venueBusy,
  killOn,
  isPaused,
  handleSwitchVenue,
  handleTestVenue,
  onRefresh,
  onToast,
}: ExecutionSummaryCardsProps) {
  const { t } = useI18n();

  return (
    <>
      {/* Active Execution Venue Card */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            {activeVenueId === "simulator" ? t("exec.simTitle") : `${t("exec.activeBroker")} ${activeVenueId}`}
          </h3>
          <span
            className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 font-mono text-[10px] uppercase ${
              state.execution.activeEnvironment === "live"
                ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
                : "bg-emerald-500/15 text-emerald-300"
            }`}
          >
            {state.execution.activeEnvironment ?? "simulated"} • SQLite WAL
          </span>
        </div>
        {state.execution.brokerError && (
          <div className="mt-2 rounded border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-300">
            Broker notice: {state.execution.brokerError}
          </div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums">
          <div>
            <div className="text-[10px] text-slate-400">{t("exec.equityLabel")} ({state.execution.equity.currency})</div>
            <div className="text-lg font-bold text-slate-100">${state.execution.equity.equity.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400">{t("exec.availableCash")}</div>
            <div className="text-lg font-bold text-cyan-300">${state.execution.equity.cash.toLocaleString()}</div>
          </div>
        </div>
        {activeVenueId === "simulator" ? (
          <div className="mt-3 flex items-center gap-2">
            <input
              type="number"
              value={resetEquity}
              onChange={(e) => setResetEquity(e.target.value)}
              className="w-32 rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-xs text-slate-100"
            />
            <button
              onClick={async () => {
                await api.resetSimulator(Number(resetEquity) || 100000, false);
                onToast("warn", `Simulator reset to $${Number(resetEquity || 100000).toLocaleString()}`);
                await onRefresh();
              }}
              className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-3 w-3" /> {t("exec.resetFunds")}
            </button>
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2">
            <button
              disabled={venueBusy}
              onClick={() => void handleSwitchVenue("simulator")}
              className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-3 w-3" /> {t("exec.returnSim")}
            </button>
            <button
              disabled={venueBusy}
              onClick={() => void handleTestVenue(activeVenueId)}
              className="flex items-center gap-1 rounded bg-cyan-500/20 px-2.5 py-1 text-xs text-cyan-300 hover:bg-cyan-500/30"
            >
              {t("exec.pingBroker")}
            </button>
          </div>
        )}
      </div>

      {/* Safety Controls Card */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <h3 className="text-sm font-semibold text-slate-100">{t("exec.killCardTitle")}</h3>
        <p className="mt-1 text-xs text-slate-400">{t("exec.killCardDesc")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={async () => {
              await api.setKillSwitch(!killOn, killOn ? "Manual resume" : "Manual kill from Execution panel");
              onToast(killOn ? "ok" : "err", killOn ? "Kill Switch DISARMED" : "MASTER KILL SWITCH ARMED");
              await onRefresh();
            }}
            className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold ${
              killOn
                ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                : "bg-rose-600 text-white hover:bg-rose-500"
            }`}
          >
            {killOn ? <Shield className="h-3.5 w-3.5" /> : <ShieldOff className="h-3.5 w-3.5" />}
            {killOn ? t("exec.disarmKill") : t("exec.armKill")}
          </button>
          <button
            onClick={async () => {
              await api.setPaused(!isPaused);
              onToast("warn", isPaused ? "Endpoint resumed" : "Endpoint paused");
              await onRefresh();
            }}
            className="flex items-center gap-1.5 rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            {isPaused ? <PlayCircle className="h-3.5 w-3.5 text-emerald-400" /> : <PauseCircle className="h-3.5 w-3.5 text-amber-400" />}
            {isPaused ? t("exec.resumeEndpoint") : t("exec.pauseEndpoint")}
          </button>
        </div>
      </div>
    </>
  );
}
