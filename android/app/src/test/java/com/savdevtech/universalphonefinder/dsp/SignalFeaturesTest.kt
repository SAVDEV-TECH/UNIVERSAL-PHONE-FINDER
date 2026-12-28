package com.savdevtech.universalphonefinder.dsp

import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

class SignalFeaturesTest {

    @Test
    fun highPassFilterAttenuatesLowFrequencyRumble() {
        val extractor = SignalFeatureExtractor(sampleRateHz = 16_000, highPassCutoffHz = 450.0)
        // Generate 80 Hz rumble (fan/traffic) at 0.5 amplitude
        val rumble = ShortArray(320) { i ->
            (sin(2.0 * PI * 80.0 * i / 16_000.0) * 0.5 * 32767).toInt().toShort()
        }
        // Warm up filter with one frame then measure steady-state attenuation
        extractor.extract(rumble)
        val features = extractor.extract(rumble)

        assertTrue("Expected low-frequency rumble to be strongly attenuated, got rms=${features.rms}", features.rms < 0.08)
    }

    @Test
    fun broadbandNoiseProducesHighBandSpreadWhilePureSineProducesLowSpread() {
        val extractorSine = SignalFeatureExtractor(sampleRateHz = 16_000, highPassCutoffHz = 450.0)
        val pureTone = ShortArray(320) { i ->
            (sin(2.0 * PI * 1400.0 * i / 16_000.0) * 0.6 * 32767).toInt().toShort()
        }
        val sineFeatures = extractorSine.extract(pureTone)

        val rng = Random(42)
        val extractorClap = SignalFeatureExtractor(sampleRateHz = 16_000, highPassCutoffHz = 450.0)
        val broadbandBurst = ShortArray(320) {
            ((rng.nextDouble() * 2.0 - 1.0) * 0.7 * 32767).toInt().toShort()
        }
        val clapFeatures = extractorClap.extract(broadbandBurst)

        assertTrue(
            "Pure sine should have low bandSpreadRatio (<0.20), got ${sineFeatures.bandSpreadRatio}",
            sineFeatures.bandSpreadRatio < 0.20
        )
        assertTrue(
            "Broadband burst should have high bandSpreadRatio (>0.45), got ${clapFeatures.bandSpreadRatio}",
            clapFeatures.bandSpreadRatio > 0.45
        )
        assertTrue(
            "Broadband burst should activate >=3 bands, got ${clapFeatures.activeBroadbandBands}",
            clapFeatures.activeBroadbandBands >= 3
        )
    }
}
