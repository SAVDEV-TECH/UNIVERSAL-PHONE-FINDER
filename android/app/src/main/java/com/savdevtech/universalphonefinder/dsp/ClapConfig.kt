package com.savdevtech.universalphonefinder.dsp

enum class TriggerType(val label: String, val description: String) {
    CLAP(
        label = "Clap pattern",
        description = "Two or three deliberate hand claps (MVP default)."
    ),
    WHISTLE(
        label = "Whistle",
        description = "Sustained clear whistle (1.1–3.5 kHz) for 0.4–1.8 seconds."
    ),
    SNAP(
        label = "Finger snap",
        description = "Two or three crisp high-frequency finger snaps."
    )
}

enum class ClapPattern(val requiredClaps: Int, val label: String, val description: String) {
    DOUBLE_CLAP(
        requiredClaps = 2,
        label = "Double Clap",
        description = "Two deliberate claps separated by a short pause (recommended default)."
    ),
    TRIPLE_CLAP(
        requiredClaps = 3,
        label = "Triple Clap",
        description = "Three deliberate claps — extra protection against false triggers in busy rooms."
    )
}

enum class SensitivityLevel(
    val label: String,
    val snrMultiplier: Double,
    val minAbsoluteRms: Double,
    val minConfidence: Double
) {
    LOW(
        label = "Low (Strict)",
        snrMultiplier = 5.2,
        minAbsoluteRms = 0.085,
        minConfidence = 0.72
    ),
    MEDIUM(
        label = "Medium (Balanced)",
        snrMultiplier = 3.8,
        minAbsoluteRms = 0.055,
        minConfidence = 0.62
    ),
    HIGH(
        label = "High (Sensitive)",
        snrMultiplier = 2.8,
        minAbsoluteRms = 0.035,
        minConfidence = 0.54
    )
}

/**
 * Deterministic DSP configuration for local clap, whistle, and finger-snap detection
 * (Product Plan Sections 4 & 7).
 */
data class ClapDetectorConfig(
    val sampleRateHz: Int = 16_000,
    val frameSizeSamples: Int = 320, // 20 ms at 16 kHz
    val pattern: ClapPattern = ClapPattern.DOUBLE_CLAP,
    val sensitivity: SensitivityLevel = SensitivityLevel.MEDIUM,
    val clapEnabled: Boolean = true,
    val whistleEnabled: Boolean = false,
    val snapEnabled: Boolean = false,
    val highPassCutoffHz: Double = 450.0,
    val minImpulseDurationMs: Long = 18L,
    val maxImpulseDurationMs: Long = 160L,
    val minGapBetweenClapsMs: Long = 180L,
    val maxGapBetweenClapsMs: Long = 950L,
    val maxTimingRatioForTriple: Double = 2.6,
    val cooldownAfterTriggerMs: Long = 4_000L,
    val calibratedNoiseFloorRms: Double = 0.012
) {
    val frameDurationMs: Long
        get() = (frameSizeSamples * 1000L) / sampleRateHz
}
