import { useEffect, useRef, useState } from "react";
import { loadCustomPineLibrary, type CustomPineScript } from "../../pineLibrary";
import { loadPineSnapshots, type PineRunSnapshot } from "../../pineCompare";
import { loadPineLatencyHistory, type PineLatencySample } from "../../pineLatencyHistory";
import { type PineTemplateId } from "../../pineTemplates";
import type { GlobalAppState } from "../../types";
import type { PineDiagnosticError } from "./useTerminalPineActions";

export function usePineStudioState(state: GlobalAppState) {
  const [rightPane, setRightPane] = useState<"order" | "pine">("order");
  const [selectedStrategyId, setSelectedStrategyId] = useState<string>(
    state.pine.strategies[0]?.id ?? "ema-rsi-momentum",
  );
  const [pineCode, setPineCode] = useState<string>(state.pine.strategies[0]?.source ?? "");
  const [pineBaselineSource, setPineBaselineSource] = useState<string | null>(
    state.pine.strategies[0]?.source ?? null,
  );
  const [pineRunning, setPineRunning] = useState(false);
  const [pineError, setPineError] = useState<PineDiagnosticError | null>(null);
  const [pineLatencyHistory, setPineLatencyHistory] = useState<PineLatencySample[]>(() => loadPineLatencyHistory());
  const [customScripts, setCustomScripts] = useState<CustomPineScript[]>(() => loadCustomPineLibrary());
  const [pineLibOpen, setPineLibOpen] = useState(false);
  const [pineLibName, setPineLibName] = useState("");
  const [pineLibError, setPineLibError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingTemplateId, setPendingTemplateId] = useState<PineTemplateId | null>(null);
  const [pineSnapshots, setPineSnapshots] = useState<PineRunSnapshot[]>(() => loadPineSnapshots());
  const pineFileInputRef = useRef<HTMLInputElement | null>(null);
  const pineTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pineRunSeqRef = useRef(0);

  useEffect(() => {
    const strat = state.pine.strategies.find((s) => s.id === selectedStrategyId);
    if (strat && !pineCode) {
      setPineCode(strat.source);
      setPineBaselineSource(strat.source);
    }
  }, [state.pine.strategies, selectedStrategyId, pineCode]);

  const handleSelectStrategy = (id: string) => {
    setSelectedStrategyId(id);
    setPineError(null);
    setPineLibError(null);
    const serverFound = state.pine.strategies.find((s) => s.id === id);
    if (serverFound) {
      setPineCode(serverFound.source);
      setPineBaselineSource(serverFound.source);
      return;
    }
    const localFound = customScripts.find((s) => s.id === id);
    if (localFound) {
      setPineCode(localFound.source);
      setPineBaselineSource(localFound.source);
      setPineLibName(localFound.name);
    }
  };

  const activeLocalScript = customScripts.find((s) => s.id === selectedStrategyId) ?? null;

  return {
    rightPane,
    setRightPane,
    selectedStrategyId,
    setSelectedStrategyId,
    pineCode,
    setPineCode,
    pineBaselineSource,
    setPineBaselineSource,
    pineRunning,
    setPineRunning,
    pineError,
    setPineError,
    pineLatencyHistory,
    setPineLatencyHistory,
    customScripts,
    setCustomScripts,
    pineLibOpen,
    setPineLibOpen,
    pineLibName,
    setPineLibName,
    pineLibError,
    setPineLibError,
    renamingId,
    setRenamingId,
    renameDraft,
    setRenameDraft,
    pendingTemplateId,
    setPendingTemplateId,
    pineSnapshots,
    setPineSnapshots,
    pineFileInputRef,
    pineTextareaRef,
    pineRunSeqRef,
    handleSelectStrategy,
    activeLocalScript,
  };
}
