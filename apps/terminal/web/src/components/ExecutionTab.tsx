import { useMemo, useState } from "react";
import { api } from "../api";
import { evaluateBrokerGraduation } from "../brokerGraduation";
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
import { ExecutionSummaryCards } from "./execution/ExecutionSummaryCards";
import { ExecutionFeeAuditCard } from "./execution/ExecutionFeeAuditCard";
import { OcoBracketManager } from "./execution/OcoBracketManager";
import { VenuesGraduationPanel } from "./execution/VenuesGraduationPanel";
import { FlightRecorderPanel } from "./execution/FlightRecorderPanel";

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
          <ExecutionSummaryCards
            state={state}
            activeVenueId={activeVenueId}
            resetEquity={resetEquity}
            setResetEquity={setResetEquity}
            venueBusy={venueBusy}
            killOn={killOn}
            isPaused={isPaused}
            handleSwitchVenue={handleSwitchVenue}
            handleTestVenue={handleTestVenue}
            onRefresh={onRefresh}
            onToast={onToast}
          />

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
        <ExecutionFeeAuditCard execAudit={execAudit} />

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

        <FlightRecorderPanel
          state={state}
          tvWebhookUrl={tvWebhookUrl}
          tvSamplePayload={tvSamplePayload}
          tvWebhookBusy={tvWebhookBusy}
          setTvWebhookBusy={setTvWebhookBusy}
          fillAudit={fillAudit}
          endpointAudit={endpointAudit}
          onRefresh={onRefresh}
          onToast={onToast}
        />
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
