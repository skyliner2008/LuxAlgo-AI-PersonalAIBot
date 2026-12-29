import { useState } from "react";
import { api } from "../../api";
import type { ChaosSuiteReportView, ExecutionVenueId } from "../../types";

interface UseExecutionVenuesParams {
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

/**
 * Extracted broker-venue config/switch/test & chaos-suite actions hook
 * from `ExecutionTab.tsx` (Wave 95, Cycle 541) — zero UI/API/i18n drift.
 */
export function useExecutionVenues({ onRefresh, onToast }: UseExecutionVenuesParams) {
  const [configVenue, setConfigVenue] = useState<"alpaca" | "binance-testnet" | "tradier-sandbox" | null>(null);
  const [venueKey, setVenueKey] = useState("");
  const [venueSecret, setVenueSecret] = useState("");
  const [venueAccountId, setVenueAccountId] = useState("");
  const [liveAck, setLiveAck] = useState("");
  const [venueBusy, setVenueBusy] = useState(false);

  const [watchModalOpen, setWatchModalOpen] = useState(false);
  const [watchPreselect, setWatchPreselect] = useState<string | null>(null);
  const [watchSyncing, setWatchSyncing] = useState(false);

  const [chaosRunning, setChaosRunning] = useState(false);
  const [chaosReport, setChaosReport] = useState<ChaosSuiteReportView | null>(null);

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

  return {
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
  };
}
