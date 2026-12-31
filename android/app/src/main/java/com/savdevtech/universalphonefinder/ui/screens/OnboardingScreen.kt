package com.savdevtech.universalphonefinder.ui.screens

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.PhonelinkLock
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * Professional 10-step guided onboarding (Images 5 & 6):
 * 1. Welcome  2. Create Account  3. Verify Auth/OTP  4. Register Phone  5. Name Device
 * 6. Mic Permission  7. Notification Permission  8. Optional Location  9. Test Local Alarm  10. Pair Device
 */
@Composable
fun OnboardingScreen(
    viewModel: FinderViewModel,
    onFinishToHome: () -> Unit,
    onFinishToPair: () -> Unit
) {
    var step by rememberSaveable { mutableIntStateOf(1) }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var otpCode by rememberSaveable { mutableStateOf("") }
    var deviceName by rememberSaveable { mutableStateOf("${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}") }

    val perms by viewModel.permissions.collectAsState()
    val alertState by viewModel.alertState.collectAsState()
    val security by viewModel.securityCentre.collectAsState()
    val companion by viewModel.companion.collectAsState()

    val micLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        viewModel.refreshPermissions()
    }
    val notifLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        viewModel.refreshPermissions()
    }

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
                text = "Step $step of 10",
                style = MaterialTheme.typography.labelLarge,
                color = FinderCyan,
                fontWeight = FontWeight.Bold
            )
            TextButton(onClick = {
                viewModel.completeOnboarding()
                onFinishToHome()
            }) {
                Text("Skip to Dashboard")
            }
        }

        LinearProgressIndicator(
            progress = { step / 10f },
            modifier = Modifier.fillMaxWidth()
        )

        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(
                modifier = Modifier.padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                when (step) {
                    1 -> {
                        Icon(Icons.Default.PhonelinkLock, contentDescription = null, tint = FinderCyan)
                        Text("Welcome to Universal Phone Tracker v8.1", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text(
                            "Find misplaced Android phones instantly with 100% on-device sound detection (Clap, Whistle, Finger Snap) and secure remote ringing across all your trusted devices.",
                            style = MaterialTheme.typography.bodyMedium
                        )
                        Text(
                            "Zero ambient audio is ever recorded or uploaded.",
                            style = MaterialTheme.typography.labelMedium,
                            color = FinderEmerald
                        )
                    }
                    2 -> {
                        Icon(Icons.Default.Security, contentDescription = null, tint = FinderCyan)
                        Text("Create or Sign In to Your Account", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("Your account connects multiple phones (Infinix, Tecno, Samsung, Pixel) and protects remote ringing.", style = MaterialTheme.typography.bodyMedium)
                        OutlinedTextField(
                            value = email,
                            onValueChange = { email = it },
                            label = { Text("Email or Phone") },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true
                        )
                        OutlinedTextField(
                            value = password,
                            onValueChange = { password = it },
                            label = { Text("Password (8+ characters)") },
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { viewModel.signInOrRegister(isRegister = true, emailOrPhone = email, password = password) },
                                enabled = email.isNotBlank() && password.length >= 8 && !companion.isBusy
                            ) { Text("Create Account") }
                            OutlinedButton(
                                onClick = { viewModel.signInOrRegister(isRegister = false, emailOrPhone = email, password = password) },
                                enabled = email.isNotBlank() && password.length >= 8 && !companion.isBusy
                            ) { Text("Sign In") }
                        }
                        companion.feedbackMessage?.let { Text(it, color = FinderEmerald) }
                        companion.errorMessage?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    }
                    3 -> {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = FinderCyan)
                        Text("Verify Authentication & 2FA", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("Verify your email or enable Two-Factor Authentication (2FA) to protect your devices from unauthorized remote ringing.", style = MaterialTheme.typography.bodyMedium)
                        OutlinedTextField(
                            value = otpCode,
                            onValueChange = { if (it.length <= 6) otpCode = it },
                            label = { Text("6-Digit Verification Code (optional in local mode)") },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Enable Two-Factor Auth (2FA)", fontWeight = FontWeight.SemiBold)
                            Switch(checked = security.twoFactorEnabled, onCheckedChange = { viewModel.toggleTwoFactor(it) })
                        }
                    }
                    4 -> {
                        Icon(Icons.Default.Smartphone, contentDescription = null, tint = FinderCyan)
                        Text("Register This Phone", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("Detected Hardware: ${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL} (Android ${Build.VERSION.RELEASE}).", style = MaterialTheme.typography.bodyMedium)
                        Text("Registering binds a cryptographic per-device HMAC secret so only your approved devices can ring this phone.", style = MaterialTheme.typography.bodySmall)
                        if (companion.session.isSignedIn) {
                            Button(onClick = { viewModel.registerThisDevice(deviceName) }) {
                                Text(if (companion.session.isDeviceRegistered) "Registered ✓" else "Register Now")
                            }
                        } else {
                            Text("Local-only mode active — you can register online anytime in My Devices.", color = FinderEmerald, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    5 -> {
                        Icon(Icons.Default.Smartphone, contentDescription = null, tint = FinderCyan)
                        Text("Give This Device a Name", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("Pick a friendly label so you can recognize this phone immediately in your Multi-device Control Centre.", style = MaterialTheme.typography.bodyMedium)
                        OutlinedTextField(
                            value = deviceName,
                            onValueChange = { deviceName = it },
                            label = { Text("Device Name (e.g. Lematinho's Tecno Spark)") },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true
                        )
                    }
                    6 -> {
                        Icon(Icons.Default.Mic, contentDescription = null, tint = FinderCyan)
                        Text("Microphone Permission", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("Used ONLY while you explicitly turn on Tracker Mode to detect claps, whistles, or finger snaps locally on this phone. Zero audio is saved or transmitted.", style = MaterialTheme.typography.bodyMedium)
                        Button(
                            onClick = { micLauncher.launch(Manifest.permission.RECORD_AUDIO) },
                            enabled = !perms.hasMicrophone
                        ) {
                            Text(if (perms.hasMicrophone) "Microphone Granted ✓" else "Allow Microphone")
                        }
                    }
                    7 -> {
                        Icon(Icons.Default.Notifications, contentDescription = null, tint = FinderCyan)
                        Text("Notification Permission", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("Shows a transparent status bar indicator with a 1-tap Stop button whenever Tracker Mode is listening, and delivers Remote Ring alerts reliably.", style = MaterialTheme.typography.bodyMedium)
                        Button(
                            onClick = {
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                    notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                                }
                            },
                            enabled = !perms.hasNotifications
                        ) {
                            Text(if (perms.hasNotifications) "Notifications Granted ✓" else "Allow Notifications")
                        }
                    }
                    8 -> {
                        Icon(Icons.Default.LocationOn, contentDescription = null, tint = FinderCyan)
                        Text("Optional Location Sharing", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("Strictly opt-in. Enable only if you want Last Known Location snapshots and Trusted Location Zone enter/leave alerts for your own phone.", style = MaterialTheme.typography.bodyMedium)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Enable Opt-In Location Sharing", fontWeight = FontWeight.SemiBold)
                            Switch(checked = security.locationSharingConsent, onCheckedChange = { viewModel.toggleLocationSharingConsent(it) })
                        }
                    }
                    9 -> {
                        Icon(Icons.Default.Notifications, contentDescription = null, tint = FinderCyan)
                        Text("Test the Local Phone Alarm", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("Verify that your speaker, vibration motor, and flashlight work loudly right now before you ever misplace your phone.", style = MaterialTheme.typography.bodyMedium)
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(onClick = { viewModel.triggerQuickTestAlert() }) {
                                Text("Ring Test Alarm")
                            }
                            if (alertState.isActive) {
                                OutlinedButton(onClick = { viewModel.stopAlert() }) {
                                    Text("Stop Alarm")
                                }
                            }
                        }
                    }
                    10 -> {
                        Icon(Icons.Default.QrCode2, contentDescription = null, tint = FinderCyan)
                        Text("Pair Another Device", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text("You're all set! Pair a second phone (Infinix, Tecno, Samsung, Pixel) or your browser via QR code & 6-digit code, or open the Home Dashboard.", style = MaterialTheme.typography.bodyMedium)
                        Button(
                            onClick = {
                                viewModel.completeOnboarding()
                                onFinishToPair()
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Pair a Device with QR Code")
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            if (step > 1) {
                OutlinedButton(onClick = { step -= 1 }) { Text("Back") }
            } else {
                Spacer(modifier = Modifier.height(1.dp))
            }

            if (step < 10) {
                Button(onClick = { step += 1 }) { Text("Next") }
            } else {
                Button(onClick = {
                    viewModel.completeOnboarding()
                    onFinishToHome()
                }) { Text("Open Home Dashboard") }
            }
        }
    }
}
