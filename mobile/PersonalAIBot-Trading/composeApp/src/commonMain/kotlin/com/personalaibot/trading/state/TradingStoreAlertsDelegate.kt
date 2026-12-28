package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.stringsFor
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.model.JournalSnapshot
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.storage.LocalPrefsBackupCodec
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.AlertLadderLevel
import com.personalaibot.trading.ui.screens.AlertsHelper
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Serializable
internal data class PersistedPaperPortfolio(
    val cash: Double = 100_000.0,
    val highWaterMark: Double = 100_000.0,
    val dailyStartEquity: Double = 100_000.0,
    val realizedWins: Int = 0,
    val realizedLosses: Int = 0,
    val grossWinUsd: Double = 0.0,
    val grossLossUsd: Double = 0.0,
    val positions: List<PositionItem> = emptyList(),
    val journal: JournalSnapshot = JournalSnapshot(),
)

/**
 * Pure persistence codecs & localized toast helpers extracted from `TradingStore.kt`
 * (Wave 76, Cycle 443) so `TradingStore.kt` stays well under `620` lines.
 */
internal object TradingStorePrefsCodec {
    fun loadWatchlist(json: Json): List<WatchlistItem> {
        val raw = LocalPrefs.getString("watchlist_v1", "")
        if (raw.isNotBlank()) {
            val (parsed, dropped) = LocalPrefsBackupCodec.decodeWatchlist(raw, json)
            if (dropped > 0) AppLog.w(LogTags.APP, "Recovered watchlist_v1 (dropped=$dropped corrupt entries)")
            if (parsed.isNotEmpty()) return parsed
        }
        return SeedMarketData.defaultWatchlist()
    }

    fun persistWatchlist(json: Json, list: List<WatchlistItem>) {
        runCatching { LocalPrefs.putString("watchlist_v1", json.encodeToString(list)) }
    }

    fun loadAlerts(json: Json): List<PriceAlertItem> {
        val raw = LocalPrefs.getString("alerts_v1", "")
        if (raw.isNotBlank()) {
            val (parsed, dropped) = LocalPrefsBackupCodec.decodeAlerts(raw, json)
            if (dropped > 0) AppLog.w(LogTags.APP, "Recovered alerts_v1 (dropped=$dropped corrupt entries)")
            return parsed
        }
        return emptyList()
    }

    fun persistAlerts(json: Json, list: List<PriceAlertItem>) {
        runCatching { LocalPrefs.putString("alerts_v1", json.encodeToString(list)) }
    }

    fun loadRiskGuardrails(json: Json): RiskGuardrailsConfig {
        val raw = LocalPrefs.getString("risk_guardrails_v1", "")
        if (raw.isBlank()) return RiskGuardrailsConfig()
        val (cfg, degraded) = LocalPrefsBackupCodec.decodeRiskGuardrails(raw, json)
        if (degraded) AppLog.w(LogTags.TRADE, "Recovered risk_guardrails_v1 from partial/corrupt JSON")
        return cfg
    }

    fun persistRiskGuardrails(json: Json, cfg: RiskGuardrailsConfig) {
        runCatching { LocalPrefs.putString("risk_guardrails_v1", json.encodeToString(cfg)) }
    }

    fun persistPaperPortfolio(json: Json, payload: PersistedPaperPortfolio) {
        runCatching {
            LocalPrefs.putString("paper_portfolio_v1", json.encodeToString(payload))
        }.onFailure {
            AppLog.w(LogTags.TRADE, "persistPaperPortfolio failed: ${it.message}")
        }
    }

    fun loadPaperPortfolio(json: Json): PersistedPaperPortfolio? {
        val raw = LocalPrefs.getString("paper_portfolio_v1", "")
        if (raw.isBlank()) return null
        return runCatching {
            json.decodeFromString<PersistedPaperPortfolio>(raw)
        }.onFailure {
            AppLog.w(LogTags.TRADE, "restorePaperPortfolio failed: ${it.message}")
        }.getOrNull()
    }

    fun languageChangedToast(lang: AppLang): String = when (lang) {
        AppLang.TH -> "เปลี่ยนภาษาเป็น ${lang.displayWithFlag} แล้ว"
        AppLang.ZH -> "已切换界面语言为 ${lang.displayWithFlag}"
        AppLang.VI -> "Đã đổi ngôn ngữ sang ${lang.displayWithFlag}"
        AppLang.ID -> "Bahasa diubah ke ${lang.displayWithFlag}"
        AppLang.EN -> "Switched language to ${lang.displayWithFlag}"
    }
}

/**
 * Cohesive price-alert mutation & 5-language toast delegate extracted from `TradingStore.kt`
 * (Wave 76, Cycle 443).
 */
internal class TradingStoreAlertsDelegate(
    private val state: MutableStateFlow<TradingUiState>,
    private val onPersistAlerts: (List<PriceAlertItem>) -> Unit,
    private val onToast: (String) -> Unit,
) {
    private var alertIdSeq: Long = 0L

    fun addPriceAlert(symbol: String, condition: String, targetPrice: Double, note: String) {
        val res = AlertMutationsCoordinator.createAlert(
            existing = state.value.alerts,
            symbol = symbol,
            fallbackSymbol = state.value.activeSymbol,
            condition = condition,
            targetPrice = targetPrice,
            note = note,
            alertId = "al-${currentTimeMillis()}-${++alertIdSeq}",
        ) ?: run {
            onToast(stringsFor(state.value.lang).alertsInvalidPrice)
            return
        }
        val (next, alert) = res
        val dec = if (alert.targetPrice < 10.0) 5 else 2
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
        onToast("Alert set: ${alert.symbol} ${alert.condition} ${formatPrice(alert.targetPrice, dec)}")
    }

    fun addPriceAlertLadder(symbol: String, levels: List<AlertLadderLevel>, skippedCount: Int = 0) {
        val lang = state.value.lang
        val nowMs = currentTimeMillis()
        val (next, created) = AlertMutationsCoordinator.createAlertLadder(
            existing = state.value.alerts,
            symbol = symbol,
            fallbackSymbol = state.value.activeSymbol,
            levels = levels,
            idFactory = { "al-$nowMs-${++alertIdSeq}" },
        )
        if (created.isEmpty()) {
            val msg = when (lang) {
                AppLang.TH -> "มีแจ้งเตือน S/R ครบทุกระดับแล้ว"
                AppLang.EN -> "All S/R ladder alerts already exist"
                AppLang.ZH -> "S/R 阶梯提醒已全部存在"
                AppLang.VI -> "Tất cả cảnh báo bậc thang S/R đã tồn tại"
                AppLang.ID -> "Semua alert tangga S/R sudah ada"
            }
            onToast(msg)
            return
        }
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
        val added = created.size
        val toast = when (lang) {
            AppLang.TH -> if (skippedCount > 0) "เพิ่มแจ้งเตือน S/R $added ระดับ (ข้ามซ้ำ $skippedCount)" else "เพิ่มแจ้งเตือน S/R $added ระดับแล้ว"
            AppLang.EN -> if (skippedCount > 0) "Added $added S/R alerts (skipped $skippedCount dup)" else "Added $added S/R ladder alerts"
            AppLang.ZH -> if (skippedCount > 0) "已添加 $added 个 S/R 提醒 (跳过 $skippedCount 个重复)" else "已添加 $added 个 S/R 阶梯提醒"
            AppLang.VI -> if (skippedCount > 0) "Đã thêm $added cảnh báo S/R (bỏ qua $skippedCount trùng)" else "Đã thêm $added cảnh báo bậc thang S/R"
            AppLang.ID -> if (skippedCount > 0) "Menambah $added alert S/R (lewati $skippedCount duplikat)" else "Menambah $added alert tangga S/R"
        }
        onToast(toast)
    }

    fun toggleAlert(id: String) {
        val next = AlertMutationsCoordinator.toggleAlert(state.value.alerts, id)
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
    }

    fun rearmAlert(id: String) {
        val (next, rearmed) = AlertMutationsCoordinator.rearmAlert(state.value.alerts, id)
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
        rearmed?.let {
            val s = stringsFor(state.value.lang)
            val dec = if (it.targetPrice < 10.0) 5 else 2
            onToast("${s.alertsRearmBtn}: ${it.symbol} ${it.condition} ${formatPrice(it.targetPrice, dec)}")
        }
    }

    fun updatePriceAlert(id: String, condition: String, targetPrice: Double, note: String) {
        val s = stringsFor(state.value.lang)
        if (!targetPrice.isFinite() || targetPrice <= 0.0) {
            onToast(s.alertsInvalidPrice)
            return
        }
        val (next, updatedItem) = AlertMutationsCoordinator.updateAlert(state.value.alerts, id, condition, targetPrice, note)
        if (updatedItem == null) return
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
        val dec = if (targetPrice < 10.0) 5 else 2
        onToast("${s.alertsSaveBtn}: ${updatedItem.symbol} ${updatedItem.condition} ${formatPrice(targetPrice, dec)}")
    }

    fun deleteAlert(id: String) {
        val next = AlertMutationsCoordinator.deleteAlert(state.value.alerts, id)
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
    }

    fun clearTriggeredAlerts() {
        val before = state.value.alerts
        val next = AlertsHelper.clearTriggered(before)
        val removed = before.size - next.size
        if (removed <= 0) return
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
        val s = stringsFor(state.value.lang)
        onToast("✓ ${s.alertsClearTriggered} ($removed)")
    }

    fun pauseAllActiveAlerts() {
        val before = state.value.alerts
        val changed = before.count { it.active && !it.triggered }
        if (changed <= 0) return
        val next = AlertsHelper.pauseAllActive(before)
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
        val msg = when (state.value.lang) {
            AppLang.TH -> "พักการแจ้งเตือนทั้งหมดแล้ว ($changed)"
            AppLang.EN -> "Paused $changed active alert(s)"
            AppLang.ZH -> "已暂停 $changed 个启用提醒"
            AppLang.VI -> "Đã tạm dừng $changed cảnh báo"
            AppLang.ID -> "Menjeda $changed alert aktif"
        }
        onToast(msg)
    }

    fun resumeAllPausedAlerts() {
        val before = state.value.alerts
        val changed = before.count { !it.active && !it.triggered }
        if (changed <= 0) return
        val next = AlertsHelper.resumeAllPaused(before)
        state.update { it.copy(alerts = next) }
        onPersistAlerts(next)
        val msg = when (state.value.lang) {
            AppLang.TH -> "เปิดการแจ้งเตือนที่พักไว้แล้ว ($changed)"
            AppLang.EN -> "Resumed $changed paused alert(s)"
            AppLang.ZH -> "已恢复 $changed 个已暂停提醒"
            AppLang.VI -> "Đã bật lại $changed cảnh báo"
            AppLang.ID -> "Melanjutkan $changed alert terjeda"
        }
        onToast(msg)
    }

    fun notifyAlertsExported() {
        val s = stringsFor(state.value.lang)
        onToast("✓ ${s.alertsExportCopied}")
    }
}
