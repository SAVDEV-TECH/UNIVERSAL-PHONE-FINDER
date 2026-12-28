package com.savdevtech.universalphonefinder.ui.screens

import android.content.Intent
import android.net.Uri
import android.provider.Settings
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
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.data.AppThemeMode
import com.savdevtech.universalphonefinder.service.ListeningMode
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * Screen 9 — Privacy & Security (Product Plan Section 12, 13 & FR-10):
 * Live listening indicator, theme appearance, permission revocation shortcut,
 * trusted devices summary, privacy-safe data export, and account/local data deletion.
 */
@Composable
fun PrivacySecurityScreen(
    viewModel: FinderViewModel,
    onOpenPermissions: () -> Unit,
    onOpenPairDevice: () -> Unit
) {
    val context = LocalContext.current
    val listening by viewModel.listeningState.collectAsState()
    val perms by viewModel.permissions.collectAsState()
    val companion by viewModel.companion.collectAsState()
    val themeMode by viewModel.themeMode.collectAsState()

    val micActiveNow = listening.mode != ListeningMode.IDLE

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "Privacy, Appearance & Security",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold
        )

        // Appearance (Light / Dark / System)
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("App theme", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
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

        // Live Microphone Indicator Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Microphone status", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    text = if (micActiveNow) "ACTIVE (${listening.mode.name}) — processing short local frames only" else "INACTIVE — microphone is closed",
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (micActiveNow) FinderEmerald else MaterialTheme.colorScheme.onSurfaceVariant,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = "This app never records, saves, or transmits ambient audio. No stealth listening or background tracking is implemented.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (micActiveNow) {
                    Button(
                        onClick = { viewModel.stopAllListening() },
                        colors = ButtonDefaults.buttonColors(containerColor = FinderAlertRed),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Stop Microphone Immediately")
                    }
                }
            }
        }

        // Permissions & Revocation
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Permissions control", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text("Microphone: ${if (perms.hasMicrophone) "Granted" else "Denied / Revoked"}", style = MaterialTheme.typography.bodyMedium)
                Text("Notifications: ${if (perms.hasNotifications) "Allowed" else "Disabled"}", style = MaterialTheme.typography.bodyMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = onOpenPermissions, modifier = Modifier.weight(1f)) {
                        Text("Setup Checklist")
                    }
                    OutlinedButton(
                        onClick = {
                            val intent = Intent(
                                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.fromParts("package", context.packageName, null)
                            )
                            context.startActivity(intent)
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Android Settings")
                    }
                }
            }
        }

        // Trusted Devices Summary
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val activeLinks = companion.links.count { it.status == "active" }
                Text("Trusted companion devices", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text("Active trusted links: $activeLinks", style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(onClick = onOpenPairDevice, modifier = Modifier.fillMaxWidth()) {
                    Text("Manage or Revoke Trusted Devices")
                }
            }
        }

        // Data Export & Account Deletion (FR-10)
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Your data (FR-10)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                OutlinedButton(
                    onClick = { viewModel.exportAllPrivacyData() },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Export Privacy-Safe Data (JSON)")
                }

                companion.exportedJsonPreview?.let { json ->
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                        Text(
                            text = json.take(1500),
                            modifier = Modifier.padding(10.dp),
                            style = MaterialTheme.typography.labelSmall
                        )
                    }
                }

                Button(
                    onClick = { viewModel.deleteAccountAndLocalData() },
                    colors = ButtonDefaults.buttonColors(containerColor = FinderAlertRed),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Delete Account & Wipe All Local Data")
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
    }
}
