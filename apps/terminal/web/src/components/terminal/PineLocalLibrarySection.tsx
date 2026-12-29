import { Check, Pencil, Save, Trash2, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { utf8ByteLength, type CustomPineScript } from "../../pineLibrary";
import {
  getPineTemplateById,
  needsTemplateOverwriteConfirm,
  PINE_STARTER_TEMPLATES,
  type PineTemplateId,
} from "../../pineTemplates";

export interface PineLocalLibraryPanelProps {
  selectedStrategyId: string;
  handleSelectStrategy: (id: string) => void;
  pineLibName: string;
  setPineLibName: (v: string) => void;
  pineLibError: string | null;
  setPineLibError: (v: string | null) => void;
  customScripts: CustomPineScript[];
  renamingId: string | null;
  setRenamingId: (v: string | null) => void;
  renameDraft: string;
  setRenameDraft: (v: string) => void;
  handleSaveLocalScript: () => void;
  handleCommitRenameLocal: (id: string) => void;
  handleDeleteLocalScript: (script: CustomPineScript) => void;
}

export function PineLocalLibraryPanel({
  selectedStrategyId,
  handleSelectStrategy,
  pineLibName,
  setPineLibName,
  pineLibError,
  setPineLibError,
  customScripts,
  renamingId,
  setRenamingId,
  renameDraft,
  setRenameDraft,
  handleSaveLocalScript,
  handleCommitRenameLocal,
  handleDeleteLocalScript,
}: PineLocalLibraryPanelProps) {
  const { t } = useI18n();
  return (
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
  );
}

export interface PineTemplatePickerProps {
  pineCode: string;
  setPineCode: (v: string) => void;
  setPineBaselineSource: (v: string | null) => void;
  setPineError: (v: { message: string; line?: number; column?: number; at: string } | null) => void;
  pendingTemplateId: PineTemplateId | null;
  setPendingTemplateId: (v: PineTemplateId | null) => void;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function PineTemplatePicker({
  pineCode,
  setPineCode,
  setPineBaselineSource,
  setPineError,
  pendingTemplateId,
  setPendingTemplateId,
  onToast,
}: PineTemplatePickerProps) {
  const { lang, t } = useI18n();
  return (
    <>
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
    </>
  );
}
