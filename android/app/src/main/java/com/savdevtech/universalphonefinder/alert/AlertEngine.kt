package com.savdevtech.universalphonefinder.alert

import android.content.Context
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class AlertSettings(
    val soundEnabled: Boolean = true,
    val vibrationEnabled: Boolean = true,
    val torchEnabled: Boolean = false,
    val boostAlarmVolume: Boolean = false,
    val autoStopSeconds: Int = 45
)

data class AlertRuntimeState(
    val isActive: Boolean = false,
    val sourceLabel: String = "",
    val startedAtMs: Long = 0L,
    val soundPlaying: Boolean = false,
    val vibrating: Boolean = false,
    val torchFlashing: Boolean = false,
    val capabilityNotice: String? = null
)

/**
 * Local platform Alert Engine (Product Plan Section 4, 6 & FR-05 / FR-06).
 * Plays an alarm-stream ringtone, vibrates, and optionally pulses the camera torch,
 * always checking hardware/OS capabilities and offering an immediate Stop control.
 */
class AlertEngine(private val context: Context) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(AlertRuntimeState())
    val state: StateFlow<AlertRuntimeState> = _state.asStateFlow()

    private var mediaPlayer: MediaPlayer? = null
    private var torchJob: Job? = null
    private var autoStopJob: Job? = null
    private var previousAlarmVolume: Int? = null

    fun hasFlashHardware(): Boolean {
        return context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)
    }

    fun hasVibratorHardware(): Boolean {
        val vibrator = getVibrator()
        return vibrator?.hasVibrator() == true
    }

    fun getAlarmVolumePercent(): Int {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return 100
        val max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM).coerceAtLeast(1)
        val current = am.getStreamVolume(AudioManager.STREAM_ALARM)
        return ((current * 100f) / max).toInt().coerceIn(0, 100)
    }

    fun startAlert(
        settings: AlertSettings,
        sourceLabel: String,
        onAutoStopped: (() -> Unit)? = null
    ) {
        stopAlert()

        val notices = mutableListOf<String>()
        val soundStarted = if (settings.soundEnabled) {
            startAlarmSound(settings.boostAlarmVolume, notices)
        } else {
            false
        }

        val vibrationStarted = if (settings.vibrationEnabled) {
            startVibration(notices)
        } else {
            false
        }

        val torchStarted = if (settings.torchEnabled) {
            startTorchPulse(notices)
        } else {
            false
        }

        _state.value = AlertRuntimeState(
            isActive = true,
            sourceLabel = sourceLabel,
            startedAtMs = System.currentTimeMillis(),
            soundPlaying = soundStarted,
            vibrating = vibrationStarted,
            torchFlashing = torchStarted,
            capabilityNotice = notices.takeIf { it.isNotEmpty() }?.joinToString(" • ")
        )

        val autoStopMs = settings.autoStopSeconds.coerceIn(5, 180) * 1000L
        autoStopJob = scope.launch {
            delay(autoStopMs)
            stopAlert()
            onAutoStopped?.invoke()
        }
    }

    fun stopAlert() {
        autoStopJob?.cancel()
        autoStopJob = null

        stopAlarmSound()
        stopVibration()
        stopTorchPulse()

        _state.value = AlertRuntimeState(isActive = false)
    }

    private fun startAlarmSound(boostVolume: Boolean, notices: MutableList<String>): Boolean {
        return try {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            if (am != null && boostVolume) {
                val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
                val currentVol = am.getStreamVolume(AudioManager.STREAM_ALARM)
                val targetVol = (maxVol * 0.85f).toInt().coerceAtLeast(1)
                if (currentVol < targetVol) {
                    previousAlarmVolume = currentVol
                    am.setStreamVolume(AudioManager.STREAM_ALARM, targetVol, 0)
                }
            }

            val alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

            if (alarmUri == null) {
                notices += "No system alarm tone available"
                return false
            }

            val player = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                setDataSource(context, alarmUri)
                isLooping = true
                prepare()
                start()
            }
            mediaPlayer = player
            true
        } catch (e: Exception) {
            notices += "Alarm sound restricted by OS (${e.javaClass.simpleName})"
            false
        }
    }

    private fun stopAlarmSound() {
        try {
            mediaPlayer?.let { player ->
                if (player.isPlaying) player.stop()
                player.release()
            }
        } catch (_: Exception) {
            // Safe cleanup
        } finally {
            mediaPlayer = null
        }

        previousAlarmVolume?.let { prev ->
            try {
                val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                am?.setStreamVolume(AudioManager.STREAM_ALARM, prev, 0)
            } catch (_: Exception) {
                // Ignore if DND blocks volume change
            }
            previousAlarmVolume = null
        }
    }

    private fun getVibrator(): Vibrator? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            vm?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    private fun startVibration(notices: MutableList<String>): Boolean {
        val vibrator = getVibrator()
        if (vibrator == null || !vibrator.hasVibrator()) {
            notices += "Vibration hardware unavailable"
            return false
        }
        return try {
            val timings = longArrayOf(0, 500, 250, 500, 250, 700, 400)
            val amplitudes = intArrayOf(0, 255, 0, 255, 0, 255, 0)
            val effect = if (vibrator.hasAmplitudeControl()) {
                VibrationEffect.createWaveform(timings, amplitudes, 0)
            } else {
                VibrationEffect.createWaveform(timings, 0)
            }
            vibrator.vibrate(effect)
            true
        } catch (e: Exception) {
            notices += "Vibration blocked (${e.javaClass.simpleName})"
            false
        }
    }

    private fun stopVibration() {
        try {
            getVibrator()?.cancel()
        } catch (_: Exception) {
            // Ignore
        }
    }

    private fun findBackCameraWithFlash(cameraManager: CameraManager): String? {
        return try {
            cameraManager.cameraIdList.firstOrNull { id ->
                val chars = cameraManager.getCameraCharacteristics(id)
                val hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
                val lensFacing = chars.get(CameraCharacteristics.LENS_FACING)
                hasFlash && lensFacing == CameraCharacteristics.LENS_FACING_BACK
            } ?: cameraManager.cameraIdList.firstOrNull { id ->
                cameraManager.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun startTorchPulse(notices: MutableList<String>): Boolean {
        if (!hasFlashHardware()) {
            notices += "Torch unavailable on this device"
            return false
        }
        val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
            ?: return false
        val cameraId = findBackCameraWithFlash(cameraManager)
        if (cameraId == null) {
            notices += "No flash-capable camera found"
            return false
        }

        torchJob = scope.launch(Dispatchers.Default) {
            var torchOn = false
            try {
                while (isActive) {
                    torchOn = !torchOn
                    cameraManager.setTorchMode(cameraId, torchOn)
                    delay(if (torchOn) 280L else 220L)
                }
            } catch (_: Exception) {
                // Camera may be in use by OS or another app
            } finally {
                try {
                    cameraManager.setTorchMode(cameraId, false)
                } catch (_: Exception) {
                    // Ignore
                }
            }
        }
        return true
    }

    private fun stopTorchPulse() {
        torchJob?.cancel()
        torchJob = null
        try {
            val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
            val cameraId = cameraManager?.let { findBackCameraWithFlash(it) }
            if (cameraManager != null && cameraId != null) {
                cameraManager.setTorchMode(cameraId, false)
            }
        } catch (_: Exception) {
            // Safe ignore
        }
    }
}
