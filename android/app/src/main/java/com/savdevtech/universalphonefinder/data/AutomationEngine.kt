package com.savdevtech.universalphonefinder.data

data class AutomationContext(
    val batteryPercent: Int,
    val isNighttime: Boolean,
    val isLostModeActive: Boolean,
    val isOnHomeWifi: Boolean,
    val isScreenLocked: Boolean
)

/**
 * Deterministic on-device Smart Automation rule evaluator ("When ... And ... Then ...").
 */
object AutomationEngine {
    fun evaluateMatchingRules(
        rules: List<AutomationRule>,
        firedTrigger: AutomationTrigger,
        context: AutomationContext
    ): List<AutomationRule> {
        return rules.filter { rule ->
            rule.enabled &&
                rule.whenTrigger == firedTrigger &&
                matchesTriggerThreshold(firedTrigger, context) &&
                matchesCondition(rule.andCondition, context)
        }
    }

    private fun matchesTriggerThreshold(trigger: AutomationTrigger, ctx: AutomationContext): Boolean {
        return when (trigger) {
            AutomationTrigger.BATTERY_BELOW_15 -> ctx.batteryPercent < 15
            AutomationTrigger.LEFT_HOME_WIFI -> !ctx.isOnHomeWifi
            AutomationTrigger.DOUBLE_CLAP_DETECTED,
            AutomationTrigger.PHONE_RECONNECTED,
            AutomationTrigger.CHARGER_UNPLUGGED -> true
        }
    }

    private fun matchesCondition(condition: AutomationCondition, ctx: AutomationContext): Boolean {
        return when (condition) {
            AutomationCondition.ALWAYS -> true
            AutomationCondition.NIGHTTIME -> ctx.isNighttime
            AutomationCondition.LOST_MODE_ACTIVE -> ctx.isLostModeActive
            AutomationCondition.AWAY_FROM_HOME -> !ctx.isOnHomeWifi
            AutomationCondition.SCREEN_LOCKED -> ctx.isScreenLocked
        }
    }

    fun defaultRules(): List<AutomationRule> = listOf(
        AutomationRule(
            id = "rule-low-batt",
            name = "Low Battery Snapshot Guard",
            whenTrigger = AutomationTrigger.BATTERY_BELOW_15,
            andCondition = AutomationCondition.AWAY_FROM_HOME,
            thenAction = AutomationAction.SEND_LAST_KNOWN_SNAPSHOT,
            enabled = true
        ),
        AutomationRule(
            id = "rule-night-clap",
            name = "Nighttime Flashlight Clap",
            whenTrigger = AutomationTrigger.DOUBLE_CLAP_DETECTED,
            andCondition = AutomationCondition.NIGHTTIME,
            thenAction = AutomationAction.FLASH_TORCH_GENTLE_CHIME,
            enabled = true
        ),
        AutomationRule(
            id = "rule-lost-reconnect",
            name = "Lost Phone Reconnect Alert",
            whenTrigger = AutomationTrigger.PHONE_RECONNECTED,
            andCondition = AutomationCondition.LOST_MODE_ACTIVE,
            thenAction = AutomationAction.NOTIFY_TRUSTED_PEOPLE,
            enabled = true
        )
    )
}
