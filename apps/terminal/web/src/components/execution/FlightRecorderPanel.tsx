import {
  CheckCircle2,
  Copy,
  RefreshCw,
  Send,
  Webhook,
  XCircle,
} from "lucide-react";
import { api } from "../../api";
import { formatLatencyCompact } from "../../agentMetrics";
import type { computeEndpointAudit } from "../../execEndpointAudit";
import type { computeFillLatencyAudit } from "../../fillLatencyAudit";
import { useI18n } from "../../i18n";
import type { GlobalAppState } from "../../types";

interface FlightRecorderPanelProps {
  state: GlobalAppState;
  tvWebhookUrl: string;
  tvSamplePayload: string;
  tvWebhookBusy: boolean;
  setTvWebhookBusy: (busy: boolean) => void;
  fillAudit: ReturnType<typeof computeFillLatencyAudit>;
  endpointAudit: ReturnType<typeof computeEndpointAudit>;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function FlightRecorderPanel({
  state,
  tvWebhookUrl,
  tvSamplePayload,
  tvWebhookBusy,
  setTvWebhookBusy,
  fillAudit,
  endpointAudit,
  onRefresh,
  onToast,
}: FlightRecorderPanelProps) {
  const { t } = useI18n();
  return (
    <>
      {/* TradingView Alert Webhook Receiver */}
      <div className="rounded-lg border border-sky-500/30 bg-[#0d121c] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Webhook className="h-4 w-4 text-sky-400" />
              {t("tv.webhookTitle")}
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">{t("tv.webhookDesc")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(tvWebhookUrl);
                onToast("ok", `Copied ${tvWebhookUrl}`);
              }}
              className="inline-flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <Copy className="h-3 w-3" /> {t("tv.copyUrl")}
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(tvSamplePayload);
                onToast("ok", "Copied TradingView Alert JSON template");
              }}
              className="inline-flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <Copy className="h-3 w-3" /> {t("tv.copyJson")}
            </button>
            <button
              type="button"
              disabled={tvWebhookBusy}
              onClick={async () => {
                setTvWebhookBusy(true);
                try {
                  const testPayload = JSON.stringify({
                    action: "buy",
                    symbol: state.market.activeSymbol,
                    notional: 1000,
                    price: state.market.bars[state.market.bars.length - 1]?.close ?? 100,
                    signalId: `tv-test-${Date.now()}`,
                    comment: "TradingView Webhook Test",
                  });
                  const res = await api.sendTradingViewWebhook(testPayload);
                  onToast(
                    res.ok ? "ok" : "warn",
                    `TradingView Webhook -> ${res.signalRecord?.status ?? "processed"} (${res.signalRecord?.signal?.symbol ?? state.market.activeSymbol})`,
                  );
                  await onRefresh();
                } catch (e) {
                  onToast("err", e instanceof Error ? e.message : String(e));
                } finally {
                  setTvWebhookBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              <Send className="h-3 w-3" /> {t("tv.testWebhook")}
            </button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="rounded border border-slate-800 bg-[#080b12] px-3 py-2 font-mono text-[11px] text-sky-300">
            POST {tvWebhookUrl}
          </div>
          <div className="truncate rounded border border-slate-800 bg-[#080b12] px-3 py-2 font-mono text-[11px] text-slate-400">
            {`{"action":"{{strategy.order.action}}","symbol":"{{ticker}}","notional":2500,"price":"{{close}}"}`}
          </div>
        </div>
      </div>

      {/* Flight Recorder Signal Stories */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {t("exec.flightTitle")} ({state.execution.signals.length})
            </h3>
            <p className="text-xs text-slate-400">{t("exec.flightDesc")}</p>
          </div>
          <button
            onClick={() => void onRefresh()}
            className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700"
          >
            <RefreshCw className="h-3 w-3" /> {t("intel.refresh")}
          </button>
        </div>

        {fillAudit.totalSignals > 0 && (
          <div className="mb-3 rounded-lg border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10.5px] tabular-nums">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                {t("exec.lat.title")}
              </span>
              <span
                className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  fillAudit.tier === "fast"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : fillAudit.tier === "normal"
                      ? "bg-cyan-500/20 text-cyan-300"
                      : fillAudit.tier === "slow"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-slate-800 text-slate-400"
                }`}
              >
                {t(`exec.lat.tier.${fillAudit.tier}`)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-5">
              <div>
                <span className="text-slate-500">{t("exec.lat.passRate")}: </span>
                <strong className={fillAudit.passRatePct !== null && fillAudit.passRatePct >= 50 ? "text-emerald-400" : "text-amber-300"}>
                  {fillAudit.passRatePct !== null ? `${fillAudit.passRatePct.toFixed(0)}%` : "—"}
                </strong>{" "}
                <span className="text-slate-500">({fillAudit.executedCount}/{fillAudit.totalSignals})</span>
              </div>
              <div>
                <span className="text-slate-500">{t("exec.lat.avg")}: </span>
                <strong className="text-slate-200">{formatLatencyCompact(fillAudit.avgLatencyMs)}</strong>
              </div>
              <div>
                <span className="text-slate-500">{t("exec.lat.p95")}: </span>
                <strong className="text-cyan-300">{formatLatencyCompact(fillAudit.p95LatencyMs)}</strong>
              </div>
              <div>
                <span className="text-slate-500">{t("exec.lat.max")}: </span>
                <strong className="text-slate-300">{formatLatencyCompact(fillAudit.maxLatencyMs)}</strong>
              </div>
              <div>
                <span className="text-slate-500">{t("exec.lat.verdicts")}: </span>
                <strong className="text-emerald-400">{fillAudit.verdictPassCount}</strong>/
                <strong className="text-rose-400">{fillAudit.verdictRejectCount}</strong>/
                <strong className="text-slate-400">{fillAudit.verdictSkipCount}</strong>
              </div>
            </div>
            {fillAudit.topRejectRules.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[9.5px]">
                <span className="text-slate-500">{t("exec.lat.topRejects")}:</span>
                {fillAudit.topRejectRules.map((r) => (
                  <span
                    key={r.rule}
                    className="rounded border border-rose-500/30 bg-rose-950/30 px-1.5 py-0.5 text-rose-200"
                  >
                    {r.rule} <strong className="text-rose-300">×{r.count}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {endpointAudit.totalEndpoints > 0 && (
          <div className="mb-3 rounded border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10px] tabular-nums">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                {t("exec.ep.title")} ({endpointAudit.totalEndpoints})
              </span>
              {endpointAudit.degradedCount > 0 && (
                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                  {endpointAudit.degradedCount} {t("exec.ep.degraded")}
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[380px] text-left text-[10px]">
                <thead className="border-b border-slate-800 text-[9px] uppercase text-slate-500">
                  <tr>
                    <th className="py-1 pr-2 font-medium">{t("exec.ep.colEndpoint")}</th>
                    <th className="px-1.5 py-1 text-right font-medium">{t("exec.ep.colPass")}</th>
                    <th className="px-1.5 py-1 text-right font-medium">{t("exec.ep.colRej")}</th>
                    <th className="px-1.5 py-1 text-right font-medium">{t("exec.ep.colLat")}</th>
                    <th className="py-1 pl-1.5 text-right font-medium">{t("exec.ep.colRule")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {endpointAudit.rows.map((row) => (
                    <tr key={row.endpointId}>
                      <td className="py-1 pr-2 text-slate-200">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              row.tier === "degraded"
                                ? "bg-rose-400"
                                : row.tier === "caution"
                                  ? "bg-amber-400"
                                  : "bg-emerald-400"
                            }`}
                          />
                          <span>{row.endpointId}</span>
                          <span className="text-[9px] text-slate-500">({row.totalSignals})</span>
                        </span>
                      </td>
                      <td className={`px-1.5 py-1 text-right font-semibold ${row.passRatePct >= 75 ? "text-emerald-400" : row.passRatePct >= 50 ? "text-amber-200" : "text-rose-300"}`}>
                        {row.passRatePct.toFixed(0)}%
                      </td>
                      <td className="px-1.5 py-1 text-right text-slate-400">
                        {row.rejectedCount}/{row.errorCount}
                      </td>
                      <td className="px-1.5 py-1 text-right text-cyan-300">
                        {formatLatencyCompact(row.avgLatencyMs)}
                      </td>
                      <td className="py-1 pl-1.5 text-right text-rose-200">
                        {row.topRejectRule ? `${row.topRejectRule} ×${row.topRejectCount}` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {state.execution.signals.length === 0 ? (
          <div className="rounded border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
            {t("exec.noSignals")}
          </div>
        ) : (
          <div className="space-y-2">
            {state.execution.signals.map((sig) => (
              <div key={sig.id} className="rounded border border-slate-800/80 bg-[#090c13] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        sig.status === "executed"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : sig.status === "rejected"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {sig.status}
                    </span>
                    <span className="font-semibold text-slate-100">
                      {sig.signal?.action?.toUpperCase()} {sig.signal?.symbol}
                    </span>
                    <span className="text-slate-400">{sig.sourceIp ?? "terminal"}</span>
                    <span className="text-slate-500">{new Date(sig.receivedAt).toLocaleTimeString()}</span>
                    {sig.latencyMs !== undefined && <span className="text-slate-500">{sig.latencyMs}ms</span>}
                  </div>
                  <button
                    onClick={async () => {
                      const r = await api.replaySignal(sig.id);
                      onToast("ok", `Replayed signal -> ${r.record.status}`);
                      await onRefresh();
                    }}
                    className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700"
                  >
                    {t("exec.replay")}
                  </button>
                </div>

                {sig.decisions && sig.decisions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {sig.decisions.map((d, idx) => (
                      <span
                        key={idx}
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          d.outcome === "reject"
                            ? "bg-rose-950/70 text-rose-300 ring-1 ring-rose-500/40"
                            : "bg-emerald-950/60 text-emerald-300 ring-1 ring-emerald-500/20"
                        }`}
                      >
                        {d.outcome === "reject" ? <XCircle className="h-2.5 w-2.5" /> : <CheckCircle2 className="h-2.5 w-2.5" />}
                        {d.rule}
                        {d.outcome === "reject" && d.reason ? `: ${d.reason}` : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
