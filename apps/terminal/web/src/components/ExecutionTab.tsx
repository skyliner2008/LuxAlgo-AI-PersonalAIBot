import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Copy,
  Eye,
  FlaskConical,
  KeyRound,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Webhook,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import { evaluateBrokerGraduation } from "../brokerGraduation";
import { formatLatencyCompact } from "../agentMetrics";
import { computeFillLatencyAudit } from "../fillLatencyAudit";
import { computePositionRiskAudit } from "../positionRiskAudit";
import { computeOrderMixAudit } from "../orderMixAudit";
import { computeExecCapBar } from "../execCapBar";
import { auditExecutionBrackets } from "../execBracketAudit";
import { computeExecFillQuality, formatSlippageBps } from "../execFillQuality";
import { computeOpenOrderGaps, formatRestingAge } from "../execOpenOrderGap";
import { computeLongShortExposure } from "../execLongShortExposure";
import { analyzeExecPnlDrivers } from "../execPnlDriver";
import { auditExecVenueCosts } from "../execVenueCostAudit";
import { computeExecPositionAges } from "../execPositionAge";
import { computeExecSideFillRatio } from "../execSideFillRatio";
import { computeExecPartialFillAudit } from "../execPartialFillAudit";
import { CollapsibleAuditSection } from "./CollapsibleAuditSection";
import { computeEndpointAudit } from "../execEndpointAudit";
import { buildVenueCapabilityMatrix } from "../venueMatrix";
import { computeExecutionAudit } from "../executionAudit";
import {
  classifyWorkingOrderKind,
  countOrdersByKind,
  filterWorkingOrders,
  groupOrdersBySymbol,
  summarizeOrderNotional,
} from "../ordersFilter";
import {
  countPositionsBySide,
  filterAndSortPositions,
  summarizeFilteredPositions,
  type PositionSideFilter,
  type PositionSortMode,
} from "../executionFilter";
import {
  NOTIONAL_PRESETS,
  draftFromGuardrails,
  formatPresetLabel,
  isGuardrailDraftDirty,
  parseGuardrailDraft,
} from "../guardrailValidation";
import { useI18n } from "../i18n";
import type { ChaosSuiteReportView, ExecutionVenueId, ExecutionVenueView, GlobalAppState, OrderView } from "../types";
import { BrokerConnectPanel } from "./BrokerConnectPanel";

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

          {/* Guardrails Editor */}
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-100">{t("exec.guardrailsTitle")}</h3>
                {guardrailsDirty && (
                  <span className="shrink-0 whitespace-nowrap rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/40">
                    {t("exec.dirtyBadge")}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {guardrailsDirty && (
                  <button
                    type="button"
                    onClick={handleResetGuardrails}
                    className="shrink-0 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  >
                    {t("exec.resetRails")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!guardrailValidation.valid || !guardrailsDirty || savingRails}
                  onClick={() => void handleSaveGuardrails()}
                  className="shrink-0 whitespace-nowrap rounded bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {savingRails ? t("exec.savingRails") : t("exec.saveRails")}
                </button>
              </div>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
              <label className="text-slate-400">
                {t("exec.maxOrdersDay")}
                <input
                  type="number"
                  value={maxOrdersPerDay}
                  onChange={(e) => setMaxOrdersPerDay(e.target.value)}
                  className={`mt-0.5 w-full rounded border bg-[#090c13] px-2 py-1 font-mono text-slate-100 focus:outline-none ${
                    guardrailValidation.errors.maxOrdersPerDay
                      ? "border-rose-500/80 focus:border-rose-400"
                      : "border-slate-700 focus:border-emerald-500"
                  }`}
                />
                {guardrailValidation.errors.maxOrdersPerDay && (
                  <span className="mt-0.5 block text-[10px] text-rose-400">
                    {t(`exec.err.${guardrailValidation.errors.maxOrdersPerDay}`)}
                  </span>
                )}
              </label>
              <label className="text-slate-400">
                {t("exec.maxDailyLoss")}
                <input
                  type="number"
                  value={maxDailyLoss}
                  onChange={(e) => setMaxDailyLoss(e.target.value)}
                  className={`mt-0.5 w-full rounded border bg-[#090c13] px-2 py-1 font-mono text-slate-100 focus:outline-none ${
                    guardrailValidation.errors.maxDailyLoss
                      ? "border-rose-500/80 focus:border-rose-400"
                      : "border-slate-700 focus:border-emerald-500"
                  }`}
                />
                {guardrailValidation.errors.maxDailyLoss && (
                  <span className="mt-0.5 block text-[10px] text-rose-400">
                    {t(`exec.err.${guardrailValidation.errors.maxDailyLoss}`)}
                  </span>
                )}
              </label>
              <label className="text-slate-400">
                {t("exec.maxPosNotional")}
                <input
                  type="number"
                  value={maxPosNotional}
                  onChange={(e) => setMaxPosNotional(e.target.value)}
                  className={`mt-0.5 w-full rounded border bg-[#090c13] px-2 py-1 font-mono text-slate-100 focus:outline-none ${
                    guardrailValidation.errors.maxPosNotional
                      ? "border-rose-500/80 focus:border-rose-400"
                      : "border-slate-700 focus:border-emerald-500"
                  }`}
                />
                {guardrailValidation.errors.maxPosNotional && (
                  <span className="mt-0.5 block text-[10px] text-rose-400">
                    {t(`exec.err.${guardrailValidation.errors.maxPosNotional}`)}
                  </span>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-slate-500">{t("exec.presetsLabel")}</span>
                  {NOTIONAL_PRESETS.map((preset) => {
                    const active = Number(maxPosNotional.trim()) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMaxPosNotional(String(preset))}
                        className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                          active
                            ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50"
                            : "bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-slate-200"
                        }`}
                      >
                        {formatPresetLabel(preset)}
                      </button>
                    );
                  })}
                </div>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="text-slate-400">
                  {t("exec.dedupe")}
                  <input
                    type="number"
                    value={dedupeWindowSec}
                    onChange={(e) => setDedupeWindowSec(e.target.value)}
                    className={`mt-0.5 w-full rounded border bg-[#090c13] px-1.5 py-1 font-mono text-slate-100 focus:outline-none ${
                      guardrailValidation.errors.dedupeWindowSec
                        ? "border-rose-500/80 focus:border-rose-400"
                        : "border-slate-700 focus:border-emerald-500"
                    }`}
                  />
                  {guardrailValidation.errors.dedupeWindowSec && (
                    <span className="mt-0.5 block text-[10px] text-rose-400">
                      {t(`exec.err.${guardrailValidation.errors.dedupeWindowSec}`)}
                    </span>
                  )}
                </label>
                <label className="text-slate-400">
                  {t("exec.cooldown")}
                  <input
                    type="number"
                    value={cooldownSec}
                    onChange={(e) => setCooldownSec(e.target.value)}
                    className={`mt-0.5 w-full rounded border bg-[#090c13] px-1.5 py-1 font-mono text-slate-100 focus:outline-none ${
                      guardrailValidation.errors.cooldownSec
                        ? "border-rose-500/80 focus:border-rose-400"
                        : "border-slate-700 focus:border-emerald-500"
                    }`}
                  />
                  {guardrailValidation.errors.cooldownSec && (
                    <span className="mt-0.5 block text-[10px] text-rose-400">
                      {t(`exec.err.${guardrailValidation.errors.cooldownSec}`)}
                    </span>
                  )}
                </label>
              </div>
            </div>
            {guardrailValidation.warnings.includes("highDailyLoss") && (
              <div className="mt-2 rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[10.5px] text-amber-200">
                {t("exec.warn.highDailyLoss")}
              </div>
            )}
          </div>
        </div>

        {/* Wave 2: Open Positions & OCO Bracket Leg Manager + Fee Breakdown */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <ShieldCheck className="h-4 w-4 text-cyan-400" />
                {t("exec.ocoTitle")}
              </h3>
              <p className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                {t("exec.ocoFees")}: Gross {state.journal.metrics.grossPnl >= 0 ? "+" : ""}${state.journal.metrics.grossPnl.toFixed(2)} · Fees ${state.journal.metrics.fees.toFixed(2)} · Net{" "}
                <span className={state.journal.metrics.netPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                  {state.journal.metrics.netPnl >= 0 ? "+" : ""}${state.journal.metrics.netPnl.toFixed(2)}
                </span>
              </p>
            </div>
            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
              {state.execution.positions.length} Pos · {state.execution.openOrders.length} Legs
            </span>
          </div>

          {state.execution.positions.length === 0 && state.execution.openOrders.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
              {t("exec.ocoEmpty")}
            </div>
          ) : (() => {
            const sideCounts = countPositionsBySide(state.execution.positions);
            const filteredPositions = filterAndSortPositions(
              state.execution.positions,
              posSideFilter,
              posQuery,
              posSortMode,
            );
            const posSummary = summarizeFilteredPositions(filteredPositions);
            const posRisk = computePositionRiskAudit(state.execution.positions, state.execution.openOrders);
            const orderMix = computeOrderMixAudit(state.execution.positions, state.execution.openOrders);
            const execCap = computeExecCapBar({
              openNotionalUsd: posRisk.totalNotionalUsd,
              maxPositionNotional: g.maxPositionSize?.notional,
              unlimitedPositionSize: g.unlimitedPositionSize,
              killSwitchOn: state.execution.status.killSwitch.on,
            });
            const bracketAudit = auditExecutionBrackets(
              state.execution.positions,
              state.execution.openOrders,
            );
            const fillQuality = computeExecFillQuality(state.execution.recentOrders);
            const openOrderGaps = computeOpenOrderGaps(
              state.execution.openOrders,
              state.market.ticks,
              state.execution.positions,
            );
            const dirExposure = computeLongShortExposure(state.execution.positions);
            const pnlDrivers = analyzeExecPnlDrivers(state.execution.positions);
            const venueCosts = auditExecVenueCosts(state.execution.recentOrders);
            const posAges = computeExecPositionAges(
              state.execution.positions,
              state.execution.recentOrders,
            );
            const sideFill = computeExecSideFillRatio(state.execution.recentOrders);
            const partialAudit = computeExecPartialFillAudit(state.execution.recentOrders);
            return (
              <div className="space-y-2.5">
                {posRisk.positionCount > 0 && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 font-mono text-[10.5px] tabular-nums ${
                      posRisk.unprotectedCount > 0
                        ? "border-amber-500/45 bg-amber-950/20 text-amber-100"
                        : "border-slate-800/80 bg-[#090c13] text-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("exec.posRisk.title")} ({posRisk.positionCount})
                      </span>
                      <span>
                        <span className="text-slate-500">{t("exec.posRisk.exposure")}: </span>
                        <strong className="text-slate-100">${Math.round(posRisk.totalNotionalUsd).toLocaleString()}</strong>
                      </span>
                      <span>
                        <span className="text-slate-500">{t("exec.posRisk.slRisk")}: </span>
                        <strong className="text-cyan-300">${Math.round(posRisk.totalRiskToSlUsd).toLocaleString()}</strong>
                      </span>
                      <span>
                        <span className="text-slate-500">{t("exec.posRisk.rr")}: </span>
                        <strong className="text-emerald-300">
                          {posRisk.weightedRewardRiskRatio !== null ? `1:${posRisk.weightedRewardRiskRatio.toFixed(1)}` : "—"}
                        </strong>
                      </span>
                    </div>
                    {posRisk.unprotectedCount > 0 ? (
                      <span
                        className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-300"
                        title={posRisk.unprotectedSymbols.join(", ")}
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        {t("exec.posRisk.noSl")} ({posRisk.unprotectedCount})
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-300">
                        {t("exec.posRisk.allProtected")}
                      </span>
                    )}
                  </div>
                )}
                {(orderMix.kindMix.total > 0 || orderMix.symbolShares.length > 0) && (
                  <div
                    className={`flex flex-col gap-1.5 rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      orderMix.hasOverweightWarning
                        ? "border-amber-500/35 bg-amber-500/5"
                        : "border-slate-800/80 bg-[#0b1019]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                          {t("exec.mix.title")}
                        </span>
                        <span className="text-slate-500">
                          {t("exec.mix.orders")}:{" "}
                          <strong className="text-slate-200">{orderMix.kindMix.total}</strong>
                        </span>
                        {orderMix.kindMix.total === 0 ? (
                          <span className="text-slate-500">· {t("exec.mix.noWorking")}</span>
                        ) : (
                          <>
                            {orderMix.kindMix.market > 0 && (
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-slate-200">
                                MKT {orderMix.kindMix.market}
                              </span>
                            )}
                            {orderMix.kindMix.limit > 0 && (
                              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                                LMT {orderMix.kindMix.limit}
                              </span>
                            )}
                            {orderMix.kindMix.stop > 0 && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                STP {orderMix.kindMix.stop}
                              </span>
                            )}
                            {orderMix.kindMix.tp > 0 && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                                TP {orderMix.kindMix.tp}
                              </span>
                            )}
                            {orderMix.kindMix.sl > 0 && (
                              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                                SL {orderMix.kindMix.sl}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      {orderMix.symbolShares.length > 0 && (
                        orderMix.hasOverweightWarning ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-200">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {t("exec.mix.overweight")} ({orderMix.overweightCount})
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-300">
                            {t("exec.mix.balanced")}
                          </span>
                        )
                      )}
                    </div>
                    {orderMix.symbolShares.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[9.5px]">
                        <span className="text-slate-500">{t("exec.mix.concentration")}:</span>
                        {orderMix.symbolShares.slice(0, 4).map((row) => (
                          <span
                            key={row.symbol}
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              row.overweight
                                ? "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30"
                                : "bg-slate-800/80 text-slate-300"
                            }`}
                          >
                            {row.symbol} {row.sharePct.toFixed(1)}%
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div
                  className={`rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                    execCap.tier === "over_cap"
                      ? "border-rose-500/40 bg-rose-500/5"
                      : execCap.tier === "near_cap"
                        ? "border-amber-500/35 bg-amber-500/5"
                        : "border-slate-800/80 bg-[#0b1019]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("exec.cap.title")}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          execCap.tier === "over_cap"
                            ? "bg-rose-500/20 text-rose-300"
                            : execCap.tier === "near_cap"
                              ? "bg-amber-500/20 text-amber-200"
                              : execCap.tier === "safe"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {execCap.tier === "over_cap"
                          ? t("exec.cap.over")
                          : execCap.tier === "near_cap"
                            ? t("exec.cap.near")
                            : execCap.tier === "safe"
                              ? t("exec.cap.safe")
                              : t("exec.cap.unlimited")}
                      </span>
                    </div>
                    {execCap.capped && execCap.capUsd !== null && execCap.utilizationPct !== null ? (
                      <div className="flex flex-wrap items-center gap-2 text-[10px]">
                        <span className="text-slate-300">
                          ${Math.round(execCap.openNotionalUsd).toLocaleString()} / ${Math.round(execCap.capUsd).toLocaleString()}{" "}
                          <strong className="text-slate-100">({execCap.utilizationPct.toFixed(0)}%)</strong>
                        </span>
                        {execCap.overageUsd > 0 ? (
                          <span className="font-bold text-rose-300">
                            {t("exec.cap.overage")}: +${Math.round(execCap.overageUsd).toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            {t("exec.cap.remaining")}:{" "}
                            <strong className="text-emerald-300">
                              ${Math.round(execCap.remainingUsd ?? 0).toLocaleString()}
                            </strong>
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-400">
                        ${Math.round(execCap.openNotionalUsd).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {execCap.capped && (
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          execCap.tier === "over_cap"
                            ? "bg-rose-400"
                            : execCap.tier === "near_cap"
                              ? "bg-amber-400"
                              : "bg-emerald-400"
                        }`}
                        style={{ width: `${execCap.barPct.toFixed(1)}%` }}
                      />
                    </div>
                  )}
                </div>
                {(bracketAudit.hasIssues || bracketAudit.positionAudits.length > 0) && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      bracketAudit.orphanedCount > 0
                        ? "border-rose-500/45 bg-rose-500/5 text-rose-200"
                        : bracketAudit.hasIssues
                          ? "border-amber-500/40 bg-amber-500/5 text-amber-100"
                          : "border-emerald-500/25 bg-[#090c13] text-emerald-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("exec.brk.title")}
                      </span>
                      {!bracketAudit.hasIssues ? (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                          {t("exec.brk.allComplete")} ({bracketAudit.completeCount})
                        </span>
                      ) : (
                        <>
                          {bracketAudit.orphanedCount > 0 && (
                            <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                              {t("exec.brk.orphaned")} {bracketAudit.orphanedCount}
                            </span>
                          )}
                          {bracketAudit.tpOnlyCount > 0 && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                              {t("exec.brk.tpOnly")} {bracketAudit.tpOnlyCount}
                            </span>
                          )}
                          {bracketAudit.slOnlyCount > 0 && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                              {t("exec.brk.slOnly")} {bracketAudit.slOnlyCount}
                            </span>
                          )}
                          {bracketAudit.unbracketedCount > 0 && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
                              {t("exec.brk.none")} {bracketAudit.unbracketedCount}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    {bracketAudit.orphanedCount > 0 && (
                      <button
                        type="button"
                        disabled={orphanBusy}
                        onClick={() => void handleCancelOrphanedLegs(bracketAudit.orphanedOrders)}
                        className="shrink-0 whitespace-nowrap rounded border border-rose-500/45 bg-rose-500/15 px-2 py-0.5 text-[9.5px] font-bold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
                      >
                        {orphanBusy ? "…" : `${t("exec.brk.cancelOrphans")} (${bracketAudit.orphanedCount})`}
                      </button>
                    )}
                  </div>
                )}
                <CollapsibleAuditSection
                  storageKey="luxalgo.exec.deepAudit"
                  title={t("exec.deepAudit.title")}
                  count={8}
                >
                {fillQuality.terminalOrders > 0 && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      fillQuality.tier === "degraded"
                        ? "border-rose-500/45 bg-rose-500/5 text-rose-200"
                        : fillQuality.tier === "caution"
                          ? "border-amber-500/40 bg-amber-500/5 text-amber-100"
                          : "border-slate-800/80 bg-[#090c13] text-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("exec.fq.title")} ({fillQuality.terminalOrders})
                      </span>
                      <span className="text-emerald-300">
                        {t("exec.fq.filled")} {fillQuality.fillRatePct?.toFixed(0) ?? 0}% ({fillQuality.filledCount})
                      </span>
                      <span className="text-slate-400">
                        {t("exec.fq.canceled")} {fillQuality.cancelRatePct?.toFixed(0) ?? 0}% ({fillQuality.canceledCount})
                      </span>
                      <span className={fillQuality.rejectedCount > 0 ? "font-bold text-rose-300" : "text-slate-400"}>
                        {t("exec.fq.rejected")} {fillQuality.rejectRatePct?.toFixed(0) ?? 0}% ({fillQuality.rejectedCount})
                      </span>
                      {fillQuality.slippageSamples > 0 && (
                        <span
                          className={
                            (fillQuality.avgSlippageBps ?? 0) > 5
                              ? "font-bold text-amber-200"
                              : "text-cyan-300"
                          }
                        >
                          {t("exec.fq.slippage")} {formatSlippageBps(fillQuality.avgSlippageBps)}
                          {fillQuality.worstSlippageBps !== null
                            ? ` (${t("exec.fq.worst")} ${formatSlippageBps(fillQuality.worstSlippageBps)})`
                            : ""}
                        </span>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                        fillQuality.tier === "degraded"
                          ? "bg-rose-500/20 text-rose-300"
                          : fillQuality.tier === "caution"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {fillQuality.tier === "degraded"
                        ? t("exec.fq.tierDegraded")
                        : fillQuality.tier === "caution"
                          ? t("exec.fq.tierCaution")
                          : t("exec.fq.tierHealthy")}
                    </span>
                  </div>
                )}
                {openOrderGaps.totalOrders > 0 && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      openOrderGaps.crossedCount > 0
                        ? "border-rose-500/45 bg-rose-500/5 text-rose-200"
                        : openOrderGaps.nearCount > 0
                          ? "border-cyan-500/40 bg-cyan-500/5 text-cyan-100"
                          : "border-slate-800/80 bg-[#090c13] text-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                        {t("exec.gap.title")} ({openOrderGaps.totalOrders})
                      </span>
                      {openOrderGaps.crossedCount > 0 && (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                          {t("exec.gap.crossed")} {openOrderGaps.crossedCount}
                        </span>
                      )}
                      {openOrderGaps.nearCount > 0 && (
                        <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                          {t("exec.gap.near")} ({openOrderGaps.nearCount})
                        </span>
                      )}
                      {openOrderGaps.closestOrder && (
                        <span className="text-slate-300">
                          {t("exec.gap.closest")}:{" "}
                          <strong className="text-slate-100">
                            {openOrderGaps.closestOrder.symbol} {openOrderGaps.closestOrder.side.toUpperCase()}{" "}
                            {openOrderGaps.closestOrder.gapPct !== null
                              ? `${openOrderGaps.closestOrder.gapPct >= 0 ? "+" : ""}${openOrderGaps.closestOrder.gapPct.toFixed(2)}%`
                              : "—"}
                          </strong>
                        </span>
                      )}
                      {openOrderGaps.noMarkCount > 0 && (
                        <span className="text-slate-500">
                          {t("exec.gap.noMark")} {openOrderGaps.noMarkCount}
                        </span>
                      )}
                    </div>
                    <span className="whitespace-nowrap text-slate-400">
                      {t("exec.gap.oldest")}:{" "}
                      <strong className="text-slate-200">{formatRestingAge(openOrderGaps.oldestAgeMs)}</strong>
                    </span>
                  </div>
                )}
                {dirExposure.grossTotalUsd > 0 && (
                  <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                        <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                          {t("exec.dir.title")}
                        </span>
                        <span className="text-emerald-300">
                          L ${Math.round(dirExposure.grossLongUsd).toLocaleString()} ({dirExposure.longCount})
                        </span>
                        <span className="text-rose-300">
                          S ${Math.round(dirExposure.grossShortUsd).toLocaleString()} ({dirExposure.shortCount})
                        </span>
                        <span>
                          {t("exec.dir.net")}:{" "}
                          <strong className={dirExposure.netExposureUsd >= 0 ? "text-emerald-300" : "text-rose-300"}>
                            {dirExposure.netExposureUsd >= 0 ? "+" : "-"}$
                            {Math.round(Math.abs(dirExposure.netExposureUsd)).toLocaleString()}
                          </strong>
                        </span>
                        <span className="text-slate-500">
                          {t("exec.dir.hedge")} {dirExposure.hedgeRatioPct.toFixed(0)}%
                        </span>
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                          dirExposure.bias === "hedged"
                            ? "bg-cyan-500/15 text-cyan-300"
                            : dirExposure.bias === "long_biased"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {dirExposure.bias === "hedged"
                          ? t("exec.dir.hedged")
                          : dirExposure.bias === "long_biased"
                            ? t("exec.dir.longBiased")
                            : t("exec.dir.shortBiased")}
                      </span>
                    </div>
                    <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${Math.min(100, Math.max(0, dirExposure.longSharePct))}%` }}
                      />
                      <div
                        className="h-full bg-rose-500"
                        style={{ width: `${Math.min(100, Math.max(0, dirExposure.shortSharePct))}%` }}
                      />
                    </div>
                  </div>
                )}
                {pnlDrivers.tier !== "flat" && (
                  <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10.5px] tabular-nums">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                        <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                          {t("exec.drv.title")}
                        </span>
                        {pnlDrivers.topContributor && (
                          <span>
                            {t("exec.drv.topWin")}:{" "}
                            <strong className="text-emerald-300">
                              {pnlDrivers.topContributor.symbol} +$
                              {Math.round(pnlDrivers.topContributor.pnlUsd).toLocaleString()}
                            </strong>{" "}
                            <span className="text-slate-500">
                              ({pnlDrivers.topContributor.absSharePct.toFixed(0)}%)
                            </span>
                          </span>
                        )}
                        {pnlDrivers.topDrag && (
                          <span>
                            {t("exec.drv.topDrag")}:{" "}
                            <strong className="text-rose-300">
                              {pnlDrivers.topDrag.symbol} -$
                              {Math.round(Math.abs(pnlDrivers.topDrag.pnlUsd)).toLocaleString()}
                            </strong>{" "}
                            <span className="text-slate-500">
                              ({pnlDrivers.topDrag.absSharePct.toFixed(0)}%)
                            </span>
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          pnlDrivers.tier === "concentrated"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {pnlDrivers.tier === "concentrated"
                          ? t("exec.drv.concentrated")
                          : t("exec.drv.balanced")}
                      </span>
                    </div>
                  </div>
                )}
                {venueCosts.totalFills > 0 && (
                  <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10.5px] tabular-nums">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                        {t("exec.vcost.title")} ({venueCosts.totalPairs})
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          venueCosts.tier === "high_cost"
                            ? "bg-rose-500/20 text-rose-300"
                            : venueCosts.tier === "moderate"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {venueCosts.tier === "high_cost"
                          ? t("exec.vcost.highCost")
                          : venueCosts.tier === "moderate"
                            ? t("exec.vcost.moderate")
                            : t("exec.vcost.efficient")}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {venueCosts.rows.map((row) => (
                        <div
                          key={`${row.symbol}:${row.venue}`}
                          className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400"
                        >
                          <span>
                            <strong className="text-slate-200">{row.symbol}</strong>{" "}
                            <span className="text-slate-500">{row.venue}</span>{" "}
                            <span className="text-slate-600">({row.fills} {t("exec.vcost.fills")})</span>
                          </span>
                          <span className="whitespace-nowrap">
                            {t("exec.vcost.slip")}{" "}
                            <strong
                              className={
                                (row.avgSlippageBps ?? 0) > 15
                                  ? "text-rose-300"
                                  : (row.avgSlippageBps ?? 0) > 5
                                    ? "text-amber-300"
                                    : "text-emerald-300"
                              }
                            >
                              {formatSlippageBps(row.avgSlippageBps)}
                            </strong>
                            {row.avgFeeBps !== null && (
                              <span className="ml-2 text-slate-500">
                                {t("exec.vcost.fee")} {row.avgFeeBps.toFixed(1)} bp
                              </span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {posAges.totalPositions > 0 && (
                  <div
                    className={`rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      posAges.tier === "aged"
                        ? "border-rose-500/40 bg-rose-950/15 text-rose-100"
                        : posAges.tier === "carry"
                          ? "border-amber-500/40 bg-amber-950/15 text-amber-100"
                          : "border-slate-800/80 bg-[#090c13] text-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-sans text-[10px] font-semibold text-slate-200">
                        {t("exec.age.title")} ({posAges.totalPositions})
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {posAges.knownCount > 0 && (
                          <span className="text-slate-400">
                            {t("exec.age.carry")}{" "}
                            <strong
                              className={
                                posAges.overnightSharePct >= 60
                                  ? "text-rose-300"
                                  : posAges.overnightSharePct >= 25
                                    ? "text-amber-300"
                                    : "text-emerald-300"
                              }
                            >
                              {posAges.overnightSharePct.toFixed(0)}%
                            </strong>
                          </span>
                        )}
                        {posAges.oldestSymbol && posAges.oldestAgeMs !== null && (
                          <span className="text-slate-400">
                            {t("exec.age.oldest")}{" "}
                            <strong className="text-slate-100">
                              {posAges.oldestSymbol} {formatRestingAge(posAges.oldestAgeMs)}
                            </strong>
                          </span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                            posAges.tier === "aged"
                              ? "bg-rose-500/20 text-rose-300"
                              : posAges.tier === "carry"
                                ? "bg-amber-500/20 text-amber-200"
                                : posAges.tier === "fresh"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-slate-700/40 text-slate-300"
                          }`}
                        >
                          {posAges.tier === "aged"
                            ? t("exec.age.aged")
                            : posAges.tier === "carry"
                              ? t("exec.age.carry")
                              : posAges.tier === "fresh"
                                ? t("exec.age.fresh")
                                : t("exec.age.unknown")}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[9.5px] text-slate-400">
                      {posAges.buckets
                        .filter((b) => b.count > 0)
                        .map((b) => (
                          <span key={b.bucket}>
                            {b.bucket === "intraday"
                              ? t("exec.age.intraday")
                              : b.bucket === "overnight"
                                ? t("exec.age.overnight")
                                : b.bucket === "multi_day"
                                  ? t("exec.age.multiDay")
                                  : t("exec.age.unknown")}{" "}
                            <strong className="text-slate-200">{b.count}</strong>{" "}
                            <span className="text-slate-500">
                              (${Math.round(b.notionalUsd).toLocaleString()})
                            </span>
                          </span>
                        ))}
                    </div>
                  </div>
                )}
                {sideFill.totalOrders > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                      <span className="font-sans text-[10px] font-semibold text-slate-200">
                        {t("exec.sfill.title")} ({sideFill.totalOrders})
                      </span>
                      <span>
                        <strong className="text-emerald-300">{t("exec.sfill.buy")}</strong>{" "}
                        {sideFill.buy.total} ({sideFill.buy.fillRatePct.toFixed(0)}%{sideFill.buy.canceled + sideFill.buy.rejected > 0 ? ` · ${sideFill.buy.canceled}c/${sideFill.buy.rejected}r` : ""})
                      </span>
                      <span>
                        <strong className="text-rose-300">{t("exec.sfill.sell")}</strong>{" "}
                        {sideFill.sell.total} ({sideFill.sell.fillRatePct.toFixed(0)}%{sideFill.sell.canceled + sideFill.sell.rejected > 0 ? ` · ${sideFill.sell.canceled}c/${sideFill.sell.rejected}r` : ""})
                      </span>
                      <span className="text-slate-500">
                        {t("exec.sfill.fill")} {sideFill.overallFillRatePct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {sideFill.fillGapAlert && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[8.5px] font-bold uppercase text-amber-200">
                          {t("exec.sfill.gapWarn")}
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                          sideFill.imbalanceTier === "buy_skew"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : sideFill.imbalanceTier === "sell_skew"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-cyan-500/15 text-cyan-300"
                        }`}
                      >
                        {sideFill.imbalanceTier === "buy_skew"
                          ? t("exec.sfill.buySkew")
                          : sideFill.imbalanceTier === "sell_skew"
                            ? t("exec.sfill.sellSkew")
                            : t("exec.sfill.balanced")}
                      </span>
                    </div>
                  </div>
                )}
                {partialAudit.tier !== "none" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                      <span className="font-sans font-semibold text-slate-300">
                        {t("exec.part.title")} ({partialAudit.activePartialCount}/{partialAudit.totalPartialCount})
                      </span>
                      <span>
                        {t("exec.part.done")}{" "}
                        <strong className="text-cyan-300">
                          {partialAudit.avgCompletionPct.toFixed(0)}%
                        </strong>
                      </span>
                      {partialAudit.residualNotionalUsd > 0 && (
                        <span>
                          {t("exec.part.resid")}{" "}
                          <strong className="text-amber-200">
                            ${Math.round(partialAudit.residualNotionalUsd).toLocaleString()}
                          </strong>
                        </span>
                      )}
                      {partialAudit.oldestAgeMs !== null && partialAudit.oldestSymbol && (
                        <span>
                          {t("exec.part.oldest")}{" "}
                          <strong className={partialAudit.stalePartial ? "text-rose-300" : "text-slate-200"}>
                            {partialAudit.oldestSymbol} {formatRestingAge(partialAudit.oldestAgeMs)}
                          </strong>
                        </span>
                      )}
                    </div>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        partialAudit.tier === "stale"
                          ? "bg-rose-500/20 text-rose-300"
                          : partialAudit.tier === "active"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-slate-700/50 text-slate-300"
                      }`}
                    >
                      {partialAudit.tier === "stale"
                        ? t("exec.part.stale")
                        : partialAudit.tier === "active"
                          ? t("exec.part.active")
                          : t("exec.part.abandoned")}
                    </span>
                  </div>
                )}
                </CollapsibleAuditSection>
                {state.execution.positions.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 text-[10.5px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          ["all", t("exec.pos.all")],
                          ["long", t("exec.pos.long")],
                          ["short", t("exec.pos.short")],
                        ] as const
                      ).map(([key, label]) => {
                        const active = posSideFilter === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setPosSideFilter(key)}
                            className={`rounded-full border px-2 py-0.5 font-medium transition ${
                              active
                                ? key === "long"
                                  ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-200"
                                  : key === "short"
                                    ? "border-rose-500/60 bg-rose-500/20 text-rose-200"
                                    : "border-cyan-500/60 bg-cyan-500/20 text-cyan-200"
                                : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {label} <span className="font-mono text-[9.5px] opacity-80">{sideCounts[key]}</span>
                          </button>
                        );
                      })}
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
                        <input
                          value={posQuery}
                          onChange={(e) => setPosQuery(e.target.value)}
                          placeholder={t("exec.pos.searchPlaceholder")}
                          className="w-32 rounded border border-slate-800 bg-[#06090f] py-0.5 pl-6 pr-5 font-mono text-[10.5px] text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/50 focus:outline-none"
                        />
                        {posQuery && (
                          <button
                            type="button"
                            onClick={() => setPosQuery("")}
                            className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums">
                      <span className="text-slate-400">
                        {t("exec.pos.exposure")}: <span className="text-slate-200">${posSummary.totalNotional.toFixed(0)}</span> ·{" "}
                        <span className={posSummary.totalUnrealizedPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {posSummary.totalUnrealizedPnl >= 0 ? "+" : ""}${posSummary.totalUnrealizedPnl.toFixed(2)}
                        </span>
                      </span>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            ["pnl", t("exec.pos.sortPnl")],
                            ["size", t("exec.pos.sortSize")],
                            ["symbol", t("exec.pos.sortSymbol")],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setPosSortMode(mode)}
                            className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                              posSortMode === mode
                                ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-200"
                                : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {state.execution.positions.length > 0 && filteredPositions.length === 0 ? (
                  <div className="rounded border border-dashed border-slate-800 py-4 text-center text-xs text-slate-400">
                    <div>{t("exec.pos.emptyFiltered")}</div>
                    <button
                      type="button"
                      onClick={() => {
                        setPosSideFilter("all");
                        setPosQuery("");
                      }}
                      className="mt-1.5 rounded border border-slate-700 px-2.5 py-0.5 text-[10.5px] text-slate-300 hover:text-white"
                    >
                      {t("exec.pos.reset")}
                    </button>
                  </div>
                ) : (
                  filteredPositions.map((pos) => {
                const posSym = pos.symbol.toUpperCase();
                const legs = state.execution.openOrders.filter((o) => o.symbol.toUpperCase() === posSym);
                const estEntryFee = Math.abs(pos.quantity * pos.averageEntryPrice) * 0.0004;
                const estExitFee = Math.abs(pos.quantity * pos.currentPrice) * 0.0004;
                const pxDec = pos.currentPrice > 0 && pos.currentPrice < 10 ? 5 : 2;
                return (
                  <div key={pos.symbol} className="rounded-lg border border-slate-800 bg-[#090c13] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            pos.quantity > 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {pos.quantity > 0 ? "LONG" : "SHORT"}
                        </span>
                        <span className="font-bold text-slate-100">{pos.symbol}</span>
                        <span className="text-slate-300">
                          {Math.abs(pos.quantity)} @ ${pos.averageEntryPrice.toFixed(pxDec)}
                        </span>
                        <span className="text-slate-500">→ ${pos.currentPrice.toFixed(pxDec)}</span>
                        <span className={pos.unrealizedPnl >= 0 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                          {pos.unrealizedPnl >= 0 ? "+" : ""}${pos.unrealizedPnl.toFixed(2)} ({pos.unrealizedPnlPct.toFixed(2)}%)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {t("exec.ocoEstTaker")}: ${estEntryFee.toFixed(2)} / ${estExitFee.toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.placeOrder({ action: "close", symbol: pos.symbol });
                            onToast(res.ok ? "ok" : "err", res.ok ? `Closed ${pos.symbol}` : (res.error ?? "Close failed"));
                            await onRefresh();
                          }}
                          className="rounded bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-semibold text-rose-300 hover:bg-rose-500/30"
                        >
                          {t("exec.ocoClosePos")}
                        </button>
                      </div>
                    </div>

                    {legs.length > 0 && (
                      <div className="mt-2 space-y-1.5 border-t border-slate-800/80 pt-2">
                        {legs.map((ord) => {
                          const isTp = Boolean(ord.clientOrderId?.endsWith(":tp")) || ord.type === "limit";
                          const isSl = Boolean(ord.clientOrderId?.endsWith(":sl")) || ord.type === "stop" || ord.type === "stop_limit";
                          const legTag = ord.clientOrderId?.endsWith(":tp") ? "TP" : ord.clientOrderId?.endsWith(":sl") ? "SL" : ord.type.toUpperCase();
                          const level = ord.limitPrice ?? ord.stopPrice ?? 0;
                          const isEditing = editingOrderId === ord.id;
                          return (
                            <div
                              key={ord.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                                    isTp
                                      ? "bg-emerald-500/15 text-emerald-300"
                                      : isSl
                                        ? "bg-rose-500/15 text-rose-300"
                                        : "bg-slate-800 text-slate-300"
                                  }`}
                                >
                                  {legTag}
                                </span>
                                <span className="uppercase text-slate-400">{ord.side}</span>
                                {isEditing ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      step="any"
                                      value={editPriceText}
                                      onChange={(e) => setEditPriceText(e.target.value)}
                                      className="w-28 rounded border border-cyan-500/60 bg-[#080b11] px-1.5 py-0.5 text-[11px] text-slate-100 focus:outline-none"
                                    />
                                    <input
                                      type="number"
                                      step="any"
                                      value={editQtyText}
                                      onChange={(e) => setEditQtyText(e.target.value)}
                                      placeholder="qty"
                                      className="w-20 rounded border border-slate-700 bg-[#080b11] px-1.5 py-0.5 text-[11px] text-slate-200 focus:outline-none"
                                    />
                                  </div>
                                ) : (
                                  <span className="text-slate-100">
                                    {ord.quantity ?? "—"} @ ${level > 0 ? level.toFixed(pxDec) : "MKT"}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5">
                                {isEditing ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={orderBusyId === ord.id}
                                      onClick={() => void handleSaveOrderEdit(ord)}
                                      className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                                    >
                                      <Save className="h-3 w-3" /> {t("exec.ocoSave")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingOrderId(null)}
                                      className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    {activeVenueId === "simulator" && (ord.type === "limit" || ord.type === "stop" || ord.type === "stop_limit") && (
                                      <button
                                        type="button"
                                        onClick={() => openEditOrder(ord)}
                                        className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-cyan-300 hover:bg-slate-700"
                                      >
                                        <Pencil className="h-3 w-3" /> {t("exec.ocoEdit")}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={orderBusyId === ord.id}
                                      onClick={() => void handleCancelLeg(ord)}
                                      className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                                    >
                                      {t("exec.ocoCancelLeg")}
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }))}

              {(() => {
                const allOrders = state.execution.openOrders;
                if (allOrders.length === 0) return null;
                const posSyms = new Set(state.execution.positions.map((p) => p.symbol.toUpperCase()));
                const groups = groupOrdersBySymbol(allOrders);
                const visibleOrders = filterWorkingOrders(allOrders, orderSymFilter);
                const kindCounts = countOrdersByKind(visibleOrders);
                const totalNotional = summarizeOrderNotional(visibleOrders);
                const displayRows = orderSymFilter
                  ? visibleOrders
                  : visibleOrders.filter((o) => !posSyms.has(o.symbol.toUpperCase()));
                return (
                  <div className="space-y-2 rounded-lg border border-slate-800/80 bg-[#090c13] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tabular-nums">
                        <span className="font-sans font-semibold uppercase tracking-wide text-slate-300">
                          {t("exec.ord.summaryTitle")} ({visibleOrders.length})
                        </span>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">TP {kindCounts.tp}</span>
                        <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">SL {kindCounts.sl}</span>
                        <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">LMT {kindCounts.limit}</span>
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">STP {kindCounts.stop}</span>
                        <span className="text-slate-400">
                          {t("exec.ord.notional")}: ${Math.round(totalNotional).toLocaleString()}
                        </span>
                      </div>
                      {orderSymFilter && confirmBulkCancelSym !== orderSymFilter && (
                        <button
                          type="button"
                          disabled={bulkCanceling}
                          onClick={() => setConfirmBulkCancelSym(orderSymFilter)}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" /> {t("exec.ord.cancelSymbol")} ({orderSymFilter})
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setOrderSymFilter(null);
                          setConfirmBulkCancelSym(null);
                        }}
                        className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                          orderSymFilter === null
                            ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40"
                            : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {t("exec.ord.all")} ({allOrders.length})
                      </button>
                      {groups.map((grp) => (
                        <button
                          key={grp.symbol}
                          type="button"
                          onClick={() => {
                            const next = orderSymFilter === grp.symbol ? null : grp.symbol;
                            setOrderSymFilter(next);
                            setConfirmBulkCancelSym(null);
                          }}
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                            orderSymFilter === grp.symbol
                              ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40"
                              : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {grp.symbol} ({grp.orders.length})
                        </button>
                      ))}
                    </div>

                    {confirmBulkCancelSym && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-rose-500/45 bg-rose-950/25 px-2.5 py-1.5 text-[11px] text-rose-200">
                        <span>
                          {t("exec.ord.confirmCancel")} <strong>{filterWorkingOrders(allOrders, confirmBulkCancelSym).length}</strong> · <strong>{confirmBulkCancelSym}</strong>?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={bulkCanceling}
                            onClick={() => setConfirmBulkCancelSym(null)}
                            className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                          >
                            {t("exec.ord.keepBtn")}
                          </button>
                          <button
                            type="button"
                            disabled={bulkCanceling}
                            onClick={() => void handleBulkCancelSymbol(confirmBulkCancelSym)}
                            className="rounded bg-rose-600 px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                          >
                            {bulkCanceling ? t("exec.ord.canceling") : t("exec.ord.cancelSymbol")}
                          </button>
                        </div>
                      </div>
                    )}

                    {displayRows.length > 0 && (
                      <div className="space-y-1.5 border-t border-slate-800/70 pt-2">
                        {!orderSymFilter && (
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            {t("exec.ocoStandalone")}
                          </div>
                        )}
                        {displayRows.map((ord) => {
                          const level = ord.limitPrice ?? ord.stopPrice ?? 0;
                          const pxDec = level > 0 && level < 10 ? 5 : 2;
                          const kind = classifyWorkingOrderKind(ord);
                          const isStandalone = !posSyms.has(ord.symbol.toUpperCase());
                          return (
                            <div
                              key={ord.id}
                              className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums"
                            >
                              <div className="flex flex-wrap items-center gap-1.5 text-slate-200">
                                <span
                                  className={`rounded px-1 py-0.5 text-[9px] font-bold uppercase ${
                                    kind === "tp"
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : kind === "sl"
                                        ? "bg-rose-500/20 text-rose-300"
                                        : kind === "limit"
                                          ? "bg-cyan-500/20 text-cyan-300"
                                          : "bg-amber-500/20 text-amber-300"
                                  }`}
                                >
                                  {kind}
                                </span>
                                <span>
                                  {ord.symbol} · {ord.side.toUpperCase()} {ord.quantity ?? "—"} @ ${level > 0 ? level.toFixed(pxDec) : "MKT"}
                                </span>
                                {isStandalone && (
                                  <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] text-slate-400">
                                    {t("exec.ord.standaloneTag")}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                disabled={orderBusyId === ord.id || bulkCanceling}
                                onClick={() => void handleCancelLeg(ord)}
                                className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                              >
                                {t("exec.ocoCancelLeg")}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          );
          })()}
        </div>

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
