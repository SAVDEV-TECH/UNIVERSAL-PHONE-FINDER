package com.savdevtech.universalphonefinder.data

import android.content.Context
import android.content.SharedPreferences
import com.savdevtech.universalphonefinder.alert.AlertSettings
import com.savdevtech.universalphonefinder.dsp.ClapDetectorConfig
import com.savdevtech.universalphonefinder.dsp.ClapPattern
import com.savdevtech.universalphonefinder.dsp.SensitivityLevel

enum class AppThemeMode(val label: String) {
    SYSTEM("System"),
    LIGHT("Light"),
    DARK("Dark")
}

data class CompanionSession(
    val apiBaseUrl: String = "https://phone-finder-291252022039.europe-west2.run.app",
    val accountEmail: String = "",
    val accessToken: String = "",
    val refreshToken: String = "",
    val registeredDeviceId: String = "",
    val registeredDeviceName: String = "",
    val deviceSecret: String = ""
) {
    val isSignedIn: Boolean get() = accessToken.isNotBlank()
    val isDeviceRegistered: Boolean get() = registeredDeviceId.isNotBlank()
}

class PreferencesRepository(context: Context) {
    private val prefs: SharedPreferences =
        context.getSharedPreferences("upf_local_prefs", Context.MODE_PRIVATE)

    var onboardingCompleted: Boolean
        get() = prefs.getBoolean(KEY_ONBOARDING_DONE, false)
        set(value) = prefs.edit().putBoolean(KEY_ONBOARDING_DONE, value).apply()

    var batteryGuidanceReviewed: Boolean
        get() = prefs.getBoolean(KEY_BATTERY_REVIEWED, false)
        set(value) = prefs.edit().putBoolean(KEY_BATTERY_REVIEWED, value).apply()

    var themeMode: AppThemeMode
        get() {
            val saved = prefs.getString(KEY_THEME_MODE, AppThemeMode.SYSTEM.name)
            return AppThemeMode.entries.firstOrNull { it.name == saved } ?: AppThemeMode.SYSTEM
        }
        set(value) = prefs.edit().putString(KEY_THEME_MODE, value.name).apply()

    fun getClapConfig(): ClapDetectorConfig {
        val patternName = prefs.getString(KEY_CLAP_PATTERN, ClapPattern.DOUBLE_CLAP.name)
        val sensitivityName = prefs.getString(KEY_SENSITIVITY, SensitivityLevel.MEDIUM.name)
        val pattern = ClapPattern.entries.firstOrNull { it.name == patternName } ?: ClapPattern.DOUBLE_CLAP
        val sensitivity = SensitivityLevel.entries.firstOrNull { it.name == sensitivityName } ?: SensitivityLevel.MEDIUM
        val calibratedFloor = prefs.getFloat(KEY_NOISE_FLOOR, 0.012f).toDouble()
        val cooldownMs = prefs.getLong(KEY_COOLDOWN_MS, 4_000L)
        val clapEnabled = prefs.getBoolean(KEY_CLAP_ENABLED, true)
        val whistleEnabled = prefs.getBoolean(KEY_WHISTLE_ENABLED, false)
        val snapEnabled = prefs.getBoolean(KEY_SNAP_ENABLED, false)
        return ClapDetectorConfig(
            pattern = pattern,
            sensitivity = sensitivity,
            clapEnabled = clapEnabled,
            whistleEnabled = whistleEnabled,
            snapEnabled = snapEnabled,
            calibratedNoiseFloorRms = calibratedFloor,
            cooldownAfterTriggerMs = cooldownMs
        )
    }

    fun saveClapConfig(config: ClapDetectorConfig) {
        prefs.edit()
            .putString(KEY_CLAP_PATTERN, config.pattern.name)
            .putString(KEY_SENSITIVITY, config.sensitivity.name)
            .putBoolean(KEY_CLAP_ENABLED, config.clapEnabled)
            .putBoolean(KEY_WHISTLE_ENABLED, config.whistleEnabled)
            .putBoolean(KEY_SNAP_ENABLED, config.snapEnabled)
            .putFloat(KEY_NOISE_FLOOR, config.calibratedNoiseFloorRms.toFloat())
            .putLong(KEY_COOLDOWN_MS, config.cooldownAfterTriggerMs)
            .apply()
    }

    fun getAlertSettings(): AlertSettings {
        return AlertSettings(
            soundEnabled = prefs.getBoolean(KEY_ALERT_SOUND, true),
            vibrationEnabled = prefs.getBoolean(KEY_ALERT_VIBRATE, true),
            torchEnabled = prefs.getBoolean(KEY_ALERT_TORCH, false),
            boostAlarmVolume = prefs.getBoolean(KEY_ALERT_BOOST_VOL, false),
            autoStopSeconds = prefs.getInt(KEY_ALERT_AUTO_STOP_SEC, 45)
        )
    }

    fun saveAlertSettings(settings: AlertSettings) {
        prefs.edit()
            .putBoolean(KEY_ALERT_SOUND, settings.soundEnabled)
            .putBoolean(KEY_ALERT_VIBRATE, settings.vibrationEnabled)
            .putBoolean(KEY_ALERT_TORCH, settings.torchEnabled)
            .putBoolean(KEY_ALERT_BOOST_VOL, settings.boostAlarmVolume)
            .putInt(KEY_ALERT_AUTO_STOP_SEC, settings.autoStopSeconds)
            .apply()
    }

    fun getCompanionSession(): CompanionSession {
        return CompanionSession(
            apiBaseUrl = prefs.getString(KEY_API_URL, "https://phone-finder-291252022039.europe-west2.run.app")
                ?: "https://phone-finder-291252022039.europe-west2.run.app",
            accountEmail = prefs.getString(KEY_ACCOUNT_EMAIL, "") ?: "",
            accessToken = prefs.getString(KEY_ACCESS_TOKEN, "") ?: "",
            refreshToken = prefs.getString(KEY_REFRESH_TOKEN, "") ?: "",
            registeredDeviceId = prefs.getString(KEY_DEVICE_ID, "") ?: "",
            registeredDeviceName = prefs.getString(KEY_DEVICE_NAME, "") ?: "",
            deviceSecret = prefs.getString(KEY_DEVICE_SECRET, "") ?: ""
        )
    }

    fun saveCompanionSession(session: CompanionSession) {
        prefs.edit()
            .putString(KEY_API_URL, session.apiBaseUrl)
            .putString(KEY_ACCOUNT_EMAIL, session.accountEmail)
            .putString(KEY_ACCESS_TOKEN, session.accessToken)
            .putString(KEY_REFRESH_TOKEN, session.refreshToken)
            .putString(KEY_DEVICE_ID, session.registeredDeviceId)
            .putString(KEY_DEVICE_NAME, session.registeredDeviceName)
            .putString(KEY_DEVICE_SECRET, session.deviceSecret)
            .apply()
    }

    fun clearCompanionSession() {
        val currentUrl = getCompanionSession().apiBaseUrl
        saveCompanionSession(CompanionSession(apiBaseUrl = currentUrl))
    }

    var fcmPushToken: String?
        get() = prefs.getString(KEY_FCM_TOKEN, null)
        set(value) = prefs.edit().putString(KEY_FCM_TOKEN, value).apply()

    var displayName: String
        get() = prefs.getString(KEY_DISPLAY_NAME, "Lematinho") ?: "Lematinho"
        set(value) = prefs.edit().putString(KEY_DISPLAY_NAME, value.ifBlank { "Lematinho" }).apply()

    var customAvatarPath: String?
        get() = prefs.getString(KEY_CUSTOM_AVATAR_PATH, null)
        set(value) = prefs.edit().putString(KEY_CUSTOM_AVATAR_PATH, value).apply()

    var twoFactorEnabled: Boolean
        get() = prefs.getBoolean(KEY_TWO_FACTOR, false)
        set(value) = prefs.edit().putBoolean(KEY_TWO_FACTOR, value).apply()

    var locationSharingConsent: Boolean
        get() = prefs.getBoolean(KEY_LOC_CONSENT, false)
        set(value) = prefs.edit().putBoolean(KEY_LOC_CONSENT, value).apply()

    var lostModeEnabled: Boolean
        get() = prefs.getBoolean(KEY_LOST_MODE, false)
        set(value) = prefs.edit().putBoolean(KEY_LOST_MODE, value).apply()

    var recoveryMessage: String
        get() = prefs.getString(KEY_RECOVERY_MSG, "This phone is lost. Please help give it back.")
            ?: "This phone is lost. Please help give it back."
        set(value) = prefs.edit().putString(KEY_RECOVERY_MSG, value).apply()

    var ownerCallbackPhone: String
        get() = prefs.getString(KEY_OWNER_PHONE, "+234 800 000 0000") ?: "+234 800 000 0000"
        set(value) = prefs.edit().putString(KEY_OWNER_PHONE, value).apply()

    fun wipeAllLocalData() {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val KEY_ONBOARDING_DONE = "onboarding_done"
        private const val KEY_BATTERY_REVIEWED = "battery_reviewed"
        private const val KEY_CLAP_PATTERN = "clap_pattern"
        private const val KEY_SENSITIVITY = "clap_sensitivity"
        private const val KEY_CLAP_ENABLED = "trigger_clap_enabled"
        private const val KEY_WHISTLE_ENABLED = "trigger_whistle_enabled"
        private const val KEY_SNAP_ENABLED = "trigger_snap_enabled"
        private const val KEY_NOISE_FLOOR = "calibrated_noise_floor"
        private const val KEY_COOLDOWN_MS = "cooldown_ms"
        private const val KEY_ALERT_SOUND = "alert_sound"
        private const val KEY_ALERT_VIBRATE = "alert_vibrate"
        private const val KEY_ALERT_TORCH = "alert_torch"
        private const val KEY_ALERT_BOOST_VOL = "alert_boost_vol"
        private const val KEY_ALERT_AUTO_STOP_SEC = "alert_auto_stop_sec"
        private const val KEY_API_URL = "api_base_url"
        private const val KEY_ACCOUNT_EMAIL = "account_email"
        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_DEVICE_NAME = "device_name"
        private const val KEY_DEVICE_SECRET = "device_secret"
        private const val KEY_FCM_TOKEN = "fcm_push_token"
        private const val KEY_THEME_MODE = "app_theme_mode"
        private const val KEY_DISPLAY_NAME = "profile_display_name"
        private const val KEY_CUSTOM_AVATAR_PATH = "profile_custom_avatar_path"
        private const val KEY_TWO_FACTOR = "security_2fa_enabled"
        private const val KEY_LOC_CONSENT = "privacy_loc_consent"
        private const val KEY_LOST_MODE = "recovery_lost_mode"
        private const val KEY_RECOVERY_MSG = "recovery_msg"
        private const val KEY_OWNER_PHONE = "recovery_owner_phone"
    }
}
