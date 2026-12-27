import type { Dispatch, RefObject, SetStateAction } from "react";
import { useI18n } from "../../i18n";
import { PineLatencySparkline, PineTearsheetAndCompare } from "./PineStudioSubViews";
import {
  AlertTriangle,
  BookMarked,
  Check,
  CheckCircle2,
  FolderUp,
  Pencil,
  Play,
  Save,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import type { Timeframe } from "@luxalgo-ai/shared";
import { utf8ByteLength, type CustomPineScript } from "../../pineLibrary";
import {
  computePineSnapshotDelta,
  removePineSnapshot,
  savePineSnapshots,
  type PineRunSnapshot,
} from "../../pineCompare";
import {
  computePineCompareDelta,
  formatDeltaPf,
  formatDeltaPp,
  formatDeltaUsd,
} from "../../pineCompareDelta";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../../pineTearsheet";
import { computePineCalmar } from "../../pineCalmarPill";
import {
  computePineRegimeDensity,
  formatRegimePct,
  formatTradesPer100,
} from "../../pineRegimeDensity";
import { computePineRecoveryTime } from "../../pineRecoveryTime";
import { computePineTradeClustering } from "../../pineTradeClustering";
import { computePineWinLossStreak } from "../../pineWinLossStreak";
import { analyzePineComplexity, formatByteSize } from "../../pineComplexity";
import { computePineDirtyState, formatPineDirtyDelta } from "../../pineDirtyGuard";
import { evaluatePineSignalFreshness, formatSignalAge } from "../../pineSignalFreshness";
import { auditPineOpenTrades } from "../../pineOpenTradeAudit";
import { evaluatePineDiagHealth, PINE_DRAW_HEAVY_BUDGET } from "../../pineDiagHealth";
import {
  formatLatencyMs,
  savePineLatencyHistory,
  summarizePineLatency,
  type PineLatencySample,
} from "../../pineLatencyHistory";
import {
  getPineTemplateById,
  needsTemplateOverwriteConfirm,
  PINE_STARTER_TEMPLATES,
  type PineTemplateId,
} from "../../pineTemplates";
import { shortSymbolLabel } from "../../recentSymbols";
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
  const { lang, t } = useI18n();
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
                className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1.5 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> {pineRunning ? t("term.running") : t("term.run")}
              </button>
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
              <div className="mb-2 rounded border border-slate-700/80 bg-[#090d15] p-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={pineLibName}
                    onChange={(e) => {
                      setPineLibName(e.target.value);
                      if (pineLibError) setPineLibError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSaveLocalScript();
                      }
                    }}
                    placeholder={t("term.pineLib.namePlaceholder")}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-[#06090f] px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-amber-500/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveLocalScript}
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[10.5px] font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    <Save className="h-3 w-3" />
                    <span>{t("term.pineLib.saveBtn")}</span>
                  </button>
                </div>
                {pineLibError && (
                  <div className="mt-1.5 text-[10px] text-rose-300">{pineLibError}</div>
                )}
                {customScripts.length === 0 ? (
                  <div className="mt-2 text-[10px] text-slate-400">{t("term.pineLib.empty")}</div>
                ) : (
                  <div className="mt-2 max-h-[132px] space-y-1 overflow-y-auto pr-0.5">
                    {customScripts.map((script) => {
                      const isActive = script.id === selectedStrategyId;
                      const isRenaming = renamingId === script.id;
                      const kb = (utf8ByteLength(script.source) / 1024).toFixed(1);
                      return (
                        <div
                          key={script.id}
                          className={`flex items-center gap-1.5 rounded border px-2 py-1 ${
                            isActive
                              ? "border-amber-500/50 bg-amber-500/10"
                              : "border-slate-800 bg-[#0b1019] hover:border-slate-700"
                          }`}
                        >
                          {isRenaming ? (
                            <>
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => {
                                  setRenameDraft(e.target.value);
                                  if (pineLibError) setPineLibError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleCommitRenameLocal(script.id);
                                  } else if (e.key === "Escape") {
                                    setRenamingId(null);
                                    setRenameDraft("");
                                  }
                                }}
                                className="min-w-0 flex-1 rounded border border-cyan-500/50 bg-[#06090f] px-1.5 py-0.5 text-[10.5px] text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleCommitRenameLocal(script.id)}
                                className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
                                title={t("term.pineLib.saveBtn")}
                              >
                                <Check className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(null);
                                  setRenameDraft("");
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-slate-700/50"
                                title={t("term.cancel")}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSelectStrategy(script.id)}
                                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                              >
                                <span className="truncate text-[10.5px] font-medium text-slate-100">
                                  {script.name}
                                </span>
                                <span className="shrink-0 font-mono text-[9px] text-slate-400">
                                  {kb} KB
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(script.id);
                                  setRenameDraft(script.name);
                                  setPineLibError(null);
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-slate-700/50 hover:text-cyan-200"
                                title={t("term.pineLib.renameCd")}
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLocalScript(script)}
                                className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                                title={t("term.pineLib.deleteCd")}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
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
            <div className="mb-1.5 flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
              <span className="mr-0.5 text-slate-500">{t("term.pineTpl.title")}:</span>
              {PINE_STARTER_TEMPLATES.map((tpl) => {
                const isSelected = pineCode.trim() === tpl.source.trim();
                const isPending = pendingTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      if (needsTemplateOverwriteConfirm(pineCode, tpl.source)) {
                        setPendingTemplateId(tpl.id);
                      } else {
                        setPineCode(tpl.source);
                        setPineBaselineSource(tpl.source);
                        setPineError(null);
                        setPendingTemplateId(null);
                        onToast("ok", `${t("term.pineTpl.loaded")}: ${lang === "th" ? tpl.labelTh : tpl.labelEn}`);
                      }
                    }}
                    className={`rounded border px-1.5 py-0.5 font-sans text-[9.5px] font-medium transition ${
                      isPending
                        ? "border-amber-400/70 bg-amber-500/20 text-amber-200"
                        : isSelected
                          ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-200"
                          : "border-slate-800 bg-[#0a0f18] text-slate-300 hover:border-slate-600 hover:text-slate-100"
                    }`}
                  >
                    {lang === "th" ? tpl.labelTh : tpl.labelEn}
                  </button>
                );
              })}
            </div>
            {pendingTemplateId && (
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/45 bg-amber-950/30 px-2 py-1 text-[10px] text-amber-200">
                <span>{t("term.pineTpl.confirmMsg")}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const tpl = getPineTemplateById(pendingTemplateId);
                      if (tpl) {
                        setPineCode(tpl.source);
                        setPineBaselineSource(tpl.source);
                        setPineError(null);
                        onToast("ok", `${t("term.pineTpl.loaded")}: ${lang === "th" ? tpl.labelTh : tpl.labelEn}`);
                      }
                      setPendingTemplateId(null);
                    }}
                    className="rounded bg-amber-500/25 px-1.5 py-0.5 font-semibold text-amber-100 ring-1 ring-amber-400/50 hover:bg-amber-500/40"
                  >
                    {t("term.pineTpl.replace")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingTemplateId(null)}
                    className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800"
                  >
                    {t("term.pineTpl.cancel")}
                  </button>
                </div>
              </div>
            )}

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
            {pineError && (
              <div className="mt-2 rounded border border-rose-500/50 bg-rose-950/35 px-2.5 py-2 font-mono text-[10.5px] text-rose-200">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                    <XCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {pineError.line !== undefined
                        ? `${t("term.pineDiagLine")} ${pineError.line}${pineError.column !== undefined ? `:${pineError.column}` : ""}`
                        : "Syntax / Runtime Error"}
                    </span>
                    <span className="text-[10px] font-normal text-rose-400/80">{pineError.at}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {pineError.line !== undefined && (
                      <button
                        onClick={() => jumpToPineLine(pineError.line!, pineError.column)}
                        className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 ring-1 ring-rose-400/40 hover:bg-rose-500/35"
                      >
                        {t("term.pineDiagJump")}
                      </button>
                    )}
                    <button
                      onClick={() => setPineError(null)}
                      className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="mt-1 break-words text-[10px] text-rose-200/90">{pineError.message}</div>
              </div>
            )}

            {state.pine.lastResult && (
              <div className="mt-2 rounded border border-slate-800 bg-[#0a0f18] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {(state.pine.lastResult.warnings?.length ?? 0) > 0 ? (
                      <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                    )}
                    <span className="font-semibold text-slate-200">{state.pine.lastResult.durationMs}ms</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-300">
                      {state.pine.lastResult.barsEvaluated} {t("term.pineDiagBars")}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400">{state.pine.lastResult.timeframe}</span>
                  </div>
                  {(state.pine.lastResult.symbol.toUpperCase() !== activeSymbol.toUpperCase() ||
                    state.pine.lastResult.timeframe !== state.market.activeTimeframe) && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-300">
                      {t("term.pineDiagStale")}
                    </span>
                  )}
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                      pineFreshness.tier === "fresh"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : pineFreshness.tier === "aging"
                          ? "bg-amber-500/15 text-amber-200"
                          : pineFreshness.tier === "stale"
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {pineFreshness.tier === "none"
                      ? t("term.pineFresh.none")
                      : `${t("term.pineFresh.label")} ${pineFreshness.action === "sell" ? "S" : "B"} · ${
                          pineFreshness.tier === "fresh"
                            ? t("term.pineFresh.fresh")
                            : pineFreshness.tier === "aging"
                              ? t("term.pineFresh.aging")
                              : t("term.pineFresh.stale")
                        } (${pineFreshness.barsAgo}${t("term.pineFresh.barsAgo")} · ${formatSignalAge(pineFreshness.elapsedMs)})`}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] text-slate-400">
                  <span>
                    Plots <strong className="text-amber-300">{state.pine.lastResult.plots.length}</strong>
                  </span>
                  <span>
                    Boxes <strong className="text-cyan-300">{state.pine.lastResult.boxes?.length ?? 0}</strong>
                  </span>
                  <span>
                    Lines <strong className="text-cyan-300">{state.pine.lastResult.lines?.length ?? 0}</strong>
                  </span>
                  <span>
                    Labels <strong className="text-cyan-300">{state.pine.lastResult.labels?.length ?? 0}</strong>
                  </span>
                  <span>
                    {t("term.pineDiagTables")}{" "}
                    <strong className="text-slate-200">{state.pine.lastResult.tables?.length ?? 0}</strong>
                  </span>
                  {(state.pine.lastResult.warnings?.length ?? 0) > 0 && (
                    <span>
                      {t("term.pineDiagWarnings")}{" "}
                      <strong className="text-amber-300">{state.pine.lastResult.warnings.length}</strong>
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                    <span>
                      {t("term.pineHealth.alerts")}{" "}
                      <strong className={pineDiagHealth.isNoisyAlerts ? "text-amber-300" : "text-slate-200"}>
                        {pineDiagHealth.alertCount}
                      </strong>
                      {pineDiagHealth.barsEvaluated > 0 && (
                        <span className="text-slate-500">
                          {" "}
                          ({pineDiagHealth.alertsPer100Bars.toFixed(1)}
                          {t("term.pineHealth.per100")})
                        </span>
                      )}
                    </span>
                    <span>
                      {t("term.pineHealth.draws")}{" "}
                      <strong
                        className={
                          pineDiagHealth.tier === "heavy"
                            ? "text-rose-300"
                            : pineDiagHealth.drawBudgetPct >= 40
                              ? "text-amber-300"
                              : "text-cyan-300"
                        }
                      >
                        {pineDiagHealth.totalDrawObjects}
                      </strong>
                      <span className="text-slate-500">
                        /{PINE_DRAW_HEAVY_BUDGET} ({Math.round(pineDiagHealth.drawBudgetPct)}%)
                      </span>
                    </span>
                    {pineDiagHealth.isNoisyAlerts && (
                      <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[8.5px] font-bold text-amber-200">
                        {t("term.pineHealth.noisy")}
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      pineDiagHealth.tier === "heavy"
                        ? "bg-rose-500/20 text-rose-300"
                        : pineDiagHealth.tier === "warn"
                          ? "bg-amber-500/20 text-amber-200"
                          : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {pineDiagHealth.tier === "heavy"
                      ? t("term.pineHealth.heavy")
                      : pineDiagHealth.tier === "warn"
                        ? t("term.pineHealth.warn")
                        : t("term.pineHealth.clean")}
                  </span>
                </div>
                {pineOpenAudit.totalTrades > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-1 text-[9.5px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                      <span>
                        {t("term.pineOpen.open")}{" "}
                        <strong className={pineOpenAudit.openCount > 0 ? "text-cyan-300" : "text-slate-300"}>
                          {pineOpenAudit.openCount}
                        </strong>{" "}
                        / {t("term.pineOpen.closed")}{" "}
                        <strong className="text-slate-200">{pineOpenAudit.closedCount}</strong>
                      </span>
                      {pineOpenAudit.avgOpenDriftPct !== null && (
                        <span>
                          {t("term.pineOpen.drift")}{" "}
                          <strong className={pineOpenAudit.avgOpenDriftPct >= 0 ? "text-emerald-300" : "text-rose-300"}>
                            {pineOpenAudit.avgOpenDriftPct >= 0 ? "+" : ""}
                            {pineOpenAudit.avgOpenDriftPct.toFixed(2)}%
                          </strong>
                        </span>
                      )}
                      {pineOpenAudit.oldestOpenAgeMs !== null && (
                        <span>
                          {t("term.pineOpen.age")}{" "}
                          <strong className="text-slate-200">{formatSignalAge(pineOpenAudit.oldestOpenAgeMs)}</strong>
                        </span>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        pineOpenAudit.netOpenBias === "long"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : pineOpenAudit.netOpenBias === "short"
                            ? "bg-rose-500/15 text-rose-300"
                            : pineOpenAudit.netOpenBias === "hedged"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {pineOpenAudit.netOpenBias === "flat"
                        ? t("term.pineOpen.flat")
                        : pineOpenAudit.netOpenBias === "hedged"
                          ? t("term.pineOpen.hedged")
                          : pineOpenAudit.netOpenBias.toUpperCase()}
                    </span>
                  </div>
                )}
                <PineLatencySparkline
                  pineLatencyHistory={pineLatencyHistory}
                  setPineLatencyHistory={setPineLatencyHistory}
                  pineLatencySummary={pineLatencySummary}
                />
              </div>
            )}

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
