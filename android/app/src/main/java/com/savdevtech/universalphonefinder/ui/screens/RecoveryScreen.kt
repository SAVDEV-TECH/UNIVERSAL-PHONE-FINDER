package com.savdevtech.universalphonefinder.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderAmber
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

@Composable
fun RecoveryScreen(viewModel: FinderViewModel) {
    val context = LocalContext.current
    val lostMode by viewModel.lostMode.collectAsState()
    val health by viewModel.deviceHealth.collectAsState()
    val security by viewModel.securityCentre.collectAsState()
    val zones by viewModel.trustedZones.collectAsState()

    var draftMsg by remember(lostMode.recoveryMessage) { mutableStateOf(lostMode.recoveryMessage) }
    var draftPhone by remember(lostMode.ownerCallbackPhone) { mutableStateOf(lostMode.ownerCallbackPhone) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("Lost Phone Recovery", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text(
            "Dedicated Lost Phone Mode, Last Known offline info, Opt-in Trusted Location Alerts, and official OS escalation.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        // Lost Phone Mode Console + Lock Screen Preview
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("LOST PHONE MODE", style = MaterialTheme.typography.labelMedium, color = FinderAlertRed, fontWeight = FontWeight.Bold)
                        Text(if (lostMode.enabled) "Active — Recovery Locked" else "Standby", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    }
                    Switch(
                        checked = lostMode.enabled,
                        onCheckedChange = {
                            viewModel.updateLostMode(enabled = it, recoveryMessage = draftMsg, ownerPhone = draftPhone)
                        }
                    )
                }

                // Live dark phone lock-screen preview
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(Color(0xFF070A0F))
                        .padding(18.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("LOCK SCREEN RECOVERY PREVIEW", style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8))
                        Text(draftMsg, color = Color.White, textAlign = TextAlign.Center, fontWeight = FontWeight.SemiBold)
                        Box(
                            modifier = Modifier
                                .size(48.dp)
                                .clip(CircleShape)
                                .background(FinderEmerald),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Default.Call, contentDescription = "Call Owner", tint = Color.White)
                        }
                        Text("CALL OWNER • $draftPhone", style = MaterialTheme.typography.labelMedium, color = FinderEmerald)
                    }
                }

                OutlinedTextField(
                    value = draftMsg,
                    onValueChange = { draftMsg = it },
                    label = { Text("Recovery Message") },
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = draftPhone,
                    onValueChange = { draftPhone = it },
                    label = { Text("Owner Callback Phone") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Notify Lematinho when phone reconnects", style = MaterialTheme.typography.bodyMedium)
                    Switch(
                        checked = lostMode.notifyOnReconnect,
                        onCheckedChange = { viewModel.updateLostMode(notifyOnReconnect = it) }
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { viewModel.updateLostMode(enabled = true, recoveryMessage = draftMsg, ownerPhone = draftPhone) },
                        colors = ButtonDefaults.buttonColors(containerColor = FinderAlertRed)
                    ) { Text("Save Lost Mode") }
                    OutlinedButton(onClick = { viewModel.triggerQuickTestAlert() }) { Text("Ring Alarm") }
                }
            }
        }

        // Last Known Device Snapshot (Distinct from Live)
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = if (health.isOnline) "LIVE TELEMETRY SNAPSHOT" else "LAST KNOWN SNAPSHOT (OFFLINE)",
                    style = MaterialTheme.typography.labelMedium,
                    color = if (health.isOnline) FinderEmerald else FinderAmber,
                    fontWeight = FontWeight.Bold
                )
                Text("Phone Model: ${health.manufacturer} ${health.model} (${health.androidVersion})")
                Text("Last Reported Battery: ${health.batteryPercent}% (${if (health.isCharging) "Charging" else "Discharging"})")
                Text("Last Known Network: ${health.networkLabel}")
                Text("Last Known Location: ${lostMode.lastKnownLocationHint}")
            }
        }

        // Opt-In Trusted Location Alerts
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Trusted Location Alerts", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text("Requires explicit location-sharing consent.", style = MaterialTheme.typography.bodySmall)
                    }
                    Switch(
                        checked = security.locationSharingConsent,
                        onCheckedChange = { viewModel.toggleLocationSharingConsent(it) }
                    )
                }
                zones.forEach { z ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("${z.name} (${z.radiusMeters}m)", fontWeight = FontWeight.SemiBold)
                            Text(
                                if (security.locationSharingConsent) z.statusLabel else "Consent required",
                                style = MaterialTheme.typography.bodySmall,
                                color = if (security.locationSharingConsent) FinderCyan else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Leave", style = MaterialTheme.typography.labelSmall)
                            Switch(
                                checked = z.notifyOnLeave && security.locationSharingConsent,
                                enabled = security.locationSharingConsent,
                                onCheckedChange = { viewModel.toggleZoneAlerts(z.id, onLeave = it) }
                            )
                        }
                    }
                }
            }
        }

        // Honest OS Escalation
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Official OS Recovery Escalation", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text("If a phone is switched off or stolen outside nearby range, escalate to official OS recovery tools:", style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/android/find")))
                    }) { Text("Google Find My Device") }
                    OutlinedButton(onClick = {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.icloud.com/find")))
                    }) { Text("Apple Find My") }
                }
            }
        }
    }
}
