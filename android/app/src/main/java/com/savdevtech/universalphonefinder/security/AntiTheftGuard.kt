package com.savdevtech.universalphonefinder.security

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.BatteryManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.sqrt

data class AntiTheftState(
    val armed: Boolean = false,
    val countdownSeconds: Int = 0,
    val triggeredReason: String? = null,
    val monitoringMotion: Boolean = false,
    val monitoringCharger: Boolean = false
) {
    val isActiveOrArming: Boolean get() = armed || countdownSeconds > 0 || triggeredReason != null
}

/**
 * Real hardware Don't-Touch & Charger-Unplug Anti-Theft Guard (v7.1).
 * Uses Android SensorManager (TYPE_ACCELEROMETER) and ACTION_POWER_DISCONNECTED broadcast.
 */
class AntiTheftGuard(
    private val context: Context,
    private val onTriggered: (reason: String) -> Unit
) : SensorEventListener {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    private val accelerometer: Sensor? = sensorManager?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

    private val _state = MutableStateFlow(AntiTheftState())
    val state: StateFlow<AntiTheftState> = _state.asStateFlow()

    private var countdownJob: Job? = null
    private var chargerReceiverRegistered = false
    private var consecutiveMotionHits = 0
    private var armedSinceMs = 0L

    private val chargerReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_POWER_DISCONNECTED && _state.value.armed) {
                triggerAlarm("Charger unplugged while Don't-Touch Guard was armed!")
            }
        }
    }

    fun arm(countdownSec: Int = 3) {
        disarm()
        countdownJob = scope.launch {
            for (sec in countdownSec downTo 1) {
                _state.value = AntiTheftState(
                    armed = false,
                    countdownSeconds = sec,
                    triggeredReason = null
                )
                delay(1_000L)
            }
            activateSensors()
        }
    }

    fun disarm() {
        countdownJob?.cancel()
        countdownJob = null
        unregisterSensors()
        consecutiveMotionHits = 0
        _state.value = AntiTheftState()
    }

    private fun activateSensors() {
        var motionActive = false
        if (sensorManager != null && accelerometer != null) {
            motionActive = sensorManager.registerListener(
                this,
                accelerometer,
                SensorManager.SENSOR_DELAY_UI
            )
        }

        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val plugged = batteryIntent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        val wasCharging = plugged != 0

        if (!chargerReceiverRegistered) {
            try {
                context.registerReceiver(chargerReceiver, IntentFilter(Intent.ACTION_POWER_DISCONNECTED))
                chargerReceiverRegistered = true
            } catch (_: Exception) {
                chargerReceiverRegistered = false
            }
        }

        consecutiveMotionHits = 0
        armedSinceMs = System.currentTimeMillis()
        _state.value = AntiTheftState(
            armed = true,
            countdownSeconds = 0,
            triggeredReason = null,
            monitoringMotion = motionActive,
            monitoringCharger = chargerReceiverRegistered || wasCharging
        )
    }

    private fun unregisterSensors() {
        try {
            sensorManager?.unregisterListener(this)
        } catch (_: Exception) {
        }
        if (chargerReceiverRegistered) {
            try {
                context.unregisterReceiver(chargerReceiver)
            } catch (_: Exception) {
            }
            chargerReceiverRegistered = false
        }
    }

    private fun triggerAlarm(reason: String) {
        if (_state.value.triggeredReason != null) return
        unregisterSensors()
        _state.value = _state.value.copy(
            armed = false,
            countdownSeconds = 0,
            triggeredReason = reason,
            monitoringMotion = false,
            monitoringCharger = false
        )
        onTriggered(reason)
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (event == null || !_state.value.armed) return
        // Give 400ms settle window immediately after arming
        if (System.currentTimeMillis() - armedSinceMs < 400L) return
        val delta = computeMotionDelta(event.values[0], event.values[1], event.values[2])
        if (delta >= MOTION_THRESHOLD_MS2) {
            consecutiveMotionHits += 1
            if (consecutiveMotionHits >= REQUIRED_CONSECUTIVE_HITS) {
                triggerAlarm("Phone movement detected while Don't-Touch Guard was armed!")
            }
        } else if (consecutiveMotionHits > 0) {
            consecutiveMotionHits -= 1
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
        // Not needed
    }

    companion object {
        const val GRAVITY_MS2 = 9.81f
        const val MOTION_THRESHOLD_MS2 = 2.6f
        const val REQUIRED_CONSECUTIVE_HITS = 2

        /** Pure delta from standard gravity magnitude so tests can verify sensitivity deterministically. */
        fun computeMotionDelta(ax: Float, ay: Float, az: Float): Float {
            val magnitude = sqrt((ax * ax + ay * ay + az * az).toDouble()).toFloat()
            return abs(magnitude - GRAVITY_MS2)
        }
    }
}
