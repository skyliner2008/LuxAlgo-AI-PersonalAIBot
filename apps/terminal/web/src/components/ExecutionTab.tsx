import { useMemo, useState } from "react";
import { api } from "../api";
import { evaluateBrokerGraduation } from "../brokerGraduation";
import { computeFillLatencyAudit } from "../fillLatencyAudit";
import { computeEndpointAudit } from "../execEndpointAudit";
import { buildVenueCapabilityMatrix } from "../venueMatrix";
import { computeExecutionAudit } from "../executionAudit";
import { type PositionSideFilter, type PositionSortMode } from "../executionFilter";
import {
  draftFromGuardrails,
  isGuardrailDraftDirty,
  parseGuardrailDraft,
} from "../guardrailValidation";
import { useI18n } from "../i18n";
import type {
  ExecutionVenueId,
  ExecutionVenueView,
  GlobalAppState,
} from "../types";
import { BrokerConnectPanel } from "./BrokerConnectPanel";
import { GuardrailsFormPanel } from "./execution/GuardrailsFormPanel";
import { ExecutionSummaryCards } from "./execution/ExecutionSummaryCards";
import { ExecutionFeeAuditCard } from "./execution/ExecutionFeeAuditCard";
import { OcoBracketManager } from "./execution/OcoBracketManager";
import { VenuesGraduationPanel } from "./execution/VenuesGraduationPanel";
import { FlightRecorderPanel } from "./execution/FlightRecorderPanel";
import { useExecutionOrderActions } from "./execution/useExecutionOrderActions";
import { useExecutionVenues } from "./execution/useExecutionVenues";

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

  const [tvWebhookBusy, setTvWebhookBusy] = useState(false);
  const {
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
    venueBusy,
    watchModalOpen,
    setWatchModalOpen,
    watchPreselect,
    setWatchPreselect,
    watchSyncing,
    setWatchSyncing,
    chaosRunning,
    chaosReport,
    openVenueConfig,
    handleSaveVenue,
    handleSwitchVenue,
    handleTestVenue,
    handleRunChaos,
  } = useExecutionVenues({ onRefresh, onToast });
  const {
    editingOrderId,
    setEditingOrderId,
    editPriceText,
    setEditPriceText,
    editQtyText,
    setEditQtyText,
    orderBusyId,
    orphanBusy,
    orderSymFilter,
    setOrderSymFilter,
    confirmBulkCancelSym,
    setConfirmBulkCancelSym,
    bulkCanceling,
    openEditOrder,
    handleSaveOrderEdit,
    handleCancelLeg,
    handleCancelOrphanedLegs,
    handleBulkCancelSymbol,
  } = useExecutionOrderActions({
    openOrders: state.execution.openOrders,
    onRefresh,
    onToast,
  });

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
