package com.savdevtech.universalphonefinder.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class RemoteDeviceDto(
    val id: String,
    val deviceName: String,
    val platform: String,
    val osVersion: String,
    val hasPushToken: Boolean,
    val lastSeenAt: String
)

data class TrustedLinkDto(
    val id: String,
    val deviceId: String,
    val linkedDeviceId: String,
    val status: String,
    val createdAt: String
)

data class PairingCodeDto(
    val pairingCode: String,
    val targetDeviceId: String,
    val expiresAt: String
)

data class RemoteFindCommandDto(
    val id: String,
    val senderDeviceId: String,
    val targetDeviceId: String,
    val requestedActions: List<String>,
    val status: String,
    val createdAt: String,
    val expiresAt: String,
    val failureReason: String?,
    val deliveryNote: String? = null,
    val targetLastSeenAt: String? = null
)

data class AuthResponseDto(
    val accessToken: String,
    val refreshToken: String,
    val emailOrPhone: String
)

data class RegisterDeviceResponseDto(
    val device: RemoteDeviceDto,
    val deviceSecret: String
)

data class LiveTripDto(
    val id: String,
    val friendName: String,
    val tripLabel: String,
    val shareToken: String,
    val status: String,
    val motionState: String,
    val latestLat: Double?,
    val latestLng: Double?,
    val latestSpeedKmh: Double?,
    val batteryPercent: Int?,
    val placeNote: String?,
    val trailCount: Int,
    val updatedAt: String
)

/**
 * Lightweight companion REST client covering all Section 11 backend API routes.
 * Local clap detection NEVER depends on this client.
 */
class CompanionApiClient {

    suspend fun registerAccount(baseUrl: String, emailOrPhone: String, password: String): Result<AuthResponseDto> =
        postAuth(baseUrl, "/v1/auth/register", emailOrPhone, password)

    suspend fun loginAccount(baseUrl: String, emailOrPhone: String, password: String): Result<AuthResponseDto> =
        postAuth(baseUrl, "/v1/auth/login", emailOrPhone, password)

    private suspend fun postAuth(
        baseUrl: String,
        path: String,
        emailOrPhone: String,
        password: String
    ): Result<AuthResponseDto> = requestJson(
        method = "POST",
        baseUrl = baseUrl,
        path = path,
        token = null,
        body = JSONObject().apply {
            put("email_or_phone", emailOrPhone)
            put("password", password)
        }
    ).map { json ->
        AuthResponseDto(
            accessToken = json.getString("access_token"),
            refreshToken = json.getString("refresh_token"),
            emailOrPhone = json.getJSONObject("user").getString("email_or_phone")
        )
    }

    suspend fun registerDevice(
        baseUrl: String,
        token: String,
        deviceName: String,
        osVersion: String,
        pushTokenRef: String?
    ): Result<RegisterDeviceResponseDto> = requestJson(
        method = "POST",
        baseUrl = baseUrl,
        path = "/v1/devices/register",
        token = token,
        body = JSONObject().apply {
            put("device_name", deviceName)
            put("platform", "android")
            put("os_version", osVersion)
            if (!pushTokenRef.isNullOrBlank()) put("push_token_ref", pushTokenRef)
        }
    ).map { json ->
        RegisterDeviceResponseDto(
            device = parseDevice(json.getJSONObject("device")),
            deviceSecret = json.getString("device_secret")
        )
    }

    suspend fun listDevices(baseUrl: String, token: String): Result<List<RemoteDeviceDto>> =
        requestJson("GET", baseUrl, "/v1/devices", token, null).map { json ->
            val arr = json.optJSONArray("devices") ?: JSONArray()
            List(arr.length()) { i -> parseDevice(arr.getJSONObject(i)) }
        }

    suspend fun updateDevicePushToken(
        baseUrl: String,
        token: String,
        deviceId: String,
        pushTokenRef: String
    ): Result<RemoteDeviceDto> = requestJson(
        method = "PATCH",
        baseUrl = baseUrl,
        path = "/v1/devices/$deviceId",
        token = token,
        body = JSONObject().apply {
            put("push_token_ref", pushTokenRef)
            put("heartbeat", true)
        }
    ).map { json -> parseDevice(json.getJSONObject("device")) }

    suspend fun syncGlobalLocation(
        baseUrl: String,
        token: String,
        deviceId: String,
        locationLabel: String,
        batteryPercent: Int,
        networkStatus: String
    ): Result<RemoteDeviceDto> = requestJson(
        method = "PATCH",
        baseUrl = baseUrl,
        path = "/v1/devices/$deviceId",
        token = token,
        body = JSONObject().apply {
            put("location_sharing_enabled", true)
            put("last_known_location", locationLabel)
            put("battery_percent", batteryPercent)
            put("network_status", networkStatus)
            put("app_install_status", "Android APK v7.1")
            put("heartbeat", true)
        }
    ).map { json -> parseDevice(json.getJSONObject("device")) }

    suspend fun createPairingCode(baseUrl: String, token: String, deviceId: String): Result<PairingCodeDto> =
        requestJson("POST", baseUrl, "/v1/devices/$deviceId/pairing-codes", token, JSONObject()).map { json ->
            PairingCodeDto(
                pairingCode = json.getString("pairing_code"),
                targetDeviceId = json.getString("target_device_id"),
                expiresAt = json.getString("expires_at")
            )
        }

    suspend fun acceptPairingLink(
        baseUrl: String,
        token: String,
        targetDeviceId: String,
        companionDeviceId: String,
        pairingCode: String
    ): Result<TrustedLinkDto> = requestJson(
        method = "POST",
        baseUrl = baseUrl,
        path = "/v1/device-links/accept",
        token = token,
        body = JSONObject().apply {
            put("target_device_id", targetDeviceId)
            put("companion_device_id", companionDeviceId)
            put("pairing_code", pairingCode)
            put("explicit_approval", true)
        }
    ).map { json -> parseLink(json.getJSONObject("link")) }

    suspend fun listTrustedLinks(baseUrl: String, token: String): Result<List<TrustedLinkDto>> =
        requestJson("GET", baseUrl, "/v1/device-links", token, null).map { json ->
            val arr = json.optJSONArray("links") ?: JSONArray()
            List(arr.length()) { i -> parseLink(arr.getJSONObject(i)) }
        }

    suspend fun revokeTrustedLink(baseUrl: String, token: String, linkId: String): Result<TrustedLinkDto> =
        requestJson("DELETE", baseUrl, "/v1/device-links/$linkId", token, null).map { json ->
            parseLink(json.getJSONObject("link"))
        }

    suspend fun sendFindCommand(
        baseUrl: String,
        token: String,
        senderDeviceId: String,
        targetDeviceId: String,
        actions: List<String>,
        expiresInSeconds: Int = 60
    ): Result<RemoteFindCommandDto> = requestJson(
        method = "POST",
        baseUrl = baseUrl,
        path = "/v1/find-commands",
        token = token,
        body = JSONObject().apply {
            put("sender_device_id", senderDeviceId)
            put("target_device_id", targetDeviceId)
            put("requested_actions", JSONArray(actions))
            put("expires_in_seconds", expiresInSeconds)
        }
    ).map { json ->
        parseCommand(
            json.getJSONObject("command"),
            deliveryNote = json.optString("delivery_note").takeIf { it.isNotBlank() },
            targetLastSeenAt = json.optString("target_last_seen_at").takeIf { it.isNotBlank() }
        )
    }

    suspend fun listFindCommands(baseUrl: String, token: String): Result<List<RemoteFindCommandDto>> =
        requestJson("GET", baseUrl, "/v1/find-commands", token, null).map { json ->
            val arr = json.optJSONArray("commands") ?: JSONArray()
            List(arr.length()) { i -> parseCommand(arr.getJSONObject(i)) }
        }

    suspend fun acknowledgeFindCommand(
        baseUrl: String,
        token: String,
        commandId: String,
        targetDeviceId: String,
        deviceSecret: String
    ): Result<RemoteFindCommandDto> = requestJson(
        method = "POST",
        baseUrl = baseUrl,
        path = "/v1/find-commands/$commandId/ack",
        token = token,
        body = JSONObject().apply {
            put("target_device_id", targetDeviceId)
            put("device_secret", deviceSecret)
            put("alert_started", true)
        }
    ).map { json -> parseCommand(json.getJSONObject("command")) }

    suspend fun exportPrivacyData(baseUrl: String, token: String): Result<String> =
        requestJson("GET", baseUrl, "/v1/privacy/export", token, null).map { it.toString(2) }

    suspend fun deleteAccount(baseUrl: String, token: String): Result<Boolean> =
        requestJson("DELETE", baseUrl, "/v1/account", token, null).map { it.optBoolean("deleted", true) }

    suspend fun listLiveTrips(baseUrl: String, token: String): Result<List<LiveTripDto>> =
        requestJson("GET", baseUrl, "/v1/live-trips", token, null).map { json ->
            val arr = json.optJSONArray("trips") ?: JSONArray()
            List(arr.length()) { i -> parseLiveTrip(arr.getJSONObject(i)) }
        }

    suspend fun createLiveTrip(
        baseUrl: String,
        token: String,
        friendName: String,
        tripLabel: String,
        ownerName: String
    ): Result<LiveTripDto> = requestJson(
        method = "POST",
        baseUrl = baseUrl,
        path = "/v1/live-trips",
        token = token,
        body = JSONObject().apply {
            put("friend_name", friendName)
            put("trip_label", tripLabel.ifBlank { "Live Call / Travel Share" })
            put("owner_name", ownerName.ifBlank { "Lematinho" })
            put("expires_in_minutes", 180)
        }
    ).map { json -> parseLiveTrip(json.getJSONObject("trip")) }

    suspend fun deleteLiveTrip(baseUrl: String, token: String, tripId: String): Result<Boolean> =
        requestJson("DELETE", baseUrl, "/v1/live-trips/$tripId", token, null).map { it.optBoolean("deleted", true) }

    private fun parseLiveTrip(obj: JSONObject): LiveTripDto {
        val trailArr = obj.optJSONArray("trail")
        return LiveTripDto(
            id = obj.getString("id"),
            friendName = obj.optString("friend_name", "Friend"),
            tripLabel = obj.optString("trip_label", "Live Trip"),
            shareToken = obj.optString("share_token", ""),
            status = obj.optString("status", "pending_consent"),
            motionState = obj.optString("motion_state", "Waiting for friend"),
            latestLat = if (obj.isNull("latest_lat")) null else obj.optDouble("latest_lat"),
            latestLng = if (obj.isNull("latest_lng")) null else obj.optDouble("latest_lng"),
            latestSpeedKmh = if (obj.isNull("latest_speed_kmh")) null else obj.optDouble("latest_speed_kmh"),
            batteryPercent = if (obj.isNull("battery_percent")) null else obj.optInt("battery_percent"),
            placeNote = obj.optString("place_note").takeIf { it.isNotBlank() && it != "null" },
            trailCount = trailArr?.length() ?: 0,
            updatedAt = obj.optString("updated_at", "")
        )
    }

    private suspend fun requestJson(
        method: String,
        baseUrl: String,
        path: String,
        token: String?,
        body: JSONObject?
    ): Result<JSONObject> = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        var conn: HttpURLConnection? = null
        try {
            val url = URL("$cleanBase$path")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 8_000
                readTimeout = 8_000
                setRequestProperty("Accept", "application/json")
                if (!token.isNullOrBlank()) {
                    setRequestProperty("Authorization", "Bearer $token")
                }
                if (body != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    OutputStreamWriter(outputStream, Charsets.UTF_8).use { writer ->
                        writer.write(body.toString())
                    }
                }
            }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val raw = stream?.let { s ->
                BufferedReader(InputStreamReader(s, Charsets.UTF_8)).use { it.readText() }
            }.orEmpty()

            val parsed = if (raw.isNotBlank()) JSONObject(raw) else JSONObject()
            if (code in 200..299) {
                Result.success(parsed)
            } else {
                val msg = parsed.optString("message").ifBlank { "HTTP $code error" }
                Result.failure(IllegalStateException(msg))
            }
        } catch (e: Exception) {
            Result.failure(e)
        } finally {
            conn?.disconnect()
        }
    }

    private fun parseDevice(o: JSONObject) = RemoteDeviceDto(
        id = o.getString("id"),
        deviceName = o.getString("device_name"),
        platform = o.getString("platform"),
        osVersion = o.optString("os_version", ""),
        hasPushToken = o.optBoolean("has_push_token", false),
        lastSeenAt = o.optString("last_seen_at", "")
    )

    private fun parseLink(o: JSONObject) = TrustedLinkDto(
        id = o.getString("id"),
        deviceId = o.getString("device_id"),
        linkedDeviceId = o.getString("linked_device_id"),
        status = o.getString("status"),
        createdAt = o.optString("created_at", "")
    )

    private fun parseCommand(
        o: JSONObject,
        deliveryNote: String? = null,
        targetLastSeenAt: String? = null
    ): RemoteFindCommandDto {
        val actionsArr = o.optJSONArray("requested_actions") ?: JSONArray()
        val actions = List(actionsArr.length()) { idx -> actionsArr.getString(idx) }
        return RemoteFindCommandDto(
            id = o.getString("id"),
            senderDeviceId = o.getString("sender_device_id"),
            targetDeviceId = o.getString("target_device_id"),
            requestedActions = actions,
            status = o.getString("status"),
            createdAt = o.optString("created_at", ""),
            expiresAt = o.optString("expires_at", ""),
            failureReason = o.optString("failure_reason").takeIf { it.isNotBlank() && it != "null" },
            deliveryNote = deliveryNote,
            targetLastSeenAt = targetLastSeenAt
        )
    }
}
