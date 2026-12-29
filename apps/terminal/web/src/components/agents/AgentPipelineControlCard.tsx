import { Bot, Brain, Play, Sparkles } from "lucide-react";
import { useI18n } from "../../i18n";

interface AgentPipelineControlCardProps {
  activeSymbol: string;
  autonomyMode: "full-auto" | "co-pilot" | "paused";
  killSwitchOn: boolean;
  toolsCount: number;
  runningCycle: boolean;
  onRunCycle: (forceExecute: boolean) => void;
  onReflect: () => void;
}

/**
 * 4-Agent Orchestrator Control card extracted from `AgentsTab.tsx`
 * (Wave 101, Cycle 571) — zero visual/i18n drift.
 */
export function AgentPipelineControlCard({
  activeSymbol,
  autonomyMode,
  killSwitchOn,
  toolsCount,
  runningCycle,
  onRunCycle,
  onReflect,
}: AgentPipelineControlCardProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0d121c] p-4">
      <div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {t("ag.pipelineTitle")} ({activeSymbol})
            </h3>
          </div>
          <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
            {t("ag.mode")} {t(`autonomy.${autonomyMode}`)}
          </span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
          1. <strong>Analyst</strong> (Gemini Live + PineTS + TradingView TA + edge-stats + whale-options + trackers + Memory) → 2.{" "}
          <strong>Risk Officer</strong> (prop-firm-sim RuleState Gate) → 3. <strong>Execution</strong>{" "}
          (trade-relay 9 Guardrails) → 4. <strong>Reflection Coach</strong> (Journal Edge Score v2).
        </p>

        {/* Supported Multimodal I/O Pill Matrix */}
        <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[10px]">
          <div className="rounded border border-slate-800 bg-[#090c13] p-2">
            <div className="text-slate-500">SUPPORTED INPUTS</div>
            <div className="mt-1 text-emerald-300">Text · Images/Chart · Audio (16kHz) · Video (1 FPS)</div>
          </div>
          <div className="rounded border border-slate-800 bg-[#090c13] p-2">
            <div className="text-slate-500">SUPPORTED OUTPUTS & TOOLS</div>
            <div className="mt-1 text-cyan-300">Text + Audio (24kHz) · {toolsCount} Function Tools</div>
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          disabled={runningCycle}
          onClick={() => onRunCycle(false)}
          className="flex items-center gap-1.5 rounded bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" />
          {runningCycle ? t("ag.runningAgents") : `${t("ag.runCycle")} (${activeSymbol})`}
        </button>
        <button
          disabled={runningCycle || killSwitchOn}
          onClick={() => onRunCycle(true)}
          className="flex items-center gap-1.5 rounded bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30 disabled:opacity-40"
        >
          <Sparkles className="h-3.5 w-3.5" /> {t("ag.runExecute")}
        </button>
        <button
          onClick={onReflect}
          className="flex items-center gap-1.5 rounded bg-slate-800 px-3 py-2 text-xs text-slate-200 hover:bg-slate-700"
        >
          <Brain className="h-3.5 w-3.5 text-amber-400" /> {t("ag.runReflect")}
        </button>
      </div>
    </div>
  );
}
