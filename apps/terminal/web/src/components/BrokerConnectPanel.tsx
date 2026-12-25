import { useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Eye, Lock, Search, ShieldCheck, X } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { BrokerView } from "../types";

interface BrokerConnectPanelProps {
  brokers: BrokerView[];
  initialBrokerId?: string | null;
  onClose: () => void;
  onConnected: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

/**
 * Watch-Only 22-Broker Connect Wizard powered by `@luxalgo/broker-sdk`'s live
 * broker catalog (`displayName`, `credentials`, `readOnlySetup`).
 * Credentials are encrypted locally (AES-256-GCM) and never leave this machine.
 */
export function BrokerConnectPanel({
  brokers,
  initialBrokerId,
  onClose,
  onConnected,
  onToast,
}: BrokerConnectPanelProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialBrokerId ?? null);
  const [label, setLabel] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [skipValidation, setSkipValidation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedBroker = useMemo(
    () => brokers.find((b) => b.id === selectedId) ?? null,
    [brokers, selectedId],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return brokers;
    return brokers.filter(
      (b) => b.displayName.toLowerCase().includes(q) || b.id.toLowerCase().includes(q),
    );
  }, [brokers, query]);

  const handleSelect = (b: BrokerView) => {
    setSelectedId(b.id);
    setLabel(`${b.displayName} Watch`);
    setValues({});
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBroker) return;
    setError(null);

    const fields = selectedBroker.credentials ?? [];
    for (const f of fields) {
      const optional = f.label.toLowerCase().includes("(optional");
      if (!optional && !(values[f.key] ?? "").trim()) {
        setError(`Please fill in "${f.label}".`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await api.addWatchAccount({
        broker: selectedBroker.id,
        label: label.trim() || `${selectedBroker.displayName} Watch`,
        credentials: values,
        skipValidation,
      });
      if (!res.ok) {
        setError(res.error ?? "Connection failed. Verify your read-only keys and try again.");
        return;
      }
      onToast(
        "ok",
        `Connected ${selectedBroker.displayName} Watch-Only portfolio${skipValidation ? " (saved offline)" : " (live verified)"}`,
      );
      await onConnected();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-xl border border-slate-700/80 bg-[#0c111b] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                {selectedBroker
                  ? `${t("bc.connectPrefix")} ${selectedBroker.displayName} ${t("bc.watchOnlySuffix")}`
                  : `${t("bc.title")} (${brokers.length} ${t("bc.brokersWord")})`}
              </h3>
              <p className="text-[11px] text-slate-400">{t("bc.subtitle")}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[72vh] overflow-y-auto p-5">
          {!selectedBroker ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#080c14] px-3 py-2">
                <Search className="h-4 w-4 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("bc.filterPlaceholder")}
                  className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {filtered.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSelect(b)}
                    className="rounded-lg border border-slate-800 bg-[#0f1624] p-3 text-left transition hover:border-cyan-500/60 hover:bg-cyan-950/20"
                  >
                    <div className="truncate text-xs font-semibold text-slate-100">{b.displayName}</div>
                    <div className="mt-1 flex items-center justify-between font-mono text-[10px]">
                      <span className="text-slate-400">{b.credentials?.length ?? 1} field(s)</span>
                      <span className={b.supportsBars ? "text-emerald-400" : "text-slate-500"}>
                        {b.supportsBars ? "BARS + SYNC" : "PORTFOLIO"}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setError(null);
                }}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> {t("bc.backAll")} {brokers.length} {t("bc.brokersWord")}
              </button>

              {selectedBroker.readOnlySetup && (
                <div className="rounded-lg border border-cyan-500/30 border-l-4 border-l-cyan-400 bg-cyan-950/15 p-3 text-xs leading-relaxed text-slate-300">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-cyan-300">
                    <ShieldCheck className="h-3.5 w-3.5" /> {t("bc.setupGuide")} ({selectedBroker.displayName})
                  </div>
                  {selectedBroker.readOnlySetup}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs text-slate-300">{t("bc.connLabel")}</label>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={`${selectedBroker.displayName} Main`}
                  className="w-full rounded-md border border-slate-700 bg-[#080c14] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                />
              </div>

              {(selectedBroker.credentials ?? []).map((field) => (
                <div key={field.key}>
                  <label className="mb-1 flex items-center justify-between text-xs text-slate-300">
                    <span>{field.label}</span>
                    {field.secret && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-amber-400">
                        <Lock className="h-2.5 w-2.5" /> {t("bc.encrypted")}
                      </span>
                    )}
                  </label>
                  <input
                    type={field.secret ? "password" : "text"}
                    autoComplete="off"
                    value={values[field.key] ?? ""}
                    onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    placeholder={field.key === "walletAddress" ? "0x..." : `Enter ${field.label}`}
                    className="w-full rounded-md border border-slate-700 bg-[#080c14] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              ))}

              <label className="flex items-center gap-2 text-xs text-slate-400">
                <input
                  type="checkbox"
                  checked={skipValidation}
                  onChange={(e) => setSkipValidation(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900"
                />
                {t("bc.skipValidation")}
              </label>

              {error && (
                <div className="rounded-md border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-slate-800 pt-3">
                <span className="text-[11px] text-slate-500">{t("bc.reassure")}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-md bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
                  >
                    {t("bc.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {submitting ? t("bc.connecting") : t("bc.connectBtn")}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
