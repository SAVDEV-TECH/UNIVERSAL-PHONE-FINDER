package com.savdevtech.universalphonefinder.dsp

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * P1 local on-device whistle detector (Product Plan Section 4).
 *
 * A human whistle is a sustained, narrowband tonal signal typically in 1150–3400 Hz
 * with strong spectral concentration in a single frequency bin, dominant in-band energy
 * relative to total frame RMS (rejecting out-of-band hum/speech), and smooth pitch continuity.
 */
class WhistleDetector(
    private var config: ClapDetectorConfig = ClapDetectorConfig()
) {
    // 10 logarithmically spaced whistle bins covering 1150 Hz .. 3400 Hz
    private val whistleBinsHz = doubleArrayOf(
        1150.0, 1300.0, 1480.0, 1680.0, 1900.0,
        2150.0, 2420.0, 2720.0, 3050.0, 3400.0
    )
    private var whistleCoeffs = buildCoeffs(whistleBinsHz, config.sampleRateHz)

    private val noiseFloor = AdaptiveNoiseFloor(config.calibratedNoiseFloorRms)
    private var consecutiveTonalFrames = 0
    private var whistleStartMs = 0L
    private var lastPeakBinIndex = -1
    private var accumulatedPurity = 0.0
    private var cooldownUntilMs = 0L

    private var hannWindow = buildHannWindow(config.frameSizeSamples)
    private var windowedScratch = DoubleArray(config.frameSizeSamples)

    fun updateConfig(newConfig: ClapDetectorConfig) {
        if (newConfig.sampleRateHz != config.sampleRateHz) {
            whistleCoeffs = buildCoeffs(whistleBinsHz, newConfig.sampleRateHz)
        }
        if (newConfig.frameSizeSamples != hannWindow.size) {
            hannWindow = buildHannWindow(newConfig.frameSizeSamples)
            windowedScratch = DoubleArray(newConfig.frameSizeSamples)
        }
        config = newConfig
        noiseFloor.setBaseline(newConfig.calibratedNoiseFloorRms)
        resetState()
    }

    fun resetState() {
        consecutiveTonalFrames = 0
        whistleStartMs = 0L
        lastPeakBinIndex = -1
        accumulatedPurity = 0.0
        cooldownUntilMs = 0L
    }

    fun applyExternalCooldown(untilMs: Long) {
        cooldownUntilMs = max(cooldownUntilMs, untilMs)
        consecutiveTonalFrames = 0
        lastPeakBinIndex = -1
        accumulatedPurity = 0.0
    }

    fun processFrame(
        pcm16Frame: ShortArray,
        timestampMs: Long,
        length: Int = pcm16Frame.size
    ): DetectorEvent.PatternTriggered? {
        if (length <= 0 || timestampMs < cooldownUntilMs) return null

        if (hannWindow.size != length) {
            hannWindow = buildHannWindow(length)
            windowedScratch = DoubleArray(length)
        }

        var sumSq = 0.0
        for (i in 0 until length) {
            val v = pcm16Frame[i] / 32768.0
            sumSq += v * v
            windowedScratch[i] = v * hannWindow[i]
        }
        val rms = sqrt(sumSq / length)
        val floor = noiseFloor.currentFloorRms
        val energyThreshold = max(
            config.sensitivity.minAbsoluteRms * 0.75,
            floor * (config.sensitivity.snrMultiplier * 0.85)
        )

        if (rms < energyThreshold) {
            noiseFloor.update(rms, isCandidateImpulse = false)
            consecutiveTonalFrames = 0
            lastPeakBinIndex = -1
            accumulatedPurity = 0.0
            return null
        }

        // Compute Hann-windowed Goertzel tone amplitudes across the whistle band.
        // With a Hann window (coherent gain = 0.5), a pure unit-amplitude sine at a bin
        // produces sqrt(power) / (N / 4) ≈ 1.0, i.e., RMS ≈ 0.707.
        var totalWhistleMag = 0.0
        var peakMag = 0.0
        var secondMag = 0.0
        var peakIdx = -1

        for (b in whistleBinsHz.indices) {
            val mag = goertzelAmplitude(windowedScratch, length, whistleCoeffs[b])
            totalWhistleMag += mag
            if (mag > peakMag) {
                secondMag = peakMag
                peakMag = mag
                peakIdx = b
            } else if (mag > secondMag) {
                secondMag = mag
            }
        }

        // 1. In-band dominance: dominant whistle tone RMS must explain a substantial share
        //    of the entire frame's RMS (rejects out-of-band 60–900 Hz hum, speech, and bass).
        val dominantToneRms = (peakMag + secondMag * 0.35) / sqrt(2.0)
        val inBandRmsRatio = dominantToneRms / max(rms, 1e-6)

        // 2. Narrowband concentration inside the whistle band (rejects broadband noise/claps).
        val narrowbandPurity = if (totalWhistleMag > 1e-6) {
            (peakMag + secondMag * 0.40) / totalWhistleMag
        } else {
            0.0
        }

        val minPurity = when (config.sensitivity) {
            SensitivityLevel.LOW -> 0.58
            SensitivityLevel.MEDIUM -> 0.50
            SensitivityLevel.HIGH -> 0.44
        }
        val minInBandRatio = when (config.sensitivity) {
            SensitivityLevel.LOW -> 0.55
            SensitivityLevel.MEDIUM -> 0.45
            SensitivityLevel.HIGH -> 0.38
        }

        val pitchContinuous = lastPeakBinIndex == -1 || abs(peakIdx - lastPeakBinIndex) <= 2
        val isTonalFrame =
            narrowbandPurity >= minPurity &&
                inBandRmsRatio >= minInBandRatio &&
                pitchContinuous

        if (isTonalFrame) {
            if (consecutiveTonalFrames == 0) {
                whistleStartMs = timestampMs
                accumulatedPurity = 0.0
            }
            consecutiveTonalFrames++
            lastPeakBinIndex = peakIdx
            accumulatedPurity += (0.5 * narrowbandPurity + 0.5 * min(1.0, inBandRmsRatio))

            val requiredFrames = when (config.sensitivity) {
                SensitivityLevel.LOW -> 22 // 440 ms
                SensitivityLevel.MEDIUM -> 18 // 360 ms
                SensitivityLevel.HIGH -> 15 // 300 ms
            }

            if (consecutiveTonalFrames >= requiredFrames) {
                val avgScore = accumulatedPurity / consecutiveTonalFrames
                val confidence = min(1.0, (avgScore / 0.75) * 0.85 + 0.15)
                if (confidence >= config.sensitivity.minConfidence) {
                    val durationMs = max(config.frameDurationMs, timestampMs - whistleStartMs)
                    cooldownUntilMs = timestampMs + config.cooldownAfterTriggerMs
                    consecutiveTonalFrames = 0
                    lastPeakBinIndex = -1
                    accumulatedPurity = 0.0
                    return DetectorEvent.PatternTriggered(
                        timestampMs = timestampMs,
                        pattern = config.pattern,
                        confidence = confidence,
                        clapIntervalsMs = listOf(durationMs),
                        detectionLatencyMs = config.frameDurationMs,
                        triggerType = TriggerType.WHISTLE
                    )
                }
            }
        } else {
            consecutiveTonalFrames = 0
            lastPeakBinIndex = -1
            accumulatedPurity = 0.0
        }

        return null
    }

    private fun goertzelAmplitude(windowedSamples: DoubleArray, length: Int, coeff: Double): Double {
        var s1 = 0.0
        var s2 = 0.0
        for (i in 0 until length) {
            val s0 = windowedSamples[i] + coeff * s1 - s2
            s2 = s1
            s1 = s0
        }
        val mag = sqrt(max(0.0, s1 * s1 + s2 * s2 - coeff * s1 * s2))
        // Scale by 4 / N to compensate for single-sided DFT (2/N) and Hann coherent gain (0.5)
        return (mag * 4.0) / length.toDouble()
    }

    private fun buildHannWindow(length: Int): DoubleArray {
        if (length <= 1) return DoubleArray(max(1, length)) { 1.0 }
        return DoubleArray(length) { i ->
            0.5 * (1.0 - cos(2.0 * PI * i / (length - 1).toDouble()))
        }
    }

    private fun buildCoeffs(freqs: DoubleArray, sampleRate: Int): DoubleArray {
        return DoubleArray(freqs.size) { i ->
            2.0 * cos(2.0 * PI * freqs[i] / sampleRate.toDouble())
        }
    }
}
