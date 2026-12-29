package com.savdevtech.universalphonefinder.ui.screens

import android.content.Intent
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
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Share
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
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
 * "Pair your device effortlessly": 3-step guided QR & one-time code pairing with
 * one-tap camera scan, share/copy link, smart paste auto-fill, explicit approval,
 * and immediate revocation.
 */
@Composable
fun PairDeviceScreen(
    viewModel: FinderViewModel,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val state by viewModel.companion.collectAsState()
    var targetDeviceId by remember { mutableStateOf("") }
    var pairingCode by remember { mutableStateOf("") }
    var explicitApproval by remember { mutableStateOf(false) }
    var scanFeedback by remember { mutableStateOf<String?>(null) }
    var scanError by remember { mutableStateOf<String?>(null) }

    fun applyQrOrLink(raw: String, sourceLabel: String) {
        val parsed = PairingQrCodec.decode(raw)
        if (parsed != null) {
            targetDeviceId = parsed.targetDeviceId
            pairingCode = parsed.pairingCode
            explicitApproval = false // Always require explicit user approval
            scanError = null
            scanFeedback = "$sourceLabel filled device details! Tick the approval box and tap Approve & Pair."
        } else {
            scanFeedback = null
            scanError = "Unrecognized pairing QR or link. Scan or paste a Universal Phone Tracker pairing code."
        }
    }

    val qrScannerLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val raw = result.contents
        if (!raw.isNullOrBlank()) {
            applyQrOrLink(raw, "QR scan")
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
                text = "Pair your device effortlessly",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f)
            )
            OutlinedButton(onClick = onBack) { Text("Done") }
        }

        // 3-step effortless guide banner
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "Connect Infinix, Tecno, Samsung, Pixel, or your browser in 3 quick steps:",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold
                )
                Text("1. Show QR on the phone you want to find", style = MaterialTheme.typography.bodySmall)
                Text("2. Scan QR (or paste the link) on your companion device — everything auto-fills", style = MaterialTheme.typography.bodySmall)
                Text("3. Tap Approve to link securely — revoke anytime in one tap", style = MaterialTheme.typography.bodySmall)
            }
        }

        // Option A: Scan QR or paste pairing link (primary effortless path)
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Scan or paste to link another device", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)

                Button(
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
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp)
                ) {
                    Icon(Icons.Default.QrCodeScanner, contentDescription = null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.size(8.dp))
                    Text("Scan Pairing QR Code", fontWeight = FontWeight.Bold)
                }

                OutlinedButton(
                    onClick = {
                        val clipText = clipboard.getText()?.text.orEmpty()
                        if (clipText.isBlank()) {
                            scanError = "Clipboard is empty. Copy a pairing link from the target device first."
                        } else {
                            applyQrOrLink(clipText, "Pasted link")
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text("Paste Pairing Link to Auto-Fill")
                }

                scanFeedback?.let { msg ->
                    Text(msg, style = MaterialTheme.typography.bodySmall, color = FinderEmerald, fontWeight = FontWeight.Medium)
                }
                scanError?.let { err ->
                    Text(err, style = MaterialTheme.typography.bodySmall, color = FinderAlertRed, fontWeight = FontWeight.Medium)
                }

                OutlinedTextField(
                    value = targetDeviceId,
                    onValueChange = { input ->
                        if (input.startsWith("upf://pair?", ignoreCase = true)) {
                            applyQrOrLink(input, "Pasted link")
                        } else {
                            targetDeviceId = input
                        }
                    },
                    label = { Text("Target device ID (auto-filled by QR)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = pairingCode,
                    onValueChange = { input ->
                        if (input.startsWith("upf://pair?", ignoreCase = true)) {
                            applyQrOrLink(input, "Pasted link")
                        } else {
                            pairingCode = input
                        }
                    },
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

        // Option B: Generate code + QR on this target device
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Show QR for this phone", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Generate a short-lived one-time QR code so your second phone or browser can link effortlessly.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                state.activePairingCode?.let { pc ->
                    val qrUri = remember(pc.targetDeviceId, pc.pairingCode) {
                        PairingQrCodec.encode(pc.targetDeviceId, pc.pairingCode)
                    }
                    val qrBitmap = remember(qrUri) {
                        PairingQrCodec.generateQrBitmap(qrUri, sizePx = 480)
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
                            Text("Expires at: ${pc.expiresAt}", style = MaterialTheme.typography.bodySmall)

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                OutlinedButton(
                                    onClick = {
                                        clipboard.setText(AnnotatedString(qrUri))
                                        scanFeedback = "Copied pairing link — paste it on your other device."
                                    },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.size(6.dp))
                                    Text("Copy Link")
                                }
                                OutlinedButton(
                                    onClick = {
                                        val shareIntent = Intent(Intent.ACTION_SEND).apply {
                                            type = "text/plain"
                                            putExtra(Intent.EXTRA_TEXT, qrUri)
                                        }
                                        context.startActivity(Intent.createChooser(shareIntent, "Share one-time pairing link"))
                                    },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.size(6.dp))
                                    Text("Share")
                                }
                            }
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
