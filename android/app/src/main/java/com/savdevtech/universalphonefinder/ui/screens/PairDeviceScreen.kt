package com.savdevtech.universalphonefinder.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.savdevtech.universalphonefinder.data.PairingQrCodec
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald

/**
 * Screen 7 — Pair Device (Product Plan Section 11, 12, 13 & FR-08):
 * Generates short-lived, one-time pairing codes with a scannable QR code,
 * supports scanning a pairing QR code with the device camera, and requires
 * explicit user approval on both ends. Supports immediate link revocation.
 */
@Composable
fun PairDeviceScreen(
    viewModel: FinderViewModel,
    onBack: () -> Unit
) {
    val state by viewModel.companion.collectAsState()
    var targetDeviceId by remember { mutableStateOf("") }
    var pairingCode by remember { mutableStateOf("") }
    var explicitApproval by remember { mutableStateOf(false) }
    var scanFeedback by remember { mutableStateOf<String?>(null) }
    var scanError by remember { mutableStateOf<String?>(null) }

    val qrScannerLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val raw = result.contents
        if (raw.isNullOrBlank()) {
            return@rememberLauncherForActivityResult
        }
        val parsed = PairingQrCodec.decode(raw)
        if (parsed != null) {
            targetDeviceId = parsed.targetDeviceId
            pairingCode = parsed.pairingCode
            explicitApproval = false // Always require explicit user confirmation after scan
            scanError = null
            scanFeedback = "QR scanned! Verify the device ID, tick the approval box, and tap Approve & Pair."
        } else {
            scanFeedback = null
            scanError = "Unrecognized QR code. Scan a Universal Phone Finder pairing QR code."
        }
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
                text = "Pair Trusted Device",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold
            )
            OutlinedButton(onClick = onBack) { Text("Done") }
        }

        // Option A: Generate code + QR on this target device
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("1. Allow another device to find this phone", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Generate a short-lived one-time code and QR code. Scan it from your trusted companion phone or browser.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                state.activePairingCode?.let { pc ->
                    val qrBitmap = remember(pc.targetDeviceId, pc.pairingCode) {
                        val payload = PairingQrCodec.encode(pc.targetDeviceId, pc.pairingCode)
                        PairingQrCodec.generateQrBitmap(payload, sizePx = 480)
                    }
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            qrBitmap?.let { bmp ->
                                Box(
                                    modifier = Modifier
                                        .background(Color.White, RoundedCornerShape(12.dp))
                                        .padding(10.dp)
                                ) {
                                    Image(
                                        bitmap = bmp.asImageBitmap(),
                                        contentDescription = "Pairing QR code for ${pc.pairingCode}",
                                        modifier = Modifier.size(190.dp)
                                    )
                                }
                            }
                            Text("One-time pairing code", style = MaterialTheme.typography.labelMedium)
                            Text(
                                text = pc.pairingCode,
                                style = MaterialTheme.typography.headlineMedium,
                                fontWeight = FontWeight.Bold
                            )
                            Text("Target ID: ${pc.targetDeviceId}", style = MaterialTheme.typography.bodySmall)
                            Text("Expires at: ${pc.expiresAt}", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }

                Button(
                    onClick = { viewModel.generatePairingCodeForThisDevice() },
                    enabled = state.session.isDeviceRegistered && !state.isBusy,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Generate One-Time Code & QR")
                }
            }
        }

        // Option B: Scan QR or enter code from another device
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("2. Link to a target device (Scan QR or Enter Code)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)

                OutlinedButton(
                    onClick = {
                        val options = ScanOptions().apply {
                            setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                            setPrompt("Point camera at the target phone's pairing QR code")
                            setBeepEnabled(false)
                            setBarcodeImageEnabled(false)
                            setOrientationLocked(true)
                        }
                        qrScannerLauncher.launch(options)
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Default.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.size(8.dp))
                    Text("Scan Pairing QR Code")
                }

                scanFeedback?.let { msg ->
                    Text(msg, style = MaterialTheme.typography.bodySmall, color = FinderEmerald, fontWeight = FontWeight.Medium)
                }
                scanError?.let { err ->
                    Text(err, style = MaterialTheme.typography.bodySmall, color = FinderAlertRed, fontWeight = FontWeight.Medium)
                }

                OutlinedTextField(
                    value = targetDeviceId,
                    onValueChange = { targetDeviceId = it },
                    label = { Text("Target device ID (UUID)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = pairingCode,
                    onValueChange = { pairingCode = it },
                    label = { Text("One-time pairing code (e.g. K7M4-Q9P2)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = explicitApproval, onCheckedChange = { explicitApproval = it })
                    Text(
                        text = "I explicitly approve linking these two trusted devices so they may send remote Find alerts.",
                        style = MaterialTheme.typography.bodySmall
                    )
                }

                Button(
                    onClick = {
                        viewModel.acceptPairingCode(targetDeviceId, pairingCode)
                        pairingCode = ""
                        explicitApproval = false
                        scanFeedback = null
                    },
                    enabled = explicitApproval && targetDeviceId.isNotBlank() && pairingCode.length >= 6 && !state.isBusy,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Approve & Pair Device")
                }
            }
        }

        // Active trusted links + immediate revocation
        Text("Trusted Links (${state.links.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        state.links.forEach { link ->
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = "Status: ${link.status.uppercase()}",
                        color = if (link.status == "active") FinderEmerald else FinderAlertRed,
                        fontWeight = FontWeight.Bold
                    )
                    Text("Target: ${link.deviceId.take(8)}... ↔ Linked: ${link.linkedDeviceId.take(8)}...", style = MaterialTheme.typography.bodySmall)
                    if (link.status == "active") {
                        Button(
                            onClick = { viewModel.revokeLink(link.id) },
                            colors = ButtonDefaults.buttonColors(containerColor = FinderAlertRed),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Revoke Trust Immediately")
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
    }
}
