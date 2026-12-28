package com.savdevtech.universalphonefinder.dsp

import kotlin.math.max
import kotlin.math.min

sealed interface DetectorEvent {
    data class FrameTelemetry(
        val rms: Double,
        val noiseFloorRms: Double,
        val activeClapCount: Int,
        val inCooldown: Boolean
    ) : DetectorEvent

    data class ClapCandidateAccepted(
        val timestampMs: Long,
        val clapIndex: Int,
        val requiredClaps: Int,
        val impulseConfidence: Double
    ) : DetectorEvent

    data class ImpulseRejected(
        val timestampMs: Long,
        val reason: String
    ) : DetectorEvent

    data class PatternTriggered(
        val timestampMs: Long,
        val pattern: ClapPattern,
        val confidence: Double,
        val clapIntervalsMs: List<Long>,
        val detectionLatencyMs: Long,
        val triggerType: TriggerType = TriggerType.CLAP
    ) : DetectorEvent
}

private data class AcceptedClap(
    val onsetMs: Long,
    val endMs: Long,
    val peakRms: Double,
    val confidence: Double
)

/**
 * Deterministic multi-clap pattern detector (Product Plan Section 7).
 *
 * False-positive controls implemented:
 * - High-pass filtering + 4-band broadband spread rejects fan rumble, pure tones, and whistles.
 * - Impulse duration cap rejects sustained speech, music, and television audio.
 * - Adaptive ambient noise floor tracks room conditions without leaking clap energy.
 * - Multi-clap sequence timing validates min/max gap and spacing consistency.
 * - Confidence threshold + post-trigger cooldown prevent echo/ring re-triggers.
 */
class ClapPatternDetector(
    initialConfig: ClapDetectorConfig = ClapDetectorConfig()
) {
    private var config: ClapDetectorConfig = initialConfig
    private var extractor = SignalFeatureExtractor(
        sampleRateHz = initialConfig.sampleRateHz,
        highPassCutoffHz = initialConfig.highPassCutoffHz
    )
    private val noiseFloor = AdaptiveNoiseFloor(initialConfig.calibratedNoiseFloorRms)

    private var inImpulse = false
    private var impulseStartMs = 0L
    private var impulsePeakRms = 0.0
    private var impulseMaxFlux = 0.0
    private var impulseMaxBands = 0
    private var impulseMaxSpread = 0.0
    private var impulseBestZcr = 0.0
    private var impulsePeakCrest = 0.0
    private var impulseSnrPeak = 0.0
    private var impulseDisqualified = false
    private var quietFramesAfterPeak = 0

    private var prevFrameRms = 0.0
    private var cooldownUntilMs = 0L
    private val acceptedClaps = ArrayDeque<AcceptedClap>()

    fun updateConfig(newConfig: ClapDetectorConfig) {
        val rebuildExtractor =
            newConfig.sampleRateHz != config.sampleRateHz ||
                newConfig.highPassCutoffHz != config.highPassCutoffHz
        config = newConfig
        if (rebuildExtractor) {
            extractor = SignalFeatureExtractor(newConfig.sampleRateHz, newConfig.highPassCutoffHz)
        }
        noiseFloor.setBaseline(newConfig.calibratedNoiseFloorRms)
        resetState()
    }

    fun currentNoiseFloorRms(): Double = noiseFloor.currentFloorRms

    fun resetState() {
        extractor.reset()
        inImpulse = false
        impulseDisqualified = false
        quietFramesAfterPeak = 0
        prevFrameRms = 0.0
        cooldownUntilMs = 0L
        acceptedClaps.clear()
    }

    fun processFrame(
        pcm16Frame: ShortArray,
        timestampMs: Long,
        length: Int = pcm16Frame.size
    ): List<DetectorEvent> {
        val events = mutableListOf<DetectorEvent>()
        val features = extractor.extract(pcm16Frame, length)
        val floor = noiseFloor.currentFloorRms
        val triggerThreshold = max(
            config.sensitivity.minAbsoluteRms,
            floor * config.sensitivity.snrMultiplier
        )
        val sustainThreshold = triggerThreshold * 0.42
        val inCooldown = timestampMs < cooldownUntilMs

        // Expire stale claps whose spacing window has elapsed
        while (acceptedClaps.isNotEmpty() &&
            (timestampMs - acceptedClaps.last().onsetMs) > config.maxGapBetweenClapsMs
        ) {
            acceptedClaps.clear()
        }

        if (inCooldown) {
            inImpulse = false
            impulseDisqualified = false
            acceptedClaps.clear()
            prevFrameRms = features.rms
            events += DetectorEvent.FrameTelemetry(features.rms, floor, 0, true)
            return events
        }

        val isSharpOnset = features.rms >= triggerThreshold &&
            (features.rms >= prevFrameRms * 1.45 || features.spectralFlux >= triggerThreshold * 0.35)

        if (!inImpulse) {
            if (isSharpOnset) {
                inImpulse = true
                impulseStartMs = timestampMs
                impulsePeakRms = features.rms
                impulseMaxFlux = features.spectralFlux
                impulseMaxBands = features.activeBroadbandBands
                impulseMaxSpread = features.bandSpreadRatio
                impulseBestZcr = features.zeroCrossingRate
                impulsePeakCrest = features.crestFactor
                impulseSnrPeak = features.rms / max(floor, 0.004)
                impulseDisqualified = false
                quietFramesAfterPeak = 0
            } else {
                // Only update noise floor when clearly outside any impulse
                noiseFloor.update(features.rms, isCandidateImpulse = features.rms > sustainThreshold)
            }
        } else {
            val elapsedMs = timestampMs - impulseStartMs
            if (features.rms > impulsePeakRms) {
                impulsePeakRms = features.rms
                impulseSnrPeak = features.rms / max(floor, 0.004)
            }
            if (features.spectralFlux > impulseMaxFlux) impulseMaxFlux = features.spectralFlux
            if (features.activeBroadbandBands > impulseMaxBands) impulseMaxBands = features.activeBroadbandBands
            if (features.bandSpreadRatio > impulseMaxSpread) impulseMaxSpread = features.bandSpreadRatio
            if (features.crestFactor > impulsePeakCrest) impulsePeakCrest = features.crestFactor
            if (features.zeroCrossingRate in 0.08..0.75) impulseBestZcr = features.zeroCrossingRate

            if (features.rms < sustainThreshold) {
                quietFramesAfterPeak++
            } else {
                quietFramesAfterPeak = 0
            }

            // Sustained sound (speech, TV, music, continuous alarm) exceeds max impulse duration
            if (elapsedMs > config.maxImpulseDurationMs && quietFramesAfterPeak == 0) {
                if (!impulseDisqualified) {
                    impulseDisqualified = true
                    events += DetectorEvent.ImpulseRejected(timestampMs, "sustained_audio_exceeded_duration")
                }
            }

            // Impulse finished once energy drops below sustain threshold for 1 frame (20ms)
            if (quietFramesAfterPeak >= 1) {
                val durationMs = max(config.frameDurationMs, elapsedMs)
                if (!impulseDisqualified) {
                    evaluateCandidateImpulse(
                        onsetMs = impulseStartMs,
                        endMs = timestampMs,
                        durationMs = durationMs,
                        events = events
                    )
                }
                inImpulse = false
                impulseDisqualified = false
                quietFramesAfterPeak = 0
            }
        }

        prevFrameRms = features.rms
        events += DetectorEvent.FrameTelemetry(
            rms = features.rms,
            noiseFloorRms = noiseFloor.currentFloorRms,
            activeClapCount = acceptedClaps.size,
            inCooldown = timestampMs < cooldownUntilMs
        )
        return events
    }

    private fun evaluateCandidateImpulse(
        onsetMs: Long,
        endMs: Long,
        durationMs: Long,
        events: MutableList<DetectorEvent>
    ) {
        if (durationMs < config.minImpulseDurationMs || durationMs > config.maxImpulseDurationMs) {
            events += DetectorEvent.ImpulseRejected(endMs, "invalid_duration_${durationMs}ms")
            return
        }

        // Reject narrowband tones/whistles (spread < 0.20 or fewer than 2 active high-freq bands)
        if (impulseMaxBands < 2 || impulseMaxSpread < 0.20) {
            events += DetectorEvent.ImpulseRejected(endMs, "narrowband_non_clap")
            return
        }

        // Reject ultra-low-frequency rumble or pure high-frequency hiss
        if (impulseBestZcr < 0.07 || impulseBestZcr > 0.78) {
            events += DetectorEvent.ImpulseRejected(endMs, "zcr_out_of_range")
            return
        }

        // Reject echoes/bounces that arrive too closely after the prior clap
        val lastClap = acceptedClaps.lastOrNull()
        if (lastClap != null) {
            val gapMs = onsetMs - lastClap.onsetMs
            if (gapMs < config.minGapBetweenClapsMs) {
                events += DetectorEvent.ImpulseRejected(endMs, "echo_or_too_close_${gapMs}ms")
                return
            }
            if (gapMs > config.maxGapBetweenClapsMs) {
                acceptedClaps.clear()
            }
        }

        // Compute deterministic per-impulse confidence (0.0 .. 1.0)
        val snrScore = min(1.0, (impulseSnrPeak / (config.sensitivity.snrMultiplier * 1.6)))
        val spreadScore = min(1.0, impulseMaxSpread / 0.55)
        val bandScore = min(1.0, impulseMaxBands / 3.0)
        val durationScore = if (durationMs <= 100L) 1.0 else max(0.4, 1.0 - (durationMs - 100L) / 120.0)
        val impulseConfidence = (0.40 * snrScore + 0.25 * spreadScore + 0.20 * bandScore + 0.15 * durationScore)
            .coerceIn(0.0, 1.0)

        if (impulseConfidence < config.sensitivity.minConfidence * 0.85) {
            events += DetectorEvent.ImpulseRejected(endMs, "low_impulse_confidence")
            return
        }

        acceptedClaps.addLast(
            AcceptedClap(
                onsetMs = onsetMs,
                endMs = endMs,
                peakRms = impulsePeakRms,
                confidence = impulseConfidence
            )
        )

        events += DetectorEvent.ClapCandidateAccepted(
            timestampMs = endMs,
            clapIndex = acceptedClaps.size,
            requiredClaps = config.pattern.requiredClaps,
            impulseConfidence = impulseConfidence
        )

        if (acceptedClaps.size >= config.pattern.requiredClaps) {
            validateAndTriggerSequence(endMs, events)
        }
    }

    private fun validateAndTriggerSequence(nowMs: Long, events: MutableList<DetectorEvent>) {
        val sequence = acceptedClaps.toList()
        val gaps = mutableListOf<Long>()
        for (i in 1 until sequence.size) {
            gaps += (sequence[i].onsetMs - sequence[i - 1].onsetMs)
        }

        // For 3+ claps, reject erratic spacing that doesn't resemble a deliberate pattern
        if (gaps.size >= 2) {
            val minGap = gaps.min().coerceAtLeast(1L)
            val maxGap = gaps.max()
            if (maxGap.toDouble() / minGap.toDouble() > config.maxTimingRatioForTriple) {
                events += DetectorEvent.ImpulseRejected(nowMs, "inconsistent_triple_clap_spacing")
                // Keep the latest clap in case user is starting a fresh clean sequence
                val latest = acceptedClaps.last()
                acceptedClaps.clear()
                acceptedClaps.addLast(latest)
                return
            }
        }

        val meanConfidence = sequence.map { it.confidence }.average()
        if (meanConfidence < config.sensitivity.minConfidence) {
            events += DetectorEvent.ImpulseRejected(nowMs, "sequence_confidence_below_threshold")
            acceptedClaps.clear()
            return
        }

        val latencyMs = max(0L, nowMs - sequence.last().onsetMs)
        cooldownUntilMs = nowMs + config.cooldownAfterTriggerMs
        acceptedClaps.clear()

        events += DetectorEvent.PatternTriggered(
            timestampMs = nowMs,
            pattern = config.pattern,
            confidence = meanConfidence,
            clapIntervalsMs = gaps,
            detectionLatencyMs = latencyMs
        )
    }
}
