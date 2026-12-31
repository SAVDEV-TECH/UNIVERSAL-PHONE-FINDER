package com.savdevtech.universalphonefinder.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Looper
import androidx.core.content.ContextCompat
import java.time.Instant
import java.util.Locale
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

data class GlobalFix(
    val latitude: Double,
    val longitude: Double,
    val accuracyMeters: Int,
    val provider: String,
    val capturedAtIso: String = Instant.now().toString()
) {
    val label: String get() = GlobalLocationHelper.formatGlobalLabel(latitude, longitude, accuracyMeters)
    val googleMapsUrl: String get() = GlobalLocationHelper.buildGoogleMapsUrl(latitude, longitude)
}

/**
 * Worldwide GPS & Network location helper (works in any country, anywhere, anytime).
 * Zero mocked coordinates — reads real WGS-84 coordinates directly from Android LocationManager.
 */
object GlobalLocationHelper {

    fun hasLocationPermission(context: Context): Boolean {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    fun formatGlobalLabel(lat: Double, lng: Double, accuracyMeters: Int): String {
        val latStr = String.format(Locale.US, "%.5f", lat)
        val lngStr = String.format(Locale.US, "%.5f", lng)
        return "GPS $latStr, $lngStr (±${accuracyMeters.coerceAtLeast(1)}m)"
    }

    fun buildGoogleMapsUrl(lat: Double, lng: Double): String {
        val latStr = String.format(Locale.US, "%.5f", lat)
        val lngStr = String.format(Locale.US, "%.5f", lng)
        return "https://www.google.com/maps/search/?api=1&query=$latStr,$lngStr"
    }

    fun buildSosShareMessage(
        deviceName: String,
        batteryPercent: Int,
        fix: GlobalFix?
    ): String {
        val timeUtc = Instant.now().toString()
        return if (fix != null) {
            "EMERGENCY SOS from Universal Phone Tracker!\n" +
                "Device: $deviceName (Battery: $batteryPercent%)\n" +
                "Live Worldwide Location: ${fix.label}\n" +
                "Google Maps: ${fix.googleMapsUrl}\n" +
                "UTC Time: $timeUtc"
        } else {
            "EMERGENCY SOS from Universal Phone Tracker!\n" +
                "Device: $deviceName (Battery: $batteryPercent%)\n" +
                "Track live at: https://universal-phone-tracker.cloud.run\n" +
                "UTC Time: $timeUtc"
        }
    }

    /** Worldwide great-circle distance in kilometers (works across countries and continents). */
    fun haversineDistanceKm(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val earthRadiusKm = 6371.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLng = Math.toRadians(lng2 - lng1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
            sin(dLng / 2) * sin(dLng / 2)
        val c = 2 * atan2(sqrt(a), sqrt(1 - a))
        return earthRadiusKm * c
    }

    fun buildShareIntent(message: String): Intent {
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, "Universal Phone Tracker — Emergency SOS")
            putExtra(Intent.EXTRA_TEXT, message)
        }
        return Intent.createChooser(sendIntent, "Send via WhatsApp / SMS").apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }

    fun buildCarNavigationUrl(destination: String): String {
        val encoded = android.net.Uri.encode(destination.trim())
        return "https://www.google.com/maps/dir/?api=1&destination=$encoded&travelmode=driving"
    }

    fun buildFriendShareUrl(baseUrl: String, shareToken: String): String {
        val cleanBase = baseUrl.trim().trimEnd('/')
        return "$cleanBase/?track=$shareToken"
    }

    fun buildFriendInviteMessage(friendName: String, tripLabel: String, shareUrl: String): String {
        return "Hi $friendName, tap this Universal Phone Tracker link so I can follow your live location ($tripLabel): $shareUrl"
    }

    @SuppressLint("MissingPermission")
    fun startCarSpeedUpdates(
        context: Context,
        onUpdate: (speedKmh: Int, fix: GlobalFix) -> Unit,
        onError: (String) -> Unit
    ): () -> Unit {
        if (!hasLocationPermission(context)) {
            onError("Allow Location permission to track live car speed and GPS.")
            return {}
        }
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        if (lm == null) {
            onError("Location service unavailable.")
            return {}
        }
        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                val kmh = if (location.hasSpeed() && location.speed >= 0f) {
                    (location.speed * 3.6f).toInt()
                } else {
                    0
                }
                onUpdate(kmh, toFix(location))
            }
        }
        var started = false
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2_500L, 2f, listener, Looper.getMainLooper())
                started = true
            }
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 5_000L, 5f, listener, Looper.getMainLooper())
                started = true
            }
        } catch (err: Exception) {
            onError(err.message ?: "Unable to start Car GPS tracking.")
            return {}
        }
        if (!started) {
            onError("Turn on phone GPS / Location in Quick Settings, then tap Start Car Mode.")
            return {}
        }
        return {
            runCatching { lm.removeUpdates(listener) }
        }
    }

    @SuppressLint("MissingPermission")
    fun captureGlobalFix(
        context: Context,
        onComplete: (GlobalFix?, String?) -> Unit
    ) {
        if (!hasLocationPermission(context)) {
            onComplete(null, "Location permission not granted yet. Allow Location to pin worldwide GPS.")
            return
        }
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        if (lm == null) {
            onComplete(null, "Location service unavailable on this device.")
            return
        }

        val providers = listOf(
            LocationManager.GPS_PROVIDER,
            LocationManager.NETWORK_PROVIDER,
            LocationManager.PASSIVE_PROVIDER
        )

        var bestLast: Location? = null
        for (p in providers) {
            try {
                val loc = lm.getLastKnownLocation(p)
                if (loc != null && (bestLast == null || loc.time > bestLast.time)) {
                    bestLast = loc
                }
            } catch (_: Exception) {
            }
        }

        val activeProvider = when {
            lm.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
            lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
            else -> null
        }

        if (activeProvider == null) {
            if (bestLast != null) {
                onComplete(toFix(bestLast), null)
            } else {
                onComplete(null, "Turn on phone GPS / Location in Quick Settings, then tap again.")
            }
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                val signal = CancellationSignal()
                lm.getCurrentLocation(
                    activeProvider,
                    signal,
                    ContextCompat.getMainExecutor(context)
                ) { location ->
                    val chosen = location ?: bestLast
                    if (chosen != null) {
                        onComplete(toFix(chosen), null)
                    } else {
                        onComplete(null, "Waiting for GPS satellites — move near a window or turn on Wi-Fi/Mobile Data.")
                    }
                }
                return
            } catch (_: Exception) {
                // Fall through to legacy listener or last known
            }
        }

        if (bestLast != null) {
            onComplete(toFix(bestLast), null)
            return
        }

        try {
            val listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    lm.removeUpdates(this)
                    onComplete(toFix(location), null)
                }
            }
            @Suppress("DEPRECATION")
            lm.requestSingleUpdate(activeProvider, listener, Looper.getMainLooper())
        } catch (err: Exception) {
            onComplete(null, err.message ?: "Unable to obtain GPS fix.")
        }
    }

    private fun toFix(loc: Location): GlobalFix = GlobalFix(
        latitude = loc.latitude,
        longitude = loc.longitude,
        accuracyMeters = loc.accuracy.toInt().coerceAtLeast(1),
        provider = loc.provider ?: "gps"
    )
}
