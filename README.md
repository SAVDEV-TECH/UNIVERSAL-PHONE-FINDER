# Universal Phone Finder

A local-first, privacy-respecting nearby phone finder built around an **Android-first Kotlin implementation** (Jetpack Compose + deterministic on-device DSP clap detection + compliant foreground listening service) and an optional **TypeScript Companion Backend API** (PostgreSQL + trusted-device pairing + remote Find commands).

> **Honest product scope:** Universal Phone Finder helps locate a **nearby** misplaced phone (under cushions, inside bags, across a room) while Find Mode is explicitly enabled or via a best-effort remote command from a paired companion device. It is not a GPS anti-theft tracker and cannot locate a phone that is powered off, out of battery, or out of microphone/network range.

---

## Architecture Overview

```text
UNIVERSAL-PHONE-FINDER/
├── .github/workflows/ci.yml           # GitHub Actions CI (Backend tests, Web build, Android DSP tests & Debug APK)
├── android/                           # Native Kotlin Android App (com.savdevtech.universalphonefinder)
│   └── app/src/main/java/com/savdevtech/universalphonefinder/
│       ├── dsp/                       # Local deterministic DSP (Clap, P1 Whistle, P1 Finger Snap, AdaptiveNoiseFloor, AcousticTriggerEngine)
│       ├── alert/                     # AlertEngine (Alarm stream audio, vibration, optional torch pulse, instant Stop)
│       ├── service/                   # Android 14+ FindModeService, FinderFirebaseMessagingService (FCM), RemoteCommandReceiver
│       ├── data/                      # Local preferences, zero-audio TestMetricsStore, CompanionApiClient
│       ├── state/                     # FinderViewModel
│       └── ui/                        # All 9 Material 3 Compose screens + persistent STOP ALERT top bar
├── backend/                           # TypeScript Companion Backend API (Sections 6, 10, 11, 12)
│   ├── db/schema.sql                  # PostgreSQL DDL for all 7 entities + expiring pairing codes
│   ├── src/                           # Express API, JWT/scrypt auth, Memory & Postgres stores, FCM push provider, rate limiter
│   └── tests/api.test.ts              # Automated functional, security, and abuse-prevention test suite
├── web/                               # TypeScript Web Companion Dashboard (multi-device pairing, remote Find, activity & privacy)
├── docs/
│   ├── DEVICE_COMPATIBILITY_MATRIX.md # Real-device test matrix (Tecno, Infinix, Samsung, Pixel) & release gates
│   └── SECURITY_PRIVACY_MODEL.md      # Threat model, zero-audio guarantees, permissions rationale
└── docker-compose.yml                 # Local PostgreSQL 16 + Backend API (3000) + Web Dashboard (8080)
```

---

## Key Capabilities Implemented (Phases 0–3 + P1 Triggers & Web Companion)

### 1. Android Local-First MVP + P1 Triggers (`android/`)
- **Deterministic On-Device DSP Engine (`dsp/`)**:
  - Processes short `20 ms` frames (`16 kHz`, mono PCM16) in reusable buffers and zeroes buffers immediately — **zero audio retention or upload**.
  - **Clap Pattern Detector (`ClapPatternDetector.kt`)**: 450 Hz high-pass filter, 4-band Goertzel spectral flux & broadband spread, impulse duration caps, adaptive noise floor + **3-second Room Calibration Wizard**, Double/Triple Clap, `Low`/`Medium`/`High` sensitivity, and cooldown.
  - **P1 Whistle Detector (`WhistleDetector.kt`)**: 10-bin Goertzel tonal purity & pitch continuity tracker (`1.15–3.4 kHz`) rejecting broadband noise and low-frequency hum.
  - **P1 Finger-Snap Detector (`SnapPatternDetector.kt`)**: Ultra-short (`<= 80 ms`) high-frequency (`> 1.8 kHz`) sequence detector rejecting low thumps and sustained speech.
  - **Unified Orchestrator (`AcousticTriggerEngine.kt`)**: Runs enabled local triggers with a shared cooldown.
- **Compliant Foreground Listening (`FindModeService.kt`)**:
  - User-initiated only; never starts covertly.
  - Declares `foregroundServiceType="microphone"` and displays a persistent notification with one-tap **Stop Listening** and **Stop Alert** actions.
- **Firebase Cloud Messaging (`FinderFirebaseMessagingService.kt`)**:
  - Rotates refreshed push tokens to `PATCH /v1/devices/:id`.
  - Validates incoming `UPF_FIND_COMMAND` payloads (target device ID & expiry), starts `AlertEngine`, and posts authenticated acknowledgements to `POST /v1/find-commands/:id/ack`.
  - Conditional `google-services` Gradle plugin: builds succeed out-of-the-box without private credentials; drop your Firebase Console config into `android/app/google-services.json` (template in `android/app/google-services.json.example`) to enable live FCM delivery.
- **Alert Engine (`AlertEngine.kt`)**:
  - Plays system alarm sound (`AudioAttributes.USAGE_ALARM`), rhythmic vibration (`VibratorManager`/`Vibrator`), and optional camera LED torch pulse (`CameraManager`) with explicit hardware capability checks.
  - Obvious global **STOP ALERT** bar across every screen plus auto-stop timer.
- **All 9 UX Screens (`ui/screens/`)**:
  1. Welcome
  2. Permissions Setup (Microphone, Notifications, OEM battery guidance)
  3. Home (Large Find Mode toggle, live local RMS meter, quick test)
  4. Trigger Setup (Clap / Whistle / Finger Snap toggles, pattern, sensitivity, Room Calibration wizard, Live Test Mode)
  5. Alert Settings (Sound, volume boost, vibration, torch, auto-stop, cooldown)
  6. My Devices (Companion sign-in, device registration, remote Find trigger)
  7. Pair Device (One-time expiring pairing code, explicit approval, immediate revocation)
  8. Find Activity & Test Dashboard (Detections, missed claps, false alerts, recall %, median latency — 0 audio stored)
  9. Privacy & Security (Live microphone status, permission controls, JSON export, account & local wipe)

### 2. Companion Backend API (`backend/`)
Implements all Section 10 data models and Section 11 endpoints:
- `POST /v1/auth/register`, `POST /v1/auth/login`, `POST /v1/auth/refresh`
- `POST /v1/devices/register`, `GET /v1/devices`, `PATCH /v1/devices/:id`
- `POST /v1/devices/:id/pairing-codes` (owner-only, one-time, expiring, supersedes prior codes)
- `POST /v1/device-links/accept` (explicit approval required, brute-force lockout)
- `GET /v1/device-links`, `DELETE /v1/device-links/:id` (immediate revocation)
- `POST /v1/find-commands` (active trust link required, server-enforced expiry cap, per-target cooldown & hourly rate limit, honest offline failure status)
- `GET /v1/find-commands`, `GET /v1/find-commands/:id` (auto-expires stale commands)
- `POST /v1/find-commands/:id/ack` (target device only, authenticated + device secret verified)
- `POST /v1/consents`, `GET /v1/consents`, `POST /v1/events`, `GET /v1/events` (rejects any raw audio fields)
- `GET /v1/privacy/export`, `DELETE /v1/account`

### 3. Web Companion Dashboard (`web/`)
Zero-bundler TypeScript SPA for browsers (`http://localhost:8080`):
- Sign in / create an account and register the browser as a companion device.
- Generate expiring one-time pairing codes or link to a target phone with explicit approval.
- Send remote Find alerts (`ring`, `vibrate`, `torch`) with honest delivery/offline feedback, view command history & non-audio events, revoke trusted links immediately, export JSON data, or delete the account.

---

## Quick Start

### Run & Test the Companion Backend API
```bash
cd backend
npm install
npm test          # Compiles TypeScript and runs functional & security test suite
npm run build
npm start         # Starts on http://localhost:3000 (in-memory store if DATABASE_URL is unset)
```

### Run the Web Companion Dashboard
```bash
cd web
npm install
npm run dev       # Compiles TypeScript and serves http://localhost:8080
```

Or launch PostgreSQL + Backend API + Web Dashboard together with Docker Compose:
```bash
docker compose up --build
```

### Build & Test the Android App
Requires JDK 17+ and Android SDK 35 (`ANDROID_HOME` or `android/local.properties`):
```bash
cd android
gradle testDebugUnitTest   # Runs Clap, Whistle, and Finger-Snap DSP unit tests
gradle assembleDebug       # Builds android/app/build/outputs/apk/debug/app-debug.apk
```
To enable live Firebase Cloud Messaging push delivery, download `google-services.json` from your Firebase project (package `com.savdevtech.universalphonefinder`) and place it at `android/app/google-services.json`, then configure `FCM_PROJECT_ID` and `FCM_ACCESS_TOKEN` on the backend.

---

## Platform Strategy & iOS Note
Per Section 5 of the product plan, iOS does not provide a general-purpose permission for third-party apps to continuously monitor the microphone in the background for arbitrary clap patterns. This repository establishes the Android-first native DSP MVP and platform-agnostic Companion API first; future iOS support will target supported Apple mechanisms (Siri Shortcuts / App Intents, widgets, APNs notifications) rather than promising identical always-on clap detection.
