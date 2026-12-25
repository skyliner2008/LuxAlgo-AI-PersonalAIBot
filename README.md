# LuxAlgo-AI Unified Trading Super-App

An **all-in-one AI Agent Trading Terminal** unifying **all 9 LuxAlgo open-source repositories** into a single monorepo, single command (`pnpm dev` / `pnpm prod`), single backend kernel, single Web UI (`http://127.0.0.1:4000`), and single Streamable HTTP MCP Gateway (`http://127.0.0.1:4000/mcp`).

## Integrated LuxAlgo Repositories (All 9 in 1 App)

| # | Repository | Role Inside LuxAlgo-AI |
|---|---|---|
| 1 | **Vela** (`@luxalgo/vela`) | WebGL2 interactive candlestick charting + PineTS & AI decision overlays |
| 2 | **PineTS** (`pinets`) | Pine Script v5/v6 execution studio + live bar-close signal scanner |
| 3 | **Trade Relay** (`@luxalgo/trade-relay`) | 9 safety guardrails, SQLite Master Kill Switch, Flight Recorder & Persistent OCO Simulator |
| 4 | **Broker SDK** (`@luxalgo/broker-sdk`) | 22-broker Watch-Only Portfolio Hub + safe Paper/Testnet execution graduation (Alpaca Paper/Live, Binance Spot Testnet, Tradier Sandbox) |
| 5 | **Prop Firm Sim** (`@luxalgo/prop-firm-sim-core`) | Deterministic `RuleState` pre-trade drawdown gate + 3,000-path Monte Carlo & Optimal Risk sweep |
| 6 | **Trade Journal** (`@luxalgo/journal-core` + `importers`) | Auto-synced FIFO round-trips, Edge Score v2 (0–100), Equity Curve, Calendar & 16-format CSV importer |
| 7 | **Edge Stats** (`@luxalgo/edge-stats`) | DuckDB + Parquet conditional probability queries, 42 presets, Wilson 95% CI & half-split stability |
| 8 | **Whale Options** (`@luxalgo/whale-core`) | Unusual options flow (sweeps/blocks/splits), dealer GEX ladder, Strike × Expiry GEX Heatmap & Max Pain |
| 9 | **Market Trackers** (`@luxalgo/market-trackers-core`) | Cross-dataset public disclosures (Congress PTR, SEC Form 4 Insiders, USAspending Federal Contracts, Fed/FOMC) |

## Quick Start

### Development Mode (Single-Port Vite + API + WS + MCP)
```bash
pnpm install
pnpm dev
```
Open **`http://127.0.0.1:4000`**.

### Production Mode (`pnpm build && pnpm start`)
```bash
pnpm build
pnpm start
# Or combined:
pnpm prod
```

### Automated Safety, Chaos & Backup Test Suite
```bash
pnpm test
```
Runs 8 isolated verification checks against ephemeral SQLite sandboxes (zero impact on your live workspace):
1. Kill Switch persistence & supremacy across SQLite restart
2. Duplicate signal suppression (`dedupeWindowSec`)
3. Max position notional cap (`max-position-size`)
4. Daily loss breach gate & reduce-only exit exemption (`prop-firm-sim-core`)
5. Alpaca live-key verbatim acknowledgement gate (`LiveTradingBlockedError`) & secret masking
6. Persistent Simulator OCO Take-Profit trigger & zero-dust restart reload
7. Workspace backup export schema & zero-secret redaction audit
8. Backup export -> fresh kernel restore round-trip

### Docker Deployment
```bash
cp .env.example .env
docker compose up --build -d
```

## AI Agent Brain & Unified MCP Gateway

- **Gemini 4 Primary Router:** Uses `@google/genai` Interactions API (`gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`) with optional OpenAI-compatible/Ollama endpoints and a zero-key **Local Quant Mode** fallback.
- **4-Agent Closed Loop:** `Market Analyst` → `Risk Officer` → `Execution` → `Reflection Coach`, with persistent Playbook Memory (`data/agents.db`).
- **Unified MCP Endpoint:** Point any MCP-compatible client to `http://127.0.0.1:4000/mcp` (23 unified tools spanning all 9 engines).

## Broker Graduation & Security Posture

- Starts 100% zero-key on the **Persistent Built-in Simulator** (SQLite WAL).
- **Watch-Only Portfolio Hub:** Connect any of 22 brokers with read-only keys; credentials are encrypted at rest via AES-256-GCM using a local machine key (`data/.vault-key`) and never returned unmasked or included in backups.
- **Safe Broker Graduation:** Graduate execution to **Alpaca Paper**, **Binance Spot Testnet** (`testnet.binance.vision`), or **Tradier Sandbox**. Live Alpaca keys require typing the verbatim acknowledgement sentence (`I understand this places real orders with real money`) enforced by `@luxalgo/broker-sdk/orders`.

## License Notice

This workspace integrates upstream LuxAlgo open-source repositories under their respective licenses (`PineTS`: AGPL-3.0-only; `Vela`: Apache-2.0; the other 7 repositories: MIT).
