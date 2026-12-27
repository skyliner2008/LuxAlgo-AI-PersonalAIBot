import React, { useState } from "react";
import { ChevronRight } from "lucide-react";

export interface CollapsibleAuditSectionProps {
  /** Unique `localStorage` key used to persist open/closed preference. */
  storageKey: string;
  /** Localized header title. */
  title: string;
  /** Optional count of secondary audit panels housed inside. */
  count?: number;
  /** Optional compact status badge shown even while collapsed. */
  statusBadge?: React.ReactNode;
  /** Optional default expanded state (defaults to `false` for progressive disclosure). */
  defaultOpen?: boolean;
  /** Compact variant for embedding inside cards (e.g., Monte Carlo matrix). */
  compact?: boolean;
  children: React.ReactNode;
}

function readInitialOpen(storageKey: string, defaultOpen: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === "1") return true;
    if (raw === "0") return false;
  } catch {
    // Ignore storage access errors in private/sandboxed browsing contexts
  }
  return defaultOpen;
}

/**
 * Reusable progressive-disclosure accordion for secondary diagnostic & audit
 * panels across Web tabs (`ExecutionTab`, `RiskTab`, `JournalTab`, `AgentsTab`,
 * `TerminalTab`). Collapsed by default and persisted in `localStorage` so core
 * trading controls stay cleanly above the fold at 1024px–1440px.
 */
export function CollapsibleAuditSection({
  storageKey,
  title,
  count,
  statusBadge,
  defaultOpen = false,
  compact = false,
  children,
}: CollapsibleAuditSectionProps) {
  const [open, setOpen] = useState<boolean>(() => readInitialOpen(storageKey, defaultOpen));

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {
        // Non-fatal
      }
      return next;
    });
  };

  return (
    <div
      className={
        compact
          ? "mt-2 border-t border-slate-800/70 pt-1.5"
          : "rounded border border-slate-800/80 bg-[#090c13]/75"
      }
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className={`flex w-full items-center justify-between gap-2 text-left transition hover:text-slate-100 ${
          compact ? "py-0.5 text-[10px] text-slate-400" : "px-2.5 py-1.5 text-[10.5px] text-slate-300"
        }`}
      >
        <span className="flex min-w-0 items-center gap-1.5 font-sans font-semibold">
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 text-cyan-400/90 transition-transform duration-150 ${
              open ? "rotate-90" : ""
            }`}
          />
          <span className="truncate">{title}</span>
          {typeof count === "number" && count > 0 && (
            <span className="shrink-0 rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-400 tabular-nums">
              {count}
            </span>
          )}
        </span>
        {statusBadge && <span className="shrink-0">{statusBadge}</span>}
      </button>
      {open && (
        <div className={compact ? "mt-1.5 space-y-1.5" : "space-y-2 border-t border-slate-800/70 p-2"}>
          {children}
        </div>
      )}
    </div>
  );
}
