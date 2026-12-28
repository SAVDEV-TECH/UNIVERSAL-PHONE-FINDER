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
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.state.FinderViewModel

/**
 * Screen 5 — Alert Settings (Product Plan Section 13 & FR-05 / FR-06):
 * Sound, alarm volume guidance, vibration, optional torch pulse with hardware checks,
 * auto-stop duration, and trigger cooldown.
 */
@Composable
fun AlertSettingsScreen(
    viewModel: FinderViewModel,
    onBack: () -> Unit
) {
    val settings by viewModel.alertSettings.collectAsState()
    val config by viewModel.clapConfig.collectAsState()
    val alert by viewModel.alertState.collectAsState()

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
                text = "Alert Settings",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold
            )
            OutlinedButton(onClick = onBack) {
                Text("Done")
            }
        }

        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                SettingToggleRow(
                    title = "Alarm sound",
                    subtitle = "Plays on Android's Alarm stream (current alarm volume: ${viewModel.alarmVolumePercent()}%).",
                    checked = settings.soundEnabled,
                    onCheckedChange = { enabled ->
                        viewModel.updateAlertSettings { it.copy(soundEnabled = enabled) }
                    }
                )

                SettingToggleRow(
                    title = "Boost alarm volume during alert",
                    subtitle = "Raises alarm volume to 85% while ringing and restores previous volume on stop (subject to Do Not Disturb rules).",
                    checked = settings.boostAlarmVolume,
                    enabled = settings.soundEnabled,
                    onCheckedChange = { boost ->
                        viewModel.updateAlertSettings { it.copy(boostAlarmVolume = boost) }
                    }
                )

                SettingToggleRow(
                    title = "Vibration alert",
                    subtitle = if (viewModel.hasVibratorHardware) {
                        "Strong rhythmic pulse pattern for accessibility and silent environments."
                    } else {
                        "Vibration hardware not detected on this device."
                    },
                    checked = settings.vibrationEnabled,
                    enabled = viewModel.hasVibratorHardware,
                    onCheckedChange = { vib ->
                        viewModel.updateAlertSettings { it.copy(vibrationEnabled = vib) }
                    }
                )

                SettingToggleRow(
                    title = "Flashlight torch pulse (Optional)",
                    subtitle = if (viewModel.hasFlashHardware) {
                        "Pulses the rear LED flash when hardware and OS state permit."
                    } else {
                        "Camera flash hardware unavailable on this device."
                    },
                    checked = settings.torchEnabled,
                    enabled = viewModel.hasFlashHardware,
                    onCheckedChange = { torch ->
                        viewModel.updateAlertSettings { it.copy(torchEnabled = torch) }
                    }
                )
            }
        }

        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Stop & cooldown behaviour", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text("Auto-stop alert after:", style = MaterialTheme.typography.labelLarge)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(20, 45, 90).forEach { sec ->
                        FilterChip(
                            selected = settings.autoStopSeconds == sec,
                            onClick = { viewModel.updateAlertSettings { it.copy(autoStopSeconds = sec) } },
                            label = { Text("${sec}s") }
                        )
                    }
                }

                Text("Post-trigger cooldown (prevents echo re-triggers):", style = MaterialTheme.typography.labelLarge)
                val currentCooldownSec = (config.cooldownAfterTriggerMs / 1000L).toInt()
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(3, 4, 8).forEach { sec ->
                        FilterChip(
                            selected = currentCooldownSec == sec,
                            onClick = { viewModel.updateCooldownSeconds(sec) },
                            label = { Text("${sec}s") }
                        )
                    }
                }
            }
        }

        Button(
            onClick = {
                if (alert.isActive) viewModel.stopAlert() else viewModel.triggerQuickTestAlert()
            },
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(if (alert.isActive) "Stop Alert Test" else "Test Alert Now (10s)")
        }
    }
}

@Composable
private fun SettingToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    enabled: Boolean = true,
    onCheckedChange: (Boolean) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .padding(end = 12.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = checked, enabled = enabled, onCheckedChange = onCheckedChange)
    }
}
