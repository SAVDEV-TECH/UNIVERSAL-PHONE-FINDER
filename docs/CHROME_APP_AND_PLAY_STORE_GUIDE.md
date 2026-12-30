# Universal Phone Tracker v6.0 — Chrome App (PWA), Android APK & Google Play Store Guide

## 1. Install Instantly Using Google Chrome (Recommended First Step)
Open: **https://phone-finder-291252022039.europe-west2.run.app**

- **Android (Tecno, Infinix, Samsung, Xiaomi, Pixel)**:
  1. Open the link in **Google Chrome**.
  2. Tap the **Install Chrome App** button inside the app, OR tap Chrome's **3 dots (`⋮`)** → **Add to Home screen** → **Install**.
  3. Open **Universal Phone Tracker** from your Home Screen. It runs full-screen with no browser bar.
- **Windows / Mac / Linux Chrome**:
  1. Open the link in Chrome.
  2. Click the **Install icon** in the right side of the Chrome address bar → **Install**.

## 2. Install the Native Android APK Directly
1. Visit **https://github.com/SAVDEV-TECH/UNIVERSAL-PHONE-FINDER/releases**.
2. Download **`UniversalPhoneTracker-v6.0.0-android.apk`** from the latest release Assets.
3. Tap the downloaded APK on your phone, allow **Install unknown apps** if prompted, and tap **Install**.

## 3. Publish to Google Play Store (Two Options)

### Option A — Publish the Native Kotlin Android App (Recommended for Full Background Clap DSP)
1. Open `android/` in Android Studio.
2. Go to **Build → Generate Signed App Bundle / APK → Android App Bundle (`.aab`)**.
3. Create a keystore (keep it backed up safely!) and sign the release `.aab`.
4. Upload the `.aab` to **Google Play Console** under `com.savdevtech.universalphonefinder`.

### Option B — Wrap the Chrome App as a Play Store TWA (Trusted Web Activity)
1. Install Bubblewrap CLI: `npm install -g @bubblewrap/cli`
2. Initialize from your live Web App Manifest:
   ```bash
   bubblewrap init --manifest=https://phone-finder-291252022039.europe-west2.run.app/manifest.webmanifest
   bubblewrap build
   ```
3. Copy your Play Console SHA-256 App Signing fingerprint into `web/public/.well-known/assetlinks.json` and redeploy Cloud Run so the URL bar disappears cleanly inside the TWA.
