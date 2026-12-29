import type { ComponentProps } from "react";
import { Activity, Code2 } from "lucide-react";
import { useI18n } from "../../i18n";
import { OrderTicketPanel } from "./OrderTicketPanel";
import { PineStudioDrawer } from "./PineStudioDrawer";

interface TerminalRightDockProps {
  rightPane: "order" | "pine";
  setRightPane: (pane: "order" | "pine") => void;
  orderProps: ComponentProps<typeof OrderTicketPanel>;
  pineProps: ComponentProps<typeof PineStudioDrawer>;
}

export function TerminalRightDock({
  rightPane,
  setRightPane,
  orderProps,
  pineProps,
}: TerminalRightDockProps) {
  const { t } = useI18n();
  return (
    <div className="flex w-[370px] shrink-0 flex-col bg-[#0c1018]">
      <div className="grid grid-cols-2 border-b border-slate-800/80">
        <button
          onClick={() => setRightPane("order")}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition ${
            rightPane === "order"
              ? "border-b-2 border-emerald-400 bg-[#111725] text-emerald-300"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Activity className="h-3.5 w-3.5" /> {t("term.orderBracketsTab")}
        </button>
        <button
          onClick={() => setRightPane("pine")}
          className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition ${
            rightPane === "pine"
              ? "border-b-2 border-amber-400 bg-[#111725] text-amber-300"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Code2 className="h-3.5 w-3.5" /> {t("term.pineStudioTab")}
        </button>
      </div>

      {rightPane === "order" ? (
        <OrderTicketPanel {...orderProps} />
      ) : (
        <PineStudioDrawer {...pineProps} />
      )}
    </div>
  );
}
