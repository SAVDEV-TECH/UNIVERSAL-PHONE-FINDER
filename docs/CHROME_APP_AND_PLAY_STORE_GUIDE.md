# Universal Phone Tracker v7.1 — Chrome App, Android APK & Google Play Store Guide

## 1. Automatic Zero-Download Updates (Chrome App / PWA)
Open your official link: **https://universal-phone-tracker.cloud.run**

- Once installed on your phone (**Install App on Phone** or Chrome **⋮ → Add to Home screen → Install**), **every future update appears automatically the next time you open the app** — no re-downloading required.
- Works on Android (Tecno, Infinix, Samsung, Xiaomi, Pixel), iPhone, Windows, and Mac.

## 2. Direct Android APK (`v7.1.0`)
- Direct download link: **https://github.com/SAVDEV-TECH/UNIVERSAL-PHONE-FINDER/releases/latest/download/UniversalPhoneTracker-v7.1.0-android.apk**
- Includes native Android **Don't-Touch & Charger-Unplug Anti-Theft Guard**, **1-Tap Emergency SOS**, **Worldwide Global GPS**, and the **Executive Gold Globe** app icon.

## 3. Publish to Google Play Store (5 Simple Steps)
Because Google Play requires your own verified developer account (one-time \$25 Google Play Console fee), we automatically build your Play Store bundle (`.aab`) and 512×512 icon on every release:

1. **Create your Play Console Account**: Visit [play.google.com/console](https://play.google.com/console) with your personal Google Account and complete developer verification.
2. **Create App**: Tap **Create app** → Name: **Universal Phone Tracker**, Package ID: `com.savdevtech.universalphonefinder`, Free App.
3. **Download Your Play Store Assets from GitHub Release `v7.1.0`**:
   - App Bundle: **`UniversalPhoneTracker-v7.1.0-playstore.aab`**
   - 512×512 App Icon: **`play-store-icon-512.png`** (Executive Gold Globe)
4. **Sign Your Release Bundle with Your Private Upload Key** (required once by Google Play):
   - Open `android/` in Android Studio → **Build → Generate Signed App Bundle / APK → Android App Bundle (`.aab`)** → create & safely back up your keystore, OR run:
     ```bash
     keytool -genkeypair -v -keystore release-key.jks -keyalg RSA -keysize 2048 -validity 10000 -alias tracker
     jarsigner -verbose -sigalg SHA256withRSA -digestalg SHA-256 -keystore release-key.jks UniversalPhoneTracker-v7.1.0-playstore.aab tracker
     ```
   - Opt into **Play App Signing** inside Google Play Console (recommended by Google).
5. **Submit for Review**: Upload the signed `.aab` under **Testing → Closed Testing** (or **Production**), complete the Data Safety form (noting **zero ambient audio storage**, opt-in GPS for tracking/SOS), and click **Submit for Review**. Once approved, Google Play delivers automatic updates to everyone worldwide!
