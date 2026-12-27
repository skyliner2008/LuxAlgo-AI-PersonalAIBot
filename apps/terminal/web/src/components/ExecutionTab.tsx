import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  ShieldOff,
  Webhook,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import { evaluateBrokerGraduation } from "../brokerGraduation";
import { formatLatencyCompact } from "../agentMetrics";
import { computeFillLatencyAudit } from "../fillLatencyAudit";
import { computeEndpointAudit } from "../execEndpointAudit";
import { buildVenueCapabilityMatrix } from "../venueMatrix";
import { computeExecutionAudit } from "../executionAudit";
import { filterWorkingOrders } from "../ordersFilter";
import { type PositionSideFilter, type PositionSortMode } from "../executionFilter";
import {
  draftFromGuardrails,
  isGuardrailDraftDirty,
  parseGuardrailDraft,
} from "../guardrailValidation";
import { useI18n } from "../i18n";
import type {
  ChaosSuiteReportView,
  ExecutionVenueId,
  ExecutionVenueView,
  GlobalAppState,
  OrderView,
} from "../types";
import { BrokerConnectPanel } from "./BrokerConnectPanel";
import { GuardrailsFormPanel } from "./execution/GuardrailsFormPanel";
import { OcoBracketManager } from "./execution/OcoBracketManager";
import { VenuesGraduationPanel } from "./execution/VenuesGraduationPanel";

interface ExecutionTabProps {
  state: GlobalAppState;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onOpenBackup: () => void;
}

export function ExecutionTab({ state, onRefresh, onToast, onOpenBackup }: ExecutionTabProps) {
  const { t } = useI18n();
  const g = state.execution.guardrails;
  const baselineGuardrails = useMemo(() => draftFromGuardrails(g), [
    g.maxOrdersPerDay,
    g.maxDailyLoss,
    g.maxPositionSize?.notional,
    g.dedupeWindowSec,
    g.cooldownSec,
  ]);
  const [maxOrdersPerDay, setMaxOrdersPerDay] = useState(baselineGuardrails.maxOrdersPerDay);
  const [maxDailyLoss, setMaxDailyLoss] = useState(baselineGuardrails.maxDailyLoss);
  const [maxPosNotional, setMaxPosNotional] = useState(baselineGuardrails.maxPosNotional);
  const [dedupeWindowSec, setDedupeWindowSec] = useState(baselineGuardrails.dedupeWindowSec);
  const [cooldownSec, setCooldownSec] = useState(baselineGuardrails.cooldownSec);
  const [savingRails, setSavingRails] = useState(false);
  const [resetEquity, setResetEquity] = useState(String(state.execution.startingEquity));
  const [posSideFilter, setPosSideFilter] = useState<PositionSideFilter>("all");
  const [posQuery, setPosQuery] = useState("");
  const [posSortMode, setPosSortMode] = useState<PositionSortMode>("pnl");

  const guardrailDraft = useMemo(
    () => ({ maxOrdersPerDay, maxDailyLoss, maxPosNotional, dedupeWindowSec, cooldownSec }),
    [maxOrdersPerDay, maxDailyLoss, maxPosNotional, dedupeWindowSec, cooldownSec],
  );
  const guardrailValidation = useMemo(
    () => parseGuardrailDraft(guardrailDraft, state.execution.startingEquity),
    [guardrailDraft, state.execution.startingEquity],
  );
  const guardrailsDirty = useMemo(
    () => isGuardrailDraftDirty(guardrailDraft, baselineGuardrails),
    [guardrailDraft, baselineGuardrails],
  );

  // Broker Graduation config drawer state
  const [configVenue, setConfigVenue] = useState<"alpaca" | "binance-testnet" | "tradier-sandbox" | null>(null);
  const [venueKey, setVenueKey] = useState("");
  const [venueSecret, setVenueSecret] = useState("");
  const [venueAccountId, setVenueAccountId] = useState("");
  const [liveAck, setLiveAck] = useState("");
  const [venueBusy, setVenueBusy] = useState(false);

  // Watch-Only 22-Broker Connect Modal
  const [watchModalOpen, setWatchModalOpen] = useState(false);
  const [watchPreselect, setWatchPreselect] = useState<string | null>(null);
  const [watchSyncing, setWatchSyncing] = useState(false);

  // Hardening: Chaos Suite + TradingView Webhook test
  const [chaosRunning, setChaosRunning] = useState(false);
  const [chaosReport, setChaosReport] = useState<ChaosSuiteReportView | null>(null);
  const [tvWebhookBusy, setTvWebhookBusy] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editPriceText, setEditPriceText] = useState("");
  const [editQtyText, setEditQtyText] = useState("");
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);
  const [orphanBusy, setOrphanBusy] = useState(false);
  const [orderSymFilter, setOrderSymFilter] = useState<string | null>(null);
  const [confirmBulkCancelSym, setConfirmBulkCancelSym] = useState<string | null>(null);
  const [bulkCanceling, setBulkCanceling] = useState(false);

  const openEditOrder = (ord: OrderView) => {
    setEditingOrderId(ord.id);
    const price = ord.limitPrice ?? ord.stopPrice ?? 0;
    setEditPriceText(price > 0 ? String(price) : "");
    setEditQtyText(ord.quantity !== undefined ? String(ord.quantity) : "");
  };

  const handleSaveOrderEdit = async (ord: OrderView) => {
    const parsedPrice = Number(editPriceText);
    const parsedQty = editQtyText.trim() ? Number(editQtyText) : undefined;
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      onToast("err", "Price must be a positive number");
      return;
    }
    if (parsedQty !== undefined && (!Number.isFinite(parsedQty) || parsedQty <= 0)) {
      onToast("err", "Quantity must be a positive number");
      return;
    }
    const patch: { limitPrice?: number; stopPrice?: number; quantity?: number } = {};
    if (ord.type === "limit" || ord.type === "stop_limit") patch.limitPrice = parsedPrice;
    else patch.stopPrice = parsedPrice;
    if (parsedQty !== undefined) patch.quantity = parsedQty;
    setOrderBusyId(ord.id);
    try {
      const res = await api.modifyOrder(ord.id, patch);
      if (!res.ok) {
        onToast("err", res.error ?? "Failed to modify order");
        return;
      }
      onToast("ok", `Updated ${ord.symbol} ${ord.clientOrderId?.endsWith(":tp") ? "TP" : ord.clientOrderId?.endsWith(":sl") ? "SL" : ord.type.toUpperCase()} -> $${parsedPrice}`);
      setEditingOrderId(null);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setOrderBusyId(null);
    }
  };

  const handleCancelLeg = async (ord: OrderView) => {
    setOrderBusyId(ord.id);
    try {
      await api.cancelOrder(ord.id);
      onToast("warn", `Canceled ${ord.symbol} ${ord.clientOrderId?.endsWith(":tp") ? "TP" : ord.clientOrderId?.endsWith(":sl") ? "SL" : ord.type.toUpperCase()} leg`);
      if (editingOrderId === ord.id) setEditingOrderId(null);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setOrderBusyId(null);
    }
  };

  const handleCancelOrphanedLegs = async (orphans: readonly OrderView[]) => {
    if (orphans.length === 0 || orphanBusy) return;
    setOrphanBusy(true);
    let canceled = 0;
    try {
      for (const ord of orphans) {
        try {
          await api.cancelOrder(ord.id);
          canceled += 1;
        } catch {
          // continue canceling remaining orphan legs
        }
      }
      if (canceled > 0) {
        onToast("warn", `${t("exec.brk.canceledOrphans")} (${canceled}/${orphans.length})`);
      } else {
        onToast("err", t("exec.brk.cancelErr"));
      }
      await onRefresh();
    } finally {
      setOrphanBusy(false);
    }
  };

  const handleBulkCancelSymbol = async (symbol: string) => {
    const targets = filterWorkingOrders(state.execution.openOrders, symbol);
    if (targets.length === 0) {
      setConfirmBulkCancelSym(null);
      return;
    }
    setBulkCanceling(true);
    let okCount = 0;
    let failCount = 0;
    for (const ord of targets) {
      try {
        await api.cancelOrder(ord.id);
        okCount += 1;
      } catch {
        failCount += 1;
      }
    }
    setBulkCanceling(false);
    setConfirmBulkCancelSym(null);
    setOrderSymFilter(null);
    if (failCount > 0) {
      onToast("err", `${t("exec.ord.cancelPartialErr")}: ${okCount}/${targets.length} (${symbol})`);
    } else {
      onToast("warn", `${t("exec.ord.canceledToast")}: ${okCount} (${symbol})`);
    }
    await onRefresh();
  };

  const tvWebhookUrl = `${window.location.origin}/api/webhooks/tradingview`;
  const tvSamplePayload = JSON.stringify(
    {
      action: "{{strategy.order.action}}",
      symbol: "{{ticker}}",
      notional: 2500,
      price: "{{close}}",
      comment: "TradingView Alert",
    },
    null,
    2,
  );

  const isPaused = state.execution.status.pausedEndpoints.length > 0;
  const killOn = state.execution.status.killSwitch.on;
  const activeVenueId: ExecutionVenueId = state.execution.activeVenueId ?? "simulator";
  const venues: ExecutionVenueView[] = state.execution.venues ?? [];
  const watchAccounts = state.execution.watchAccounts ?? [];
  const venueMatrix = useMemo(() => buildVenueCapabilityMatrix(venues), [venues]);
  const fillAudit = useMemo(
    () => computeFillLatencyAudit(state.execution.signals),
    [state.execution.signals],
  );
  const endpointAudit = useMemo(
    () => computeEndpointAudit(state.execution.signals, 6),
    [state.execution.signals],
  );
  const graduation = useMemo(
    () =>
      evaluateBrokerGraduation({
        closedTrades: state.journal.metrics.closedTrades,
        wins: state.journal.metrics.wins,
        profitFactor: state.journal.metrics.profitFactor,
        profitFactorIsInfinite: state.journal.metrics.profitFactorIsInfinite,
        edgeScore: state.journal.edgeScore.score,
        dailyLossPctUsed: state.risk.hud.dailyLossPctUsed,
        maxLossPctUsed: state.risk.hud.maxLossPctUsed,
        breached: state.risk.hud.breached,
        killSwitchOn: killOn,
        pausedEndpointsCount: state.execution.status.pausedEndpoints.length,
        maxDailyLoss: g.maxDailyLoss,
        noDailyLossLimit: g.noDailyLossLimit,
        maxPositionNotional: g.maxPositionSize?.notional,
        unlimitedPositionSize: g.unlimitedPositionSize,
      }),
    [
      state.journal.metrics.closedTrades,
      state.journal.metrics.wins,
      state.journal.metrics.profitFactor,
      state.journal.metrics.profitFactorIsInfinite,
      state.journal.edgeScore.score,
      state.risk.hud.dailyLossPctUsed,
      state.risk.hud.maxLossPctUsed,
      state.risk.hud.breached,
      killOn,
      state.execution.status.pausedEndpoints.length,
      g.maxDailyLoss,
      g.noDailyLossLimit,
      g.maxPositionSize?.notional,
      g.unlimitedPositionSize,
    ],
  );
  const execAudit = useMemo(
    () =>
      computeExecutionAudit({
        trades: state.journal.trades,
        grossPnl: state.journal.metrics.grossPnl,
        netPnl: state.journal.metrics.netPnl,
        fees: state.journal.metrics.fees,
        startingEquity: state.execution.startingEquity,
        currentEquity: state.execution.equity.equity,
      }),
    [
      state.journal.trades,
      state.journal.metrics.grossPnl,
      state.journal.metrics.netPnl,
      state.journal.metrics.fees,
      state.execution.startingEquity,
      state.execution.equity.equity,
    ],
  );
  const liveAckRequired =
    configVenue === "alpaca" && venueKey.trim().length > 0 && !venueKey.trim().startsWith("PK");
  const expectedAck =
    state.execution.liveAcknowledgementSentence ?? "I understand this places real orders with real money";

  const handleResetGuardrails = () => {
    setMaxOrdersPerDay(baselineGuardrails.maxOrdersPerDay);
    setMaxDailyLoss(baselineGuardrails.maxDailyLoss);
    setMaxPosNotional(baselineGuardrails.maxPosNotional);
    setDedupeWindowSec(baselineGuardrails.dedupeWindowSec);
    setCooldownSec(baselineGuardrails.cooldownSec);
  };

  const handleSaveGuardrails = async () => {
    if (!guardrailValidation.valid || !guardrailValidation.parsed) return;
    setSavingRails(true);
    try {
      await api.updateGuardrails(guardrailValidation.parsed as unknown as Record<string, unknown>);
      onToast("ok", t("exec.railsSaved"));
      await onRefresh();
    } catch (e) {
      onToast("err", `${t("exec.railsSaveErr")}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSavingRails(false);
    }
  };

  const openVenueConfig = (id: "alpaca" | "binance-testnet" | "tradier-sandbox") => {
    setConfigVenue(id);
    setVenueKey("");
    setVenueSecret("");
    setVenueAccountId("");
    setLiveAck("");
  };

  const handleSaveVenue = async (activate: boolean) => {
    if (!configVenue) return;
    setVenueBusy(true);
    try {
      const credentials: Record<string, string> =
        configVenue === "tradier-sandbox"
          ? { accessToken: venueKey.trim(), ...(venueAccountId.trim() ? { accountId: venueAccountId.trim() } : {}) }
          : { apiKey: venueKey.trim(), apiSecret: venueSecret.trim() };

      const res = await api.configureExecutionVenue({
        venueId: configVenue,
        credentials,
        ...(liveAck.trim() ? { acknowledgeLiveTrading: liveAck.trim() } : {}),
        activate,
      });
      if (!res.ok) {
        onToast("err", res.error ?? "Failed to configure broker venue");
        return;
      }
      onToast(
        "ok",
        activate
          ? `Graduated active execution to ${configVenue} (all 9 guardrails remain active)`
          : `Saved encrypted credentials for ${configVenue}`,
      );
      setConfigVenue(null);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setVenueBusy(false);
    }
  };

  const handleSwitchVenue = async (venueId: ExecutionVenueId) => {
    setVenueBusy(true);
    try {
      const res = await api.setActiveExecutionVenue(venueId);
      if (!res.ok) {
        onToast("err", res.error ?? "Failed to switch execution venue");
        return;
      }
      onToast("ok", `Active execution venue switched to ${venueId}`);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setVenueBusy(false);
    }
  };

  const handleTestVenue = async (venueId: ExecutionVenueId) => {
    setVenueBusy(true);
    try {
      const res = await api.testExecutionVenue(venueId);
      if (res.ok) {
        onToast(
          "ok",
          `${venueId} (${res.environment}) reachable in ${res.latencyMs}ms${
            res.equity ? ` • Equity $${res.equity.equity.toLocaleString()} ${res.equity.currency}` : ""
          }`,
        );
      } else {
        onToast("err", `${venueId} test failed: ${res.error ?? "unknown error"}`);
      }
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setVenueBusy(false);
    }
  };

  const handleRunChaos = async () => {
    setChaosRunning(true);
    try {
      const report = await api.runChaosTests();
      setChaosReport(report);
      onToast(
        report.ok ? "ok" : "err",
        `Safety & Chaos Suite: ${report.passedCount}/${report.totalCount} passed in ${report.totalDurationMs}ms`,
      );
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setChaosRunning(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Top Summary Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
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

          <GuardrailsFormPanel
            guardrailsDirty={guardrailsDirty}
            guardrailValidation={guardrailValidation}
            savingRails={savingRails}
            maxOrdersPerDay={maxOrdersPerDay}
            setMaxOrdersPerDay={setMaxOrdersPerDay}
            maxDailyLoss={maxDailyLoss}
            setMaxDailyLoss={setMaxDailyLoss}
            maxPosNotional={maxPosNotional}
            setMaxPosNotional={setMaxPosNotional}
            dedupeWindowSec={dedupeWindowSec}
            setDedupeWindowSec={setDedupeWindowSec}
            cooldownSec={cooldownSec}
            setCooldownSec={setCooldownSec}
            handleResetGuardrails={handleResetGuardrails}
            handleSaveGuardrails={handleSaveGuardrails}
          />
        </div>

        <OcoBracketManager
          state={state}
          activeVenueId={activeVenueId}
          posSideFilter={posSideFilter}
          setPosSideFilter={setPosSideFilter}
          posQuery={posQuery}
          setPosQuery={setPosQuery}
          posSortMode={posSortMode}
          setPosSortMode={setPosSortMode}
          editingOrderId={editingOrderId}
          setEditingOrderId={setEditingOrderId}
          editPriceText={editPriceText}
          setEditPriceText={setEditPriceText}
          editQtyText={editQtyText}
          setEditQtyText={setEditQtyText}
          orderBusyId={orderBusyId}
          openEditOrder={openEditOrder}
          handleSaveOrderEdit={handleSaveOrderEdit}
          handleCancelLeg={handleCancelLeg}
          orphanBusy={orphanBusy}
          handleCancelOrphanedLegs={handleCancelOrphanedLegs}
          orderSymFilter={orderSymFilter}
          setOrderSymFilter={setOrderSymFilter}
          confirmBulkCancelSym={confirmBulkCancelSym}
          setConfirmBulkCancelSym={setConfirmBulkCancelSym}
          bulkCanceling={bulkCanceling}
          handleBulkCancelSymbol={handleBulkCancelSymbol}
          onRefresh={onRefresh}
          onToast={onToast}
        />

        {/* Wave 15: Realized Fee Drag & Fill Efficiency Audit Card */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-slate-100">{t("exec.audit.title")}</span>
                <span
                  className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                    execAudit.tier === "optimal"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : execAudit.tier === "moderate"
                        ? "bg-amber-500/20 text-amber-300"
                        : execAudit.tier === "no_data"
                          ? "bg-slate-800 text-slate-400"
                          : "bg-rose-500/20 text-rose-300"
                  }`}
                >
                  {t(`exec.audit.tier.${execAudit.tier}`)}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">{t("exec.audit.subtitle")}</p>
            </div>
            <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] tabular-nums text-slate-400">
              {execAudit.closedTradesCount} closed · {execAudit.totalFills} fills · {execAudit.equityReturnPct >= 0 ? "+" : ""}{execAudit.equityReturnPct.toFixed(2)}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("exec.audit.totalFees")}</div>
              <div className="mt-0.5 font-bold text-amber-300">${execAudit.totalFees.toFixed(2)}</div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("exec.audit.feeDrag")}</div>
              <div
                className={`mt-0.5 font-bold ${
                  execAudit.feeDragInfinite || (execAudit.feeDragPct ?? 0) > 35
                    ? "text-rose-400"
                    : (execAudit.feeDragPct ?? 0) > 15
                      ? "text-amber-300"
                      : "text-emerald-400"
                }`}
              >
                {execAudit.feeDragInfinite ? "∞" : execAudit.feeDragPct !== null ? `${execAudit.feeDragPct.toFixed(1)}%` : "—"}
              </div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("exec.audit.netEff")}</div>
              <div
                className={`mt-0.5 font-bold ${
                  execAudit.netEfficiencyPct === null
                    ? "text-slate-400"
                    : execAudit.netEfficiencyPct >= 80
                      ? "text-emerald-400"
                      : execAudit.netEfficiencyPct >= 60
                        ? "text-amber-300"
                        : "text-rose-400"
                }`}
              >
                {execAudit.netEfficiencyPct !== null ? `${execAudit.netEfficiencyPct.toFixed(1)}%` : "—"}
              </div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("exec.audit.avgFill")}</div>
              <div className="mt-0.5 font-bold text-slate-100">${Math.round(execAudit.avgFillNotional).toLocaleString()}</div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("exec.audit.effBps")}</div>
              <div className="mt-0.5 font-bold text-cyan-300">
                {execAudit.effectiveFeeBps.toFixed(2)} / {execAudit.expectedFeeBps.toFixed(1)} bp
              </div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("exec.audit.volume")}</div>
              <div className="mt-0.5 font-bold text-slate-200">${Math.round(execAudit.totalVolumeNotional).toLocaleString()}</div>
            </div>
          </div>

          {execAudit.netEfficiencyPct !== null && (
            <div className="mt-3">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all ${
                    execAudit.netEfficiencyPct >= 80
                      ? "bg-emerald-400"
                      : execAudit.netEfficiencyPct >= 60
                        ? "bg-amber-400"
                        : "bg-rose-500"
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, execAudit.netEfficiencyPct))}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <VenuesGraduationPanel
          state={state}
          venues={venues}
          watchAccounts={watchAccounts}
          venueMatrix={venueMatrix}
          graduation={graduation}
          configVenue={configVenue}
          setConfigVenue={setConfigVenue}
          venueKey={venueKey}
          setVenueKey={setVenueKey}
          venueSecret={venueSecret}
          setVenueSecret={setVenueSecret}
          venueAccountId={venueAccountId}
          setVenueAccountId={setVenueAccountId}
          liveAck={liveAck}
          setLiveAck={setLiveAck}
          liveAckRequired={liveAckRequired}
          expectedAck={expectedAck}
          venueBusy={venueBusy}
          openVenueConfig={openVenueConfig}
          handleSaveVenue={handleSaveVenue}
          handleSwitchVenue={handleSwitchVenue}
          handleTestVenue={handleTestVenue}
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
      </div>

      {watchModalOpen && (
        <BrokerConnectPanel
          brokers={state.execution.brokers}
          initialBrokerId={watchPreselect}
          onClose={() => setWatchModalOpen(false)}
          onConnected={onRefresh}
          onToast={onToast}
        />
      )}
    </div>
  );
}
