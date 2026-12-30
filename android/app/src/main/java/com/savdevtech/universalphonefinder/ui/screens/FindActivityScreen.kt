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
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderEmerald
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Screen 8 — Find Activity & Test Dashboard (Product Plan Section 13, 19 & 20):
 * Shows local detections, missed patterns, false activations, estimated recall,
 * median latency, and remote command outcomes — with ZERO saved audio.
 */
@Composable
fun FindActivityScreen(viewModel: FinderViewModel) {
    val metrics by viewModel.testMetrics.collectAsState()
    val companion by viewModel.companion.collectAsState()
    val timeFormatter = SimpleDateFormat("HH:mm:ss", Locale.getDefault())

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "Find Activity & Test Dashboard",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold
        )

        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = FinderEmerald.copy(alpha = 0.12f))
        ) {
            Text(
                text = "Audio recordings stored: 0 • Only timestamps, latency, and counts are kept locally for field evaluation.",
                modifier = Modifier.padding(14.dp),
                style = MaterialTheme.typography.bodySmall,
                color = FinderEmerald,
                fontWeight = FontWeight.Medium
            )
        }

        // KPI Grid (Section 19 & 20)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MetricTile("Detections", "${metrics.detectionsCount}", Modifier.weight(1f))
            MetricTile("Missed", "${metrics.missedPatternsCount}", Modifier.weight(1f))
            MetricTile("False Alerts", "${metrics.falseActivationsCount}", Modifier.weight(1f))
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MetricTile(
                "Est. Recall",
                metrics.estimatedRecallPercent?.let { "$it%" } ?: "—",
                Modifier.weight(1f)
            )
            MetricTile(
                "Median Latency",
                metrics.medianLatencyMs?.let { "${it}ms" } ?: "—",
                Modifier.weight(1f)
            )
            MetricTile(
                "Listening Time",
                "${metrics.totalListeningSeconds / 60}m ${metrics.totalListeningSeconds % 60}s",
                Modifier.weight(1f)
            )
        }

        // Manual field-testing feedback buttons (Section 20)
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Field Trial Logger", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    "Record missed patterns or unexpected alerts during real-room trials to measure accuracy against the 95% recall and <1 false alert/8h gates.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedButton(
                        onClick = { viewModel.logMissedPattern() },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Log Missed Clap")
                    }
                    OutlinedButton(
                        onClick = { viewModel.logFalseActivation() },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Log False Alert")
                    }
                }
            }
        }

        if (companion.remoteCommands.isNotEmpty()) {
            Text("Recent Remote Commands", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            companion.remoteCommands.take(10).forEach { cmd ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "Status: ${cmd.status.uppercase()} (${cmd.requestedActions.joinToString(", ")})",
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = "Created: ${cmd.createdAt} • Expires: ${cmd.expiresAt}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        cmd.failureReason?.let { reason ->
                            Text("Reason: $reason", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text("Recent Local Events", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            if (metrics.recentEntries.isNotEmpty()) {
                OutlinedButton(onClick = { viewModel.clearLocalTestMetrics() }) {
                    Text("Clear Log")
                }
            }
        }

        if (metrics.recentEntries.isEmpty()) {
            Text(
                text = "No events recorded yet. Start Tracker Mode or Live Clap Test to populate activity.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            metrics.recentEntries.take(25).forEach { entry ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(entry.kind.label, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                            Text(
                                text = timeFormatter.format(Date(entry.timestampMs)),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Text(
                            text = entry.detail,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
    }
}

@Composable
private fun MetricTile(label: String, value: String, modifier: Modifier = Modifier) {
    Card(
        modifier = modifier,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
