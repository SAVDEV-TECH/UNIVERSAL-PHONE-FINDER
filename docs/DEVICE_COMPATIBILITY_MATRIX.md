# Device Compatibility & Field Testing Matrix

Per Product Plan Sections 9 & 16, Universal Phone Finder maintains an honest, documented device/OS compatibility matrix rather than claiming universal background behaviour across all manufacturers.

## Target Release Gates (Section 9 & 16)

| Measure | Suggested Pre-Beta Gate | How Measured |
| --- | --- | --- |
| Pattern detection recall | >= 95% true detection in controlled test set | DSP JUnit suite + real-room trial logs in Find Activity Test Dashboard |
| False activations | < 1 false alert per 8 active listening hours | Real-room trials (music, TV, fan, conversation, traffic) |
| Trigger-to-alert latency | P95 <= 2.0 seconds after final valid clap | `detectionLatencyMs` logged locally (no audio stored) |
| Battery impact | Measured & disclosed for 1-hour active session | Android Battery Historian / `adb shell dumpsys batterystats` on low/mid/high-tier phones |
| Remote command states | Honest `delivered`, `acknowledged`, `expired`, `failed` | Automated API tests + offline/Wi-Fi/mobile-data device trials |
| Privacy & security | Zero ambient audio upload/storage; auth/pairing tests pass | Code audit + API security test suite |

## Manufacturer & OS Test Matrix

| Device Tier | Example Models | Target Android API | Known OEM Background Notes | Status |
| --- | --- | --- | --- | --- |
| Low-end | Tecno Spark / Pop series | Android 11–14 (API 30–34) | HiOS Phone Master may kill foreground services under power saving; user must review Battery Optimisation guidance | Planned real-device trial |
| Low-to-mid | Infinix Hot / Note series | Android 12–14 (API 31–34) | XOS Power Marathon restricts background restarts; verify persistent notification survives screen lock | Planned real-device trial |
| Mid-range | Samsung Galaxy A-series | Android 13–15 (API 33–35) | One UI Sleeping / Deep Sleeping apps list; advise adding app to Never Sleeping apps if desired | Planned real-device trial |
| Reference | Google Pixel 7 / 8 / 9 | Android 14–15 (API 34–35) | Baseline Android 14+ `FOREGROUND_SERVICE_TYPE_MICROPHONE` enforcement & DND alarm audio check | Planned real-device trial |

## Mandatory Real-Device Test Scenarios (Section 16)
1. Screen unlocked vs. screen locked (30+ minutes idle in Find Mode).
2. Phone on Silent, Vibrate, and Do Not Disturb (document whether alarm sound plays or falls back to vibration).
3. Low battery (<15%) and Android Battery Saver enabled.
4. Acoustic environments: quiet bedroom, living room with TV/music, conversation, ceiling fan/AC rumble, street traffic, tiled/echoey hallway.
5. Lifecycle & permission resilience: microphone permission denied, permission revoked mid-session, notifications disabled, app force-stopped, device rebooted.
6. Remote companion command when target is online on Wi-Fi, on mobile data, offline (must report honest failure + `last_seen_at`), or after link revocation (must return `403`).
