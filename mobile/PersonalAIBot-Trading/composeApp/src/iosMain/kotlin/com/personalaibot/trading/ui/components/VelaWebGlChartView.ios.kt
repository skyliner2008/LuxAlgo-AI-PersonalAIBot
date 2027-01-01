package com.personalaibot.trading.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.theme.VelaColors

@Composable
actual fun VelaWebGlChartView(
    symbol: String,
    timeframe: String,
    bars: List<MarketBar>,
    activeIndicatorIds: Set<String>,
    customPineScripts: List<CustomPineScript>,
    replayKey: String,
    modifier: Modifier,
) {
    Box(
        modifier = modifier.background(VelaColors.ChartBg).padding(16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = "Vela WebGL + Vela-pinets mode is currently available on Android.",
            fontSize = 12.sp,
            color = VelaColors.TextMuted,
        )
    }
}
