package com.savdevtech.universalphonefinder.data

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build

/**
 * Collects real on-device hardware, battery, memory, and network diagnostics
 * for Home Dashboard Device Health and the System Diagnostics & Testing Centre.
 */
object DeviceTelemetryCollector {

    fun collect(
        context: Context,
        hasMicPermission: Boolean,
        hasNotifPermission: Boolean,
        ignoringBatteryOptimizations: Boolean,
        hasPushToken: Boolean
    ): DeviceHealthSnapshot {
        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val batteryPct = if (level >= 0 && scale > 0) ((level * 100) / scale).coerceIn(0, 100) else 85
        val status = batteryIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        val tempTenths = batteryIntent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 280) ?: 280
        val tempC = tempTenths / 10f

        val (networkLabel, isOnline) = readNetwork(context)

        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        am?.getMemoryInfo(memInfo)
        val availMb = memInfo.availMem / (1024L * 1024L)
        val totalMb = (memInfo.totalMem / (1024L * 1024L)).coerceAtLeast(1L)

        val score = computeHealthScore(
            hasMicPermission = hasMicPermission,
            hasNotifPermission = hasNotifPermission,
            ignoringBatteryOptimizations = ignoringBatteryOptimizations,
            isOnline = isOnline,
            batteryPercent = batteryPct,
            hasPushToken = hasPushToken
        )

        return DeviceHealthSnapshot(
            manufacturer = Build.MANUFACTURER.replaceFirstChar { it.uppercase() },
            model = Build.MODEL,
            androidVersion = "Android ${Build.VERSION.RELEASE}",
            sdkInt = Build.VERSION.SDK_INT,
            batteryPercent = batteryPct,
            isCharging = isCharging,
            batteryTempC = tempC,
            networkLabel = networkLabel,
            isOnline = isOnline,
            availableRamMb = availMb,
            totalRamMb = totalMb,
            healthScorePercent = score
        )
    }

    fun computeHealthScore(
        hasMicPermission: Boolean,
        hasNotifPermission: Boolean,
        ignoringBatteryOptimizations: Boolean,
        isOnline: Boolean,
        batteryPercent: Int,
        hasPushToken: Boolean
    ): Int {
        var score = 0
        if (hasMicPermission) score += 25
        if (hasNotifPermission) score += 20
        if (ignoringBatteryOptimizations) score += 20
        if (isOnline) score += 15
        if (batteryPercent > 15) score += 10
        if (hasPushToken) score += 10
        return score.coerceIn(0, 100)
    }

    private fun readNetwork(context: Context): Pair<String, Boolean> {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return "Unknown" to false
        val active = cm.activeNetwork ?: return "Offline" to false
        val caps = cm.getNetworkCapabilities(active) ?: return "Offline" to false
        val connected = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        if (!connected) return "Offline" to false
        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi" to true
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile 4G/5G" to true
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet" to true
            else -> "Connected" to true
        }
    }
}
