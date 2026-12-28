package com.savdevtech.universalphonefinder.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.ui.graphics.Color

val FinderNavy = Color(0xFF0F2942)
val FinderTeal = Color(0xFF00796B)
val FinderEmerald = Color(0xFF1B8A5A)
val FinderAlertRed = Color(0xFFC62828)
val FinderAmber = Color(0xFFD97706)

private val LightColors = lightColorScheme(
    primary = FinderNavy,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD5E6F6),
    onPrimaryContainer = Color(0xFF091B2D),
    secondary = FinderTeal,
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFC8EDE7),
    onSecondaryContainer = Color(0xFF002520),
    error = FinderAlertRed,
    onError = Color.White,
    background = Color(0xFFF6F8FA),
    surface = Color.White,
    onSurface = Color(0xFF101828),
    surfaceVariant = Color(0xFFE7EEF4),
    onSurfaceVariant = Color(0xFF344054)
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF8CC5FF),
    onPrimary = Color(0xFF05213B),
    primaryContainer = Color(0xFF15385A),
    onPrimaryContainer = Color(0xFFD5E6F6),
    secondary = Color(0xFF66D9C7),
    onSecondary = Color(0xFF003730),
    secondaryContainer = Color(0xFF004F45),
    onSecondaryContainer = Color(0xFFC8EDE7),
    error = Color(0xFFFF8A80),
    onError = Color(0xFF560000),
    background = Color(0xFF0D141C),
    surface = Color(0xFF131D27),
    onSurface = Color(0xFFF2F4F7),
    surfaceVariant = Color(0xFF1F2D3B),
    onSurfaceVariant = Color(0xFFCBD5E1)
)

@Composable
fun UniversalPhoneFinderTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        typography = Typography(),
        content = content
    )
}
