package com.savdevtech.universalphonefinder.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.data.AppThemeMode
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.components.LematinhoProfileChip
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan

/**
 * Settings screen (Image 10): Account profile (Lematinho + permanent File Manager avatar),
 * Theme (System/Dark/Light), Custom Alarm Profiles, Permissions, and Security shortcuts.
 */
@Composable
fun SettingsScreen(
    viewModel: FinderViewModel,
    onOpenSecurity: () -> Unit,
    onOpenDiagnostics: () -> Unit,
    onOpenAlertSettings: () -> Unit,
    onReplayOnboarding: () -> Unit
) {
    val themeMode by viewModel.themeMode.collectAsState()
    val profiles by viewModel.alarmProfiles.collectAsState()
    val activeProfileId by viewModel.activeAlarmProfileId.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("Settings", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text("Account, themes, alarm profiles & support", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

        // Profile Card (tap avatar to pick from File Manager)
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("PROFILE", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                LematinhoProfileChip(viewModel = viewModel, avatarSize = 48.dp)
                Text(
                    "Tap your profile picture anytime to choose a new photo from your File Manager. Your built-in portrait is saved permanently.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        // Theme Switcher
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("APPEARANCE THEME", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AppThemeMode.entries.forEach { mode ->
                        FilterChip(
                            selected = themeMode == mode,
                            onClick = { viewModel.setThemeMode(mode) },
                            label = { Text(mode.label) }
                        )
                    }
                }
            }
        }

        // Custom Alarm Profiles
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("CUSTOM ALARM PROFILES", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                profiles.forEach { p ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(p.name, fontWeight = FontWeight.SemiBold)
                            Text("${p.soundName} • ${p.volumePercent}% vol • ${p.durationSeconds}s", style = MaterialTheme.typography.bodySmall)
                        }
                        FilterChip(
                            selected = activeProfileId == p.id,
                            onClick = { viewModel.selectAlarmProfile(p.id) },
                            label = { Text(if (activeProfileId == p.id) "Active" else "Select") }
                        )
                    }
                }
                OutlinedButton(onClick = onOpenAlertSettings, modifier = Modifier.fillMaxWidth()) {
                    Text("Fine-Tune Alert Sound, Vibration & Torch")
                }
            }
        }

        // Shortcuts
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("SECURITY & SUPPORT", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                OutlinedButton(onClick = onOpenSecurity, modifier = Modifier.fillMaxWidth()) {
                    Text("Open Security Centre (2FA, Sessions & Deletion)")
                }
                OutlinedButton(onClick = onOpenDiagnostics, modifier = Modifier.fillMaxWidth()) {
                    Text("Open System Diagnostics & OEM Battery Health")
                }
                OutlinedButton(onClick = onReplayOnboarding, modifier = Modifier.fillMaxWidth()) {
                    Text("Replay 10-Step Setup Guide")
                }
                Text(
                    "Universal Phone Tracker v7.1.0 (Build 12)",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}
