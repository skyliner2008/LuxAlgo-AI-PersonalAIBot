import type { Dispatch, RefObject, SetStateAction } from "react";
import { useI18n } from "../../i18n";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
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
import { computePineCalmar, formatCalmarValue } from "../../pineCalmarPill";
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
                {pineLatencySummary.count > 0 && (
                  <div className="mt-1.5 border-t border-slate-800/80 pt-1.5">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[9.5px] text-slate-400">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-slate-500">
                          {t("term.pineLat.title")} ({pineLatencySummary.count}):
                        </span>
                        <span>
                          {t("term.pineLat.avg")}{" "}
                          <strong className="text-slate-200">{formatLatencyMs(pineLatencySummary.avgMs)}</strong>
                        </span>
                        <span>
                          {t("term.pineLat.p95")}{" "}
                          <strong className="text-cyan-300">{formatLatencyMs(pineLatencySummary.p95Ms)}</strong>
                        </span>
                        <span>
                          {t("term.pineLat.max")}{" "}
                          <strong className={pineLatencySummary.hasSlowRun ? "text-rose-300" : "text-slate-200"}>
                            {formatLatencyMs(pineLatencySummary.maxMs)}
                          </strong>
                        </span>
                        {pineLatencySummary.hasSlowRun && (
                          <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[8.5px] font-bold text-rose-300">
                            {t("term.pineLat.slow")} {pineLatencySummary.slowCount}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPineLatencyHistory([]);
                          savePineLatencyHistory([]);
                        }}
                        title={t("term.pineLat.clear")}
                        aria-label={t("term.pineLat.clear")}
                        className="rounded px-1 text-[9px] text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                      >
                        ×
                      </button>
                    </div>
                    <div className="flex h-5 items-end gap-1">
                      {pineLatencyHistory.map((sample) => {
                        const denom = Math.max(pineLatencySummary.maxMs ?? 1, 100);
                        const heightPct = Math.max(18, Math.min(100, (sample.durationMs / denom) * 100));
                        const barColor =
                          sample.durationMs >= pineLatencySummary.slowThresholdMs
                            ? "bg-rose-400"
                            : sample.durationMs >= 2000
                              ? "bg-amber-400"
                              : "bg-emerald-400";
                        return (
                          <div
                            key={sample.id}
                            title={`${sample.strategyId} · ${sample.symbol} ${sample.timeframe} · ${formatLatencyMs(sample.durationMs)} (${sample.bars}b)`}
                            className={`flex-1 rounded-t-sm ${barColor} opacity-85 transition-all hover:opacity-100`}
                            style={{ height: `${heightPct.toFixed(0)}%` }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {pineTearsheet && pineSvg && (
              <div className="mt-2.5 space-y-2 rounded-md border border-slate-800 bg-[#0d121d] p-2.5 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-sans text-[11px] font-semibold text-slate-200">
                      {t("term.tearsheetTitle")}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                        pineTearsheet.returnPct >= 0
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {pineTearsheet.returnPct >= 0 ? "+" : ""}
                      {pineTearsheet.returnPct.toFixed(2)}%
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {pineTearsheet.closedTrades} {t("term.trades")}
                  </span>
                </div>

                {/* Inline SVG Equity Curve */}
                <div className="relative h-[64px] w-full overflow-hidden rounded border border-slate-800/80 bg-[#080b12]">
                  <svg viewBox="0 0 280 64" className="h-full w-full" preserveAspectRatio="none">
                    <defs>
                      <linearGradient id="pineEqGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="0%"
                          stopColor={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                          stopOpacity="0.32"
                        />
                        <stop
                          offset="100%"
                          stopColor={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                          stopOpacity="0.02"
                        />
                      </linearGradient>
                    </defs>
                    <line
                      x1="4"
                      y1={pineSvg.baselineY}
                      x2="276"
                      y2={pineSvg.baselineY}
                      stroke="#475569"
                      strokeDasharray="3 3"
                      strokeWidth="0.9"
                    />
                    {pineSvg.areaPath && <path d={pineSvg.areaPath} fill="url(#pineEqGrad)" />}
                    {pineSvg.linePath && (
                      <path
                        d={pineSvg.linePath}
                        fill="none"
                        stroke={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {pineSvg.showPeakDot && (
                      <circle cx={pineSvg.peakX} cy={pineSvg.peakY} r="2.6" fill="#f59e0b" />
                    )}
                    {pineTearsheet.equityPoints.length >= 2 && (
                      <circle
                        cx={pineSvg.endX}
                        cy={pineSvg.endY}
                        r="3"
                        fill={pineTearsheet.netProfit >= 0 ? "#34d399" : "#fb7185"}
                      />
                    )}
                  </svg>
                  {pineTearsheet.equityPoints.length < 2 && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-slate-500">
                      {t("term.tearsheetNoTrades")}
                    </div>
                  )}
                </div>

                {/* 2x3 KPI Tearsheet Grid */}
                <div className="grid grid-cols-3 gap-x-2 gap-y-1.5">
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.netProfit")}</div>
                    <div className={pineTearsheet.netProfit >= 0 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                      {pineTearsheet.netProfit >= 0 ? "+" : "-"}${Math.abs(pineTearsheet.netProfit).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.winRate")}</div>
                    <div className="font-bold text-slate-100">
                      {pineTearsheet.winRatePct !== null ? `${pineTearsheet.winRatePct.toFixed(1)}%` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.profitFactor")}</div>
                    <div className="font-bold text-cyan-400">
                      {pineTearsheet.profitFactorInfinite
                        ? "∞"
                        : pineTearsheet.profitFactor !== null
                          ? pineTearsheet.profitFactor.toFixed(2)
                          : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.tearsheetExpectancy")}</div>
                    <div
                      className={
                        pineTearsheet.expectancy === null
                          ? "text-slate-400"
                          : pineTearsheet.expectancy >= 0
                            ? "font-semibold text-emerald-300"
                            : "font-semibold text-rose-300"
                      }
                    >
                      {pineTearsheet.expectancy !== null
                        ? `${pineTearsheet.expectancy >= 0 ? "+" : "-"}$${Math.abs(pineTearsheet.expectancy).toFixed(2)}`
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.maxDd")}</div>
                    <div className="text-rose-300">
                      {pineTearsheet.maxDrawdownPct.toFixed(2)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.plotsAlerts")}</div>
                    <div className="text-amber-300">
                      {state.pine.lastResult?.plots.length ?? 0} / {state.pine.lastResult?.alerts.length ?? 0}
                    </div>
                  </div>
                </div>
                {(pineTearsheet.avgWin !== null || pineTearsheet.avgLoss !== null) && (
                  <div className="flex items-center justify-between border-t border-slate-800/70 pt-1 text-[9.5px] text-slate-400">
                    <span>{t("term.tearsheetAvgWL")}</span>
                    <span>
                      <span className="text-emerald-300">
                        {pineTearsheet.avgWin !== null ? `+$${pineTearsheet.avgWin.toFixed(2)}` : "—"}
                      </span>
                      {" / "}
                      <span className="text-rose-300">
                        {pineTearsheet.avgLoss !== null ? `-$${Math.abs(pineTearsheet.avgLoss).toFixed(2)}` : "—"}
                      </span>
                    </span>
                  </div>
                )}
                {pineDiagCount > 0 && (
                  <CollapsibleAuditSection
                    compact
                    storageKey="term.pine.diagnostics"
                    title={t("term.pineDiag.title")}
                    count={pineDiagCount}
                  >
                {pineCalmar.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>
                        {t("term.calmar.title")}{" "}
                        <strong
                          className={
                            pineCalmar.tier === "strong"
                              ? "text-emerald-300"
                              : pineCalmar.tier === "moderate"
                                ? "text-cyan-300"
                                : pineCalmar.tier === "negative"
                                  ? "text-rose-300"
                                  : "text-amber-300"
                          }
                        >
                          {formatCalmarValue(pineCalmar.calmarRatio, pineCalmar.calmarIsInfinite)}
                        </strong>
                      </span>
                      <span>
                        {t("term.calmar.recovery")}{" "}
                        <strong className="text-slate-200">
                          {formatCalmarValue(pineCalmar.recoveryFactor, pineCalmar.recoveryIsInfinite)}
                        </strong>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineCalmar.tier === "strong"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : pineCalmar.tier === "moderate"
                            ? "bg-cyan-500/15 text-cyan-300"
                            : pineCalmar.tier === "negative"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {pineCalmar.tier === "strong"
                        ? t("term.calmar.strong")
                        : pineCalmar.tier === "moderate"
                          ? t("term.calmar.moderate")
                          : pineCalmar.tier === "negative"
                            ? t("term.calmar.negative")
                            : t("term.calmar.weak")}
                    </span>
                  </div>
                )}
                {pineRegime.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>
                        {t("term.regime.range")}{" "}
                        <strong
                          className={
                            pineRegime.volRegime === "high_vol"
                              ? "text-rose-300"
                              : pineRegime.volRegime === "low_vol"
                                ? "text-amber-300"
                                : "text-slate-200"
                          }
                        >
                          {formatRegimePct(pineRegime.avgBarRangePct)}
                        </strong>
                      </span>
                      <span>
                        {t("term.regime.density")}{" "}
                        <strong className="text-slate-200">
                          {formatTradesPer100(pineRegime.tradesPer100Bars)}
                          {t("term.regime.per100")}
                        </strong>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineRegime.tier === "overactive_chop"
                          ? "bg-rose-500/20 text-rose-300"
                          : pineRegime.tier === "high_vol_active" || pineRegime.tier === "high_vol"
                            ? "bg-amber-500/20 text-amber-200"
                            : pineRegime.tier === "low_vol"
                              ? "bg-indigo-500/20 text-indigo-300"
                              : "bg-cyan-500/15 text-cyan-300"
                      }`}
                    >
                      {pineRegime.tier === "overactive_chop"
                        ? t("term.regime.chopRisk")
                        : pineRegime.tier === "high_vol_active"
                          ? t("term.regime.highVolActive")
                          : pineRegime.tier === "high_vol"
                            ? t("term.regime.highVol")
                            : pineRegime.tier === "low_vol"
                              ? t("term.regime.lowVol")
                              : t("term.regime.balanced")}
                    </span>
                  </div>
                )}
                {pineRecovery.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>{t("term.recov.title")}</span>
                      <span>
                        {t("term.recov.max")}{" "}
                        <strong className="text-slate-200">{pineRecovery.maxUnderwaterTrades}t</strong>
                      </span>
                      {pineRecovery.avgRecoveryTrades !== null && (
                        <span>
                          {t("term.recov.avg")}{" "}
                          <strong className="text-slate-200">
                            {pineRecovery.avgRecoveryTrades.toFixed(1)}t
                          </strong>
                        </span>
                      )}
                      <span>
                        {t("term.recov.uw")}{" "}
                        <strong
                          className={
                            pineRecovery.underwaterPct >= 60
                              ? "text-rose-300"
                              : pineRecovery.underwaterPct >= 30
                                ? "text-amber-300"
                                : "text-emerald-300"
                          }
                        >
                          {pineRecovery.underwaterPct.toFixed(0)}%
                        </strong>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineRecovery.tier === "at_high" || pineRecovery.tier === "fast"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : pineRecovery.tier === "recovering" || pineRecovery.tier === "prolonged"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {pineRecovery.tier === "at_high"
                        ? t("term.recov.atHigh")
                        : pineRecovery.tier === "recovering"
                          ? t("term.recov.recovering")
                          : pineRecovery.tier === "fast"
                            ? t("term.recov.fast")
                            : pineRecovery.tier === "prolonged"
                              ? t("term.recov.prolonged")
                              : t("term.recov.moderate")}
                    </span>
                  </div>
                )}
                {pineClustering.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>{t("term.clust.title")}</span>
                      <span>
                        {t("term.clust.gap")}{" "}
                        <strong className="text-slate-200">
                          {pineClustering.avgGapBars.toFixed(1)}b
                        </strong>
                      </span>
                      <span>
                        {t("term.clust.burst")}{" "}
                        <strong
                          className={
                            pineClustering.tier === "overtrading"
                              ? "text-rose-300"
                              : pineClustering.tier === "clustered"
                                ? "text-amber-300"
                                : "text-emerald-300"
                          }
                        >
                          {pineClustering.burstTrades}/{pineClustering.totalTrades} (
                          {pineClustering.burstSharePct.toFixed(0)}%)
                        </strong>
                      </span>
                      {pineClustering.maxBurstRun >= 2 && (
                        <span>
                          {t("term.clust.maxRun")}{" "}
                          <strong className="text-slate-200">{pineClustering.maxBurstRun}x</strong>
                        </span>
                      )}
                      {pineClustering.burstWinRatePct !== null && (
                        <span className="text-slate-500">
                          WR {pineClustering.burstWinRatePct.toFixed(0)}%
                        </span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineClustering.tier === "overtrading"
                          ? "bg-rose-500/20 text-rose-300"
                          : pineClustering.tier === "clustered"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {pineClustering.tier === "overtrading"
                        ? t("term.clust.overtrading")
                        : pineClustering.tier === "clustered"
                          ? t("term.clust.clustered")
                          : t("term.clust.steady")}
                    </span>
                  </div>
                )}
                {pineStreak.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>{t("term.strk.title")}</span>
                      <span>
                        {t("term.strk.max")}{" "}
                        <strong className="text-emerald-300">
                          {pineStreak.maxWinStreak}W
                        </strong>
                        /
                        <strong className="text-rose-300">
                          {pineStreak.maxLossStreak}L
                        </strong>
                      </span>
                      {pineStreak.currentCount > 0 && (
                        <span>
                          {t("term.strk.now")}{" "}
                          <strong
                            className={
                              pineStreak.currentKind === "win"
                                ? "text-emerald-300"
                                : pineStreak.currentKind === "loss"
                                  ? "text-rose-300"
                                  : "text-slate-300"
                            }
                          >
                            {pineStreak.currentCount}
                            {pineStreak.currentKind === "win"
                              ? "W"
                              : pineStreak.currentKind === "loss"
                                ? "L"
                                : "F"}
                          </strong>
                        </span>
                      )}
                      {pineStreak.avgWinStreak !== null && pineStreak.avgLossStreak !== null && (
                        <span className="text-slate-500">
                          {t("term.strk.avg")} {pineStreak.avgWinStreak.toFixed(1)}W/{pineStreak.avgLossStreak.toFixed(1)}L
                        </span>
                      )}
                      {pineStreak.reboundWinRatePct !== null && (
                        <span className="text-slate-400">
                          {t("term.strk.rebound")}{" "}
                          <strong className="text-slate-200">
                            {pineStreak.reboundWinRatePct.toFixed(0)}%
                          </strong>
                        </span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineStreak.tier === "loss_tilt"
                          ? "bg-rose-500/20 text-rose-300"
                          : pineStreak.tier === "hot_run"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-slate-700/60 text-slate-300"
                      }`}
                    >
                      {pineStreak.tier === "loss_tilt"
                        ? t("term.strk.lossTilt")
                        : pineStreak.tier === "hot_run"
                          ? t("term.strk.hotRun")
                          : t("term.strk.balanced")}
                    </span>
                  </div>
                )}
                  </CollapsibleAuditSection>
                )}
              </div>
            )}

            {pineSnapshots.length > 0 && (
              <div className="rounded border border-slate-800 bg-[#090c13] p-2.5 font-mono text-[10px] tabular-nums">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                    {t("term.pineCmp.title")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPineSnapshots([]);
                      savePineSnapshots([]);
                    }}
                    className="rounded border border-slate-700 px-1.5 py-0.5 text-[9.5px] text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
                  >
                    {t("term.pineCmp.clear")}
                  </button>
                </div>
                {(() => {
                  const latestSnap = pineSnapshots[0];
                  const prevSnap = pineSnapshots[1];
                  if (!latestSnap || !prevSnap) return null;
                  const d = computePineCompareDelta(latestSnap, prevSnap);
                  return (
                    <div className="mb-1.5 flex flex-wrap items-center gap-1 rounded border border-slate-800/80 bg-[#0d121d] px-2 py-1 text-[9px]">
                      <span className="text-slate-500">{t("term.pineDelta.label")}:</span>
                      <span
                        className={`rounded px-1 py-0.5 font-bold uppercase ${
                          d.verdict === "better"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : d.verdict === "worse"
                              ? "bg-rose-500/20 text-rose-300"
                              : d.verdict === "mixed"
                                ? "bg-amber-500/15 text-amber-300"
                                : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {d.verdict === "better"
                          ? t("term.pineDelta.better")
                          : d.verdict === "worse"
                            ? t("term.pineDelta.worse")
                            : d.verdict === "mixed"
                              ? t("term.pineDelta.mixed")
                              : t("term.pineDelta.even")}
                      </span>
                      <span className={d.netProfitUsd >= 0 ? "font-semibold text-emerald-300" : "font-semibold text-rose-300"}>
                        Net {formatDeltaUsd(d.netProfitUsd)}
                      </span>
                      {d.winRatePp !== null && (
                        <span className={d.winRatePp >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          WR {formatDeltaPp(d.winRatePp)}
                        </span>
                      )}
                      <span className={d.pfImproved ? "text-cyan-300" : d.pfRegressed ? "text-rose-300" : "text-slate-400"}>
                        {t("term.pineDelta.pf")} {formatDeltaPf(d)}
                      </span>
                      <span className={d.ddImproved ? "text-emerald-300" : d.maxDrawdownPp > 0.05 ? "text-rose-300" : "text-slate-400"}>
                        DD {formatDeltaPp(d.maxDrawdownPp)}
                      </span>
                    </div>
                  );
                })()}
                <div className="overflow-x-auto">
                  <table className="w-full text-[10px]">
                    <thead>
                      <tr className="border-b border-slate-800 text-left text-[9px] text-slate-500">
                        <th className="py-1 pr-1.5 font-medium">{t("term.pineCmp.colStrategy")}</th>
                        <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colNet")}</th>
                        <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colPf")}</th>
                        <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colDd")}</th>
                        <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colDelta")}</th>
                        <th className="w-4 py-1" />
                      </tr>
                    </thead>
                    <tbody>
                      {pineSnapshots.map((row, idx) => {
                        const latest = pineSnapshots[0];
                        const delta = latest && idx > 0 ? computePineSnapshotDelta(latest, row) : null;
                        const pfStr = row.profitFactorInfinite
                          ? "∞"
                          : row.profitFactor !== null
                            ? row.profitFactor.toFixed(2)
                            : "—";
                        return (
                          <tr key={row.id} className="border-b border-slate-800/60 last:border-b-0">
                            <td className="max-w-[120px] py-1 pr-1.5">
                              <div className="flex items-center gap-1 truncate text-slate-200">
                                <span className="truncate font-semibold">{row.strategyName}</span>
                                {idx === 0 && (
                                  <span className="shrink-0 rounded bg-cyan-500/20 px-1 text-[8px] font-bold text-cyan-300">
                                    {t("term.pineCmp.latest")}
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-[8.5px] text-slate-500">
                                {shortSymbolLabel(row.symbol)} · {row.timeframe} · {row.closedTrades}t
                              </div>
                            </td>
                            <td className={`px-1 py-1 text-right font-bold ${row.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                              {row.netProfit >= 0 ? "+" : "-"}${Math.abs(Math.round(row.netProfit)).toLocaleString()}
                            </td>
                            <td className="px-1 py-1 text-right text-cyan-300">{pfStr}</td>
                            <td className="px-1 py-1 text-right text-rose-300">{row.maxDrawdownPct.toFixed(1)}%</td>
                            <td className="px-1 py-1 text-right">
                              {delta ? (
                                <span className={delta.netProfitUsd >= 0 ? "text-emerald-400" : "text-rose-400"}>
                                  {delta.netProfitUsd >= 0 ? "+" : "-"}${Math.abs(Math.round(delta.netProfitUsd)).toLocaleString()}
                                </span>
                              ) : (
                                <span className="text-slate-600">—</span>
                              )}
                            </td>
                            <td className="py-1 text-right">
                              <button
                                type="button"
                                aria-label={t("term.pineCmp.removeCd")}
                                onClick={() => {
                                  setPineSnapshots((prev) => {
                                    const next = removePineSnapshot(prev, row.id);
                                    savePineSnapshots(next);
                                    return next;
                                  });
                                }}
                                className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
  );
}
