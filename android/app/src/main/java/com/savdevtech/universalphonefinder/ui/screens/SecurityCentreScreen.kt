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
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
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
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * Advanced Security Centre (Image 7):
 * 2FA, Secure Pairing & Expiring 6-Digit Codes, Device Approval Notifications,
 * Session Management & Remote Sign-Out, Device Access Revocation, Rate Limiting,
 * Encrypted Communication, Audit Logs, Suspicious Login Alerts, and Account Deletion.
 */
@Composable
fun SecurityCentreScreen(
    viewModel: FinderViewModel,
    onOpenNotifications: () -> Unit,
    onOpenPairing: () -> Unit
) {
    val sec by viewModel.securityCentre.collectAsState()
    val companion by viewModel.companion.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("Security Centre", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text(
            "Authentication, active session control, cryptographic pairing safeguards, audit trails, and permanent account deletion.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        // Authentication & Alert Controls
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("AUTHENTICATION & PROTECTION", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                SecToggle("Two-Factor Authentication (2FA)", "Require 6-digit verification on new logins", sec.twoFactorEnabled) {
                    viewModel.toggleTwoFactor(it)
                }
                SecToggle("Device Approval Notifications", "Alert immediately when a new phone requests pairing", sec.deviceApprovalNotifications) {
                    viewModel.toggleApprovalNotifications(it)
                }
                SecToggle("Suspicious Login Alerts", "Warn on unrecognized sign-in attempts", sec.suspiciousLoginAlerts) {
                    viewModel.toggleSuspiciousLoginAlerts(it)
                }
            }
        }

        // Built-in Cryptographic Guarantees
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("ACTIVE SECURITY SAFEGUARDS", style = MaterialTheme.typography.labelMedium, color = FinderEmerald, fontWeight = FontWeight.Bold)
                Text("• Secure device pairing: 6-digit CSPRNG expiring one-time codes", style = MaterialTheme.typography.bodySmall)
                Text("• Encrypted communication: HTTPS/TLS + HMAC-SHA256 signed command acks", style = MaterialTheme.typography.bodySmall)
                Text("• Rate limiting: 15-second anti-harassment cooldown & brute-force lockout", style = MaterialTheme.typography.bodySmall)
                Text("• Zero ambient audio storage: DSP runs 100% locally in memory", style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                    OutlinedButton(onClick = onOpenPairing) { Text("Manage Paired Links") }
                    OutlinedButton(onClick = onOpenNotifications) { Text("View Audit Logs") }
                }
            }
        }

        // Session Management & Remote Account Sign-Out
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("SESSION MANAGEMENT & REMOTE SIGN-OUT", style = MaterialTheme.typography.labelMedium, color = FinderCyan, fontWeight = FontWeight.Bold)
                sec.activeSessions.forEach { s ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(s.deviceName, fontWeight = FontWeight.SemiBold)
                            Text("${s.platform} • ${s.locationHint} • ${s.lastActive}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (s.isCurrent) {
                            Text("This Phone", style = MaterialTheme.typography.labelMedium, color = FinderEmerald, fontWeight = FontWeight.Bold)
                        } else {
                            OutlinedButton(onClick = { viewModel.remoteSignOutSession(s.id) }) {
                                Text("Sign Out")
                            }
                        }
                    }
                }
            }
        }

        // Privacy Export & Permanent Account Deletion
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("DATA CONTROL & ACCOUNT DELETION", style = MaterialTheme.typography.labelMedium, color = FinderAlertRed, fontWeight = FontWeight.Bold)
                OutlinedButton(
                    onClick = { viewModel.exportAllPrivacyData() },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Export Privacy-Safe Audit JSON")
                }
                companion.exportedJsonPreview?.let { json ->
                    Text(json.take(400), style = MaterialTheme.typography.bodySmall)
                }
                Button(
                    onClick = { viewModel.deleteAccountAndLocalData() },
                    colors = ButtonDefaults.buttonColors(containerColor = FinderAlertRed),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Permanently Delete Account & Wipe Data")
                }
            }
        }
    }
}

@Composable
private fun SecToggle(title: String, subtitle: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.SemiBold)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = checked, onCheckedChange = onChange)
    }
}
