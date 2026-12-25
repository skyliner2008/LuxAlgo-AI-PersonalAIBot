package com.personalaibot.trading

import androidx.compose.runtime.Composable
import androidx.compose.ui.tooling.preview.Preview
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.stringsFor
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.PersonalAIBotTheme
import com.personalaibot.trading.ui.screens.AlertsScreen
import com.personalaibot.trading.ui.screens.ChartScreen
import com.personalaibot.trading.ui.screens.MenuScreen
import com.personalaibot.trading.ui.screens.QuantAiScreen
import com.personalaibot.trading.ui.screens.WatchlistScreen

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
fun WatchlistPreview() {
    PersonalAIBotTheme {
        WatchlistScreen(
            state = TradingUiState(),
            strings = stringsFor(AppLang.TH),
            onSelectCategory = {},
            onOpenSymbol = {},
            onSearchQuery = {},
            onToggleSearchResult = {},
            onOpenSearchResult = {},
            onAddCustomSymbol = {},
            onDeleteSymbol = {},
            onRefresh = {},
        )
    }
}

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
fun ChartPreview() {
    PersonalAIBotTheme {
        ChartScreen(
            state = TradingUiState(),
            strings = stringsFor(AppLang.TH),
            onSelectTimeframe = {},
            onSelectChartStyle = {},
            onToggleIndicator = {},
            onClearIndicators = {},
            onPickPineFile = {},
            onImportPineText = { _, _ -> },
            onDeleteCustomPine = {},
            onRunPine = {},
            onSubmitOrder = { _, _, _, _ -> },
            onQuickAddAlert = { _, _, _, _ -> },
            onOpenWatchlist = {},
        )
    }
}

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
fun QuantAiPreview() {
    PersonalAIBotTheme {
        QuantAiScreen(
            state = TradingUiState(),
            strings = stringsFor(AppLang.TH),
            onSendChat = {},
            onClearChat = {},
            onRun4Agents = {},
            onTriggerLivePulse = {},
            onSelectAutonomy = {},
        )
    }
}

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
fun AlertsPreview() {
    PersonalAIBotTheme {
        AlertsScreen(
            state = TradingUiState(),
            strings = stringsFor(AppLang.TH),
            onCreateAlert = { _, _, _, _ -> },
            onToggleAlert = {},
            onRearmAlert = {},
            onEditAlert = { _, _, _, _ -> },
            onDeleteAlert = {},
            onTogglePulseLoop = {},
            onOpenSettings = {},
        )
    }
}

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
fun MenuPreview() {
    PersonalAIBotTheme {
        MenuScreen(
            state = TradingUiState(),
            strings = stringsFor(AppLang.TH),
            onSaveSettings = { _, _, _ -> },
            onResetPortfolio = {},
            onClosePosition = {},
            onSelectLang = {},
            onToggleKillSwitch = {},
            onOpenAlerts = {},
        )
    }
}
