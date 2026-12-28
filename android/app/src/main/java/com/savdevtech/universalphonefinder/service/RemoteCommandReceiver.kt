package com.savdevtech.universalphonefinder.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.savdevtech.universalphonefinder.FinderApplication
import com.savdevtech.universalphonefinder.alert.AlertSettings
import com.savdevtech.universalphonefinder.data.ActivityEventKind
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Handles validated remote Find commands delivered by FCM or local trusted-device bridge
 * (Product Plan Section 6 & 11).
 * Verifies local device binding, starts the AlertEngine, and posts an authenticated ack.
 */
class RemoteCommandReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_REMOTE_FIND_COMMAND) return
        val app = context.applicationContext as? FinderApplication ?: return

        val commandId = intent.getStringExtra(EXTRA_COMMAND_ID) ?: return
        val targetDeviceId = intent.getStringExtra(EXTRA_TARGET_DEVICE_ID) ?: return
        val actions = intent.getStringArrayListExtra(EXTRA_ACTIONS) ?: arrayListOf("ring", "vibrate")

        val session = app.preferencesRepository.getCompanionSession()
        if (!session.isDeviceRegistered || session.registeredDeviceId != targetDeviceId) {
            return
        }

        val baseSettings = app.preferencesRepository.getAlertSettings()
        val effectiveSettings = AlertSettings(
            soundEnabled = actions.contains("ring"),
            vibrationEnabled = actions.contains("vibrate"),
            torchEnabled = actions.contains("torch") && baseSettings.torchEnabled,
            boostAlarmVolume = baseSettings.boostAlarmVolume,
            autoStopSeconds = baseSettings.autoStopSeconds
        )

        app.alertEngine.startAlert(
            settings = effectiveSettings,
            sourceLabel = "Remote command from trusted device"
        )
        app.testMetricsStore.recordEvent(
            kind = ActivityEventKind.REMOTE_COMMAND_RECEIVED,
            detail = "Command ${commandId.take(8)} (${actions.joinToString(", ")})"
        )

        if (session.isSignedIn && session.deviceSecret.isNotBlank()) {
            val pending = goAsync()
            CoroutineScope(Dispatchers.IO).launch {
                try {
                    app.companionApiClient.acknowledgeFindCommand(
                        baseUrl = session.apiBaseUrl,
                        token = session.accessToken,
                        commandId = commandId,
                        targetDeviceId = targetDeviceId,
                        deviceSecret = session.deviceSecret
                    )
                } finally {
                    pending.finish()
                }
            }
        }
    }

    companion object {
        const val ACTION_REMOTE_FIND_COMMAND = "com.savdevtech.universalphonefinder.REMOTE_FIND_COMMAND"
        const val EXTRA_COMMAND_ID = "command_id"
        const val EXTRA_TARGET_DEVICE_ID = "target_device_id"
        const val EXTRA_ACTIONS = "requested_actions"
    }
}
