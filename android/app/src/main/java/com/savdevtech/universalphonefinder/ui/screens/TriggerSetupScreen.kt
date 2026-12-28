package com.savdevtech.universalphonefinder.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.dsp.ClapPattern
import com.savdevtech.universalphonefinder.dsp.SensitivityLevel
import com.savdevtech.universalphonefinder.dsp.TriggerType
import com.savdevtech.universalphonefinder.service.ListeningMode
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * Screen 4 — Trigger Setup (Product Plan Section 4, 7, 13 & FR-03):
 * Active local sound triggers (Clap, Whistle, Finger Snap), clap pattern selection,
 * sensitivity tuning, Room Calibration wizard, and live Test Mode.
 */
@Composable
fun TriggerSetupScreen(
    viewModel: FinderViewModel,
    onOpenPermissions: () -> Unit
) {
    val config by viewModel.clapConfig.collectAsState()
    val listening by viewModel.listeningState.collectAsState()
    val perms by viewModel.permissions.collectAsState()

    val isCalibrating = listening.mode == ListeningMode.CALIBRATING
    val isTesting = listening.mode == ListeningMode.TEST_MODE

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "Trigger Setup & Calibration",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold
        )

        // Active local triggers (MVP Clap + P1 Whistle & Finger Snap)
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Active local sound triggers", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                TriggerToggleRow(
                    title = TriggerType.CLAP.label,
                    subtitle = TriggerType.CLAP.description,
                    checked = config.clapEnabled,
                    onCheckedChange = { viewModel.toggleTriggerEnabled(clapEnabled = it) }
                )
                TriggerToggleRow(
                    title = "${TriggerType.WHISTLE.label} (P1)",
                    subtitle = TriggerType.WHISTLE.description,
                    checked = config.whistleEnabled,
                    onCheckedChange = { viewModel.toggleTriggerEnabled(whistleEnabled = it) }
                )
                TriggerToggleRow(
                    title = "${TriggerType.SNAP.label} (P1)",
                    subtitle = TriggerType.SNAP.description,
                    checked = config.snapEnabled,
                    onCheckedChange = { viewModel.toggleTriggerEnabled(snapEnabled = it) }
                )
            }
        }

        // Pattern selection
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Clap pattern", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Multi-clap patterns strongly reduce false triggers from doors, coughs, or dropped objects.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                ClapPattern.entries.forEach { pattern ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        RadioButton(
                            selected = config.pattern == pattern,
                            onClick = { viewModel.updateClapPattern(pattern) }
                        )
                        Column(modifier = Modifier.padding(start = 6.dp)) {
                            Text(pattern.label, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                            Text(pattern.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }

        // Sensitivity level
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Sensitivity level", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    SensitivityLevel.entries.forEach { level ->
                        FilterChip(
                            selected = config.sensitivity == level,
                            onClick = { viewModel.updateSensitivity(level) },
                            label = { Text(level.name.lowercase().replaceFirstChar { it.uppercase() }) }
                        )
                    }
                }
                Text(
                    text = "Active preset: ${config.sensitivity.label} • SNR ×${config.sensitivity.snrMultiplier} • Min confidence ${(config.sensitivity.minConfidence * 100).toInt()}%",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        // Room calibration wizard
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Room calibration wizard", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Measures 3 seconds of your room's normal background noise so the detector adapts to fans, AC, or distant traffic.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                if (isCalibrating) {
                    LinearProgressIndicator(
                        progress = { listening.calibrationProgress },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(10.dp)
                    )
                    Text(
                        text = "Measuring ambient noise... ${(listening.calibrationProgress * 100).toInt()}%",
                        style = MaterialTheme.typography.labelLarge
                    )
                }

                listening.lastCalibrationResult?.let { res ->
                    Text(
                        text = "Last result: ${res.grade.label} (floor=${"%.4f".format(res.averageNoiseFloorRms)} RMS)",
                        style = MaterialTheme.typography.bodyMedium,
                        color = FinderEmerald,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = res.grade.guidance,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                Button(
                    onClick = {
                        if (!perms.hasMicrophone) onOpenPermissions() else viewModel.startRoomCalibration()
                    },
                    enabled = !isCalibrating,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (isCalibrating) "Calibrating..." else "Run 3-Second Room Calibration")
                }
            }
        }

        // Live Clap Test Mode
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Live clap test mode", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Verify your clap pattern and inspect live feedback without sounding the full alarm.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                if (isTesting) {
                    LinearProgressIndicator(
                        progress = { (listening.liveRms * 3.5).toFloat().coerceIn(0f, 1f) },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(10.dp),
                        color = FinderEmerald
                    )
                    Text(
                        text = listening.lastStatusMessage,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = FinderEmerald
                    )
                    Text(
                        text = "Progress: ${listening.activeClapCount}/${config.pattern.requiredClaps} claps • Floor: ${"%.4f".format(listening.noiseFloorRms)}",
                        style = MaterialTheme.typography.labelMedium
                    )
                }

                OutlinedButton(
                    onClick = {
                        if (!perms.hasMicrophone) onOpenPermissions() else viewModel.toggleTestMode()
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (isTesting) "Stop Test Mode" else "Start Live Clap Test")
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
    }
}

@Composable
private fun TriggerToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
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
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
