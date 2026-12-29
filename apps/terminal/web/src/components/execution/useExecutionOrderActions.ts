import { useState } from "react";
import { api } from "../../api";
import { useI18n } from "../../i18n";
import { filterWorkingOrders } from "../../ordersFilter";
import type { OrderView } from "../../types";

interface UseExecutionOrderActionsParams {
  openOrders: readonly OrderView[];
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

/**
 * Extracted working-order edit/cancel/orphan/bulk-cancel actions hook
 * from `ExecutionTab.tsx` (Wave 95, Cycle 541) — zero UI/API/i18n drift.
 */
export function useExecutionOrderActions({
  openOrders,
  onRefresh,
  onToast,
}: UseExecutionOrderActionsParams) {
  const { t } = useI18n();
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editPriceText, setEditPriceText] = useState("");
  const [editQtyText, setEditQtyText] = useState("");
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);
  const [orphanBusy, setOrphanBusy] = useState(false);
  const [orderSymFilter, setOrderSymFilter] = useState<string | null>(null);
  const [confirmBulkCancelSym, setConfirmBulkCancelSym] = useState<string | null>(null);
  const [bulkCanceling, setBulkCanceling] = useState(false);

  const openEditOrder = (ord: OrderView) => {
    setEditingOrderId(ord.id);
    const price = ord.limitPrice ?? ord.stopPrice ?? 0;
    setEditPriceText(price > 0 ? String(price) : "");
    setEditQtyText(ord.quantity !== undefined ? String(ord.quantity) : "");
  };

  const handleSaveOrderEdit = async (ord: OrderView) => {
    const parsedPrice = Number(editPriceText);
    const parsedQty = editQtyText.trim() ? Number(editQtyText) : undefined;
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      onToast("err", "Price must be a positive number");
      return;
    }
    if (parsedQty !== undefined && (!Number.isFinite(parsedQty) || parsedQty <= 0)) {
      onToast("err", "Quantity must be a positive number");
      return;
    }
    const patch: { limitPrice?: number; stopPrice?: number; quantity?: number } = {};
    if (ord.type === "limit" || ord.type === "stop_limit") patch.limitPrice = parsedPrice;
    else patch.stopPrice = parsedPrice;
    if (parsedQty !== undefined) patch.quantity = parsedQty;
    setOrderBusyId(ord.id);
    try {
      const res = await api.modifyOrder(ord.id, patch);
      if (!res.ok) {
        onToast("err", res.error ?? "Failed to modify order");
        return;
      }
      const legLabel = ord.clientOrderId?.endsWith(":tp")
        ? "TP"
        : ord.clientOrderId?.endsWith(":sl")
          ? "SL"
          : ord.type.toUpperCase();
      onToast("ok", `Updated ${ord.symbol} ${legLabel} -> $${parsedPrice}`);
      setEditingOrderId(null);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setOrderBusyId(null);
    }
  };

  const handleCancelLeg = async (ord: OrderView) => {
    setOrderBusyId(ord.id);
    try {
      await api.cancelOrder(ord.id);
      const legLabel = ord.clientOrderId?.endsWith(":tp")
        ? "TP"
        : ord.clientOrderId?.endsWith(":sl")
          ? "SL"
          : ord.type.toUpperCase();
      onToast("warn", `Canceled ${ord.symbol} ${legLabel} leg`);
      if (editingOrderId === ord.id) setEditingOrderId(null);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setOrderBusyId(null);
    }
  };

  const handleCancelOrphanedLegs = async (orphans: readonly OrderView[]) => {
    if (orphans.length === 0 || orphanBusy) return;
    setOrphanBusy(true);
    let canceled = 0;
    try {
      for (const ord of orphans) {
        try {
          await api.cancelOrder(ord.id);
          canceled += 1;
        } catch {
          // continue canceling remaining orphan legs
        }
      }
      if (canceled > 0) {
        onToast("warn", `${t("exec.brk.canceledOrphans")} (${canceled}/${orphans.length})`);
      } else {
        onToast("err", t("exec.brk.cancelErr"));
      }
      await onRefresh();
    } finally {
      setOrphanBusy(false);
    }
  };

  const handleBulkCancelSymbol = async (symbol: string) => {
    const targets = filterWorkingOrders(openOrders as OrderView[], symbol);
    if (targets.length === 0) {
      setConfirmBulkCancelSym(null);
      return;
    }
    setBulkCanceling(true);
    let okCount = 0;
    let failCount = 0;
    for (const ord of targets) {
      try {
        await api.cancelOrder(ord.id);
        okCount += 1;
      } catch {
        failCount += 1;
      }
    }
    setBulkCanceling(false);
    setConfirmBulkCancelSym(null);
    setOrderSymFilter(null);
    if (failCount > 0) {
      onToast("err", `${t("exec.ord.cancelPartialErr")}: ${okCount}/${targets.length} (${symbol})`);
    } else {
      onToast("warn", `${t("exec.ord.canceledToast")}: ${okCount} (${symbol})`);
    }
    await onRefresh();
  };

  return {
    editingOrderId,
    setEditingOrderId,
    editPriceText,
    setEditPriceText,
    editQtyText,
    setEditQtyText,
    orderBusyId,
    orphanBusy,
    orderSymFilter,
    setOrderSymFilter,
    confirmBulkCancelSym,
    setConfirmBulkCancelSym,
    bulkCanceling,
    openEditOrder,
    handleSaveOrderEdit,
    handleCancelLeg,
    handleCancelOrphanedLegs,
    handleBulkCancelSymbol,
  };
}
