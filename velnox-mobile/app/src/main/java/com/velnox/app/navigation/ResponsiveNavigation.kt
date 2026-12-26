package com.velnox.app.navigation

/** Compact navigation preserves font scaling and accessible names without squeezed labels. */
internal fun useCompactBottomNavigation(widthDp: Float, fontScale: Float): Boolean =
    (widthDp - 12f) / 5f < 62f * fontScale
