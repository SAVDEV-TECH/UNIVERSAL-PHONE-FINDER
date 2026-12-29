package com.savdevtech.universalphonefinder.data

enum class AutomationTrigger(val label: String) {
    BATTERY_BELOW_15("Battery drops below 15%"),
    DOUBLE_CLAP_DETECTED("Double Clap detected locally"),
    LEFT_HOME_WIFI("Disconnected from Home Wi-Fi"),
    PHONE_RECONNECTED("Lost phone reconnects online"),
    CHARGER_UNPLUGGED("Charger disconnected")
}

enum class AutomationCondition(val label: String) {
    ALWAYS("Always"),
    NIGHTTIME("It is nighttime (22:00–06:00)"),
    LOST_MODE_ACTIVE("Lost Phone Mode is active"),
    AWAY_FROM_HOME("Away from Home Wi-Fi"),
    SCREEN_LOCKED("Phone screen is locked")
}

enum class AutomationAction(val label: String) {
    SEND_LAST_KNOWN_SNAPSHOT("Send Last-Known Snapshot & Notify"),
    FLASH_TORCH_GENTLE_CHIME("Flashlight Blink + Gentle Chime"),
    TRIGGER_LOUD_ALARM("Trigger Loud Repeating Alarm"),
    NOTIFY_TRUSTED_PEOPLE("Alert Trusted People"),
    ENABLE_FIND_MODE("Auto-Enable Local Find Mode")
}

data class AutomationRule(
    val id: String,
    val name: String,
    val whenTrigger: AutomationTrigger,
    val andCondition: AutomationCondition,
    val thenAction: AutomationAction,
    val enabled: Boolean = true,
    val lastTriggeredLabel: String = "Never"
)

data class TrustedPerson(
    val id: String,
    val name: String,
    val relationship: String,
    val contact: String,
    val canRingPhone: Boolean = true,
    val canSeeLastKnownOnEmergency: Boolean = false,
    val receiveLostModeAlerts: Boolean = true,
    val approved: Boolean = true
)

enum class NotificationCategory(val label: String) {
    ALL("All"),
    ALERTS("Alerts"),
    PAIRING("Pairing"),
    SECURITY("Security"),
    SYSTEM("System")
}

data class AppNotification(
    val id: String,
    val category: NotificationCategory,
    val title: String,
    val body: String,
    val timestampLabel: String,
    val isToday: Boolean = true,
    val unread: Boolean = true
)

data class ActiveSession(
    val id: String,
    val deviceName: String,
    val platform: String,
    val locationHint: String,
    val lastActive: String,
    val isCurrent: Boolean = false
)

data class SecurityCentreState(
    val twoFactorEnabled: Boolean = false,
    val twoFactorCodeVerified: Boolean = false,
    val deviceApprovalNotifications: Boolean = true,
    val suspiciousLoginAlerts: Boolean = true,
    val locationSharingConsent: Boolean = false,
    val activeSessions: List<ActiveSession> = listOf(
        ActiveSession("sess-this", "This Android Phone", "Android", "Lagos, NG", "Active now", isCurrent = true),
        ActiveSession("sess-web", "Chrome Web Companion", "Web", "Lagos, NG", "4m ago", isCurrent = false),
        ActiveSession("sess-infinix", "Infinix Hot 40", "Android", "Lagos, NG", "18m ago", isCurrent = false)
    )
)

data class LostModeConfig(
    val enabled: Boolean = false,
    val recoveryMessage: String = "This phone is lost. Please help give it back.",
    val ownerCallbackPhone: String = "+234 800 000 0000",
    val notifyOnReconnect: Boolean = true,
    val lastKnownLocationHint: String = "Opt-in location sharing off"
)

data class TrustedZone(
    val id: String,
    val name: String,
    val radiusMeters: Int,
    val notifyOnEnter: Boolean,
    val notifyOnLeave: Boolean,
    val statusLabel: String
)

data class AlarmProfile(
    val id: String,
    val name: String,
    val volumePercent: Int,
    val durationSeconds: Int,
    val soundName: String,
    val vibration: Boolean,
    val flashlight: Boolean,
    val repeating: Boolean,
    val loudAlarm: Boolean
)

data class DeviceHealthSnapshot(
    val manufacturer: String,
    val model: String,
    val androidVersion: String,
    val sdkInt: Int,
    val batteryPercent: Int,
    val isCharging: Boolean,
    val batteryTempC: Float,
    val networkLabel: String,
    val isOnline: Boolean,
    val availableRamMb: Long,
    val totalRamMb: Long,
    val healthScorePercent: Int
)
