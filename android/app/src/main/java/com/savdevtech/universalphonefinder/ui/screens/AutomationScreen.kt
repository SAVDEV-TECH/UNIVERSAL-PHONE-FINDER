package com.savdevtech.universalphonefinder.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.savdevtech.universalphonefinder.data.AutomationAction
import com.savdevtech.universalphonefinder.data.AutomationCondition
import com.savdevtech.universalphonefinder.data.AutomationTrigger
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.theme.FinderCyan
import com.savdevtech.universalphonefinder.ui.theme.FinderPurple

/**
 * Smart Automation screen (Image 2): Visual "When ... And ... Then ..." flow builder & live rules.
 */
@Composable
fun AutomationScreen(viewModel: FinderViewModel) {
    val rules by viewModel.automationRules.collectAsState()
    var showComposer by remember { mutableStateOf(false) }
    var flowName by remember { mutableStateOf("") }
    var selectedWhen by remember { mutableStateOf(AutomationTrigger.BATTERY_BELOW_15) }
    var selectedAnd by remember { mutableStateOf(AutomationCondition.AWAY_FROM_HOME) }
    var selectedThen by remember { mutableStateOf(AutomationAction.SEND_LAST_KNOWN_SNAPSHOT) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Smart Automation", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text("When ... And ... Then ... on-device flows", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Button(onClick = { showComposer = !showComposer }) {
                Icon(Icons.Default.Add, contentDescription = null)
                Text(if (showComposer) "Close" else "New Flow")
            }
        }

        if (showComposer) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Create a Flow", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = FinderCyan)
                    OutlinedTextField(
                        value = flowName,
                        onValueChange = { flowName = it },
                        label = { Text("Flow Name") },
                        placeholder = { Text("e.g. Night Silent Flash") },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true
                    )

                    Text("When...", fontWeight = FontWeight.Bold, color = FinderCyan)
                    AutomationTrigger.entries.forEach { trig ->
                        FilterChip(
                            selected = selectedWhen == trig,
                            onClick = { selectedWhen = trig },
                            label = { Text(trig.label) }
                        )
                    }

                    Text("And...", fontWeight = FontWeight.Bold, color = FinderPurple)
                    AutomationCondition.entries.forEach { cond ->
                        FilterChip(
                            selected = selectedAnd == cond,
                            onClick = { selectedAnd = cond },
                            label = { Text(cond.label) }
                        )
                    }

                    Text("Then...", fontWeight = FontWeight.Bold, color = FinderCyan)
                    AutomationAction.entries.forEach { act ->
                        FilterChip(
                            selected = selectedThen == act,
                            onClick = { selectedThen = act },
                            label = { Text(act.label) }
                        )
                    }

                    Button(
                        onClick = {
                            viewModel.addAutomationRule(flowName, selectedWhen, selectedAnd, selectedThen)
                            flowName = ""
                            showComposer = false
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Save Flow")
                    }
                }
            }
        }

        rules.forEach { rule ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(rule.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Switch(checked = rule.enabled, onCheckedChange = { viewModel.toggleAutomationRule(rule.id) })
                    }
                    Text("WHEN: ${rule.whenTrigger.label}", style = MaterialTheme.typography.bodySmall, color = FinderCyan)
                    Text("AND: ${rule.andCondition.label}", style = MaterialTheme.typography.bodySmall, color = FinderPurple)
                    Text("THEN: ${rule.thenAction.label}", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Last run: ${rule.lastTriggeredLabel}", style = MaterialTheme.typography.labelSmall)
                        OutlinedButton(onClick = { viewModel.runAutomationRuleTest(rule) }) {
                            Icon(Icons.Default.PlayArrow, contentDescription = null)
                            Text("Test Flow")
                        }
                    }
                }
            }
        }
    }
}
