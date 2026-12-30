import { useI18n } from "../../i18n";
import {
  AlertTriangle,
  ArrowUpRight,
  KeyRound,
  Trash2,
} from "lucide-react";
import { api } from "../../api";
import { evaluateBrokerGraduation } from "../../brokerGraduation";
import { buildVenueCapabilityMatrix } from "../../venueMatrix";
import { VenuesGraduationMatrix } from "./VenuesGraduationMatrix";
import { VenuesWatchAndChaosSection } from "./VenuesWatchAndChaosSection";
import type {
  ChaosSuiteReportView,
  ExecutionVenueId,
  ExecutionVenueView,
  GlobalAppState,
} from "../../types";

export interface VenuesGraduationPanelProps {
  state: GlobalAppState;
  venues: ExecutionVenueView[];
  watchAccounts: NonNullable<GlobalAppState["execution"]["watchAccounts"]>;
  venueMatrix: ReturnType<typeof buildVenueCapabilityMatrix>;
  graduation: ReturnType<typeof evaluateBrokerGraduation>;
  configVenue: "alpaca" | "binance-testnet" | "tradier-sandbox" | null;
  setConfigVenue: (v: "alpaca" | "binance-testnet" | "tradier-sandbox" | null) => void;
  venueKey: string;
  setVenueKey: (v: string) => void;
  venueSecret: string;
  setVenueSecret: (v: string) => void;
  venueAccountId: string;
  setVenueAccountId: (v: string) => void;
  liveAck: string;
  setLiveAck: (v: string) => void;
  liveAckRequired: boolean;
  expectedAck: string;
  venueBusy: boolean;
  openVenueConfig: (id: "alpaca" | "binance-testnet" | "tradier-sandbox") => void;
  handleSaveVenue: (activate: boolean) => Promise<void>;
  handleSwitchVenue: (venueId: ExecutionVenueId) => Promise<void>;
  handleTestVenue: (venueId: ExecutionVenueId) => Promise<void>;
  chaosRunning: boolean;
  chaosReport: ChaosSuiteReportView | null;
  handleRunChaos: () => Promise<void>;
  setWatchModalOpen: (v: boolean) => void;
  setWatchPreselect: (v: string | null) => void;
  watchSyncing: boolean;
  setWatchSyncing: (v: boolean) => void;
  onOpenBackup: () => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function VenuesGraduationPanel({
  state,
  venues,
  watchAccounts,
  venueMatrix,
  graduation,
  configVenue,
  setConfigVenue,
  venueKey,
  setVenueKey,
  venueSecret,
  setVenueSecret,
  venueAccountId,
  setVenueAccountId,
  liveAck,
  setLiveAck,
  liveAckRequired,
  expectedAck,
  venueBusy,
  openVenueConfig,
  handleSaveVenue,
  handleSwitchVenue,
  handleTestVenue,
  chaosRunning,
  chaosReport,
  handleRunChaos,
  setWatchModalOpen,
  setWatchPreselect,
  watchSyncing,
  setWatchSyncing,
  onOpenBackup,
  onRefresh,
  onToast,
}: VenuesGraduationPanelProps) {
  const { t } = useI18n();
  return (
    <>
        {/* Milestone 4: Broker Graduation (Execution Venues) */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <ArrowUpRight className="h-4 w-4 text-emerald-400" />
                {t("exec.graduationTitle")}
              </h3>
              <p className="text-xs text-slate-400">{t("exec.graduationDesc")}</p>
            </div>
            <span className="rounded bg-slate-800 px-2.5 py-1 font-mono text-[10px] text-slate-300">
              AES-256-GCM Local Vault
            </span>
          </div>

          <VenuesGraduationMatrix graduation={graduation} venueMatrix={venueMatrix} />

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            {venues.map((v) => (
              <div
                key={v.id}
                className={`flex flex-col justify-between rounded-lg border p-3 ${
                  v.active
                    ? "border-emerald-500/60 bg-emerald-950/20"
                    : "border-slate-800 bg-[#090c13]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-100">{v.label}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                        v.active
                          ? "bg-emerald-500/25 text-emerald-300"
                          : v.configured
                            ? "bg-cyan-500/20 text-cyan-300"
                            : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {v.active ? "ACTIVE" : v.configured ? v.environment : "UNCONFIGURED"}
                    </span>
                  </div>
                  <div className="mt-1.5 font-mono text-[10px] text-slate-400">
                    Orders: {v.capabilities.orderTypes.join(", ")}
                    {v.capabilities.brackets ? " • OCO" : ""}
                    {v.capabilities.fractional ? " • Fractional" : ""}
                  </div>
                  {Object.keys(v.maskedCredentials).length > 0 && (
                    <div className="mt-1.5 font-mono text-[10px] text-cyan-300">
                      Key: {Object.values(v.maskedCredentials)[0]}
                    </div>
                  )}
                  {v.lastError && (
                    <div className="mt-1.5 truncate text-[10px] text-rose-400" title={v.lastError}>
                      Err: {v.lastError}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {v.id === "simulator" ? (
                    <button
                      disabled={v.active || venueBusy}
                      onClick={() => void handleSwitchVenue("simulator")}
                      className="rounded bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40"
                    >
                      {v.active ? t("exec.runningActive") : t("exec.switchSim")}
                    </button>
                  ) : (
                    <>
                      <button
                        disabled={venueBusy}
                        onClick={() => openVenueConfig(v.id as "alpaca" | "binance-testnet" | "tradier-sandbox")}
                        className="inline-flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                      >
                        <KeyRound className="h-3 w-3" /> {v.configured ? t("exec.editKeys") : t("exec.configure")}
                      </button>
                      {v.configured && !v.active && (
                        <button
                          disabled={venueBusy}
                          onClick={() => void handleSwitchVenue(v.id)}
                          className="rounded bg-cyan-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-cyan-400"
                        >
                          {t("exec.activate")}
                        </button>
                      )}
                      {v.configured && (
                        <>
                          <button
                            disabled={venueBusy}
                            onClick={() => void handleTestVenue(v.id)}
                            className="rounded bg-slate-800 px-2 py-1 text-[11px] text-cyan-300 hover:bg-slate-700"
                          >
                            {t("exec.test")}
                          </button>
                          <button
                            disabled={venueBusy}
                            onClick={async () => {
                              await api.removeExecutionVenue(v.id as "alpaca" | "binance-testnet" | "tradier-sandbox");
                              onToast("warn", `Removed credentials for ${v.id}`);
                              await onRefresh();
                            }}
                            className="rounded bg-slate-800 px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-950/60"
                            title="Remove credentials"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Inline Venue Configuration Form */}
          {configVenue && (
            <div className="mt-4 rounded-lg border border-cyan-500/40 bg-[#080c14] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="text-xs font-bold text-cyan-300">
                  {t("exec.configVenueHeading")} {configVenue}
                </div>
                <button
                  onClick={() => setConfigVenue(null)}
                  className="text-xs text-slate-400 hover:text-slate-200"
                >
                  {t("exec.close")}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {configVenue === "tradier-sandbox" ? (
                  <>
                    <label className="text-xs text-slate-300">
                      Tradier Sandbox Access Token
                      <input
                        type="password"
                        value={venueKey}
                        onChange={(e) => setVenueKey(e.target.value)}
                        placeholder="Sandbox token from developer.tradier.com"
                        className="mt-1 w-full rounded border border-slate-700 bg-[#0d121c] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                      />
                    </label>
                    <label className="text-xs text-slate-300">
                      Sandbox Account ID (optional)
                      <input
                        value={venueAccountId}
                        onChange={(e) => setVenueAccountId(e.target.value)}
                        placeholder="Auto-detected if omitted"
                        className="mt-1 w-full rounded border border-slate-700 bg-[#0d121c] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="text-xs text-slate-300">
                      {configVenue === "alpaca" ? "Alpaca API Key ID (PK... = Paper, AK... = Live)" : "Binance Spot Testnet API Key"}
                      <input
                        value={venueKey}
                        onChange={(e) => setVenueKey(e.target.value)}
                        placeholder={configVenue === "alpaca" ? "PK..." : "From testnet.binance.vision"}
                        className="mt-1 w-full rounded border border-slate-700 bg-[#0d121c] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                      />
                    </label>
                    <label className="text-xs text-slate-300">
                      {configVenue === "alpaca" ? "Alpaca API Secret Key" : "Binance Spot Testnet Secret Key"}
                      <input
                        type="password"
                        value={venueSecret}
                        onChange={(e) => setVenueSecret(e.target.value)}
                        placeholder="Secret key (stored encrypted locally)"
                        className="mt-1 w-full rounded border border-slate-700 bg-[#0d121c] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                      />
                    </label>
                  </>
                )}
              </div>

              {liveAckRequired && (
                <div className="mt-3 rounded-lg border border-rose-500/50 bg-rose-950/25 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
                    <AlertTriangle className="h-4 w-4" /> {t("exec.liveWarningTitle")}
                  </div>
                  <p className="mt-1 text-[11px] text-rose-200/80">
                    {t("exec.liveWarningDesc")}{" "}
                    <code className="rounded bg-black/50 px-1.5 py-0.5 text-rose-200">{expectedAck}</code>
                  </p>
                  <input
                    value={liveAck}
                    onChange={(e) => setLiveAck(e.target.value)}
                    placeholder={expectedAck}
                    className="mt-2 w-full rounded border border-rose-500/40 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-rose-100"
                  />
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  disabled={venueBusy || !venueKey.trim()}
                  onClick={() => void handleSaveVenue(false)}
                  className="rounded bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  {t("exec.saveOnly")}
                </button>
                <button
                  disabled={venueBusy || !venueKey.trim()}
                  onClick={() => void handleSaveVenue(true)}
                  className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  {t("exec.saveActivate")}
                </button>
              </div>
            </div>
          )}
        </div>

        <VenuesWatchAndChaosSection
          state={state}
          watchAccounts={watchAccounts}
          chaosRunning={chaosRunning}
          chaosReport={chaosReport}
          handleRunChaos={handleRunChaos}
          setWatchModalOpen={setWatchModalOpen}
          setWatchPreselect={setWatchPreselect}
          watchSyncing={watchSyncing}
          setWatchSyncing={setWatchSyncing}
          onOpenBackup={onOpenBackup}
          onRefresh={onRefresh}
          onToast={onToast}
        />
    </>
  );
}
