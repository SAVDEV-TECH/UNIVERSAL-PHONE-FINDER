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
    primary = Color(0xFF0284C7),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE0F2FE),
    onPrimaryContainer = Color(0xFF0C4A6E),
    secondary = Color(0xFF6D28D9),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFEDE9FE),
    onSecondaryContainer = Color(0xFF2E1065),
    tertiary = Color(0xFF047857),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFD1FAE5),
    onTertiaryContainer = Color(0xFF064E3B),
    error = Color(0xFFE11D48),
    onError = Color.White,
    background = Color(0xFFF4F7FB),
    onBackground = Color(0xFF0B1324),
    surface = Color.White,
    onSurface = Color(0xFF0B1324),
    surfaceVariant = Color(0xFFE8EFF7),
    onSurfaceVariant = Color(0xFF475569),
    outline = Color(0xFFCBD5E1)
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF38BDF8),
    onPrimary = Color(0xFF04131E),
    primaryContainer = Color(0xFF0E2A42),
    onPrimaryContainer = Color(0xFFE0F2FE),
    secondary = Color(0xFFA78BFA),
    onSecondary = Color(0xFF1A0D38),
    secondaryContainer = Color(0xFF231A42),
    onSecondaryContainer = Color(0xFFEDE9FE),
    tertiary = Color(0xFF34D399),
    onTertiary = Color(0xFF052E16),
    error = Color(0xFFFB7185),
    onError = Color(0xFF2B0710),
    background = Color(0xFF070B14),
    onBackground = Color(0xFFF8FAFC),
    surface = Color(0xFF0F172A),
    onSurface = Color(0xFFF8FAFC),
    surfaceVariant = Color(0xFF162136),
    onSurfaceVariant = Color(0xFF94A3B8),
    outline = Color(0xFF26334A)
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
