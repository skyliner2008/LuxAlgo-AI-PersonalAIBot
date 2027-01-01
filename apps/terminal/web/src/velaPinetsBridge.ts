import type { IndicatorHandle, Vela } from "@luxalgo/vela";
import type { PineWorkerEngine } from "@luxalgo/vela-pinets";

export type PineExecutionEngineMode = "backend" | "vela-worker";

export interface ClientPineIndicatorItem {
  id: string;
  title: string;
  addedAt: string;
}

export interface ClientPineRunOutcome {
  ok: boolean;
  id?: string;
  title?: string;
  durationMs: number;
  error?: string;
}

export interface VelaPinetsController {
  runScript: (source: string, titleHint?: string) => Promise<ClientPineRunOutcome>;
  removeIndicator: (id: string) => void;
  clearAll: () => void;
  terminateWorker: () => void;
  listActive: () => ClientPineIndicatorItem[];
  dispose: () => void;
}

const STORAGE_KEY = "luxalgo-ai:pine-engine-mode";

export function loadPineEngineMode(): PineExecutionEngineMode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === "vela-worker" ? "vela-worker" : "backend";
  } catch {
    return "backend";
  }
}

export function savePineEngineMode(mode: PineExecutionEngineMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

function extractPineTitle(source: string, fallback: string): string {
  const m = source.match(/(?:indicator|strategy)\s*\(\s*["']([^"']+)["']/i);
  return m?.[1]?.trim() || fallback;
}

/**
 * Lazy Web-Worker bridge connecting `@luxalgo/vela-pinets` (`PineWorkerEngine`)
 * to a live `Vela` chart instance without adding any bytes to initial page load.
 */
export function createVelaPinetsController(
  chart: Vela,
  onActiveChange?: (items: ClientPineIndicatorItem[]) => void,
): VelaPinetsController {
  let engine: PineWorkerEngine | null = null;
  let initPromise: Promise<PineWorkerEngine> | null = null;
  let seq = 0;
  let disposed = false;

  const handles = new Map<string, { handle: IndicatorHandle; meta: ClientPineIndicatorItem }>();

  const notify = () => {
    onActiveChange?.(Array.from(handles.values()).map((x) => x.meta));
  };

  const ensureEngine = async (): Promise<PineWorkerEngine> => {
    if (engine) return engine;
    if (!initPromise) {
      initPromise = import("@luxalgo/vela-pinets").then(({ PineWorkerEngine: WorkerCtor }) => {
        const instance = new WorkerCtor({
          workerUrl: "/workers/vela.pinets-worker.global.js",
          startupTimeoutMs: 12_000,
          props: "all",
          defaultProps: { initial_capital: 100_000 },
        });
        if (!disposed) {
          chart.registerEngine("pine", instance);
          engine = instance;
        } else {
          instance.terminate();
        }
        return instance;
      });
    }
    return initPromise;
  };

  return {
    async runScript(source: string, titleHint?: string): Promise<ClientPineRunOutcome> {
      const t0 = performance.now();
      const trimmed = source.trim();
      if (!trimmed) {
        return { ok: false, durationMs: 0, error: "Pine Script source is empty." };
      }
      if (disposed) {
        return { ok: false, durationMs: 0, error: "Chart instance was unmounted." };
      }
      try {
        await ensureEngine();
        const id = `vela-pine-${Date.now()}-${++seq}`;
        const title = extractPineTitle(trimmed, titleHint?.trim() || `Pine #${seq}`);
        const res = await chart.runIndicator(trimmed, { id, language: "pine" });
        const durationMs = Math.round(performance.now() - t0);
        if (!res.ok || !res.handle) {
          const errMsg = res.error instanceof Error ? res.error.message : String(res.error ?? "PineWorkerEngine execution failed");
          return { ok: false, durationMs, error: errMsg };
        }
        const meta: ClientPineIndicatorItem = {
          id,
          title,
          addedAt: new Date().toLocaleTimeString([], { hour12: false }),
        };
        handles.set(id, { handle: res.handle, meta });
        notify();
        return { ok: true, id, title, durationMs };
      } catch (e) {
        return {
          ok: false,
          durationMs: Math.round(performance.now() - t0),
          error: e instanceof Error ? e.message : String(e),
        };
      }
    },

    removeIndicator(id: string) {
      const entry = handles.get(id);
      if (!entry) return;
      try {
        entry.handle.remove();
      } catch {
        // ignore
      }
      handles.delete(id);
      notify();
    },

    clearAll() {
      for (const entry of handles.values()) {
        try {
          entry.handle.remove();
        } catch {
          // ignore
        }
      }
      handles.clear();
      notify();
    },

    terminateWorker() {
      for (const entry of handles.values()) {
        try {
          entry.handle.remove();
        } catch {
          // ignore
        }
      }
      handles.clear();
      if (engine) {
        try {
          engine.terminate();
        } catch {
          // ignore
        }
      }
      notify();
    },

    listActive() {
      return Array.from(handles.values()).map((x) => x.meta);
    },

    dispose() {
      disposed = true;
      for (const entry of handles.values()) {
        try {
          entry.handle.remove();
        } catch {
          // ignore
        }
      }
      handles.clear();
      if (engine) {
        try {
          engine.terminate();
        } catch {
          // ignore
        }
        engine = null;
      }
      initPromise = null;
    },
  };
}
