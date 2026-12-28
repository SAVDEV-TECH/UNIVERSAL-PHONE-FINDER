package com.savdevtech.universalphonefinder.dsp

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sqrt

/**
 * Extracted acoustic features for a single short-time frame (20 ms).
 * Raw PCM samples are discarded immediately after feature extraction.
 */
data class FrameFeatures(
    val rms: Double,
    val peak: Double,
    val crestFactor: Double,
    val zeroCrossingRate: Double,
    val spectralFlux: Double,
    val activeBroadbandBands: Int,
    val bandSpreadRatio: Double
)

/**
 * Lightweight, allocation-free deterministic audio feature extractor (Product Plan Section 7):
 * 1. First-order high-pass filter (~450 Hz) to attenuate low-frequency fan/traffic rumble.
 * 2. Short-time RMS energy, peak amplitude, crest factor, and zero-crossing rate.
 * 3. Four-band Goertzel energy spectrum (750 Hz, 1400 Hz, 2400 Hz, 3900 Hz) for positive
 *    spectral flux and broadband spread (separating sharp broadband claps from narrowband
 *    tones, whistles, or low-frequency speech/music rumble).
 */
class SignalFeatureExtractor(
    sampleRateHz: Int = 16_000,
    highPassCutoffHz: Double = 450.0
) {
    private val hpAlpha: Double
    private var prevInput: Double = 0.0
    private var prevFiltered: Double = 0.0

    private val bandFreqs = doubleArrayOf(750.0, 1400.0, 2400.0, 3900.0)
    private val goertzelCoeffs: DoubleArray
    private val prevBandMagnitudes = DoubleArray(bandFreqs.size)

    // Scratch buffer reused across frames to avoid GC churn on low-end Android devices
    private var filteredScratch = DoubleArray(320)

    init {
        val rc = 1.0 / (2.0 * PI * highPassCutoffHz)
        val dt = 1.0 / sampleRateHz.toDouble()
        hpAlpha = rc / (rc + dt)

        goertzelCoeffs = DoubleArray(bandFreqs.size) { i ->
            2.0 * cos(2.0 * PI * bandFreqs[i] / sampleRateHz.toDouble())
        }
    }

    fun reset() {
        prevInput = 0.0
        prevFiltered = 0.0
        prevBandMagnitudes.fill(0.0)
    }

    fun extract(pcm16Frame: ShortArray, length: Int = pcm16Frame.size): FrameFeatures {
        if (length <= 0) {
            return FrameFeatures(0.0, 0.0, 0.0, 0.0, 0.0, 0, 0.0)
        }
        if (filteredScratch.size < length) {
            filteredScratch = DoubleArray(length)
        }

        var sumSq = 0.0
        var peak = 0.0
        var zeroCrossings = 0
        var lastSign = 0

        for (i in 0 until length) {
            val x = pcm16Frame[i] / 32768.0
            val y = hpAlpha * (prevFiltered + x - prevInput)
            prevInput = x
            prevFiltered = y
            filteredScratch[i] = y

            val absY = abs(y)
            if (absY > peak) peak = absY
            sumSq += y * y

            val sign = if (y >= 0.0) 1 else -1
            if (i > 0 && sign != lastSign) {
                zeroCrossings++
            }
            lastSign = sign
        }

        val rms = sqrt(sumSq / length)
        val crestFactor = if (rms > 1e-6) peak / rms else 0.0
        val zcr = zeroCrossings.toDouble() / max(1, length - 1).toDouble()

        // Compute 4-band Goertzel magnitudes for broadband transient & positive spectral flux
        var fluxSum = 0.0
        var totalBandMag = 0.0
        var maxBandMag = 0.0
        val bandMags = DoubleArray(bandFreqs.size)

        for (b in bandFreqs.indices) {
            val coeff = goertzelCoeffs[b]
            var s1 = 0.0
            var s2 = 0.0
            for (i in 0 until length) {
                val s0 = filteredScratch[i] + coeff * s1 - s2
                s2 = s1
                s1 = s0
            }
            val power = max(0.0, s1 * s1 + s2 * s2 - coeff * s1 * s2)
            val mag = sqrt(power) / length
            bandMags[b] = mag
            totalBandMag += mag
            if (mag > maxBandMag) maxBandMag = mag

            val diff = mag - prevBandMagnitudes[b]
            if (diff > 0.0) fluxSum += diff
            prevBandMagnitudes[b] = mag
        }

        var activeBands = 0
        val bandThreshold = max(0.004, maxBandMag * 0.22)
        for (mag in bandMags) {
            if (mag >= bandThreshold) activeBands++
        }

        // For a single pure tone, maxBandMag ≈ totalBandMag -> spread ≈ 0.
        // For a broadband clap, energy spreads across bands -> spread approaches 0.5-0.75.
        val bandSpreadRatio = if (totalBandMag > 1e-6) {
            1.0 - (maxBandMag / totalBandMag)
        } else {
            0.0
        }

        return FrameFeatures(
            rms = rms,
            peak = peak,
            crestFactor = crestFactor,
            zeroCrossingRate = zcr,
            spectralFlux = fluxSum,
            activeBroadbandBands = activeBands,
            bandSpreadRatio = bandSpreadRatio
        )
    }
}
