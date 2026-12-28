package com.savdevtech.universalphonefinder.service

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.savdevtech.universalphonefinder.FinderApplication
import com.savdevtech.universalphonefinder.alert.AlertSettings
import com.savdevtech.universalphonefinder.data.ActivityEventKind
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import java.time.Instant

/**
 * Firebase Cloud Messaging service (Product Plan Section 6, 10 & 11):
 * - Rotates and syncs refreshed FCM push tokens to PATCH /v1/devices/{id}.
 * - Validates incoming UPF_FIND_COMMAND high-priority data payloads (target device ID + expiry),
 *   starts AlertEngine with requested actions, and sends an authenticated ack to
 *   POST /v1/find-commands/{id}/ack.
 */
class FinderFirebaseMessagingService : FirebaseMessagingService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val app = applicationContext as? FinderApplication ?: return
        app.preferencesRepository.fcmPushToken = token

        val session = app.preferencesRepository.getCompanionSession()
        if (session.isSignedIn && session.isDeviceRegistered) {
            serviceScope.launch {
                app.companionApiClient.updateDevicePushToken(
                    baseUrl = session.apiBaseUrl,
                    token = session.accessToken,
                    deviceId = session.registeredDeviceId,
                    pushTokenRef = token
                )
            }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        if (data["type"] != "UPF_FIND_COMMAND") return

        val app = applicationContext as? FinderApplication ?: return
        val session = app.preferencesRepository.getCompanionSession()
        val commandId = data["command_id"] ?: return
        val targetDeviceId = data["target_device_id"] ?: return
        val expiresAtRaw = data["expires_at"]

        // Strictly verify this device is the intended registered target
        if (!session.isDeviceRegistered || session.registeredDeviceId != targetDeviceId) {
            return
        }

        // Reject expired push commands if delayed in transit
        if (!expiresAtRaw.isNullOrBlank()) {
            val expired = runCatching { Instant.parse(expiresAtRaw).isBefore(Instant.now()) }
                .getOrDefault(false)
            if (expired) return
        }

        val actions = parseRequestedActions(data["requested_actions"])
        val localAlertPrefs = app.preferencesRepository.getAlertSettings()
        val effectiveSettings = AlertSettings(
            soundEnabled = actions.contains("ring"),
            vibrationEnabled = actions.contains("vibrate"),
            torchEnabled = actions.contains("torch") && localAlertPrefs.torchEnabled,
            boostAlarmVolume = localAlertPrefs.boostAlarmVolume,
            autoStopSeconds = localAlertPrefs.autoStopSeconds
        )

        app.alertEngine.startAlert(
            settings = effectiveSettings,
            sourceLabel = "Remote Find command (FCM)"
        )

        app.testMetricsStore.recordEvent(
            kind = ActivityEventKind.REMOTE_COMMAND_RECEIVED,
            detail = "FCM command ${commandId.take(8)} (${actions.joinToString(", ")})"
        )

        if (session.isSignedIn && session.deviceSecret.isNotBlank()) {
            serviceScope.launch {
                app.companionApiClient.acknowledgeFindCommand(
                    baseUrl = session.apiBaseUrl,
                    token = session.accessToken,
                    commandId = commandId,
                    targetDeviceId = targetDeviceId,
                    deviceSecret = session.deviceSecret
                )
            }
        }
    }

    private fun parseRequestedActions(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return listOf("ring", "vibrate")
        return runCatching {
            val arr = JSONArray(raw)
            List(arr.length()) { idx -> arr.getString(idx) }.ifEmpty { listOf("ring", "vibrate") }
        }.getOrElse { listOf("ring", "vibrate") }
    }
}
