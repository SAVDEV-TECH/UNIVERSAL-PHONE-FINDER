package com.savdevtech.universalphonefinder.service

import android.Manifest
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.savdevtech.universalphonefinder.FinderApplication
import com.savdevtech.universalphonefinder.MainActivity
import com.savdevtech.universalphonefinder.R
import com.savdevtech.universalphonefinder.data.ActivityEventKind
import com.savdevtech.universalphonefinder.dsp.AdaptiveNoiseFloor
import com.savdevtech.universalphonefinder.dsp.CalibrationResult
import com.savdevtech.universalphonefinder.dsp.ClapPatternDetector
import com.savdevtech.universalphonefinder.dsp.DetectorEvent
import com.savdevtech.universalphonefinder.dsp.SignalFeatureExtractor
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class ListeningMode {
    IDLE,
    FIND_MODE,
    TEST_MODE,
    CALIBRATING
}

data class ListeningRuntimeState(
    val mode: ListeningMode = ListeningMode.IDLE,
    val liveRms: Double = 0.0,
    val noiseFloorRms: Double = 0.012,
    val activeClapCount: Int = 0,
    val requiredClaps: Int = 2,
    val inCooldown: Boolean = false,
    val lastStatusMessage: String = "Tracker Mode is off",
    val calibrationProgress: Float = 0f,
    val lastCalibrationResult: CalibrationResult? = null,
    val sessionStartedAtMs: Long = 0L,
    val errorMessage: String? = null
)

/**
 * Compliant Android foreground service for user-initiated local clap detection
 * (Product Plan Section 5 & 7).
 *
 * Guarantees:
 * - Starts ONLY when explicitly requested by the user.
 * - Shows an explicit persistent notification with a one-tap Stop action.
 * - Analyzes short 20ms frames in memory and discards raw PCM immediately (zero audio retention).
 */
class FindModeService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var captureJob: Job? = null
    private var sessionStartElapsedMs: Long = 0L

    private val app: FinderApplication
        get() = application as FinderApplication

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START_FIND_MODE -> startListening(ListeningMode.FIND_MODE)
            ACTION_START_TEST_MODE -> startListening(ListeningMode.TEST_MODE)
            ACTION_START_CALIBRATION -> startListening(ListeningMode.CALIBRATING)
            ACTION_STOP_ALERT -> {
                app.alertEngine.stopAlert()
                updateNotificationIfListening()
                if (_state.value.mode == ListeningMode.IDLE) {
                    stopSelf()
                }
            }
            ACTION_STOP_LISTENING -> {
                stopListeningAndService()
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        stopCaptureLoop()
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun hasMicrophonePermission(): Boolean {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun startListening(mode: ListeningMode) {
        if (!hasMicrophonePermission()) {
            _state.value = _state.value.copy(
                mode = ListeningMode.IDLE,
                errorMessage = "Microphone permission is required before starting Tracker Mode."
            )
            stopSelf()
            return
        }

        val config = app.preferencesRepository.getClapConfig()
        val notification = buildNotification(
            mode = mode,
            alertActive = app.alertEngine.state.value.isActive
        )

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            _state.value = _state.value.copy(
                mode = ListeningMode.IDLE,
                errorMessage = "Unable to start foreground listening service: ${e.message}"
            )
            stopSelf()
            return
        }

        stopCaptureLoop()
        sessionStartElapsedMs = SystemClock.elapsedRealtime()

        if (mode == ListeningMode.FIND_MODE) {
            app.testMetricsStore.recordEvent(
                kind = ActivityEventKind.FIND_MODE_STARTED,
                detail = "${config.pattern.label} (${config.sensitivity.label})"
            )
        }

        _state.value = _state.value.copy(
            mode = mode,
            requiredClaps = config.pattern.requiredClaps,
            noiseFloorRms = config.calibratedNoiseFloorRms,
            activeClapCount = 0,
            calibrationProgress = 0f,
            sessionStartedAtMs = System.currentTimeMillis(),
            errorMessage = null,
            lastStatusMessage = when (mode) {
                ListeningMode.FIND_MODE -> "Listening locally for ${config.pattern.label}"
                ListeningMode.TEST_MODE -> "Test mode active — clap to verify detection"
                ListeningMode.CALIBRATING -> "Measuring room ambient noise (stay quiet for 3 seconds)..."
                ListeningMode.IDLE -> "Tracker Mode is off"
            }
        )

        captureJob = serviceScope.launch {
            if (mode == ListeningMode.CALIBRATING) {
                runCalibrationLoop()
            } else {
                runDetectionLoop(mode)
            }
        }
    }

    private fun runCalibrationLoop() {
        val config = app.preferencesRepository.getClapConfig()
        val extractor = SignalFeatureExtractor(config.sampleRateHz, config.highPassCutoffHz)
        val buffer = ShortArray(config.frameSizeSamples)
        val audioRecord = createAudioRecord(config.sampleRateHz, config.frameSizeSamples)
        if (audioRecord == null) {
            _state.value = _state.value.copy(
                mode = ListeningMode.IDLE,
                errorMessage = "Could not initialize microphone for room calibration."
            )
            stopSelf()
            return
        }

        val samples = mutableListOf<Double>()
        val targetFrames = 150 // 3.0 seconds at 20 ms/frame

        try {
            audioRecord.startRecording()
            while (serviceScope.isActive && samples.size < targetFrames) {
                val read = audioRecord.read(buffer, 0, buffer.size)
                if (read > 0) {
                    val features = extractor.extract(buffer, read)
                    samples += features.rms
                    val progress = (samples.size.toFloat() / targetFrames).coerceIn(0f, 1f)
                    _state.value = _state.value.copy(
                        liveRms = features.rms,
                        calibrationProgress = progress
                    )
                }
            }
        } catch (e: Exception) {
            _state.value = _state.value.copy(
                mode = ListeningMode.IDLE,
                errorMessage = "Calibration interrupted: ${e.message}"
            )
            return
        } finally {
            releaseAudioRecord(audioRecord)
            buffer.fill(0) // Explicitly zero transient PCM buffer
        }

        val result = AdaptiveNoiseFloor.summarizeCalibration(samples)
        app.preferencesRepository.saveClapConfig(
            config.copy(calibratedNoiseFloorRms = result.averageNoiseFloorRms)
        )
        app.testMetricsStore.recordEvent(
            kind = ActivityEventKind.CALIBRATION_COMPLETED,
            detail = "${result.grade.label} (floor=${"%.4f".format(result.averageNoiseFloorRms)})"
        )

        _state.value = _state.value.copy(
            mode = ListeningMode.IDLE,
            noiseFloorRms = result.averageNoiseFloorRms,
            calibrationProgress = 1f,
            lastCalibrationResult = result,
            lastStatusMessage = "Calibrated: ${result.grade.label}"
        )
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun runDetectionLoop(mode: ListeningMode) {
        val config = app.preferencesRepository.getClapConfig()
        val detector = com.savdevtech.universalphonefinder.dsp.AcousticTriggerEngine(config)
        val frameBuffer = ShortArray(config.frameSizeSamples)
        val audioRecord = createAudioRecord(config.sampleRateHz, config.frameSizeSamples)
        if (audioRecord == null) {
            _state.value = _state.value.copy(
                mode = ListeningMode.IDLE,
                errorMessage = "Could not open microphone. Another app may be using it."
            )
            stopSelf()
            return
        }

        try {
            audioRecord.startRecording()
            var frameCounter = 0
            while (serviceScope.isActive) {
                val read = audioRecord.read(frameBuffer, 0, frameBuffer.size)
                if (read <= 0) continue

                val nowMs = SystemClock.elapsedRealtime()
                val events = detector.processFrame(frameBuffer, nowMs, read)

                for (event in events) {
                    when (event) {
                        is DetectorEvent.FrameTelemetry -> {
                            // Throttle UI state emissions to ~12 Hz to preserve battery
                            if (frameCounter % 4 == 0) {
                                _state.value = _state.value.copy(
                                    liveRms = event.rms,
                                    noiseFloorRms = event.noiseFloorRms,
                                    activeClapCount = event.activeClapCount,
                                    inCooldown = event.inCooldown
                                )
                            }
                        }
                        is DetectorEvent.ClapCandidateAccepted -> {
                            _state.value = _state.value.copy(
                                activeClapCount = event.clapIndex,
                                lastStatusMessage = "Clap ${event.clapIndex}/${event.requiredClaps} heard..."
                            )
                        }
                        is DetectorEvent.ImpulseRejected -> {
                            if (mode == ListeningMode.TEST_MODE) {
                                _state.value = _state.value.copy(
                                    lastStatusMessage = "Filtered noise (${event.reason.replace('_', ' ')})"
                                )
                            }
                        }
                        is DetectorEvent.PatternTriggered -> {
                            val confPct = (event.confidence * 100).toInt()
                            val triggerLabel = if (event.triggerType == com.savdevtech.universalphonefinder.dsp.TriggerType.CLAP) {
                                event.pattern.label
                            } else {
                                event.triggerType.label
                            }
                            app.testMetricsStore.recordEvent(
                                kind = ActivityEventKind.DETECTION_TRIGGERED,
                                detail = "$triggerLabel (${confPct}% confidence, ${event.detectionLatencyMs}ms)",
                                latencyMs = event.detectionLatencyMs,
                                confidence = event.confidence
                            )
                            _state.value = _state.value.copy(
                                activeClapCount = 0,
                                inCooldown = true,
                                lastStatusMessage = if (mode == ListeningMode.FIND_MODE) {
                                    "$triggerLabel matched! Alert triggered (${confPct}%)"
                                } else {
                                    "Test passed: $triggerLabel matched (${confPct}%, ${event.detectionLatencyMs}ms)"
                                }
                            )

                            if (mode == ListeningMode.FIND_MODE) {
                                val alertSettings = app.preferencesRepository.getAlertSettings()
                                app.alertEngine.startAlert(
                                    settings = alertSettings,
                                    sourceLabel = "$triggerLabel detected",
                                    onAutoStopped = { updateNotificationIfListening() }
                                )
                                updateNotificationIfListening()
                            }
                        }
                    }
                }
                frameCounter++
            }
        } catch (e: SecurityException) {
            _state.value = _state.value.copy(
                mode = ListeningMode.IDLE,
                errorMessage = "Microphone permission was revoked."
            )
            stopSelf()
        } finally {
            releaseAudioRecord(audioRecord)
            frameBuffer.fill(0) // Explicitly clear transient audio buffer
        }
    }

    private fun createAudioRecord(sampleRateHz: Int, frameSizeSamples: Int): AudioRecord? {
        if (!hasMicrophonePermission()) return null
        val minBufBytes = AudioRecord.getMinBufferSize(
            sampleRateHz,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBufBytes == AudioRecord.ERROR || minBufBytes == AudioRecord.ERROR_BAD_VALUE) {
            return null
        }
        val bufferSize = maxOf(minBufBytes, frameSizeSamples * 2 * 4)
        return try {
            val record = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                sampleRateHz,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize
            )
            if (record.state == AudioRecord.STATE_INITIALIZED) record else {
                record.release()
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun releaseAudioRecord(record: AudioRecord) {
        try {
            if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                record.stop()
            }
            record.release()
        } catch (_: Exception) {
            // Safe cleanup
        }
    }

    private fun stopCaptureLoop() {
        val wasFindMode = _state.value.mode == ListeningMode.FIND_MODE
        captureJob?.cancel()
        captureJob = null
        if (wasFindMode && sessionStartElapsedMs > 0L) {
            val elapsedSec = ((SystemClock.elapsedRealtime() - sessionStartElapsedMs) / 1000L).coerceAtLeast(0L)
            app.testMetricsStore.addListeningSeconds(elapsedSec)
            app.testMetricsStore.recordEvent(
                kind = ActivityEventKind.FIND_MODE_STOPPED,
                detail = "Session ended after ${elapsedSec}s"
            )
        }
        sessionStartElapsedMs = 0L
    }

    private fun stopListeningAndService() {
        stopCaptureLoop()
        app.alertEngine.stopAlert()
        _state.value = _state.value.copy(
            mode = ListeningMode.IDLE,
            liveRms = 0.0,
            activeClapCount = 0,
            inCooldown = false,
            lastStatusMessage = "Tracker Mode is off"
        )
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun updateNotificationIfListening() {
        val currentMode = _state.value.mode
        if (currentMode == ListeningMode.IDLE) return
        val nm = getSystemService(NotificationManager::class.java) ?: return
        nm.notify(
            NOTIFICATION_ID,
            buildNotification(currentMode, app.alertEngine.state.value.isActive)
        )
    }

    private fun buildNotification(mode: ListeningMode, alertActive: Boolean): Notification {
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopListeningIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, FindModeService::class.java).setAction(ACTION_STOP_LISTENING),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopAlertIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, FindModeService::class.java).setAction(ACTION_STOP_ALERT),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val channelId = if (alertActive) FinderApplication.CHANNEL_ALERT else FinderApplication.CHANNEL_FIND_MODE
        val title = when {
            alertActive -> getString(R.string.notif_alert_title)
            mode == ListeningMode.CALIBRATING -> "Calibrating room noise..."
            mode == ListeningMode.TEST_MODE -> "Clap Test Mode active"
            else -> getString(R.string.notif_listening_title)
        }
        val text = if (alertActive) {
            getString(R.string.notif_alert_text)
        } else {
            getString(R.string.notif_listening_text)
        }

        val builder = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_notification_finder)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openAppIntent)
            .setPriority(
                if (alertActive) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_LOW
            )
            .addAction(0, getString(R.string.action_stop_listening), stopListeningIntent)

        if (alertActive) {
            builder.addAction(0, getString(R.string.action_stop_alert), stopAlertIntent)
        }

        return builder.build()
    }

    companion object {
        const val NOTIFICATION_ID = 4101
        const val ACTION_START_FIND_MODE = "com.savdevtech.universalphonefinder.START_FIND_MODE"
        const val ACTION_START_TEST_MODE = "com.savdevtech.universalphonefinder.START_TEST_MODE"
        const val ACTION_START_CALIBRATION = "com.savdevtech.universalphonefinder.START_CALIBRATION"
        const val ACTION_STOP_LISTENING = "com.savdevtech.universalphonefinder.STOP_LISTENING"
        const val ACTION_STOP_ALERT = "com.savdevtech.universalphonefinder.STOP_ALERT"

        private val _state = MutableStateFlow(ListeningRuntimeState())
        val state: StateFlow<ListeningRuntimeState> = _state.asStateFlow()

        fun startFindMode(context: Context) {
            val intent = Intent(context, FindModeService::class.java).setAction(ACTION_START_FIND_MODE)
            ContextCompat.startForegroundService(context, intent)
        }

        fun startTestMode(context: Context) {
            val intent = Intent(context, FindModeService::class.java).setAction(ACTION_START_TEST_MODE)
            ContextCompat.startForegroundService(context, intent)
        }

        fun startCalibration(context: Context) {
            val intent = Intent(context, FindModeService::class.java).setAction(ACTION_START_CALIBRATION)
            ContextCompat.startForegroundService(context, intent)
        }

        fun stopListening(context: Context) {
            val intent = Intent(context, FindModeService::class.java).setAction(ACTION_STOP_LISTENING)
            context.startService(intent)
        }
    }
}
