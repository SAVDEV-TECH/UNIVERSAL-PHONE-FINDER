package com.savdevtech.universalphonefinder.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ProductionFeaturesTest {

    @Test
    fun automationEngine_triggersLowBatterySnapshotOnlyWhenAwayAndBelow15() {
        val rules = AutomationEngine.defaultRules()

        val awayLowBattery = AutomationContext(
            batteryPercent = 12,
            isNighttime = false,
            isLostModeActive = false,
            isOnHomeWifi = false,
            isScreenLocked = true
        )
        val matched = AutomationEngine.evaluateMatchingRules(
            rules = rules,
            firedTrigger = AutomationTrigger.BATTERY_BELOW_15,
            context = awayLowBattery
        )
        assertEquals(1, matched.size)
        assertEquals(AutomationAction.SEND_LAST_KNOWN_SNAPSHOT, matched.first().thenAction)

        // Should NOT fire if battery is healthy or already at home Wi-Fi
        val atHomeLowBattery = awayLowBattery.copy(isOnHomeWifi = true)
        assertTrue(
            AutomationEngine.evaluateMatchingRules(
                rules,
                AutomationTrigger.BATTERY_BELOW_15,
                atHomeLowBattery
            ).isEmpty()
        )
    }

    @Test
    fun automationEngine_triggersNighttimeFlashlightClapOnlyAtNight() {
        val rules = AutomationEngine.defaultRules()
        val nightCtx = AutomationContext(
            batteryPercent = 80,
            isNighttime = true,
            isLostModeActive = false,
            isOnHomeWifi = true,
            isScreenLocked = true
        )
        val matched = AutomationEngine.evaluateMatchingRules(
            rules,
            AutomationTrigger.DOUBLE_CLAP_DETECTED,
            nightCtx
        )
        assertEquals(1, matched.size)
        assertEquals(AutomationAction.FLASH_TORCH_GENTLE_CHIME, matched.first().thenAction)

        val dayCtx = nightCtx.copy(isNighttime = false)
        assertTrue(
            AutomationEngine.evaluateMatchingRules(
                rules,
                AutomationTrigger.DOUBLE_CLAP_DETECTED,
                dayCtx
            ).isEmpty()
        )
    }

    @Test
    fun deviceTelemetryHealthScore_computesAccurateWeightedTotal() {
        assertEquals(
            100,
            DeviceTelemetryCollector.computeHealthScore(
                hasMicPermission = true,
                hasNotifPermission = true,
                ignoringBatteryOptimizations = true,
                isOnline = true,
                batteryPercent = 75,
                hasPushToken = true
            )
        )
        assertEquals(
            45,
            DeviceTelemetryCollector.computeHealthScore(
                hasMicPermission = true,
                hasNotifPermission = true,
                ignoringBatteryOptimizations = false,
                isOnline = false,
                batteryPercent = 10,
                hasPushToken = false
            )
        )
    }
}
