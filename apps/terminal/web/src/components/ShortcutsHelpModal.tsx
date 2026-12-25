import { useEffect } from "react";
import { Keyboard, X } from "lucide-react";
import { KEYBOARD_SHORTCUT_GROUPS } from "../commandPalette";
import { useI18n } from "../i18n";

interface ShortcutsHelpModalProps {
  onClose: () => void;
}

export function ShortcutsHelpModal({ onClose }: ShortcutsHelpModalProps) {
  const { t } = useI18n();

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
        className="w-full max-w-lg rounded-xl border border-slate-700/90 bg-[#0d121c] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-cyan-400" />
            <h2 id="shortcuts-modal-title" className="text-sm font-bold text-slate-100">
              {t("shortcuts.title")}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("shortcuts.closeCd")}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {KEYBOARD_SHORTCUT_GROUPS.map((group) => (
            <div key={group.id}>
              <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                {t(group.titleKey)}
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {group.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#090c13] px-3 py-2 text-xs"
                  >
                    <span className="truncate text-slate-200">{t(item.labelKey)}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded border border-slate-600/80 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="rounded-lg border border-slate-800/90 bg-[#090c13] px-3 py-2 text-[11px] leading-relaxed text-slate-400">
            {t("shortcuts.focusGuardNote")}
          </div>
        </div>
      </div>
    </div>
  );
}
