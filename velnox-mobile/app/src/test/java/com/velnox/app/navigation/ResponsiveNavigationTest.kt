package com.velnox.app.navigation

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ResponsiveNavigationTest {
    @Test fun largeTextKeepsIconsAndSingleActiveLabelOnNarrowScreens() {
        assertTrue(useCompactBottomNavigation(320f, 2f))
        assertTrue(useCompactBottomNavigation(390f, 2f))
        assertTrue(useCompactBottomNavigation(390f, 1.3f))
    }

    @Test fun ordinaryPhoneAndTabletKeepAllLabels() {
        assertFalse(useCompactBottomNavigation(390f, 1f))
        assertFalse(useCompactBottomNavigation(768f, 1f))
        assertFalse(useCompactBottomNavigation(768f, 2f))
    }
}
