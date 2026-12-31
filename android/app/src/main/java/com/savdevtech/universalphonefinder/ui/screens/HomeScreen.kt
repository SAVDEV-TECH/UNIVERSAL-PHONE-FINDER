package com.savdevtech.universalphonefinder.ui.screens

import android.Manifest
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.location.GlobalLocationHelper
import com.savdevtech.universalphonefinder.service.ListeningMode
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.components.LematinhoProfileChip
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald
import com.savdevtech.universalphonefinder.ui.theme.FinderPurple

/**
 * Production Android Home Dashboard (v7.1):
 * - Header with Lematinho profile picture AT THE FRONT + name AT THE BACK
 * - Real-time Device Health %, Battery, Network & Local Tracker Mode quick controls
 * - 1-Tap Don't-Touch Anti-Theft Guard, 1-Tap Emergency SOS & Worldwide Global GPS Tracking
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
    val context = LocalContext.current
    val listening by viewModel.listeningState.collectAsState()
    val health by viewModel.deviceHealth.collectAsState()
    val displayName by viewModel.displayName.collectAsState()
    val notifications by viewModel.notifications.collectAsState()
    val antiTheft by viewModel.antiTheftState.collectAsState()
    val lastGlobalFix by viewModel.lastGlobalFix.collectAsState()
    val globalStatus by viewModel.globalStatusBanner.collectAsState()
    val unreadCount = notifications.count { it.unread }
    val isFindActive = listening.mode == ListeningMode.FIND_MODE
    var pendingLocationAction by remember { mutableStateOf<String?>(null) }

    val locationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { result ->
        val granted = result[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            result[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) {
            if (pendingLocationAction == "sos") {
                viewModel.triggerEmergencySos(context)
            } else if (pendingLocationAction == "locate") {
                viewModel.locatePhoneWorldwide()
            }
        }
        pendingLocationAction = null
    }

    fun requestLocationThen(action: String) {
        if (GlobalLocationHelper.hasLocationPermission(context)) {
            if (action == "sos") viewModel.triggerEmergencySos(context) else viewModel.locatePhoneWorldwide()
        } else {
            pendingLocationAction = action
            locationPermissionLauncher.launch(
                arrayOf(
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                )
            )
        }
    }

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

        // Greeting + Device Health + Quick Tracker Hero Card
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                val simInfo = remember(health) {
                    com.savdevtech.universalphonefinder.security.SimAndOfflineMonitor.inspect(context)
                }
                Text("UNIVERSAL PHONE TRACKER v8.0 • DEVICE HEALTH ${health.healthScorePercent}%", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                Text("Hey, $displayName", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(
                    "${health.manufacturer} ${health.model} • Battery ${health.batteryPercent}% • ${simInfo.simStateLabel} • ${simInfo.transportLabel}",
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

        // v8.0 1-Tap Protection, Car Travel & Worldwide GPS Card
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = if (antiTheft.triggeredReason != null) {
                CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
            } else {
                CardDefaults.cardColors()
            }
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "1-TAP PROTECTION, CAR TRAVEL & WORLDWIDE GPS",
                    style = MaterialTheme.typography.labelMedium,
                    color = if (antiTheft.triggeredReason != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.Bold
                )
                if (antiTheft.triggeredReason != null) {
                    Text(
                        "ALARM TRIGGERED: ${antiTheft.triggeredReason}",
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.error
                    )
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { viewModel.toggleAntiTheftGuard() },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (antiTheft.isActiveOrArming) FinderAlertRed else FinderPurple
                        ),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(
                            when {
                                antiTheft.triggeredReason != null -> "DISARM ALARM"
                                antiTheft.countdownSeconds > 0 -> "Arming (${antiTheft.countdownSeconds}s)..."
                                antiTheft.armed -> "Disarm Shield"
                                else -> "Don't-Touch Alarm"
                            },
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Button(
                        onClick = { requestLocationThen("sos") },
                        colors = ButtonDefaults.buttonColors(containerColor = FinderAlertRed),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Emergency SOS", fontWeight = FontWeight.Bold)
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { requestLocationThen("locate") },
                        colors = ButtonDefaults.buttonColors(containerColor = FinderEmerald),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Locate Worldwide", fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = {
                            val targetUrl = lastGlobalFix?.googleMapsUrl ?: "https://universal-phone-tracker.cloud.run"
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl)))
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(if (lastGlobalFix != null) "Open Maps Pin" else "Car & Friend Map")
                    }
                }
                Text(
                    text = globalStatus ?: when {
                        antiTheft.armed -> "ARMED — Loud siren fires if anyone grabs or unplugs your phone."
                        lastGlobalFix != null -> "Worldwide GPS synced: ${lastGlobalFix!!.label} (trackable from any country)"
                        else -> "Works in any country, anytime over GPS + Wi-Fi/Mobile Data."
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        // Complete Production Modules Hub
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
