package com.savdevtech.universalphonefinder.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.HealthAndSafety
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.service.ListeningMode
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.components.LematinhoProfileChip
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald
import com.savdevtech.universalphonefinder.ui.theme.FinderPurple

/**
 * Production Android Home Dashboard (Images 1, 9, 10):
 * - Header with Lematinho profile picture AT THE FRONT + name AT THE BACK
 * - Real-time Device Health %, Battery, Network & Local Find Mode quick controls
 * - Complete 11-module production architecture launcher
 */
@Composable
fun HomeScreen(
    viewModel: FinderViewModel,
    onOpenPermissions: () -> Unit,
    onOpenAlertSettings: () -> Unit,
    onOpenTriggerSetup: () -> Unit,
    onOpenPairDevice: () -> Unit,
    onOpenRecovery: () -> Unit,
    onOpenAutomation: () -> Unit,
    onOpenTrustedPeople: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenDiagnostics: () -> Unit,
    onOpenSecurity: () -> Unit,
    onOpenSettings: () -> Unit
) {
    val listening by viewModel.listeningState.collectAsState()
    val health by viewModel.deviceHealth.collectAsState()
    val displayName by viewModel.displayName.collectAsState()
    val notifications by viewModel.notifications.collectAsState()
    val unreadCount = notifications.count { it.unread }
    val isFindActive = listening.mode == ListeningMode.FIND_MODE

    LaunchedEffect(Unit) {
        viewModel.refreshDeviceHealth()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Top Header: Universal Phone Tracker + Profile Picture at Front / Lematinho at Back + Notifications
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            LematinhoProfileChip(viewModel = viewModel, avatarSize = 40.dp)
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onOpenNotifications) {
                    Icon(
                        Icons.Default.Notifications,
                        contentDescription = "Notification Centre ($unreadCount unread)",
                        tint = if (unreadCount > 0) FinderCyan else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                IconButton(onClick = onOpenSettings) {
                    Icon(Icons.Default.Settings, contentDescription = "Settings")
                }
            }
        }

        // Greeting + Device Health + Quick Find Hero Card
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("UNIVERSAL PHONE TRACKER v6.3 • DEVICE HEALTH ${health.healthScorePercent}%", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                Text("Hey, $displayName", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(
                    "${health.manufacturer} ${health.model} • Battery ${health.batteryPercent}% • ${health.networkLabel}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                LinearProgressIndicator(
                    progress = { health.healthScorePercent / 100f },
                    modifier = Modifier.fillMaxWidth(),
                    color = MaterialTheme.colorScheme.tertiary
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { viewModel.toggleFindMode() },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (isFindActive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
                        ),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(if (isFindActive) "Stop Tracker Mode" else "Start Tracker Mode", fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = { viewModel.triggerQuickTestAlert() },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Quick Ring")
                    }
                }
                Text(
                    text = if (isFindActive) "Listening locally (Clap / Whistle / Snap) • 0 audio stored" else "Tracker Mode standby • Tap Start Tracker Mode anytime",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (isFindActive) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        // Complete Production Modules Hub (Images 9 & 10)
        Text("Universal Phone Tracker Modules", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            ModuleTile(
                title = "Device Pairing",
                subtitle = "QR & 6-digit code",
                icon = Icons.Default.QrCode2,
                onClick = onOpenPairDevice,
                modifier = Modifier.weight(1f)
            )
            ModuleTile(
                title = "Lost Recovery",
                subtitle = "Lost Mode & zones",
                icon = Icons.Default.LocationOn,
                onClick = onOpenRecovery,
                modifier = Modifier.weight(1f)
            )
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            ModuleTile(
                title = "Automation",
                subtitle = "When / And / Then",
                icon = Icons.Default.AutoAwesome,
                onClick = onOpenAutomation,
                modifier = Modifier.weight(1f)
            )
            ModuleTile(
                title = "Trusted People",
                subtitle = "Family & emergency",
                icon = Icons.Default.Groups,
                onClick = onOpenTrustedPeople,
                modifier = Modifier.weight(1f)
            )
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            ModuleTile(
                title = "Notifications",
                subtitle = "$unreadCount unread events",
                icon = Icons.Default.Notifications,
                onClick = onOpenNotifications,
                modifier = Modifier.weight(1f)
            )
            ModuleTile(
                title = "Diagnostics",
                subtitle = "Health ${health.healthScorePercent}% & tests",
                icon = Icons.Default.HealthAndSafety,
                onClick = onOpenDiagnostics,
                modifier = Modifier.weight(1f)
            )
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            ModuleTile(
                title = "Security Centre",
                subtitle = "2FA & sessions",
                icon = Icons.Default.Security,
                onClick = onOpenSecurity,
                modifier = Modifier.weight(1f)
            )
            ModuleTile(
                title = "Sound & Alerts",
                subtitle = "DSP & alarm sound",
                icon = Icons.Default.Settings,
                onClick = onOpenTriggerSetup,
                modifier = Modifier.weight(1f)
            )
        }

        // Quick Actions Footer
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = onOpenAlertSettings, modifier = Modifier.weight(1f)) {
                Text("Alarm Settings")
            }
            OutlinedButton(onClick = onOpenPermissions, modifier = Modifier.weight(1f)) {
                Text("OEM Battery Guide")
            }
        }
    }
}

@Composable
private fun ModuleTile(
    title: String,
    subtitle: String,
    icon: ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        modifier = modifier.clickable(onClick = onClick)
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(icon, contentDescription = title, tint = FinderPurple)
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
