package com.gexart.calls.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

val Orange = Color(0xFFF47A20)
val Midnight = Color(0xFF0B1120)
val Good = Color(0xFF1FA971)
val Warn = Color(0xFFE0A100)
val Bad = Color(0xFFE5484D)

private val Dark = darkColorScheme(
    primary = Orange, onPrimary = Color.White,
    primaryContainer = Color(0xFF3A2414), onPrimaryContainer = Color(0xFFFFC79B),
    secondary = Color(0xFF9DB0D6), secondaryContainer = Color(0xFF22304D), onSecondaryContainer = Color.White,
    background = Midnight, onBackground = Color(0xFFE9EDF6),
    surface = Midnight, onSurface = Color(0xFFE9EDF6), onSurfaceVariant = Color(0xFF93A0BC),
    surfaceContainerLowest = Midnight, surfaceContainerLow = Color(0xFF121B2E), surfaceContainer = Color(0xFF121B2E),
    surfaceContainerHigh = Color(0xFF172238), surfaceContainerHighest = Color(0xFF1D2942),
    outline = Color(0xFF3A4868), outlineVariant = Color(0xFF22304D), error = Bad,
)

private val Light = lightColorScheme(
    primary = Color(0xFFD9620D), onPrimary = Color.White,
    primaryContainer = Color(0xFFFFE8D6), onPrimaryContainer = Color(0xFF7A3200),
    secondary = Color(0xFF3B4A6B), secondaryContainer = Color(0xFFE4E9F4), onSecondaryContainer = Color(0xFF14203A),
    background = Color(0xFFF6F7FA), onBackground = Color(0xFF121826),
    surface = Color(0xFFF6F7FA), onSurface = Color(0xFF121826), onSurfaceVariant = Color(0xFF5C6579),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color.White, surfaceContainer = Color.White,
    surfaceContainerHigh = Color.White, surfaceContainerHighest = Color(0xFFEDF0F6),
    outline = Color(0xFFC3C9D6), outlineVariant = Color(0xFFE3E7EF), error = Bad,
)

@Composable
fun GexartTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) Dark else Light,
        shapes = Shapes(small = RoundedCornerShape(10.dp), medium = RoundedCornerShape(16.dp), large = RoundedCornerShape(20.dp)),
        content = content,
    )
}
