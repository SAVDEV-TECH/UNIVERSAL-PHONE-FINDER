package com.savdevtech.universalphonefinder.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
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
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderAmber
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * System Diagnostics & Testing Centre (Images 1 & 8):
 * Real-time System Health Dashboard, Android hardware/battery/RAM/network info,
 * permission checks, OEM battery guidance, and live service/alarm testing.
 */
@Composable
fun DiagnosticsScreen(
    viewModel: FinderViewModel,
    onOpenPermissions: () -> Unit
) {
    val health by viewModel.deviceHealth.collectAsState()
    val perms by viewModel.permissions.collectAsState()
    val listening by viewModel.listeningState.collectAsState()
    val metrics by viewModel.testMetrics.collectAsState()

    LaunchedEffect(Unit) {
        viewModel.refreshDeviceHealth()
    }

    val healthColor = when {
        health.healthScorePercent >= 80 -> FinderEmerald
        health.healthScorePercent >= 55 -> FinderAmber
        else -> FinderAlertRed
    }
    val healthGrade = when {
        health.healthScorePercent >= 85 -> "Excellent"
        health.healthScorePercent >= 70 -> "Good"
        else -> "Action Needed"
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("System Diagnostics", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text("Real-time Android health & service tests", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            OutlinedButton(onClick = { viewModel.refreshDeviceHealth() }) {
                Text("Refresh")
            }
        }

        // System Health Score Card (Image 8)
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("SYSTEM HEALTH DASHBOARD", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                        Text("${health.manufacturer} ${health.model}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text("${health.androidVersion} (API ${health.sdkInt})", style = MaterialTheme.typography.bodySmall)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text("${health.healthScorePercent}%", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.ExtraBold, color = healthColor)
                        Text(healthGrade, style = MaterialTheme.typography.labelMedium, color = healthColor)
                    }
                }
                LinearProgressIndicator(
                    progress = { health.healthScorePercent / 100f },
                    modifier = Modifier.fillMaxWidth(),
                    color = healthColor
                )
            }
        }

        // Hardware, Battery, Memory & Network Telemetry (Image 1)
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("HARDWARE & CONNECTIVITY MONITOR", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                DiagRow("Battery Level", "${health.batteryPercent}% (${if (health.isCharging) "Charging" else "Discharging"})", health.batteryPercent > 15)
                DiagRow("Battery Temperature", "${health.batteryTempC} °C", health.batteryTempC < 43f)
                DiagRow("Network Connection", health.networkLabel, health.isOnline)
                DiagRow("Available RAM", "${health.availableRamMb} MB / ${health.totalRamMb} MB", true)
                DiagRow("Flashlight Hardware", if (viewModel.hasFlashHardware) "Available" else "Not Present", viewModel.hasFlashHardware)
                DiagRow("Vibrator Hardware", if (viewModel.hasVibratorHardware) "Available" else "Not Present", viewModel.hasVibratorHardware)
                DiagRow("Alarm Stream Volume", "${viewModel.alarmVolumePercent()}%", viewModel.alarmVolumePercent() >= 40)
            }
        }

        // Android Service & Permissions Health
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("ANDROID SERVICES & PERMISSIONS", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                DiagRow("Microphone (Local DSP)", if (perms.hasMicrophone) "Granted" else "Missing", perms.hasMicrophone)
                DiagRow("Notifications (FGS)", if (perms.hasNotifications) "Granted" else "Missing", perms.hasNotifications)
                DiagRow("Battery Whitelist (Tecno/Infinix/OEM)", if (perms.isIgnoringBatteryOptimizations) "Unrestricted" else "Restricted", perms.isIgnoringBatteryOptimizations)
                DiagRow("DSP Listening Mode", listening.mode.name, true)
                OutlinedButton(onClick = onOpenPermissions, modifier = Modifier.fillMaxWidth()) {
                    Text("Fix Permissions & OEM Battery Settings")
                }
            }
        }

        // Live Testing Suite
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("LIVE TESTING CENTRE", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                Text(
                    "Field Trials: ${metrics.detectionsCount} detected • ${metrics.missedPatternsCount} missed • ${metrics.falseActivationsCount} false alerts (0 audio stored)",
                    style = MaterialTheme.typography.bodySmall
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { viewModel.triggerQuickTestAlert() }) { Text("Test Alarm") }
                    OutlinedButton(onClick = { viewModel.startRoomCalibration() }) { Text("3s Calibration") }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { viewModel.logMissedPattern() }) { Text("+ Missed Clap") }
                    OutlinedButton(onClick = { viewModel.logFalseActivation() }) { Text("+ False Alert") }
                }
            }
        }
    }
}

@Composable
private fun DiagRow(label: String, value: String, ok: Boolean) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium)
        Text(
            value,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.SemiBold,
            color = if (ok) FinderEmerald else FinderAmber
        )
    }
}
