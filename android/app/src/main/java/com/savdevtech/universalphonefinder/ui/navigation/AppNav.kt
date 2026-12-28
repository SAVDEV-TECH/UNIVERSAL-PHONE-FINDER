package com.savdevtech.universalphonefinder.ui.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Devices
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.screens.AlertSettingsScreen
import com.savdevtech.universalphonefinder.ui.screens.FindActivityScreen
import com.savdevtech.universalphonefinder.ui.screens.HomeScreen
import com.savdevtech.universalphonefinder.ui.screens.MyDevicesScreen
import com.savdevtech.universalphonefinder.ui.screens.PairDeviceScreen
import com.savdevtech.universalphonefinder.ui.screens.PermissionsSetupScreen
import com.savdevtech.universalphonefinder.ui.screens.PrivacySecurityScreen
import com.savdevtech.universalphonefinder.ui.screens.TriggerSetupScreen
import com.savdevtech.universalphonefinder.ui.screens.WelcomeScreen
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed

object Routes {
    const val WELCOME = "welcome"
    const val PERMISSIONS = "permissions"
    const val HOME = "home"
    const val TRIGGERS = "triggers"
    const val ALERT_SETTINGS = "alert_settings"
    const val DEVICES = "devices"
    const val PAIR_DEVICE = "pair_device"
    const val ACTIVITY = "activity"
    const val PRIVACY = "privacy"
}

private data class BottomNavTab(val route: String, val label: String, val icon: ImageVector)

private val bottomTabs = listOf(
    BottomNavTab(Routes.HOME, "Dashboard", Icons.Default.Home),
    BottomNavTab(Routes.TRIGGERS, "Find & DSP", Icons.Default.Tune),
    BottomNavTab(Routes.DEVICES, "My Device", Icons.Default.Devices),
    BottomNavTab(Routes.ACTIVITY, "Activity", Icons.Default.History),
    BottomNavTab(Routes.PRIVACY, "Security", Icons.Default.Security)
)

@Composable
fun UniversalPhoneFinderApp(viewModel: FinderViewModel) {
    val navController = rememberNavController()
    val onboardingDone by viewModel.onboardingDone.collectAsState()
    val alertState by viewModel.alertState.collectAsState()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route

    val showBottomBar = currentRoute in bottomTabs.map { it.route }

    Scaffold(
        topBar = {
            if (alertState.isActive) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(FinderAlertRed)
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "ALERT ACTIVE",
                            color = Color.White,
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = alertState.sourceLabel,
                            color = Color.White,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Button(
                        onClick = { viewModel.stopAlert() },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color.White,
                            contentColor = FinderAlertRed
                        )
                    ) {
                        Text("STOP ALERT", fontWeight = FontWeight.Bold)
                    }
                }
            }
        },
        bottomBar = {
            if (showBottomBar) {
                NavigationBar {
                    bottomTabs.forEach { tab ->
                        NavigationBarItem(
                            selected = currentRoute == tab.route,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) {
                                        saveState = true
                                    }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, contentDescription = tab.label) },
                            label = { Text(tab.label) }
                        )
                    }
                }
            }
        }
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = if (onboardingDone) Routes.HOME else Routes.WELCOME,
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            composable(Routes.WELCOME) {
                WelcomeScreen(onContinueToPermissions = { navController.navigate(Routes.PERMISSIONS) })
            }
            composable(Routes.PERMISSIONS) {
                PermissionsSetupScreen(
                    viewModel = viewModel,
                    onDone = {
                        navController.navigate(Routes.HOME) {
                            popUpTo(Routes.WELCOME) { inclusive = true }
                        }
                    }
                )
            }
            composable(Routes.HOME) {
                HomeScreen(
                    viewModel = viewModel,
                    onOpenPermissions = { navController.navigate(Routes.PERMISSIONS) },
                    onOpenAlertSettings = { navController.navigate(Routes.ALERT_SETTINGS) },
                    onOpenTriggerSetup = { navController.navigate(Routes.TRIGGERS) },
                    onOpenPairDevice = { navController.navigate(Routes.PAIR_DEVICE) },
                    onOpenMyDevices = { navController.navigate(Routes.DEVICES) },
                    onOpenActivity = { navController.navigate(Routes.ACTIVITY) },
                    onOpenSecurity = { navController.navigate(Routes.PRIVACY) }
                )
            }
            composable(Routes.TRIGGERS) {
                TriggerSetupScreen(
                    viewModel = viewModel,
                    onOpenPermissions = { navController.navigate(Routes.PERMISSIONS) }
                )
            }
            composable(Routes.ALERT_SETTINGS) {
                AlertSettingsScreen(
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() }
                )
            }
            composable(Routes.DEVICES) {
                MyDevicesScreen(
                    viewModel = viewModel,
                    onOpenPairDevice = { navController.navigate(Routes.PAIR_DEVICE) }
                )
            }
            composable(Routes.PAIR_DEVICE) {
                PairDeviceScreen(
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() }
                )
            }
            composable(Routes.ACTIVITY) {
                FindActivityScreen(viewModel = viewModel)
            }
            composable(Routes.PRIVACY) {
                PrivacySecurityScreen(
                    viewModel = viewModel,
                    onOpenPermissions = { navController.navigate(Routes.PERMISSIONS) },
                    onOpenPairDevice = { navController.navigate(Routes.PAIR_DEVICE) }
                )
            }
        }
    }
}
