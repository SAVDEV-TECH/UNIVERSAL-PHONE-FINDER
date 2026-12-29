package com.savdevtech.universalphonefinder.ui.screens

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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan
import com.savdevtech.universalphonefinder.ui.theme.FinderPurple

/**
 * Trusted People System (Image 3): Manage family/trusted contacts separate from device pairing,
 * with explicit per-person permission toggles and instant revocation.
 */
@Composable
fun TrustedPeopleScreen(viewModel: FinderViewModel) {
    val people by viewModel.trustedPeople.collectAsState()
    var name by remember { mutableStateOf("") }
    var relationship by remember { mutableStateOf("Family") }
    var contact by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("Trusted People", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text(
            "Grant explicit, revocable emergency help permissions to family or trusted contacts — separate from device-to-device pairing.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Add Trusted Contact", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = FinderCyan)
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Full Name") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = relationship,
                    onValueChange = { relationship = it },
                    label = { Text("Relationship (e.g. Family, Partner, Work)") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = contact,
                    onValueChange = { contact = it },
                    label = { Text("Phone or Email") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                Button(
                    onClick = {
                        viewModel.addTrustedPerson(name, relationship, contact)
                        name = ""
                        contact = ""
                    },
                    enabled = name.isNotBlank() && contact.isNotBlank(),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Default.PersonAdd, contentDescription = null)
                    Text("  Add Trusted Person")
                }
            }
        }

        people.forEach { person ->
            val initials = person.name.split(" ").take(2).mapNotNull { it.firstOrNull()?.uppercase() }.joinToString("")
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(44.dp)
                                .clip(CircleShape)
                                .background(FinderPurple),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(initials.ifBlank { "TP" }, color = Color.White, fontWeight = FontWeight.Bold)
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(person.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            Text("${person.relationship} • ${person.contact}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Can Ring My Phone", style = MaterialTheme.typography.bodyMedium)
                        Switch(
                            checked = person.canRingPhone,
                            onCheckedChange = { v -> viewModel.updateTrustedPerson(person.id) { it.copy(canRingPhone = v) } }
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Emergency Last-Known Location", style = MaterialTheme.typography.bodyMedium)
                        Switch(
                            checked = person.canSeeLastKnownOnEmergency,
                            onCheckedChange = { v -> viewModel.updateTrustedPerson(person.id) { it.copy(canSeeLastKnownOnEmergency = v) } }
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Receive Lost Mode Alerts", style = MaterialTheme.typography.bodyMedium)
                        Switch(
                            checked = person.receiveLostModeAlerts,
                            onCheckedChange = { v -> viewModel.updateTrustedPerson(person.id) { it.copy(receiveLostModeAlerts = v) } }
                        )
                    }

                    Button(
                        onClick = { viewModel.revokeTrustedPerson(person.id) },
                        colors = ButtonDefaults.buttonColors(containerColor = FinderAlertRed),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Revoke Access Immediately")
                    }
                }
            }
        }
    }
}
