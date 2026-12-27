import { useI18n } from "../../i18n";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Eye,
  FlaskConical,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../../api";
import { evaluateBrokerGraduation } from "../../brokerGraduation";
import { buildVenueCapabilityMatrix } from "../../venueMatrix";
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

          <div className="mb-3 rounded-lg border border-slate-800/90 bg-[#090c13] p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-100">{t("exec.grad.title")}</span>
                  <span
                    className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      graduation.tier === "ready"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : graduation.tier === "progressing"
                          ? "bg-cyan-500/20 text-cyan-300"
                          : graduation.tier === "blocked"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/20 text-amber-300"
                    }`}
                  >
                    {t(`exec.grad.tier.${graduation.tier}`)}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-400">{t("exec.grad.subtitle")}</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <div className="text-right font-mono">
                  <div className="text-sm font-bold text-slate-100">{graduation.score}%</div>
                  <div className="whitespace-nowrap text-[10px] text-slate-400">
                    {graduation.passedCount}/{graduation.totalCount} {t("exec.grad.checksPassed")}
                  </div>
                </div>
              </div>
            </div>
            <div className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-300 ${
                  graduation.tier === "ready"
                    ? "bg-emerald-400"
                    : graduation.tier === "progressing"
                      ? "bg-cyan-400"
                      : graduation.tier === "blocked"
                        ? "bg-rose-400"
                        : "bg-amber-400"
                }`}
                style={{ width: `${graduation.score}%` }}
              />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {graduation.checks.map((chk) => (
                <div
                  key={chk.id}
                  className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[11px] ${
                    chk.status === "pass"
                      ? "border-emerald-500/30 bg-emerald-950/15"
                      : chk.status === "warn"
                        ? "border-amber-500/30 bg-amber-950/15"
                        : "border-rose-500/30 bg-rose-950/15"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {chk.status === "pass" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : chk.status === "warn" ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    )}
                    <span className="truncate text-slate-200">{t(`exec.grad.check.${chk.id}`)}</span>
                    {chk.critical && (
                      <span className="shrink-0 rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] text-slate-300">
                        {t("exec.grad.criticalTag")}
                      </span>
                    )}
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <div
                      className={`text-[11px] font-semibold ${
                        chk.status === "pass"
                          ? "text-emerald-300"
                          : chk.status === "warn"
                            ? "text-amber-300"
                            : "text-rose-300"
                      }`}
                    >
                      {chk.valueText}
                    </div>
                    <div className="text-[9px] text-slate-500">
                      {t("exec.grad.targetPrefix")} {chk.targetText}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {venueMatrix.totalVenues > 0 && (
            <div className="mb-3 rounded-lg border border-slate-800/90 bg-[#090c13] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">{t("exec.matrix.title")}</span>
                <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-slate-400">
                  {t("exec.matrix.configured")}: <strong className="text-cyan-300">{venueMatrix.configuredCount}/{venueMatrix.totalVenues}</strong>
                  {venueMatrix.errorCount > 0 && (
                    <span className="ml-2 text-rose-400">Err {venueMatrix.errorCount}</span>
                  )}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-[10.5px] tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-800 text-[9.5px] text-slate-500">
                      <th className="py-1 pr-2 text-left font-medium">{t("exec.matrix.colVenue")}</th>
                      <th className="px-1.5 py-1 text-left font-medium">{t("exec.matrix.colEnv")}</th>
                      <th className="px-1.5 py-1 text-center font-medium">{t("exec.matrix.colBrackets")}</th>
                      <th className="px-1.5 py-1 text-center font-medium">{t("exec.matrix.colTrailing")}</th>
                      <th className="px-1.5 py-1 text-center font-medium">{t("exec.matrix.colNotional")}</th>
                      <th className="px-1.5 py-1 text-center font-medium">{t("exec.matrix.colFrac")}</th>
                      <th className="px-1.5 py-1 text-right font-medium">{t("exec.matrix.colTypes")}</th>
                      <th className="px-1.5 py-1 text-right font-medium">{t("exec.matrix.colScore")}</th>
                      <th className="py-1 pl-1.5 text-right font-medium">{t("exec.matrix.colSafety")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {venueMatrix.rows.map((row) => {
                      const mark = (ok: boolean) => (
                        <span className={ok ? "font-bold text-emerald-400" : "text-slate-600"}>
                          {ok ? "✓" : "—"}
                        </span>
                      );
                      return (
                        <tr key={row.id} className={row.active ? "bg-emerald-950/20" : undefined}>
                          <td className="py-1.5 pr-2 font-sans text-slate-200">
                            <span className="font-semibold">{row.label}</span>
                            {row.active && (
                              <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[8.5px] font-bold text-emerald-300">
                                ACTIVE
                              </span>
                            )}
                          </td>
                          <td className="px-1.5 py-1.5 text-slate-400">{row.environment}</td>
                          <td className="px-1.5 py-1.5 text-center">{mark(row.brackets)}</td>
                          <td className="px-1.5 py-1.5 text-center">{mark(row.trailing)}</td>
                          <td className="px-1.5 py-1.5 text-center">{mark(row.notionalMarket)}</td>
                          <td className="px-1.5 py-1.5 text-center">{mark(row.fractional)}</td>
                          <td className="px-1.5 py-1.5 text-right text-slate-300">{row.orderTypeCount}</td>
                          <td className="px-1.5 py-1.5 text-right font-bold text-cyan-300">{row.capabilityScore}/4</td>
                          <td className="py-1.5 pl-1.5 text-right">
                            <span
                              className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                row.liveAckRequired
                                  ? "bg-amber-500/20 text-amber-300"
                                  : "bg-emerald-500/15 text-emerald-300"
                              }`}
                            >
                              {row.liveAckRequired ? t("exec.matrix.liveAck") : t("exec.matrix.paperSafe")}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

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

        {/* Milestone 4: System Hardening, Workspace Backup/Restore & Chaos Suite */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <ShieldCheck className="h-4 w-4 text-cyan-400" />
                {t("exec.hardeningTitle")}
              </h3>
              <p className="text-xs text-slate-400">{t("exec.hardeningDesc")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                disabled={chaosRunning}
                onClick={() => void handleRunChaos()}
                className="inline-flex items-center gap-1.5 rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                <FlaskConical className="h-3.5 w-3.5" />
                {chaosRunning ? t("exec.runningChaos") : t("exec.runChaos")}
              </button>
              <button
                type="button"
                onClick={onOpenBackup}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>{t("backup.openFromDiag")}</span>
              </button>
            </div>
          </div>

          {chaosReport && (
            <div className="mt-4 space-y-2 rounded-lg border border-slate-800 bg-[#080c14] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                <span className={chaosReport.ok ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                  {chaosReport.ok ? t("exec.allVerified") : t("exec.regression")} —{" "}
                  {chaosReport.passedCount}/{chaosReport.totalCount} PASS
                </span>
                <span className="text-[11px] text-slate-400">
                  Isolated SQLite Sandbox • {chaosReport.totalDurationMs}ms
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {chaosReport.checks.map((c) => (
                  <div
                    key={c.id}
                    className={`rounded border px-3 py-2 text-xs ${
                      c.passed
                        ? "border-emerald-500/25 bg-emerald-950/15"
                        : "border-rose-500/40 bg-rose-950/25"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
                        {c.passed ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-400" />
                        )}
                        {c.name}
                      </span>
                      <span className="text-[10px] text-slate-400">{c.durationMs}ms</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">{c.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Milestone 4: 22-Broker Watch-Only Portfolio Hub (@luxalgo/broker-sdk) */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Eye className="h-4 w-4 text-cyan-400" />
                {t("exec.watchTitle")} — {state.execution.brokers.length})
              </h3>
              <p className="text-xs text-slate-400">{t("exec.watchDesc")}</p>
            </div>
            <div className="flex items-center gap-2">
              {watchAccounts.length > 0 && (
                <button
                  disabled={watchSyncing}
                  onClick={async () => {
                    setWatchSyncing(true);
                    try {
                      const r = await api.syncAllWatchAccounts();
                      onToast("ok", `Synced ${r.synced} watch account(s) (${r.failures.length} failure(s))`);
                      await onRefresh();
                    } finally {
                      setWatchSyncing(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${watchSyncing ? "animate-spin" : ""}`} /> {t("exec.syncAll")}
                </button>
              )}
              <button
                onClick={() => {
                  setWatchPreselect(null);
                  setWatchModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30"
              >
                <Plus className="h-3.5 w-3.5" /> {t("exec.connectWatch")}
              </button>
            </div>
          </div>

          {watchAccounts.length > 0 && (
            <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              {watchAccounts.map((wa) => (
                <div key={wa.id} className="rounded-lg border border-cyan-500/30 bg-[#090c13] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-100">{wa.label}</span>
                      <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                        {wa.displayName} • READ-ONLY
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={async () => {
                          const r = await api.syncWatchAccount(wa.id);
                          onToast(r.ok ? "ok" : "err", r.ok ? `Synced ${wa.label}` : (r.error ?? "Sync failed"));
                          await onRefresh();
                        }}
                        className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-700"
                      >
                        Sync
                      </button>
                      {wa.tradesCount > 0 && (
                        <button
                          onClick={async () => {
                            const r = await api.importWatchFillsToJournal(wa.id);
                            onToast("ok", `Imported ${r.inserted}/${r.totalFills} watch fills into Journal`);
                            await onRefresh();
                          }}
                          className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/30"
                        >
                          <BookOpen className="h-3 w-3" /> To Journal
                        </button>
                      )}
                      <button
                        onClick={async () => {
                          await api.removeWatchAccount(wa.id);
                          onToast("warn", `Removed watch account ${wa.label}`);
                          await onRefresh();
                        }}
                        className="rounded bg-slate-800 p-1 text-rose-400 hover:bg-rose-950/60"
                        title="Remove"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums text-slate-300">
                    <span>
                      Equity:{" "}
                      <strong className="text-slate-100">
                        {wa.totalEquity !== null ? `$${wa.totalEquity.toLocaleString()} ${wa.currency ?? ""}` : "Not synced"}
                      </strong>
                    </span>
                    <span>Positions: {wa.positionsCount}</span>
                    <span>Fills: {wa.tradesCount}</span>
                  </div>
                  {wa.lastError && <div className="mt-1 text-[10px] text-amber-400">{wa.lastError}</div>}
                </div>
              ))}
            </div>
          )}

          {/* Clickable 22-Broker Catalog */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {state.execution.brokers.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setWatchPreselect(b.id);
                  setWatchModalOpen(true);
                }}
                className="rounded border border-slate-800/90 bg-[#0a0e16] p-2.5 text-left transition hover:border-cyan-500/50 hover:bg-cyan-950/15"
              >
                <div className="truncate text-xs font-medium text-slate-200">{b.displayName || b.id}</div>
                <div
                  className={`mt-1 font-mono text-[10px] ${
                    b.executionSupported ? "text-cyan-400" : "text-slate-500"
                  }`}
                >
                  {b.executionSupported ? "EXEC + WATCH" : "WATCH-ONLY"}
                </div>
              </button>
            ))}
          </div>
        </div>
    </>
  );
}
