package com.savdevtech.universalphonefinder.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val FinderNavy = Color(0xFF0F1318)
val FinderSurfaceDark = Color(0xFF141921)
val FinderSurfaceAltDark = Color(0xFF19202A)
val FinderCyan = Color(0xFF22D3EE)
val FinderPurple = Color(0xFF8B5CF6)
val FinderViolet = Color(0xFFC084FC)
val FinderTeal = Color(0xFF0891B2)
val FinderEmerald = Color(0xFF34D399)
val FinderAlertRed = Color(0xFFF43F5E)
val FinderAmber = Color(0xFFFBBF24)
val FinderSky = Color(0xFF38BDF8)

private val LightColors = lightColorScheme(
    primary = Color(0xFF0891B2),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD6F4FA),
    onPrimaryContainer = Color(0xFF042630),
    secondary = Color(0xFF7C3AED),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFEDE9FE),
    onSecondaryContainer = Color(0xFF2E1065),
    error = Color(0xFFE11D48),
    onError = Color.White,
    background = Color(0xFFF1F5F9),
    surface = Color.White,
    onSurface = Color(0xFF0F172A),
    surfaceVariant = Color(0xFFE2E8F0),
    onSurfaceVariant = Color(0xFF475569)
)

private val DarkColors = darkColorScheme(
    primary = FinderCyan,
    onPrimary = Color(0xFF06161D),
    primaryContainer = Color(0xFF112A36),
    onPrimaryContainer = Color(0xFFCCF6FD),
    secondary = FinderPurple,
    onSecondary = Color.White,
    secondaryContainer = Color(0xFF261C47),
    onSecondaryContainer = Color(0xFFE9D5FF),
    error = FinderAlertRed,
    onError = Color.White,
    background = FinderNavy,
    surface = FinderSurfaceDark,
    onSurface = Color(0xFFF3F6FA),
    surfaceVariant = FinderSurfaceAltDark,
    onSurfaceVariant = Color(0xFF94A3B8)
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
