import { useState } from "react";
import { api } from "../../api";
import { pricePrecision } from "../../mtfAnalysis";

interface UseTerminalOrderTicketArgs {
  activeSymbol: string;
  livePrice: number;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  setRightPane: (pane: "order" | "pine") => void;
}

export function useTerminalOrderTicket({
  activeSymbol,
  livePrice,
  onRefresh,
  onToast,
  setRightPane,
}: UseTerminalOrderTicketArgs) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [orderType, setOrderType] = useState<"market" | "limit" | "stop" | "trailing_stop">("market");
  const [notional, setNotional] = useState<string>("5000");
  const [quantity, setQuantity] = useState<string>("");
  const [limitPrice, setLimitPrice] = useState<string>("");
  const [stopPrice, setStopPrice] = useState<string>("");
  const [trailPercent, setTrailPercent] = useState<string>("1.5");
  const [useBracket, setUseBracket] = useState<boolean>(true);
  const [slPct, setSlPct] = useState<string>("1.5");
  const [tpPct, setTpPct] = useState<string>("3.0");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmitOrder = async () => {
    setSubmitting(true);
    try {
      const qtyVal = quantity.trim() ? Number(quantity) : undefined;
      const notionalVal = !qtyVal && notional.trim() ? Number(notional) : undefined;
      const resolvedQty =
        orderType !== "market" && !qtyVal && notionalVal
          ? Number((notionalVal / livePrice).toFixed(activeSymbol.endsWith("USDT") ? 4 : 2))
          : qtyVal;

      const dec = pricePrecision(livePrice);
      const sl = useBracket
        ? Number((side === "buy" ? livePrice * (1 - Number(slPct) / 100) : livePrice * (1 + Number(slPct) / 100)).toFixed(dec))
        : undefined;
      const tp = useBracket
        ? Number((side === "buy" ? livePrice * (1 + Number(tpPct) / 100) : livePrice * (1 - Number(tpPct) / 100)).toFixed(dec))
        : undefined;

      const res = await api.placeOrder({
        action: side,
        symbol: activeSymbol,
        ...(resolvedQty !== undefined ? { quantity: resolvedQty } : { notional: notionalVal }),
        orderType,
        ...(orderType === "limit" ? { limitPrice: Number(limitPrice || livePrice) } : {}),
        ...(orderType === "stop" ? { stopPrice: Number(stopPrice || livePrice) } : {}),
        ...(orderType === "trailing_stop" ? { trailPercent: Number(trailPercent || 1.5) } : {}),
        ...(tp !== undefined ? { takeProfit: tp } : {}),
        ...(sl !== undefined ? { stopLoss: sl } : {}),
        price: livePrice,
      });

      if (!res.ok) {
        const blockReasons = res.riskCheck && !res.riskCheck.approved
          ? res.riskCheck.reasons.join("; ")
          : res.signalRecord?.decisions
              ?.filter((d) => d.outcome === "reject")
              .map((d) => `${d.rule}: ${d.reason ?? "blocked"}`)
              .join("; ") || res.signalRecord?.error || res.error || "Order rejected";
        onToast("warn", `Blocked: ${blockReasons}`);
      } else {
        onToast("ok", `${side.toUpperCase()} ${activeSymbol} executed via trade-relay @ $${livePrice.toFixed(2)}`);
      }
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseSymbol = async (symbol: string) => {
    const res = await api.placeOrder({ action: "close", symbol });
    onToast(res.ok ? "ok" : "warn", res.ok ? `Closed ${symbol} position` : `Close failed: ${res.error ?? "blocked"}`);
    await onRefresh();
  };

  const applyAtrPreset = ({
    side: nextSide,
    notional: nextNotional,
    slPct: nextSl,
    tpPct: nextTp,
  }: {
    side: "buy" | "sell";
    notional: string;
    slPct: string;
    tpPct: string;
  }) => {
    setSide(nextSide);
    setNotional(nextNotional);
    setQuantity("");
    setUseBracket(true);
    setSlPct(nextSl);
    setTpPct(nextTp);
    setRightPane("order");
  };

  return {
    side,
    setSide,
    orderType,
    setOrderType,
    notional,
    setNotional,
    quantity,
    setQuantity,
    limitPrice,
    setLimitPrice,
    stopPrice,
    setStopPrice,
    trailPercent,
    setTrailPercent,
    useBracket,
    setUseBracket,
    slPct,
    setSlPct,
    tpPct,
    setTpPct,
    submitting,
    handleSubmitOrder,
    handleCloseSymbol,
    applyAtrPreset,
  };
}
