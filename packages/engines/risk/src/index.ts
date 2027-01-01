import {
  RuleState,
  optimalRisk,
  resolveStepRules,
  simulate,
  type ChallengeSpecInput,
  type ParametricProfile,
  type SimResult,
} from "@luxalgo/prop-firm-sim-core";
import type { KernelEventBus, RiskHudState } from "@luxalgo-ai/shared";

export interface RiskProfileConfig {
  ruleName: string;
  accountSize: number;
  dailyLossPct: number;
  maxLossPct: number;
  profitTargetPct: number;
  maxLossMode: "static-initial" | "trailing-realized-eod" | "trailing-intraday-unrealized" | "trailing-locks-at-initial";
  maxRiskPerTradePct: number;
}

export interface PreTradeRiskCheck {
  approved: boolean;
  reasons: string[];
  projectedEquityOnStop: number;
  dailyHeadroom: number;
  maxHeadroom: number;
  maxAllowedRiskUsd: number;
}

export class RiskEngineService {
  private readonly bus: KernelEventBus;
  private config: RiskProfileConfig;
  private ruleState: RuleState;
  private currentEquity: number;
  private dailyStartEquity: number;
  private dayKey: string;
  private highWaterMark: number;
  private breached: string | null = null;

  constructor(options: { bus: KernelEventBus; initialConfig?: Partial<RiskProfileConfig> }) {
    this.bus = options.bus;
    this.config = {
      ruleName: options.initialConfig?.ruleName ?? "LuxAlgo-AI $100K Prop Guard (5% Daily / 10% Trailing)",
      accountSize: options.initialConfig?.accountSize ?? 100_000,
      dailyLossPct: options.initialConfig?.dailyLossPct ?? 5,
      maxLossPct: options.initialConfig?.maxLossPct ?? 10,
      profitTargetPct: options.initialConfig?.profitTargetPct ?? 8,
      maxLossMode: options.initialConfig?.maxLossMode ?? "trailing-realized-eod",
      maxRiskPerTradePct: options.initialConfig?.maxRiskPerTradePct ?? 1.0,
    };
    this.currentEquity = this.config.accountSize;
    this.dailyStartEquity = this.config.accountSize;
    this.highWaterMark = this.config.accountSize;
    this.dayKey = new Date().toISOString().slice(0, 10);
    this.ruleState = this.buildRuleState();
  }

  getConfig(): RiskProfileConfig {
    return { ...this.config };
  }

  buildChallengeSpec(): ChallengeSpecInput {
    return {
      challengeId: "luxalgo-ai-prop-guard",
      name: this.config.ruleName,
      accountSize: this.config.accountSize,
      currency: "USD",
      dailyLoss: {
        pct: this.config.dailyLossPct,
        basis: "prior-day-equity",
        limitBasis: "initial-balance",
        includesOpenPnl: true,
        evaluation: "intraday",
      },
      maxLoss: {
        pct: this.config.maxLossPct,
        mode: this.config.maxLossMode,
      },
      fees: {
        price: 500,
        billing: "one-time",
        resetFee: null,
        activationFee: 0,
        refundableOnPass: false,
      },
      funded: {
        profitSplitPct: 80,
        payoutFrequency: "biweekly",
        firstPayoutMinDays: 14,
      },
      steps: [
        {
          profitTargetPct: this.config.profitTargetPct,
          minTradingDays: 3,
        },
      ],
    };
  }

  private buildRuleState(): RuleState {
    const spec = this.buildChallengeSpec();
    const resolved = resolveStepRules(spec as Parameters<typeof resolveStepRules>[0], 0);
    const state = new RuleState(resolved, this.config.accountSize);
    state.startDay(this.dailyStartEquity);
    return state;
  }

  updateConfig(partial: Partial<RiskProfileConfig>): RiskHudState {
    this.config = { ...this.config, ...partial };
    this.ruleState = this.buildRuleState();
    return this.syncEquity(this.currentEquity);
  }

  reset(accountSize?: number): RiskHudState {
    if (accountSize && accountSize > 0) {
      this.config.accountSize = accountSize;
    }
    this.currentEquity = this.config.accountSize;
    this.dailyStartEquity = this.config.accountSize;
    this.highWaterMark = this.config.accountSize;
    this.breached = null;
    this.dayKey = new Date().toISOString().slice(0, 10);
    this.ruleState = this.buildRuleState();
    const hud = this.getHudState();
    this.bus.emit("riskUpdated", hud);
    return hud;
  }

  syncEquity(equity: number): RiskHudState {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.dayKey) {
      this.dayKey = today;
      this.dailyStartEquity = equity;
      this.ruleState.startDay(equity);
    }
    this.currentEquity = equity;
    if (equity > this.highWaterMark) {
      this.highWaterMark = equity;
    }
    const fail = this.ruleState.onTradeClose(equity);
    if (fail) {
      this.breached = fail;
    } else if (equity > this.getMaxFloor() && equity > this.getDailyFloor()) {
      this.breached = null;
    }
    const hud = this.getHudState();
    this.bus.emit("riskUpdated", hud);
    return hud;
  }

  private getDailyFloor(): number {
    const limit = (this.config.accountSize * this.config.dailyLossPct) / 100;
    const floor = this.ruleState.currentDailyFloor;
    return floor !== null && Number.isFinite(floor) ? floor : this.dailyStartEquity - limit;
  }

  private getMaxFloor(): number {
    const limit = (this.config.accountSize * this.config.maxLossPct) / 100;
    const floor = this.ruleState.currentMaxFloor;
    return floor !== null && Number.isFinite(floor) ? floor : this.highWaterMark - limit;
  }

  getHudState(): RiskHudState {
    const dailyLossLimit = Number(((this.config.accountSize * this.config.dailyLossPct) / 100).toFixed(2));
    const maxLossLimit = Number(((this.config.accountSize * this.config.maxLossPct) / 100).toFixed(2));
    const dailyFloor = Number(this.getDailyFloor().toFixed(2));
    const maxFloor = Number(this.getMaxFloor().toFixed(2));
    const dailyHeadroom = Number(Math.max(0, this.currentEquity - dailyFloor).toFixed(2));
    const maxHeadroom = Number(Math.max(0, this.currentEquity - maxFloor).toFixed(2));
    const dailyPnl = Number((this.currentEquity - this.dailyStartEquity).toFixed(2));
    const dailyLossUsed = Math.max(0, -dailyPnl);
    const maxLossUsed = Math.max(0, this.highWaterMark - this.currentEquity);

    return {
      ruleName: this.config.ruleName,
      accountSize: this.config.accountSize,
      currentEquity: Number(this.currentEquity.toFixed(2)),
      dailyStartEquity: Number(this.dailyStartEquity.toFixed(2)),
      dailyPnl,
      dailyLossLimit,
      dailyFloor,
      dailyHeadroom,
      dailyLossPctUsed: dailyLossLimit > 0 ? Number(Math.min(100, (dailyLossUsed / dailyLossLimit) * 100).toFixed(1)) : 0,
      maxLossLimit,
      maxFloor,
      maxHeadroom,
      maxLossPctUsed: maxLossLimit > 0 ? Number(Math.min(100, (maxLossUsed / maxLossLimit) * 100).toFixed(1)) : 0,
      highWaterMark: Number(this.highWaterMark.toFixed(2)),
      breached: this.breached,
    };
  }

  /**
   * Deterministic Pre-Trade Hard Gate: verifies worst-case stop-loss against both
   * prop-firm-sim-core RuleState floors and per-trade risk ceiling.
   */
  checkPreTrade(params: { estimatedStopLossUsd: number; isReduceOnly?: boolean }): PreTradeRiskCheck {
    const hud = this.getHudState();
    const maxAllowedRiskUsd = Number(((this.config.accountSize * this.config.maxRiskPerTradePct) / 100).toFixed(2));
    const projectedEquityOnStop = Number((this.currentEquity - Math.max(0, params.estimatedStopLossUsd)).toFixed(2));

    if (params.isReduceOnly) {
      return {
        approved: true,
        reasons: ["Reduce-only / exit order exempt from drawdown entry gate."],
        projectedEquityOnStop,
        dailyHeadroom: hud.dailyHeadroom,
        maxHeadroom: hud.maxHeadroom,
        maxAllowedRiskUsd,
      };
    }

    const reasons: string[] = [];
    if (this.breached) {
      reasons.push(`Account rule already breached: ${this.breached}`);
    }
    if (params.estimatedStopLossUsd > maxAllowedRiskUsd) {
      reasons.push(
        `Estimated stop risk ($${params.estimatedStopLossUsd.toFixed(2)}) exceeds per-trade cap ($${maxAllowedRiskUsd.toFixed(2)} = ${this.config.maxRiskPerTradePct}%).`,
      );
    }
    if (projectedEquityOnStop <= hud.dailyFloor) {
      reasons.push(
        `Stop-out equity ($${projectedEquityOnStop.toFixed(2)}) would breach Daily Loss Floor ($${hud.dailyFloor.toFixed(2)}).`,
      );
    }
    if (projectedEquityOnStop <= hud.maxFloor) {
      reasons.push(
        `Stop-out equity ($${projectedEquityOnStop.toFixed(2)}) would breach Max Drawdown Floor ($${hud.maxFloor.toFixed(2)}).`,
      );
    }

    return {
      approved: reasons.length === 0,
      reasons: reasons.length > 0 ? reasons : ["Passed RuleState daily & trailing drawdown headroom checks."],
      projectedEquityOnStop,
      dailyHeadroom: hud.dailyHeadroom,
      maxHeadroom: hud.maxHeadroom,
      maxAllowedRiskUsd,
    };
  }

  runMonteCarlo(params: {
    winRate: number;
    avgWinR: number;
    avgLossR?: number;
    tradesPerDay: number;
    riskPct: number;
    paths?: number;
  }): SimResult {
    const spec = this.buildChallengeSpec();
    const profile: ParametricProfile = {
      kind: "parametric",
      winRate: params.winRate,
      avgWinR: params.avgWinR,
      avgLossR: params.avgLossR ?? 1,
      winStdR: 0,
      lossStdR: 0,
      tradesPerDay: params.tradesPerDay,
      tradesPerDayModel: "fixed",
      risk: {
        mode: "percent-of-initial",
        value: params.riskPct,
      },
    };
    return simulate(spec as Parameters<typeof simulate>[0], profile, {
      paths: Math.min(20_000, Math.max(200, params.paths ?? 3_000)),
      seed: 42,
      includeHistograms: false,
    });
  }

  runOptimalRiskSweep(params: {
    winRate: number;
    avgWinR: number;
    avgLossR?: number;
    tradesPerDay: number;
    paths?: number;
  }) {
    const spec = this.buildChallengeSpec();
    const profile: ParametricProfile = {
      kind: "parametric",
      winRate: params.winRate,
      avgWinR: params.avgWinR,
      avgLossR: params.avgLossR ?? 1,
      winStdR: 0,
      lossStdR: 0,
      tradesPerDay: params.tradesPerDay,
      tradesPerDayModel: "fixed",
      risk: {
        mode: "percent-of-initial",
        value: 1,
      },
    };
    return optimalRisk(
      spec as Parameters<typeof optimalRisk>[0],
      profile,
      { paths: Math.min(5_000, Math.max(200, params.paths ?? 1_500)), seed: 42 },
      { min: 0.25, max: 2.5, step: 0.25 },
    );
  }
}

export * from "./time-machine.js";
export * from "./setup-scanner.js";
