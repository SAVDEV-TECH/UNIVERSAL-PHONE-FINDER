package com.savdevtech.universalphonefinder.ui.screens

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
import androidx.compose.material.icons.filled.Hearing
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/**
 * Screen 1 — Welcome (Product Plan Section 13 & FR-01):
 * Plain-language purpose, honest platform limitations, and local-first privacy summary.
 */
@Composable
fun WelcomeScreen(
    onContinueToPermissions: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Spacer(modifier = Modifier.height(12.dp))
        Text(
            text = "Universal Phone Tracker",
            style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold
        )
        Text(
            text = "Locate a nearby misplaced phone with a deliberate clap pattern or a command from a trusted companion device.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        InfoCard(
            icon = Icons.Default.Hearing,
            title = "Local-first acoustic detection",
            body = "Audio frames are analysed on your phone only when you explicitly turn on Tracker Mode. Raw audio is never saved or uploaded."
        )

        InfoCard(
            icon = Icons.Default.NotificationsActive,
            title = "Clear, user-controlled sessions",
            body = "A persistent notification stays visible whenever the microphone is active, with a one-tap Stop button at all times."
        )

        InfoCard(
            icon = Icons.Default.Info,
            title = "Honest scope & limitations",
            body = "Designed for nearby recovery (under cushions, inside bags, across a room). It cannot find a phone that is powered off, out of battery, out of microphone range, or stolen."
        )

        InfoCard(
            icon = Icons.Default.Lock,
            title = "Privacy by design",
            body = "No stealth listening, no background recording, and explicit approval on both devices before any companion phone can ring this device."
        )

        Spacer(modifier = Modifier.height(8.dp))

        Button(
            onClick = onContinueToPermissions,
            modifier = Modifier
                .fillMaxWidth()
                .height(54.dp)
        ) {
            Text("Set up permissions & calibration", style = MaterialTheme.typography.titleMedium)
        }
        Spacer(modifier = Modifier.height(16.dp))
    }
}

@Composable
private fun InfoCard(
    icon: ImageVector,
    title: String,
    body: String
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.Top
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.secondary
            )
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
