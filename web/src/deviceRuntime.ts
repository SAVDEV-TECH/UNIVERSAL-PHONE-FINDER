/**
 * Real device hardware telemetry, Chrome PWA installation controller,
 * Web Audio + Vibration real alarm player, and 100% local Web Audio microphone clap detector.
 * Zero fake data; zero audio recording or upload.
 */

export interface RealDeviceInfo {
  deviceName: string;
  deviceModel: string;
  platform: 'android' | 'ios' | 'web';
  osVersion: string;
  batteryPercent: number | null;
  charging: boolean | null;
  networkStatus: string;
  isStandalonePwa: boolean;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
}

interface NetworkInfoLike {
  type?: string;
  effectiveType?: string;
}

interface BeforeInstallPromptEventLike extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export async function detectRealDeviceInfo(): Promise<RealDeviceInfo> {
  const ua = navigator.userAgent || '';
  let platform: 'android' | 'ios' | 'web' = 'web';
  let osVersion = 'Web';
  let deviceModel = 'Chrome Browser';
  let deviceName = 'My Chrome Device';

  const androidMatch = ua.match(/Android\s+([0-9.]+)(?:;\s*([^;)]+))?/i);
  if (androidMatch) {
    platform = 'android';
    osVersion = `Android ${androidMatch[1]}`;
    const rawModel = (androidMatch[2] || '').replace(/Build\/.*$/i, '').trim();
    deviceModel = rawModel && rawModel.toLowerCase() !== 'k' ? rawModel : 'Android Phone (Chrome)';
    deviceName = rawModel && rawModel.toLowerCase() !== 'k' ? `${rawModel} (Chrome)` : 'Android Phone (Chrome)';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    platform = 'ios';
    const iosMatch = ua.match(/OS\s+([0-9_]+)/i);
    osVersion = iosMatch ? `iOS ${iosMatch[1].replaceAll('_', '.')}` : 'iOS';
    deviceModel = /iPad/i.test(ua) ? 'iPad' : 'iPhone';
    deviceName = `${deviceModel} (Web App)`;
  } else if (/Windows NT/i.test(ua)) {
    osVersion = 'Windows';
    deviceModel = 'Chrome on Windows';
    deviceName = 'Windows PC (Chrome)';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    osVersion = 'macOS';
    deviceModel = 'Chrome on Mac';
    deviceName = 'Mac (Chrome)';
  } else if (/Linux/i.test(ua)) {
    osVersion = 'Linux';
    deviceModel = 'Chrome on Linux';
    deviceName = 'Linux (Chrome)';
  }

  let batteryPercent: number | null = null;
  let charging: boolean | null = null;
  try {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery === 'function') {
      const b = await nav.getBattery();
      batteryPercent = Math.round(b.level * 100);
      charging = Boolean(b.charging);
    }
  } catch {
    // Battery API unavailable on this browser
  }

  let networkStatus = navigator.onLine ? 'Online' : 'Offline';
  try {
    const nav = navigator as Navigator & { connection?: NetworkInfoLike };
    const conn = nav.connection;
    if (navigator.onLine && conn) {
      if (conn.type === 'wifi') networkStatus = 'Wi-Fi';
      else if (conn.type === 'cellular' && conn.effectiveType) networkStatus = conn.effectiveType.toUpperCase();
      else if (conn.effectiveType) networkStatus = `Online (${conn.effectiveType.toUpperCase()})`;
    }
  } catch {
    // Connection API unavailable
  }

  const isStandalonePwa =
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

  return {
    deviceName,
    deviceModel,
    platform,
    osVersion,
    batteryPercent,
    charging,
    networkStatus,
    isStandalonePwa,
  };
}

export function getRealBrowserLocation(): Promise<{ label: string; lat: number; lng: number; accuracyMeters: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('GPS Geolocation is not supported on this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const acc = Math.round(pos.coords.accuracy || 0);
        resolve({
          lat,
          lng,
          accuracyMeters: acc,
          label: `${lat}, ${lng} (±${acc}m GPS)`,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission was denied. Allow location access in Chrome settings to share GPS.'));
        } else {
          reject(new Error(err.message || 'Unable to read GPS coordinates right now.'));
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
}

export class PwaInstallController {
  private deferredPrompt: BeforeInstallPromptEventLike | null = null;
  public installed =
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

  constructor(private readonly onChange: () => void) {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEventLike;
      this.onChange();
    });
    window.addEventListener('appinstalled', () => {
      this.installed = true;
      this.deferredPrompt = null;
      this.onChange();
    });
  }

  get canOneTapInstall(): boolean {
    return this.deferredPrompt !== null && !this.installed;
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'manual'> {
    if (!this.deferredPrompt) return 'manual';
    const p = this.deferredPrompt;
    this.deferredPrompt = null;
    await p.prompt();
    const res = await p.userChoice;
    if (res.outcome === 'accepted') this.installed = true;
    this.onChange();
    return res.outcome;
  }
}

export class RealAlarmPlayer {
  private audioCtx: AudioContext | null = null;
  private loopTimer: number | null = null;
  private stopTimeout: number | null = null;
  public isPlaying = false;
  public activeCommandId: string | null = null;

  private playBurst(soundName: string, volumePct: number, vibrate: boolean) {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.audioCtx) this.audioCtx = new Ctx();
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      const now = this.audioCtx.currentTime;
      const gainLevel = Math.min(0.85, Math.max(0.08, (volumePct / 100) * 0.75));
      const freqs =
        soundName === 'Emergency Siren'
          ? [740, 1220, 740, 1220]
          : soundName === 'Classic Chime'
            ? [523.25, 659.25, 783.99, 1046.5]
            : [880, 1174.66, 1480];

      freqs.forEach((f, idx) => {
        if (!this.audioCtx) return;
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();
        osc.type = soundName === 'Emergency Siren' ? 'sawtooth' : 'triangle';
        const t0 = now + idx * 0.18;
        osc.frequency.setValueAtTime(f, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.exponentialRampToValueAtTime(gainLevel, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.17);
        osc.connect(gain);
        gain.connect(this.audioCtx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.18);
      });
    } catch {
      // Autoplay or AudioContext blocked before gesture
    }

    if (vibrate && 'vibrate' in navigator) {
      try {
        navigator.vibrate([350, 150, 350, 150, 500]);
      } catch {
        // Ignore
      }
    }
  }

  start(opts: {
    commandId?: string | null;
    soundName: string;
    volumePct: number;
    repeating: boolean;
    vibrate: boolean;
    durationSeconds: number;
    onAutoStop?: () => void;
  }) {
    this.stop();
    this.isPlaying = true;
    this.activeCommandId = opts.commandId ?? null;
    this.playBurst(opts.soundName, opts.volumePct, opts.vibrate);

    if (opts.repeating) {
      this.loopTimer = window.setInterval(() => {
        this.playBurst(opts.soundName, opts.volumePct, opts.vibrate);
      }, 1300);
    }

    const ms = Math.max(5000, Math.min(300000, opts.durationSeconds * 1000));
    this.stopTimeout = window.setTimeout(() => {
      this.stop();
      opts.onAutoStop?.();
    }, ms);
  }

  stop() {
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    if (this.stopTimeout !== null) {
      window.clearTimeout(this.stopTimeout);
      this.stopTimeout = null;
    }
    if ('vibrate' in navigator) {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore
      }
    }
    this.isPlaying = false;
    this.activeCommandId = null;
  }
}

/**
 * 100% on-device Web Audio microphone double-clap detector.
 * Processes transient RMS spikes locally in RAM — zero audio recorded or sent to any server.
 */
export class RealMicClapDetector {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private rafId: number | null = null;
  private lastPeakAt = 0;
  private lastTriggerAt = 0;
  private noiseFloor = 0.015;
  public active = false;

  async start(opts: {
    sensitivityPercent: number;
    onLevel: (rms: number, noiseFloor: number) => void;
    onClapDetected: (pattern: string) => void;
  }): Promise<void> {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not supported on this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);

    this.stream = stream;
    this.audioCtx = ctx;
    this.active = true;
    const buf = new Float32Array(analyser.fftSize);
    let lastUiReport = 0;

    const tick = () => {
      if (!this.active) return;
      analyser.getFloatTimeDomainData(buf);
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i];
      const rms = Math.sqrt(sumSq / buf.length);

      // Slow adaptive ambient noise floor
      if (rms < this.noiseFloor * 2.2) {
        this.noiseFloor = this.noiseFloor * 0.97 + Math.max(0.005, rms) * 0.03;
      }

      // Higher sensitivity => lower threshold multiplier
      const mult = 5.5 - (opts.sensitivityPercent / 100) * 3.0; // ~2.5 to ~5.5
      const threshold = Math.max(0.06, this.noiseFloor * mult);
      const now = performance.now();

      if (rms > threshold && now - this.lastTriggerAt > 2500) {
        const delta = now - this.lastPeakAt;
        if (delta >= 180 && delta <= 850) {
          this.lastPeakAt = 0;
          this.lastTriggerAt = now;
          opts.onClapDetected('Double Clap (Live Mic)');
        } else if (delta > 850 || this.lastPeakAt === 0) {
          this.lastPeakAt = now;
        }
      }

      if (now - lastUiReport > 350) {
        lastUiReport = now;
        opts.onLevel(rms, this.noiseFloor);
      }

      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  stop() {
    this.active = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }
}

export function parseLatLng(locationText: string | null | undefined): { lat: number; lng: number } | null {
  if (!locationText) return null;
  const m = locationText.match(/(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  if (!m) return null;
  const lat = Number.parseFloat(m[1]);
  const lng = Number.parseFloat(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export class LiveGpsWatcher {
  private watchId: number | null = null;
  private lastSentAt = 0;
  private lastCoords: { lat: number; lng: number } | null = null;
  public active = false;

  start(opts: {
    onLocation: (loc: { lat: number; lng: number; accuracyMeters: number; label: string }) => void;
    onError: (msg: string) => void;
  }): void {
    this.stop();
    if (!('geolocation' in navigator)) {
      opts.onError('GPS Geolocation is not supported on this browser.');
      return;
    }
    this.active = true;
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const acc = Math.round(pos.coords.accuracy || 0);
        const now = Date.now();
        const moved = this.lastCoords ? haversineMeters(this.lastCoords.lat, this.lastCoords.lng, lat, lng) : 9999;
        if (now - this.lastSentAt >= 15000 || moved >= 15) {
          this.lastSentAt = now;
          this.lastCoords = { lat, lng };
          opts.onLocation({ lat, lng, accuracyMeters: acc, label: `${lat}, ${lng} (±${acc}m Live GPS)` });
        }
      },
      (err) => {
        this.stop();
        opts.onError(err.message || 'Live GPS Watch stopped due to location error.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  }

  stop(): void {
    if (this.watchId !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this.watchId);
    }
    this.watchId = null;
    this.active = false;
  }
}

export class ScreenWakeLockController {
  private sentinel: { release: () => Promise<void> } | null = null;
  public active = false;

  async acquire(): Promise<boolean> {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
      if (!nav.wakeLock) return false;
      this.sentinel = await nav.wakeLock.request('screen');
      this.active = true;
      return true;
    } catch {
      this.active = false;
      return false;
    }
  }

  async release(): Promise<void> {
    if (this.sentinel) {
      await this.sentinel.release().catch(() => undefined);
      this.sentinel = null;
    }
    this.active = false;
  }
}

export async function requestAppNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export async function showAppNotification(title: string, body: string): Promise<void> {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg && 'showNotification' in reg) {
      await reg.showNotification(title, { body, icon: '/icon-192.png', badge: '/icon-192.png' });
      return;
    }
    new Notification(title, { body, icon: '/icon-192.png' });
  } catch {
    // Ignore notification errors
  }
}

export class AntiTheftMotionGuard {
  public armed = false;
  public armingCountdown = 0;
  public triggeredReason: string | null = null;
  private countdownTimer: number | null = null;
  private motionHandler: ((e: DeviceMotionEvent) => void) | null = null;
  private batteryObj: { charging: boolean; removeEventListener: (t: string, cb: () => void) => void } | null = null;
  private chargingHandler: (() => void) | null = null;
  private wasChargingWhenArmed = false;

  async arm(opts: {
    onCountdown: (secondsLeft: number) => void;
    onArmed: () => void;
    onTriggered: (reason: string) => void;
  }): Promise<void> {
    this.disarm();
    this.triggeredReason = null;

    // Request iOS Safari motion permission if supported
    const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
    if (typeof DME?.requestPermission === 'function') {
      try {
        const perm = await DME.requestPermission();
        if (perm !== 'granted') {
          throw new Error('Motion sensor permission denied');
        }
      } catch {
        // Still allow charger-unplug monitoring if motion permission is unavailable
      }
    }

    this.armingCountdown = 3;
    opts.onCountdown(3);

    this.countdownTimer = window.setInterval(() => {
      this.armingCountdown -= 1;
      if (this.armingCountdown > 0) {
        opts.onCountdown(this.armingCountdown);
        return;
      }
      if (this.countdownTimer !== null) {
        window.clearInterval(this.countdownTimer);
        this.countdownTimer = null;
      }
      this.armingCountdown = 0;
      this.armed = true;
      opts.onArmed();

      let baselineMag: number | null = null;
      this.motionHandler = (e: DeviceMotionEvent) => {
        if (!this.armed || this.triggeredReason) return;
        const acc = e.acceleration;
        const accG = e.accelerationIncludingGravity;
        let delta = 0;
        if (acc && (acc.x !== null || acc.y !== null || acc.z !== null)) {
          delta = Math.hypot(acc.x ?? 0, acc.y ?? 0, acc.z ?? 0);
        } else if (accG && (accG.x !== null || accG.y !== null || accG.z !== null)) {
          const mag = Math.hypot(accG.x ?? 0, accG.y ?? 0, accG.z ?? 0);
          if (baselineMag === null) {
            baselineMag = mag;
            return;
          }
          delta = Math.abs(mag - baselineMag);
        }
        if (delta > 3.2) {
          this.triggeredReason = 'Someone picked up or moved your phone!';
          opts.onTriggered(this.triggeredReason);
        }
      };
      window.addEventListener('devicemotion', this.motionHandler);

      const nav = navigator as Navigator & {
        getBattery?: () => Promise<{
          charging: boolean;
          addEventListener: (t: string, cb: () => void) => void;
          removeEventListener: (t: string, cb: () => void) => void;
        }>;
      };
      if (nav.getBattery) {
        void nav.getBattery().then((batt) => {
          if (!this.armed) return;
          this.wasChargingWhenArmed = batt.charging;
          this.batteryObj = batt;
          this.chargingHandler = () => {
            if (!this.armed || this.triggeredReason) return;
            if (this.wasChargingWhenArmed && !batt.charging) {
              this.triggeredReason = 'Charger unplugged! Anti-Theft alarm triggered!';
              opts.onTriggered(this.triggeredReason);
            }
          };
          batt.addEventListener('chargingchange', this.chargingHandler);
        }).catch(() => undefined);
      }
    }, 1000);
  }

  disarm() {
    if (this.countdownTimer !== null) {
      window.clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.motionHandler) {
      window.removeEventListener('devicemotion', this.motionHandler);
      this.motionHandler = null;
    }
    if (this.batteryObj && this.chargingHandler) {
      this.batteryObj.removeEventListener('chargingchange', this.chargingHandler);
    }
    this.batteryObj = null;
    this.chargingHandler = null;
    this.armed = false;
    this.armingCountdown = 0;
    this.triggeredReason = null;
  }
}

export interface IntruderCaptureRecord {
  id: string;
  dataUrl: string;
  reason: string;
  capturedAt: string;
  gpsLabel: string | null;
}

/**
 * Real Front-Camera Intruder Selfie Capture (v8.0 Anti-Theft).
 * Grabs a single frame from the user-facing camera and immediately releases the camera stream.
 */
export async function captureIntruderSelfie(
  reason: string,
  gpsLabel: string | null = null,
): Promise<IntruderCaptureRecord> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Front camera is unavailable in this browser.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    await new Promise((r) => window.setTimeout(r, 250));
    const w = video.videoWidth || 480;
    const h = video.videoHeight || 360;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable for camera frame.');
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    return {
      id: `intruder-${Date.now()}`,
      dataUrl,
      reason,
      capturedAt: new Date().toISOString(),
      gpsLabel,
    };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

export interface LastGaspSnapshot {
  capturedAt: string;
  reason: string;
  networkStatus: string;
  batteryPercent: number | null;
  gpsLabel: string | null;
}

const LAST_GASP_KEY = 'upt_last_gasp_snapshot_v1';

export function readLastGaspSnapshot(): LastGaspSnapshot | null {
  try {
    const raw = window.localStorage.getItem(LAST_GASP_KEY);
    return raw ? (JSON.parse(raw) as LastGaspSnapshot) : null;
  } catch {
    return null;
  }
}

export function saveLastGaspSnapshot(snap: LastGaspSnapshot): void {
  try {
    window.localStorage.setItem(LAST_GASP_KEY, JSON.stringify(snap));
  } catch {
    // Storage quota exceeded
  }
}

export interface SafetyPrefs {
  carSpeedLimitKmh: number;
  lowBatteryWhatsAppEnabled: boolean;
  lowBatteryContactPhone: string;
  lastSafeCheckInAt: string | null;
}

const SAFETY_PREFS_KEY = 'upt_v82_safety_prefs_v1';

export function loadSafetyPrefs(): SafetyPrefs {
  try {
    const raw = window.localStorage.getItem(SAFETY_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SafetyPrefs>;
      return {
        carSpeedLimitKmh: typeof parsed.carSpeedLimitKmh === 'number' ? parsed.carSpeedLimitKmh : 100,
        lowBatteryWhatsAppEnabled: parsed.lowBatteryWhatsAppEnabled ?? true,
        lowBatteryContactPhone: typeof parsed.lowBatteryContactPhone === 'string' ? parsed.lowBatteryContactPhone : '',
        lastSafeCheckInAt: typeof parsed.lastSafeCheckInAt === 'string' ? parsed.lastSafeCheckInAt : null,
      };
    }
  } catch {
    // Fallback to defaults
  }
  return {
    carSpeedLimitKmh: 100,
    lowBatteryWhatsAppEnabled: true,
    lowBatteryContactPhone: '',
    lastSafeCheckInAt: null,
  };
}

export function saveSafetyPrefs(prefs: SafetyPrefs): void {
  try {
    window.localStorage.setItem(SAFETY_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues
  }
}

export function buildWhatsAppAlertUrl(phoneRaw: string, message: string): string {
  const digits = phoneRaw.replace(/\D/g, '');
  const encoded = encodeURIComponent(message);
  return digits.length >= 7 ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function playSpeedWarningChime(speedKmh: number, limitKmh: number): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      [0, 0.22].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, now + offset);
        osc.frequency.exponentialRampToValueAtTime(660, now + offset + 0.16);
        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.linearRampToValueAtTime(0.32, now + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.19);
      });
      window.setTimeout(() => {
        void ctx.close().catch(() => undefined);
      }, 650);
    }
  } catch {
    // Audio playback blocked by browser autoplay policy
  }
  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(
        `Speed alert. ${Math.round(speedKmh)} kilometers per hour. Limit is ${limitKmh}.`,
      );
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    }
  } catch {
    // Speech synthesis unavailable
  }
}



