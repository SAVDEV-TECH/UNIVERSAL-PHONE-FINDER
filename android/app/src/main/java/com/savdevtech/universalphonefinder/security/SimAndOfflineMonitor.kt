package com.savdevtech.universalphonefinder.security

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.telephony.TelephonyManager

data class SimOfflineStatus(
    val simStateLabel: String,
    val simPresent: Boolean,
    val networkOnline: Boolean,
    val transportLabel: String
)

/**
 * Real Android SIM-Card & Offline Recovery Status Monitor (v8.0).
 * Reads TelephonyManager.simState (no dangerous READ_PHONE_STATE required for basic simState)
 * and ConnectivityManager transport capabilities so users immediately know if SIM was removed or offline.
 */
object SimAndOfflineMonitor {

    fun inspect(context: Context): SimOfflineStatus {
        val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        val simState = runCatching { tm?.simState ?: TelephonyManager.SIM_STATE_UNKNOWN }
            .getOrDefault(TelephonyManager.SIM_STATE_UNKNOWN)
        val simLabel = mapSimStateLabel(simState)
        val simPresent = simState == TelephonyManager.SIM_STATE_READY ||
            simState == TelephonyManager.SIM_STATE_PIN_REQUIRED ||
            simState == TelephonyManager.SIM_STATE_PUK_REQUIRED ||
            simState == TelephonyManager.SIM_STATE_NETWORK_LOCKED

        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val caps = runCatching { cm?.getNetworkCapabilities(cm.activeNetwork) }.getOrNull()
        val hasInternet = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        val transport = when {
            caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true -> "Wi-Fi Online"
            caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true -> "Mobile Data Online"
            caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true -> "Ethernet Online"
            else -> "Offline (Last-Gasp Ready)"
        }

        return SimOfflineStatus(
            simStateLabel = simLabel,
            simPresent = simPresent,
            networkOnline = hasInternet,
            transportLabel = transport
        )
    }

    fun mapSimStateLabel(simState: Int): String = when (simState) {
        TelephonyManager.SIM_STATE_READY -> "SIM Ready"
        TelephonyManager.SIM_STATE_ABSENT -> "SIM Removed / Absent"
        TelephonyManager.SIM_STATE_PIN_REQUIRED -> "SIM PIN Locked"
        TelephonyManager.SIM_STATE_PUK_REQUIRED -> "SIM PUK Locked"
        TelephonyManager.SIM_STATE_NETWORK_LOCKED -> "SIM Carrier Locked"
        TelephonyManager.SIM_STATE_NOT_READY -> "SIM Initializing"
        else -> "SIM Status Unknown"
    }
}
