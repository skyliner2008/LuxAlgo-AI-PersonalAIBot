import { useCallback, useEffect, useState } from "react";
import { Compass, ExternalLink, Landmark, Layers, Play, Radar, RefreshCw, Timer } from "lucide-react";
import { api } from "../../api";
import { useI18n } from "../../i18n";

interface MarketLabPanelProps {
  activeSymbol: string;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onOpenSymbol?: (symbol: string) => void;
}

type ScanRes = Awaited<ReturnType<typeof api.scanSetups>>;
type SectorRes = Awaited<ReturnType<typeof api.getSectorRotation>>;
type CongressRes = Awaited<ReturnType<typeof api.getLiveCongressPtrs>>;

export function MarketLabPanel({ activeSymbol, onToast, onOpenSymbol }: MarketLabPanelProps) {
  const { lang } = useI18n();
  const isTh = lang === "th";

  // 1. Time Machine state
  const [tmSide, setTmSide] = useState<"LONG" | "SHORT">("LONG");
  const [tmEntry, setTmEntry] = useState("");
  const [tmSl, setTmSl] = useState("");
  const [tmTp, setTmTp] = useState("");
  const [tmPaths, setTmPaths] = useState(10000);
  const [tmHorizon, setTmHorizon] = useState(24);
  const [tmRunning, setTmRunning] = useState(false);
  const [tmResult, setTmResult] = useState<Record<string, unknown> | null>(null);

  // 2. Scanner + Regime + Sectors + Live Congress
  const [scanData, setScanData] = useState<ScanRes | null>(null);
  const [sectorData, setSectorData] = useState<SectorRes | null>(null);
  const [congressData, setCongressData] = useState<CongressRes | null>(null);
  const [memberFilter, setMemberFilter] = useState("");
  const [loading, setLoading] = useState(true);

  const loadLab = useCallback(
    async (member = "", force = false) => {
      setLoading(true);
      try {
        const [sc, sec, ptr] = await Promise.all([
          api.scanSetups(),
          api.getSectorRotation(),
          api.getLiveCongressPtrs(member, 20, force),
        ]);
        setScanData(sc);
        setSectorData(sec);
        setCongressData(ptr);
      } catch (e) {
        onToast("err", e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    void loadLab("", false);
  }, [loadLab]);

  const handleRunTimeMachine = async (override?: {
    symbol?: string;
    side?: "LONG" | "SHORT";
    entry?: number;
    stopLoss?: number;
    takeProfit?: number;
  }) => {
    setTmRunning(true);
    try {
      const res = await api.runTimeMachine({
        symbol: override?.symbol ?? activeSymbol,
        side: override?.side ?? tmSide,
        ...(override?.entry ? { entry: override.entry } : tmEntry ? { entry: Number(tmEntry) } : {}),
        ...(override?.stopLoss ? { stopLoss: override.stopLoss } : tmSl ? { stopLoss: Number(tmSl) } : {}),
        ...(override?.takeProfit ? { takeProfit: override.takeProfit } : tmTp ? { takeProfit: Number(tmTp) } : {}),
        paths: tmPaths,
        horizonBars: tmHorizon,
      });
      setTmResult(res.result);
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setTmRunning(false);
    }
  };

  const verdictStyle = (v: string) => {
    if (v === "FAVORABLE_EDGE") return "border-emerald-500/50 bg-emerald-500/15 text-emerald-300";
    if (v === "NEGATIVE_EDGE") return "border-rose-500/50 bg-rose-500/15 text-rose-300";
    return "border-amber-500/50 bg-amber-500/15 text-amber-300";
  };

  return (
    <div className="space-y-4">
      {/* Row 1: Trade Time Machine + Setup Scanner & Regime */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Trade Time Machine (10,000 Bootstrap Replays) */}
        <div className="rounded-lg border border-slate-800 bg-[#0c1018] p-4 xl:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Timer className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-slate-100">
                {isTh ? `Trade Time Machine · ${activeSymbol}` : `Trade Time Machine · ${activeSymbol}`}
              </h3>
            </div>
            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
              {tmPaths.toLocaleString()} Replays
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="col-span-2 flex gap-1.5">
              {(["LONG", "SHORT"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTmSide(s)}
                  className={`flex-1 rounded py-1.5 font-mono text-xs font-bold ${
                    tmSide === s
                      ? s === "LONG"
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"
                        : "bg-rose-500/20 text-rose-300 border border-rose-500/50"
                      : "border border-slate-800 bg-[#080b11] text-slate-400"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <input
              value={tmEntry}
              onChange={(e) => setTmEntry(e.target.value)}
              placeholder={isTh ? "ราคาเข้า (ว่าง=ราคาล่าสุด)" : "Entry (blank=last)"}
              className="rounded border border-slate-800 bg-[#080b11] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
            <input
              type="number"
              value={tmHorizon}
              onChange={(e) => setTmHorizon(Math.max(4, Math.min(120, Number(e.target.value) || 24)))}
              placeholder="Horizon bars"
              className="rounded border border-slate-800 bg-[#080b11] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
            <input
              value={tmSl}
              onChange={(e) => setTmSl(e.target.value)}
              placeholder={isTh ? "Stop Loss (ว่าง=0.6%)" : "Stop Loss (blank=0.6%)"}
              className="rounded border border-slate-800 bg-[#080b11] px-2.5 py-1.5 font-mono text-xs text-rose-200"
            />
            <input
              value={tmTp}
              onChange={(e) => setTmTp(e.target.value)}
              placeholder={isTh ? "Take Profit (ว่าง=1.2%)" : "Take Profit (blank=1.2%)"}
              className="rounded border border-slate-800 bg-[#080b11] px-2.5 py-1.5 font-mono text-xs text-emerald-200"
            />
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <select
              value={tmPaths}
              onChange={(e) => setTmPaths(Number(e.target.value))}
              className="rounded border border-slate-800 bg-[#080b11] px-2 py-1.5 font-mono text-xs text-slate-300"
            >
              <option value={2000}>2,000 paths</option>
              <option value={10000}>10,000 paths</option>
              <option value={20000}>20,000 paths</option>
            </select>
            <button
              type="button"
              disabled={tmRunning}
              onClick={() => void handleRunTimeMachine()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {tmRunning
                ? isTh ? "กำลังจำลอง..." : "Simulating..."
                : isTh ? "จำลองอนาคตก่อนเทรด (10K)" : "Run Time Machine (10K)"}
            </button>
          </div>

          {tmResult && (
            <div className="mt-3 space-y-2 rounded-md border border-slate-800 bg-[#080c12] p-3 font-mono text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">
                  {String(tmResult.symbol)} {String(tmResult.side)} · {String(tmResult.rewardRisk)}R
                </span>
                <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${verdictStyle(String(tmResult.verdict))}`}>
                  {String(tmResult.verdict)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded bg-emerald-500/10 p-2">
                  <div className="text-[10px] text-slate-400">TP First</div>
                  <div className="text-sm font-bold text-emerald-300">{String(tmResult.targetFirstPct)}%</div>
                </div>
                <div className="rounded bg-rose-500/10 p-2">
                  <div className="text-[10px] text-slate-400">SL First</div>
                  <div className="text-sm font-bold text-rose-300">{String(tmResult.stopFirstPct)}%</div>
                </div>
                <div className="rounded bg-slate-800/80 p-2">
                  <div className="text-[10px] text-slate-400">Avg R</div>
                  <div className={`text-sm font-bold ${Number(tmResult.avgR) >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                    {Number(tmResult.avgR) >= 0 ? "+" : ""}{String(tmResult.avgR)}R
                  </div>
                </div>
              </div>
              <div className="text-[10.5px] text-slate-400">
                BE WR: {String(tmResult.breakevenWinRatePct)}% · Open: {String(tmResult.openAtClosePct)}% · P10/P90:{" "}
                {String(tmResult.p10R)}R / +{String(tmResult.p90R)}R
              </div>
              <div className="text-[10.5px] text-cyan-300">
                Historical Replay: {String(tmResult.historicalTargetFirst)} TP / {String(tmResult.historicalStopFirst)} SL /{" "}
                {String(tmResult.historicalOpen)} Open (WR {String(tmResult.historicalWinRatePct)}%, Avg {String(tmResult.historicalAvgR)}R)
              </div>
            </div>
          )}
        </div>

        {/* Setup Scanner + Confirmed-Close Entry Timer + Regime Filter */}
        <div className="rounded-lg border border-slate-800 bg-[#0c1018] p-4 xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Radar className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-slate-100">
                {isTh ? "Setup Scanner · Entry Timer (ปิดแท่ง) · Regime Filter" : "Setup Scanner · Entry Timer · Regime Filter"}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void loadLab(memberFilter, false)}
              className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              {isTh ? "สแกนใหม่" : "Rescan"}
            </button>
          </div>

          <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
            {!scanData?.setups?.length ? (
              <div className="py-8 text-center font-mono text-xs text-slate-500">
                {isTh ? "ยังไม่พบ Setup ชัดเจนในแท่งเทียนชุดล่าสุด — ดู Regime ด้านล่าง" : "No triggered setups on latest bars."}
              </div>
            ) : (
              scanData.setups.map((s, idx) => (
                <div
                  key={`${s.symbol}-${s.pattern}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/90 bg-[#090d14] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono">
                      <button
                        type="button"
                        onClick={() => onOpenSymbol?.(s.symbol)}
                        className="font-bold text-slate-100 hover:text-cyan-300"
                      >
                        {s.symbol}
                      </button>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${s.side === "LONG" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>
                        {s.side}
                      </span>
                      <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-300">{s.pattern}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${s.entryStatus === "TRIGGERED" ? "bg-emerald-600/30 text-emerald-200" : "bg-amber-500/20 text-amber-300"}`}>
                        {s.entryStatus}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      {s.rationale} · Vol {s.volumeRatio}x · Conf {s.confidence}%
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTmSide(s.side);
                      setTmEntry(String(s.suggestedEntry));
                      setTmSl(String(s.suggestedStopLoss));
                      setTmTp(String(s.suggestedTakeProfit));
                      void handleRunTimeMachine({
                        symbol: s.symbol,
                        side: s.side,
                        entry: s.suggestedEntry,
                        stopLoss: s.suggestedStopLoss,
                        takeProfit: s.suggestedTakeProfit,
                      });
                    }}
                    className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    {isTh ? "ทดสอบใน Time Machine" : "Test in Time Machine"}
                  </button>
                </div>
              ))
            )}
          </div>

          {scanData?.regimes?.length ? (
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-800/80 pt-2.5 font-mono text-[10px]">
              {scanData.regimes.slice(0, 8).map((r) => (
                <span key={r.symbol} className="rounded border border-slate-800 bg-[#080c12] px-2 py-0.5 text-slate-300">
                  <b className="text-slate-100">{r.symbol}</b>: {r.regime} (ER {r.efficiencyRatio10} · ATR {r.atrPct}%)
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* Row 2: Sector Rotation Map + Live US Congress PTR ("Pelosi Tracker") */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-lg border border-slate-800 bg-[#0c1018] p-4 xl:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-bold text-slate-100">
                {isTh ? "แผนที่หมุนเวียนกลุ่มสินทรัพย์ (Sector Rotation)" : "Sector & Asset-Class Rotation Map"}
              </h3>
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              Benchmark: {sectorData ? `${sectorData.benchmarkAvgPct >= 0 ? "+" : ""}${sectorData.benchmarkAvgPct}%` : "—"}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(sectorData?.sectors ?? []).map((sec) => {
              const up = sec.avgChangePct >= 0;
              return (
                <div key={sec.sector} className="rounded border border-slate-800/80 bg-[#090d14] p-3 text-xs">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold text-slate-100">{sec.sector}</span>
                    <span className={up ? "text-emerald-300 font-bold" : "text-rose-300 font-bold"}>
                      {up ? "+" : ""}{sec.avgChangePct}%
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-400">
                    <span>RS: {sec.relativeStrength >= 0 ? "+" : ""}{sec.relativeStrength}%</span>
                    <span>{sec.advancers}▲ / {sec.decliners}▼ ({sec.count})</span>
                  </div>
                  {sec.leader && (
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px]">
                      <span className="text-emerald-300">Top: {sec.leader.symbol} ({sec.leader.changePct}%)</span>
                      {sec.laggard && sec.laggard.symbol !== sec.leader.symbol && (
                        <span className="text-rose-300">Lag: {sec.laggard.symbol} ({sec.laggard.changePct}%)</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Live House Clerk Congress PTR Tracker */}
        <div className="rounded-lg border border-slate-800 bg-[#0c1018] p-4 xl:col-span-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-bold text-slate-100">
                {isTh ? "Congress PTR สด (House Clerk / Pelosi Tracker)" : "Live US Congress PTR Disclosures"}
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                value={memberFilter}
                onChange={(e) => setMemberFilter(e.target.value)}
                placeholder={isTh ? "ค้นหาชื่อ เช่น Pelosi" : "Filter e.g. Pelosi"}
                className="w-36 rounded border border-slate-800 bg-[#080b11] px-2 py-1 font-mono text-[11px] text-slate-100"
              />
              <button
                type="button"
                onClick={() => void loadLab(memberFilter, false)}
                className="rounded bg-amber-500/20 px-2 py-1 font-mono text-[10px] font-semibold text-amber-300 hover:bg-amber-500/30"
              >
                <Compass className="inline h-3 w-3 mr-0.5" />
                {isTh ? "ค้นหา" : "Filter"}
              </button>
            </div>
          </div>

          <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
            {!congressData?.filings?.length ? (
              <div className="py-8 text-center font-mono text-xs text-slate-500">
                {isTh ? "ไม่พบรายการ PTR ที่ตรงกับเงื่อนไข" : "No PTR filings found."}
              </div>
            ) : (
              congressData.filings.map((f) => (
                <a
                  key={f.docId}
                  href={f.pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded border border-slate-800/80 bg-[#090d14] px-3 py-2 text-xs hover:border-amber-500/40"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-100">{f.member}</span>
                    <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                      {f.stateDistrict}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[10px] text-amber-300">
                    <span>{f.filingDate}</span>
                    <ExternalLink className="h-3 w-3 text-slate-400" />
                  </div>
                </a>
              ))
            )}
          </div>
          {congressData && (
            <div className="mt-2 font-mono text-[10px] text-slate-500">
              {congressData.source} ({congressData.year}) · {congressData.totalFilings} total PTRs · Public STOCK Act disclosure (30–45d reporting window)
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
