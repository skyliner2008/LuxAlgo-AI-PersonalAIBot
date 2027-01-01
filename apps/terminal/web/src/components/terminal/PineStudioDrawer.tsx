import type { Dispatch, RefObject, SetStateAction } from "react";
import { useI18n } from "../../i18n";
import { PineTearsheetAndCompare } from "./PineStudioSubViews";
import { PineStudioDiagnostics } from "./PineStudioDiagnostics";
import { PineLocalLibraryPanel, PineTemplatePicker } from "./PineLocalLibrarySection";
import {
  AlertTriangle,
  BookMarked,
  Cpu,
  FolderUp,
  Play,
  Save,
  Server,
  Trash2,
  X,
} from "lucide-react";
import type { Timeframe } from "@luxalgo-ai/shared";
import type { ClientPineIndicatorItem, PineExecutionEngineMode } from "../../velaPinetsBridge";
import type { CustomPineScript } from "../../pineLibrary";
import type { PineRunSnapshot } from "../../pineCompare";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../../pineTearsheet";
import { computePineCalmar } from "../../pineCalmarPill";
import { computePineRegimeDensity } from "../../pineRegimeDensity";
import { computePineRecoveryTime } from "../../pineRecoveryTime";
import { computePineTradeClustering } from "../../pineTradeClustering";
import { computePineWinLossStreak } from "../../pineWinLossStreak";
import { analyzePineComplexity, formatByteSize } from "../../pineComplexity";
import { computePineDirtyState, formatPineDirtyDelta } from "../../pineDirtyGuard";
import { evaluatePineSignalFreshness } from "../../pineSignalFreshness";
import { auditPineOpenTrades } from "../../pineOpenTradeAudit";
import { evaluatePineDiagHealth } from "../../pineDiagHealth";
import { summarizePineLatency, type PineLatencySample } from "../../pineLatencyHistory";
import type { PineTemplateId } from "../../pineTemplates";
import type { GlobalAppState } from "../../types";

export interface PineStudioDrawerProps {
  state: GlobalAppState;
  activeSymbol: string;
  activeTimeframe: Timeframe;
  selectedStrategyId: string;
  handleSelectStrategy: (id: string) => void;
  pineCode: string;
  setPineCode: (v: string) => void;
  pineBaselineSource: string | null;
  setPineBaselineSource: (v: string | null) => void;
  pineRunning: boolean;
  pineError: { message: string; line?: number; column?: number; at: string } | null;
  setPineError: (v: { message: string; line?: number; column?: number; at: string } | null) => void;
  pineFileInputRef: RefObject<HTMLInputElement | null>;
  pineTextareaRef: RefObject<HTMLTextAreaElement | null>;
  handleImportPineFile: (file: File | undefined) => Promise<void>;
  handleSavePine: () => Promise<void>;
  handleRunPine: () => Promise<void>;
  pineEngineMode: PineExecutionEngineMode;
  onChangePineEngineMode: (mode: PineExecutionEngineMode) => void;
  clientPineIndicators: ClientPineIndicatorItem[];
  onRemoveClientPine: (id: string) => void;
  onClearClientPines: () => void;
  onTerminateClientWorker: () => void;
  jumpToPineLine: (line: number, column?: number) => void;
  pineLibOpen: boolean;
  setPineLibOpen: Dispatch<SetStateAction<boolean>>;
  pineLibName: string;
  setPineLibName: (v: string) => void;
  pineLibError: string | null;
  setPineLibError: (v: string | null) => void;
  customScripts: CustomPineScript[];
  activeLocalScript: CustomPineScript | null;
  renamingId: string | null;
  setRenamingId: (v: string | null) => void;
  renameDraft: string;
  setRenameDraft: (v: string) => void;
  pendingTemplateId: PineTemplateId | null;
  setPendingTemplateId: (v: PineTemplateId | null) => void;
  handleSaveLocalScript: () => void;
  handleCommitRenameLocal: (id: string) => void;
  handleDeleteLocalScript: (script: CustomPineScript) => void;
  pineSnapshots: PineRunSnapshot[];
  setPineSnapshots: Dispatch<SetStateAction<PineRunSnapshot[]>>;
  pineTearsheet: ReturnType<typeof buildPineBacktestTearsheet>;
  pineCalmar: ReturnType<typeof computePineCalmar>;
  pineRegime: ReturnType<typeof computePineRegimeDensity>;
  pineRecovery: ReturnType<typeof computePineRecoveryTime>;
  pineClustering: ReturnType<typeof computePineTradeClustering>;
  pineStreak: ReturnType<typeof computePineWinLossStreak>;
  pineSvg: ReturnType<typeof buildEquitySvgGeometry> | null;
  pineLatencyHistory: PineLatencySample[];
  setPineLatencyHistory: Dispatch<SetStateAction<PineLatencySample[]>>;
  pineLatencySummary: ReturnType<typeof summarizePineLatency>;
  pineComplexity: ReturnType<typeof analyzePineComplexity>;
  pineDirty: ReturnType<typeof computePineDirtyState>;
  pineFreshness: ReturnType<typeof evaluatePineSignalFreshness>;
  pineOpenAudit: ReturnType<typeof auditPineOpenTrades>;
  pineDiagHealth: ReturnType<typeof evaluatePineDiagHealth>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function PineStudioDrawer({
  state,
  activeSymbol,
  activeTimeframe,
  selectedStrategyId,
  handleSelectStrategy,
  pineCode,
  setPineCode,
  pineBaselineSource,
  setPineBaselineSource,
  pineRunning,
  pineError,
  setPineError,
  pineFileInputRef,
  pineTextareaRef,
  handleImportPineFile,
  handleSavePine,
  handleRunPine,
  pineEngineMode,
  onChangePineEngineMode,
  clientPineIndicators,
  onRemoveClientPine,
  onClearClientPines,
  onTerminateClientWorker,
  jumpToPineLine,
  pineLibOpen,
  setPineLibOpen,
  pineLibName,
  setPineLibName,
  pineLibError,
  setPineLibError,
  customScripts,
  activeLocalScript,
  renamingId,
  setRenamingId,
  renameDraft,
  setRenameDraft,
  pendingTemplateId,
  setPendingTemplateId,
  handleSaveLocalScript,
  handleCommitRenameLocal,
  handleDeleteLocalScript,
  pineSnapshots,
  setPineSnapshots,
  pineTearsheet,
  pineCalmar,
  pineRegime,
  pineRecovery,
  pineClustering,
  pineStreak,
  pineSvg,
  pineLatencyHistory,
  setPineLatencyHistory,
  pineLatencySummary,
  pineComplexity,
  pineDirty,
  pineFreshness,
  pineOpenAudit,
  pineDiagHealth,
  onToast,
}: PineStudioDrawerProps) {
  const { t, lang } = useI18n();
  const isTh = lang === "th";
  const pineDiagCount =
    (pineCalmar.tier !== "no_data" ? 1 : 0) +
    (pineRegime.tier !== "no_data" ? 1 : 0) +
    (pineRecovery.tier !== "no_data" ? 1 : 0) +
    (pineClustering.tier !== "no_data" ? 1 : 0) +
    (pineStreak.tier !== "no_data" ? 1 : 0);
  return (
          <div className="flex min-h-0 flex-1 flex-col p-3 text-xs">
            <input
              ref={pineFileInputRef}
              type="file"
              accept=".pine,.txt,.pinescript"
              className="hidden"
              onChange={(e) => {
                void handleImportPineFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="mb-2 flex items-center gap-1.5">
              <select
                value={selectedStrategyId}
                onChange={(e) => handleSelectStrategy(e.target.value)}
                className="min-w-0 flex-1 rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-xs text-slate-100"
              >
                <optgroup label={t("term.pineLib.serverGroup")}>
                  {state.pine.strategies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.id}.pine)
                    </option>
                  ))}
                </optgroup>
                {customScripts.length > 0 && (
                  <optgroup label={t("term.pineLib.localGroup")}>
                    {customScripts.map((s) => (
                      <option key={s.id} value={s.id}>
                        ★ {s.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <button
                onClick={() => pineFileInputRef.current?.click()}
                title="Import .pine / .txt file"
                className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-1.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
              >
                <FolderUp className="h-3.5 w-3.5" />
                <span>.pine</span>
              </button>
              <button
                onClick={() => void handleSavePine()}
                title={t("term.savePineTitle")}
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
              >
                <Save className="h-3.5 w-3.5" />
              </button>
              <button
                disabled={pineRunning}
                onClick={() => void handleRunPine()}
                className={`flex items-center gap-1 rounded px-2.5 py-1.5 font-semibold disabled:opacity-50 ${
                  pineEngineMode === "vela-worker"
                    ? "bg-violet-500 text-white hover:bg-violet-400"
                    : "bg-amber-500 text-slate-950 hover:bg-amber-400"
                }`}
              >
                <Play className="h-3.5 w-3.5" /> {pineRunning ? t("term.running") : t("term.run")}
              </button>
            </div>

            {/* Execution Engine Selector: Backend PineTS vs Client Vela-pinets Web Worker */}
            <div className="mb-2 space-y-1.5 rounded border border-slate-800/90 bg-[#090d14] p-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onChangePineEngineMode("backend")}
                  className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 font-mono text-[10px] font-semibold transition ${
                    pineEngineMode === "backend"
                      ? "border border-amber-500/50 bg-amber-500/15 text-amber-200"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Server className="h-3 w-3" />
                  <span>{isTh ? "Backend (PineTS)" : "Backend (PineTS)"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangePineEngineMode("vela-worker")}
                  className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 font-mono text-[10px] font-semibold transition ${
                    pineEngineMode === "vela-worker"
                      ? "border border-violet-500/50 bg-violet-500/20 text-violet-200"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Cpu className="h-3 w-3" />
                  <span>Vela-pinets (Worker)</span>
                </button>
              </div>
              {pineEngineMode === "vela-worker" && (
                <div className="space-y-1 px-0.5 font-mono text-[9.5px] text-slate-400">
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      {isTh
                        ? "รันใน Web Worker · ปรับ Inputs/Props สดบนกราฟ · ซ้อนหลายตัวได้"
                        : "Runs in Web Worker · Native Vela Inputs/Props · Multi-script"}
                    </span>
                    {clientPineIndicators.length > 0 && (
                      <button
                        type="button"
                        onClick={onClearClientPines}
                        title={isTh ? "ล้างสคริปต์ Worker ทั้งหมด" : "Clear all Worker scripts"}
                        className="shrink-0 text-rose-300 hover:text-rose-200"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  {pineCode.length > 100_000 && (
                    <div className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1 text-[9.5px] text-amber-200">
                      {isTh
                        ? "สคริปต์ขนาดใหญ่ (>100KB เช่น SMC V15.6) แนะนำใช้โหมด Backend (PineTS) เพื่อใช้แพตช์ขยายงบคอมไพล์"
                        : "Large script (>100KB e.g. SMC V15.6): Backend (PineTS) mode is recommended for extended compiler budget."}
                    </div>
                  )}
                  {clientPineIndicators.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {clientPineIndicators.map((ind) => (
                        <span
                          key={ind.id}
                          className="inline-flex items-center gap-1 rounded border border-violet-500/40 bg-violet-500/15 px-1.5 py-0.5 text-[9.5px] text-violet-200"
                        >
                          <span className="max-w-[120px] truncate">{ind.title}</span>
                          <button
                            type="button"
                            onClick={() => onRemoveClientPine(ind.id)}
                            className="text-violet-300 hover:text-rose-300"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={onTerminateClientWorker}
                        className="ml-auto rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[9px] text-rose-300 hover:bg-rose-500/20"
                      >
                        {isTh ? "หยุด Worker" : "Stop Worker"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mb-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setPineLibOpen((prev) => !prev);
                  setPineLibError(null);
                  if (!pineLibOpen && activeLocalScript && !pineLibName) {
                    setPineLibName(activeLocalScript.name);
                  }
                }}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                  pineLibOpen
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-200"
                    : "border-slate-700/80 bg-[#0b0f17] text-slate-300 hover:border-slate-600 hover:text-slate-100"
                }`}
              >
                <BookMarked className="h-3 w-3" />
                <span>{t("term.pineLib.toggle")}</span>
                <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[9.5px] text-slate-200">
                  {customScripts.length}
                </span>
              </button>
              {pineDirty.isDirty && pineBaselineSource !== null ? (
                <div className="flex min-w-0 items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
                  <span
                    className="shrink-0 whitespace-nowrap rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-200"
                    title={
                      pineDirty.reorderedOrWhitespaceOnly
                        ? t("term.pineDirty.reorder")
                        : `${t("term.pineDirty.badge")} (${formatPineDirtyDelta(pineDirty)})`
                    }
                  >
                    ● {t("term.pineDirty.badge")} {formatPineDirtyDelta(pineDirty)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPineCode(pineBaselineSource);
                      setPineError(null);
                      onToast("ok", t("term.pineDirty.resetToast"));
                    }}
                    className="shrink-0 whitespace-nowrap rounded border border-slate-700 bg-[#0b0f17] px-1.5 py-0.5 text-slate-300 transition hover:border-amber-500/50 hover:text-amber-200"
                  >
                    {t("term.pineDirty.reset")}
                  </button>
                </div>
              ) : (
                activeLocalScript && (
                  <span className="min-w-0 truncate font-mono text-[10px] text-amber-300/90">
                    ★ {activeLocalScript.name}
                  </span>
                )
              )}
            </div>

            {pineLibOpen && (
              <PineLocalLibraryPanel
                selectedStrategyId={selectedStrategyId}
                handleSelectStrategy={handleSelectStrategy}
                pineLibName={pineLibName}
                setPineLibName={setPineLibName}
                pineLibError={pineLibError}
                setPineLibError={setPineLibError}
                customScripts={customScripts}
                renamingId={renamingId}
                setRenamingId={setRenamingId}
                renameDraft={renameDraft}
                setRenameDraft={setRenameDraft}
                handleSaveLocalScript={handleSaveLocalScript}
                handleCommitRenameLocal={handleCommitRenameLocal}
                handleDeleteLocalScript={handleDeleteLocalScript}
              />
            )}

            {state.pine.lastResult &&
              ((state.pine.lastResult.boxes?.length ?? 0) +
                (state.pine.lastResult.lines?.length ?? 0) +
                (state.pine.lastResult.labels?.length ?? 0) >
                0) && (
                <div className="mb-2 flex items-center justify-between rounded border border-emerald-500/30 bg-emerald-950/20 px-2.5 py-1 font-mono text-[10px] text-emerald-300">
                  <span>{state.pine.lastResult.strategyId}</span>
                  <span>
                    Boxes {state.pine.lastResult.boxes?.length ?? 0} · Lines {state.pine.lastResult.lines?.length ?? 0} · Labels{" "}
                    {state.pine.lastResult.labels?.length ?? 0}
                  </span>
                </div>
              )}

            {/* 1-Click Starter Pine v5 Templates (with inline overwrite guard) */}
            <PineTemplatePicker
              pineCode={pineCode}
              setPineCode={setPineCode}
              setPineBaselineSource={setPineBaselineSource}
              setPineError={setPineError}
              pendingTemplateId={pendingTemplateId}
              setPendingTemplateId={setPendingTemplateId}
              onToast={onToast}
            />

            <textarea
              ref={pineTextareaRef}
              value={pineCode}
              onChange={(e) => setPineCode(e.target.value)}
              spellCheck={false}
              className={`min-h-[140px] flex-1 resize-none rounded border bg-[#080a10] p-2.5 font-mono text-[11px] leading-relaxed text-slate-200 focus:outline-none ${
                pineError ? "border-rose-500/70 focus:border-rose-400" : "border-slate-800 focus:border-amber-500/60"
              }`}
            />

            {/* Pre-Run Script Complexity & ≥100KB Heavy-Script Mutex Guard */}
            {pineComplexity.tier !== "empty" && (
              <div
                className={`mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded border px-2 py-1 font-mono text-[9.5px] tabular-nums ${
                  pineComplexity.heavyMutexActive || pineComplexity.tier === "heavy"
                    ? "border-amber-500/45 bg-amber-950/25 text-amber-200"
                    : pineComplexity.tier === "moderate"
                      ? "border-cyan-500/30 bg-cyan-950/15 text-slate-300"
                      : "border-slate-800 bg-[#0a0f18] text-slate-400"
                }`}
                title={
                  pineComplexity.heavyMutexActive
                    ? t("term.pineCx.mutexHint")
                    : `${t("term.pineCx.score")} ${pineComplexity.score}/100`
                }
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      pineComplexity.tier === "heavy"
                        ? "bg-rose-500/20 text-rose-300"
                        : pineComplexity.tier === "moderate"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {pineComplexity.tier === "heavy"
                      ? t("term.pineCx.heavy")
                      : pineComplexity.tier === "moderate"
                        ? t("term.pineCx.moderate")
                        : t("term.pineCx.light")}
                  </span>
                  <span className="text-slate-200">{formatByteSize(pineComplexity.bytes)}</span>
                  <span>
                    {pineComplexity.lines} {t("term.pineCx.lines")}
                  </span>
                  {pineComplexity.loops > 0 && (
                    <span>
                      {t("term.pineCx.loops")} <strong className="text-slate-200">{pineComplexity.loops}</strong>
                    </span>
                  )}
                  {pineComplexity.securityCalls > 0 && (
                    <span>
                      {t("term.pineCx.security")}{" "}
                      <strong className="text-amber-300">{pineComplexity.securityCalls}</strong>
                    </span>
                  )}
                  {pineComplexity.arrayCalls > 0 && (
                    <span>
                      {t("term.pineCx.allocs")} <strong className="text-cyan-300">{pineComplexity.arrayCalls}</strong>
                    </span>
                  )}
                </div>
                {pineComplexity.heavyMutexActive ? (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                    {t("term.pineCx.mutexBadge")}
                  </span>
                ) : (
                  <span className="text-[9px] text-slate-400">
                    {t("term.pineCx.score")} {pineComplexity.score}
                  </span>
                )}
              </div>
            )}

            {/* Script Diagnostics & Execution Telemetry Bar */}
            <PineStudioDiagnostics
              state={state}
              activeSymbol={activeSymbol}
              pineError={pineError}
              setPineError={setPineError}
              jumpToPineLine={jumpToPineLine}
              pineFreshness={pineFreshness}
              pineOpenAudit={pineOpenAudit}
              pineDiagHealth={pineDiagHealth}
              pineLatencyHistory={pineLatencyHistory}
              setPineLatencyHistory={setPineLatencyHistory}
              pineLatencySummary={pineLatencySummary}
            />

            <PineTearsheetAndCompare
              state={state}
              pineDiagCount={pineDiagCount}
              pineTearsheet={pineTearsheet}
              pineSvg={pineSvg}
              pineCalmar={pineCalmar}
              pineRegime={pineRegime}
              pineRecovery={pineRecovery}
              pineClustering={pineClustering}
              pineStreak={pineStreak}
              pineSnapshots={pineSnapshots}
              setPineSnapshots={setPineSnapshots}
              onToast={onToast}
            />
          </div>
  );
}
