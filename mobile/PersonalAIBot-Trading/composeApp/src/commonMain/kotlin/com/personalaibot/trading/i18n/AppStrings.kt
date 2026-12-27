package com.personalaibot.trading.i18n

enum class AppLang(
    val code: String,
    val flag: String,
    val label: String,
    val bcp47: String,
    val englishName: String,
) {
    TH("th", "🇹🇭", "ไทย", "th-TH", "Thai"),
    EN("en", "🇺🇸", "English", "en-US", "English"),
    ZH("zh", "🇨🇳", "中文", "zh-CN", "Simplified Chinese"),
    VI("vi", "🇻🇳", "Tiếng Việt", "vi-VN", "Vietnamese"),
    ID("id", "🇮🇩", "Bahasa Indonesia", "id-ID", "Indonesian"),
    ;

    val displayWithFlag: String get() = "$flag $label"

    companion object {
        fun fromCode(raw: String): AppLang {
            val clean = raw.trim().lowercase()
            return entries.find { it.code == clean } ?: TH
        }
    }
}

data class MenuAndPersonaStrings(
    // Menu & Settings
    val menuTitle: String,
    val menuFreeBadge: String,
    val menuStandaloneSub: String,
    val menuExecutionBroker: String,
    val menuJournalRisk: String,
    val menuLibrarySection: String,
    val menuLibraryTitle: String,
    val menuLibraryDesc: String,
    val menuChipTrend: String,
    val menuChipMomentum: String,
    val menuChipVolume: String,
    val menuChipSmc: String,
    val menuGeneralSection: String,
    val menuPersonaTitle: String,
    val menuMemoryTitle: String,
    val menuSettings: String,
    val menuAlertsSafety: String,
    val settingsGeminiModel: String,
    val settingsGeminiKey: String,
    val settingsTpmCap: String,
    val settingsLanguage: String,
    val settingsSave: String,
    val settingsResetSim: String,
    val settingsTestKey: String,
    val killSwitchArm: String,
    val killSwitchDisarm: String,
    val standaloneLiveBadge: String,
    val localQuantBadge: String,
    // AI Persona & Identity Dialog
    val personaDialogTitle: String,
    val personaAiName: String,
    val personaUserName: String,
    val personaGenderTitle: String,
    val personaGenderMale: String,
    val personaGenderFemale: String,
    val personaGenderNeutral: String,
    val personaEndingTitle: String,
    val personaEndingKhrap: String,
    val personaEndingKha: String,
    val personaEndingCasual: String,
    val personaAiLangTitle: String,
    val personaAiLangAuto: String,
    val personaVoiceTitle: String,
    val personaPreviewVoice: String,
    val personaStopPreview: String,
    val personaTradingStyle: String,
    val personaRiskRule: String,
    val personaSaveBtn: String,
)

class Strings(
    val appName: String,
    // Bottom Navigation (5 Vela tabs)
    val navWatchlist: String,
    val navChart: String,
    val navQuant: String,
    val navAlerts: String,
    val navMenu: String,
    // Watchlist
    val watchlistTitle: String,
    val colSymbol: String,
    val colLastChange: String,
    val searchPlaceholder: String,
    val searchTitle: String,
    val openChart: String,
    val addSymbol: String,
    val addedSymbol: String,
    val removeSymbol: String,
    val editWatchlist: String,
    val doneEditing: String,
    val addCustomTicker: String,
    val catWatchlist: String,
    val catCrypto: String,
    val catUsTech: String,
    val catSetThai: String,
    val catForexGold: String,
    val wlRefresh: String,
    val wlRefreshing: String,
    val wlPin: String,
    val wlUnpin: String,
    val wlMoveUp: String,
    val wlMoveDown: String,
    val wlQuickAddTitle: String,
    val wlSessionCrypto: String,
    val wlSessionFxOpen: String,
    val wlSessionFxClosed: String,
    val wlSessionUsOpen: String,
    val wlSessionUsExt: String,
    val wlSessionUsClosed: String,
    val wlSessionSetOpen: String,
    val wlSessionSetClosed: String,
    val wlSpreadLabel: String,
    val wlFilterAll: String,
    val wlFilterCrypto: String,
    val wlFilterFxMetals: String,
    val wlFilterStocks: String,
    val wlFilterEmpty: String,
    // Chart
    val chartTrade: String,
    val chartIndicators: String,
    val chartIntel: String,
    val chartTimeframeTitle: String,
    val chartStyleTitle: String,
    val chartStyleCandles: String,
    val chartStyleHollow: String,
    val chartStyleHeikinAshi: String,
    val chartStyleBars: String,
    val chartStyleLine: String,
    val chartStyleArea: String,
    val chartAutoScale: String,
    val chartMtfLabel: String,
    val chartMtfBull: String,
    val chartMtfBear: String,
    val chartMtfMixed: String,
    val chartClearIndicators: String,
    val chartRemoveIndicatorCd: String,
    val chartPrevSymbolCd: String,
    val chartNextSymbolCd: String,
    val chartOpenPositions: String,
    val chartClosePosBtn: String,
    val chartExistingAlerts: String,
    val chartAtrApply: String,
    val chartAtrRiskLabel: String,
    val chartAtrSizeLabel: String,
    val chartAtrEstRisk: String,
    val buyLong: String,
    val sellShort: String,
    val orderNotional: String,
    val takeProfitPct: String,
    val stopLossPct: String,
    val submitOrder: String,
    val pineStudioTitle: String,
    val runStrategy: String,
    val intel360Title: String,
    // Quant AI — Chat & Auto-Bot
    val quantReadyLine1: String,
    val quantReadyLine2: String,
    val quantInputHint: String,
    val quantAuto: String,
    val quantTryMyChart: String,
    val quantRecentChat: String,
    val quantRecentSample: String,
    val quantRun4Agents: String,
    val quantLivePulseNow: String,
    val quantTpmTitle: String,
    val quantThinking: String,
    val quantNewChat: String,
    val quantTabChat: String,
    val quantTabAutoBot: String,
    val quantLiveVoiceBtn: String,
    val quantQuickPromptsTitle: String,
    val quantQuick360: String,
    val quantQuickSmc: String,
    val quantQuickPortfolio: String,
    val quantMsgsCount: String,
    val chatSearchHint: String,
    val chatPinnedOnly: String,
    val chatPinMsg: String,
    val chatUnpinMsg: String,
    val chatNoMatches: String,
    val chatTranscriptCopied: String,
    val quantClearShort: String,
    val quantChatEmptyHint: String,
    val quantListenSummary: String,
    val quantLoadingAudio: String,
    val quantStopReading: String,
    // Quant Auto-Bot
    val botModeTitle: String,
    val botCoPilotSub: String,
    val botFullAutoSub: String,
    val botPausedLabel: String,
    val botPausedSub: String,
    val botDescCoPilot: String,
    val botDescFullAuto: String,
    val botDescPaused: String,
    val botAutoScanTitle: String,
    val botAutoScanOn: String,
    val botAutoScanOff: String,
    val botScannerTitle: String,
    val botScannerBtn: String,
    val botScannerScanning: String,
    val botScannerEmpty: String,
    val botScannerOpenChart: String,
    val botScannerPropose: String,
    val botRiskTitle: String,
    val botRiskConfigure: String,
    val botRiskDailyLoss: String,
    val botRiskMaxPos: String,
    val botRiskPerTrade: String,
    val botRiskKillSwitch: String,
    val botRiskInvalid: String,
    val botRunning4Agents: String,
    val botScanningPulse: String,
    val botProposalTitle: String,
    val botApproveOrder: String,
    val botSkipProposal: String,
    val botLatest4AgentTitle: String,
    val botNoRunsYet: String,
    val botLivePulseTitle: String,
    val botNoPulseYet: String,
    val botHistoryTitle: String,
    val botClearAllChats: String,
    // Live Voice Overlay
    val voiceStatusError: String,
    val voiceStatusConnecting: String,
    val voiceStatusMuted: String,
    val voiceStatusSpeaking: String,
    val voiceStatusListening: String,
    val voiceEmptyHint: String,
    val voiceYouLabel: String,
    val voiceMute: String,
    val voiceUnmute: String,
    val voiceEndCall: String,
    val voiceInterrupt: String,
    val voiceRetry: String,
    val voiceChipSummary: String,
    val voiceChipSmc: String,
    val voiceChipPortfolio: String,
    // Alerts
    val alertsTitle: String,
    val alertsTabActive: String,
    val alertsTabAiPine: String,
    val alertsTabPaused: String,
    val alertsTabLogs: String,
    val alertsBannerTitle: String,
    val alertsOpenSettings: String,
    val alertsNewBtn: String,
    val alertsEmptyTitle: String,
    val alertsEmptyDesc: String,
    val alertsPriceCond: String,
    val alertsTargetPrice: String,
    val alertsCreate: String,
    val alertsCancel: String,
    val alertsTabAll: String,
    val alertsTabTriggered: String,
    val alertsRearmBtn: String,
    val alertsEditTitle: String,
    val alertsSaveBtn: String,
    val alertsInvalidPrice: String,
    val alertsClearTriggered: String,
    val alertsClearConfirmTitle: String,
    val alertsClearConfirmBody: String,
    val alertsExportCopy: String,
    val alertsExportShare: String,
    val alertsExportCopied: String,
    val chartQuickAlertTitle: String,
    val chartAlertAbove: String,
    val chartAlertBelow: String,
    val chartAlertNoteHint: String,
    val journalHistoryTitle: String,
    val journalEmptyHistory: String,
    val journalWinRate: String,
    val journalProfitFactor: String,
    val journalMaxDd: String,
    val journalEquityCurveTitle: String,
    val journalCopyLedger: String,
    val journalShareLedger: String,
    val journalCopied: String,
    private val menuPersona: MenuAndPersonaStrings,
) {
    // Menu & Settings forwarding getters (keeps Strings.<init> well under JVM 255-slot limit)
    val menuTitle: String get() = menuPersona.menuTitle
    val menuFreeBadge: String get() = menuPersona.menuFreeBadge
    val menuStandaloneSub: String get() = menuPersona.menuStandaloneSub
    val menuExecutionBroker: String get() = menuPersona.menuExecutionBroker
    val menuJournalRisk: String get() = menuPersona.menuJournalRisk
    val menuLibrarySection: String get() = menuPersona.menuLibrarySection
    val menuLibraryTitle: String get() = menuPersona.menuLibraryTitle
    val menuLibraryDesc: String get() = menuPersona.menuLibraryDesc
    val menuChipTrend: String get() = menuPersona.menuChipTrend
    val menuChipMomentum: String get() = menuPersona.menuChipMomentum
    val menuChipVolume: String get() = menuPersona.menuChipVolume
    val menuChipSmc: String get() = menuPersona.menuChipSmc
    val menuGeneralSection: String get() = menuPersona.menuGeneralSection
    val menuPersonaTitle: String get() = menuPersona.menuPersonaTitle
    val menuMemoryTitle: String get() = menuPersona.menuMemoryTitle
    val menuSettings: String get() = menuPersona.menuSettings
    val menuAlertsSafety: String get() = menuPersona.menuAlertsSafety
    val settingsGeminiModel: String get() = menuPersona.settingsGeminiModel
    val settingsGeminiKey: String get() = menuPersona.settingsGeminiKey
    val settingsTpmCap: String get() = menuPersona.settingsTpmCap
    val settingsLanguage: String get() = menuPersona.settingsLanguage
    val settingsSave: String get() = menuPersona.settingsSave
    val settingsResetSim: String get() = menuPersona.settingsResetSim
    val settingsTestKey: String get() = menuPersona.settingsTestKey
    val killSwitchArm: String get() = menuPersona.killSwitchArm
    val killSwitchDisarm: String get() = menuPersona.killSwitchDisarm
    val standaloneLiveBadge: String get() = menuPersona.standaloneLiveBadge
    val localQuantBadge: String get() = menuPersona.localQuantBadge
    val personaDialogTitle: String get() = menuPersona.personaDialogTitle
    val personaAiName: String get() = menuPersona.personaAiName
    val personaUserName: String get() = menuPersona.personaUserName
    val personaGenderTitle: String get() = menuPersona.personaGenderTitle
    val personaGenderMale: String get() = menuPersona.personaGenderMale
    val personaGenderFemale: String get() = menuPersona.personaGenderFemale
    val personaGenderNeutral: String get() = menuPersona.personaGenderNeutral
    val personaEndingTitle: String get() = menuPersona.personaEndingTitle
    val personaEndingKhrap: String get() = menuPersona.personaEndingKhrap
    val personaEndingKha: String get() = menuPersona.personaEndingKha
    val personaEndingCasual: String get() = menuPersona.personaEndingCasual
    val personaAiLangTitle: String get() = menuPersona.personaAiLangTitle
    val personaAiLangAuto: String get() = menuPersona.personaAiLangAuto
    val personaVoiceTitle: String get() = menuPersona.personaVoiceTitle
    val personaPreviewVoice: String get() = menuPersona.personaPreviewVoice
    val personaStopPreview: String get() = menuPersona.personaStopPreview
    val personaTradingStyle: String get() = menuPersona.personaTradingStyle
    val personaRiskRule: String get() = menuPersona.personaRiskRule
    val personaSaveBtn: String get() = menuPersona.personaSaveBtn
}

fun stringsFor(lang: AppLang): Strings = when (lang) {
    AppLang.TH -> ThaiStrings
    AppLang.EN -> EnglishStrings
    AppLang.ZH -> ChineseStrings
    AppLang.VI -> VietnameseStrings
    AppLang.ID -> IndonesianStrings
}

