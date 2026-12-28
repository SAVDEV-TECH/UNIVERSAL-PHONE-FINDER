package com.savdevtech.universalphonefinder.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.BrightnessAuto
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.GraphicEq
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.data.AppThemeMode
import com.savdevtech.universalphonefinder.service.ListeningMode
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderAmber
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * Screen 3 — Home (Product Plan Section 13 & FR-02):
 * Obvious primary Find Mode toggle, live local listening status, quick alert test,
 * theme switcher, and direct access to Alert Settings and Permissions.
 */
@Composable
fun HomeScreen(
    viewModel: FinderViewModel,
    onOpenPermissions: () -> Unit,
    onOpenAlertSettings: () -> Unit,
    onOpenTriggerSetup: () -> Unit,
    onOpenPairDevice: () -> Unit,
    onOpenMyDevices: () -> Unit,
    onOpenActivity: () -> Unit,
    onOpenSecurity: () -> Unit
) {
    val listening by viewModel.listeningState.collectAsState()
    val alert by viewModel.alertState.collectAsState()
    val perms by viewModel.permissions.collectAsState()
    val config by viewModel.clapConfig.collectAsState()
    val themeMode by viewModel.themeMode.collectAsState()
    val metrics by viewModel.testMetrics.collectAsState()
    val companion by viewModel.companion.collectAsState()

    LaunchedEffect(Unit) {
        viewModel.refreshPermissions()
    }

    val isFindModeOn = listening.mode == ListeningMode.FIND_MODE

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "Universal Phone Finder",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold
            )
            IconButton(onClick = { viewModel.cycleThemeMode() }) {
                Icon(
                    imageVector = when (themeMode) {
                        AppThemeMode.DARK -> Icons.Default.DarkMode
                        AppThemeMode.LIGHT -> Icons.Default.LightMode
                        AppThemeMode.SYSTEM -> Icons.Default.BrightnessAuto
                    },
                    contentDescription = "Switch theme (${themeMode.label})"
                )
            }
        }

        // Primary Find Mode Toggle Card — immediately obvious primary action
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(
                containerColor = if (isFindModeOn) FinderEmerald.copy(alpha = 0.14f) else MaterialTheme.colorScheme.surface
            )
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                Icon(
                    imageVector = if (isFindModeOn) Icons.Default.Mic else Icons.Default.MicOff,
                    contentDescription = if (isFindModeOn) "Microphone actively listening" else "Microphone inactive",
                    modifier = Modifier.size(48.dp),
                    tint = if (isFindModeOn) FinderEmerald else MaterialTheme.colorScheme.onSurfaceVariant
                )

                Text(
                    text = if (isFindModeOn) "Find Mode is ACTIVE" else "Find Mode is OFF",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    color = if (isFindModeOn) FinderEmerald else MaterialTheme.colorScheme.onSurface
                )

                Text(
                    text = listening.lastStatusMessage,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                if (isFindModeOn) {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "Live sound level (local only)",
                                style = MaterialTheme.typography.labelMedium
                            )
                            Text(
                                text = "Claps: ${listening.activeClapCount}/${listening.requiredClaps}",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        LinearProgressIndicator(
                            progress = { (listening.liveRms * 3.5).toFloat().coerceIn(0f, 1f) },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(10.dp),
                            color = FinderEmerald
                        )
                        Text(
                            text = "Adaptive floor: ${"%.3f".format(listening.noiseFloorRms)} • Zero audio saved",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }

                listening.errorMessage?.let { err ->
                    Text(
                        text = err,
                        style = MaterialTheme.typography.bodySmall,
                        color = FinderAlertRed,
                        fontWeight = FontWeight.Medium
                    )
                }

                Button(
                    onClick = {
                        if (!perms.hasMicrophone) {
                            onOpenPermissions()
                        } else {
                            viewModel.toggleFindMode()
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(58.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (isFindModeOn) FinderAlertRed else MaterialTheme.colorScheme.primary
                    )
                ) {
                    Text(
                        text = when {
                            !perms.hasMicrophone -> "Grant Microphone to Enable Find Mode"
                            isFindModeOn -> "Stop Find Mode"
                            else -> "Start Find Mode"
                        },
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }

        // Device Readiness & Quick Status Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text("Current Configuration", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                StatusRow("Trigger pattern", "${config.pattern.label} • ${config.sensitivity.label}")
                StatusRow("Calibrated room floor", "%.4f RMS".format(config.calibratedNoiseFloorRms))
                StatusRow("Microphone permission", if (perms.hasMicrophone) "Granted" else "Not granted")
                StatusRow("Notifications", if (perms.hasNotifications) "Allowed" else "Disabled")
                StatusRow("Alarm stream volume", "${viewModel.alarmVolumePercent()}%")

                if (!perms.hasMicrophone || !perms.hasNotifications) {
                    Text(
                        text = "Complete Permissions Setup so Find Mode and its persistent notification work reliably.",
                        style = MaterialTheme.typography.bodySmall,
                        color = FinderAmber
                    )
                }
            }
        }

        // Quick Actions Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            OutlinedButton(
                onClick = {
                    if (alert.isActive) viewModel.stopAlert() else viewModel.triggerQuickTestAlert()
                },
                modifier = Modifier.weight(1f)
            ) {
                Icon(Icons.Default.NotificationsActive, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(6.dp))
                Text(if (alert.isActive) "Stop Alert" else "Quick Alert Test")
            }

            OutlinedButton(
                onClick = onOpenAlertSettings,
                modifier = Modifier.weight(1f)
            ) {
                Icon(Icons.AutoMirrored.Filled.VolumeUp, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(6.dp))
                Text("Alert Settings")
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            OutlinedButton(
                onClick = onOpenTriggerSetup,
                modifier = Modifier.weight(1f)
            ) {
                Icon(Icons.Default.Tune, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(6.dp))
                Text("Calibrate & Tune")
            }

            OutlinedButton(
                onClick = onOpenPermissions,
                modifier = Modifier.weight(1f)
            ) {
                Icon(Icons.Default.Security, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(6.dp))
                Text("Permissions")
            }
        }

        // Unified 5-Module Dashboard Hub
        Text(
            text = "Dashboard",
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold
        )

        DashboardModuleCard(
            title = "1. Android Find Mode & DSP",
            subtitle = "${config.pattern.label} • ${config.sensitivity.label} • Floor ${"%.3f".format(config.calibratedNoiseFloorRms)} RMS",
            actionLabel = "Open",
            onClick = onOpenTriggerSetup
        )

        DashboardModuleCard(
            title = "2. My Device",
            subtitle = if (companion.session.isDeviceRegistered) {
                "${companion.session.registeredDeviceName} • ${companion.devices.size} device(s)"
            } else {
                "Manage registered devices and send remote Find alerts"
            },
            actionLabel = "Open",
            onClick = onOpenMyDevices
        )

        DashboardModuleCard(
            title = "3. Pair Trusted Device",
            subtitle = "Pair your device effortlessly with QR scan or one-time code • ${companion.links.count { it.status == "active" }} active link(s)",
            actionLabel = "Pair",
            onClick = onOpenPairDevice
        )

        DashboardModuleCard(
            title = "4. Test Dashboard & Activity",
            subtitle = "Detections: ${metrics.detectionsCount} • Missed: ${metrics.missedPatternsCount} • False alerts: ${metrics.falseActivationsCount}",
            actionLabel = "Open",
            onClick = onOpenActivity
        )

        DashboardModuleCard(
            title = "5. Security",
            subtitle = "Mic ${if (isFindModeOn) "Active (Local)" else "Inactive"} • Zero audio saved • Theme: ${themeMode.label}",
            actionLabel = "Open",
            onClick = onOpenSecurity
        )

        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
        ) {
            Row(
                modifier = Modifier.padding(14.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(Icons.Default.GraphicEq, contentDescription = null, tint = MaterialTheme.colorScheme.secondary)
                Text(
                    text = "Local-first guarantee: acoustic detection runs entirely on this phone with zero network requirement and zero saved recordings.",
                    style = MaterialTheme.typography.bodySmall
                )
            }
        }
    }
}

@Composable
private fun DashboardModuleCard(
    title: String,
    subtitle: String,
    actionLabel: String,
    onClick: () -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .padding(end = 10.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            OutlinedButton(onClick = onClick) {
                Text(actionLabel)
            }
        }
    }
}

@Composable
private fun StatusRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    }
}
