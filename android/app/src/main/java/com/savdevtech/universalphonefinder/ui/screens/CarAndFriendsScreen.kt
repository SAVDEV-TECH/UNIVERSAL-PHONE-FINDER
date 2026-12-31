package com.savdevtech.universalphonefinder.ui.screens

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.view.WindowManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.location.GlobalLocationHelper
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * Native Android Car Travel Dashboard & Consent-Based Live Friend Tracker (v8.1).
 * - Keeps screen awake while mounted in a car (FLAG_KEEP_SCREEN_ON)
 * - Displays real live GPS driving speed (km/h) & coordinates
 * - 1-Tap Turn-by-Turn Google Maps Navigation to any place worldwide
 * - Creates & monitors Cloud Firestore Live Friend / Moving-Vehicle Tracking links
 */
@Composable
fun CarAndFriendsScreen(viewModel: FinderViewModel) {
    val context = LocalContext.current
    val carActive by viewModel.carDashboardActive.collectAsState()
    val carSpeed by viewModel.carSpeedKmh.collectAsState()
    val speedLimit by viewModel.carSpeedLimitKmh.collectAsState()
    val overspeedAlert by viewModel.carOverspeedAlert.collectAsState()
    val lastFix by viewModel.lastGlobalFix.collectAsState()
    val carBanner by viewModel.globalStatusBanner.collectAsState()
    val liveTrips by viewModel.liveTrips.collectAsState()
    val companion by viewModel.companion.collectAsState()
    val deviceHealth by viewModel.deviceHealth.collectAsState()

    var destinationQuery by remember { mutableStateOf("") }
    var friendName by remember { mutableStateOf("") }
    var tripPurpose by remember { mutableStateOf("") }

    fun shareToWhatsAppOrChooser(message: String) {
        val waUri = Uri.parse("https://wa.me/?text=${Uri.encode(message)}")
        val waIntent = Intent(Intent.ACTION_VIEW, waUri)
        runCatching { context.startActivity(waIntent) }.onFailure {
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, message)
            }
            context.startActivity(Intent.createChooser(shareIntent, "Send via WhatsApp or SMS"))
        }
    }

    val locLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { result ->
        val granted = result[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            result[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) {
            viewModel.toggleCarDashboardMode()
        }
    }

    // Keep phone screen awake while Car Dashboard Mode is ON
    DisposableEffect(carActive) {
        val window = (context as? Activity)?.window
        if (carActive) {
            window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        onDispose {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    LaunchedEffect(companion.session.isSignedIn) {
        if (companion.session.isSignedIn) {
            viewModel.refreshLiveTrips()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(
            "Car Travel & Live Friends",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold
        )

        // 1. Native Android Car Dashboard, Speed Limit Alert & Turn-by-Turn Navigation Card
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "CAR DASHBOARD MODE & SPEED ALERT (v8.2)",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.Bold
                )
                if (overspeedAlert && speedLimit > 0) {
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = FinderAlertRed.copy(alpha = 0.2f))
                    ) {
                        Text(
                            "⚠️ SPEED ALERT: $carSpeed km/h exceeds your $speedLimit km/h limit — please slow down safely!",
                            modifier = Modifier.padding(12.dp),
                            color = FinderAlertRed,
                            fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Card(
                        modifier = Modifier.weight(1f),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text("LIVE CAR SPEED", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            Text(
                                if (carActive) "$carSpeed km/h" else "Standby",
                                style = MaterialTheme.typography.headlineMedium,
                                color = if (overspeedAlert) FinderAlertRed else MaterialTheme.colorScheme.onSurface,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                    Card(
                        modifier = Modifier.weight(1f),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text("SPEED LIMIT", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            Text(
                                if (speedLimit > 0) "$speedLimit km/h" else "Off",
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(0 to "Off", 60 to "60", 80 to "80", 100 to "100", 120 to "120").forEach { (limitVal, label) ->
                        val selected = speedLimit == limitVal
                        if (selected) {
                            Button(
                                onClick = { viewModel.setCarSpeedLimitKmh(limitVal) },
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(label, maxLines = 1)
                            }
                        } else {
                            OutlinedButton(
                                onClick = { viewModel.setCarSpeedLimitKmh(limitVal) },
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(label, maxLines = 1)
                            }
                        }
                    }
                }

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            if (carActive || GlobalLocationHelper.hasLocationPermission(context)) {
                                viewModel.toggleCarDashboardMode()
                            } else {
                                locLauncher.launch(
                                    arrayOf(
                                        Manifest.permission.ACCESS_FINE_LOCATION,
                                        Manifest.permission.ACCESS_COARSE_LOCATION
                                    )
                                )
                            }
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (carActive) FinderAlertRed else MaterialTheme.colorScheme.primary
                        ),
                        modifier = Modifier.weight(1.4f)
                    ) {
                        Text(
                            if (carActive) "Stop Car Mode" else "Start Car Mode",
                            fontWeight = FontWeight.Bold
                        )
                    }
                    OutlinedButton(
                        onClick = { viewModel.playTestSpeedChime() },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Test Beep")
                    }
                }

                OutlinedTextField(
                    value = destinationQuery,
                    onValueChange = { destinationQuery = it },
                    label = { Text("Where are you driving? (City, Hotel, Office, Airport)") },
                    placeholder = { Text("e.g. Eko Hotel Lagos, Abuja Airport") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            if (destinationQuery.isNotBlank()) {
                                val navUri = Uri.parse("google.navigation:q=${Uri.encode(destinationQuery.trim())}&mode=d")
                                val navIntent = Intent(Intent.ACTION_VIEW, navUri).apply {
                                    setPackage("com.google.android.apps.maps")
                                }
                                runCatching { context.startActivity(navIntent) }.onFailure {
                                    val webUrl = GlobalLocationHelper.buildCarNavigationUrl(destinationQuery)
                                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(webUrl)))
                                }
                            }
                        },
                        enabled = destinationQuery.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(containerColor = FinderEmerald),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Start Turn-by-Turn Nav", fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = {
                            val webUrl = if (destinationQuery.isNotBlank()) {
                                GlobalLocationHelper.buildCarNavigationUrl(destinationQuery)
                            } else {
                                "https://universal-phone-tracker.cloud.run"
                            }
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(webUrl)))
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Open Full Map")
                    }
                }

                if (lastFix != null) {
                    Text(
                        "Current Car GPS: ${lastFix!!.label}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (!carBanner.isNullOrBlank()) {
                    Text(
                        carBanner!!,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
            }
        }

        // 1b. Safe Arrival Check-In & Low-Battery WhatsApp Safety Card (v8.2)
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "SAFE ARRIVAL & LOW-BATTERY WHATSAPP ALERT",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    "1-tap Safe Arrival sends \"I arrived safely\" + your live Google Maps pin on WhatsApp. Low-Battery Alert sends your current battery (${deviceHealth.batteryPercent}%) & last GPS before your phone dies.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (deviceHealth.batteryPercent <= 15) {
                    Text(
                        "⚠️ Battery is low (${deviceHealth.batteryPercent}%) — tap below to send your last GPS on WhatsApp now!",
                        style = MaterialTheme.typography.labelMedium,
                        color = FinderAlertRed,
                        fontWeight = FontWeight.Bold
                    )
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            viewModel.triggerSafeArrivalCheckIn(destinationQuery) { msg ->
                                shareToWhatsAppOrChooser(msg)
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = FinderEmerald),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Safe Arrival", fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = {
                            viewModel.triggerLowBatteryWhatsAppAlert { msg ->
                                shareToWhatsAppOrChooser(msg)
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Low-Battery Alert")
                    }
                }
            }
        }

        // 2. Native Consent-Based Live Friend / Caller & Moving-Vehicle Tracker
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "TRACK FRIEND WHILE CALLING (CAR / HOTEL / OFFICE)",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    "Send a 1-tap Live Track Link on WhatsApp or SMS while calling your friend. Once they tap Share Location (no login needed), watch their live vehicle speed and location right here.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                if (!companion.session.isSignedIn) {
                    Text(
                        "Sign in under My Devices first to create and sync Cloud Live Track Links.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                } else {
                    OutlinedTextField(
                        value = friendName,
                        onValueChange = { friendName = it },
                        label = { Text("Friend's Name") },
                        placeholder = { Text("e.g. Chidi, Tunde") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = tripPurpose,
                        onValueChange = { tripPurpose = it },
                        label = { Text("Purpose (Optional)") },
                        placeholder = { Text("e.g. On call / Driving to Hotel") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                val name = friendName.trim()
                                val purpose = tripPurpose.trim().ifBlank { "Live Call / Travel Share" }
                                if (name.isNotBlank()) {
                                    viewModel.createLiveFriendTrip(name, purpose) { shareUrl ->
                                        val msg = GlobalLocationHelper.buildFriendInviteMessage(name, purpose, shareUrl)
                                        runCatching {
                                            context.startActivity(GlobalLocationHelper.buildShareIntent(msg))
                                        }
                                    }
                                    friendName = ""
                                    tripPurpose = ""
                                }
                            },
                            enabled = friendName.isNotBlank(),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("Create & Send Link", fontWeight = FontWeight.Bold)
                        }
                        OutlinedButton(
                            onClick = { viewModel.refreshLiveTrips() },
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("Refresh Live")
                        }
                    }

                    if (liveTrips.isEmpty()) {
                        Text(
                            "No active friend tracking links yet.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    } else {
                        liveTrips.forEach { trip ->
                            val shareUrl = GlobalLocationHelper.buildFriendShareUrl(
                                companion.session.apiBaseUrl,
                                trip.shareToken
                            )
                            Card(
                                modifier = Modifier.fillMaxWidth(),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
                            ) {
                                Column(
                                    modifier = Modifier.padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text(
                                        "${trip.friendName} • ${trip.status.uppercase()}",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold
                                    )
                                    Text(
                                        "${trip.motionState} • ${trip.trailCount} road pts" +
                                            (trip.batteryPercent?.let { " • Battery $it%" } ?: ""),
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                    if (!trip.placeNote.isNullOrBlank()) {
                                        Text(
                                            "Note: ${trip.placeNote}",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                    }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedButton(
                                            onClick = {
                                                val msg = GlobalLocationHelper.buildFriendInviteMessage(
                                                    trip.friendName,
                                                    trip.tripLabel,
                                                    shareUrl
                                                )
                                                runCatching {
                                                    context.startActivity(GlobalLocationHelper.buildShareIntent(msg))
                                                }
                                            },
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Text("Share Link")
                                        }
                                        if (trip.latestLat != null && trip.latestLng != null) {
                                            Button(
                                                onClick = {
                                                    val dest = "${trip.latestLat},${trip.latestLng}"
                                                    val url = GlobalLocationHelper.buildCarNavigationUrl(dest)
                                                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                                                },
                                                colors = ButtonDefaults.buttonColors(containerColor = FinderEmerald),
                                                modifier = Modifier.weight(1f)
                                            ) {
                                                Text("Drive There")
                                            }
                                        }
                                        OutlinedButton(
                                            onClick = { viewModel.deleteLiveFriendTrip(trip.id) }
                                        ) {
                                            Text("Stop", color = FinderAlertRed)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
