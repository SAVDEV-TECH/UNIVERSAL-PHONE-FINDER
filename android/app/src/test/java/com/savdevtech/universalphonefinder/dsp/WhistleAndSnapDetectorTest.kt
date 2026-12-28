package com.savdevtech.universalphonefinder.dsp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin
import kotlin.random.Random

/**
 * Unit tests for P1 local on-device WhistleDetector and SnapPatternDetector.
 */
class WhistleAndSnapDetectorTest {

    private val sampleRate = 16_000
    private val frameSize = 320
    private val frameMs = 20L

    @Test
    fun whistleDetectorDetectsSustainedWhistleAndRejectsBroadbandNoiseAndLowTone() {
        val detector = WhistleDetector(
            ClapDetectorConfig(sensitivity = SensitivityLevel.MEDIUM, whistleEnabled = true)
        )

        // 1. Sustained 1950 Hz whistle for 600 ms -> must trigger
        val whistleSamples = ShortArray(sampleRate) { i ->
            val tMs = (i * 1000L) / sampleRate
            val amp = if (tMs in 160L..760L) 0.55 else 0.005
            (sin(2.0 * PI * 1950.0 * i / sampleRate) * amp * 32767.0).toInt().toShort()
        }
        val whistleTriggers = runWhistle(detector, whistleSamples)
        assertEquals("Expected sustained 1950 Hz whistle to trigger", 1, whistleTriggers.size)
        assertEquals(TriggerType.WHISTLE, whistleTriggers[0].triggerType)

        // 2. Broadband noise burst for 600 ms -> must be rejected (low tonal purity)
        detector.resetState()
        val rng = Random(123)
        val broadband = ShortArray(sampleRate) { i ->
            val tMs = (i * 1000L) / sampleRate
            val amp = if (tMs in 160L..760L) 0.50 else 0.005
            ((rng.nextDouble() * 2.0 - 1.0) * amp * 32767.0).toInt().toShort()
        }
        assertEquals("Broadband noise must not trigger whistle", 0, runWhistle(detector, broadband).size)

        // 3. Sustained low-frequency 350 Hz hum -> must be rejected
        detector.resetState()
        val lowHum = ShortArray(sampleRate) { i ->
            val tMs = (i * 1000L) / sampleRate
            val amp = if (tMs in 160L..760L) 0.55 else 0.005
            (sin(2.0 * PI * 350.0 * i / sampleRate) * amp * 32767.0).toInt().toShort()
        }
        assertEquals("Low-frequency hum must not trigger whistle", 0, runWhistle(detector, lowHum).size)
    }

    @Test
    fun snapDetectorDetectsDoubleHighFrequencySnapAndRejectsLowThumpOrSustainedSound() {
        val detector = SnapPatternDetector(
            ClapDetectorConfig(
                pattern = ClapPattern.DOUBLE_CLAP,
                sensitivity = SensitivityLevel.MEDIUM,
                snapEnabled = true
            )
        )

        // 1. Two crisp ultra-short high-frequency snaps (3.1 kHz resonant click, 10ms decay)
        val rng = Random(99)
        val totalSamples = sampleRate * 2
        val snapBuf = DoubleArray(totalSamples) { (rng.nextDouble() * 2.0 - 1.0) * 0.005 }
        for (snapMs in listOf(300L, 680L)) {
            val start = ((snapMs * sampleRate) / 1000L).toInt()
            val len = ((45 * sampleRate) / 1000L).toInt()
            for (k in 0 until len) {
                val idx = start + k
                if (idx >= totalSamples) break
                val tMs = (k * 1000.0) / sampleRate
                val env = exp(-tMs / 7.5)
                val sig = 0.65 * sin(2.0 * PI * 3150.0 * k / sampleRate) +
                    0.35 * sin(2.0 * PI * 4300.0 * k / sampleRate)
                snapBuf[idx] += sig * 0.85 * env
            }
        }
        val snapPcm = ShortArray(totalSamples) { i ->
            (snapBuf[i].coerceIn(-1.0, 1.0) * 32767.0).toInt().toShort()
        }
        val triggers = runSnap(detector, snapPcm)
        assertEquals("Expected double finger snap to trigger", 1, triggers.size)
        assertEquals(TriggerType.SNAP, triggers[0].triggerType)
        assertTrue(triggers[0].detectionLatencyMs < 500L)

        // 2. Two low-frequency 400 Hz desk thumps -> must be rejected
        detector.resetState()
        val thumpBuf = DoubleArray(totalSamples) { 0.0 }
        for (thumpMs in listOf(300L, 680L)) {
            val start = ((thumpMs * sampleRate) / 1000L).toInt()
            val len = ((45 * sampleRate) / 1000L).toInt()
            for (k in 0 until len) {
                val idx = start + k
                if (idx >= totalSamples) break
                val env = exp(-((k * 1000.0) / sampleRate) / 10.0)
                thumpBuf[idx] += sin(2.0 * PI * 400.0 * k / sampleRate) * 0.85 * env
            }
        }
        val thumpPcm = ShortArray(totalSamples) { i ->
            (thumpBuf[i].coerceIn(-1.0, 1.0) * 32767.0).toInt().toShort()
        }
        assertEquals("Low-frequency thumps must not trigger finger snap", 0, runSnap(detector, thumpPcm).size)
    }

    private fun runWhistle(detector: WhistleDetector, pcm: ShortArray): List<DetectorEvent.PatternTriggered> {
        val out = mutableListOf<DetectorEvent.PatternTriggered>()
        val frame = ShortArray(frameSize)
        var offset = 0
        var nowMs = 0L
        while (offset + frameSize <= pcm.size) {
            System.arraycopy(pcm, offset, frame, 0, frameSize)
            detector.processFrame(frame, nowMs)?.let { out += it }
            offset += frameSize
            nowMs += frameMs
        }
        return out
    }

    private fun runSnap(detector: SnapPatternDetector, pcm: ShortArray): List<DetectorEvent.PatternTriggered> {
        val out = mutableListOf<DetectorEvent.PatternTriggered>()
        val frame = ShortArray(frameSize)
        var offset = 0
        var nowMs = 0L
        while (offset + frameSize <= pcm.size) {
            System.arraycopy(pcm, offset, frame, 0, frameSize)
            detector.processFrame(frame, nowMs)?.let { out += it }
            offset += frameSize
            nowMs += frameMs
        }
        return out
    }
}
