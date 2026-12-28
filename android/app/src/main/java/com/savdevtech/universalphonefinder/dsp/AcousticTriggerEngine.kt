package com.savdevtech.universalphonefinder.dsp

/**
 * Coordinates all enabled local on-device acoustic triggers (Clap, Whistle, Finger Snap)
 * with a unified cooldown so no two detectors double-fire on the same sound event.
 */
class AcousticTriggerEngine(
    initialConfig: ClapDetectorConfig = ClapDetectorConfig()
) {
    private var config = initialConfig
    private val clapDetector = ClapPatternDetector(initialConfig)
    private val whistleDetector = WhistleDetector(initialConfig)
    private val snapDetector = SnapPatternDetector(initialConfig)

    fun updateConfig(newConfig: ClapDetectorConfig) {
        config = newConfig
        clapDetector.updateConfig(newConfig)
        whistleDetector.updateConfig(newConfig)
        snapDetector.updateConfig(newConfig)
    }

    fun resetState() {
        clapDetector.resetState()
        whistleDetector.resetState()
        snapDetector.resetState()
    }

    fun processFrame(
        pcm16Frame: ShortArray,
        timestampMs: Long,
        length: Int = pcm16Frame.size
    ): List<DetectorEvent> {
        val events = mutableListOf<DetectorEvent>()
        var firedTrigger: DetectorEvent.PatternTriggered? = null

        // Always run clap detector when enabled (or to emit live frame telemetry)
        if (config.clapEnabled) {
            val clapEvents = clapDetector.processFrame(pcm16Frame, timestampMs, length)
            events += clapEvents
            firedTrigger = clapEvents.filterIsInstance<DetectorEvent.PatternTriggered>().firstOrNull()
        } else {
            // Still compute live telemetry from clapDetector's extractor without triggering
            val clapEvents = clapDetector.processFrame(pcm16Frame, timestampMs, length)
            events += clapEvents.filterIsInstance<DetectorEvent.FrameTelemetry>()
        }

        if (firedTrigger != null) {
            val until = timestampMs + config.cooldownAfterTriggerMs
            whistleDetector.applyExternalCooldown(until)
            snapDetector.applyExternalCooldown(until)
            return events
        }

        if (config.whistleEnabled) {
            val whistle = whistleDetector.processFrame(pcm16Frame, timestampMs, length)
            if (whistle != null) {
                events += whistle
                val until = timestampMs + config.cooldownAfterTriggerMs
                snapDetector.applyExternalCooldown(until)
                clapDetector.resetState()
                return events
            }
        }

        if (config.snapEnabled) {
            val snap = snapDetector.processFrame(pcm16Frame, timestampMs, length)
            if (snap != null) {
                events += snap
                val until = timestampMs + config.cooldownAfterTriggerMs
                whistleDetector.applyExternalCooldown(until)
                clapDetector.resetState()
            }
        }

        return events
    }
}
