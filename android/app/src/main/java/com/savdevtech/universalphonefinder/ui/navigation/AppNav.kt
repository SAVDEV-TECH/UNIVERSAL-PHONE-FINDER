package com.savdevtech.universalphonefinder.ui.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Devices
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.NavigationDrawerItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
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
import kotlinx.coroutines.launch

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

private data class VerticalDashboardItem(
    val route: String,
    val label: String,
    val icon: ImageVector
)

private val verticalDashboardItems = listOf(
    VerticalDashboardItem(Routes.HOME, "Dashboard", Icons.Default.Dashboard),
    VerticalDashboardItem(Routes.TRIGGERS, "Android Find Mode & DSP", Icons.Default.Tune),
    VerticalDashboardItem(Routes.DEVICES, "My Device", Icons.Default.Devices),
    VerticalDashboardItem(Routes.PAIR_DEVICE, "Pair Trusted Device", Icons.Default.QrCode2),
    VerticalDashboardItem(Routes.ACTIVITY, "Test Dashboard & Activity", Icons.Default.History),
    VerticalDashboardItem(Routes.PRIVACY, "Security", Icons.Default.Security)
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UniversalPhoneFinderApp(viewModel: FinderViewModel) {
    val navController = rememberNavController()
    val onboardingDone by viewModel.onboardingDone.collectAsState()
    val alertState by viewModel.alertState.collectAsState()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route

    val drawerState = rememberDrawerState(initialValue = DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val showDashboardChrome = currentRoute != Routes.WELCOME && currentRoute != Routes.PERMISSIONS

    val currentTitle = verticalDashboardItems.firstOrNull { it.route == currentRoute }?.label
        ?: when (currentRoute) {
            Routes.ALERT_SETTINGS -> "Alert Settings"
            else -> "Universal Phone Finder"
        }

    ModalNavigationDrawer(
        drawerState = drawerState,
        gesturesEnabled = showDashboardChrome,
        drawerContent = {
            ModalDrawerSheet {
                Spacer(Modifier.height(16.dp))
                Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                    Text(
                        text = "Universal Phone Finder",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "Vertical Dashboard",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp))
                verticalDashboardItems.forEach { item ->
                    NavigationDrawerItem(
                        label = { Text(item.label) },
                        selected = currentRoute == item.route,
                        onClick = {
                            scope.launch { drawerState.close() }
                            navController.navigate(item.route) {
                                popUpTo(navController.graph.findStartDestination().id) {
                                    saveState = true
                                }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = { Icon(item.icon, contentDescription = item.label) },
                        modifier = Modifier.padding(NavigationDrawerItemDefaults.ItemPadding)
                    )
                }
            }
        }
    ) {
        Scaffold(
            topBar = {
                Column {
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
                    if (showDashboardChrome) {
                        TopAppBar(
                            title = { Text(currentTitle, fontWeight = FontWeight.SemiBold) },
                            navigationIcon = {
                                IconButton(onClick = { scope.launch { drawerState.open() } }) {
                                    Icon(
                                        imageVector = Icons.Default.Menu,
                                        contentDescription = "Open vertical dashboard menu"
                                    )
                                }
                            }
                        )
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
                        onOpenPairDevice = { navController.navigate(Routes.PAIR_DEVICE) }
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
}
