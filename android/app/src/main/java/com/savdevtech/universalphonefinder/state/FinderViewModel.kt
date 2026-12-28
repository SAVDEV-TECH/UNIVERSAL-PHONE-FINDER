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
}
