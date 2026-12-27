import {
  Brain,
  Copy,
  Download,
  Plug,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../api";
import type { auditAgentMemory } from "../../agentMemoryAudit";
import {
  buildMemoryExportFilename,
  countMemoryByCategory,
  filterAgentMemory,
  formatMemoryBriefMarkdown,
  type MemoryCategoryFilter,
} from "../../agentMemoryFilter";
import { useI18n } from "../../i18n";
import type { AgentStudioData } from "./agentTypes";

interface MemoryAndMcpPanelsProps {
  studio: AgentStudioData;
  memoryAudit: ReturnType<typeof auditAgentMemory>;
  newMemory: string;
  setNewMemory: (val: string) => void;
  memCategory: "playbook" | "mistake" | "regime";
  setMemCategory: (cat: "playbook" | "mistake" | "regime") => void;
  memFilterCat: MemoryCategoryFilter;
  setMemFilterCat: (cat: MemoryCategoryFilter) => void;
  memSearch: string;
  setMemSearch: (val: string) => void;
  mcpSnippet: string;
  loadStudio: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function MemoryAndMcpPanels({
  studio,
  memoryAudit,
  newMemory,
  setNewMemory,
  memCategory,
  setMemCategory,
  memFilterCat,
  setMemFilterCat,
  memSearch,
  setMemSearch,
  mcpSnippet,
  loadStudio,
  onToast,
}: MemoryAndMcpPanelsProps) {
  const { t } = useI18n();
  const memCounts = countMemoryByCategory(studio.memory);
  const filteredMemory = filterAgentMemory(studio.memory, memFilterCat, memSearch);

  const handleCopyMem = async () => {
    const md = formatMemoryBriefMarkdown(filteredMemory);
    try {
      await navigator.clipboard.writeText(md);
      onToast("ok", t("ag.mem.copiedOk"));
    } catch {
      onToast("err", t("ag.pulse.copyErr"));
    }
  };

  const handleExportMem = () => {
    const md = formatMemoryBriefMarkdown(filteredMemory);
    const file = buildMemoryExportFilename();
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast("ok", `${t("ag.mem.exportedOk")}: ${file}`);
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Playbook Memory */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {t("ag.memoryTitle")} ({filteredMemory.length}/{studio.memory.length})
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={filteredMemory.length === 0}
              onClick={() => void handleCopyMem()}
              className="flex items-center gap-1 rounded border border-slate-700 bg-[#090c13] px-2 py-0.5 text-[10px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
            >
              <Copy className="h-3 w-3" /> {t("ag.mem.copyBrief")}
            </button>
            <button
              type="button"
              disabled={filteredMemory.length === 0}
              onClick={handleExportMem}
              className="flex items-center gap-1 rounded border border-slate-700 bg-[#090c13] px-2 py-0.5 text-[10px] text-slate-300 hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-40"
            >
              <Download className="h-3 w-3" /> {t("ag.mem.exportMd")}
            </button>
          </div>
        </div>
        {memoryAudit.total > 0 && (
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
              <span>
                {t("ag.maud.fresh")} <strong className="text-emerald-300">{memoryAudit.freshCount}</strong>
              </span>
              <span>
                {t("ag.maud.aging")} <strong className="text-amber-200">{memoryAudit.agingCount}</strong>
              </span>
              <span>
                {t("ag.maud.stale")}{" "}
                <strong className={memoryAudit.staleCount > 0 ? "text-rose-300" : "text-slate-300"}>
                  {memoryAudit.staleCount}
                </strong>
              </span>
              {memoryAudit.duplicatePairs > 0 && (
                <span>
                  {t("ag.maud.dups")} <strong className="text-rose-300">{memoryAudit.duplicatePairs}</strong>
                </span>
              )}
              {memoryAudit.skewedCategory && (
                <span>
                  {t("ag.maud.skew")} <strong className="text-amber-200 uppercase">{memoryAudit.skewedCategory}</strong>
                </span>
              )}
              {memoryAudit.topSource && (
                <span className="text-slate-500">
                  {memoryAudit.topSource} ({memoryAudit.uniqueSources}src)
                </span>
              )}
            </div>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                memoryAudit.tier === "needs_prune"
                  ? "bg-rose-500/20 text-rose-300"
                  : memoryAudit.tier === "skewed"
                    ? "bg-amber-500/20 text-amber-200"
                    : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {memoryAudit.tier === "needs_prune"
                ? t("ag.maud.needsPrune")
                : memoryAudit.tier === "skewed"
                  ? t("ag.maud.skewed")
                  : t("ag.maud.healthy")}
            </span>
          </div>
        )}
        <div className="mb-2.5 flex gap-1.5 text-xs">
          <select
            value={memCategory}
            onChange={(e) => setMemCategory(e.target.value as typeof memCategory)}
            className="rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-[11px] text-slate-200"
          >
            <option value="playbook">playbook</option>
            <option value="mistake">mistake</option>
            <option value="regime">regime</option>
          </select>
          <input
            value={newMemory}
            onChange={(e) => setNewMemory(e.target.value)}
            placeholder={t("ag.memPlaceholder")}
            className="min-w-0 flex-1 rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 text-xs text-slate-100"
          />
          <button
            onClick={async () => {
              if (!newMemory.trim()) return;
              try {
                await api.addAgentMemory({ category: memCategory, content: newMemory.trim() });
                setNewMemory("");
                onToast("ok", t("ag.mem.addedToast"));
                await loadStudio();
              } catch (e) {
                onToast("err", e instanceof Error ? e.message : String(e));
              }
            }}
            className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1.5 font-semibold text-slate-950 hover:bg-amber-400"
          >
            <Plus className="h-3.5 w-3.5" /> {t("ag.add")}
          </button>
        </div>
        <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", t("ag.mem.filterAll")],
              ["playbook", t("ag.mem.playbook")],
              ["mistake", t("ag.mem.mistake")],
              ["regime", t("ag.mem.regime")],
            ] as const
          ).map(([key, label]) => {
            const active = memFilterCat === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setMemFilterCat(key)}
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                  active
                    ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                    : "border-slate-800 bg-[#090c13] text-slate-400 hover:text-slate-200"
                }`}
              >
                {label} <span className="font-mono text-[9.5px] opacity-80">{memCounts[key]}</span>
              </button>
            );
          })}
          <div className="relative min-w-[140px] flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
            <input
              value={memSearch}
              onChange={(e) => setMemSearch(e.target.value)}
              placeholder={t("ag.mem.searchPlaceholder")}
              className="w-full rounded border border-slate-800 bg-[#090c13] py-1 pl-6 pr-6 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-amber-500/50 focus:outline-none"
            />
            {memSearch && (
              <button
                type="button"
                onClick={() => setMemSearch("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
        <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
          {filteredMemory.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-5 text-center text-[11px] text-slate-500">
              <div>{t("ag.mem.emptyFiltered")}</div>
              {(memFilterCat !== "all" || memSearch.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setMemFilterCat("all");
                    setMemSearch("");
                  }}
                  className="mt-2 rounded border border-slate-700 px-2.5 py-0.5 text-[10px] text-slate-300 hover:text-white"
                >
                  {t("ag.mem.clearFilter")}
                </button>
              )}
            </div>
          ) : (
            filteredMemory.map((m) => (
              <div key={m.id} className="flex items-start justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                <div>
                  <div className="flex items-center gap-1.5 font-mono text-[10px]">
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 uppercase text-amber-300">{m.category}</span>
                    <span className="text-slate-500">{m.source}</span>
                    {m.symbol && <span className="text-cyan-300">{m.symbol}</span>}
                  </div>
                  <p className="mt-1 text-slate-300">{m.content}</p>
                </div>
                <button
                  onClick={async () => {
                    try {
                      await api.deleteAgentMemory(m.id);
                      await loadStudio();
                    } catch (e) {
                      onToast("err", e instanceof Error ? e.message : String(e));
                    }
                  }}
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Unified MCP Gateway */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {t("ag.mcpTitle")} ({studio.tools.length} Tools — All 9 Repos)
            </h3>
          </div>
          <button
            onClick={() => {
              void navigator.clipboard.writeText(mcpSnippet);
              onToast("ok", "Copied MCP Streamable HTTP config snippet");
            }}
            className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 font-mono text-[10px] text-slate-200 hover:bg-slate-700"
          >
            <Copy className="h-3 w-3" /> {t("ag.copyConfig")}
          </button>
        </div>
        <pre className="rounded border border-slate-800 bg-[#080a10] p-2.5 font-mono text-[11px] text-emerald-300">
          {mcpSnippet}
        </pre>
        <div className="mt-3 max-h-44 space-y-1 overflow-y-auto">
          {studio.tools.map((tool) => (
            <div key={tool.name} className="flex items-center justify-between rounded bg-[#090c13] px-2.5 py-1 font-mono text-[11px]">
              <span className="text-cyan-300">{tool.name}</span>
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-300">{tool.category}</span>
                <span className={`text-[9px] ${tool.readOnly ? "text-slate-500" : "text-amber-400"}`}>
                  {tool.readOnly ? "READ" : "WRITE"}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
