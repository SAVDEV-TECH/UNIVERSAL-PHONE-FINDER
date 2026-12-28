package com.savdevtech.universalphonefinder.ui.screens

import android.os.Build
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * Screen 6 — My Devices (Product Plan Section 11, 13 & FR-07 / FR-09):
 * Optional companion account sign-in, device registration, paired-device list,
 * and remote Find command trigger with honest delivery/offline status.
 */
@Composable
fun MyDevicesScreen(
    viewModel: FinderViewModel,
    onOpenPairDevice: () -> Unit
) {
    val state by viewModel.companion.collectAsState()
    val session = state.session

    var apiUrl by remember(session.apiBaseUrl) { mutableStateOf(session.apiBaseUrl) }
    var email by remember { mutableStateOf(session.accountEmail) }
    var password by remember { mutableStateOf("") }
    var deviceName by remember { mutableStateOf("${Build.MANUFACTURER} ${Build.MODEL}") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "My Devices & Companion Find",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold
        )
        Text(
            text = "Optional: sign in and pair trusted devices to trigger a loud Find alert remotely. Push delivery is best-effort and shows honest status when offline.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        state.feedbackMessage?.let { msg ->
            Card(colors = CardDefaults.cardColors(containerColor = FinderEmerald.copy(alpha = 0.14f))) {
                Text(
                    text = msg,
                    modifier = Modifier.padding(12.dp),
                    color = FinderEmerald,
                    fontWeight = FontWeight.Medium
                )
            }
        }
        state.errorMessage?.let { err ->
            Card(colors = CardDefaults.cardColors(containerColor = FinderAlertRed.copy(alpha = 0.14f))) {
                Text(
                    text = err,
                    modifier = Modifier.padding(12.dp),
                    color = FinderAlertRed,
                    fontWeight = FontWeight.Medium
                )
            }
        }

        if (!session.isSignedIn) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Companion Backend Sign-In", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    OutlinedTextField(
                        value = apiUrl,
                        onValueChange = {
                            apiUrl = it
                            viewModel.updateApiBaseUrl(it)
                        },
                        label = { Text("Backend API URL") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = email,
                        onValueChange = { email = it },
                        label = { Text("Email or phone") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Password (8+ chars)") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Button(
                            onClick = { viewModel.signInOrRegister(false, email, password) },
                            enabled = !state.isBusy && email.isNotBlank() && password.length >= 8,
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("Sign In")
                        }
                        OutlinedButton(
                            onClick = { viewModel.signInOrRegister(true, email, password) },
                            enabled = !state.isBusy && email.isNotBlank() && password.length >= 8,
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("Create Account")
                        }
                    }
                }
            }
        } else {
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Signed in as ${session.accountEmail}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    if (!session.isDeviceRegistered) {
                        OutlinedTextField(
                            value = deviceName,
                            onValueChange = { deviceName = it },
                            label = { Text("Name for this phone") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(
                            onClick = { viewModel.registerThisDevice(deviceName) },
                            enabled = !state.isBusy,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Register This Device")
                        }
                    } else {
                        Text(
                            text = "This device: ${session.registeredDeviceName} (${session.registeredDeviceId.take(8)}...)",
                            style = MaterialTheme.typography.bodySmall,
                            color = FinderEmerald
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = onOpenPairDevice,
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Pair a Device")
                            }
                            OutlinedButton(
                                onClick = { viewModel.refreshCompanionData() },
                                enabled = !state.isBusy,
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Refresh")
                            }
                        }
                    }
                }
            }

            Text("Registered Devices (${state.devices.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)

            if (state.devices.isEmpty()) {
                Text(
                    "No devices registered yet.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                state.devices.forEach { dev ->
                    val isSelf = dev.id == session.registeredDeviceId
                    val isLinked = state.links.any { l ->
                        l.status == "active" && (
                            (l.deviceId == dev.id && l.linkedDeviceId == session.registeredDeviceId) ||
                                (l.linkedDeviceId == dev.id && l.deviceId == session.registeredDeviceId)
                            )
                    }
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = dev.deviceName + if (isSelf) " (This phone)" else "",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = dev.platform.uppercase(),
                                    style = MaterialTheme.typography.labelSmall
                                )
                            }
                            Text(
                                text = "ID: ${dev.id} • Last seen: ${dev.lastSeenAt}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Text(
                                text = "Push token: ${if (dev.hasPushToken) "Registered" else "Offline / not set"} • Pairing: ${if (isSelf) "Local" else if (isLinked) "Trusted" else "Not paired"}",
                                style = MaterialTheme.typography.bodySmall
                            )
                            if (!isSelf && session.isDeviceRegistered) {
                                Button(
                                    onClick = { viewModel.sendRemoteFindCommand(dev.id, includeTorch = false) },
                                    enabled = isLinked && !state.isBusy,
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(if (isLinked) "Send Find Alert" else "Pair device first to send Find")
                                }
                            }
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
    }
}
