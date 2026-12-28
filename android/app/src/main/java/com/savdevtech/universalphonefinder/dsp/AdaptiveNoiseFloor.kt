package com.savdevtech.universalphonefinder.dsp

import kotlin.math.max
import kotlin.math.min

enum class RoomNoiseGrade(val label: String, val guidance: String) {
    QUIET("Quiet room", "Ideal environment — high detection accuracy expected."),
    NORMAL("Normal ambient noise", "Good environment — adaptive threshold calibrated."),
    NOISY("Noisy environment", "Consider Triple Clap or Low sensitivity to prevent false alerts.")
}

data class CalibrationResult(
    val averageNoiseFloorRms: Double,
    val peakAmbientRms: Double,
    val sampleCount: Int,
    val grade: RoomNoiseGrade
)

/**
 * Tracks ambient room noise floor without allowing brief loud claps to corrupt the baseline.
 */
class AdaptiveNoiseFloor(
    initialFloorRms: Double = 0.012,
    private val minFloor: Double = 0.004,
    private val maxFloor: Double = 0.25
) {
    var currentFloorRms: Double = initialFloorRms.coerceIn(minFloor, maxFloor)
        private set

    fun setBaseline(rms: Double) {
        currentFloorRms = rms.coerceIn(minFloor, maxFloor)
    }

    /**
     * Updates the adaptive noise floor with a non-impulse background frame.
     * Downward adaptation is faster than upward adaptation so steady background rises adapt
     * safely while sharp bursts never artificially raise the baseline.
     */
    fun update(frameRms: Double, isCandidateImpulse: Boolean) {
        if (isCandidateImpulse) return
        val clamped = frameRms.coerceIn(minFloor, maxFloor)
        val alpha = if (clamped < currentFloorRms) 0.08 else 0.025
        currentFloorRms = ((1.0 - alpha) * currentFloorRms + alpha * clamped).coerceIn(minFloor, maxFloor)
    }

    companion object {
        fun summarizeCalibration(rmsSamples: List<Double>): CalibrationResult {
            if (rmsSamples.isEmpty()) {
                return CalibrationResult(0.012, 0.012, 0, RoomNoiseGrade.QUIET)
            }
            val sorted = rmsSamples.sorted()
            // Trim top 10% transient spikes during calibration so accidental bumps don't skew baseline
            val keepCount = max(1, (sorted.size * 0.90).toInt())
            val trimmed = sorted.take(keepCount)
            val avg = trimmed.average().coerceIn(0.004, 0.25)
            val peak = min(1.0, sorted.last())
            val grade = when {
                avg < 0.018 -> RoomNoiseGrade.QUIET
                avg < 0.045 -> RoomNoiseGrade.NORMAL
                else -> RoomNoiseGrade.NOISY
            }
            return CalibrationResult(
                averageNoiseFloorRms = avg,
                peakAmbientRms = peak,
                sampleCount = rmsSamples.size,
                grade = grade
            )
        }
    }
}
