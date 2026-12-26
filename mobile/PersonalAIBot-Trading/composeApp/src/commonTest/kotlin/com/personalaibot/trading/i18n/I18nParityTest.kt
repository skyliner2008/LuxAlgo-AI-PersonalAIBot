package com.personalaibot.trading.i18n

import com.personalaibot.trading.indicators.IndicatorEngine
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class I18nParityTest {

    @Test
    fun all5LanguagesHaveCompleteNonBlankStrings() {
        assertEquals(setOf("th", "en", "zh", "vi", "id"), AppLang.entries.map { it.code }.toSet())
        for (lang in AppLang.entries) {
            val s = stringsFor(lang)
            val fields = listOf(
                s.navAlerts,
                s.alertsTitle,
                s.alertsNewBtn,
                s.alertsCreate,
                s.alertsCancel,
                s.alertsTabAll,
                s.alertsTabTriggered,
                s.alertsRearmBtn,
                s.alertsEditTitle,
                s.alertsSaveBtn,
                s.alertsInvalidPrice,
                s.alertsClearTriggered,
                s.alertsClearConfirmTitle,
                s.alertsClearConfirmBody,
                s.alertsExportCopy,
                s.alertsExportShare,
                s.alertsExportCopied,
                s.chartQuickAlertTitle,
                s.chartAlertAbove,
                s.chartAlertBelow,
                s.chartAlertNoteHint,
                s.journalHistoryTitle,
                s.journalEmptyHistory,
                s.journalWinRate,
                s.journalProfitFactor,
                s.journalMaxDd,
                s.journalEquityCurveTitle,
                s.journalCopyLedger,
                s.journalShareLedger,
                s.journalCopied,
                s.wlPin,
                s.wlUnpin,
                s.wlMoveUp,
                s.wlMoveDown,
                s.wlQuickAddTitle,
                s.wlFilterAll,
                s.wlFilterCrypto,
                s.wlFilterFxMetals,
                s.wlFilterStocks,
                s.wlFilterEmpty,
                s.botScannerTitle,
                s.botScannerBtn,
                s.botScannerScanning,
                s.botScannerEmpty,
                s.botScannerOpenChart,
                s.botScannerPropose,
                s.botRiskTitle,
                s.botRiskConfigure,
                s.botRiskDailyLoss,
                s.botRiskMaxPos,
                s.botRiskPerTrade,
                s.botRiskKillSwitch,
                s.botRiskInvalid,
                s.chatSearchHint,
                s.chatPinnedOnly,
                s.chatPinMsg,
                s.chatUnpinMsg,
                s.chatNoMatches,
                s.chatTranscriptCopied,
                s.chartClearIndicators,
                s.chartRemoveIndicatorCd,
                s.chartPrevSymbolCd,
                s.chartNextSymbolCd,
                s.chartOpenPositions,
                s.chartClosePosBtn,
                s.chartExistingAlerts,
            )
            assertTrue(fields.all { it.isNotBlank() }, "Blank localized string detected for ${lang.code}")
        }
    }

    @Test
    fun allBuiltInIndicatorsHaveDistinct5LanguageDescriptions() {
        assertTrue(IndicatorEngine.catalog.size >= 107, "Expected >=107 built-in indicators (Vela parity)")
        for (ind in IndicatorEngine.catalog) {
            for (lang in AppLang.entries) {
                val desc = ind.descriptionFor(lang)
                assertTrue(desc.isNotBlank(), "Blank description for ${ind.id} (${lang.code})")
            }
            assertNotEquals(ind.descriptionEn, ind.descriptionTh, "${ind.id} TH must be translated")
            assertNotEquals(ind.descriptionEn, ind.descriptionZh, "${ind.id} ZH must be translated")
            assertNotEquals(ind.descriptionEn, ind.descriptionVi, "${ind.id} VI must be translated")
            assertNotEquals(ind.descriptionEn, ind.descriptionId, "${ind.id} ID must be translated")
        }
    }
}
