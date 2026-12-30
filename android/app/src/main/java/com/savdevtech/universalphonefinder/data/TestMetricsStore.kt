package com.savdevtech.universalphonefinder.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject

enum class ActivityEventKind(val label: String) {
    DETECTION_TRIGGERED("Clap pattern detected"),
    MISSED_PATTERN("Missed pattern (user marked)"),
    FALSE_ACTIVATION("False activation (user marked)"),
    REMOTE_COMMAND_SENT("Remote Tracker sent"),
    REMOTE_COMMAND_RECEIVED("Remote Tracker received"),
    CALIBRATION_COMPLETED("Room calibration completed"),
    FIND_MODE_STARTED("Tracker Mode started"),
    FIND_MODE_STOPPED("Tracker Mode stopped")
}

data class FinderActivityEntry(
    val id: String,
    val timestampMs: Long,
    val kind: ActivityEventKind,
    val detail: String,
    val latencyMs: Long? = null,
    val confidence: Double? = null
)

data class TestDashboardMetrics(
    val detectionsCount: Int = 0,
    val missedPatternsCount: Int = 0,
    val falseActivationsCount: Int = 0,
    val totalListeningSeconds: Long = 0L,
    val medianLatencyMs: Long? = null,
    val recentEntries: List<FinderActivityEntry> = emptyList()
) {
    val estimatedRecallPercent: Int?
        get() {
            val total = detectionsCount + missedPatternsCount
            if (total == 0) return null
            return ((detectionsCount * 100.0) / total).toInt()
        }

    val falseAlertsPerHour: Double
        get() {
            val hours = totalListeningSeconds / 3600.0
            if (hours <= 0.001) return falseActivationsCount.toDouble()
            return falseActivationsCount / hours
        }
}

/**
 * Local-only Test Dashboard & Find Activity store (Product Plan Section 13 & 20).
 * Privacy invariant: stores only timestamps, event types, latency, and confidence scalars.
 * Zero audio samples or recordings are ever saved.
 */
class TestMetricsStore(context: Context) {
    private val prefs = context.getSharedPreferences("upf_test_metrics", Context.MODE_PRIVATE)
    private val _metrics = MutableStateFlow(loadMetrics())
    val metrics: StateFlow<TestDashboardMetrics> = _metrics.asStateFlow()

    fun recordEvent(
        kind: ActivityEventKind,
        detail: String,
        latencyMs: Long? = null,
        confidence: Double? = null
    ) {
        val current = _metrics.value
        val entry = FinderActivityEntry(
            id = "${System.currentTimeMillis()}-${(0..9999).random()}",
            timestampMs = System.currentTimeMillis(),
            kind = kind,
            detail = detail,
            latencyMs = latencyMs,
            confidence = confidence
        )
        val updatedEntries = (listOf(entry) + current.recentEntries).take(60)
        val detections = current.detectionsCount + if (kind == ActivityEventKind.DETECTION_TRIGGERED) 1 else 0
        val missed = current.missedPatternsCount + if (kind == ActivityEventKind.MISSED_PATTERN) 1 else 0
        val falseAlerts = current.falseActivationsCount + if (kind == ActivityEventKind.FALSE_ACTIVATION) 1 else 0

        val latencies = updatedEntries.mapNotNull { it.latencyMs }.sorted()
        val medianLatency = latencies.takeIf { it.isNotEmpty() }?.let { it[it.size / 2] }

        val next = current.copy(
            detectionsCount = detections,
            missedPatternsCount = missed,
            falseActivationsCount = falseAlerts,
            medianLatencyMs = medianLatency,
            recentEntries = updatedEntries
        )
        persist(next)
        _metrics.value = next
    }

    fun addListeningSeconds(seconds: Long) {
        if (seconds <= 0) return
        val next = _metrics.value.copy(
            totalListeningSeconds = _metrics.value.totalListeningSeconds + seconds
        )
        persist(next)
        _metrics.value = next
    }

    fun clearAll() {
        prefs.edit().clear().apply()
        _metrics.value = TestDashboardMetrics()
    }

    fun exportPrivacySafeJson(): String {
        val m = _metrics.value
        val root = JSONObject().apply {
            put("privacy_guarantee", "Zero raw audio or ambient recordings stored.")
            put("detections_count", m.detectionsCount)
            put("missed_patterns_count", m.missedPatternsCount)
            put("false_activations_count", m.falseActivationsCount)
            put("total_listening_seconds", m.totalListeningSeconds)
            put("median_latency_ms", m.medianLatencyMs ?: JSONObject.NULL)
            val arr = JSONArray()
            m.recentEntries.forEach { e ->
                arr.put(
                    JSONObject().apply {
                        put("timestamp_ms", e.timestampMs)
                        put("kind", e.kind.name)
                        put("detail", e.detail)
                        if (e.latencyMs != null) put("latency_ms", e.latencyMs)
                        if (e.confidence != null) put("confidence", e.confidence)
                    }
                )
            }
            put("recent_entries", arr)
        }
        return root.toString(2)
    }

    private fun persist(m: TestDashboardMetrics) {
        val arr = JSONArray()
        m.recentEntries.forEach { e ->
            arr.put(
                JSONObject().apply {
                    put("id", e.id)
                    put("ts", e.timestampMs)
                    put("kind", e.kind.name)
                    put("detail", e.detail)
                    if (e.latencyMs != null) put("lat", e.latencyMs)
                    if (e.confidence != null) put("conf", e.confidence)
                }
            )
        }
        prefs.edit()
            .putInt("detections", m.detectionsCount)
            .putInt("missed", m.missedPatternsCount)
            .putInt("false_alerts", m.falseActivationsCount)
            .putLong("listening_sec", m.totalListeningSeconds)
            .putString("entries_json", arr.toString())
            .apply()
    }

    private fun loadMetrics(): TestDashboardMetrics {
        val entries = mutableListOf<FinderActivityEntry>()
        val raw = prefs.getString("entries_json", null)
        if (!raw.isNullOrBlank()) {
            try {
                val arr = JSONArray(raw)
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val kind = ActivityEventKind.entries.firstOrNull { it.name == o.optString("kind") }
                        ?: continue
                    entries += FinderActivityEntry(
                        id = o.optString("id"),
                        timestampMs = o.optLong("ts"),
                        kind = kind,
                        detail = o.optString("detail"),
                        latencyMs = if (o.has("lat")) o.optLong("lat") else null,
                        confidence = if (o.has("conf")) o.optDouble("conf") else null
                    )
                }
            } catch (_: Exception) {
                // Reset corrupt JSON safely
            }
        }
        val latencies = entries.mapNotNull { it.latencyMs }.sorted()
        return TestDashboardMetrics(
            detectionsCount = prefs.getInt("detections", 0),
            missedPatternsCount = prefs.getInt("missed", 0),
            falseActivationsCount = prefs.getInt("false_alerts", 0),
            totalListeningSeconds = prefs.getLong("listening_sec", 0L),
            medianLatencyMs = latencies.takeIf { it.isNotEmpty() }?.let { it[it.size / 2] },
            recentEntries = entries
        )
    }
}
