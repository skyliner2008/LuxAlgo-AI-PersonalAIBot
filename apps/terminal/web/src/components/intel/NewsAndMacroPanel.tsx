import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Calendar, ExternalLink, Newspaper, RefreshCw } from "lucide-react";
import { api } from "../../api";
import { useI18n } from "../../i18n";

interface NewsAndMacroPanelProps {
  activeSymbol: string;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

type NewsRes = Awaited<ReturnType<typeof api.getLiveNews>>;
type CalRes = Awaited<ReturnType<typeof api.getEconomicCalendar>>;

const CURRENCIES = ["ALL", "USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "CNY"];

export function NewsAndMacroPanel({ activeSymbol, onToast }: NewsAndMacroPanelProps) {
  const { lang } = useI18n();
  const isTh = lang === "th";
  const [news, setNews] = useState<NewsRes | null>(null);
  const [calendar, setCalendar] = useState<CalRes | null>(null);
  const [currency, setCurrency] = useState("ALL");
  const [highOnly, setHighOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(
    async (force = false) => {
      setLoading(true);
      try {
        const [nRes, cRes] = await Promise.all([
          api.getLiveNews(activeSymbol, 30, force),
          api.getEconomicCalendar(currency, highOnly ? "High,Medium" : "", force),
        ]);
        setNews(nRes);
        setCalendar(cRes);
      } catch (e) {
        onToast("err", e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [activeSymbol, currency, highOnly, onToast],
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const impactBadge = (impact: string) => {
    if (impact === "High") return "border-rose-500/50 bg-rose-500/15 text-rose-300";
    if (impact === "Medium") return "border-amber-500/50 bg-amber-500/15 text-amber-300";
    if (impact === "Holiday") return "border-slate-600 bg-slate-800 text-slate-400";
    return "border-sky-500/40 bg-sky-500/10 text-sky-300";
  };

  return (
    <div className="space-y-4">
      {calendar?.upcomingBlackout && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-500/50 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span className="font-semibold">
              {isTh ? "เตือนข่าวเศรษฐกิจแรง (Forex Factory):" : "Forex Factory High-Impact Alert:"}
            </span>
            <span className="font-mono">
              [{calendar.upcomingBlackout.country}] {calendar.upcomingBlackout.title} (
              {calendar.upcomingBlackout.minutesUntil >= 0
                ? `in ${calendar.upcomingBlackout.minutesUntil}m`
                : `${Math.abs(calendar.upcomingBlackout.minutesUntil)}m ago`}
              )
            </span>
          </div>
          <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300">
            HIGH IMPACT
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Multi-Source Free News Feed */}
        <div className="rounded-lg border border-slate-800 bg-[#0c1018] p-4 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-slate-100">
                {isTh ? `ข่าวสดหลายแหล่ง · ${activeSymbol}` : `Multi-Source Live News · ${activeSymbol}`}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {news && (
                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                  {news.sourcesOk.length}/{news.sourcesQueried.length} feeds ({news.sourcesOk.join(", ")})
                </span>
              )}
              <button
                type="button"
                onClick={() => void loadAll(true)}
                className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
                {isTh ? "รีเฟรช" : "Refresh"}
              </button>
            </div>
          </div>

          <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
            {loading && !news ? (
              <div className="py-12 text-center font-mono text-xs text-slate-400">Loading live news...</div>
            ) : !news?.items?.length ? (
              <div className="py-12 text-center font-mono text-xs text-slate-500">
                {isTh ? "ไม่พบข่าวล่าสุดในขณะนี้" : "No live headlines available."}
              </div>
            ) : (
              news.items.map((item) => (
                <a
                  key={item.id}
                  href={item.link || "#"}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-md border border-slate-800/80 bg-[#090d14] p-3 transition hover:border-cyan-500/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-medium text-slate-100 leading-snug">{item.title}</div>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                    <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">{item.source}</span>
                    {item.tags.map((tag) => (
                      <span key={tag} className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        {tag}
                      </span>
                    ))}
                    <span className="ml-auto text-slate-500">
                      {new Date(item.publishedAt).toLocaleString([], {
                        month: "short",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      })}
                    </span>
                  </div>
                </a>
              ))
            )}
          </div>
        </div>

        {/* Right: Forex Factory Economic Calendar */}
        <div className="rounded-lg border border-slate-800 bg-[#0c1018] p-4 xl:col-span-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-bold text-slate-100">
                {isTh ? "ปฏิทินเศรษฐกิจ Forex Factory" : "Forex Factory Economic Calendar"}
              </h3>
            </div>
            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-amber-300">
              {calendar?.source ?? "ForexFactory"} · {calendar?.events.length ?? 0}
            </span>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {CURRENCIES.map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setCurrency(cur)}
                className={`rounded px-2 py-0.5 font-mono text-[10px] transition ${
                  currency === cur
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "border border-slate-800 bg-[#080b11] text-slate-400 hover:text-slate-200"
                }`}
              >
                {cur}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setHighOnly((v) => !v)}
              className={`ml-auto rounded px-2 py-0.5 font-mono text-[10px] border ${
                highOnly
                  ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                  : "border-slate-800 bg-[#080b11] text-slate-400"
              }`}
            >
              {isTh ? "เฉพาะแรง/กลาง" : "High+Med"}
            </button>
          </div>

          <div className="max-h-[520px] space-y-1.5 overflow-y-auto pr-1">
            {!calendar?.events?.length ? (
              <div className="py-10 text-center font-mono text-xs text-slate-500">
                {isTh ? "ไม่มีตัวเลขเศรษฐกิจตรงตัวกรอง" : "No events matching filter."}
              </div>
            ) : (
              calendar.events.map((ev) => (
                <div
                  key={ev.id}
                  className={`rounded border px-3 py-2 text-xs ${
                    ev.isUpcomingSoon
                      ? "border-rose-500/50 bg-rose-950/25"
                      : "border-slate-800/80 bg-[#090d14]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                        {ev.country}
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${impactBadge(ev.impact)}`}>
                        {ev.impact}
                      </span>
                      <span className="truncate font-medium text-slate-100">{ev.title}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-slate-400">
                      {new Date(ev.date).toLocaleString([], {
                        weekday: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      })}
                    </span>
                  </div>
                  {(ev.forecast || ev.previous || ev.actual) && (
                    <div className="mt-1 flex gap-3 font-mono text-[10px] text-slate-400">
                      {ev.actual && <span className="text-emerald-300">Act: {ev.actual}</span>}
                      {ev.forecast && <span>Fcst: {ev.forecast}</span>}
                      {ev.previous && <span>Prev: {ev.previous}</span>}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
