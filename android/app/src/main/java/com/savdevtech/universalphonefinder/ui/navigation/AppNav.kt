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
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Settings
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
import com.savdevtech.universalphonefinder.ui.screens.AutomationScreen
import com.savdevtech.universalphonefinder.ui.screens.CarAndFriendsScreen
import com.savdevtech.universalphonefinder.ui.screens.DiagnosticsScreen
import com.savdevtech.universalphonefinder.ui.screens.FindActivityScreen
import com.savdevtech.universalphonefinder.ui.screens.HomeScreen
import com.savdevtech.universalphonefinder.ui.screens.MyDevicesScreen
import com.savdevtech.universalphonefinder.ui.screens.NotificationCentreScreen
import com.savdevtech.universalphonefinder.ui.screens.OnboardingScreen
import com.savdevtech.universalphonefinder.ui.screens.PairDeviceScreen
import com.savdevtech.universalphonefinder.ui.screens.PermissionsSetupScreen
import com.savdevtech.universalphonefinder.ui.screens.RecoveryScreen
import com.savdevtech.universalphonefinder.ui.screens.SecurityCentreScreen
import com.savdevtech.universalphonefinder.ui.screens.SettingsScreen
import com.savdevtech.universalphonefinder.ui.screens.TriggerSetupScreen
import com.savdevtech.universalphonefinder.ui.screens.TrustedPeopleScreen
import com.savdevtech.universalphonefinder.ui.theme.FinderAlertRed

object Routes {
    const val ONBOARDING = "onboarding"
    const val PERMISSIONS = "permissions"
    const val HOME = "home"
    const val CAR_FRIENDS = "car_friends"
    const val DEVICES = "devices"
    const val FIND_CENTRE = "find_centre"
    const val RECOVERY = "recovery"
    const val PAIR_DEVICE = "pair_device"
    const val AUTOMATION = "automation"
    const val TRUSTED_PEOPLE = "trusted_people"
    const val NOTIFICATIONS = "notifications"
    const val DIAGNOSTICS = "diagnostics"
    const val SECURITY = "security"
    const val SETTINGS = "settings"
    const val ALERT_SETTINGS = "alert_settings"
    const val ACTIVITY = "activity"
}

private data class BottomNavTab(val route: String, val label: String, val icon: ImageVector)

private val bottomTabs = listOf(
    BottomNavTab(Routes.HOME, "Home", Icons.Default.Home),
    BottomNavTab(Routes.CAR_FRIENDS, "Car", Icons.Default.DirectionsCar),
    BottomNavTab(Routes.DEVICES, "Phones", Icons.Default.Devices),
    BottomNavTab(Routes.RECOVERY, "Safety", Icons.Default.LocationOn),
    BottomNavTab(Routes.SETTINGS, "Settings", Icons.Default.Settings)
)

@Composable
fun UniversalPhoneFinderApp(viewModel: FinderViewModel) {
    val navController = rememberNavController()
    val onboardingDone by viewModel.onboardingDone.collectAsState()
    val alertState by viewModel.alertState.collectAsState()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route

    val showBottomBar = currentRoute != Routes.ONBOARDING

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
            startDestination = if (onboardingDone) Routes.HOME else Routes.ONBOARDING,
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            composable(Routes.ONBOARDING) {
                OnboardingScreen(
                    viewModel = viewModel,
                    onFinishToHome = {
                        navController.navigate(Routes.HOME) {
                            popUpTo(Routes.ONBOARDING) { inclusive = true }
                        }
                    },
                    onFinishToPair = {
                        navController.navigate(Routes.PAIR_DEVICE) {
                            popUpTo(Routes.ONBOARDING) { inclusive = true }
                        }
                    }
                )
            }
            composable(Routes.PERMISSIONS) {
                PermissionsSetupScreen(
                    viewModel = viewModel,
                    onDone = { navController.popBackStack() }
                )
            }
            composable(Routes.HOME) {
                HomeScreen(
                    viewModel = viewModel,
                    onOpenCarAndFriends = { navController.navigate(Routes.CAR_FRIENDS) },
                    onOpenPermissions = { navController.navigate(Routes.PERMISSIONS) },
                    onOpenAlertSettings = { navController.navigate(Routes.ALERT_SETTINGS) },
                    onOpenTriggerSetup = { navController.navigate(Routes.FIND_CENTRE) },
                    onOpenPairDevice = { navController.navigate(Routes.PAIR_DEVICE) },
                    onOpenRecovery = { navController.navigate(Routes.RECOVERY) },
                    onOpenAutomation = { navController.navigate(Routes.AUTOMATION) },
                    onOpenTrustedPeople = { navController.navigate(Routes.TRUSTED_PEOPLE) },
                    onOpenNotifications = { navController.navigate(Routes.NOTIFICATIONS) },
                    onOpenDiagnostics = { navController.navigate(Routes.DIAGNOSTICS) },
                    onOpenSecurity = { navController.navigate(Routes.SECURITY) },
                    onOpenSettings = { navController.navigate(Routes.SETTINGS) }
                )
            }
            composable(Routes.CAR_FRIENDS) {
                CarAndFriendsScreen(viewModel = viewModel)
            }
            composable(Routes.DEVICES) {
                MyDevicesScreen(
                    viewModel = viewModel,
                    onOpenPairDevice = { navController.navigate(Routes.PAIR_DEVICE) }
                )
            }
            composable(Routes.FIND_CENTRE) {
                TriggerSetupScreen(
                    viewModel = viewModel,
                    onOpenPermissions = { navController.navigate(Routes.PERMISSIONS) }
                )
            }
            composable(Routes.RECOVERY) {
                RecoveryScreen(viewModel = viewModel)
            }
            composable(Routes.PAIR_DEVICE) {
                PairDeviceScreen(
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() }
                )
            }
            composable(Routes.AUTOMATION) {
                AutomationScreen(viewModel = viewModel)
            }
            composable(Routes.TRUSTED_PEOPLE) {
                TrustedPeopleScreen(viewModel = viewModel)
            }
            composable(Routes.NOTIFICATIONS) {
                NotificationCentreScreen(viewModel = viewModel)
            }
            composable(Routes.DIAGNOSTICS) {
                DiagnosticsScreen(
                    viewModel = viewModel,
                    onOpenPermissions = { navController.navigate(Routes.PERMISSIONS) }
                )
            }
            composable(Routes.SECURITY) {
                SecurityCentreScreen(
                    viewModel = viewModel,
                    onOpenNotifications = { navController.navigate(Routes.NOTIFICATIONS) },
                    onOpenPairing = { navController.navigate(Routes.PAIR_DEVICE) }
                )
            }
            composable(Routes.SETTINGS) {
                SettingsScreen(
                    viewModel = viewModel,
                    onOpenSecurity = { navController.navigate(Routes.SECURITY) },
                    onOpenDiagnostics = { navController.navigate(Routes.DIAGNOSTICS) },
                    onOpenAlertSettings = { navController.navigate(Routes.ALERT_SETTINGS) },
                    onReplayOnboarding = { navController.navigate(Routes.ONBOARDING) }
                )
            }
            composable(Routes.ALERT_SETTINGS) {
                AlertSettingsScreen(
                    viewModel = viewModel,
                    onBack = { navController.popBackStack() }
                )
            }
            composable(Routes.ACTIVITY) {
                FindActivityScreen(viewModel = viewModel)
            }
        }
    }
}
