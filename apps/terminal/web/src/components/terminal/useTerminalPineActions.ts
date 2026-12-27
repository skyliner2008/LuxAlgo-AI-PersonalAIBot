import { type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { api } from "../../api";
import {
  appendPineLatencySample,
  savePineLatencyHistory,
  type PineLatencySample,
} from "../../pineLatencyHistory";
import type { GlobalAppState } from "../../types";

export interface PineDiagnosticError {
  message: string;
  line?: number;
  column?: number;
  at: string;
}

export function parsePineErrorLocation(message: string): { line: number; column?: number } | null {
  const atMatch = message.match(/\bat\s+(\d+):(\d+)\b/i);
  if (atMatch) {
    return { line: Number(atMatch[1]), column: Number(atMatch[2]) };
  }
  const lineMatch = message.match(/\bline\s+(\d+)(?:\s*(?:[:,]|col(?:umn)?\s*)\s*(\d+))?/i);
  if (lineMatch) {
    return {
      line: Number(lineMatch[1]),
      ...(lineMatch[2] ? { column: Number(lineMatch[2]) } : {}),
    };
  }
  const parenMatch = message.match(/\((\d+):(\d+)\)/);
  if (parenMatch) {
    return { line: Number(parenMatch[1]), column: Number(parenMatch[2]) };
  }
  return null;
}

interface UseTerminalPineActionsParams {
  state: GlobalAppState;
  activeSymbol: string;
  activeTimeframe: string;
  selectedStrategyId: string;
  pineCode: string;
  pineTextareaRef: MutableRefObject<HTMLTextAreaElement | null>;
  pineRunSeqRef: MutableRefObject<number>;
  setSelectedStrategyId: Dispatch<SetStateAction<string>>;
  setPineCode: Dispatch<SetStateAction<string>>;
  setPineBaselineSource: Dispatch<SetStateAction<string | null>>;
  setRightPane: Dispatch<SetStateAction<"order" | "pine">>;
  setPineRunning: Dispatch<SetStateAction<boolean>>;
  setPineError: Dispatch<SetStateAction<PineDiagnosticError | null>>;
  setPineLatencyHistory: Dispatch<SetStateAction<PineLatencySample[]>>;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function useTerminalPineActions({
  state,
  activeSymbol,
  activeTimeframe,
  selectedStrategyId,
  pineCode,
  pineTextareaRef,
  pineRunSeqRef,
  setSelectedStrategyId,
  setPineCode,
  setPineBaselineSource,
  setRightPane,
  setPineRunning,
  setPineError,
  setPineLatencyHistory,
  onRefresh,
  onToast,
}: UseTerminalPineActionsParams) {
  const recordPineLatency = (
    strategyId: string,
    symbol: string,
    timeframe: string,
    durationMs: number | undefined,
    bars: number | undefined,
  ) => {
    if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) return;
    setPineLatencyHistory((prev) => {
      const next = appendPineLatencySample(prev, {
        strategyId,
        symbol,
        timeframe,
        durationMs,
        bars: bars ?? 0,
      });
      savePineLatencyHistory(next);
      return next;
    });
  };

  const recordPineError = (rawMessage: string) => {
    const loc = parsePineErrorLocation(rawMessage);
    setPineError({
      message: rawMessage,
      ...(loc ? { line: loc.line, ...(loc.column !== undefined ? { column: loc.column } : {}) } : {}),
      at: new Date().toLocaleTimeString([], { hour12: false }),
    });
  };

  const jumpToPineLine = (line: number, column?: number) => {
    const ta = pineTextareaRef.current;
    if (!ta) return;
    const lines = pineCode.split("\n");
    const targetIdx = Math.min(Math.max(0, line - 1), Math.max(0, lines.length - 1));
    let start = 0;
    for (let i = 0; i < targetIdx; i++) {
      start += (lines[i]?.length ?? 0) + 1;
    }
    const lineLen = lines[targetIdx]?.length ?? 0;
    const caret = column && column > 0 ? start + Math.min(column - 1, lineLen) : start;
    ta.focus();
    ta.setSelectionRange(caret, start + lineLen);
    const lineHeight = 17.5;
    ta.scrollTop = Math.max(0, (targetIdx - 3) * lineHeight);
  };

  const handleImportPineFile = async (file: File | undefined) => {
    if (!file) return;
    const seq = ++pineRunSeqRef.current;
    try {
      const source = await file.text();
      if (seq !== pineRunSeqRef.current) return;
      if (!source.trim()) {
        onToast("warn", "Empty Pine Script file.");
        return;
      }
      const baseId =
        file.name
          .replace(/\.(pine|txt|pinescript)$/i, "")
          .replace(/[^a-zA-Z0-9_-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .toLowerCase()
          .slice(0, 60) || "imported-pine";

      setSelectedStrategyId(baseId);
      setPineCode(source);
      setPineBaselineSource(source);
      setRightPane("pine");
      await api.savePineStrategy({ id: baseId, source, enabledForLiveScan: false });
      onToast("ok", `Imported ${file.name} (${(source.length / 1024).toFixed(1)} KB) — running PineTS...`);
      await onRefresh();
      if (seq !== pineRunSeqRef.current) return;

      setPineRunning(true);
      setPineError(null);
      const res = await api.runPine({
        strategyId: baseId,
        source,
        symbol: activeSymbol,
        timeframe: state.market.activeTimeframe,
      });
      if (seq !== pineRunSeqRef.current) return;
      if (!res.ok) {
        const msg = res.error ?? "PineTS execution failed";
        recordPineError(msg);
        onToast("err", msg);
      } else {
        setPineError(null);
        recordPineLatency(
          baseId,
          activeSymbol,
          state.market.activeTimeframe,
          res.result?.durationMs,
          res.result?.barsEvaluated,
        );
        const boxes = res.result?.boxes?.length ?? 0;
        const lines = res.result?.lines?.length ?? 0;
        const labels = res.result?.labels?.length ?? 0;
        onToast(
          "ok",
          `PineTS ran ${baseId} (${res.result?.durationMs ?? 0}ms) · plots=${res.result?.plots.length ?? 0}, boxes=${boxes}, lines=${lines}, labels=${labels}`,
        );
        await onRefresh();
      }
    } catch (e) {
      if (seq !== pineRunSeqRef.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      recordPineError(msg);
      onToast("err", msg);
    } finally {
      if (seq === pineRunSeqRef.current) setPineRunning(false);
    }
  };

  const handleRunPine = async () => {
    const seq = ++pineRunSeqRef.current;
    const reqSymbol = activeSymbol;
    const reqTf = activeTimeframe;
    setPineRunning(true);
    setPineError(null);
    try {
      const res = await api.runPine({
        strategyId: selectedStrategyId,
        source: pineCode,
        symbol: reqSymbol,
        timeframe: reqTf,
      });
      if (seq !== pineRunSeqRef.current) return;
      if (!res.ok) {
        const msg = res.error ?? "PineTS execution failed";
        recordPineError(msg);
        onToast("err", msg);
      } else {
        setPineError(null);
        recordPineLatency(
          selectedStrategyId,
          reqSymbol,
          reqTf,
          res.result?.durationMs,
          res.result?.barsEvaluated,
        );
        const boxes = res.result?.boxes?.length ?? 0;
        const lines = res.result?.lines?.length ?? 0;
        const labels = res.result?.labels?.length ?? 0;
        const drawSummary = boxes + lines + labels > 0 ? ` · boxes=${boxes}, lines=${lines}, labels=${labels}` : "";
        onToast(
          "ok",
          `PineTS ran ${res.result?.barsEvaluated ?? 0} bars in ${res.result?.durationMs ?? 0}ms (${res.result?.trades.length ?? 0} trades${drawSummary})`,
        );
        await onRefresh();
      }
    } catch (e) {
      if (seq !== pineRunSeqRef.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      recordPineError(msg);
      onToast("err", msg);
    } finally {
      if (seq === pineRunSeqRef.current) setPineRunning(false);
    }
  };

  const handleSavePine = async () => {
    try {
      await api.savePineStrategy({ id: selectedStrategyId, source: pineCode, enabledForLiveScan: true });
      onToast("ok", `Saved ${selectedStrategyId}.pine and enabled for live scan`);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  const handleToggleScanner = async () => {
    const next = !state.pine.liveScannerEnabled;
    await api.setPineScanner(next);
    onToast("ok", `PineTS Live Scanner ${next ? "ENABLED" : "PAUSED"}`);
    await onRefresh();
  };

  const handleTriggerPineSignal = async (action: "buy" | "sell") => {
    try {
      const res = await api.triggerPineSignal({
        action,
        symbol: activeSymbol,
        strategyId: selectedStrategyId,
      });
      onToast(
        res.outcome.status === "executed" ? "ok" : "warn",
        `Signal -> ${res.outcome.status}: ${res.outcome.detail}`,
      );
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  return {
    recordPineLatency,
    recordPineError,
    jumpToPineLine,
    handleImportPineFile,
    handleRunPine,
    handleSavePine,
    handleToggleScanner,
    handleTriggerPineSignal,
  };
}
