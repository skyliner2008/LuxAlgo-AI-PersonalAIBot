import { createHmac } from "node:crypto";
import { connectTrading } from "@luxalgo/broker-sdk/orders";
import {
  UnsupportedOrderError,
  type BrokerPort,
  type PortCapabilities,
  type PortEquity,
  type PortOrder,
  type PortPosition,
} from "@luxalgo/trade-relay";

const BINANCE_TESTNET_API = "https://testnet.binance.vision";

const BINANCE_TESTNET_CAPABILITIES: PortCapabilities = {
  orderTypes: ["market", "limit"],
  brackets: false,
  trailing: false,
  notionalMarket: false,
  fractional: true,
};

interface BinanceBalanceRow {
  asset: string;
  free: string;
  locked: string;
}

interface BinanceAccountResp {
  balances?: BinanceBalanceRow[];
}

export interface BinanceTestnetPortOptions {
  id: string;
  credentials: {
    apiKey: string;
    apiSecret: string;
  };
  priceLookup?: (symbol: string) => number | undefined;
  fetch?: typeof globalThis.fetch;
}

/**
 * BrokerPort for Binance Spot Testnet backed by `@luxalgo/broker-sdk/orders`
 * (`connectTrading({ broker: "binance" })`).
 *
 * Pinned to `testnet.binance.vision` — live production orders are impossible
 * by construction.
 */
export function createBinanceTestnetPort(options: BinanceTestnetPortOptions): BrokerPort {
  const apiKey = options.credentials.apiKey.trim();
  const apiSecret = options.credentials.apiSecret.trim();
  const fetchImpl = options.fetch ?? globalThis.fetch;

  const trading = connectTrading({
    broker: "binance",
    credentials: { apiKey, apiSecret },
    fetch: fetchImpl,
  });

  const label = "binance-testnet (via broker-sdk)";

  const signedGet = async <T>(path: string, params: Record<string, string> = {}): Promise<T> => {
    const query = new URLSearchParams({
      ...params,
      recvWindow: "10000",
      timestamp: String(Date.now()),
    }).toString();
    const signature = createHmac("sha256", apiSecret).update(query).digest("hex");
    const res = await fetchImpl(`${BINANCE_TESTNET_API}${path}?${query}&signature=${signature}`, {
      method: "GET",
      headers: { "X-MBX-APIKEY": apiKey },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Binance Testnet HTTP ${res.status}: ${body.slice(0, 180)}`);
    }
    return (await res.json()) as T;
  };

  let cachedAcct: { at: number; data: BinanceAccountResp } | undefined;
  const fetchAccount = async (): Promise<BinanceAccountResp> => {
    if (cachedAcct && Date.now() - cachedAcct.at < 3000) return cachedAcct.data;
    const data = await signedGet<BinanceAccountResp>("/api/v3/account");
    cachedAcct = { at: Date.now(), data };
    return data;
  };

  const assetPriceUsdt = async (asset: string): Promise<number> => {
    const upper = asset.toUpperCase();
    if (upper === "USDT" || upper === "USDC" || upper === "FDUSD" || upper === "BUSD") return 1;
    const sym = `${upper}USDT`;
    const local = options.priceLookup?.(sym);
    if (local && Number.isFinite(local) && local > 0) return local;
    try {
      const res = await fetchImpl(`${BINANCE_TESTNET_API}/api/v3/ticker/price?symbol=${encodeURIComponent(sym)}`);
      if (res.ok) {
        const json = (await res.json()) as { price?: string };
        const p = Number(json.price);
        if (Number.isFinite(p) && p > 0) return p;
      }
    } catch {
      // ignore unquoted assets
    }
    return 0;
  };

  return {
    id: options.id,
    broker: "binance",
    environment: "sandbox",
    capabilities: () => ({ ...BINANCE_TESTNET_CAPABILITIES, orderTypes: [...BINANCE_TESTNET_CAPABILITIES.orderTypes] }),

    placeOrder: async (request): Promise<PortOrder> => {
      if (request.type !== "market" && request.type !== "limit") {
        throw new UnsupportedOrderError(label, `${request.type} orders`);
      }
      const orderType: "market" | "limit" = request.type;
      if (request.bracket) {
        throw new UnsupportedOrderError(label, "bracket (take-profit/stop-loss) orders");
      }
      let quantity = request.quantity;
      if (request.notional !== undefined && quantity === undefined) {
        const ref = request.referencePrice ?? options.priceLookup?.(request.symbol.toUpperCase());
        if (!ref || ref <= 0) {
          throw new UnsupportedOrderError(label, "notional sizing without a reference price");
        }
        quantity = Number((request.notional / ref).toFixed(6));
      }
      const tif = request.timeInForce === "day" ? "gtc" : request.timeInForce;
      const order = await trading.placeOrder({
        symbol: request.symbol.toUpperCase(),
        side: request.side,
        type: orderType,
        ...(quantity !== undefined ? { quantity } : {}),
        ...(request.limitPrice !== undefined ? { limitPrice: request.limitPrice } : {}),
        ...(orderType === "limit" ? { timeInForce: tif } : {}),
        clientOrderId: request.clientOrderId,
      });
      cachedAcct = undefined;
      return order;
    },

    getOrder: async (orderId) => trading.getOrder(orderId),

    listOrders: async (listOptions) => {
      // Binance Spot Testnet exposes global open orders cleanly; fall back to [] for closed/all
      try {
        return await trading.listOrders({ status: "open", limit: listOptions?.limit ?? 100 });
      } catch {
        return [];
      }
    },

    cancelOrder: async (orderId) => {
      await trading.cancelOrder(orderId);
      cachedAcct = undefined;
    },

    cancelAllOrders: async () => {
      const open = await trading.listOrders({ status: "open", limit: 100 });
      await Promise.all(open.map((o) => trading.cancelOrder(o.id)));
      cachedAcct = undefined;
      return open.length;
    },

    getPositions: async (): Promise<PortPosition[]> => {
      const acct = await fetchAccount();
      const nonStable = (acct.balances ?? []).filter((b) => {
        const total = Number(b.free) + Number(b.locked);
        return total > 1e-8 && !["USDT", "USDC", "FDUSD", "BUSD"].includes(b.asset.toUpperCase());
      });
      const positions: PortPosition[] = [];
      for (const b of nonStable.slice(0, 20)) {
        const qty = Number((Number(b.free) + Number(b.locked)).toFixed(8));
        const px = await assetPriceUsdt(b.asset);
        if (px <= 0) continue;
        positions.push({
          symbol: `${b.asset.toUpperCase()}USDT`,
          quantity: qty,
          averageEntryPrice: px,
          marketValue: Number((qty * px).toFixed(2)),
        });
      }
      return positions;
    },

    getEquity: async (): Promise<PortEquity> => {
      const acct = await fetchAccount();
      let cash = 0;
      let equity = 0;
      for (const b of acct.balances ?? []) {
        const qty = Number(b.free) + Number(b.locked);
        if (qty <= 1e-8) continue;
        const upper = b.asset.toUpperCase();
        if (upper === "USDT" || upper === "USDC" || upper === "FDUSD" || upper === "BUSD") {
          cash += qty;
          equity += qty;
        } else {
          const px = await assetPriceUsdt(upper);
          if (px > 0) equity += qty * px;
        }
      }
      return {
        equity: Number(equity.toFixed(2)),
        cash: Number(cash.toFixed(2)),
        currency: "USDT",
      };
    },
  };
}
