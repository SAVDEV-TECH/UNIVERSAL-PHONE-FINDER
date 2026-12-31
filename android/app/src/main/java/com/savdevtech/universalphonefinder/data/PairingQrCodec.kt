package com.savdevtech.universalphonefinder.data

import android.graphics.Bitmap
import android.graphics.Color
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONObject
import java.net.URLDecoder
import java.net.URLEncoder

data class PairingQrPayload(
    val targetDeviceId: String,
    val pairingCode: String
)

/**
 * Standardized QR payload codec for trusted-device pairing (Product Plan Section 13).
 * Format: upf://pair?device=<target_device_uuid>&code=<one_time_code>
 */
object PairingQrCodec {
    private val UUID_REGEX = Regex(
        "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
    )
    private val CODE_REGEX = Regex("^[A-Za-z0-9-]{6,24}$")

    fun encode(targetDeviceId: String, pairingCode: String): String {
        val dev = URLEncoder.encode(targetDeviceId.trim(), "UTF-8")
        val code = URLEncoder.encode(pairingCode.trim().uppercase(), "UTF-8")
        return "upt://pair?device=$dev&code=$code"
    }

    fun decode(raw: String): PairingQrPayload? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null

        // 1. Standard URI format: upt://pair?device=...&code=... (also accepts legacy upf://pair?)
        if (trimmed.startsWith("upt://pair?", ignoreCase = true) || trimmed.startsWith("upf://pair?", ignoreCase = true)) {
            val query = trimmed.substringAfter('?', "")
            val params = mutableMapOf<String, String>()
            query.split('&').forEach { pair ->
                val idx = pair.indexOf('=')
                if (idx > 0) {
                    val k = URLDecoder.decode(pair.substring(0, idx), "UTF-8")
                    val v = URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
                    params[k] = v
                }
            }
            return validate(params["device"], params["code"])
        }

        // 2. JSON fallback: {"target_device_id":"...","pairing_code":"..."}
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
            return runCatching {
                val obj = JSONObject(trimmed)
                val deviceId = obj.optString("target_device_id").ifBlank { obj.optString("device") }
                val code = obj.optString("pairing_code").ifBlank { obj.optString("code") }
                validate(deviceId, code)
            }.getOrNull()
        }

        return null
    }

    private fun validate(deviceId: String?, code: String?): PairingQrPayload? {
        val cleanId = deviceId?.trim().orEmpty()
        val cleanCode = code?.trim()?.uppercase().orEmpty()
        if (!UUID_REGEX.matches(cleanId) || !CODE_REGEX.matches(cleanCode)) {
            return null
        }
        return PairingQrPayload(targetDeviceId = cleanId, pairingCode = cleanCode)
    }

    fun generateQrBitmap(payload: String, sizePx: Int = 512): Bitmap? {
        return runCatching {
            val hints = mapOf(
                EncodeHintType.MARGIN to 2,
                EncodeHintType.CHARACTER_SET to "UTF-8"
            )
            val matrix = QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, sizePx, sizePx, hints)
            val bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
            for (x in 0 until sizePx) {
                for (y in 0 until sizePx) {
                    bitmap.setPixel(x, y, if (matrix[x, y]) Color.BLACK else Color.WHITE)
                }
            }
            bitmap
        }.getOrNull()
    }
}
