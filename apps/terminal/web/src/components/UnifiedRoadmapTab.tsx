import { Bot, Database, Layers, Radar, Sparkles } from "lucide-react";

interface UnifiedRoadmapTabProps {
  mode: "intelligence" | "agents";
  activeSymbol: string;
}

export function UnifiedRoadmapTab({ mode, activeSymbol }: UnifiedRoadmapTabProps) {
  if (mode === "intelligence") {
    return (
      <div className="h-full overflow-y-auto p-6">
        <div className="mx-auto max-w-5xl space-y-5">
          <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-5">
            <div className="flex items-center gap-2 text-indigo-300">
              <Radar className="h-5 w-5" />
              <h2 className="text-base font-bold">Market Intelligence Hub — Ticker 360° ({activeSymbol})</h2>
              <span className="ml-auto rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] text-indigo-200">
                MILESTONE 3 SLOT • REPOS CLONED & AUDITED
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              All 3 Market Intelligence repositories (`edge-stats`, `whale-options`, `market-trackers` — 50 MCP tools combined) are already cloned under `repos/` and architected to plug directly into this unified tab using DuckDB + `node:sqlite` adapters.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
              <div className="flex items-center gap-2 text-emerald-400">
                <Layers className="h-4 w-4" />
                <h3 className="text-sm font-semibold text-slate-100">Statistical Edge (`edge-stats`)</h3>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                DuckDB + Parquet engine computing `P(outcome | conditions)` with Wilson 95% CI, 42 built-in presets, stability splits, and Live Board (10 MCP tools).
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
              <div className="flex items-center gap-2 text-cyan-400">
                <Radar className="h-4 w-4" />
                <h3 className="text-sm font-semibold text-slate-100">Options Flow & GEX (`whale-options`)</h3>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                Live Sweeps/Blocks/Splits classifier, 6-component transparent Whale Score, Strike×Expiry GEX Heatmap, Max Pain, and IV Rank via `node:sqlite` FlightRecorder (16 MCP tools).
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
              <div className="flex items-center gap-2 text-amber-400">
                <Database className="h-4 w-4" />
                <h3 className="text-sm font-semibold text-slate-100">Public Trackers (`market-trackers`)</h3>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                18 US public datasets (Congress PTR, SEC Form 4 Insiders, 13F, Federal Contracts, FINRA Short Vol, CFTC COT, FOMC/Fed) via `node:sqlite` SqlDriver (24 MCP tools).
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-5">
          <div className="flex items-center gap-2 text-emerald-300">
            <Bot className="h-5 w-5" />
            <h2 className="text-base font-bold">Gemini Multi-Agent Studio & Unified MCP Gateway</h2>
            <span className="ml-auto rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] text-emerald-200">
              NEXT UP: MILESTONE 2
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            Milestone 1 already wired the deterministic closed loop (`PineTS` → `prop-firm-sim-core` Risk Gate → `trade-relay` 9 Guardrails → Persistent Simulator → `journal-core` Edge Score v2). Milestone 2 upgrades the brain with **Gemini API (`@google/genai`)** Multi-Agent orchestration (`Analyst` → `Risk Officer` → `Execution` → `Reflection Coach`) and exposes the single unified `/mcp` endpoint.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[
            {
              title: "1. Market Analyst Agent (Gemini)",
              desc: "Synthesizes PineTS strategy signals, edge-stats conditional probabilities, options GEX flow, and public filings into a structured TradeThesis.",
            },
            {
              title: "2. Risk Officer Agent (Hard Gate + Monte Carlo)",
              desc: "Combines deterministic prop-firm-sim RuleState floor headroom with optimal_risk sizing before approving any position.",
            },
            {
              title: "3. Execution Agent (trade-relay Guardrails)",
              desc: "Routes bracket orders with SL/TP through all 9 safety rails and broadcasts live chart marks onto Vela.",
            },
            {
              title: "4. Reflection Coach Agent (Journal Memory)",
              desc: "Reviews closed round trips and Edge Score v2 changes to update Playbook & Mistake Memory fed back to the Analyst.",
            },
          ].map((item) => (
            <div key={item.title} className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
              <div className="flex items-center gap-2 text-emerald-400">
                <Sparkles className="h-4 w-4" />
                <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
              </div>
              <p className="mt-1.5 text-xs text-slate-400">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
