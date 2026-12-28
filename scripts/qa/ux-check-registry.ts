/**
 * Pure UX Audit Registry for the Loop Engineering Web QA Harness.
 * Preserves exact registration order for all 127 UX checks across 12 audit modules.
 */

import { runAgentConfUXCheck, runAgentExportUXCheck, runAgentMatrixUXCheck, runAgentMetricsUXCheck, runAgentsUXCheck, runAlertsUXCheck, runEndpointAuditUXCheck, runMemAuditUXCheck, runMemoryFilterUXCheck, runProviderAuditUXCheck, runShortcutsUXCheck, runStageLatUXCheck, runToolAuditUXCheck, runUXCheck } from "./agents-ops-ux-audit.js";
import { runExposureGuardUXCheck, runGraduationUXCheck, runGuardTrendUXCheck, runOrderPreviewUXCheck, runPayoutTrackUXCheck, runRiskBurnUXCheck, runRiskConsistUXCheck, runRiskDaysUXCheck, runRiskGaugeUXCheck, runRiskHistUXCheck, runRiskReadyUXCheck, runRiskResetUXCheck, runRiskRuinUXCheck, runRiskSizeUXCheck } from "./risk-core-ux-audit.js";
import { runChartAlertsUXCheck, runChartExpUXCheck, runChartUXCheck, runPineCompareUXCheck, runPineComplexityUXCheck, runPineDeltaUXCheck, runPineLatUXCheck, runPineLibUXCheck, runPineTplUXCheck, runRecentUXCheck } from "./chart-terminal-ux-audit.js";
import { runPineCalmarUXCheck, runPineClusterUXCheck, runPineDirtyUXCheck, runPineFreshUXCheck, runPineHealthUXCheck, runPineOpenUXCheck, runPineRecovUXCheck, runPineRegimeUXCheck, runPineStreakUXCheck } from "./pine-metrics-ux-audit.js";
import { runFloorCushUXCheck, runLatQualUXCheck, runPulseCadenceUXCheck, runPulseCalUXCheck, runRiskAsymUXCheck, runRiskEtaUXCheck, runTokenEffUXCheck, runToolRelUXCheck } from "./risk-agents-ux-audit.js";
import { runConsSyncUXCheck, runConvFunnelUXCheck, runKellySizeUXCheck, runOutcomeAuditUXCheck, runRiskFrontierUXCheck, runRiskPfFloorUXCheck, runRiskSlopeUXCheck, runRuinTailUXCheck, runSymFocusUXCheck, runTokEffUXCheck, runTrigYieldUXCheck } from "./risk-agents-part2-ux-audit.js";
import { runCongSkewUXCheck, runEntityDivUXCheck, runInsiderClusUXCheck, runIntelExportUXCheck, runNetFlowUXCheck, runTrackerAgeUXCheck, runTrackersUXCheck, runWatchlistFilterUXCheck, runWhaleExpUXCheck, runWhaleUXCheck } from "./intel-whale-ux-audit.js";
import { runContractAuditUXCheck, runEdgeQualUXCheck, runFedCadenceUXCheck, runInsiderRoleUXCheck, runInstConvUXCheck, runMarketPulseUXCheck, runRatingBreadthUXCheck, runWhalePcrUXCheck, runWhalePinUXCheck, runWhaleTierUXCheck } from "./intel-whale-part2-ux-audit.js";
import { runExecAuditUXCheck, runExecutionFilterUXCheck, runFillLatencyUXCheck, runGuardrailUXCheck, runJournalCalUXCheck, runJournalMonthlyUXCheck, runJournalSessionUXCheck, runJournalStreakUXCheck, runJournalTagUXCheck, runJournalUXCheck, runVenueMatrixUXCheck } from "./journal-exec-ux-audit.js";
import { runExecCapUXCheck, runExecDirUXCheck, runJournalHoldUXCheck, runJournalHourUXCheck, runJournalRollUXCheck, runJrnFeeUXCheck, runJrnOutlierUXCheck, runJrnSideUXCheck, runJrnSymRankUXCheck, runPnlDriverUXCheck, runPosRiskUXCheck, runVenueCostUXCheck } from "./journal-exec-part2-ux-audit.js";
import { runBracketAuditUXCheck, runFillQualUXCheck, runMtfUXCheck, runOrderGapUXCheck, runOrderMixUXCheck, runOrdersUXCheck, runPartialFillUXCheck, runPosAgeUXCheck, runSideFillUXCheck } from "./inline-exec-ux-audit.js";
import { runDdDurationUXCheck, runHoldEffUXCheck, runJrnDowUXCheck, runJrnMistakeUXCheck, runJrnPfStabUXCheck, runJrnSizingUXCheck, runPulseUXCheck, runRiskUXCheck, runTagPerfUXCheck } from "./inline-journal-risk-ux-audit.js";

export type QaCheckFn = (
  category: string,
  name: string,
  fn: () => Promise<string>,
) => Promise<void>;

export async function runAllUxAuditChecks(check: QaCheckFn): Promise<void> {
  // 11. Workspace Backup Export
  await check("UX", "Command Palette Ranking & Safe Hotkey Gating", runUXCheck);

  await check("AgentsUX", "Run History Filter & Stage 1-4 Telemetry Extractor", runAgentsUXCheck);

  await check("ChartUX", "Position Entry / TP / SL Lines & FX Prefix Parity", runChartUXCheck);

  await check("JournalUX", "Interactive Equity SVG & Per-Symbol Breakdown", runJournalUXCheck);

  await check("MtfUX", "MTF HTF EMA-20/50 Confluence & ATR(14) Quick Order Ticket", runMtfUXCheck);

  await check("GuardrailUX", "Execution Guardrail Validator, Bounds & Quick Presets", runGuardrailUXCheck);

  await check("PulseUX", "Agents Live Pulse Filter, FX Precision & Markdown Export", runPulseUXCheck);

  await check("RecentUX", "Terminal Recent Symbols Persistence, Pin & Cap", runRecentUXCheck);

  await check("RiskUX", "Prop-Firm Scenario Presets & Drawdown Stress Calculator", runRiskUXCheck);

  await check("PineLibUX", "Local Custom Script Library Save, Rename, Dedupe & Bounds", runPineLibUXCheck);

  await check("JournalTagUX", "Setup Tag Normalization, Dedupe, Bounds & Filtering", runJournalTagUXCheck);

  await check("IntelExportUX", "Edge-Stats Comparison Cap, Stability Drift & Safe CSV/JSON Export", runIntelExportUXCheck);

  await check("ShortcutsUX", "Cheat-Sheet Catalog, ? Hotkey & Focus Guards", runShortcutsUXCheck);

  await check("AlertsUX", "Status Filters, Edit Validation, 5dp FX & Safe CSV Export", runAlertsUXCheck);

  await check("MemoryFilterUX", "Agents Memory Category Counts, Search & Markdown Brief", runMemoryFilterUXCheck);

  await check("ExecutionFilterUX", "Open Positions Side Filter, Search, Exposure & Sort", runExecutionFilterUXCheck);

  await check("OrderPreviewUX", "Terminal Order Ticket R:R, 5dp FX & 4bp Round-Trip Fee", runOrderPreviewUXCheck);

  await check("GraduationUX", "Broker Graduation Readiness Score, Tiers & Safety Gate", runGraduationUXCheck);

  await check("WhaleUX", "Whale Flow Right Filter, OCC Fallback, C/P Ratio & Sort", runWhaleUXCheck);

  await check("JournalCalUX", "Daily P&L UTC Calendar, Open/NaN Guard & Win-Day Streak", runJournalCalUXCheck);

  await check("RiskSizeUX", "Order Ticket Size-By-Risk (0.5/1/2%), Guardrail Cap & Bounds", runRiskSizeUXCheck);

  await check("RiskHistUX", "Monte Carlo History Cap (5), Dedupe, Delta & Corrupt Fallback", runRiskHistUXCheck);

  await check("OrdersUX", "Working Orders Kind Counts, Grouping, Notional & Symbol Filter", runOrdersUXCheck);

  await check("AgentMetricsUX", "Agents Avg/P95 Latency, Tool Success Rate & TPM Sparkbar", runAgentMetricsUXCheck);

  await check("TagPerfUX", "Setup Tag Performance Breakdown & Filtered Safe CSV Export", runTagPerfUXCheck);

  await check("ChartAlertsUX", "Chart Symbol Alert Grouping, Nearest Distance % & Triggered", runChartAlertsUXCheck);

  await check("NetFlowUX", "Cross-Market Whale Net Flow Schema, Fallback, Sort & Totals", runNetFlowUXCheck);

  await check("RiskRuinUX", "Kelly Criterion, Risk-Of-Ruin Bounds & DD Alert Thresholds", runRiskRuinUXCheck);

  await check("ExecAuditUX", "Execution Fee Drag, Fill Notional, Effective BPS & Tier Guards", runExecAuditUXCheck);

  await check("PineCompareUX", "PineTS Run Comparison Cap (4), Dedupe, Delta & Corrupt Fallback", runPineCompareUXCheck);

  await check("JournalStreakUX", "Journal Recovery Factor, Win/Loss Streaks & Expectancy", runJournalStreakUXCheck);

  await check("AgentConfUX", "4-Agent Action Mix, Conviction Normalization & Block Reasons", runAgentConfUXCheck);

  await check("TrackersUX", "Market Trackers Multi-Token Filter & Source Counts", runTrackersUXCheck);

  await check("VenueMatrixUX", "Execution Venue Capability Matrix & Safety Parity", runVenueMatrixUXCheck);

  await check("ExposureGuardUX", "Combined Position Exposure, Reduce-Only & Cap Guardrail", runExposureGuardUXCheck);

  await check("PayoutTrackUX", "Profit-Target Progress, Payout Split & Buffer Ratio", runPayoutTrackUXCheck);

  await check("JournalSessionUX", "UTC Session (Asia/London/NY) & Weekday Breakdown + Filter", runJournalSessionUXCheck);

  await check("ToolAuditUX", "Per-Tool Invocation Counts, Failure Rate, P95/Max & Filter", runToolAuditUXCheck);

  await check("WatchlistFilterUX", "Category Pills, Mover Sort & Range Position Bar", runWatchlistFilterUXCheck);

  await check("RiskResetUX", "UTC Daily Reset Countdown, 1R Budget & Safe Tier Guards", runRiskResetUXCheck);

  await check("FillLatencyUX", "Signal Latency Avg/P95/Max & Guardrail Verdict Counts", runFillLatencyUXCheck);

  await check("EntityDivUX", "Cross-Source Signal Confluence (Aligned / Divergent / Mixed)", runEntityDivUXCheck);

  await check("AgentMatrixUX", "Per-Symbol 4-Agent Health Matrix & Confidence Normalization", runAgentMatrixUXCheck);

  await check("PineComplexityUX", "PineTS Pre-Run Complexity & ≥100KB Heavy-Script Guard", runPineComplexityUXCheck);

  await check("JournalMonthlyUX", "Monthly UTC Rollup & Best-Day Consistency Rule (30/40%)", runJournalMonthlyUXCheck);

  await check("RiskConsistUX", "Prop-Firm Consistency Gate & Extra Profit Dilution Hint", runRiskConsistUXCheck);

  await check("PineTplUX", "PineTS Starter Templates & Unsaved Overwrite Guard", runPineTplUXCheck);

  await check("PosRiskUX", "Open-Positions Exposure, Risk-to-SL, R:R & Unprotected Guard", runPosRiskUXCheck);

  await check("AgentExportUX", "4-Agent Run History Safe CSV Export & Filename", runAgentExportUXCheck);

  await check("TrackerAgeUX", "Tracker Disclosure Recency Tiers & Avg Filing Lag", runTrackerAgeUXCheck);

  await check("RiskDaysUX", "Min Trading-Days Counter & Challenge Readiness Gate", runRiskDaysUXCheck);

  await check("PineLatUX", "PineTS Last-8 Run Duration History, P95 & Slow-Run Flag", runPineLatUXCheck);

  await check("JournalRollUX", "Rolling-10 Edge Drift vs Lifetime Baseline & Guards", runJournalRollUXCheck);

  await check("OrderMixUX", "Order-Type Mix & ≥40% Symbol Concentration Audit", runOrderMixUXCheck);

  await check("GuardTrendUX", "Guardrail Block-Rate Trend & Top Blocking Rules", runGuardTrendUXCheck);

  await check("WhaleExpUX", "Whale Options Expiry Clustering & Near-Term Skew", runWhaleExpUXCheck);

  await check("RiskReadyUX", "Unified 3-Gate Payout Readiness Checklist", runRiskReadyUXCheck);

  await check("PineDeltaUX", "PineTS Compare Delta Badges & Improvement Verdict", runPineDeltaUXCheck);

  await check("JournalHourUX", "UTC 6-Hour Block Performance Heatmap & Guards", runJournalHourUXCheck);

  await check("ExecCapUX", "Live Risk-Cap Headroom Bar & Order Pre-Check", runExecCapUXCheck);

  await check("ProviderAuditUX", "Per-Provider Latency, Fallback Rate & Block % Audit", runProviderAuditUXCheck);

  await check("InsiderClusUX", "Form 4 Insider Cluster-Buy Grouping & Distinct Buyer Count", runInsiderClusUXCheck);

  await check("RiskGaugeUX", "Dual Daily / Max-DD Breach-Proximity Gauge & Binding Limit", runRiskGaugeUXCheck);

  await check("ChartExpUX", "Active-Symbol Net Break-Even & Exposure Banner", runChartExpUXCheck);

  await check("BracketAuditUX", "Orphaned & Partial OCO Bracket Leg Audit", runBracketAuditUXCheck);

  await check("JournalHoldUX", "Hold-Duration Bucket Performance Strip & Guards", runJournalHoldUXCheck);

  await check("RiskBurnUX", "Intraday Drawdown Burn-Rate & Losses-Left Alert", runRiskBurnUXCheck);

  await check("StageLatUX", "4-Agent Stage-by-Stage Latency Bottleneck Strip", runStageLatUXCheck);

  await check("TokenEffUX", "4-Agent Token Efficiency & 65K TPM Headroom Audit", runTokenEffUXCheck);

  await check("FillQualUX", "Execution Order Fill/Reject Rate & Slippage Quality Strip", runFillQualUXCheck);

  await check("CongSkewUX", "Congress Party & Buy/Sell Skew Strip", runCongSkewUXCheck);

  await check("PineDirtyUX", "PineTS Script-Diff & Unsaved-Changes Guard", runPineDirtyUXCheck);

  await check("MarketPulseUX", "Multi-Asset Sentiment Consensus Strip & Guards", runMarketPulseUXCheck);

  await check("DdDurationUX", "Journal Underwater Drawdown Duration & Recovery Audit", runDdDurationUXCheck);

  await check("ContractAuditUX", "Gov-Contract Award Concentration & Top Agency Strip", runContractAuditUXCheck);

  await check("EndpointAuditUX", "Per-Endpoint Webhook Health & Reject Audit", runEndpointAuditUXCheck);

  await check("JrnSymRankUX", "Journal Symbol Expectancy Ranking & Focus/Avoid Strip", runJrnSymRankUXCheck);

  await check("PulseCalUX", "Live-Pulse Bias Conviction Calibration Audit", runPulseCalUXCheck);

  await check("FedCadenceUX", "FOMC / Fed Comms Recency & Cadence Strip", runFedCadenceUXCheck);

  await check("RiskAsymUX", "Daily Target-vs-Loss Asymmetry Ratio Pill", runRiskAsymUXCheck);

  await check("JrnSideUX", "Journal Long-vs-Short Directional Edge Comparison Strip", runJrnSideUXCheck);

  await check("PineFreshUX", "PineTS Strategy Signal-Freshness Badge", runPineFreshUXCheck);

  await check("MemAuditUX", "Agents Studio Memory Staleness & Category Audit", runMemAuditUXCheck);

  await check("OrderGapUX", "Execution Open-Order Distance-To-Fill Ladder Strip", runOrderGapUXCheck);

  await check("WhalePcrUX", "Cross-Market Whale Put/Call Ratio & Extreme Skew Gauge", runWhalePcrUXCheck);

  await check("RiskEtaUX", "Consistency-Adjusted Remaining Days Forecast", runRiskEtaUXCheck);

  await check("PineOpenUX", "PineTS Strategy Open-vs-Closed Trade Risk Strip", runPineOpenUXCheck);

  await check("PulseCadenceUX", "Agents Studio Live-Pulse Inter-Arrival Cadence & Stall Detector", runPulseCadenceUXCheck);

  await check("JrnOutlierUX", "Journal Top-3 Best/Worst Trades Concentration Audit", runJrnOutlierUXCheck);

  await check("ExecDirUX", "Execution Position Direction Exposure & Hedge Ratio Strip", runExecDirUXCheck);

  await check("InsiderRoleUX", "Intelligence Insider Role Mix Conviction Strip", runInsiderRoleUXCheck);

  await check("PineHealthUX", "Terminal PineTS Alert-Density & Warning Health Pill", runPineHealthUXCheck);

  await check("ToolRelUX", "Agents Studio Tool-Error Rate & Retry Resilience Strip", runToolRelUXCheck);

  await check("FloorCushUX", "Risk Tab Profit-Buffer vs Trailing Floor Cushion Strip", runFloorCushUXCheck);

  await check("JrnFeeUX", "Journal Fee-to-PnL Efficiency & Overtrading Guard Strip", runJrnFeeUXCheck);

  await check("LatQualUX", "Agents Studio Decision-Latency vs Confidence Quality Strip", runLatQualUXCheck);

  await check("PnlDriverUX", "Execution Unrealized-PnL Concentration & Top Driver Strip", runPnlDriverUXCheck);

  await check("EdgeQualUX", "Intelligence Edge-Stats Sample-Size Confidence Grading Strip", runEdgeQualUXCheck);

  await check("ConvFunnelUX", "Agents Studio Actionable-Signal Conversion Funnel Strip", runConvFunnelUXCheck);

  await check("KellySizeUX", "Risk Tab Kelly-Fraction & Optimal Position-Risk Pill", runKellySizeUXCheck);

  await check("JrnPfStabUX", "Journal Tab Profit-Factor Stability & Win-Loss Asymmetry Strip", runJrnPfStabUXCheck);

  await check("ConsSyncUX", "Agents Studio Consensus-Agreement & Dissent Rate Strip", runConsSyncUXCheck);

  await check("VenueCostUX", "Execution Tab Symbol-Pair Fill-Slippage & Venue Cost Leaderboard", runVenueCostUXCheck);

  await check("InstConvUX", "Intelligence Tab Multi-Tracker Institutional Conviction Matrix", runInstConvUXCheck);

  await check("PineCalmarUX", "Terminal PineTS Backtest Calmar & Recovery Factor Pill", runPineCalmarUXCheck);

  await check("RuinTailUX", "Risk Tab Monte Carlo Payout-Target & Tail-Risk Ruin Matrix Strip", runRuinTailUXCheck);

  await check("HoldEffUX", "Journal Tab Holding-Time vs Return Efficiency Bucket Strip", runHoldEffUXCheck);

  await check("TokEffUX", "Agents Studio Tokens-Per-Actionable-Decision Audit", runTokEffUXCheck);

  await check("PineRegimeUX", "Terminal PineTS Bar-Range Volatility & Signal-Density Regime Pill", runPineRegimeUXCheck);

  await check("PosAgeUX", "Execution Open-Position Aging & Overnight Carry Exposure Strip", runPosAgeUXCheck);

  await check("RatingBreadthUX", "Intelligence Screener Sector/Exchange & Rating Concentration Strip", runRatingBreadthUXCheck);

  await check("RiskSlopeUX", "Risk Tab Pass/Ruin Sensitivity Slope Pill (±0.25%)", runRiskSlopeUXCheck);

  await check("RiskFrontierUX", "Risk Tab Optimal-Risk Frontier (<5% Ruin) Strip", runRiskFrontierUXCheck);

  await check("RiskPfFloorUX", "Risk Tab Break-Even Win-Rate Margin & Implied PF Floor Strip", runRiskPfFloorUXCheck);

  await check("JrnDowUX", "Journal Day-Of-Week Expectancy & Concentration Skew Strip", runJrnDowUXCheck);

  await check("JrnSizingUX", "Journal Position-Sizing Discipline & Tilt Audit Strip", runJrnSizingUXCheck);

  await check("JrnMistakeUX", "Journal Mistake-Tag Cost Attribution Strip", runJrnMistakeUXCheck);

  await check("TrigYieldUX", "Agents Studio Trigger-Source Yield & Manual-vs-Auto Ratio Strip", runTrigYieldUXCheck);

  await check("SymFocusUX", "Agents Studio Symbol-Focus Concentration & Yield Strip", runSymFocusUXCheck);

  await check("OutcomeAuditUX", "Agents Studio Action-Outcome Distribution & Dead-Loop Audit Strip", runOutcomeAuditUXCheck);

  await check("PineRecovUX", "Terminal PineTS Equity-Curve Drawdown Recovery-Time Strip", runPineRecovUXCheck);

  await check("PineClusterUX", "Terminal PineTS Trade-Entry Clustering & Overtrading Audit Strip", runPineClusterUXCheck);

  await check("PineStreakUX", "Terminal PineTS Strategy Win/Loss Streak & Recovery-Run Strip", runPineStreakUXCheck);

  await check("SideFillUX", "Execution Order-Side Imbalance & Fill-Ratio Audit Strip", runSideFillUXCheck);

  await check("PartialFillUX", "Execution Partial-Fill Residual Exposure & Completion Audit Strip", runPartialFillUXCheck);

  await check("WhalePinUX", "Intelligence Whale Expiry Gamma-Pin Concentration Strip", runWhalePinUXCheck);

  await check("WhaleTierUX", "Intelligence Whale Options Order-Size Tier & Skew Strip", runWhaleTierUXCheck);
}
