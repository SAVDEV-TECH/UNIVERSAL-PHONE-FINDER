# Google Play Store Listing Assets — Universal Phone Tracker v8.0

Ready-to-paste copy and verified assets for **Google Play Console** (`https://play.google.com/console`).

---

## 1. App Identity
- **App Name**: `Universal Phone Tracker`
- **Package ID**: `com.savdevtech.universalphonetracker`
- **Category**: `Tools` (or `Maps & Navigation`)
- **Pricing**: `Free`
- **Privacy Policy URL (Live)**: `https://universal-phone-tracker.cloud.run/privacy-policy`
- **Support Website**: `https://universal-phone-tracker.cloud.run`

---

## 2. Short Description (79 / 80 characters)
```
Worldwide GPS phone tracker, car navigation, live friend trips & anti-theft SOS
```

---

## 3. Full Description (Ready to Paste)
```
Universal Phone Tracker is your all-in-one worldwide phone security, real-time GPS tracking, car travel navigation, and consent-based live friend trip companion.

WORLDWIDE PHONE TRACKER — ANYWHERE, ANYTIME
• Locate your Android phones and web devices from any country on Earth on real interactive Google Maps.
• See live cross-country distance, battery level, online status, and instant Google Maps driving directions.
• Ring any paired device remotely at full volume with vibration and flashlight strobe — even across countries.

CAR & TRAVEL NAVIGATION MODE
• Mount your phone in your car, search any destination (cities, hotels, offices, airports, landmarks), and get live Google Maps driving routes, distance, and ETA.
• Real-time GPS driving speedometer (km/h), moving car pin, Screen Wake Lock, and 1-tap turn-by-turn navigation launch.

LIVE FRIEND & CALLER TRIP TRACKER (100% CONSENT-BASED)
• Calling a friend or meeting someone at a hotel, office, or on the highway? Send a 1-tap Live Tracking Link over WhatsApp or SMS while on your call.
• Once your friend taps "Share My Live Location", watch their live moving marker, road trail, vehicle speed (km/h), and stationary/moving status update in real time on your map.
• Full transparency: friends can stop sharing anytime with 1 tap or let the session auto-expire.

NEXT-GEN ANTI-THEFT & EMERGENCY PROTECTION
• Don't-Touch & Charger-Unplug Alarm: 3-second arming countdown with real accelerometer motion and charger-unplug sensors that blast an Emergency Siren until disarmed.
• Intruder Selfie Alert: Optional front-camera snapshot captured with GPS coordinates when the anti-theft alarm triggers.
• SIM-Card & Offline Last-Gasp Helper: Monitors SIM availability and automatically saves a final GPS + battery snapshot if your network drops or battery runs critically low.
• 1-Tap Emergency SOS: Grabs your exact worldwide GPS pin, saves it to the cloud, and opens WhatsApp/SMS with a clickable Google Maps link and battery percentage.

ZERO-AUDIO CLAP, WHISTLE & SNAP DETECTOR
• Misplaced your phone around the house or office? Turn on Tracker Mode and clap twice to make it ring immediately.
• 100% on-device DSP processing — zero audio is ever recorded, saved, or uploaded.

PRIVACY & SECURITY FIRST
• Zero fake demo devices — only your real, explicitly approved devices.
• Explicit QR code + 6-digit pairing approval and instant revocation.
• Built-in Privacy Data Export and 1-tap Permanent Account Deletion.
```

---

## 4. Visual Graphics (Included in Release v8.0.0)
- **App Icon (512 × 512 PNG)**: `android/play-store-icon-512.png` (Executive Gold Globe)
- **Feature Graphic (1024 × 500 PNG)**: `android/play-store-feature-banner-1024x500.png` (Executive Gold Globe + Worldwide Routes)
- **App Bundle (`.aab`)**: `UniversalPhoneTracker-v8.0.0-playstore.aab` (built automatically by GitHub Actions on tag `v8.0.0`)

---

## 5. Google Play Data Safety & Permissions Quick Answers
- **Does your app collect or share required user data?** Yes (Email for login, opt-in precise Location when user triggers GPS/SOS/Live Trip, optional device IDs for remote ringing).
- **Is all data encrypted in transit?** Yes (HTTPS / TLS 1.3 via Cloud Run & Cloud Firestore).
- **Can users request data deletion?** Yes — directly inside **Settings → Delete Account** and documented at `https://universal-phone-tracker.cloud.run/privacy-policy`.
- **Microphone (`RECORD_AUDIO`)**: On-device Clap/Whistle/Snap detection while user-initiated Tracker Mode is active; zero audio recorded or uploaded.
- **Location (`ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`)**: Opt-in worldwide phone locator, Car Navigation Mode, Emergency SOS, and consent-based Live Friend Trip sharing.
- **Camera (`CAMERA`)**: QR code pairing scanner, flashlight alert strobe, and optional Anti-Theft Intruder Selfie capture.
