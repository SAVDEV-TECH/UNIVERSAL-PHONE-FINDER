package com.savdevtech.universalphonefinder.security

import com.savdevtech.universalphonefinder.location.GlobalFix
import com.savdevtech.universalphonefinder.location.GlobalLocationHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class V71FeaturesTest {

    @Test
    fun antiTheftMotionDelta_isNearZeroWhenPhoneIsStill() {
        val stillDelta = AntiTheftGuard.computeMotionDelta(0.0f, 0.0f, 9.81f)
        assertTrue("Expected delta < 0.1 when still, got $stillDelta", stillDelta < 0.1f)
    }

    @Test
    fun antiTheftMotionDelta_exceedsThresholdWhenPhoneIsPickedUp() {
        val grabDelta = AntiTheftGuard.computeMotionDelta(4.5f, 3.2f, 12.6f)
        assertTrue(
            "Expected delta >= ${AntiTheftGuard.MOTION_THRESHOLD_MS2}, got $grabDelta",
            grabDelta >= AntiTheftGuard.MOTION_THRESHOLD_MS2
        )
    }

    @Test
    fun globalLocationHelper_formatsWorldwideCoordinatesAndMapsLink() {
        val label = GlobalLocationHelper.formatGlobalLabel(6.5244, 3.3792, 12)
        assertEquals("GPS 6.52440, 3.37920 (±12m)", label)
        val url = GlobalLocationHelper.buildGoogleMapsUrl(51.50722, -0.12750)
        assertEquals("https://www.google.com/maps/search/?api=1&query=51.50722,-0.12750", url)
    }

    @Test
    fun globalLocationHelper_computesInternationalDistanceAcrossContinents() {
        // Lagos, Nigeria -> London, UK (~5,003 km)
        val km = GlobalLocationHelper.haversineDistanceKm(6.5244, 3.3792, 51.5072, -0.1276)
        assertTrue("Expected Lagos-London distance between 4900 and 5150 km, got $km", km in 4900.0..5150.0)
    }

    @Test
    fun globalLocationHelper_buildsSosMessageWithGoogleMapsLink() {
        val fix = GlobalFix(latitude = 6.5244, longitude = 3.3792, accuracyMeters = 10, provider = "gps")
        val msg = GlobalLocationHelper.buildSosShareMessage("Tecno Camon", 78, fix)
        assertTrue(msg.contains("EMERGENCY SOS"))
        assertTrue(msg.contains("Tecno Camon"))
        assertTrue(msg.contains("78%"))
        assertTrue(msg.contains("https://www.google.com/maps/search/?api=1&query=6.52440,3.37920"))
    }
}
