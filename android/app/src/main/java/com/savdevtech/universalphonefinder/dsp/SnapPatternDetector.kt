package com.savdevtech.universalphonefinder.dsp

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

private data class AcceptedSnap(
    val onsetMs: Long,
    val confidence: Double
)

/**
 * P1 local on-device finger-snap sequence detector (Product Plan Section 4).
 *
 * A finger snap is an ultra-short (< 70 ms), sharp, high-frequency transient concentrated
 * primarily above 1.8 kHz with high crest factor and rapid decay.
 * Requires a deliberate sequence (2 or 3 snaps) to prevent accidental clicks from triggering.
 */
class SnapPatternDetector(
    private var config: ClapDetectorConfig = ClapDetectorConfig()
) {
    private var extractor = SignalFeatureExtractor(
        sampleRateHz = config.sampleRateHz,
        highPassCutoffHz = 1_500.0
    )
    private val noiseFloor = AdaptiveNoiseFloor(config.calibratedNoiseFloorRms * 0.7)
    private val highBins = doubleArrayOf(2200.0, 3200.0, 4400.0)
    private val lowBins = doubleArrayOf(500.0, 900.0)
    private var highCoeffs = buildCoeffs(highBins, config.sampleRateHz)
    private var lowCoeffs = buildCoeffs(lowBins, config.sampleRateHz)
    private var scratch = DoubleArray(config.frameSizeSamples)

    private var inSnap = false
    private var snapStartMs = 0L
    private var snapPeakCrest = 0.0
    private var snapHighToLowRatio = 0.0
    private var snapSnrPeak = 0.0
    private var snapDisqualified = false
    private var prevRms = 0.0
    private var cooldownUntilMs = 0L
    private val acceptedSnaps = ArrayDeque<AcceptedSnap>()

    fun updateConfig(newConfig: ClapDetectorConfig) {
        if (newConfig.sampleRateHz != config.sampleRateHz) {
            extractor = SignalFeatureExtractor(newConfig.sampleRateHz, 1_500.0)
            highCoeffs = buildCoeffs(highBins, newConfig.sampleRateHz)
            lowCoeffs = buildCoeffs(lowBins, newConfig.sampleRateHz)
        }
        config = newConfig
        noiseFloor.setBaseline(newConfig.calibratedNoiseFloorRms * 0.7)
        resetState()
    }

    fun resetState() {
        extractor.reset()
        inSnap = false
        snapDisqualified = false
        prevRms = 0.0
        cooldownUntilMs = 0L
        acceptedSnaps.clear()
    }

    fun applyExternalCooldown(untilMs: Long) {
        cooldownUntilMs = max(cooldownUntilMs, untilMs)
        inSnap = false
        acceptedSnaps.clear()
    }

    fun processFrame(
        pcm16Frame: ShortArray,
        timestampMs: Long,
        length: Int = pcm16Frame.size
    ): DetectorEvent.PatternTriggered? {
        if (length <= 0 || timestampMs < cooldownUntilMs) return null

        while (acceptedSnaps.isNotEmpty() &&
            (timestampMs - acceptedSnaps.last().onsetMs) > config.maxGapBetweenClapsMs
        ) {
            acceptedSnaps.clear()
        }

        val features = extractor.extract(pcm16Frame, length)
        val floor = noiseFloor.currentFloorRms
        val threshold = max(
            config.sensitivity.minAbsoluteRms * 0.55,
            floor * config.sensitivity.snrMultiplier
        )
        val sustainThreshold = threshold * 0.40

        if (scratch.size < length) scratch = DoubleArray(length)
        for (i in 0 until length) scratch[i] = pcm16Frame[i] / 32768.0

        val highEnergy = highCoeffs.sumOf { goertzel(scratch, length, it) }
        val lowEnergy = lowCoeffs.sumOf { goertzel(scratch, length, it) }
        val hiLowRatio = highEnergy / max(lowEnergy, 1e-5)

        if (!inSnap) {
            val sharpOnset = features.rms >= threshold && features.rms >= prevRms * 1.65
            if (sharpOnset) {
                inSnap = true
                snapStartMs = timestampMs
                snapPeakCrest = features.crestFactor
                snapHighToLowRatio = hiLowRatio
                snapSnrPeak = features.rms / max(floor, 0.004)
                snapDisqualified = false
            } else {
                noiseFloor.update(features.rms, isCandidateImpulse = features.rms > sustainThreshold)
            }
        } else {
            val elapsedMs = timestampMs - snapStartMs
            if (features.crestFactor > snapPeakCrest) snapPeakCrest = features.crestFactor
            if (hiLowRatio > snapHighToLowRatio) snapHighToLowRatio = hiLowRatio
            val snr = features.rms / max(floor, 0.004)
            if (snr > snapSnrPeak) snapSnrPeak = snr

            // Finger snaps decay very fast (<= 80 ms); anything longer is speech/clatter/noise
            if (elapsedMs > 80L && features.rms >= sustainThreshold) {
                snapDisqualified = true
            }

            if (features.rms < sustainThreshold) {
                val triggered = if (!snapDisqualified && elapsedMs <= 80L) {
                    evaluateCandidateSnap(snapStartMs, timestampMs)
                } else {
                    null
                }
                inSnap = false
                snapDisqualified = false
                prevRms = features.rms
                return triggered
            }
        }

        prevRms = features.rms
        return null
    }

    private fun evaluateCandidateSnap(onsetMs: Long, endMs: Long): DetectorEvent.PatternTriggered? {
        // Snaps must be distinctly high-frequency dominant (> 1.8x high vs low energy) and impulsive
        if (snapHighToLowRatio < 1.8 || snapPeakCrest < 2.2) return null

        val last = acceptedSnaps.lastOrNull()
        if (last != null) {
            val gap = onsetMs - last.onsetMs
            if (gap < 160L) return null
            if (gap > config.maxGapBetweenClapsMs) acceptedSnaps.clear()
        }

        val snrScore = min(1.0, snapSnrPeak / (config.sensitivity.snrMultiplier * 1.5))
        val hiScore = min(1.0, snapHighToLowRatio / 4.0)
        val crestScore = min(1.0, snapPeakCrest / 4.5)
        val conf = (0.40 * snrScore + 0.35 * hiScore + 0.25 * crestScore).coerceIn(0.0, 1.0)
        if (conf < config.sensitivity.minConfidence * 0.85) return null

        acceptedSnaps.addLast(AcceptedSnap(onsetMs, conf))

        if (acceptedSnaps.size >= config.pattern.requiredClaps) {
            val seq = acceptedSnaps.toList()
            val gaps = (1 until seq.size).map { seq[it].onsetMs - seq[it - 1].onsetMs }
            val meanConf = seq.map { it.confidence }.average()
            if (meanConf >= config.sensitivity.minConfidence) {
                val latency = max(0L, endMs - seq.last().onsetMs)
                cooldownUntilMs = endMs + config.cooldownAfterTriggerMs
                acceptedSnaps.clear()
                return DetectorEvent.PatternTriggered(
                    timestampMs = endMs,
                    pattern = config.pattern,
                    confidence = meanConf,
                    clapIntervalsMs = gaps,
                    detectionLatencyMs = latency,
                    triggerType = TriggerType.SNAP
                )
            }
            acceptedSnaps.clear()
        }
        return null
    }

    private fun goertzel(samples: DoubleArray, length: Int, coeff: Double): Double {
        var s1 = 0.0
        var s2 = 0.0
        for (i in 0 until length) {
            val s0 = samples[i] + coeff * s1 - s2
            s2 = s1
            s1 = s0
        }
        return sqrt(max(0.0, s1 * s1 + s2 * s2 - coeff * s1 * s2)) / length
    }

    private fun buildCoeffs(freqs: DoubleArray, sampleRate: Int): DoubleArray {
        return DoubleArray(freqs.size) { i ->
            2.0 * cos(2.0 * PI * freqs[i] / sampleRate.toDouble())
        }
    }
}
