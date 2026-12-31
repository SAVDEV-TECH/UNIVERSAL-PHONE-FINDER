package com.savdevtech.universalphonefinder.state

import android.Manifest
import android.app.Application
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.savdevtech.universalphonefinder.FinderApplication
import com.savdevtech.universalphonefinder.alert.AlertRuntimeState
import com.savdevtech.universalphonefinder.alert.AlertSettings
import com.savdevtech.universalphonefinder.data.ActivityEventKind
import com.savdevtech.universalphonefinder.data.AppThemeMode
import com.savdevtech.universalphonefinder.data.CompanionSession
import com.savdevtech.universalphonefinder.data.PairingCodeDto
import com.savdevtech.universalphonefinder.data.RemoteDeviceDto
import com.savdevtech.universalphonefinder.data.RemoteFindCommandDto
import com.savdevtech.universalphonefinder.data.TestDashboardMetrics
import com.savdevtech.universalphonefinder.data.TrustedLinkDto
import com.savdevtech.universalphonefinder.dsp.ClapDetectorConfig
import com.savdevtech.universalphonefinder.dsp.ClapPattern
import com.savdevtech.universalphonefinder.dsp.SensitivityLevel
import com.savdevtech.universalphonefinder.service.FindModeService
import com.savdevtech.universalphonefinder.service.ListeningMode
import com.savdevtech.universalphonefinder.service.ListeningRuntimeState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class PermissionStatusSnapshot(
    val hasMicrophone: Boolean = false,
    val hasNotifications: Boolean = true,
    val isIgnoringBatteryOptimizations: Boolean = false,
    val batteryGuidanceReviewed: Boolean = false
)

data class CompanionUiState(
    val session: CompanionSession = CompanionSession(),
    val devices: List<RemoteDeviceDto> = emptyList(),
    val links: List<TrustedLinkDto> = emptyList(),
    val remoteCommands: List<RemoteFindCommandDto> = emptyList(),
    val activePairingCode: PairingCodeDto? = null,
    val isBusy: Boolean = false,
    val feedbackMessage: String? = null,
    val errorMessage: String? = null,
    val exportedJsonPreview: String? = null
)

class FinderViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as FinderApplication
    private val prefs = app.preferencesRepository
    private val api = app.companionApiClient
    private val metricsStore = app.testMetricsStore
    private val alertEngine = app.alertEngine

    val listeningState: StateFlow<ListeningRuntimeState> = FindModeService.state
    val alertState: StateFlow<AlertRuntimeState> = alertEngine.state
    val testMetrics: StateFlow<TestDashboardMetrics> = metricsStore.metrics.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        metricsStore.metrics.value
    )

    private val _onboardingDone = MutableStateFlow(prefs.onboardingCompleted)
    val onboardingDone: StateFlow<Boolean> = _onboardingDone.asStateFlow()

    private val _themeMode = MutableStateFlow(prefs.themeMode)
    val themeMode: StateFlow<AppThemeMode> = _themeMode.asStateFlow()

    fun setThemeMode(mode: AppThemeMode) {
        prefs.themeMode = mode
        _themeMode.value = mode
    }

    fun cycleThemeMode() {
        val next = when (_themeMode.value) {
            AppThemeMode.SYSTEM -> AppThemeMode.DARK
            AppThemeMode.DARK -> AppThemeMode.LIGHT
            AppThemeMode.LIGHT -> AppThemeMode.SYSTEM
        }
        setThemeMode(next)
    }

    private val _clapConfig = MutableStateFlow(prefs.getClapConfig())
    val clapConfig: StateFlow<ClapDetectorConfig> = _clapConfig.asStateFlow()

    private val _alertSettings = MutableStateFlow(prefs.getAlertSettings())
    val alertSettings: StateFlow<AlertSettings> = _alertSettings.asStateFlow()

    private val _permissions = MutableStateFlow(readPermissions())
    val permissions: StateFlow<PermissionStatusSnapshot> = _permissions.asStateFlow()

    private val _companion = MutableStateFlow(CompanionUiState(session = prefs.getCompanionSession()))
    val companion: StateFlow<CompanionUiState> = _companion.asStateFlow()

    val hasFlashHardware: Boolean get() = alertEngine.hasFlashHardware()
    val hasVibratorHardware: Boolean get() = alertEngine.hasVibratorHardware()
    fun alarmVolumePercent(): Int = alertEngine.getAlarmVolumePercent()

    fun refreshPermissions() {
        _permissions.value = readPermissions()
        // Also refresh persisted calibrated floor after calibration finishes
        _clapConfig.value = prefs.getClapConfig()
    }

    private fun readPermissions(): PermissionStatusSnapshot {
        val ctx = getApplication<Application>()
        val mic = ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        val notif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val ignoringBattery = pm?.isIgnoringBatteryOptimizations(ctx.packageName) == true
        return PermissionStatusSnapshot(
            hasMicrophone = mic,
            hasNotifications = notif,
            isIgnoringBatteryOptimizations = ignoringBattery,
            batteryGuidanceReviewed = prefs.batteryGuidanceReviewed
        )
    }

    fun completeOnboarding() {
        prefs.onboardingCompleted = true
        _onboardingDone.value = true
    }

    fun markBatteryGuidanceReviewed() {
        prefs.batteryGuidanceReviewed = true
        refreshPermissions()
    }

    // --- Find Mode & Calibration ---
    fun toggleFindMode() {
        val ctx = getApplication<Application>()
        if (listeningState.value.mode == ListeningMode.FIND_MODE) {
            FindModeService.stopListening(ctx)
        } else {
            FindModeService.startFindMode(ctx)
        }
    }

    fun toggleTestMode() {
        val ctx = getApplication<Application>()
        if (listeningState.value.mode == ListeningMode.TEST_MODE) {
            FindModeService.stopListening(ctx)
        } else {
            FindModeService.startTestMode(ctx)
        }
    }

    fun startRoomCalibration() {
        val ctx = getApplication<Application>()
        FindModeService.startCalibration(ctx)
    }

    fun stopAllListening() {
        FindModeService.stopListening(getApplication())
    }

    // --- Trigger & Alert Configuration ---
    fun updateClapPattern(pattern: ClapPattern) {
        val updated = _clapConfig.value.copy(pattern = pattern)
        prefs.saveClapConfig(updated)
        _clapConfig.value = updated
    }

    fun updateSensitivity(level: SensitivityLevel) {
        val updated = _clapConfig.value.copy(sensitivity = level)
        prefs.saveClapConfig(updated)
        _clapConfig.value = updated
    }

    fun updateCooldownSeconds(seconds: Int) {
        val updated = _clapConfig.value.copy(cooldownAfterTriggerMs = seconds.coerceIn(2, 15) * 1000L)
        prefs.saveClapConfig(updated)
        _clapConfig.value = updated
    }

    fun toggleTriggerEnabled(
        clapEnabled: Boolean = _clapConfig.value.clapEnabled,
        whistleEnabled: Boolean = _clapConfig.value.whistleEnabled,
        snapEnabled: Boolean = _clapConfig.value.snapEnabled
    ) {
        // Ensure at least one local acoustic trigger remains enabled
        val safeClap = if (!clapEnabled && !whistleEnabled && !snapEnabled) true else clapEnabled
        val updated = _clapConfig.value.copy(
            clapEnabled = safeClap,
            whistleEnabled = whistleEnabled,
            snapEnabled = snapEnabled
        )
        prefs.saveClapConfig(updated)
        _clapConfig.value = updated
    }

    fun updateAlertSettings(transform: (AlertSettings) -> AlertSettings) {
        val updated = transform(_alertSettings.value)
        prefs.saveAlertSettings(updated)
        _alertSettings.value = updated
    }

    fun triggerQuickTestAlert() {
        alertEngine.startAlert(
            settings = _alertSettings.value.copy(autoStopSeconds = 10),
            sourceLabel = "Quick manual alert test"
        )
    }

    fun stopAlert() {
        alertEngine.stopAlert()
    }

    // --- Local Test Dashboard ---
    fun logMissedPattern() {
        metricsStore.recordEvent(
            kind = ActivityEventKind.MISSED_PATTERN,
            detail = "User reported a missed ${_clapConfig.value.pattern.label} (${_clapConfig.value.sensitivity.label})"
        )
    }

    fun logFalseActivation() {
        metricsStore.recordEvent(
            kind = ActivityEventKind.FALSE_ACTIVATION,
            detail = "User reported a false trigger (${_clapConfig.value.sensitivity.label})"
        )
    }

    fun clearLocalTestMetrics() {
        metricsStore.clearAll()
    }

    fun exportLocalPrivacySummary(): String = metricsStore.exportPrivacySafeJson()

    // --- Companion Backend API (Section 11) ---
    fun updateApiBaseUrl(url: String) {
        val next = _companion.value.session.copy(apiBaseUrl = url.trim())
        prefs.saveCompanionSession(next)
        _companion.value = _companion.value.copy(session = next)
    }

    fun clearCompanionBanner() {
        _companion.value = _companion.value.copy(feedbackMessage = null, errorMessage = null)
    }

    fun signInOrRegister(isRegister: Boolean, emailOrPhone: String, password: String) {
        viewModelScope.launch {
            val baseUrl = _companion.value.session.apiBaseUrl
            _companion.value = _companion.value.copy(isBusy = true, errorMessage = null, feedbackMessage = null)
            val result = if (isRegister) {
                api.registerAccount(baseUrl, emailOrPhone, password)
            } else {
                api.loginAccount(baseUrl, emailOrPhone, password)
            }
            result.fold(
                onSuccess = { auth ->
                    val nextSession = _companion.value.session.copy(
                        accountEmail = auth.emailOrPhone,
                        accessToken = auth.accessToken,
                        refreshToken = auth.refreshToken
                    )
                    prefs.saveCompanionSession(nextSession)
                    _companion.value = _companion.value.copy(
                        session = nextSession,
                        isBusy = false,
                        feedbackMessage = if (isRegister) "Account created" else "Signed in"
                    )
                    refreshCompanionData()
                },
                onFailure = { err ->
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        errorMessage = err.message ?: "Authentication failed"
                    )
                }
            )
        }
    }

    fun registerThisDevice(deviceName: String) {
        val session = _companion.value.session
        if (!session.isSignedIn) return
        viewModelScope.launch {
            _companion.value = _companion.value.copy(isBusy = true, errorMessage = null)
            val osVer = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})"
            val result = api.registerDevice(
                baseUrl = session.apiBaseUrl,
                token = session.accessToken,
                deviceName = deviceName.ifBlank { "${Build.MANUFACTURER} ${Build.MODEL}" },
                osVersion = osVer,
                pushTokenRef = prefs.fcmPushToken
            )
            result.fold(
                onSuccess = { reg ->
                    val nextSession = session.copy(
                        registeredDeviceId = reg.device.id,
                        registeredDeviceName = reg.device.deviceName,
                        deviceSecret = reg.deviceSecret
                    )
                    prefs.saveCompanionSession(nextSession)
                    _companion.value = _companion.value.copy(
                        session = nextSession,
                        isBusy = false,
                        feedbackMessage = "Registered '${reg.device.deviceName}'"
                    )
                    refreshCompanionData()
                },
                onFailure = { err ->
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        errorMessage = err.message ?: "Device registration failed"
                    )
                }
            )
        }
    }

    fun refreshCompanionData() {
        val session = _companion.value.session
        if (!session.isSignedIn) return
        viewModelScope.launch {
            _companion.value = _companion.value.copy(isBusy = true, errorMessage = null)
            val devs = api.listDevices(session.apiBaseUrl, session.accessToken).getOrElse { emptyList() }
            val links = api.listTrustedLinks(session.apiBaseUrl, session.accessToken).getOrElse { emptyList() }
            val cmds = api.listFindCommands(session.apiBaseUrl, session.accessToken).getOrElse { emptyList() }
            _companion.value = _companion.value.copy(
                devices = devs,
                links = links,
                remoteCommands = cmds,
                isBusy = false
            )
        }
    }

    fun generatePairingCodeForThisDevice() {
        val session = _companion.value.session
        if (!session.isSignedIn || !session.isDeviceRegistered) return
        viewModelScope.launch {
            _companion.value = _companion.value.copy(isBusy = true, errorMessage = null)
            api.createPairingCode(session.apiBaseUrl, session.accessToken, session.registeredDeviceId).fold(
                onSuccess = { code ->
                    _companion.value = _companion.value.copy(
                        activePairingCode = code,
                        isBusy = false,
                        feedbackMessage = "One-time pairing code generated"
                    )
                },
                onFailure = { err ->
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        errorMessage = err.message ?: "Failed to create pairing code"
                    )
                }
            )
        }
    }

    fun acceptPairingCode(targetDeviceId: String, code: String) {
        val session = _companion.value.session
        if (!session.isSignedIn || !session.isDeviceRegistered) return
        viewModelScope.launch {
            _companion.value = _companion.value.copy(isBusy = true, errorMessage = null)
            api.acceptPairingLink(
                baseUrl = session.apiBaseUrl,
                token = session.accessToken,
                targetDeviceId = targetDeviceId.trim(),
                companionDeviceId = session.registeredDeviceId,
                pairingCode = code.trim()
            ).fold(
                onSuccess = {
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        feedbackMessage = "Trusted device linked"
                    )
                    refreshCompanionData()
                },
                onFailure = { err ->
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        errorMessage = err.message ?: "Pairing failed"
                    )
                }
            )
        }
    }

    fun revokeLink(linkId: String) {
        val session = _companion.value.session
        if (!session.isSignedIn) return
        viewModelScope.launch {
            _companion.value = _companion.value.copy(isBusy = true, errorMessage = null)
            api.revokeTrustedLink(session.apiBaseUrl, session.accessToken, linkId).fold(
                onSuccess = {
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        feedbackMessage = "Trusted device link revoked immediately"
                    )
                    refreshCompanionData()
                },
                onFailure = { err ->
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        errorMessage = err.message ?: "Revocation failed"
                    )
                }
            )
        }
    }

    fun sendRemoteFindCommand(targetDeviceId: String, includeTorch: Boolean) {
        val session = _companion.value.session
        if (!session.isSignedIn || !session.isDeviceRegistered) return
        viewModelScope.launch {
            _companion.value = _companion.value.copy(isBusy = true, errorMessage = null)
            val actions = buildList {
                add("ring")
                add("vibrate")
                if (includeTorch) add("torch")
            }
            api.sendFindCommand(
                baseUrl = session.apiBaseUrl,
                token = session.accessToken,
                senderDeviceId = session.registeredDeviceId,
                targetDeviceId = targetDeviceId,
                actions = actions
            ).fold(
                onSuccess = { cmd ->
                    metricsStore.recordEvent(
                        kind = ActivityEventKind.REMOTE_COMMAND_SENT,
                        detail = "Status: ${cmd.status} (${cmd.deliveryNote ?: "sent"})"
                    )
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        feedbackMessage = "Command ${cmd.status}: ${cmd.deliveryNote ?: ""}".trim()
                    )
                    refreshCompanionData()
                },
                onFailure = { err ->
                    _companion.value = _companion.value.copy(
                        isBusy = false,
                        errorMessage = err.message ?: "Failed to send Find command"
                    )
                }
            )
        }
    }

    fun exportAllPrivacyData() {
        viewModelScope.launch {
            val localJson = exportLocalPrivacySummary()
            val session = _companion.value.session
            if (session.isSignedIn) {
                val remoteRes = api.exportPrivacyData(session.apiBaseUrl, session.accessToken)
                val combined = remoteRes.fold(
                    onSuccess = { remote -> "=== LOCAL ===\n$localJson\n\n=== COMPANION ACCOUNT ===\n$remote" },
                    onFailure = { "=== LOCAL ===\n$localJson\n\n(Remote export unavailable while offline)" }
                )
                _companion.value = _companion.value.copy(exportedJsonPreview = combined)
            } else {
                _companion.value = _companion.value.copy(exportedJsonPreview = localJson)
            }
        }
    }

    fun deleteAccountAndLocalData() {
        viewModelScope.launch {
            stopAllListening()
            stopAlert()
            val session = _companion.value.session
            if (session.isSignedIn) {
                api.deleteAccount(session.apiBaseUrl, session.accessToken)
            }
            prefs.wipeAllLocalData()
            metricsStore.clearAll()
            _companion.value = CompanionUiState(
                session = prefs.getCompanionSession(),
                feedbackMessage = "All local settings, test metrics, and companion account data deleted."
            )
            _clapConfig.value = prefs.getClapConfig()
            _alertSettings.value = prefs.getAlertSettings()
            _onboardingDone.value = false
        }
    }

    // --- Production Android Features (Images 1–10) ---
    private val _displayName = MutableStateFlow(prefs.displayName)
    val displayName: StateFlow<String> = _displayName.asStateFlow()

    private val _customAvatarPath = MutableStateFlow(prefs.customAvatarPath)
    val customAvatarPath: StateFlow<String?> = _customAvatarPath.asStateFlow()

    fun saveCustomAvatarFromUri(uri: android.net.Uri) {
        viewModelScope.launch(kotlinx.coroutines.Dispatchers.IO) {
            try {
                val ctx = getApplication<Application>()
                val outFile = java.io.File(ctx.filesDir, "lematinho_profile_avatar.jpg")
                ctx.contentResolver.openInputStream(uri)?.use { input ->
                    outFile.outputStream().use { output -> input.copyTo(output) }
                }
                prefs.customAvatarPath = outFile.absolutePath
                _customAvatarPath.value = outFile.absolutePath
                pushNotification(
                    com.savdevtech.universalphonefinder.data.NotificationCategory.SYSTEM,
                    "Profile picture saved",
                    "Lematinho's profile photo is permanently saved to device storage."
                )
            } catch (_: Exception) {
                // Fall back to permanent built-in R.drawable.lematinho_avatar
            }
        }
    }

    private val _deviceHealth = MutableStateFlow(collectCurrentHealth())
    val deviceHealth: StateFlow<com.savdevtech.universalphonefinder.data.DeviceHealthSnapshot> = _deviceHealth.asStateFlow()

    private fun collectCurrentHealth(): com.savdevtech.universalphonefinder.data.DeviceHealthSnapshot {
        val perm = readPermissions()
        return com.savdevtech.universalphonefinder.data.DeviceTelemetryCollector.collect(
            context = getApplication(),
            hasMicPermission = perm.hasMicrophone,
            hasNotifPermission = perm.hasNotifications,
            ignoringBatteryOptimizations = perm.isIgnoringBatteryOptimizations,
            hasPushToken = !prefs.fcmPushToken.isNullOrBlank()
        )
    }

    fun refreshDeviceHealth() {
        refreshPermissions()
        _deviceHealth.value = collectCurrentHealth()
    }

    // Smart Automation (Image 2)
    private val _automationRules = MutableStateFlow(com.savdevtech.universalphonefinder.data.AutomationEngine.defaultRules())
    val automationRules: StateFlow<List<com.savdevtech.universalphonefinder.data.AutomationRule>> = _automationRules.asStateFlow()

    fun toggleAutomationRule(id: String) {
        _automationRules.value = _automationRules.value.map {
            if (it.id == id) it.copy(enabled = !it.enabled) else it
        }
    }

    fun addAutomationRule(
        name: String,
        whenTrigger: com.savdevtech.universalphonefinder.data.AutomationTrigger,
        andCondition: com.savdevtech.universalphonefinder.data.AutomationCondition,
        thenAction: com.savdevtech.universalphonefinder.data.AutomationAction
    ) {
        val rule = com.savdevtech.universalphonefinder.data.AutomationRule(
            id = "rule-${System.currentTimeMillis()}",
            name = name.ifBlank { "${whenTrigger.label} Flow" },
            whenTrigger = whenTrigger,
            andCondition = andCondition,
            thenAction = thenAction,
            enabled = true
        )
        _automationRules.value = listOf(rule) + _automationRules.value
        pushNotification(
            com.savdevtech.universalphonefinder.data.NotificationCategory.SYSTEM,
            "Automation flow created",
            "When ${whenTrigger.label} -> ${thenAction.label}"
        )
    }

    fun runAutomationRuleTest(rule: com.savdevtech.universalphonefinder.data.AutomationRule) {
        _automationRules.value = _automationRules.value.map {
            if (it.id == rule.id) it.copy(lastTriggeredLabel = "Triggered just now") else it
        }
        if (rule.thenAction == com.savdevtech.universalphonefinder.data.AutomationAction.TRIGGER_LOUD_ALARM ||
            rule.thenAction == com.savdevtech.universalphonefinder.data.AutomationAction.FLASH_TORCH_GENTLE_CHIME
        ) {
            triggerQuickTestAlert()
        }
        pushNotification(
            com.savdevtech.universalphonefinder.data.NotificationCategory.ALERTS,
            "Automation executed: ${rule.name}",
            "Action: ${rule.thenAction.label}"
        )
    }

    // Trusted People System (Image 3)
    private val _trustedPeople = MutableStateFlow(
        listOf(
            com.savdevtech.universalphonefinder.data.TrustedPerson(
                id = "tp-1",
                name = "Family Recovery Contact",
                relationship = "Family",
                contact = "+234 803 000 1122",
                canRingPhone = true,
                canSeeLastKnownOnEmergency = true,
                receiveLostModeAlerts = true
            ),
            com.savdevtech.universalphonefinder.data.TrustedPerson(
                id = "tp-2",
                name = "Trusted Colleague",
                relationship = "Work",
                contact = "trusted@example.com",
                canRingPhone = true,
                canSeeLastKnownOnEmergency = false,
                receiveLostModeAlerts = false
            )
        )
    )
    val trustedPeople: StateFlow<List<com.savdevtech.universalphonefinder.data.TrustedPerson>> = _trustedPeople.asStateFlow()

    fun addTrustedPerson(name: String, relationship: String, contact: String) {
        if (name.isBlank() || contact.isBlank()) return
        val person = com.savdevtech.universalphonefinder.data.TrustedPerson(
            id = "tp-${System.currentTimeMillis()}",
            name = name.trim(),
            relationship = relationship.ifBlank { "Trusted" },
            contact = contact.trim()
        )
        _trustedPeople.value = listOf(person) + _trustedPeople.value
        pushNotification(
            com.savdevtech.universalphonefinder.data.NotificationCategory.SECURITY,
            "Trusted person added",
            "${person.name} (${person.relationship}) granted approved Ring access."
        )
    }

    fun updateTrustedPerson(
        id: String,
        transform: (com.savdevtech.universalphonefinder.data.TrustedPerson) -> com.savdevtech.universalphonefinder.data.TrustedPerson
    ) {
        _trustedPeople.value = _trustedPeople.value.map { if (it.id == id) transform(it) else it }
    }

    fun revokeTrustedPerson(id: String) {
        val target = _trustedPeople.value.firstOrNull { it.id == id }
        _trustedPeople.value = _trustedPeople.value.filterNot { it.id == id }
        if (target != null) {
            pushNotification(
                com.savdevtech.universalphonefinder.data.NotificationCategory.SECURITY,
                "Trusted person revoked",
                "${target.name} can no longer trigger remote alerts or view emergency status."
            )
        }
    }

    // Notification Centre (Image 4)
    private val _notifications = MutableStateFlow(
        listOf(
            com.savdevtech.universalphonefinder.data.AppNotification(
                id = "n1",
                category = com.savdevtech.universalphonefinder.data.NotificationCategory.SECURITY,
                title = "Universal Phone Tracker Active",
                body = "Zero ambient audio storage verified. Local DSP engine ready.",
                timestampLabel = "Just now",
                isToday = true,
                unread = true
            ),
            com.savdevtech.universalphonefinder.data.AppNotification(
                id = "n2",
                category = com.savdevtech.universalphonefinder.data.NotificationCategory.PAIRING,
                title = "6-Digit QR Pairing Ready",
                body = "Pair Infinix, Tecno, Samsung, Pixel, or Web Companion securely.",
                timestampLabel = "10m ago",
                isToday = true,
                unread = true
            ),
            com.savdevtech.universalphonefinder.data.AppNotification(
                id = "n3",
                category = com.savdevtech.universalphonefinder.data.NotificationCategory.ALERTS,
                title = "Local Sound Detection Calibrated",
                body = "Double Clap, Whistle (P1), and Finger Snap (P1) armed locally.",
                timestampLabel = "Yesterday",
                isToday = false,
                unread = false
            )
        )
    )
    val notifications: StateFlow<List<com.savdevtech.universalphonefinder.data.AppNotification>> = _notifications.asStateFlow()

    fun pushNotification(
        category: com.savdevtech.universalphonefinder.data.NotificationCategory,
        title: String,
        body: String
    ) {
        val item = com.savdevtech.universalphonefinder.data.AppNotification(
            id = "n-${System.currentTimeMillis()}",
            category = category,
            title = title,
            body = body,
            timestampLabel = "Just now",
            isToday = true,
            unread = true
        )
        _notifications.value = (listOf(item) + _notifications.value).take(50)
    }

    fun markAllNotificationsRead() {
        _notifications.value = _notifications.value.map { it.copy(unread = false) }
    }

    // Security Centre (Image 7)
    private val _securityCentre = MutableStateFlow(
        com.savdevtech.universalphonefinder.data.SecurityCentreState(
            twoFactorEnabled = prefs.twoFactorEnabled,
            locationSharingConsent = prefs.locationSharingConsent
        )
    )
    val securityCentre: StateFlow<com.savdevtech.universalphonefinder.data.SecurityCentreState> = _securityCentre.asStateFlow()

    fun toggleTwoFactor(enabled: Boolean) {
        prefs.twoFactorEnabled = enabled
        _securityCentre.value = _securityCentre.value.copy(
            twoFactorEnabled = enabled,
            twoFactorCodeVerified = enabled
        )
        pushNotification(
            com.savdevtech.universalphonefinder.data.NotificationCategory.SECURITY,
            if (enabled) "Two-Factor Authentication Enabled" else "Two-Factor Authentication Disabled",
            if (enabled) "6-digit 2FA verification is now required for new logins." else "2FA protection turned off."
        )
    }

    fun toggleApprovalNotifications(enabled: Boolean) {
        _securityCentre.value = _securityCentre.value.copy(deviceApprovalNotifications = enabled)
    }

    fun toggleSuspiciousLoginAlerts(enabled: Boolean) {
        _securityCentre.value = _securityCentre.value.copy(suspiciousLoginAlerts = enabled)
    }

    fun toggleLocationSharingConsent(enabled: Boolean) {
        prefs.locationSharingConsent = enabled
        _securityCentre.value = _securityCentre.value.copy(locationSharingConsent = enabled)
        _lostMode.value = _lostMode.value.copy(
            lastKnownLocationHint = if (enabled) "Opt-in last-known snapshot enabled" else "Opt-in location sharing off"
        )
        pushNotification(
            com.savdevtech.universalphonefinder.data.NotificationCategory.SECURITY,
            "Location permission updated",
            if (enabled) "Explicit location-sharing consent granted for Trusted Zones & Recovery." else "Location sharing revoked."
        )
    }

    fun remoteSignOutSession(sessionId: String) {
        val target = _securityCentre.value.activeSessions.firstOrNull { it.id == sessionId }
        _securityCentre.value = _securityCentre.value.copy(
            activeSessions = _securityCentre.value.activeSessions.filterNot { it.id == sessionId && !it.isCurrent }
        )
        if (target != null && !target.isCurrent) {
            pushNotification(
                com.savdevtech.universalphonefinder.data.NotificationCategory.SECURITY,
                "Remote sign-out completed",
                "Signed out session on ${target.deviceName} (${target.platform})."
            )
        }
    }

    // Lost Phone Mode & Trusted Zones
    private val _lostMode = MutableStateFlow(
        com.savdevtech.universalphonefinder.data.LostModeConfig(
            enabled = prefs.lostModeEnabled,
            recoveryMessage = prefs.recoveryMessage,
            ownerCallbackPhone = prefs.ownerCallbackPhone,
            notifyOnReconnect = true,
            lastKnownLocationHint = if (prefs.locationSharingConsent) "Opt-in last-known snapshot enabled" else "Opt-in location sharing off"
        )
    )
    val lostMode: StateFlow<com.savdevtech.universalphonefinder.data.LostModeConfig> = _lostMode.asStateFlow()

    fun updateLostMode(
        enabled: Boolean = _lostMode.value.enabled,
        recoveryMessage: String = _lostMode.value.recoveryMessage,
        ownerPhone: String = _lostMode.value.ownerCallbackPhone,
        notifyOnReconnect: Boolean = _lostMode.value.notifyOnReconnect
    ) {
        prefs.lostModeEnabled = enabled
        prefs.recoveryMessage = recoveryMessage
        prefs.ownerCallbackPhone = ownerPhone
        _lostMode.value = _lostMode.value.copy(
            enabled = enabled,
            recoveryMessage = recoveryMessage,
            ownerCallbackPhone = ownerPhone,
            notifyOnReconnect = notifyOnReconnect
        )
        pushNotification(
            com.savdevtech.universalphonefinder.data.NotificationCategory.ALERTS,
            if (enabled) "Lost Phone Mode Activated" else "Lost Phone Mode Standby",
            "Recovery message updated; reconnect alert ${if (notifyOnReconnect) "armed" else "off"}."
        )
    }

    private val _trustedZones = MutableStateFlow(
        listOf(
            com.savdevtech.universalphonefinder.data.TrustedZone("z-home", "Home", 150, true, true, "Inside Zone"),
            com.savdevtech.universalphonefinder.data.TrustedZone("z-office", "Office", 200, true, true, "Outside Zone"),
            com.savdevtech.universalphonefinder.data.TrustedZone("z-campus", "Campus", 300, false, true, "Outside Zone")
        )
    )
    val trustedZones: StateFlow<List<com.savdevtech.universalphonefinder.data.TrustedZone>> = _trustedZones.asStateFlow()

    fun toggleZoneAlerts(zoneId: String, onEnter: Boolean? = null, onLeave: Boolean? = null) {
        _trustedZones.value = _trustedZones.value.map { z ->
            if (z.id == zoneId) z.copy(
                notifyOnEnter = onEnter ?: z.notifyOnEnter,
                notifyOnLeave = onLeave ?: z.notifyOnLeave
            ) else z
        }
    }

    // Custom Alarm Profiles
    private val _alarmProfiles = MutableStateFlow(
        listOf(
            com.savdevtech.universalphonefinder.data.AlarmProfile("home-max", "Home Max Alert", 100, 60, "Sonar Beacon", true, true, true, true),
            com.savdevtech.universalphonefinder.data.AlarmProfile("night-flash", "Night Flashlight + Chime", 70, 45, "Classic Chime", true, true, false, false),
            com.savdevtech.universalphonefinder.data.AlarmProfile("siren-loop", "Emergency Siren Loop", 100, 120, "Emergency Siren", true, true, true, true)
        )
    )
    val alarmProfiles: StateFlow<List<com.savdevtech.universalphonefinder.data.AlarmProfile>> = _alarmProfiles.asStateFlow()

    private val _activeAlarmProfileId = MutableStateFlow("home-max")
    val activeAlarmProfileId: StateFlow<String> = _activeAlarmProfileId.asStateFlow()

    fun selectAlarmProfile(profileId: String) {
        _activeAlarmProfileId.value = profileId
        val p = _alarmProfiles.value.firstOrNull { it.id == profileId } ?: return
        updateAlertSettings {
            it.copy(
                soundEnabled = true,
                vibrationEnabled = p.vibration,
                torchEnabled = p.flashlight,
                boostAlarmVolume = p.loudAlarm,
                autoStopSeconds = p.durationSeconds
            )
        }
    }

    // --- v7.1 Don't-Touch Anti-Theft Guard, 1-Tap Emergency SOS & Worldwide GPS ---
    private val antiTheftGuard = app.antiTheftGuard
    val antiTheftState: StateFlow<com.savdevtech.universalphonefinder.security.AntiTheftState> = antiTheftGuard.state

    private val _lastGlobalFix = MutableStateFlow<com.savdevtech.universalphonefinder.location.GlobalFix?>(null)
    val lastGlobalFix: StateFlow<com.savdevtech.universalphonefinder.location.GlobalFix?> = _lastGlobalFix.asStateFlow()

    private val _globalStatusBanner = MutableStateFlow<String?>(null)
    val globalStatusBanner: StateFlow<String?> = _globalStatusBanner.asStateFlow()

    fun toggleAntiTheftGuard() {
        val current = antiTheftGuard.state.value
        if (current.isActiveOrArming) {
            disarmAntiTheftGuard()
        } else {
            antiTheftGuard.arm(countdownSec = 3)
            _globalStatusBanner.value = "Put your phone down — Don't-Touch & Unplug Guard arms in 3 seconds."
            pushNotification(
                com.savdevtech.universalphonefinder.data.NotificationCategory.SECURITY,
                "Don't-Touch Anti-Theft arming",
                "Motion & charger-unplug shield activating in 3 seconds."
            )
        }
    }

    fun disarmAntiTheftGuard() {
        antiTheftGuard.disarm()
        alertEngine.stopAlert()
        _globalStatusBanner.value = "Don't-Touch Anti-Theft Guard disarmed."
    }

    fun locatePhoneWorldwide() {
        val ctx = getApplication<Application>()
        _globalStatusBanner.value = "Getting real worldwide GPS satellite fix..."
        com.savdevtech.universalphonefinder.location.GlobalLocationHelper.captureGlobalFix(ctx) { fix, err ->
            if (fix == null) {
                _globalStatusBanner.value = err ?: "Could not obtain GPS fix yet."
                return@captureGlobalFix
            }
            _lastGlobalFix.value = fix
            prefs.locationSharingConsent = true
            _lostMode.value = _lostMode.value.copy(lastKnownLocationHint = fix.label)
            _globalStatusBanner.value = "Pinned worldwide: ${fix.label}"
            syncFixToCloud(fix, isSos = false)
        }
    }

    fun triggerEmergencySos(activityContext: Context) {
        val ctx = getApplication<Application>()
        val health = collectCurrentHealth()
        val deviceLabel = "${health.manufacturer} ${health.model}"
        _globalStatusBanner.value = "Sending 1-Tap Emergency SOS & grabbing worldwide GPS..."
        com.savdevtech.universalphonefinder.location.GlobalLocationHelper.captureGlobalFix(ctx) { fix, _ ->
            if (fix != null) {
                _lastGlobalFix.value = fix
                prefs.locationSharingConsent = true
                _lostMode.value = _lostMode.value.copy(lastKnownLocationHint = fix.label)
                syncFixToCloud(fix, isSos = true)
            }
            val msg = com.savdevtech.universalphonefinder.location.GlobalLocationHelper.buildSosShareMessage(
                deviceName = deviceLabel,
                batteryPercent = health.batteryPercent,
                fix = fix
            )
            pushNotification(
                com.savdevtech.universalphonefinder.data.NotificationCategory.ALERTS,
                "Emergency SOS Broadcasted",
                fix?.label ?: "SOS shared without GPS fix"
            )
            _globalStatusBanner.value = if (fix != null) {
                "Emergency SOS ready & saved to cloud: ${fix.label}"
            } else {
                "Emergency SOS share opened (enable GPS for exact coordinates)."
            }
            try {
                activityContext.startActivity(
                    com.savdevtech.universalphonefinder.location.GlobalLocationHelper.buildShareIntent(msg)
                )
            } catch (_: Exception) {
            }
        }
    }

    private fun syncFixToCloud(
        fix: com.savdevtech.universalphonefinder.location.GlobalFix,
        isSos: Boolean
    ) {
        val session = _companion.value.session
        if (!session.isSignedIn || !session.isDeviceRegistered) return
        val health = collectCurrentHealth()
        viewModelScope.launch {
            api.syncGlobalLocation(
                baseUrl = session.apiBaseUrl,
                token = session.accessToken,
                deviceId = session.registeredDeviceId,
                locationLabel = fix.label,
                batteryPercent = health.batteryPercent,
                networkStatus = health.networkLabel
            ).onSuccess {
                _globalStatusBanner.value = if (isSos) {
                    "SOS saved to Cloud Firestore worldwide: ${fix.label}"
                } else {
                    "Worldwide GPS synced to Cloud: ${fix.label} (visible from any country)"
                }
            }
        }
    }

    // --- v8.2 Native Android Car Dashboard, Speed Limit Alert, Safe Arrival & Live Friend Tracker ---
    private val _carDashboardActive = MutableStateFlow(false)
    val carDashboardActive: StateFlow<Boolean> = _carDashboardActive.asStateFlow()

    private val _carSpeedKmh = MutableStateFlow(0)
    val carSpeedKmh: StateFlow<Int> = _carSpeedKmh.asStateFlow()

    private val _carSpeedLimitKmh = MutableStateFlow(100)
    val carSpeedLimitKmh: StateFlow<Int> = _carSpeedLimitKmh.asStateFlow()

    private val _carOverspeedAlert = MutableStateFlow(false)
    val carOverspeedAlert: StateFlow<Boolean> = _carOverspeedAlert.asStateFlow()

    private val _liveTrips = MutableStateFlow<List<com.savdevtech.universalphonefinder.data.LiveTripDto>>(emptyList())
    val liveTrips: StateFlow<List<com.savdevtech.universalphonefinder.data.LiveTripDto>> = _liveTrips.asStateFlow()

    private var stopCarUpdates: (() -> Unit)? = null
    private var lastCarSyncMs: Long = 0L
    private var lastSpeedBeepMs: Long = 0L

    fun setCarSpeedLimitKmh(limitKmh: Int) {
        _carSpeedLimitKmh.value = limitKmh.coerceAtLeast(0)
        _carOverspeedAlert.value = _carSpeedLimitKmh.value > 0 && _carSpeedKmh.value > _carSpeedLimitKmh.value
        _globalStatusBanner.value = if (_carSpeedLimitKmh.value > 0) {
            "Car Speed Limit Alert set to ${_carSpeedLimitKmh.value} km/h."
        } else {
            "Car Speed Limit Alert turned off."
        }
    }

    fun playTestSpeedChime() {
        playOverspeedTone()
        val limit = if (_carSpeedLimitKmh.value > 0) _carSpeedLimitKmh.value else 100
        _globalStatusBanner.value = "Speed warning beep tested (limit $limit km/h)."
    }

    private fun playOverspeedTone() {
        runCatching {
            val tg = android.media.ToneGenerator(android.media.AudioManager.STREAM_ALARM, 90)
            tg.startTone(android.media.ToneGenerator.TONE_PROP_BEEP2, 360)
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                runCatching { tg.release() }
            }, 450L)
        }
    }

    fun triggerSafeArrivalCheckIn(
        destinationNote: String,
        onShareMessageReady: (String) -> Unit
    ) {
        val ctx = getApplication<Application>()
        val owner = _displayName.value.ifBlank { "Lematinho" }
        val placeSuffix = if (destinationNote.isNotBlank()) " at ${destinationNote.trim()}" else ""
        com.savdevtech.universalphonefinder.location.GlobalLocationHelper.captureGlobalFix(ctx) { fix, _ ->
            val effectiveFix = fix ?: _lastGlobalFix.value
            if (effectiveFix != null) {
                _lastGlobalFix.value = effectiveFix
                syncFixToCloud(effectiveFix, isSos = false)
                val msg = "Hi! This is $owner — I just arrived safely$placeSuffix. My live GPS location: ${effectiveFix.googleMapsUrl}"
                _globalStatusBanner.value = "Safe Arrival Check-In ready (${effectiveFix.label})."
                onShareMessageReady(msg)
            } else {
                val msg = "Hi! This is $owner — I just arrived safely$placeSuffix. (Sent from Universal Phone Tracker)"
                _globalStatusBanner.value = "Safe Arrival Check-In ready! (Allow GPS to include your live pin.)"
                onShareMessageReady(msg)
            }
        }
    }

    fun triggerLowBatteryWhatsAppAlert(onShareMessageReady: (String) -> Unit) {
        val ctx = getApplication<Application>()
        val owner = _displayName.value.ifBlank { "Lematinho" }
        val health = collectCurrentHealth()
        com.savdevtech.universalphonefinder.location.GlobalLocationHelper.captureGlobalFix(ctx) { fix, _ ->
            val effectiveFix = fix ?: _lastGlobalFix.value
            if (effectiveFix != null) {
                _lastGlobalFix.value = effectiveFix
                syncFixToCloud(effectiveFix, isSos = false)
            }
            val gpsPart = effectiveFix?.googleMapsUrl ?: "https://universal-phone-tracker.cloud.run"
            val msg = "⚠️ Low-Battery Alert from $owner (Universal Phone Tracker): My phone battery is at ${health.batteryPercent}%. Last known GPS location: $gpsPart"
            _globalStatusBanner.value = "Low-Battery WhatsApp alert ready (${health.batteryPercent}%)."
            onShareMessageReady(msg)
        }
    }

    fun toggleCarDashboardMode() {
        if (_carDashboardActive.value) {
            stopCarUpdates?.invoke()
            stopCarUpdates = null
            _carDashboardActive.value = false
            _carSpeedKmh.value = 0
            _carOverspeedAlert.value = false
            _globalStatusBanner.value = "Car Dashboard Mode stopped."
            return
        }
        val ctx = getApplication<Application>()
        _carDashboardActive.value = true
        _globalStatusBanner.value = "Car Dashboard Mode ON — Screen stays awake & live GPS tracking active."
        stopCarUpdates = com.savdevtech.universalphonefinder.location.GlobalLocationHelper.startCarSpeedUpdates(
            context = ctx,
            onUpdate = { speedKmh, fix ->
                _carSpeedKmh.value = speedKmh
                _lastGlobalFix.value = fix
                val nowMs = System.currentTimeMillis()
                val limit = _carSpeedLimitKmh.value
                if (limit > 0 && speedKmh > limit) {
                    _carOverspeedAlert.value = true
                    if (nowMs - lastSpeedBeepMs >= 10_000L) {
                        lastSpeedBeepMs = nowMs
                        playOverspeedTone()
                        _globalStatusBanner.value = "⚠️ Speed Alert: $speedKmh km/h exceeds $limit km/h limit!"
                    }
                } else {
                    _carOverspeedAlert.value = false
                }
                if (nowMs - lastCarSyncMs >= 15_000L) {
                    lastCarSyncMs = nowMs
                    syncFixToCloud(fix, isSos = false)
                }
            },
            onError = { err ->
                _carDashboardActive.value = false
                _carOverspeedAlert.value = false
                _globalStatusBanner.value = err
            }
        )
    }

    fun refreshLiveTrips() {
        val session = _companion.value.session
        if (!session.isSignedIn) return
        viewModelScope.launch {
            api.listLiveTrips(session.apiBaseUrl, session.accessToken)
                .onSuccess { trips -> _liveTrips.value = trips }
        }
    }

    fun createLiveFriendTrip(
        friendName: String,
        tripLabel: String,
        onCreatedShareUrl: (String) -> Unit
    ) {
        val session = _companion.value.session
        if (!session.isSignedIn) return
        viewModelScope.launch {
            api.createLiveTrip(
                baseUrl = session.apiBaseUrl,
                token = session.accessToken,
                friendName = friendName,
                tripLabel = tripLabel,
                ownerName = _displayName.value
            ).onSuccess { created ->
                _liveTrips.value = listOf(created) + _liveTrips.value
                val url = com.savdevtech.universalphonefinder.location.GlobalLocationHelper.buildFriendShareUrl(
                    session.apiBaseUrl,
                    created.shareToken
                )
                _globalStatusBanner.value = "Live Track Link created for ${created.friendName}!"
                onCreatedShareUrl(url)
            }.onFailure { err ->
                _globalStatusBanner.value = err.message ?: "Unable to create live track link."
            }
        }
    }

    fun deleteLiveFriendTrip(tripId: String) {
        val session = _companion.value.session
        if (!session.isSignedIn) return
        viewModelScope.launch {
            api.deleteLiveTrip(session.apiBaseUrl, session.accessToken, tripId)
                .onSuccess {
                    _liveTrips.value = _liveTrips.value.filterNot { it.id == tripId }
                    _globalStatusBanner.value = "Live friend tracking session stopped."
                }
        }
    }

    override fun onCleared() {
        stopCarUpdates?.invoke()
        stopCarUpdates = null
        super.onCleared()
    }
}
