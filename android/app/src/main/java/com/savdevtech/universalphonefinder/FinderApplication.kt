package com.savdevtech.universalphonefinder

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.savdevtech.universalphonefinder.alert.AlertEngine
import com.savdevtech.universalphonefinder.data.CompanionApiClient
import com.savdevtech.universalphonefinder.data.PreferencesRepository
import com.savdevtech.universalphonefinder.data.TestMetricsStore
import com.savdevtech.universalphonefinder.security.AntiTheftGuard

class FinderApplication : Application() {

    lateinit var preferencesRepository: PreferencesRepository
        private set
    lateinit var testMetricsStore: TestMetricsStore
        private set
    lateinit var alertEngine: AlertEngine
        private set
    lateinit var companionApiClient: CompanionApiClient
        private set
    lateinit var antiTheftGuard: AntiTheftGuard
        private set

    override fun onCreate() {
        super.onCreate()
        preferencesRepository = PreferencesRepository(this)
        testMetricsStore = TestMetricsStore(this)
        alertEngine = AlertEngine(this)
        companionApiClient = CompanionApiClient()
        antiTheftGuard = AntiTheftGuard(this) { reason ->
            val current = preferencesRepository.getAlertSettings()
            alertEngine.startAlert(
                settings = current.copy(
                    soundEnabled = true,
                    vibrationEnabled = true,
                    torchEnabled = alertEngine.hasFlashHardware(),
                    boostAlarmVolume = true,
                    autoStopSeconds = 120
                ),
                sourceLabel = "Anti-Theft Siren: $reason"
            )
        }
        createNotificationChannels()
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(NotificationManager::class.java) ?: return

        val listeningChannel = NotificationChannel(
            CHANNEL_FIND_MODE,
            getString(R.string.channel_find_mode_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.channel_find_mode_desc)
            setShowBadge(false)
        }

        val alertChannel = NotificationChannel(
            CHANNEL_ALERT,
            getString(R.string.channel_alert_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = getString(R.string.channel_alert_desc)
            enableVibration(true)
        }

        nm.createNotificationChannel(listeningChannel)
        nm.createNotificationChannel(alertChannel)
    }

    companion object {
        const val CHANNEL_FIND_MODE = "upf_find_mode_listening"
        const val CHANNEL_ALERT = "upf_alert_active"
    }
}
