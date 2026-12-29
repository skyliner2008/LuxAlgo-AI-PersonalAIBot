import { Suspense, lazy } from "react";
import type { FeedMode, PriceAlert } from "@luxalgo-ai/shared";
import type { PaletteCommandItem } from "../commandPalette";
import type { SystemDiagnosticsView, WorkspaceTab } from "../types";

const AlertsPanelModal = lazy(() =>
  import("./AlertsPanelModal").then((m) => ({ default: m.AlertsPanelModal })),
);
const CommandPaletteModal = lazy(() =>
  import("./CommandPaletteModal").then((m) => ({ default: m.CommandPaletteModal })),
);
const SystemDiagnosticsModal = lazy(() =>
  import("./SystemDiagnosticsModal").then((m) => ({ default: m.SystemDiagnosticsModal })),
);
const ShortcutsHelpModal = lazy(() =>
  import("./ShortcutsHelpModal").then((m) => ({ default: m.ShortcutsHelpModal })),
);
const TradingViewSearchModal = lazy(() =>
  import("./TradingViewSearchModal").then((m) => ({ default: m.TradingViewSearchModal })),
);
const WorkspaceBackupModal = lazy(() =>
  import("./WorkspaceBackupModal").then((m) => ({ default: m.WorkspaceBackupModal })),
);

interface GlobalAppModalsProps {
  activeSymbol: string;
  activePrice: number;
  alerts: PriceAlert[];
  wsConnected: boolean;
  diagnostics: SystemDiagnosticsView | null;
  diagnosticsLoading: boolean;
  diagnosticsError: string | null;
  paletteItems: PaletteCommandItem[];
  executePaletteItem: (id: string) => void;
  tvSearchOpen: boolean;
  setTvSearchOpen: (open: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  alertsOpen: boolean;
  setAlertsOpen: (open: boolean) => void;
  diagnosticsOpen: boolean;
  setDiagnosticsOpen: (open: boolean) => void;
  backupOpen: boolean;
  setBackupOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  setActiveTab: (tab: WorkspaceTab) => void;
  onSelectMarket: (next: { feedMode?: FeedMode; symbol?: string }) => Promise<void>;
  onRefreshState: () => Promise<void>;
  onRefreshDiagnostics: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function GlobalAppModals({
  activeSymbol,
  activePrice,
  alerts,
  wsConnected,
  diagnostics,
  diagnosticsLoading,
  diagnosticsError,
  paletteItems,
  executePaletteItem,
  tvSearchOpen,
  setTvSearchOpen,
  paletteOpen,
  setPaletteOpen,
  alertsOpen,
  setAlertsOpen,
  diagnosticsOpen,
  setDiagnosticsOpen,
  backupOpen,
  setBackupOpen,
  shortcutsOpen,
  setShortcutsOpen,
  setActiveTab,
  onSelectMarket,
  onRefreshState,
  onRefreshDiagnostics,
  onToast,
}: GlobalAppModalsProps) {
  return (
    <>
      {tvSearchOpen && (
        <Suspense fallback={null}>
          <TradingViewSearchModal
            onClose={() => setTvSearchOpen(false)}
            onSelectSymbol={(sym) => {
              setActiveTab("terminal");
              void onSelectMarket({ feedMode: "tradingview", symbol: sym });
            }}
          />
        </Suspense>
      )}

      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            items={paletteItems}
            onExecute={executePaletteItem}
            onOpenGlobalSearch={() => setTvSearchOpen(true)}
            onClose={() => setPaletteOpen(false)}
          />
        </Suspense>
      )}

      {alertsOpen && (
        <Suspense fallback={null}>
          <AlertsPanelModal
            alerts={alerts}
            activeSymbol={activeSymbol}
            livePrice={activePrice}
            onRefresh={onRefreshState}
            onToast={onToast}
            onClose={() => setAlertsOpen(false)}
          />
        </Suspense>
      )}

      {diagnosticsOpen && (
        <Suspense fallback={null}>
          <SystemDiagnosticsModal
            diagnostics={diagnostics}
            loading={diagnosticsLoading}
            error={diagnosticsError}
            wsConnected={wsConnected}
            onRefresh={() => void onRefreshDiagnostics()}
            onOpenBackup={() => {
              setDiagnosticsOpen(false);
              setBackupOpen(true);
            }}
            onClose={() => setDiagnosticsOpen(false)}
          />
        </Suspense>
      )}

      {backupOpen && (
        <Suspense fallback={null}>
          <WorkspaceBackupModal
            onRefresh={onRefreshState}
            onToast={onToast}
            onClose={() => setBackupOpen(false)}
          />
        </Suspense>
      )}

      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsHelpModal onClose={() => setShortcutsOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
