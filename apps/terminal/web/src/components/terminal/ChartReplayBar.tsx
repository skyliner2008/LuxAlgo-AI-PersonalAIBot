import { FastForward, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from "lucide-react";

interface ChartReplayBarProps {
  active: boolean;
  totalBars: number;
  replayIndex: number;
  playing: boolean;
  speedMs: number;
  currentTimeSec?: number;
  onToggle: () => void;
  onSetIndex: (idx: number) => void;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onStep: (delta: number) => void;
  onJumpLive: () => void;
}

export function ChartReplayBar({
  active,
  totalBars,
  replayIndex,
  playing,
  speedMs,
  currentTimeSec,
  onToggle,
  onSetIndex,
  onTogglePlay,
  onCycleSpeed,
  onStep,
  onJumpLive,
}: ChartReplayBarProps) {
  const minBars = Math.min(25, Math.max(1, totalBars));
  const speedLabel = speedMs <= 250 ? "4x" : speedMs <= 500 ? "2x" : "1x";
  const tsText = currentTimeSec
    ? new Date(currentTimeSec < 1e12 ? currentTimeSec * 1000 : currentTimeSec).toLocaleString([], {
        month: "short",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "";

  if (!active) {
    return (
      <div className="flex items-center justify-end border-b border-slate-800/70 bg-[#090d14] px-3 py-1">
        <button
          type="button"
          disabled={totalBars < 30}
          onClick={onToggle}
          className="flex items-center gap-1.5 rounded border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-300 transition hover:bg-cyan-500/20 disabled:opacity-40"
        >
          <RotateCcw className="h-3 w-3" />
          Bar Replay
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-amber-500/40 bg-amber-950/25 px-3 py-1.5 font-mono text-[11px]">
      <span className="rounded bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-200">
        REPLAY {replayIndex}/{totalBars}
      </span>
      {tsText && <span className="text-slate-300">{tsText}</span>}

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onStep(-1)}
          title="Step Back"
          className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-200 hover:border-cyan-400"
        >
          <SkipBack className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          title={playing ? "Pause" : "Play"}
          className="rounded border border-emerald-500/50 bg-emerald-500/20 px-2 py-1 text-emerald-200 hover:bg-emerald-500/30"
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={() => onStep(1)}
          title="Step Forward"
          className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-200 hover:border-cyan-400"
        >
          <SkipForward className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onCycleSpeed}
          className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-amber-300 hover:border-amber-400"
        >
          <FastForward className="h-3 w-3" /> {speedLabel}
        </button>
      </div>

      <input
        type="range"
        min={minBars}
        max={Math.max(minBars, totalBars)}
        value={Math.min(Math.max(replayIndex, minBars), Math.max(minBars, totalBars))}
        onChange={(e) => onSetIndex(Number(e.target.value))}
        className="h-1.5 min-w-[120px] flex-1 accent-amber-400"
      />

      <button
        type="button"
        onClick={onJumpLive}
        className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/25"
      >
        <X className="h-3 w-3" /> Exit Live
      </button>
    </div>
  );
}
