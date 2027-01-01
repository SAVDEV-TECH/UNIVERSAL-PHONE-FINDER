import {
  CompanionApi,
  CompanionApiError,
  setAuthRefreshHandler,
  type AlarmOptions,
  type CloudAutomationRule,
  type CloudTrustedPerson,
  type CloudTrustedZone,
  type DeviceEvent,
  type FindCommand,
  type LiveTripSessionDto,
  type PairingCodeResponse,
  type PlaceSearchResult,
  type PublicDevice,
  type TrustedDeviceLink,
} from './api.js';
import {
  decodePairingUri,
  encodePairingUri,
  renderQrSvg,
  startCameraQrScan,
  type ActiveQrScanner,
} from './qr.js';
import { DEFAULT_LEMATINHO_AVATAR } from './defaultAvatar.js';
import {
  AntiTheftMotionGuard,
  buildWhatsAppAlertUrl,
  captureIntruderSelfie,
  detectRealDeviceInfo,
  getRealBrowserLocation,
  haversineMeters,
  LiveGpsWatcher,
  loadSafetyPrefs,
  parseLatLng,
  playSpeedWarningChime,
  PwaInstallController,
  readLastGaspSnapshot,
  RealAlarmPlayer,
  RealMicClapDetector,
  requestAppNotificationPermission,
  saveLastGaspSnapshot,
  saveSafetyPrefs,
  ScreenWakeLockController,
  showAppNotification,
  type IntruderCaptureRecord,
  type LastGaspSnapshot,
  type SafetyPrefs,
} from './deviceRuntime.js';
import {
  buildGoogleMapsDirectionsLink,
  buildMapsEmbedUrl,
  fetchMapsClientKey,
  mountLiveDeviceMap,
  type MapCarRouteOverlay,
  type MapDevicePin,
  type MapFriendTripOverlay,
  type MapZoneCircle,
} from './mapsView.js';
import {
  formatRouteDistance,
  formatRouteDuration,
  getFriendTrackTokenFromUrl,
  mountFriendConsentShareApp,
} from './v8Features.js';
import {
  GooglePopupFallbackError,
  signInWithGooglePopup,
  signOutFirebase,
} from './firebaseAuth.js';

type Tab = 'home' | 'travel' | 'devices' | 'find' | 'recovery' | 'activity' | 'settings';
type ThemeMode = 'dark' | 'light';
type SecurityEventFilter =
  | 'all'
  | 'pairing'
  | 'alert_request'
  | 'alarm_activated'
  | 'failed_alert'
  | 'disconnection'
  | 'permission';

interface StoredSession {
  apiBaseUrl: string;
  email: string;
  displayName?: string;
  authProvider?: 'google' | 'password';
  accessToken: string;
  refreshToken?: string;
  companionDeviceId: string;
  deviceSecret?: string;
}

interface PendingPairingRequest {
  id: string;
  deviceName: string;
  deviceModel: string;
  platform: 'android' | 'ios' | 'web';
  code: string;
  requestedAt: string;
}

interface AlarmProfileConfig {
  id: string;
  name: string;
  volume: number;
  durationSeconds: number;
  sound: string;
  vibration: boolean;
  flashlight: boolean;
  repeatedAlerts: boolean;
  loudAlarm: boolean;
}

interface TrustedZone {
  id: string;
  name: string;
  latitude?: number;
  longitude?: number;
  radiusMeters: number;
  notifyOnEnter: boolean;
  notifyOnLeave: boolean;
  deviceStatus: string;
}

const STORAGE_KEY = 'upf_web_companion_session_v1';
const THEME_STORAGE_KEY = 'upf_web_theme_v2';
const AVATAR_STORAGE_KEY = 'upf_web_avatar_v1';
const PROFILE_NAME = 'Lematinho';

interface DspLocalState {
  findModeActive: boolean;
  doubleClapEnabled: boolean;
  tripleClapEnabled: boolean;
  whistleEnabled: boolean;
  snapEnabled: boolean;
  customPatternEnabled: boolean;
  customPatternName: string;
  sensitivityPercent: number;
  noiseRejectionEnabled: boolean;
  noiseFloorRms: number;
  lastStatus: string;
  detections: number;
  missed: number;
  falseAlerts: number;
}

interface AppState {
  session: StoredSession;
  theme: ThemeMode;
  avatarDataUrl: string | null;
  activeTab: Tab;
  devices: PublicDevice[];
  links: TrustedDeviceLink[];
  commands: FindCommand[];
  events: DeviceEvent[];
  selectedTargetId: string;
  activeAlarmCommandId: string | null;
  generatedCode: PairingCodeResponse | null;
  pendingRequests: PendingPairingRequest[];
  alarmProfiles: AlarmProfileConfig[];
  activeProfileId: string;
  trustedLocationConsent: boolean;
  trustedZones: TrustedZone[];
  trustedPeople: CloudTrustedPerson[];
  automationRules: CloudAutomationRule[];
  liveTrips: LiveTripSessionDto[];
  carSearchQuery: string;
  carOriginQuery: string;
  carSearchResults: PlaceSearchResult[];
  carRoute: MapCarRouteOverlay | null;
  carEmbed: {
    mode: 'search' | 'directions';
    destination: string;
    origin: string | null;
    embedUrl: string;
    navUrl: string;
  } | null;
  carSpeedKmh: number | null;
  carDrivingActive: boolean;
  carOverspeedAlert: boolean;
  safetyPrefs: SafetyPrefs;
  lowBatteryBanner: {
    batteryPercent: number;
    gpsLabel: string;
    waUrl: string;
    triggeredAt: string;
  } | null;
  intruderSelfieEnabled: boolean;
  intruderCaptures: IntruderCaptureRecord[];
  lastGasp: LastGaspSnapshot | null;
  lostModeDraft: {
    deviceId: string;
    message: string;
    ownerPhone: string;
    notifyOnReconnect: boolean;
  };
  eventFilter: SecurityEventFilter;
  exportedJson: string | null;
  banner: { kind: 'ok' | 'error' | 'warn'; text: string } | null;
  busy: boolean;
  deviceSearch: string;
  statusFilter: string;
  platformFilter: string;
  detailDeviceId: string | null;
  pairWizardStep: 1 | 2 | 3;
  selectedWifi: string;
  showInstallGuide: boolean;
  profileMenuOpen: boolean;
  googlePopupFallbackUrl: string | null;
  trackerLookupQuery: string;
  trackerLookupResult: PublicDevice[] | null;
  incomingRingAlert: { commandId: string; sound: string; from: string } | null;
  dsp: DspLocalState;
}

function loadTheme(): ThemeMode {
  const raw = localStorage.getItem(THEME_STORAGE_KEY);
  return raw === 'light' || raw === 'dark' ? raw : 'dark';
}

const LEGACY_AVATAR_KEYS = [AVATAR_STORAGE_KEY, 'pf_preview_avatar_lematinho_v1', 'upf_preview_avatar_v1'];
const AVATAR_IDB_NAME = 'PhoneFinderPermanentStore';
const AVATAR_IDB_STORE = 'profile';
const AVATAR_IDB_KEY = 'lematinho_avatar';

function loadAvatar(): string | null {
  try {
    for (const k of LEGACY_AVATAR_KEYS) {
      const val = localStorage.getItem(k);
      if (val && val.startsWith('data:image/')) {
        if (k !== AVATAR_STORAGE_KEY) {
          try {
            localStorage.setItem(AVATAR_STORAGE_KEY, val);
          } catch {
            // Ignore
          }
        }
        return val;
      }
    }
  } catch {
    // Ignore storage restriction
  }
  return DEFAULT_LEMATINHO_AVATAR;
}

function openAvatarDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(AVATAR_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(AVATAR_IDB_STORE)) {
          db.createObjectStore(AVATAR_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbLoadAvatar(): Promise<string | null> {
  const db = await openAvatarDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AVATAR_IDB_STORE, 'readonly');
      const getReq = tx.objectStore(AVATAR_IDB_STORE).get(AVATAR_IDB_KEY);
      getReq.onsuccess = () => resolve(typeof getReq.result === 'string' ? getReq.result : null);
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistAvatarLocally(dataUrl: string): Promise<void> {
  for (const k of [AVATAR_STORAGE_KEY, 'pf_preview_avatar_lematinho_v1']) {
    try {
      localStorage.setItem(k, dataUrl);
    } catch {
      // Ignore single-key quota error
    }
  }
  const db = await openAvatarDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(AVATAR_IDB_STORE, 'readwrite');
      tx.objectStore(AVATAR_IDB_STORE).put(dataUrl, AVATAR_IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const img = new Image();
      img.onerror = () => resolve(raw);
      img.onload = () => {
        try {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(raw);
            return;
          }
          const side = Math.min(img.width, img.height);
          const sx = (img.width - side) / 2;
          const sy = (img.height - side) / 2;
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        } catch {
          resolve(raw);
        }
      };
      img.src = raw;
    };
    reader.readAsDataURL(file);
  });
}

function applyTheme(mode: ThemeMode) {
  localStorage.setItem(THEME_STORAGE_KEY, mode);
  document.documentElement.dataset.theme = mode;
  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.content = mode === 'light' ? '#f4f7fb' : '#070b14';
  }
}

function defaultApiBaseUrl(): string {
  return window.location.origin;
}

function loadSession(): StoredSession {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSession>;
      return {
        apiBaseUrl: parsed.apiBaseUrl || defaultApiBaseUrl(),
        email: parsed.email || '',
        displayName: parsed.displayName || undefined,
        authProvider: parsed.authProvider || undefined,
        accessToken: parsed.accessToken || '',
        refreshToken: parsed.refreshToken || '',
        companionDeviceId: parsed.companionDeviceId || '',
        deviceSecret: parsed.deviceSecret || undefined,
      };
    }
  } catch {
    // Fallback
  }
  return {
    apiBaseUrl: defaultApiBaseUrl(),
    email: '',
    accessToken: '',
    refreshToken: '',
    companionDeviceId: '',
  };
}

function saveSession(session: StoredSession) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

function deviceTrackerCode(d: PublicDevice): string {
  if (d.tracker_code) return d.tracker_code;
  const clean = d.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const padded = (clean + '000000').slice(0, 6);
  return `UPT-${padded.slice(0, 4)}-${padded.slice(4, 6)}`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const DEFAULT_PROFILES: AlarmProfileConfig[] = [
  {
    id: 'home-max',
    name: 'Home Max Alert',
    volume: 100,
    durationSeconds: 60,
    sound: 'Sonar Beacon',
    vibration: true,
    flashlight: true,
    repeatedAlerts: true,
    loudAlarm: true,
  },
  {
    id: 'night-flash',
    name: 'Night Flashlight + Chime',
    volume: 75,
    durationSeconds: 45,
    sound: 'Classic Chime',
    vibration: true,
    flashlight: true,
    repeatedAlerts: false,
    loudAlarm: false,
  },
  {
    id: 'emergency-siren',
    name: 'Emergency Siren Loop',
    volume: 100,
    durationSeconds: 120,
    sound: 'Emergency Siren',
    vibration: true,
    flashlight: true,
    repeatedAlerts: true,
    loudAlarm: true,
  },
];

const ZONES_STORAGE_KEY = 'upt_trusted_zones_v3';

function loadSavedZones(): TrustedZone[] {
  try {
    const raw = localStorage.getItem(ZONES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TrustedZone[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage error
  }
  return [];
}

function saveZones(zones: TrustedZone[]) {
  try {
    localStorage.setItem(ZONES_STORAGE_KEY, JSON.stringify(zones));
  } catch {
    // Ignore storage error
  }
}

const state: AppState = {
  session: loadSession(),
  theme: loadTheme(),
  avatarDataUrl: loadAvatar(),
  activeTab: 'home',
  devices: [],
  links: [],
  commands: [],
  events: [],
  selectedTargetId: '',
  activeAlarmCommandId: null,
  generatedCode: null,
  pendingRequests: [],
  alarmProfiles: DEFAULT_PROFILES.map((p) => ({ ...p })),
  activeProfileId: 'home-max',
  trustedLocationConsent: false,
  trustedZones: loadSavedZones(),
  trustedPeople: [],
  automationRules: [],
  liveTrips: [],
  carSearchQuery: '',
  carOriginQuery: '',
  carSearchResults: [],
  carRoute: null,
  carEmbed: null,
  carSpeedKmh: null,
  carDrivingActive: false,
  carOverspeedAlert: false,
  safetyPrefs: loadSafetyPrefs(),
  lowBatteryBanner: null,
  intruderSelfieEnabled: true,
  intruderCaptures: [],
  lastGasp: readLastGaspSnapshot(),
  lostModeDraft: {
    deviceId: '',
    message: 'This phone is lost. Please help give it back.',
    ownerPhone: '',
    notifyOnReconnect: true,
  },
  eventFilter: 'all',
  exportedJson: null,
  banner: null,
  busy: false,
  deviceSearch: '',
  statusFilter: 'all',
  platformFilter: 'all',
  detailDeviceId: null,
  pairWizardStep: 1,
  selectedWifi: '',
  showInstallGuide: false,
  profileMenuOpen: false,
  googlePopupFallbackUrl: null,
  trackerLookupQuery: '',
  trackerLookupResult: null,
  incomingRingAlert: null,
  dsp: {
    findModeActive: false,
    doubleClapEnabled: true,
    tripleClapEnabled: false,
    whistleEnabled: false,
    snapEnabled: false,
    customPatternEnabled: false,
    customPatternName: 'Double Clap',
    sensitivityPercent: 72,
    noiseRejectionEnabled: true,
    noiseFloorRms: 0.015,
    lastStatus: 'Standby — tap Start Local Mic Tracker Mode to listen on this device (0 audio stored)',
    detections: 0,
    missed: 0,
    falseAlerts: 0,
  },
};

function activeUserName(): string {
  if (state.session.displayName && state.session.displayName.trim()) {
    return state.session.displayName.trim();
  }
  const em = state.session.email.trim().toLowerCase();
  if (!em || em.includes('savde') || em.includes('lematinho')) {
    return PROFILE_NAME;
  }
  return em.includes('@') ? em.split('@')[0] : em;
}

applyTheme(state.theme);

const rootEl = document.getElementById('app')!;
let activeScanner: ActiveQrScanner | null = null;
const alarmPlayer = new RealAlarmPlayer();
const micDetector = new RealMicClapDetector();
const pwaInstaller = new PwaInstallController(() => safeBackgroundRender());
const liveGpsWatcher = new LiveGpsWatcher();
const wakeLockCtrl = new ScreenWakeLockController();
const antiTheftGuard = new AntiTheftMotionGuard();
const lastZoneInsideState = new Map<string, boolean>();

function setBanner(kind: 'ok' | 'error' | 'warn', text: string) {
  state.banner = { kind, text };
}

function stopActiveScanner() {
  activeScanner?.stop();
  activeScanner = null;
}

function activeAlarmProfile(): AlarmProfileConfig {
  return state.alarmProfiles.find((p) => p.id === state.activeProfileId) ?? state.alarmProfiles[0];
}

function getDeviceTelemetry(d: PublicDevice) {
  const isSelf = d.id === state.session.companionDeviceId;
  const lastSeenMs = Date.parse(d.last_seen_at);
  const seenRecently = Number.isFinite(lastSeenMs) && Date.now() - lastSeenMs <= 120_000;
  const online = isSelf ? navigator.onLine : Boolean(d.has_push_token && seenRecently);
  const battery = typeof d.battery_percent === 'number' ? d.battery_percent : null;
  const network = d.network_status ?? (online ? 'Online' : 'Offline');
  const model = d.device_model ?? `${d.platform.toUpperCase()} (${d.os_version || 'OS'})`;
  const appStatus = d.app_install_status ?? (d.platform === 'web' ? 'Chrome Web App' : 'Installed v6.1');
  const permissionsReady = d.permissions_ready ?? online;
  return { isSelf, online, battery, network, model, appStatus, permissionsReady };
}

function evaluateZoneDistanceStatus(z: CloudTrustedZone, devices: PublicDevice[]): string {
  let closest: { name: string; meters: number } | null = null;
  for (const d of devices) {
    if (!d.location_sharing_enabled) continue;
    const coords = parseLatLng(d.last_known_location);
    if (!coords) continue;
    const dist = haversineMeters(coords.lat, coords.lng, z.latitude, z.longitude);
    if (!closest || dist < closest.meters) {
      closest = { name: d.device_name, meters: dist };
    }
  }
  if (!closest) return 'Waiting for real GPS share';
  const inside = closest.meters <= z.radius_meters;
  const prev = lastZoneInsideState.get(z.id);
  if (prev !== undefined && prev !== inside && state.trustedLocationConsent) {
    if (inside && z.notify_on_enter) {
      void showAppNotification(`Entered ${z.name}`, `${closest.name} entered ${z.name} (${closest.meters}m).`);
    } else if (!inside && z.notify_on_leave) {
      void showAppNotification(`Left ${z.name}`, `${closest.name} left ${z.name} (${closest.meters}m away).`);
    }
  }
  lastZoneInsideState.set(z.id, inside);
  const distLabel = closest.meters >= 1000 ? `${(closest.meters / 1000).toFixed(2)} km` : `${closest.meters}m`;
  return inside ? `Inside Zone (${closest.name}, ${distLabel})` : `Outside (${closest.name}, ${distLabel})`;
}

function mapCloudZones(zones: CloudTrustedZone[], devices: PublicDevice[]): TrustedZone[] {
  return zones.map((z) => ({
    id: z.id,
    name: z.name,
    latitude: z.latitude,
    longitude: z.longitude,
    radiusMeters: z.radius_meters,
    notifyOnEnter: z.notify_on_enter,
    notifyOnLeave: z.notify_on_leave,
    deviceStatus: evaluateZoneDistanceStatus(z, devices),
  }));
}

function classifySecurityEvent(eventType: string): SecurityEventFilter {
  if (eventType.includes('pair') || eventType.includes('link')) return 'pairing';
  if (eventType.includes('acknowledged') || eventType.includes('activated') || eventType.includes('matched')) {
    return 'alarm_activated';
  }
  if (eventType.includes('failed')) return 'failed_alert';
  if (eventType.includes('disconnect') || eventType.includes('offline')) return 'disconnection';
  if (eventType.includes('permission') || eventType.includes('consent')) return 'permission';
  return 'alert_request';
}

async function ensureCurrentDeviceRegistered() {
  if (!state.session.accessToken) return;
  if (
    state.session.companionDeviceId &&
    state.devices.some((d) => d.id === state.session.companionDeviceId)
  ) {
    const info = await detectRealDeviceInfo();
    await CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
      battery_percent: info.batteryPercent,
      network_status: info.charging ? `${info.networkStatus} (Charging)` : info.networkStatus,
      app_install_status: info.isStandalonePwa ? 'Chrome App v7.1' : 'Chrome Web v7.1',
      push_token_ref: `web-live-${state.session.companionDeviceId}`,
      heartbeat: true,
    }).catch(() => undefined);
    return;
  }

  const info = await detectRealDeviceInfo();
  const res = await CompanionApi.registerDevice(
    state.session.apiBaseUrl,
    state.session.accessToken,
    info.deviceName,
    info.osVersion,
    {
      device_model: info.deviceModel,
      platform: info.platform,
      battery_percent: info.batteryPercent,
      network_status: info.charging ? `${info.networkStatus} (Charging)` : info.networkStatus,
      app_install_status: info.isStandalonePwa ? 'Chrome App v7.1' : 'Chrome Web v7.1',
    },
  );
  state.session.companionDeviceId = res.device.id;
  state.session.deviceSecret = res.device_secret;
  saveSession(state.session);
}

async function quickPairOwnDevice(targetId: string) {
  if (!state.session.companionDeviceId || targetId === state.session.companionDeviceId) return;
  state.busy = true;
  render();
  try {
    const codeRes = await CompanionApi.createPairingCode(
      state.session.apiBaseUrl,
      state.session.accessToken,
      targetId,
    );
    await CompanionApi.acceptPairingLink(state.session.apiBaseUrl, state.session.accessToken, {
      target_device_id: targetId,
      companion_device_id: state.session.companionDeviceId,
      pairing_code: codeRes.pairing_code,
      explicit_approval: true,
    });
    setBanner('ok', 'Device paired and trusted! You can now Ring it anytime.');
    await refreshAll();
  } catch (err) {
    state.busy = false;
    setBanner('error', err instanceof Error ? err.message : 'Could not pair device');
    render();
  }
}

setAuthRefreshHandler(async () => {
  const { apiBaseUrl, refreshToken } = state.session;
  if (refreshToken) {
    try {
      const refreshed = await CompanionApi.refresh(apiBaseUrl, refreshToken);
      state.session = {
        ...state.session,
        accessToken: refreshed.access_token,
        refreshToken: refreshed.refresh_token,
      };
      saveSession(state.session);
      return refreshed.access_token;
    } catch {
      // Refresh token also expired or invalidated; fall through to clean sign-in prompt
    }
  }
  state.session = {
    ...state.session,
    accessToken: '',
    refreshToken: '',
  };
  saveSession(state.session);
  state.busy = false;
  setBanner('warn', 'Your previous session expired — sign in once below and you will stay signed in automatically.');
  render();
  return null;
});

async function refreshAll(silent = false) {
  if (!state.session.accessToken) return;
  if (!silent) {
    state.busy = true;
    safeBackgroundRender();
  }
  try {
    const { apiBaseUrl, accessToken } = state.session;
    const [devRes, linkRes, cmdRes, evRes, profRes, zoneRes, peopleRes, rulesRes, tripsRes] = await Promise.all([
      CompanionApi.listDevices(apiBaseUrl, accessToken),
      CompanionApi.listLinks(apiBaseUrl, accessToken),
      CompanionApi.listFindCommands(apiBaseUrl, accessToken),
      CompanionApi.listEvents(apiBaseUrl, accessToken),
      CompanionApi.getProfile(apiBaseUrl, accessToken).catch(() => null),
      CompanionApi.listZones(apiBaseUrl, accessToken).catch(() => ({ zones: [] as CloudTrustedZone[] })),
      CompanionApi.listTrustedPeople(apiBaseUrl, accessToken).catch(() => ({ people: [] as CloudTrustedPerson[] })),
      CompanionApi.listAutomations(apiBaseUrl, accessToken).catch(() => ({ rules: [] as CloudAutomationRule[] })),
      CompanionApi.listLiveTrips(apiBaseUrl, accessToken).catch(() => ({ trips: [] as LiveTripSessionDto[] })),
    ]);
    state.devices = devRes.devices;
    state.links = linkRes.links;
    state.commands = cmdRes.commands;
    state.events = evRes.events;
    state.trustedZones = mapCloudZones(zoneRes.zones, state.devices);
    state.trustedPeople = peopleRes.people;
    state.automationRules = rulesRes.rules;
    state.liveTrips = tripsRes.trips;
    if (state.devices.some((d) => d.location_sharing_enabled)) {
      state.trustedLocationConsent = true;
    }
    if (profRes?.avatar_data_url) {
      state.avatarDataUrl = profRes.avatar_data_url;
      void persistAvatarLocally(profRes.avatar_data_url);
    } else if (state.avatarDataUrl) {
      void CompanionApi.saveProfile(apiBaseUrl, state.session.accessToken, {
        display_name: PROFILE_NAME,
        avatar_data_url: state.avatarDataUrl,
      }).catch(() => undefined);
    }

    if (
      state.session.companionDeviceId &&
      !state.devices.some((d) => d.id === state.session.companionDeviceId)
    ) {
      state.session.companionDeviceId = '';
      state.session.deviceSecret = undefined;
      saveSession(state.session);
    }

    if (!state.session.companionDeviceId && !silent) {
      await ensureCurrentDeviceRegistered();
      const updatedDevs = await CompanionApi.listDevices(apiBaseUrl, state.session.accessToken);
      state.devices = updatedDevs.devices;
    }

    const nonSelf = state.devices.find((d) => d.id !== state.session.companionDeviceId) ?? state.devices[0];
    if (nonSelf && !state.devices.some((d) => d.id === state.selectedTargetId)) {
      state.selectedTargetId = nonSelf.id;
    }
    if (nonSelf && !state.devices.some((d) => d.id === state.lostModeDraft.deviceId)) {
      state.lostModeDraft.deviceId = nonSelf.id;
    }
  } catch (err) {
    const isAuthReset = err instanceof CompanionApiError && err.status === 401;
    if (!silent && !isAuthReset) {
      setBanner('error', err instanceof Error ? err.message : 'Failed to sync companion data');
    }
  } finally {
    if (!silent) state.busy = false;
    safeBackgroundRender();
  }
}

function isDeviceLinkedToCompanion(targetDeviceId: string): boolean {
  const me = state.session.companionDeviceId;
  if (!me) return false;
  return state.links.some(
    (l) =>
      l.status === 'active' &&
      ((l.device_id === targetDeviceId && l.linked_device_id === me) ||
        (l.linked_device_id === targetDeviceId && l.device_id === me)),
  );
}

function deviceLabelById(id: string): string {
  const dev = state.devices.find((d) => d.id === id);
  return dev ? `${dev.device_name} (${dev.device_model ?? dev.platform})` : `${id.slice(0, 8)}...`;
}

// Flagship Universal Phone Tracker App Icon (Executive Gold Globe + Precision GPS Pin)
const BRAND_SVG = `
  <img class="brand-mark" src="./icon-192.png?v=9.0" alt="Universal Phone Tracker" width="40" height="40" />
`;

const BRAND_LOCKUP = `
  ${BRAND_SVG}
  <span class="brand-stack">
    <span class="brand-top">
      <span class="brand-super">Universal</span>
      <span class="brand-ver">v9.0</span>
    </span>
    <span class="brand-wordmark">Phone Tracker</span>
  </span>
`;

function renderChromeInstallGuideCard(): string {
  const isInstalled = pwaInstaller.installed;
  const canOneTap = pwaInstaller.canOneTapInstall;
  return `
    <div class="panel-card glow-cyan" style="margin-bottom:14px;">
      <div class="card-title-row">
        <div>
          <div class="card-eyebrow">MAKE IT AN APP WITH CHROME (PWA)</div>
          <h3 class="card-title">${isInstalled ? 'Running as Installed Chrome App' : 'Install Universal Phone Tracker on Your Phone or PC'}</h3>
        </div>
        ${
          state.showInstallGuide
            ? '<button type="button" class="btn btn-secondary" id="btn-close-install-guide" style="padding:6px 10px;font-size:12px;">Hide</button>'
            : ''
        }
      </div>
      <p class="muted" style="margin:6px 0 12px;font-size:13px;">
        Install straight from Google Chrome in 10 seconds — it creates a real Home Screen icon, runs full-screen, and updates automatically whenever new versions ship.
      </p>
      <div class="stat-mini-grid" style="margin-bottom:12px;">
        <div class="stat-mini"><div class="label">Step 1 (Android Chrome)</div><div class="val" style="font-size:12.5px;">Tap the <strong>⋮</strong> menu (top-right of Chrome)</div></div>
        <div class="stat-mini"><div class="label">Step 2 (Android Chrome)</div><div class="val" style="font-size:12.5px;">Tap <strong>Add to Home screen</strong> &rarr; <strong>Install</strong></div></div>
        <div class="stat-mini"><div class="label">Step 3 (Desktop Chrome)</div><div class="val" style="font-size:12.5px;">Click the <strong>Install icon</strong> in the Chrome address bar</div></div>
        <div class="stat-mini"><div class="label">Step 4 (2nd Phone)</div><div class="val" style="font-size:12.5px;">Sign in with the same Google account &amp; tap <strong>Pair Now</strong></div></div>
      </div>
      <div class="row">
        ${
          isInstalled
            ? '<span class="status-pill online">Installed Chrome App Active</span>'
            : canOneTap
              ? '<button type="button" class="btn btn-install-pwa">Install Chrome App Now (1 Tap)</button>'
              : '<button type="button" class="btn btn-install-pwa">Check Chrome Install Prompt</button>'
        }
        <a class="btn btn-secondary" href="https://github.com/SAVDEV-TECH/UNIVERSAL-PHONE-FINDER/releases/latest/download/UniversalPhoneTracker-v9.0.0-android.apk" target="_blank" rel="noopener noreferrer">Download Android APK (v9.0)</a>
        <a class="btn btn-secondary" href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
      </div>
    </div>
  `;
}

function navIcon(kind: Tab): string {
  switch (kind) {
    case 'home':
      return `<svg viewBox="0 0 24 24"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z"/></svg>`;
    case 'travel':
      return `<svg viewBox="0 0 24 24"><path d="M5 17h14v-5l-2-5H7l-2 5v5z"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/><path d="M5 12h14"/></svg>`;
    case 'devices':
      return `<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/></svg>`;
    case 'find':
      return `<svg viewBox="0 0 24 24"><circle cx="12" cy="11" r="2"/><path d="M8.5 14.5a5 5 0 0 1 0-7M15.5 7.5a5 5 0 0 1 0 7M5.5 17.5a9 9 0 0 1 0-13M18.5 4.5a9 9 0 0 1 0 13M12 13v8"/></svg>`;
    case 'recovery':
      return `<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-5.6-6.5-11A6.5 6.5 0 1 1 18.5 10c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>`;
    case 'activity':
      return `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M6.5 14l3-3.5 3 2.5 5-5.5"/></svg>`;
    case 'settings':
      return `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
  }
}

function renderGroupedBarChartSvg(groups: Array<{ label: string; values: number[] }>): string {
  const colors = ['#22d3ee', '#c084fc', '#818cf8'];
  const chartH = 128;
  const chartTop = 10;
  const chartLeft = 28;
  const groupW = groups.length === 2 ? 78 : 54;
  const svgW = chartLeft + groups.length * groupW + 14;
  const svgH = chartTop + chartH + 26;

  const gridLines = [0, 20, 40, 60, 80, 100]
    .map((v) => {
      const y = chartTop + chartH - (v / 100) * chartH;
      return `
        <line x1="${chartLeft}" y1="${y}" x2="${svgW - 6}" y2="${y}" stroke="rgba(139,150,166,0.18)" stroke-width="1"/>
        <text x="${chartLeft - 6}" y="${y + 3.5}" text-anchor="end" fill="#8b96a6" font-size="9.5">${v}</text>
      `;
    })
    .join('');

  const bars = groups
    .map((g, gi) => {
      const gx = chartLeft + 10 + gi * groupW;
      const bw = 9;
      const gap = 4;
      const rects = g.values
        .map((v, bi) => {
          const h = Math.max(2, (v / 100) * chartH);
          const x = gx + bi * (bw + gap);
          const y = chartTop + chartH - h;
          return `<rect x="${x}" y="${y}" width="${bw}" height="${h}" rx="2" fill="${colors[bi % colors.length]}"/>`;
        })
        .join('');
      const cx = gx + ((g.values.length * (bw + gap) - gap) / 2);
      return `${rects}<text x="${cx}" y="${chartTop + chartH + 16}" text-anchor="middle" fill="#8b96a6" font-size="10">${escapeHtml(g.label)}</text>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="165" role="img" aria-label="Permissions and DSP metrics bar chart">${gridLines}${bars}</svg>`;
}

function renderBatteryPill(pct: number | null): string {
  if (pct === null) return '<span class="muted">N/A</span>';
  const cls = pct <= 20 ? 'low' : pct <= 50 ? 'mid' : '';
  return `<span class="batt-pill"><span class="batt-bar ${cls}"><span style="width:${Math.max(4, Math.min(100, pct))}%"></span></span>${pct}%</span>`;
}

function renderAuthView(): string {
  const googleLogoSvg = `
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  `;
  return `
    <div class="auth-wrap" style="flex-direction:column;gap:14px;">
      <div class="panel-card glow-cyan auth-card">
        <div class="sidebar-brand" style="padding:0 0 16px;">
          ${BRAND_LOCKUP}
        </div>
        <div class="card-eyebrow">REAL-TIME WORLDWIDE GPS • SIGN IN WITH GOOGLE • ALL PHONES</div>
        <h2 class="card-title" style="margin-bottom:8px;">Sign In to Universal Phone Tracker</h2>
        <p class="muted" style="margin:0 0 16px;">
          Sign in with your Google account on your phones (Infinix, Tecno, Samsung, iPhone, or PC) to track them in real time on Google Maps, view offline last-known GPS, and ring them anytime.
        </p>
        ${
          state.banner
            ? `<div class="banner ${state.banner.kind}" style="margin-bottom:12px;">${escapeHtml(state.banner.text)}</div>`
            : ''
        }
        <button
          type="button"
          class="btn btn-google-signin"
          style="width:100%;display:flex;align-items:center;justify-content:center;gap:10px;background:#ffffff;color:#0f172a;border:1px solid rgba(212,175,55,0.55);font-weight:700;padding:12px 16px;margin-bottom:10px;"
          ${state.busy ? 'disabled' : ''}
        >
          ${googleLogoSvg}
          <span>Continue with Google</span>
        </button>
        ${
          state.googlePopupFallbackUrl
            ? `
              <div style="margin-bottom:12px;text-align:center;">
                <a class="btn btn-secondary" style="width:100%;display:inline-block;text-align:center;" href="${escapeHtml(state.googlePopupFallbackUrl)}" target="_blank" rel="noopener noreferrer">Open in Browser to Sign In</a>
              </div>
            `
            : ''
        }
        <div class="muted" style="text-align:center;font-size:12px;margin:10px 0;">— or sign in with email &amp; password —</div>
        <form id="auth-form">
          <div class="field">
            <label for="auth-email">Your Email or Phone Number</label>
            <input id="auth-email" type="text" required value="${escapeHtml(state.session.email)}" placeholder="you@example.com" />
          </div>
          <div class="field">
            <label for="auth-password">Password (at least 8 characters)</label>
            <input id="auth-password" type="password" required minlength="8" placeholder="Enter your password" />
          </div>
          <details style="margin:6px 0 10px;">
            <summary class="muted" style="cursor:pointer;font-size:12px;">Advanced Server Settings (automatic)</summary>
            <div class="field" style="margin-top:8px;margin-bottom:0;">
              <label for="api-url">Server Address</label>
              <input id="api-url" type="url" required value="${escapeHtml(state.session.apiBaseUrl)}" />
            </div>
          </details>
          <div class="row" style="margin-top:14px;">
            <button type="submit" class="btn" style="flex:1;" ${state.busy ? 'disabled' : ''}>Sign In</button>
            <button type="button" id="btn-register-account" class="btn btn-purple" style="flex:1;" ${state.busy ? 'disabled' : ''}>Create Account</button>
          </div>
        </form>
        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="muted" style="font-size:12px;">Want this as an app icon on your phone?</span>
          <button type="button" class="btn btn-secondary btn-install-pwa" style="padding:6px 12px;font-size:12px;">
            ${pwaInstaller.installed ? 'Chrome App Installed' : 'Install Chrome App'}
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderKpiRow(): string {
  const activeLinks = state.links.filter((l) => l.status === 'active').length;
  const onlineCount = state.devices.filter((d) => getDeviceTelemetry(d).online).length;
  const totalTrials = state.dsp.detections + state.dsp.missed;
  const recallLabel = totalTrials > 0 ? `${((state.dsp.detections * 100) / totalTrials).toFixed(1)}% local recall` : '0 local triggers yet';

  return `
    <div class="kpi-row">
      <div class="kpi-card glow-cyan">
        <div class="kpi-top">
          <span class="kpi-eyebrow">REAL DEVICES</span>
          <span class="kpi-icon-badge cyan">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>
          </span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-val">${state.devices.length} ${state.devices.length === 1 ? 'Device' : 'Devices'}</div>
            <div class="kpi-sub pos">${onlineCount} Online • ${activeLinks} Paired</div>
          </div>
          <div class="sparkline cyan" aria-hidden="true">
            <span style="height:35%"></span><span style="height:55%"></span><span style="height:45%"></span><span style="height:75%"></span><span style="height:60%"></span><span style="height:90%"></span><span style="height:70%"></span><span style="height:100%"></span>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-purple">
        <div class="kpi-top">
          <span class="kpi-eyebrow">LOCAL SOUND DSP</span>
          <span class="kpi-icon-badge purple">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12h3l2.5-6 4 12 2.5-6H21"/></svg>
          </span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-val">${state.dsp.findModeActive ? 'Listening' : 'Standby'}</div>
            <div class="kpi-sub pos">${recallLabel}</div>
          </div>
          <div class="sparkline purple" aria-hidden="true">
            <span style="height:40%"></span><span style="height:60%"></span><span style="height:50%"></span><span style="height:85%"></span><span style="height:65%"></span><span style="height:75%"></span><span style="height:95%"></span><span style="height:80%"></span>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-rose">
        <div class="kpi-top">
          <span class="kpi-eyebrow">ALERTS &amp; LOST MODE</span>
          <span class="kpi-icon-badge rose">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3L2 20h20L12 3z"/><path d="M12 9v5M12 17h.01"/></svg>
          </span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-val">${state.dsp.detections + state.commands.length}</div>
            <div class="kpi-sub crit">${state.devices.filter((d) => d.lost_mode_enabled).length} in Lost Mode</div>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-sky">
        <div class="kpi-top">
          <span class="kpi-eyebrow">SECURITY AUDIT LOGS</span>
          <span class="kpi-icon-badge sky">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg>
          </span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-val">${state.events.length} Events</div>
            <div class="kpi-sub pos">0 audio stored</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function getFilteredDevices(): PublicDevice[] {
  return state.devices.filter((d) => {
    const t = getDeviceTelemetry(d);
    const q = state.deviceSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      d.device_name.toLowerCase().includes(q) ||
      t.model.toLowerCase().includes(q) ||
      (d.os_version ?? '').toLowerCase().includes(q) ||
      d.platform.toLowerCase().includes(q);
    const statusKey = t.online ? 'online' : 'offline';
    const matchesStatus = state.statusFilter === 'all' || state.statusFilter === statusKey;
    const matchesPlatform = state.platformFilter === 'all' || state.platformFilter === d.platform;
    return matchesSearch && matchesStatus && matchesPlatform;
  });
}

function renderDeviceInventoryRowsHtml(filtered: PublicDevice[]): string {
  const me = state.session.companionDeviceId;
  if (filtered.length === 0) {
    return `<tr><td colspan="7" class="muted" style="text-align:center;padding:24px;">${
      state.deviceSearch.trim()
        ? `No connected phones match "${escapeHtml(state.deviceSearch.trim())}".`
        : 'No matching devices found.'
    }</td></tr>`;
  }
  return filtered
    .map((d) => {
      const t = getDeviceTelemetry(d);
      const linked = isDeviceLinkedToCompanion(d.id);
      const pairingStatus = t.isSelf ? 'This Device' : linked ? 'Paired' : 'Not Paired Yet';
      return `
        <tr>
          <td>
            <strong>${escapeHtml(d.device_name)}</strong>
            <div class="muted" style="font-size:11.5px;">${escapeHtml(t.model)} • ${escapeHtml(pairingStatus)}</div>
          </td>
          <td>
            <span class="status-pill ${t.online ? 'online' : 'offline'}">${t.online ? 'Online' : 'Offline'}</span>
            <div style="margin-top:4px;">${t.online ? '<span class="tag-live">LIVE</span>' : '<span class="tag-last-known">LAST KNOWN</span>'}</div>
          </td>
          <td>${renderBatteryPill(t.battery)}</td>
          <td class="muted">${escapeHtml(t.network)}</td>
          <td class="muted">${escapeHtml(t.appStatus)}</td>
          <td class="muted">${escapeHtml(fmtTime(d.last_seen_at))}</td>
          <td>
            ${
              t.isSelf
                ? `<button class="action-link btn-open-detail" data-dev-id="${escapeHtml(d.id)}">Details</button>`
                : linked && me
                  ? `<button class="action-link btn-quick-ring" data-target="${escapeHtml(d.id)}">Ring Phone</button>`
                  : me
                    ? `<button class="action-link btn-quick-pair" data-target="${escapeHtml(d.id)}">Pair Now</button>`
                    : `<button class="action-link nav-jump" data-jump="devices">Pair</button>`
            }
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderGlobalSearchDropdownHtml(): string {
  const q = state.deviceSearch.trim().toLowerCase();
  if (!q) return '';
  const me = state.session.companionDeviceId;
  const matches = state.devices.filter((d) => {
    const t = getDeviceTelemetry(d);
    return (
      d.device_name.toLowerCase().includes(q) ||
      t.model.toLowerCase().includes(q) ||
      (d.os_version ?? '').toLowerCase().includes(q) ||
      d.platform.toLowerCase().includes(q)
    );
  });
  if (matches.length === 0) {
    return `<div class="search-drop-empty">No phones matching "<strong>${escapeHtml(state.deviceSearch.trim())}</strong>"</div>`;
  }
  return matches
    .slice(0, 6)
    .map((d) => {
      const t = getDeviceTelemetry(d);
      const linked = isDeviceLinkedToCompanion(d.id);
      return `
        <div class="search-drop-item">
          <button type="button" class="search-drop-main btn-open-detail" data-dev-id="${escapeHtml(d.id)}">
            <div>
              <strong>${escapeHtml(d.device_name)}</strong>
              <div class="muted" style="font-size:11.5px;">${escapeHtml(t.model)} • ${t.online ? 'Online' : 'Offline'}</div>
            </div>
            <span class="status-pill ${t.online ? 'online' : 'offline'}">${t.online ? 'Live' : 'Offline'}</span>
          </button>
          ${
            !t.isSelf && linked && me
              ? `<button type="button" class="action-link btn-quick-ring" data-target="${escapeHtml(d.id)}" style="white-space:nowrap;">Ring</button>`
              : ''
          }
        </div>
      `;
    })
    .join('');
}

// Feature 2 (Real-Time Device Status) + Feature 7 (Multi-device Control Centre)
function renderDeviceInventoryCard(showRegisterBanner: boolean): string {
  const me = state.session.companionDeviceId;
  const filtered = getFilteredDevices();
  const rowsHtml = renderDeviceInventoryRowsHtml(filtered);

  const browserHint = navigator.userAgent.includes('Chrome') ? 'Chrome App Device' : 'Browser Device';
  const registerBox =
    showRegisterBanner && !me
      ? `
        <form id="register-web-device-form" class="row" style="margin-bottom:14px;padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--surface-alt);">
          <input id="web-device-name" type="text" required value="${escapeHtml(browserHint)}" style="flex:1;min-width:180px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:13px;" />
          <button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>Register This Device</button>
        </form>
      `
      : '';

  return `
    <div class="panel-card">
      <div class="card-eyebrow">REAL-TIME DEVICE STATUS &amp; MULTI-DEVICE CONTROL CENTRE</div>
      <div class="card-title-row">
        <h3 class="card-title">Connected Devices (<span id="inv-device-count">${filtered.length}</span>/${state.devices.length})</h3>
        <span class="tag-live">CLOUD FIRESTORE LIVE</span>
      </div>
      ${registerBox}
      <div class="filter-bar">
        <div class="search-box" style="flex:1;min-width:180px;">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="inv-search" type="text" autocomplete="off" spellcheck="false" placeholder="Search phone name or model..." value="${escapeHtml(state.deviceSearch)}" />
          <button type="button" id="btn-clear-inv-search" class="search-clear-btn" aria-label="Clear search" style="${state.deviceSearch ? '' : 'display:none;'}">&times;</button>
        </div>
        <div class="row">
          <select id="inv-status-filter" class="pill-select">
            <option value="all" ${state.statusFilter === 'all' ? 'selected' : ''}>Status: All</option>
            <option value="online" ${state.statusFilter === 'online' ? 'selected' : ''}>Online Only</option>
            <option value="offline" ${state.statusFilter === 'offline' ? 'selected' : ''}>Offline Only</option>
          </select>
          <select id="inv-platform-filter" class="pill-select">
            <option value="all" ${state.platformFilter === 'all' ? 'selected' : ''}>OS: All</option>
            <option value="android" ${state.platformFilter === 'android' ? 'selected' : ''}>Android</option>
            <option value="ios" ${state.platformFilter === 'ios' ? 'selected' : ''}>iOS</option>
            <option value="web" ${state.platformFilter === 'web' ? 'selected' : ''}>Web</option>
          </select>
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Phone &amp; Model</th>
              <th>Status</th>
              <th>Battery</th>
              <th>Internet</th>
              <th>App Status</th>
              <th>Last Seen</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="inv-device-tbody">${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;
}

function formatWorldwideDistance(lat1: number, lng1: number, lat2: number, lng2: number): string {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  if (km < 1) return `${Math.round(km * 1000)} m away`;
  if (km < 100) return `${km.toFixed(1)} km away`;
  return `${Math.round(km).toLocaleString()} km away`;
}

function renderHomeGreetingAndConnections(): string {
  const today = new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  const onlineCount = state.devices.filter((d) => getDeviceTelemetry(d).online).length;
  const quickTarget = state.devices.find((d) => d.id !== state.session.companionDeviceId && isDeviceLinkedToCompanion(d.id))
    ?? state.devices.find((d) => d.id !== state.session.companionDeviceId);
  const selfDevice = state.devices.find((d) => d.id === state.session.companionDeviceId);
  const selfCoords = selfDevice?.location_sharing_enabled ? parseLatLng(selfDevice.last_known_location) : null;
  const hasRealGps = state.devices.some((d) => d.location_sharing_enabled && Boolean(parseLatLng(d.last_known_location)));
  const hasPairedPhone = state.links.some((l) => l.status === 'active');

  const tiles = state.devices
    .slice(0, 6)
    .map((d) => {
      const t = getDeviceTelemetry(d);
      const coords = d.location_sharing_enabled ? parseLatLng(d.last_known_location) : null;
      const distLabel =
        !t.isSelf && coords && selfCoords
          ? ` • ${formatWorldwideDistance(selfCoords.lat, selfCoords.lng, coords.lat, coords.lng)}`
          : '';
      return `
        <div class="conn-tile ${t.online ? 'online' : ''} btn-open-detail" data-dev-id="${escapeHtml(d.id)}" role="button" tabindex="0">
          <div class="conn-tile-top">
            <span class="muted" style="font-size:11.5px;font-weight:600;color:${t.online ? 'var(--emerald)' : 'var(--text-muted)'};">${t.online ? 'Online' : 'Offline'}</span>
            <span class="conn-switch ${t.online ? 'on' : ''}"></span>
          </div>
          <div>
            <strong>${escapeHtml(d.device_name)}</strong>
            <div class="muted" style="font-size:11.5px;">${escapeHtml(t.model)}${t.isSelf ? ' • This Phone' : ''}</div>
            <div class="muted" style="font-size:11px;margin-top:2px;">${coords ? `Worldwide GPS Ready${distLabel}` : 'Tap Locate My Phone to pin GPS'}</div>
          </div>
          <div class="row" style="justify-content:space-between;margin-top:auto;">
            ${renderBatteryPill(t.battery)}
            <span class="action-link" style="font-size:11.5px;">Open &rarr;</span>
          </div>
        </div>
      `;
    })
    .join('');

  const antiTheftStateLabel = antiTheftGuard.triggeredReason
    ? 'ALARM GOING OFF — Tap to Disarm'
    : antiTheftGuard.armingCountdown > 0
      ? `Put phone down (${antiTheftGuard.armingCountdown}s)...`
      : antiTheftGuard.armed
        ? 'ARMED — Watching motion & charger'
        : 'Tap to arm — alarms if grabbed or unplugged';

  const activeFriendsCount = state.liveTrips.filter((t) => t.status === 'sharing').length;

  return `
    <div class="greet-card">
      <div>
        <div class="card-eyebrow" style="color:var(--gold);">${escapeHtml(today)} • ${onlineCount}/${state.devices.length} PHONES ONLINE • WORLDWIDE GPS</div>
        <h2 class="greet-title">Hey, ${escapeHtml(activeUserName())}</h2>
        <div class="muted">Track your phones in real time worldwide, look up by Phone Number or Tracker ID, navigate in your car, or follow a friend's live trip.</div>
      </div>
      <div class="row">
        ${
          !pwaInstaller.installed
            ? `<button type="button" class="btn btn-install-pwa">Install App on Phone</button>`
            : `<span class="status-pill online">App Installed (Auto-Updates)</span>`
        }
        <a class="btn btn-secondary" href="https://github.com/SAVDEV-TECH/UNIVERSAL-PHONE-FINDER/releases/latest/download/UniversalPhoneTracker-v9.0.0-android.apk" target="_blank" rel="noopener">Android APK (v9.0)</a>
        <a class="btn btn-secondary" href="/download" target="_blank" rel="noopener">Free Download Page</a>
        <button type="button" class="btn btn-secondary btn-copy-app-url">Share App Link</button>
      </div>
    </div>

    ${
      state.lowBatteryBanner
        ? `
          <div class="banner error" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border-width:2px;">
            <div>
              <strong>LOW BATTERY ALERT (${state.lowBatteryBanner.batteryPercent}%)!</strong> — Last GPS saved (${escapeHtml(state.lowBatteryBanner.gpsLabel)}). Tap to send your location on WhatsApp before your phone dies.
            </div>
            <div class="row" style="gap:8px;">
              <a class="btn" href="${escapeHtml(state.lowBatteryBanner.waUrl)}" target="_blank" rel="noopener noreferrer">Send Location on WhatsApp</a>
              <button type="button" id="btn-dismiss-lowbat" class="btn btn-secondary">Dismiss</button>
            </div>
          </div>
        `
        : ''
    }

    ${
      antiTheftGuard.triggeredReason
        ? `
          <div class="banner error" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border-width:2px;">
            <div>
              <strong>ANTI-THEFT ALARM TRIGGERED!</strong> — ${escapeHtml(antiTheftGuard.triggeredReason)}
            </div>
            <button type="button" class="btn btn-danger btn-toggle-antitheft">DISARM ALARM NOW</button>
          </div>
        `
        : ''
    }

    <!-- Super-Easy Native-App Action Pad (Executive Gold Edition v8.2) -->
    <div class="easy-action-grid">
      <button type="button" class="easy-tile tile-gold nav-jump" data-jump="travel">
        <span class="easy-tile-icon" aria-hidden="true">🚗</span>
        <strong>Car &amp; Travel GPS</strong>
        <span class="muted">Driving routes, live car speed &amp; speed limit alert</span>
      </button>

      <button type="button" class="easy-tile tile-gold nav-jump" data-jump="travel">
        <span class="easy-tile-icon" aria-hidden="true">📞</span>
        <strong>Track Friend / Caller</strong>
        <span class="muted">${activeFriendsCount > 0 ? `${activeFriendsCount} friend(s) sharing live now` : 'Locate friends in car, hotel or office via 1-tap link'}</span>
      </button>

      <button type="button" class="easy-tile tile-emerald btn-safe-arrival" ${state.busy ? 'disabled' : ''}>
        <span class="easy-tile-icon" aria-hidden="true">✅</span>
        <strong>Safe Arrival Check-In</strong>
        <span class="muted">${state.safetyPrefs.lastSafeCheckInAt ? `Last sent ${escapeHtml(fmtTime(state.safetyPrefs.lastSafeCheckInAt))}` : '1-tap "I arrived safely" + GPS on WhatsApp'}</span>
      </button>

      <button type="button" class="easy-tile tile-cyan btn-share-gps" ${!state.session.companionDeviceId || state.busy ? 'disabled' : ''}>
        <span class="easy-tile-icon" aria-hidden="true">📍</span>
        <strong>${hasRealGps ? 'Update My Location' : 'Locate My Phone'}</strong>
        <span class="muted">Pin exact worldwide GPS on Google Maps</span>
      </button>

      <button type="button" class="easy-tile ${antiTheftGuard.armed || antiTheftGuard.triggeredReason ? 'tile-rose active-guard' : 'tile-purple'} btn-toggle-antitheft">
        <span class="easy-tile-icon" aria-hidden="true">🛡️</span>
        <strong>${antiTheftGuard.armed || antiTheftGuard.triggeredReason ? 'Disarm Don\'t-Touch' : 'Don\'t-Touch + Selfie'}</strong>
        <span class="muted">${escapeHtml(antiTheftStateLabel)}</span>
      </button>

      <button type="button" class="easy-tile tile-rose btn-emergency-sos" ${state.busy ? 'disabled' : ''}>
        <span class="easy-tile-icon" aria-hidden="true">🆘</span>
        <strong>Emergency SOS</strong>
        <span class="muted">Send real GPS &amp; WhatsApp help alert</span>
      </button>

      ${
        quickTarget && isDeviceLinkedToCompanion(quickTarget.id)
          ? `
            <button type="button" class="easy-tile tile-sky btn-quick-ring" data-target="${escapeHtml(quickTarget.id)}">
              <span class="easy-tile-icon" aria-hidden="true">🔔</span>
              <strong>Ring ${escapeHtml(quickTarget.device_name)}</strong>
              <span class="muted">Sound loud alarm &amp; flashlight remotely</span>
            </button>
          `
          : `
            <button type="button" class="easy-tile ${state.dsp.findModeActive ? 'tile-emerald active-guard' : 'tile-sky'} btn-dsp-toggle-quick">
              <span class="easy-tile-icon" aria-hidden="true">👏</span>
              <strong>${state.dsp.findModeActive ? 'Clap Detector: ON' : 'Clap to Track'}</strong>
              <span class="muted">${state.dsp.findModeActive ? 'Clap twice now — tap to turn off' : 'Clap twice to make this phone ring'}</span>
            </button>
          `
      }
    </div>

    <div class="panel-card">
      <div class="card-eyebrow">YOUR PHONES</div>
      <div class="card-title-row">
        <h3 class="card-title">Connected Phones (${state.devices.length})</h3>
        <button type="button" class="action-link nav-jump" data-jump="devices">Search &amp; Manage All &rarr;</button>
      </div>
      <div class="conn-grid">
        ${tiles || '<div class="muted">Setting up this phone automatically...</div>'}
      </div>
    </div>
  `;
}

function renderDeviceDetailView(device: PublicDevice): string {
  const t = getDeviceTelemetry(device);
  const pct = t.battery;
  const fillClass = pct !== null && pct >= 60 ? 'high' : pct !== null && pct <= 20 ? 'low' : '';
  return `
    <div class="panel-card glow-cyan">
      <div class="card-title-row" style="margin-bottom:14px;">
        <div class="row">
          <button id="btn-close-detail" class="btn btn-secondary" style="padding:6px 12px;">&larr; Back</button>
          <div>
            <div class="card-eyebrow">DEVICE DETAILS</div>
            <h2 class="card-title">${escapeHtml(device.device_name)}</h2>
          </div>
        </div>
        <div class="row">
          <span class="status-pill ${t.online ? 'online' : 'offline'}">${t.online ? 'Connected' : 'Offline'}</span>
          <button id="btn-detail-rename" class="btn btn-secondary" data-dev-id="${escapeHtml(device.id)}" style="padding:6px 11px;font-size:12px;">&#9998; Rename</button>
        </div>
      </div>

      <div class="detail-grid">
        <!-- Vertical Glowing Battery Bar -->
        <div class="vbatt-col">
          <div class="vbatt-pct">${pct !== null ? `${pct}%` : 'N/A'}</div>
          <div class="vbatt-track">
            <div class="vbatt-fill ${fillClass}" style="height:${pct !== null ? Math.max(8, Math.min(100, pct)) : 12}%"></div>
          </div>
          <div class="muted" style="font-size:11px;">Battery</div>
        </div>

        <div class="col-stack" style="gap:12px;">
          <div class="muted mono">Serial / Device ID: ${escapeHtml(device.id)}</div>
          <div class="stat-mini-grid">
            <div class="stat-mini"><div class="label">Phone Model</div><div class="val">${escapeHtml(t.model)}</div></div>
            <div class="stat-mini"><div class="label">Connection</div><div class="val">${escapeHtml(t.network)}</div></div>
            <div class="stat-mini"><div class="label">Registered Date</div><div class="val">${escapeHtml(fmtTime(device.created_at))}</div></div>
            <div class="stat-mini"><div class="label">Last Connected</div><div class="val">${escapeHtml(fmtTime(device.last_seen_at))}</div></div>
            <div class="stat-mini"><div class="label">App Status</div><div class="val">${escapeHtml(t.appStatus)}</div></div>
            <div class="stat-mini"><div class="label">Last Known Location</div><div class="val">${device.location_sharing_enabled && device.last_known_location ? escapeHtml(device.last_known_location) : 'Opt-in location off'}</div></div>
          </div>

          <div class="row" style="margin-top:6px;">
            <button class="btn btn-quick-ring" data-target="${escapeHtml(device.id)}">Quick Find Ring</button>
            <button class="btn btn-danger nav-jump" data-jump="recovery">Open Lost Phone Mode</button>
            <button class="btn btn-secondary nav-jump" data-jump="find">Alarm Profiles</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderGuidedPairingWizard(): string {
  const step = state.pairWizardStep;
  const wifis = ['Home Wifi', 'Hotspot', '5G Mobile Data', 'Office Wifi', 'Other...'];
  return `
    <div class="panel-card">
      <div class="card-eyebrow">GUIDED PAIRING MODE FLOW</div>
      <div class="card-title-row">
        <h3 class="card-title">Activate Pairing Mode in 3 Steps</h3>
        <div class="row">
          <button class="filter-chip ${step === 1 ? 'active' : ''} btn-wiz-step" data-step="1">1. QR Code</button>
          <button class="filter-chip ${step === 2 ? 'active' : ''} btn-wiz-step" data-step="2">2. Pairing Mode</button>
          <button class="filter-chip ${step === 3 ? 'active' : ''} btn-wiz-step" data-step="3">3. Network</button>
        </div>
      </div>
      <div class="pair-wizard">
        <div class="pair-step-card ${step === 1 ? 'active-step' : ''}">
          <div>
            <div class="card-eyebrow">STEP 1</div>
            <h4 style="margin:4px 0;">Scan QR Code</h4>
            <p class="muted" style="font-size:12px;margin:0;">Align your phone camera with the pairing QR code or enter the 6-digit code manually.</p>
          </div>
          <div class="qr-frame">
            <span class="mono" style="color:var(--cyan);font-size:11px;text-align:center;">[ QR FRAME ]<br/>6-Digit Ready</span>
          </div>
          <button type="button" class="btn btn-secondary btn-wiz-step" data-step="2" style="width:100%;">Enter 6-Digit Code / Next</button>
        </div>

        <div class="pair-step-card ${step === 2 ? 'active-step' : ''}">
          <div>
            <div class="card-eyebrow">STEP 2</div>
            <h4 style="margin:4px 0;">Activate Pairing Mode</h4>
            <p class="muted" style="font-size:12px;margin:0;">Open Universal Phone Tracker on your phone and tap "Pair Device" until the blue indicator pulses.</p>
          </div>
          <div class="bt-beacon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6.5 6.5l11 11L12 22V2l5.5 4.5-11 11"/></svg>
            <span class="bt-pulse" aria-hidden="true"></span>
          </div>
          <button type="button" class="btn btn-wiz-step" data-step="3" style="width:100%;border-radius:999px;">Continue</button>
        </div>

        <div class="pair-step-card ${step === 3 ? 'active-step' : ''}">
          <div>
            <div class="card-eyebrow">STEP 3</div>
            <h4 style="margin:4px 0;">Choose Device Network</h4>
            <p class="muted" style="font-size:12px;margin:0;">Confirm the internet connection your phone will use for Remote Ring delivery.</p>
          </div>
          <div class="wifi-list">
            ${wifis
              .map(
                (w) =>
                  `<button type="button" class="wifi-row ${state.selectedWifi === w ? 'selected' : ''} btn-wifi-pick" data-wifi="${escapeHtml(w)}"><span>${escapeHtml(w)}</span><span>${state.selectedWifi === w ? '✓' : ''}</span></button>`,
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderFindMyDeviceMapCard(): string {
  const me = state.session.companionDeviceId;
  const selfDev = state.devices.find((d) => d.id === me) ?? null;
  const list = state.trackerLookupResult !== null ? state.trackerLookupResult : state.devices;
  const gpsCount = state.devices.filter((d) => d.location_sharing_enabled && Boolean(parseLatLng(d.last_known_location))).length;
  return `
    <div class="fmd-card">
      <div class="fmd-header" style="flex-wrap:wrap;gap:10px;">
        <div>
          <div style="font-size:15px;font-weight:700;">Live Real-Time Phone Tracker (Real Google Maps)</div>
          <div class="muted" style="font-size:12px;font-weight:400;">
            ${
              liveGpsWatcher.active
                ? 'LIVE STREAM ACTIVE — Your phone GPS updates in real time on Google Maps across all your signed-in devices.'
                : gpsCount > 0
                  ? `${gpsCount} ${gpsCount === 1 ? 'phone' : 'phones'} pinned with real GPS. Turn on Live Real-Time Tracking to watch live movement.`
                  : 'Tap "Locate This Phone Now" or "Start Real-Time Tracking" to pin your real GPS on Google Maps.'
            }
          </div>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-share-gps" style="padding:7px 12px;font-size:12.5px;" ${!me || state.busy ? 'disabled' : ''}>Locate Now</button>
          <button type="button" class="btn ${liveGpsWatcher.active ? 'btn-danger' : 'btn-secondary'} btn-toggle-gps-watch" style="padding:7px 12px;font-size:12.5px;" ${!me ? 'disabled' : ''}>
            ${liveGpsWatcher.active ? '● Live Real-Time Tracking: ON' : 'Start Real-Time Tracking'}
          </button>
        </div>
      </div>

      <!-- v9.0 Instant Phone Number / Name / Tracker ID Lookup (Online Live & Offline Last-Known) -->
      <div style="padding:12px 16px;border-bottom:1px solid var(--border);background:var(--surface-alt);">
        <form id="tracker-lookup-form" class="row" style="gap:8px;flex-wrap:wrap;">
          <input
            id="tracker-lookup-input"
            type="text"
            value="${escapeHtml(state.trackerLookupQuery)}"
            placeholder="Locate by Phone Name, Phone Number (+234...), or Tracker ID (e.g. UPT-7B4A-9E)"
            style="flex:1;min-width:220px;"
          />
          <button type="submit" class="btn" style="padding:8px 14px;font-size:13px;" ${state.busy ? 'disabled' : ''}>Track Phone</button>
          ${
            state.trackerLookupResult !== null
              ? `<button type="button" id="btn-clear-tracker-lookup" class="btn btn-secondary" style="padding:8px 12px;font-size:13px;">Show All (${state.devices.length})</button>`
              : ''
          }
        </form>
        <div class="muted" style="font-size:11.5px;margin-top:6px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
          <span>Shows <strong>Live Online GPS</strong> or <strong>Offline Last-Known GPS</strong> for phones signed into your account. (For a friend without the app, use <strong>Car &amp; Friends &rarr; Live Track Link</strong>.)</span>
          ${
            selfDev
              ? `<span class="mono" style="color:var(--gold);font-weight:700;">This Phone ID: ${escapeHtml(deviceTrackerCode(selfDev))}</span>`
              : ''
          }
        </div>
        ${
          selfDev && !selfDev.owner_contact_phone
            ? `
              <form id="save-self-phone-form" class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap;">
                <input id="self-phone-input" type="tel" placeholder="Save this phone's number (e.g. +2348012345678) so you can search it anytime" style="flex:1;min-width:220px;font-size:12.5px;padding:7px 10px;" />
                <button type="submit" class="btn btn-secondary" style="padding:7px 12px;font-size:12px;">Save Phone Number</button>
              </form>
            `
            : ''
        }
      </div>

      <div id="live-google-map-alert" role="alert" class="banner error" style="display:none;margin:10px 14px 0;"></div>
      <div class="fmd-map-wrap" style="height:320px;">
        <div id="live-google-map" style="width:100%;height:100%;"></div>
      </div>
      <div class="fmd-list">
        ${
          list.length === 0
            ? state.trackerLookupResult !== null
              ? `<div class="muted">No phone matched "<strong>${escapeHtml(state.trackerLookupQuery)}</strong>" in your account. Check the Tracker ID / phone number or install &amp; sign in on that phone first.</div>`
              : '<div class="muted">Setting up your phone automatically...</div>'
            : list
                .map((d) => {
                  const t = getDeviceTelemetry(d);
                  const trackerId = deviceTrackerCode(d);
                  const coords = d.location_sharing_enabled ? parseLatLng(d.last_known_location) : null;
                  const mapsUrl = coords
                    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${coords.lat},${coords.lng}`)}`
                    : '';
                  const linked = isDeviceLinkedToCompanion(d.id);
                  return `
                    <div class="fmd-row" style="flex-wrap:wrap;">
                      <div class="row btn-open-detail" data-dev-id="${escapeHtml(d.id)}" style="gap:10px;flex:1;min-width:210px;cursor:pointer;">
                        <div class="fmd-circle ${t.online ? 'green' : 'red'}">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/></svg>
                        </div>
                        <div>
                          <div style="font-weight:700;font-size:13.5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            <span>${escapeHtml(d.device_name)}${t.isSelf ? ' (This Phone)' : ''}</span>
                            <span class="mono" style="font-size:11px;padding:1px 6px;border-radius:999px;border:1px solid var(--border);color:var(--gold);">${escapeHtml(trackerId)}</span>
                            <span class="status-pill ${t.online ? 'online' : 'failed'}" style="font-size:10.5px;padding:1px 7px;">${t.online ? 'ONLINE • LIVE' : 'OFFLINE • LAST KNOWN'}</span>
                          </div>
                          <div class="muted" style="font-size:12px;">
                            ${d.owner_contact_phone ? `📞 ${escapeHtml(d.owner_contact_phone)} • ` : ''}
                            ${
                              coords
                                ? `${t.online ? 'Live GPS' : 'Last Known GPS'}: ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)} • ${escapeHtml(fmtTime(d.last_seen_at))}`
                                : `Location not shared yet • Open app on this phone & tap "Locate Now"`
                            }
                          </div>
                        </div>
                      </div>
                      <div class="row" style="gap:6px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-secondary btn-copy-tracker-id" data-code="${escapeHtml(trackerId)}" style="padding:5px 9px;font-size:11.5px;">Copy ID</button>
                        ${
                          coords
                            ? `<a class="btn btn-secondary" href="${mapsUrl}" target="_blank" rel="noopener noreferrer" style="padding:5px 10px;font-size:12px;text-decoration:none;">Directions</a>
                               <button type="button" class="btn btn-secondary btn-share-loc-wa" data-dev-id="${escapeHtml(d.id)}" style="padding:5px 10px;font-size:12px;">WhatsApp</button>`
                            : t.isSelf
                              ? `<button type="button" class="btn btn-share-gps" style="padding:5px 10px;font-size:12px;">Get My GPS</button>`
                              : ''
                        }
                        ${
                          !t.isSelf && linked && me
                            ? `<button type="button" class="btn btn-quick-ring" data-target="${escapeHtml(d.id)}" style="padding:5px 10px;font-size:12px;">Ring</button>`
                            : !t.isSelf && me
                              ? `<button type="button" class="btn btn-purple btn-quick-pair" data-target="${escapeHtml(d.id)}" style="padding:5px 10px;font-size:12px;">Pair Now</button>`
                              : ''
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

function renderDashboardHome(): string {
  const d = state.dsp;
  return `
    ${renderHomeGreetingAndConnections()}
    ${renderFindMyDeviceMapCard()}
    ${renderKpiRow()}
    <div class="split-grid">
      <div class="col-stack">
        <div class="panel-card glow-cyan">
          <div class="card-eyebrow">CLAP OR WHISTLE TO FIND THIS PHONE</div>
          <div class="card-title-row">
            <h3 class="card-title">Sound Triggers (100% Private)</h3>
            <button class="action-link nav-jump" data-jump="find">More Controls &rarr;</button>
          </div>
          <p class="muted" style="margin:0 0 12px;font-size:12.5px;">
            Turn on any sound below, then tap <strong>Start Listening for Claps</strong> — when your phone is under a pillow or across the room, clap twice and it rings loudly. Nothing is recorded.
          </p>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Sound</th>
                  <th>How It Works</th>
                  <th>On / Off</th>
                  <th>Try It</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Double Clap</strong></td>
                  <td class="muted">Clap twice quickly</td>
                  <td>
                    <button class="toggle-pill ${d.doubleClapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="doubleClap">
                      <span>${d.doubleClapEnabled ? 'On' : 'Off'}</span><span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link btn-dsp-sim" data-sim="doubleClap">Test Alarm</button></td>
                </tr>
                <tr>
                  <td><strong>Triple Clap</strong></td>
                  <td class="muted">Clap 3 times (noisy room)</td>
                  <td>
                    <button class="toggle-pill ${d.tripleClapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="tripleClap">
                      <span>${d.tripleClapEnabled ? 'On' : 'Off'}</span><span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link btn-dsp-sim" data-sim="tripleClap">Test Alarm</button></td>
                </tr>
                <tr>
                  <td><strong>Whistle</strong></td>
                  <td class="muted">Whistle once clearly</td>
                  <td>
                    <button class="toggle-pill ${d.whistleEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="whistle">
                      <span>${d.whistleEnabled ? 'On' : 'Off'}</span><span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link btn-dsp-sim" data-sim="whistle">Test Alarm</button></td>
                </tr>
                <tr>
                  <td><strong>Finger Snap</strong></td>
                  <td class="muted">Snap fingers twice</td>
                  <td>
                    <button class="toggle-pill ${d.snapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="snap">
                      <span>${d.snapEnabled ? 'On' : 'Off'}</span><span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link btn-dsp-sim" data-sim="snap">Test Alarm</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="row" style="margin-top:12px;">
            <button id="btn-dsp-toggle" class="btn ${d.findModeActive ? 'btn-danger' : ''}" style="width:100%;">
              ${d.findModeActive ? 'Stop Listening for Claps' : 'Start Listening for Claps on This Phone'}
            </button>
          </div>
        </div>
      </div>

      ${renderDeviceInventoryCard(true)}
    </div>
  `;
}

// Feature 3 (Remote Ring Mode) + Feature 5 (Advanced Sound Detection) + Feature 9 (Custom Alarm Profiles)
function renderFindPhoneTab(): string {
  const d = state.dsp;
  const prof = activeAlarmProfile();
  const targetDevice = state.devices.find((x) => x.id === state.selectedTargetId) ?? state.devices[0];
  const targetTel = targetDevice ? getDeviceTelemetry(targetDevice) : null;
  const targetOptions = state.devices
    .map(
      (dev) =>
        `<option value="${escapeHtml(dev.id)}" ${dev.id === state.selectedTargetId ? 'selected' : ''}>${escapeHtml(dev.device_name)} (${escapeHtml(dev.device_model ?? dev.platform)})</option>`,
    )
    .join('');

  return `
    ${renderFindMyDeviceMapCard()}
    <div class="split-grid">
      <!-- Feature 3: Remote Ring Mode -->
      <div class="panel-card glow-cyan">
        <div class="card-eyebrow">3. REMOTE RING MODE</div>
        <div class="card-title-row">
          <h3 class="card-title">Track &amp; Ring Phone Remotely</h3>
          ${
            targetTel
              ? `<span class="status-pill ${targetTel.permissionsReady ? 'online' : 'offline'}">${targetTel.permissionsReady ? 'Alert Permissions Ready' : 'Permissions Needed'}</span>`
              : ''
          }
        </div>
        <p class="muted" style="margin:0 0 12px;">
          Select a connected phone and trigger an immediate loud, repeating alarm with flashlight blinking. The target phone must have required alert permissions active.
        </p>
        <div class="field">
          <label for="remote-ring-target">Target Connected Phone</label>
          <select id="remote-ring-target" ${state.devices.length === 0 ? 'disabled' : ''}>${targetOptions}</select>
        </div>
        <div class="field">
          <label for="alarm-sound-select">Custom Alarm Sound</label>
          <select id="alarm-sound-select">
            ${['Sonar Beacon', 'Emergency Siren', 'Classic Ring', 'Pulse Tone', 'Classic Chime']
              .map((s) => `<option value="${s}" ${prof.sound === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
        </div>
        <div class="row" style="margin-bottom:14px;">
          <label class="checkbox-row" style="margin:0;"><input type="checkbox" id="opt-loud" ${prof.loudAlarm ? 'checked' : ''} /><span>Loud alarm</span></label>
          <label class="checkbox-row" style="margin:0;"><input type="checkbox" id="opt-repeat" ${prof.repeatedAlerts ? 'checked' : ''} /><span>Repeating alarm</span></label>
          <label class="checkbox-row" style="margin:0;"><input type="checkbox" id="opt-torch" ${prof.flashlight ? 'checked' : ''} /><span>Flashlight blinking</span></label>
          <label class="checkbox-row" style="margin:0;"><input type="checkbox" id="opt-vibrate" ${prof.vibration ? 'checked' : ''} /><span>Vibration</span></label>
        </div>
        <div class="row">
          <button id="btn-find-my-phone" class="btn" ${!targetDevice || state.busy ? 'disabled' : ''}>Track &amp; Ring Phone Now</button>
          <button id="btn-stop-alarm" class="btn btn-danger" ${!state.activeAlarmCommandId || state.busy ? 'disabled' : ''}>Stop Alarm Command</button>
        </div>
      </div>

      <!-- Feature 9: Custom Alarm Profiles -->
      <div class="panel-card glow-purple">
        <div class="card-eyebrow">9. CUSTOM ALARM PROFILES</div>
        <div class="card-title-row">
          <h3 class="card-title">Alarm Sound &amp; Behavior Presets</h3>
          <select id="alarm-profile-select" class="pill-select">
            ${state.alarmProfiles
              .map((p) => `<option value="${p.id}" ${p.id === prof.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>Alarm Volume: <strong id="prof-volume-val">${prof.volume}%</strong></label>
          <div class="range-row">
            <input id="prof-volume" type="range" min="20" max="100" step="5" value="${prof.volume}" />
          </div>
        </div>
        <div class="field">
          <label for="prof-duration">Alarm Duration</label>
          <select id="prof-duration">
            ${[15, 30, 60, 120]
              .map((sec) => `<option value="${sec}" ${prof.durationSeconds === sec ? 'selected' : ''}>${sec} seconds</option>`)
              .join('')}
          </select>
        </div>
        <div class="stat-mini-grid">
          <div class="stat-mini"><div class="label">Sound Selection</div><div class="val">${escapeHtml(prof.sound)}</div></div>
          <div class="stat-mini"><div class="label">Alerts Mode</div><div class="val">${prof.repeatedAlerts ? 'Repeating' : 'Single Burst'} • ${prof.flashlight ? 'Torch ON' : 'Torch OFF'}</div></div>
        </div>
      </div>
    </div>

    <!-- Clap, Snap & Whistle Sound Detection -->
    <div class="panel-card">
      <div class="card-eyebrow">CLAP OR WHISTLE TO FIND THIS PHONE</div>
      <div class="card-title-row">
        <h3 class="card-title">Clap, Snap &amp; Whistle Detector</h3>
        <span class="tag-live">100% PRIVATE • NOTHING RECORDED</span>
      </div>
      <p class="muted" style="margin:0 0 12px;">
        Status: <strong>${escapeHtml(d.lastStatus)}</strong>
      </p>
      <div class="split-grid">
        <div class="col-stack" style="gap:10px;">
          <div class="row" style="justify-content:space-between;">
            <div><strong>Double Clap</strong><div class="muted">Clap your hands twice — phone rings loudly</div></div>
            <button class="toggle-pill ${d.doubleClapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="doubleClap"><span>${d.doubleClapEnabled ? 'On' : 'Off'}</span><span class="knob"></span></button>
          </div>
          <div class="row" style="justify-content:space-between;">
            <div><strong>Triple Clap</strong><div class="muted">Clap 3 times — best when TV or music is on</div></div>
            <button class="toggle-pill ${d.tripleClapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="tripleClap"><span>${d.tripleClapEnabled ? 'On' : 'Off'}</span><span class="knob"></span></button>
          </div>
          <div class="row" style="justify-content:space-between;">
            <div><strong>Finger Snap</strong><div class="muted">Snap your fingers clearly to trigger alarm</div></div>
            <button class="toggle-pill ${d.snapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="snap"><span>${d.snapEnabled ? 'On' : 'Off'}</span><span class="knob"></span></button>
          </div>
          <div class="row" style="justify-content:space-between;">
            <div><strong>Whistle</strong><div class="muted">Whistle once to make your phone ring</div></div>
            <button class="toggle-pill ${d.whistleEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="whistle"><span>${d.whistleEnabled ? 'On' : 'Off'}</span><span class="knob"></span></button>
          </div>
          <div class="row" style="justify-content:space-between;">
            <div><strong>Custom Pattern (${escapeHtml(d.customPatternName)})</strong><div class="muted">Your own custom sound combination</div></div>
            <button class="toggle-pill ${d.customPatternEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="custom"><span>${d.customPatternEnabled ? 'On' : 'Off'}</span><span class="knob"></span></button>
          </div>
        </div>

        <div class="col-stack" style="gap:12px;">
          <div class="field">
            <label for="dsp-custom-pattern">Custom Sound Pattern</label>
            <select id="dsp-custom-pattern">
              ${['Clap-Clap-Snap', 'Whistle-Clap', 'Double-Snap', 'Clap-Whistle-Clap']
                .map((p) => `<option value="${p}" ${d.customPatternName === p ? 'selected' : ''}>${p}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field">
            <label>Clap Sensitivity (higher hears softer claps): <strong id="dsp-sensitivity-val">${d.sensitivityPercent}%</strong></label>
            <div class="range-row">
              <input id="dsp-sensitivity-range" type="range" min="20" max="100" step="2" value="${d.sensitivityPercent}" />
            </div>
          </div>
          <div class="row" style="justify-content:space-between;">
            <div><strong>Ignore TV &amp; Talking</strong><div class="muted">Helps avoid false alarms in noisy rooms</div></div>
            <button class="toggle-pill ${d.noiseRejectionEnabled ? 'on' : 'off'}" id="btn-noise-reject"><span>${d.noiseRejectionEnabled ? 'On' : 'Off'}</span><span class="knob"></span></button>
          </div>
          <div class="row">
            <button id="btn-dsp-toggle" class="btn ${d.findModeActive ? 'btn-danger' : ''}">${d.findModeActive ? 'Stop Listening' : 'Start Listening for Claps'}</button>
            <button id="btn-dsp-calibrate" class="btn btn-secondary">Check Room Noise</button>
            <button class="btn btn-secondary btn-dsp-sim" data-sim="custom">Test Alarm Sound</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// Feature 1 (Smart Device Pairing) + Feature 2 + Feature 7
function renderDevicesAndPairingTab(): string {
  const me = state.session.companionDeviceId;
  const deviceOptions = state.devices
    .map(
      (d) =>
        `<option value="${escapeHtml(d.id)}">${escapeHtml(d.device_name)} — ${escapeHtml(d.device_model ?? d.platform)}</option>`,
    )
    .join('');

  const qrUri = state.generatedCode
    ? encodePairingUri(state.generatedCode.target_device_id, state.generatedCode.pairing_code)
    : '';
  const codeDisplay = state.generatedCode
    ? `
      <div class="code-box">
        <div style="display:inline-block;background:#fff;padding:10px;border-radius:12px;margin-bottom:8px;">
          ${renderQrSvg(qrUri, 176)}
        </div>
        <div class="muted">Scan QR code or type these 6 numbers on your other phone</div>
        <div class="code">${escapeHtml(state.generatedCode.pairing_code)}</div>
        <div class="mono muted">Phone: ${escapeHtml(deviceLabelById(state.generatedCode.target_device_id))}</div>
        <div class="muted" style="margin-bottom:10px;">Waiting for scan • Expires: ${escapeHtml(fmtTime(state.generatedCode.expires_at))}</div>
        <button type="button" id="btn-copy-pair-link" class="btn btn-secondary" data-uri="${escapeHtml(qrUri)}">Copy Pairing Link</button>
      </div>
    `
    : '';

  const pendingHtml =
    state.pendingRequests.length === 0
      ? `<div class="muted" style="padding:12px 0;">No pending connection requests.</div>`
      : state.pendingRequests
          .map(
            (r) => `
              <div class="row" style="justify-content:space-between;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--surface-alt);margin-bottom:8px;">
                <div>
                  <strong>${escapeHtml(r.deviceName)}</strong> <span class="muted">• ${escapeHtml(r.deviceModel)}</span>
                  <div class="muted" style="font-size:12px;">6-Digit Code: <span class="mono">${escapeHtml(r.code)}</span> • Status: <strong style="color:var(--amber);">Waiting for Your Approval</strong></div>
                </div>
                <div class="row">
                  <button class="btn btn-approve-req" data-req-id="${escapeHtml(r.id)}" style="padding:6px 12px;font-size:12px;">Approve</button>
                  <button class="btn btn-danger btn-reject-req" data-req-id="${escapeHtml(r.id)}" style="padding:6px 12px;font-size:12px;">Reject</button>
                </div>
              </div>
            `,
          )
          .join('');

  const linksRows =
    state.links.length === 0
      ? `<tr><td colspan="4" class="muted" style="text-align:center;padding:18px;">No paired phones yet — sign in on your 2nd phone and tap Pair Now.</td></tr>`
      : state.links
          .map(
            (l) => `
              <tr>
                <td>${escapeHtml(deviceLabelById(l.device_id))}</td>
                <td>${escapeHtml(deviceLabelById(l.linked_device_id))}</td>
                <td><span class="status-pill ${l.status}">${l.status === 'active' ? 'Connected' : 'Removed'}</span></td>
                <td>
                  ${
                    l.status === 'active'
                      ? `<button class="btn btn-danger btn-revoke-link" data-link-id="${escapeHtml(l.id)}" style="padding:5px 10px;font-size:12px;">Disconnect</button>`
                      : `<span class="muted">Removed</span>`
                  }
                </td>
              </tr>
            `,
          )
          .join('');

  return `
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow">EASIEST WAY TO CONNECT ANOTHER PHONE (10 SECONDS)</div>
      <div class="card-title-row">
        <h3 class="card-title">How to Connect Infinix, Tecno, Samsung, or iPhone</h3>
        <button type="button" class="btn btn-copy-app-url">Copy App Link for 2nd Phone</button>
      </div>
      <div class="stat-mini-grid">
        <div class="stat-mini">
          <div class="label">Option 1 • Fastest (Recommended)</div>
          <div class="val" style="font-size:13px;font-weight:500;">1. Tap <strong>Copy App Link</strong> and open it in Chrome on your 2nd phone.<br/>2. Sign in with the <strong>same email &amp; password</strong>.<br/>3. Tap <strong>Pair Now</strong> next to your phone below. Done!</div>
        </div>
        <div class="stat-mini">
          <div class="label">Option 2 • QR Code or 6-Digit Code</div>
          <div class="val" style="font-size:13px;font-weight:500;">1. Tap <strong>Generate 6-Digit Code &amp; QR</strong> below.<br/>2. On the 2nd phone, scan the QR or type the 6 numbers.<br/>3. Approve the link — now both phones can locate &amp; ring each other!</div>
        </div>
      </div>
    </div>

    ${renderDeviceInventoryCard(true)}
    ${renderGuidedPairingWizard()}

    <div class="panel-card">
      <div class="card-eyebrow">PAIR BY QR CODE OR 6-DIGIT CODE</div>
      <h3 class="card-title" style="margin-bottom:6px;">Pair your device effortlessly</h3>
      <p class="muted" style="margin:0 0 12px;">
        Works on Infinix, Tecno, Samsung, Xiaomi, Pixel, and iPhone. Every link requires your approval so nobody else can track your phone.
      </p>
      <div class="row">
        <span class="status-pill online">1. Scan QR Code</span>
        <span class="status-pill online">2. Or Type 6 Numbers</span>
        <span class="status-pill online">3. Approve &amp; Track</span>
      </div>
    </div>

    <div class="split-grid">
      <div class="panel-card">
        <div class="card-eyebrow">QR &amp; 6-DIGIT CODE GENERATOR</div>
        <h3 class="card-title" style="margin-bottom:10px;">Show Pairing QR &amp; 6-Digit Code</h3>
        <form id="gen-code-form">
          <div class="field">
            <label for="gen-target-select">Select phone to pair</label>
            <select id="gen-target-select" ${state.devices.length === 0 ? 'disabled' : ''}>${deviceOptions}</select>
          </div>
          <button type="submit" class="btn" ${state.devices.length === 0 || state.busy ? 'disabled' : ''}>Generate 6-Digit Code &amp; QR</button>
        </form>
        ${codeDisplay}
      </div>

      <div class="panel-card">
        <div class="card-eyebrow">SCAN QR OR ENTER 6-DIGIT CODE</div>
        <h3 class="card-title" style="margin-bottom:10px;">Connect &amp; Approve Phone</h3>
        ${!me ? `<div class="banner warn" style="margin-bottom:12px;">Register this browser above before approving links.</div>` : ''}
        <div class="row" style="margin-bottom:12px;">
          <button type="button" id="btn-open-qr-scan" class="btn" ${!me ? 'disabled' : ''}>Scan QR Code (Camera)</button>
          <button type="button" id="btn-paste-pair-link" class="btn btn-secondary" ${!me ? 'disabled' : ''}>Paste Pairing Link</button>
          <button type="button" id="btn-stop-qr-scan" class="btn btn-danger" style="display:none;">Stop Camera</button>
        </div>
        <div id="qr-scanner-box" style="display:none;margin-bottom:12px;">
          <video id="qr-video" playsinline muted style="width:100%;max-height:220px;border-radius:10px;background:#000;object-fit:cover;"></video>
        </div>
        <details style="margin-top:8px;">
          <summary class="muted" style="cursor:pointer;font-size:12.5px;">Or enter Device ID &amp; 6-Digit Code manually</summary>
          <form id="accept-pair-form" style="margin-top:10px;">
            <div class="field">
              <label for="pair-target-id">Target Device ID (auto-filled by QR)</label>
              <input id="pair-target-id" type="text" required placeholder="Paste device ID here" />
            </div>
            <div class="field">
              <label for="pair-code-input">6-Digit Pairing Code</label>
              <input id="pair-code-input" type="text" required placeholder="482915" />
            </div>
            <label class="checkbox-row">
              <input id="pair-explicit-approval" type="checkbox" required />
              <span>I approve connecting this trusted phone.</span>
            </label>
            <button type="submit" class="btn btn-purple" ${!me || state.busy ? 'disabled' : ''}>Approve &amp; Connect</button>
          </form>
        </details>
      </div>
    </div>

    <div class="panel-card">
      <div class="card-eyebrow">INCOMING CONNECTION REQUESTS</div>
      <h3 class="card-title" style="margin-bottom:10px;">Pending Pairing Approvals</h3>
      ${pendingHtml}
    </div>

    <div class="panel-card">
      <div class="card-eyebrow">TRUSTED DEVICES</div>
      <h3 class="card-title" style="margin-bottom:10px;">Active Pairing Status</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Phone &amp; Model</th><th>Companion</th><th>Pairing Status</th><th>Action</th></tr></thead>
          <tbody>${linksRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderTravelAndFriendsTab(): string {
  const placesHtml =
    state.carSearchResults.length === 0
      ? state.carEmbed
        ? ''
        : `<div class="muted" style="font-size:13px;">Type any destination above — a city, hotel, office, airport, or landmark anywhere in the world — then tap <strong>Get Driving Route (Car)</strong> or <strong>Find Place on Map</strong>.</div>`
      : state.carSearchResults
          .map((p, idx) => {
            const name = p.displayName?.text ?? 'Destination';
            const addr = p.formattedAddress ?? '';
            const hasLoc = Boolean(p.location);
            return `
              <div class="panel-card" style="background:var(--surface-alt);padding:12px 14px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <div>
                  <strong>${escapeHtml(name)}</strong>
                  <div class="muted" style="font-size:12px;">${escapeHtml(addr)}</div>
                </div>
                <div class="row">
                  <button type="button" class="btn btn-route-place" data-place-idx="${idx}" ${!hasLoc || state.busy ? 'disabled' : ''}>Route Here (Car)</button>
                  ${
                    hasLoc
                      ? `<a class="btn btn-secondary" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${p.location!.latitude},${p.location!.longitude}`)}&travelmode=driving" target="_blank" rel="noopener noreferrer">Google Maps Nav</a>`
                      : ''
                  }
                </div>
              </div>
            `;
          })
          .join('');

  const tripsHtml =
    state.liveTrips.length === 0
      ? `<div class="muted" style="font-size:13px;">No active friend tracking links yet. Create one below and send it on WhatsApp or SMS while calling your friend!</div>`
      : state.liveTrips
          .map((trip) => {
            const shareUrl = `${window.location.origin}/?track=${encodeURIComponent(trip.share_token)}`;
            const waText = `Hi ${trip.friend_name}, tap this Universal Phone Tracker link so I can follow your live location (${trip.trip_label}): ${shareUrl}`;
            const waHref = `https://wa.me/?text=${encodeURIComponent(waText)}`;
            const hasPos = trip.latest_lat !== null && trip.latest_lng !== null;
            const navHref = hasPos
              ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${trip.latest_lat},${trip.latest_lng}`)}&travelmode=driving`
              : '';
            const pillClass = trip.status === 'sharing' ? 'online' : trip.status === 'pending_consent' ? 'pending' : 'failed';
            return `
              <div class="panel-card" style="background:var(--surface-alt);">
                <div class="row" style="justify-content:space-between;margin-bottom:6px;flex-wrap:wrap;">
                  <div>
                    <strong>${escapeHtml(trip.friend_name)}</strong>
                    <span class="muted" style="font-size:12px;"> • ${escapeHtml(trip.trip_label)}</span>
                  </div>
                  <span class="status-pill ${pillClass}">${escapeHtml(trip.status.replace('_', ' ').toUpperCase())}</span>
                </div>
                <div class="stat-mini-grid" style="margin-bottom:10px;">
                  <div class="stat-mini"><div class="label">Live Status</div><div class="val">${escapeHtml(trip.motion_state)}</div></div>
                  <div class="stat-mini"><div class="label">Vehicle Speed</div><div class="val">${trip.latest_speed_kmh !== null ? `${Math.round(trip.latest_speed_kmh)} km/h` : 'Waiting'}</div></div>
                  <div class="stat-mini"><div class="label">Road Trail</div><div class="val">${trip.trail.length} GPS pts</div></div>
                  <div class="stat-mini"><div class="label">Battery / Note</div><div class="val">${trip.battery_percent !== null ? `${trip.battery_percent}%` : '—'}${trip.place_note ? ` • ${escapeHtml(trip.place_note)}` : ''}</div></div>
                </div>
                <div class="row" style="flex-wrap:wrap;">
                  <a class="btn" href="${waHref}" target="_blank" rel="noopener noreferrer">Send Link on WhatsApp</a>
                  <button type="button" class="btn btn-secondary btn-copy-trip-link" data-url="${escapeHtml(shareUrl)}">Copy Track Link</button>
                  ${navHref ? `<a class="btn btn-secondary" href="${navHref}" target="_blank" rel="noopener noreferrer">Drive to ${escapeHtml(trip.friend_name)}</a>` : ''}
                  <button type="button" class="btn btn-danger btn-delete-trip" data-trip-id="${escapeHtml(trip.id)}">Stop / Remove</button>
                </div>
              </div>
            `;
          })
          .join('');

  return `
    <!-- Live Interactive Google Map (Shows Car Driving Route + Moving Friend Trails + Your Phones) -->
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow" style="color:var(--gold);">WORLDWIDE CAR NAVIGATION &amp; LIVE FRIEND MAP</div>
      <div class="card-title-row">
        <h3 class="card-title">Live Google Map — Routes, Moving Vehicles &amp; Phones</h3>
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-safe-arrival" ${state.busy ? 'disabled' : ''}>✅ Safe Arrival Check-In</button>
          <button type="button" id="btn-toggle-car-drive" class="btn ${state.carDrivingActive ? 'btn-danger' : ''}">
            ${state.carDrivingActive ? 'Stop Car Dashboard Mode' : 'Start Car Dashboard Mode'}
          </button>
        </div>
      </div>
      ${
        state.carOverspeedAlert && state.safetyPrefs.carSpeedLimitKmh > 0
          ? `
            <div class="banner error" role="alert" style="margin-bottom:10px;border-width:2px;font-weight:700;">
              ⚠️ SPEED LIMIT ALERT! Current speed ${Math.round(state.carSpeedKmh ?? 0)} km/h exceeds your ${state.safetyPrefs.carSpeedLimitKmh} km/h limit — please slow down safely!
            </div>
          `
          : ''
      }
      <div class="car-hud-strip">
        <div class="car-hud-box">
          <div class="hud-label">CAR SPEED</div>
          <div class="hud-val" style="${state.carOverspeedAlert ? 'color:#f43f5e;' : ''}">${state.carSpeedKmh !== null ? `${Math.round(state.carSpeedKmh)} km/h` : state.carDrivingActive ? '0 km/h' : 'Standby'}</div>
        </div>
        <div class="car-hud-box">
          <div class="hud-label">SPEED LIMIT ALERT</div>
          <div class="hud-val">${state.safetyPrefs.carSpeedLimitKmh > 0 ? `${state.safetyPrefs.carSpeedLimitKmh} km/h` : 'Off'}</div>
        </div>
        <div class="car-hud-box">
          <div class="hud-label">ROUTE / ETA</div>
          <div class="hud-val">${state.carRoute ? `${escapeHtml(state.carRoute.distanceLabel)} (${escapeHtml(state.carRoute.durationLabel)})` : state.carEmbed ? 'Live Embed' : 'Ready'}</div>
        </div>
        <div class="car-hud-box">
          <div class="hud-label">SCREEN AWAKE</div>
          <div class="hud-val">${wakeLockCtrl.active ? 'ON (Car Ready)' : 'Auto'}</div>
        </div>
      </div>
      <div class="row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px;align-items:center;">
        <label for="car-speed-limit-select" class="muted" style="font-size:12.5px;font-weight:600;">Car Speed Alert Limit:</label>
        <select id="car-speed-limit-select" style="width:auto;min-width:130px;">
          <option value="0" ${state.safetyPrefs.carSpeedLimitKmh === 0 ? 'selected' : ''}>Off</option>
          <option value="60" ${state.safetyPrefs.carSpeedLimitKmh === 60 ? 'selected' : ''}>60 km/h (City)</option>
          <option value="80" ${state.safetyPrefs.carSpeedLimitKmh === 80 ? 'selected' : ''}>80 km/h (Main Road)</option>
          <option value="100" ${state.safetyPrefs.carSpeedLimitKmh === 100 ? 'selected' : ''}>100 km/h (Highway)</option>
          <option value="120" ${state.safetyPrefs.carSpeedLimitKmh === 120 ? 'selected' : ''}>120 km/h (Expressway)</option>
        </select>
        <button type="button" id="btn-test-speed-chime" class="btn btn-secondary" style="padding:7px 12px;font-size:12.5px;">Test Speed Chime</button>
      </div>
      <div id="live-google-map-alert" role="alert" class="banner error" style="display:none;margin-bottom:10px;"></div>
      <div id="live-google-map" class="live-google-map" style="height:360px;border-radius:14px;overflow:hidden;"></div>
      ${
        state.carRoute
          ? `
            <div class="row" style="margin-top:10px;justify-content:space-between;flex-wrap:wrap;">
              <div><strong>Heading to:</strong> ${escapeHtml(state.carRoute.destinationName)} (${escapeHtml(state.carRoute.distanceLabel)} • ${escapeHtml(state.carRoute.durationLabel)})</div>
              <div class="row">
                <a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${state.carRoute.destinationLat},${state.carRoute.destinationLng}`)}&travelmode=driving" target="_blank" rel="noopener noreferrer">Open Voice Turn-by-Turn</a>
                <button type="button" id="btn-clear-car-route" class="btn btn-secondary">Clear Route</button>
              </div>
            </div>
          `
          : ''
      }
    </div>

    <!-- Car & Travel Destination Search (100% Free via Google Maps Embed API + 1-Tap Turn-by-Turn) -->
    <div class="panel-card">
      <div class="card-eyebrow" style="color:var(--gold);">CAR &amp; TRAVEL DESTINATION TRACKER</div>
      <h3 class="card-title">Put Phone in Your Car &amp; Track Where You Want to Travel</h3>
      <p class="muted" style="margin:4px 0 12px;font-size:13px;">
        Type any city, hotel, office, airport, or street anywhere in the world. Tap <strong>Get Driving Route (Car)</strong> to see your live road route, distance &amp; travel time right here — or tap <strong>Open Voice Turn-by-Turn</strong> to launch voice navigation in your car.
      </p>
      <form id="car-search-form" class="col-stack" style="gap:8px;margin-bottom:12px;">
        <div class="row" style="flex-wrap:wrap;gap:8px;">
          <input id="car-dest-input" type="text" value="${escapeHtml(state.carSearchQuery)}" placeholder="Where to? e.g. Eko Hotel Lagos, Abuja Airport, London Heathrow..." style="flex:2;min-width:220px;" required />
          <input id="car-origin-input" type="text" value="${escapeHtml(state.carOriginQuery)}" placeholder="From (leave blank to use your live GPS automatically)" style="flex:1.4;min-width:200px;" />
        </div>
        <div class="row" style="flex-wrap:wrap;gap:8px;">
          <button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>Get Driving Route (Car)</button>
          <button type="button" id="btn-car-embed-search" class="btn btn-secondary" ${state.busy ? 'disabled' : ''}>Find Place on Map</button>
          ${
            state.carSearchQuery.trim()
              ? `<a class="btn btn-secondary" href="${escapeHtml(buildGoogleMapsDirectionsLink(state.carSearchQuery, state.carOriginQuery || null))}" target="_blank" rel="noopener noreferrer">Open Voice Turn-by-Turn</a>`
              : ''
          }
        </div>
      </form>
      ${
        state.carEmbed
          ? `
            <div class="panel-card" style="background:var(--surface-alt);padding:12px;margin-bottom:12px;">
              <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
                <div>
                  <span class="status-pill online">${state.carEmbed.mode === 'directions' ? 'LIVE CAR DRIVING ROUTE' : 'LIVE PLACE MAP'}</span>
                  <strong style="margin-left:8px;">${escapeHtml(state.carEmbed.destination)}</strong>
                  ${state.carEmbed.origin ? `<span class="muted" style="font-size:12px;"> • From ${escapeHtml(state.carEmbed.origin)}</span>` : ''}
                </div>
                <div class="row" style="gap:6px;flex-wrap:wrap;">
                  <a class="btn" href="${escapeHtml(state.carEmbed.navUrl)}" target="_blank" rel="noopener noreferrer">Start Voice Turn-by-Turn</a>
                  <button type="button" id="btn-clear-car-embed" class="btn btn-secondary">Clear</button>
                </div>
              </div>
              <iframe
                title="Google Maps Car Navigation"
                src="${escapeHtml(state.carEmbed.embedUrl)}"
                style="border:0;width:100%;height:380px;border-radius:12px;background:#0b1324;"
                loading="lazy"
                allowfullscreen
                referrerpolicy="strict-origin-when-cross-origin"
              ></iframe>
            </div>
          `
          : ''
      }
      <div class="col-stack" style="gap:8px;">${placesHtml}</div>
    </div>

    <!-- Consent-Based Live Friend / Caller & Moving-Vehicle Tracker -->
    <div class="panel-card glow-purple">
      <div class="card-eyebrow" style="color:var(--gold);">LIVE FRIEND &amp; CALLER TRACKER (CONSENT-BASED)</div>
      <h3 class="card-title">Locate a Friend in a Car, Hotel, Office, or While Calling</h3>
      <p class="muted" style="margin:4px 0 12px;font-size:13px;">
        Want to see where your friend is while calling them — whether they are moving in a car/motor, at a hotel, or in the office?
        Create a 1-tap Live Track Link and send it on WhatsApp/SMS. Once your friend taps <strong>Start Sharing My Live Location</strong> (works on any phone, no login needed!), you will watch their live moving car pin, speed (km/h), and road trail update right on the map above.
      </p>
      <form id="create-live-trip-form" class="row" style="margin-bottom:14px;flex-wrap:wrap;">
        <input id="trip-friend-name" type="text" placeholder="Friend's name (e.g. Chidi, Tunde)" style="flex:1;min-width:160px;" required />
        <input id="trip-label-input" type="text" placeholder="Purpose (e.g. On call / Driving to Hotel)" style="flex:1;min-width:190px;" />
        <button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>Create Live Track Link</button>
      </form>
      <div class="col-stack" style="gap:10px;">${tripsHtml}</div>
    </div>
  `;
}

function renderIntruderAndOfflineCard(): string {
  const shotsHtml =
    state.intruderCaptures.length === 0
      ? `<div class="muted" style="font-size:12.5px;">No intruder photos captured yet. When Don't-Touch Anti-Theft triggers (or when you tap Test Camera Capture), the snapshot + GPS pin appears here.</div>`
      : state.intruderCaptures
          .map(
            (shot) => `
              <div class="panel-card" style="background:var(--surface-alt);">
                <div class="row" style="justify-content:space-between;flex-wrap:wrap;">
                  <strong>${escapeHtml(shot.reason)}</strong>
                  <span class="muted" style="font-size:11.5px;">${fmtTime(shot.capturedAt)}</span>
                </div>
                ${shot.gpsLabel ? `<div class="muted" style="font-size:12px;margin-top:4px;">GPS: ${escapeHtml(shot.gpsLabel)}</div>` : ''}
                <img class="intruder-shot" src="${shot.dataUrl}" alt="Intruder security capture" />
                <div class="row" style="margin-top:8px;">
                  <a class="btn btn-secondary" href="${shot.dataUrl}" download="intruder-${escapeHtml(shot.id)}.jpg">Save Photo</a>
                </div>
              </div>
            `,
          )
          .join('');

  return `
    <!-- v8.2 Low-Battery Auto-WhatsApp Alert (<= 15%) -->
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow" style="color:var(--gold);">LOW-BATTERY AUTO-WHATSAPP ALERT (v8.2)</div>
      <div class="card-title-row">
        <h3 class="card-title">Send Your Last GPS Before Your Phone Dies (&le; 15%)</h3>
        <span class="status-pill ${state.safetyPrefs.lowBatteryWhatsAppEnabled ? 'online' : 'failed'}">${state.safetyPrefs.lowBatteryWhatsAppEnabled ? 'Auto-Alert ON' : 'OFF'}</span>
      </div>
      <p class="muted" style="margin:6px 0 12px;font-size:13px;">
        When your battery drops to <strong>15% or lower</strong> (not charging), Universal Phone Tracker saves your real GPS pin and pops up a 1-tap WhatsApp alert ready to send to your family or trusted contact before your phone switches off.
      </p>
      <form id="lowbat-phone-form" class="row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px;">
        <input id="lowbat-contact-input" type="tel" value="${escapeHtml(state.safetyPrefs.lowBatteryContactPhone)}" placeholder="Emergency WhatsApp number (e.g. +2348012345678 — or leave blank)" style="flex:1;min-width:220px;" />
        <button type="submit" class="btn btn-secondary">Save Number</button>
      </form>
      <div class="row" style="flex-wrap:wrap;gap:8px;">
        <button type="button" id="btn-toggle-lowbat-wa" class="btn ${state.safetyPrefs.lowBatteryWhatsAppEnabled ? '' : 'btn-secondary'}">
          Low-Battery Alert (&le; 15%): ${state.safetyPrefs.lowBatteryWhatsAppEnabled ? 'ON' : 'OFF'}
        </button>
        <button type="button" id="btn-send-lowbat-wa" class="btn btn-secondary" ${state.busy ? 'disabled' : ''}>
          💬 Send / Test Low-Battery WhatsApp Now
        </button>
      </div>
    </div>

    <!-- v8.2 Intruder Selfie Alert + SIM/Offline Last-Gasp Recovery Helper -->
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow" style="color:var(--gold);">ANTI-THEFT EVIDENCE &amp; OFFLINE RECOVERY (v8.2)</div>
      <div class="card-title-row">
        <h3 class="card-title">Intruder Selfie Alert &amp; SIM / Offline Last-Gasp Helper</h3>
        <span class="status-pill ${navigator.onLine ? 'online' : 'failed'}">${navigator.onLine ? 'Network Online' : 'Offline Mode'}</span>
      </div>
      <p class="muted" style="margin:6px 0 12px;font-size:13px;">
        Automatically takes a front-camera photo when your Don't-Touch Alarm fires, and saves a Last-Gasp GPS + Battery snapshot whenever your signal drops or SIM changes (Android APK monitors SIM card state directly).
      </p>
      <div class="row" style="margin-bottom:12px;flex-wrap:wrap;">
        <button type="button" id="btn-toggle-intruder-selfie" class="btn ${state.intruderSelfieEnabled ? '' : 'btn-secondary'}">
          Intruder Selfie on Alarm: ${state.intruderSelfieEnabled ? 'ON' : 'OFF'}
        </button>
        <button type="button" id="btn-test-intruder-selfie" class="btn btn-secondary">Test Front-Camera Capture</button>
        <button type="button" id="btn-save-last-gasp" class="btn btn-secondary">Save Last-Gasp Offline Snapshot</button>
        ${state.intruderCaptures.length > 0 ? `<button type="button" id="btn-clear-intruder-shots" class="btn btn-danger">Clear Photos</button>` : ''}
      </div>
      ${
        state.lastGasp
          ? `
            <div class="stat-mini-grid" style="margin-bottom:12px;">
              <div class="stat-mini"><div class="label">Last-Gasp Trigger</div><div class="val">${escapeHtml(state.lastGasp.reason)}</div></div>
              <div class="stat-mini"><div class="label">Saved GPS Pin</div><div class="val">${escapeHtml(state.lastGasp.gpsLabel ?? 'Tap Locate My Phone first')}</div></div>
              <div class="stat-mini"><div class="label">Battery / Network</div><div class="val">${state.lastGasp.batteryPercent !== null ? `${state.lastGasp.batteryPercent}%` : '—'} • ${escapeHtml(state.lastGasp.networkStatus)}</div></div>
              <div class="stat-mini"><div class="label">Captured At</div><div class="val">${fmtTime(state.lastGasp.capturedAt)}</div></div>
            </div>
          `
          : ''
      }
      <div class="col-stack" style="gap:10px;">${shotsHtml}</div>
    </div>
  `;
}

// Feature 4 (Last Known Device Information) + Feature 6 (Lost Phone Mode) + Feature 8 (Trusted Location Alerts)
function renderRecoveryTab(): string {
  const target = state.devices.find((d) => d.id === state.lostModeDraft.deviceId) ?? state.devices[0];
  const offlineDevices = state.devices.filter((d) => !getDeviceTelemetry(d).online);
  const lastKnownList = offlineDevices.length > 0 ? offlineDevices : state.devices;

  const lastKnownCards =
    lastKnownList.length === 0
      ? `<div class="muted">No registered devices yet.</div>`
      : lastKnownList
          .map((d) => {
            const t = getDeviceTelemetry(d);
            const locText = d.location_sharing_enabled
              ? (d.last_known_location ?? 'No GPS coordinates shared yet — tap Share Live GPS')
              : 'Location sharing disabled (Opt-in required)';
            const coordMatch = d.last_known_location?.match(/(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
            const mapLink = coordMatch
              ? ` <a href="https://maps.google.com/?q=${coordMatch[1]},${coordMatch[2]}" target="_blank" rel="noopener noreferrer" class="action-link" style="margin-left:6px;">Open Map</a>`
              : '';
            return `
              <div class="panel-card" style="background:var(--surface-alt);">
                <div class="row" style="justify-content:space-between;margin-bottom:8px;">
                  <div><strong>${escapeHtml(d.device_name)}</strong> <span class="muted">(${escapeHtml(t.model)})</span></div>
                  ${t.online ? '<span class="tag-live">LIVE TELEMETRY</span>' : '<span class="tag-last-known">LAST KNOWN (OFFLINE)</span>'}
                </div>
                <div class="stat-mini-grid">
                  <div class="stat-mini"><div class="label">Last Known Location</div><div class="val">${escapeHtml(locText)}${mapLink}</div></div>
                  <div class="stat-mini"><div class="label">Last Reported Battery</div><div class="val">${t.battery !== null ? `${t.battery}%` : 'N/A'}</div></div>
                  <div class="stat-mini"><div class="label">Last Successful Connection</div><div class="val">${escapeHtml(fmtTime(d.last_seen_at))}</div></div>
                  <div class="stat-mini"><div class="label">Last Known Network</div><div class="val">${escapeHtml(t.network)}</div></div>
                </div>
              </div>
            `;
          })
          .join('');

  return `
    ${renderIntruderAndOfflineCard()}

    <!-- Feature 6: Lost Phone Mode -->
    <div class="panel-card glow-rose">
      <div class="card-eyebrow">6. LOST PHONE MODE</div>
      <div class="card-title-row">
        <h3 class="card-title">Dedicated Lost Phone Recovery</h3>
        ${target?.lost_mode_enabled ? '<span class="status-pill failed">LOST MODE ACTIVE</span>' : '<span class="status-pill online">Standby</span>'}
      </div>
      <div class="split-grid" style="margin-top:10px;">
        <div class="col-stack" style="gap:10px;">
          <div class="field">
            <label for="lost-device-select">Select Lost Phone</label>
            <select id="lost-device-select" ${state.devices.length === 0 ? 'disabled' : ''}>
              ${state.devices
                .map(
                  (d) =>
                    `<option value="${escapeHtml(d.id)}" ${d.id === state.lostModeDraft.deviceId ? 'selected' : ''}>${escapeHtml(d.device_name)} (${escapeHtml(d.device_model ?? d.platform)})</option>`,
                )
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="lost-recovery-msg">Lock-Screen Recovery Message</label>
            <input id="lost-recovery-msg" type="text" value="${escapeHtml(state.lostModeDraft.message)}" />
          </div>
          <div class="field">
            <label for="lost-owner-phone">Owner Callback Number (for Call Owner button)</label>
            <input id="lost-owner-phone" type="text" value="${escapeHtml(state.lostModeDraft.ownerPhone)}" placeholder="+234 ..." />
          </div>
          <label class="checkbox-row">
            <input id="lost-notify-reconnect" type="checkbox" ${state.lostModeDraft.notifyOnReconnect ? 'checked' : ''} />
            <span>Notify <strong>${PROFILE_NAME}</strong> immediately when this phone reconnects to the internet.</span>
          </label>
          <div class="row">
            <button id="btn-enable-lost-mode" class="btn btn-danger" ${!target || state.busy ? 'disabled' : ''}>${target?.lost_mode_enabled ? 'Update Lost Mode' : 'Activate Lost Phone Mode'}</button>
            <button id="btn-lost-ring" class="btn" ${!target || state.busy ? 'disabled' : ''}>Send Remote Alarm</button>
            <button id="btn-share-gps" class="btn btn-purple" ${!state.session.companionDeviceId || state.busy ? 'disabled' : ''}>Share Real GPS Now</button>
            <button id="btn-toggle-gps-watch" class="btn ${liveGpsWatcher.active ? 'btn-danger' : 'btn-secondary'}" ${!state.session.companionDeviceId ? 'disabled' : ''}>${liveGpsWatcher.active ? 'Stop Live GPS Watch' : 'Start Live GPS Watch'}</button>
            <button id="btn-enable-notif-wake" class="btn btn-secondary">${wakeLockCtrl.active ? 'Awake + Alerts ON' : 'Keep Awake &amp; Alerts'}</button>
            <a class="btn btn-secondary" href="https://www.google.com/android/find" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Google Find My Device</a>
            <a class="btn btn-secondary" href="https://www.icloud.com/find" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Apple Find My</a>
          </div>
        </div>

        <!-- Lock Screen Recovery Preview -->
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;">
          <div class="lost-phone-mock">
            <div class="lp-sub">LOST PHONE MODE</div>
            <div class="lp-msg">${escapeHtml(state.lostModeDraft.message)}</div>
            <div class="lp-call" aria-hidden="true">&#9742;</div>
            <div class="lp-sub">CALL OWNER</div>
            <div class="mono" style="margin-top:6px;font-size:11px;color:#34d399;">${escapeHtml(state.lostModeDraft.ownerPhone || 'Set callback number')}</div>
          </div>
          <div class="muted" style="font-size:11.5px;text-align:center;">
            ${state.lostModeDraft.notifyOnReconnect ? 'Reconnect Alert: Armed' : 'Reconnect Alert: Off'}
          </div>
        </div>
      </div>
    </div>

    <!-- Live Interactive Google Maps Device & Geofence Map (v5.0) -->
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow">LIVE INTERACTIVE GOOGLE MAP (REAL OPT-IN GPS ONLY)</div>
      <div class="card-title-row">
        <h3 class="card-title">Real-Time Device Locations &amp; Trusted Zones</h3>
        <span class="tag-live">${liveGpsWatcher.active ? 'LIVE GPS STREAMING' : 'GOOGLE MAPS PLATFORM'}</span>
      </div>
      <div id="live-google-map-alert" role="alert" class="banner error" style="display:none;margin-top:10px;"></div>
      <div id="live-google-map" style="width:100%;height:360px;margin-top:10px;border-radius:12px;overflow:hidden;border:1px solid var(--border);background:var(--surface-alt);"></div>
    </div>

    <!-- Feature 4: Last Known Device Information -->
    <div class="panel-card">
      <div class="card-eyebrow">4. REAL TELEMETRY &amp; LAST KNOWN SNAPSHOT</div>
      <div class="card-title-row">
        <h3 class="card-title">Live vs. Last Known Device Data</h3>
        <span class="tag-last-known">100% REAL DEVICE REPORTS</span>
      </div>
      <div class="col-stack" style="margin-top:10px;">${lastKnownCards}</div>
    </div>

    <!-- Feature 8: Cloud-Synced Trusted Location Alerts -->
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow">8. CLOUD-SYNCED TRUSTED LOCATION ZONES (EXPLICIT OPT-IN CONSENT)</div>
      <div class="card-title-row">
        <h3 class="card-title">Designated Geofence Zones (Cloud Firestore)</h3>
        <button class="toggle-pill ${state.trustedLocationConsent ? 'on' : 'off'}" id="btn-toggle-loc-consent">
          <span>${state.trustedLocationConsent ? 'Consent Active' : 'Opt-In Off'}</span><span class="knob"></span>
        </button>
      </div>
      <p class="muted" style="margin:0 0 12px;">
        Stand at Home, Office, or Campus and click <strong>+ Save Zone at My GPS</strong> — your real coordinates &amp; radius sync permanently to Cloud Firestore and plot on Google Maps with real Haversine distance checks.
      </p>
      <form id="add-zone-form" class="row" style="margin-bottom:12px;">
        <input id="zone-name-input" type="text" required placeholder="Zone name (e.g. Home, Office)" style="flex:1;min-width:160px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:13px;" />
        <input id="zone-radius-input" type="number" min="50" max="50000" value="200" style="width:110px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:13px;" title="Radius in meters" />
        <button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>+ Save Zone at My GPS</button>
      </form>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Zone &amp; Coordinates</th><th>Radius</th><th>Notify Enter</th><th>Notify Leave</th><th>Real Distance Status</th><th>Action</th></tr></thead>
          <tbody>
            ${
              state.trustedZones.length === 0
                ? '<tr><td colspan="6" class="muted" style="text-align:center;padding:18px;">No cloud zones saved yet. Enter a name above and tap "+ Save Zone at My GPS".</td></tr>'
                : state.trustedZones
                    .map(
                      (z) => `
                        <tr>
                          <td>
                            <strong>${escapeHtml(z.name)}</strong>
                            <div class="muted mono" style="font-size:11px;">${z.latitude !== undefined && z.longitude !== undefined ? `${z.latitude.toFixed(4)}, ${z.longitude.toFixed(4)}` : 'GPS'}</div>
                          </td>
                          <td class="mono muted">${z.radiusMeters}m</td>
                          <td><button class="toggle-pill ${z.notifyOnEnter && state.trustedLocationConsent ? 'on' : 'off'} btn-zone-enter" data-zone="${z.id}"><span>${z.notifyOnEnter && state.trustedLocationConsent ? 'On' : 'Off'}</span><span class="knob"></span></button></td>
                          <td><button class="toggle-pill ${z.notifyOnLeave && state.trustedLocationConsent ? 'on' : 'off'} btn-zone-leave" data-zone="${z.id}"><span>${z.notifyOnLeave && state.trustedLocationConsent ? 'On' : 'Off'}</span><span class="knob"></span></button></td>
                          <td><span class="status-pill ${z.deviceStatus.startsWith('Inside') ? 'online' : 'offline'}">${state.trustedLocationConsent ? escapeHtml(z.deviceStatus) : 'Consent Required'}</span></td>
                          <td><button type="button" class="action-link btn-zone-delete" data-zone="${z.id}" style="color:var(--rose);">Delete</button></td>
                        </tr>
                      `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// Feature 10: Security Activity History
function renderActivityTab(): string {
  const totalTrials = state.dsp.detections + state.dsp.missed;
  const recallStr = totalTrials > 0 ? `${Math.round((state.dsp.detections * 100) / totalTrials)}%` : '—';

  const filteredEvents =
    state.eventFilter === 'all'
      ? state.events
      : state.events.filter((e) => classifySecurityEvent(e.event_type) === state.eventFilter);

  const filterChips: Array<{ id: SecurityEventFilter; label: string }> = [
    { id: 'all', label: 'All Events' },
    { id: 'pairing', label: 'Device Pairing' },
    { id: 'alert_request', label: 'Alert Requests' },
    { id: 'alarm_activated', label: 'Alarm Activation' },
    { id: 'failed_alert', label: 'Failed Alerts' },
    { id: 'disconnection', label: 'Disconnections' },
    { id: 'permission', label: 'Permission Changes' },
  ];

  const cmdsRows =
    state.commands.length === 0
      ? `<tr><td colspan="6" class="muted" style="text-align:center;padding:18px;">No remote tracker commands yet.</td></tr>`
      : state.commands
          .map(
            (c) => `
              <tr>
                <td>${escapeHtml(deviceLabelById(c.target_device_id))}</td>
                <td>${escapeHtml(c.requested_actions.join(', '))}</td>
                <td><span class="status-pill ${c.status}">${escapeHtml(c.status)}</span></td>
                <td class="muted">${escapeHtml(fmtTime(c.created_at))}</td>
                <td class="muted">${escapeHtml(c.failure_reason ?? (c.acknowledged_at ? 'Alarm activated' : 'Dispatched'))}</td>
                <td>
                  ${
                    c.status === 'delivered' || c.status === 'acknowledged' || c.status === 'pending'
                      ? `<button class="action-link btn-stop-cmd-row" data-cmd-id="${escapeHtml(c.id)}">Stop Alarm</button>`
                      : '<span class="muted">—</span>'
                  }
                </td>
              </tr>
            `,
          )
          .join('');

  const evRows =
    filteredEvents.length === 0
      ? `<tr><td colspan="4" class="muted" style="text-align:center;padding:18px;">No matching security events in this category yet.</td></tr>`
      : filteredEvents
          .slice(0, 30)
          .map(
            (e) => `
              <tr>
                <td class="muted">${escapeHtml(fmtTime(e.timestamp))}</td>
                <td>${escapeHtml(deviceLabelById(e.device_id))}</td>
                <td><strong>${escapeHtml(e.event_type)}</strong></td>
                <td class="mono muted">${escapeHtml(JSON.stringify(e.metadata_minimal))}</td>
              </tr>
            `,
          )
          .join('');

  return `
    <div class="kpi-row">
      <div class="kpi-card glow-cyan"><div class="kpi-eyebrow">TRUE DETECTIONS</div><div class="kpi-val" style="margin-top:10px;">${state.dsp.detections}</div></div>
      <div class="kpi-card glow-purple"><div class="kpi-eyebrow">MISSED PATTERNS</div><div class="kpi-val" style="margin-top:10px;">${state.dsp.missed}</div></div>
      <div class="kpi-card glow-rose"><div class="kpi-eyebrow">FALSE ALERTS</div><div class="kpi-val" style="margin-top:10px;">${state.dsp.falseAlerts}</div></div>
      <div class="kpi-card glow-sky"><div class="kpi-eyebrow">LOCAL RECALL</div><div class="kpi-val" style="margin-top:10px;">${recallStr}</div></div>
    </div>

    <div class="panel-card glow-cyan">
      <div class="card-eyebrow">10. SECURITY ACTIVITY HISTORY (ZERO AUDIO STORED)</div>
      <h3 class="card-title" style="margin-bottom:10px;">Audit Log: Pairing, Alerts, Failures, Disconnections &amp; Permissions</h3>
      <div class="chip-bar">
        ${filterChips
          .map(
            (c) =>
              `<button class="filter-chip ${state.eventFilter === c.id ? 'active' : ''}" data-ev-filter="${c.id}">${c.label}</button>`,
          )
          .join('')}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Time</th><th>Device</th><th>Security Event</th><th>Details (No Audio)</th></tr></thead>
          <tbody>${evRows}</tbody>
        </table>
      </div>
    </div>

    <div class="panel-card">
      <div class="card-eyebrow">REMOTE ALARM COMMANDS</div>
      <h3 class="card-title" style="margin-bottom:10px;">Find Command Delivery &amp; Stop History</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Target</th><th>Actions</th><th>Status</th><th>Timestamp</th><th>Note</th><th>Control</th></tr></thead>
          <tbody>${cmdsRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderSettingsTab(): string {
  const triggerLabels: Record<CloudAutomationRule['when_trigger'], string> = {
    battery_below_15: 'Battery drops below 15%',
    double_clap_detected: 'Double Clap detected locally',
    lost_mode_reconnected: 'Lost phone reconnects online',
    left_trusted_zone: 'Device leaves a Trusted Zone',
  };
  const actionLabels: Record<CloudAutomationRule['then_action'], string> = {
    save_gps_snapshot: 'Save Real GPS Snapshot to Cloud',
    trigger_loud_alarm: 'Sound Loud Alarm + Vibration',
    send_notification: 'Send Instant Chrome Notification',
  };

  const peopleRows =
    state.trustedPeople.length === 0
      ? '<tr><td colspan="4" class="muted" style="text-align:center;padding:16px;">No trusted contacts added yet. Add a family member or emergency contact above.</td></tr>'
      : state.trustedPeople
          .map(
            (p) => `
              <tr>
                <td><strong>${escapeHtml(p.name)}</strong><div class="muted" style="font-size:11.5px;">${escapeHtml(p.relationship)}</div></td>
                <td class="mono muted">${escapeHtml(p.contact)}</td>
                <td><button type="button" class="action-link btn-share-emergency" data-contact="${escapeHtml(p.contact)}" data-name="${escapeHtml(p.name)}">Send Lost Alert</button></td>
                <td><button type="button" class="action-link btn-del-person" data-person-id="${escapeHtml(p.id)}" style="color:var(--rose);">Remove</button></td>
              </tr>
            `,
          )
          .join('');

  const ruleRows =
    state.automationRules.length === 0
      ? '<tr><td colspan="5" class="muted" style="text-align:center;padding:16px;">No automation rules yet. Create a live When/Then rule above.</td></tr>'
      : state.automationRules
          .map(
            (r) => `
              <tr>
                <td><strong>${escapeHtml(r.name)}</strong></td>
                <td class="muted">${escapeHtml(triggerLabels[r.when_trigger] ?? r.when_trigger)}</td>
                <td class="muted">${escapeHtml(actionLabels[r.then_action] ?? r.then_action)}</td>
                <td>
                  <button type="button" class="toggle-pill ${r.enabled ? 'on' : 'off'} btn-toggle-rule" data-rule-id="${escapeHtml(r.id)}">
                    <span>${r.enabled ? 'Active' : 'Paused'}</span><span class="knob"></span>
                  </button>
                  ${r.last_triggered_at ? `<div class="muted" style="font-size:10.5px;margin-top:3px;">Ran ${escapeHtml(fmtTime(r.last_triggered_at))}</div>` : ''}
                </td>
                <td><button type="button" class="action-link btn-del-rule" data-rule-id="${escapeHtml(r.id)}" style="color:var(--rose);">Delete</button></td>
              </tr>
            `,
          )
          .join('');

  return `
    <div class="col-stack">
      <div class="panel-card glow-cyan">
        <div class="card-eyebrow">PRIVACY, PROFILE &amp; PREFERENCES (FR-10)</div>
        <h3 class="card-title" style="margin-bottom:8px;">Settings &amp; Security (v6.0)</h3>
        <p class="muted" style="margin:0 0 14px;">
          Profile: <strong>${PROFILE_NAME}</strong> (${escapeHtml(state.session.email)}) on <span class="mono">${escapeHtml(state.session.apiBaseUrl)}</span>.
          Audio recognition happens 100% locally with zero audio retention. Location alerts require explicit opt-in consent.
        </p>
        <div class="row">
          <button id="btn-settings-avatar" class="btn btn-secondary">Change Profile Picture (File Manager)</button>
          <button id="btn-settings-theme" class="btn btn-secondary">Switch Theme (${state.theme === 'dark' ? 'Dark' : 'Light'})</button>
          <button id="btn-export-privacy" class="btn btn-secondary" ${state.busy ? 'disabled' : ''}>Export Account Data (JSON)</button>
          <button id="btn-delete-account" class="btn btn-danger" ${state.busy ? 'disabled' : ''}>Permanently Delete Account</button>
        </div>
        ${state.exportedJson ? `<pre class="json-preview" style="margin-top:14px;">${escapeHtml(state.exportedJson)}</pre>` : ''}
      </div>

      <!-- Cloud-Synced Trusted People & Emergency Alert Sharing (v6.0) -->
      <div class="panel-card glow-purple">
        <div class="card-eyebrow">TRUSTED PEOPLE &amp; EMERGENCY SHARING (CLOUD FIRESTORE)</div>
        <h3 class="card-title" style="margin-bottom:8px;">Family &amp; Emergency Contacts</h3>
        <p class="muted" style="margin:0 0 12px;">
          Save real trusted people in Cloud Firestore and share your lost phone's last-known GPS coordinates &amp; Google Maps link in one tap.
        </p>
        <form id="add-person-form" class="row" style="margin-bottom:12px;">
          <input id="person-name-input" type="text" required placeholder="Name (e.g. Chinedu)" style="flex:1;min-width:130px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:13px;" />
          <input id="person-rel-input" type="text" required placeholder="Relationship (e.g. Brother)" value="Family" style="width:140px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:13px;" />
          <input id="person-contact-input" type="text" required placeholder="Phone / WhatsApp (+234...)" style="flex:1;min-width:160px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:13px;" />
          <button type="submit" class="btn btn-purple" ${state.busy ? 'disabled' : ''}>+ Add Contact</button>
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Trusted Person</th><th>Contact</th><th>Emergency Share</th><th>Action</th></tr></thead>
            <tbody>${peopleRows}</tbody>
          </table>
        </div>
      </div>

      <!-- Cloud-Synced Smart Automations Engine (v6.0) -->
      <div class="panel-card glow-cyan">
        <div class="card-eyebrow">SMART AUTOMATIONS ENGINE (CLOUD FIRESTORE)</div>
        <h3 class="card-title" style="margin-bottom:8px;">Live When / Then Protection Rules</h3>
        <p class="muted" style="margin:0 0 12px;">
          Rules execute automatically on live telemetry (for example, saving a real GPS snapshot when battery drops below 15%).
        </p>
        <form id="add-rule-form" class="row" style="margin-bottom:12px;">
          <input id="rule-name-input" type="text" required placeholder="Rule name (e.g. Low Battery GPS Rescue)" style="flex:1;min-width:160px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:13px;" />
          <select id="rule-when-select" class="pill-select">
            <option value="battery_below_15">When: Battery &lt; 15%</option>
            <option value="double_clap_detected">When: Double Clap Detected</option>
            <option value="lost_mode_reconnected">When: Lost Phone Reconnects</option>
            <option value="left_trusted_zone">When: Leaves Trusted Zone</option>
          </select>
          <select id="rule-then-select" class="pill-select">
            <option value="save_gps_snapshot">Then: Save Real GPS Snapshot</option>
            <option value="trigger_loud_alarm">Then: Sound Loud Alarm</option>
            <option value="send_notification">Then: Send Notification</option>
          </select>
          <button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>+ Save Rule</button>
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Rule</th><th>When</th><th>Then</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>${ruleRows}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function renderDashboardShell(): string {
  const navItems: Array<{ id: Tab; label: string; subtitle: string }> = [
    { id: 'home', label: 'Home', subtitle: 'Overview and quick actions' },
    { id: 'travel', label: 'Car & Friends', subtitle: 'Car GPS navigation & live friend trips' },
    { id: 'devices', label: 'My Devices', subtitle: 'Manage connected phones' },
    { id: 'find', label: 'Track Phone', subtitle: 'Remote ringing and sound detection' },
    { id: 'recovery', label: 'Recovery', subtitle: 'Anti-theft, intruder selfie & lost mode' },
    { id: 'activity', label: 'Activity', subtitle: 'Alerts and device history' },
    { id: 'settings', label: 'Settings', subtitle: 'Privacy and preferences' },
  ];

  const activeNav = navItems.find((n) => n.id === state.activeTab) ?? navItems[0];
  const avatarSrc = state.avatarDataUrl || DEFAULT_LEMATINHO_AVATAR;
  const avatarInner = `<img src="${escapeHtml(avatarSrc)}" alt="${PROFILE_NAME} profile picture" />`;

  const detailDev = state.detailDeviceId ? state.devices.find((d) => d.id === state.detailDeviceId) : null;
  const bodyHtml = detailDev
    ? `<div class="col-stack">${renderDeviceDetailView(detailDev)}</div>`
    : state.activeTab === 'home'
      ? renderDashboardHome()
      : state.activeTab === 'travel'
        ? `<div class="col-stack">${renderTravelAndFriendsTab()}</div>`
        : state.activeTab === 'devices'
          ? `<div class="col-stack">${renderDevicesAndPairingTab()}</div>`
          : state.activeTab === 'find'
            ? `<div class="col-stack">${renderFindPhoneTab()}</div>`
            : state.activeTab === 'recovery'
              ? `<div class="col-stack">${renderRecoveryTab()}</div>`
              : state.activeTab === 'activity'
                ? `<div class="col-stack">${renderActivityTab()}</div>`
                : renderSettingsTab();

  return `
    <div class="dashboard-layout">
      <aside class="sidebar" aria-label="Vertical navigation">
        <div class="sidebar-brand">
          ${BRAND_LOCKUP}
        </div>
        ${navItems
          .map(
            (item) => `
              <button class="nav-item ${state.activeTab === item.id ? 'active' : ''}" data-tab="${item.id}" title="${item.subtitle}">
                ${navIcon(item.id)}
                <span>${item.label}</span>
              </button>
            `,
          )
          .join('')}
        <div class="sidebar-footer">
          <button class="btn" id="btn-open-install-guide" style="width:100%;">
            ${pwaInstaller.installed ? 'Chrome App Active' : 'Install Chrome App'}
          </button>
          <button class="btn btn-secondary" id="btn-theme-toggle" style="width:100%;">
            Theme: ${state.theme === 'dark' ? 'Dark' : 'Light'}
          </button>
          <button class="btn btn-secondary" id="btn-signout" style="width:100%;">Sign Out</button>
        </div>
      </aside>

      <main class="main-area">
        <header class="page-header">
          <div>
            <div class="page-eyebrow">${activeNav.subtitle}</div>
            <h1 class="page-title">${activeNav.label}</h1>
          </div>
          <div class="header-right">
            <div class="search-box-wrap">
              <div class="search-box">
                <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
                <input id="global-search" type="text" autocomplete="off" spellcheck="false" placeholder="Search phone or model..." value="${escapeHtml(state.deviceSearch)}" />
                <button type="button" id="btn-clear-global-search" class="search-clear-btn" aria-label="Clear search" style="${state.deviceSearch ? '' : 'display:none;'}">&times;</button>
              </div>
              <div id="global-search-dropdown" class="search-dropdown" style="display:none;"></div>
            </div>
            <button class="icon-btn" id="btn-refresh" title="Sync companion data" ${state.busy ? 'disabled' : ''}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg>
            </button>
            <button class="icon-btn nav-jump" data-jump="activity" title="Security Activity History">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
              <span class="notif-dot"></span>
            </button>
            <!-- Profile Picture at the front (left), Name at the back (right) — Tap to Sign in with Google or Change Photo -->
            <div class="user-chip" style="position:relative;">
              <button type="button" class="avatar-btn" id="btn-toggle-profile-menu" title="Google Account &amp; Profile Photo">${avatarInner}</button>
              <button type="button" id="btn-toggle-profile-menu-name" style="background:none;border:none;color:inherit;font:inherit;font-weight:700;cursor:pointer;padding:0 4px;">${escapeHtml(activeUserName())}</button>
              <input id="avatar-file-input" type="file" accept="image/*" style="display:none;" />
              ${
                state.profileMenuOpen
                  ? `
                    <div class="panel-card" style="position:absolute;top:48px;right:0;width:270px;z-index:80;padding:14px;box-shadow:0 16px 40px rgba(0,0,0,0.45);">
                      <div style="font-weight:700;font-size:14px;margin-bottom:2px;">${escapeHtml(activeUserName())}</div>
                      <div class="muted" style="font-size:12px;margin-bottom:10px;word-break:break-all;">
                        ${escapeHtml(state.session.email || 'Signed in')} • ${state.session.authProvider === 'google' ? 'Google Account' : 'Companion Account'}
                      </div>
                      <div class="col-stack" style="gap:8px;">
                        <button type="button" class="btn btn-google-signin" style="width:100%;display:flex;align-items:center;justify-content:center;gap:8px;background:#ffffff;color:#0f172a;border:1px solid rgba(212,175,55,0.55);font-size:12.5px;padding:9px 10px;" ${state.busy ? 'disabled' : ''}>
                          <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                          <span>${state.session.authProvider === 'google' ? 'Switch Google Account' : 'Sign in with Google'}</span>
                        </button>
                        ${
                          state.googlePopupFallbackUrl
                            ? `<a class="btn btn-secondary" style="width:100%;text-align:center;font-size:12px;" href="${escapeHtml(state.googlePopupFallbackUrl)}" target="_blank" rel="noopener noreferrer">Open in Browser to Sign In</a>`
                            : ''
                        }
                        <button type="button" id="btn-pick-avatar" class="btn btn-secondary" style="width:100%;font-size:12.5px;padding:8px 10px;">Upload Photo from Files</button>
                        <button type="button" id="btn-menu-signout" class="btn btn-danger" style="width:100%;font-size:12.5px;padding:8px 10px;">Sign Out</button>
                      </div>
                    </div>
                  `
                  : ''
              }
            </div>
          </div>
        </header>

        ${
          state.incomingRingAlert
            ? `
              <div class="banner error" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border-width:2px;">
                <div>
                  <strong>INCOMING TRACKER ALARM (${escapeHtml(state.incomingRingAlert.sound)})</strong> — Triggered by ${escapeHtml(state.incomingRingAlert.from)}
                </div>
                <button type="button" id="btn-stop-incoming-ring" class="btn btn-danger">STOP ALARM NOW</button>
              </div>
            `
            : ''
        }
        ${state.showInstallGuide ? renderChromeInstallGuideCard() : ''}
        ${state.banner ? `<div class="banner ${state.banner.kind}">${escapeHtml(state.banner.text)}</div>` : ''}
        ${bodyHtml}
      </main>
    </div>
    <nav class="mobile-bottom-nav" aria-label="App navigation">
      ${[
        { id: 'home' as Tab, label: 'Home' },
        { id: 'travel' as Tab, label: 'Car' },
        { id: 'devices' as Tab, label: 'Phones' },
        { id: 'recovery' as Tab, label: 'Safety' },
        { id: 'settings' as Tab, label: 'Settings' },
      ]
        .map(
          (item) => `
            <button type="button" class="mobile-nav-item ${state.activeTab === item.id ? 'active' : ''}" data-tab="${item.id}">
              ${navIcon(item.id)}
              <span>${item.label}</span>
            </button>
          `,
        )
        .join('')}
    </nav>
  `;
}

async function triggerRemoteRing(targetId: string) {
  if (!state.session.companionDeviceId) {
    setBanner('warn', 'Register this browser on My Devices first to send Remote Ring commands.');
    render();
    return;
  }
  const prof = activeAlarmProfile();
  const actions: Array<'ring' | 'vibrate' | 'torch'> = ['ring'];
  if (prof.vibration) actions.push('vibrate');
  if (prof.flashlight) actions.push('torch');
  const alarmOptions: AlarmOptions = {
    loud_alarm: prof.loudAlarm,
    repeating: prof.repeatedAlerts,
    alarm_sound: prof.sound,
    flashlight_blink: prof.flashlight,
    volume: prof.volume,
    duration_seconds: prof.durationSeconds,
    vibrate: prof.vibration,
  };

  state.busy = true;
  render();
  try {
    const res = await CompanionApi.sendFindCommand(state.session.apiBaseUrl, state.session.accessToken, {
      sender_device_id: state.session.companionDeviceId,
      target_device_id: targetId,
      requested_actions: actions,
      alarm_options: alarmOptions,
      expires_in_seconds: prof.durationSeconds,
    });
    state.activeAlarmCommandId = res.command.status !== 'failed' ? res.command.id : null;
    setBanner(
      res.command.status === 'failed' ? 'warn' : 'ok',
      `Remote Ring (${prof.sound}, ${prof.volume}% vol) ${res.command.status.toUpperCase()}: ${res.delivery_note}`,
    );
    await refreshAll();
  } catch (err) {
    state.busy = false;
    setBanner('error', err instanceof Error ? err.message : 'Failed to send tracker command');
    render();
  }
}

async function stopRemoteAlarm(commandId: string) {
  state.busy = true;
  render();
  try {
    await CompanionApi.stopFindCommand(state.session.apiBaseUrl, state.session.accessToken, commandId);
    if (state.activeAlarmCommandId === commandId) state.activeAlarmCommandId = null;
    setBanner('ok', 'Stop alarm command sent and logged in Security Activity History.');
    await refreshAll();
  } catch (err) {
    state.busy = false;
    setBanner('error', err instanceof Error ? err.message : 'Failed to stop alarm');
    render();
  }
}

function attachHandlers() {
  const toggleProfileMenu = () => {
    state.profileMenuOpen = !state.profileMenuOpen;
    render();
  };
  document.getElementById('btn-toggle-profile-menu')?.addEventListener('click', toggleProfileMenu);
  document.getElementById('btn-toggle-profile-menu-name')?.addEventListener('click', toggleProfileMenu);

  document.getElementById('btn-pick-avatar')?.addEventListener('click', () => {
    state.profileMenuOpen = false;
    (document.getElementById('avatar-file-input') as HTMLInputElement | null)?.click();
  });
  document.getElementById('btn-settings-avatar')?.addEventListener('click', () => {
    (document.getElementById('avatar-file-input') as HTMLInputElement | null)?.click();
  });

  document.getElementById('avatar-file-input')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const compressed = await compressAvatarFile(file);
      state.avatarDataUrl = compressed;
      await persistAvatarLocally(compressed);
      if (state.session.accessToken) {
        await CompanionApi.saveProfile(state.session.apiBaseUrl, state.session.accessToken, {
          display_name: activeUserName(),
          avatar_data_url: compressed,
        }).catch(() => undefined);
      }
      setBanner('ok', `Profile picture saved permanently for ${activeUserName()}.`);
      render();
    } catch {
      setBanner('error', 'Could not process image file. Please try another photo.');
      render();
    }
  });

  const toggleTheme = () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(state.theme);
    render();
  };
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
  document.getElementById('btn-settings-theme')?.addEventListener('click', toggleTheme);
  document.getElementById('btn-refresh')?.addEventListener('click', () => void refreshAll());

  const performSignOut = () => {
    stopActiveScanner();
    liveGpsWatcher.stop();
    const prevBase = state.session.apiBaseUrl;
    void signOutFirebase(prevBase);
    state.session = { apiBaseUrl: prevBase, email: '', accessToken: '', refreshToken: '', companionDeviceId: '' };
    saveSession(state.session);
    state.profileMenuOpen = false;
    state.googlePopupFallbackUrl = null;
    state.trackerLookupQuery = '';
    state.trackerLookupResult = null;
    state.devices = [];
    state.links = [];
    state.commands = [];
    state.events = [];
    state.generatedCode = null;
    state.exportedJson = null;
    setBanner('ok', 'Signed out cleanly.');
    render();
  };
  document.getElementById('btn-signout')?.addEventListener('click', performSignOut);
  document.getElementById('btn-menu-signout')?.addEventListener('click', performSignOut);

  // v9.0 Real Sign in with Google (Firebase Auth Popup -> Backend Admin SDK verification)
  document.querySelectorAll<HTMLButtonElement>('.btn-google-signin').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const apiInput = document.getElementById('api-url') as HTMLInputElement | null;
      const apiUrl = apiInput?.value.trim() || state.session.apiBaseUrl || defaultApiBaseUrl();
      state.busy = true;
      state.profileMenuOpen = false;
      state.googlePopupFallbackUrl = null;
      state.banner = null;
      render();
      try {
        const gRes = await signInWithGooglePopup(apiUrl);
        const authRes = await CompanionApi.loginWithGoogle(apiUrl, gRes.idToken);
        const switchedAccount =
          state.session.email && state.session.email.toLowerCase() !== authRes.user.email_or_phone.toLowerCase();
        const resolvedName = authRes.user.display_name || gRes.displayName || authRes.user.email_or_phone.split('@')[0];
        state.session = {
          apiBaseUrl: apiUrl,
          email: authRes.user.email_or_phone,
          displayName: resolvedName,
          authProvider: 'google',
          accessToken: authRes.access_token,
          refreshToken: authRes.refresh_token,
          companionDeviceId: switchedAccount ? '' : state.session.companionDeviceId,
          deviceSecret: switchedAccount ? undefined : state.session.deviceSecret,
        };
        if (authRes.user.avatar_data_url) {
          state.avatarDataUrl = authRes.user.avatar_data_url;
        } else if (gRes.photoURL) {
          state.avatarDataUrl = gRes.photoURL;
        }
        saveSession(state.session);
        state.trackerLookupQuery = '';
        state.trackerLookupResult = null;
        setBanner('ok', `Signed in with Google as ${resolvedName} (${authRes.user.email_or_phone}).`);
        await refreshAll();
      } catch (err) {
        state.busy = false;
        if (err instanceof GooglePopupFallbackError) {
          state.googlePopupFallbackUrl = err.standaloneUrl;
          setBanner('warn', err.message);
        } else {
          setBanner('error', err instanceof Error ? err.message : 'Google Sign-In failed.');
        }
        render();
      }
    });
  });

  // v9.0 Instant Lookup by Phone Name, Phone Number, or Tracker ID (Online Live & Offline Last-Known)
  document.getElementById('tracker-lookup-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('tracker-lookup-input') as HTMLInputElement | null;
    const q = input?.value.trim() ?? '';
    state.trackerLookupQuery = q;
    if (!q) {
      state.trackerLookupResult = null;
      render();
      return;
    }
    state.busy = true;
    render();
    try {
      const res = await CompanionApi.lookupDevices(state.session.apiBaseUrl, state.session.accessToken, q);
      state.trackerLookupResult = res.devices;
      if (res.devices.length === 0) {
        setBanner('warn', `No phone in your account matched "${q}". Check the Tracker ID / phone number or sign in on that phone first.`);
      } else {
        const first = res.devices[0];
        const t = getDeviceTelemetry(first);
        setBanner(
          'ok',
          `Found ${res.devices.length} phone(s) — ${first.device_name} (${deviceTrackerCode(first)}) is ${t.online ? 'ONLINE (Live GPS)' : 'OFFLINE (Showing Last-Known GPS)'}.`,
        );
      }
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      state.busy = false;
      render();
    }
  });

  document.getElementById('btn-clear-tracker-lookup')?.addEventListener('click', () => {
    state.trackerLookupQuery = '';
    state.trackerLookupResult = null;
    render();
  });

  document.getElementById('save-self-phone-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('self-phone-input') as HTMLInputElement | null;
    const phone = input?.value.trim() ?? '';
    if (!phone || !state.session.companionDeviceId) return;
    state.busy = true;
    render();
    try {
      await CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
        owner_contact_phone: phone,
        heartbeat: true,
      });
      setBanner('ok', `Saved phone number ${phone} on this device — you can now track it anytime by phone number!`);
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Could not save phone number.');
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-copy-tracker-id').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const code = btn.dataset.code || '';
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        setBanner('ok', `Tracker ID ${code} copied! Type it into Track Phone anytime from another device.`);
      } catch {
        setBanner('ok', `Tracker ID: ${code}`);
      }
      render();
    });
  });

  const handleAuth = async (isRegister: boolean) => {
    const apiUrl = (document.getElementById('api-url') as HTMLInputElement).value.trim();
    const email = (document.getElementById('auth-email') as HTMLInputElement).value.trim();
    const password = (document.getElementById('auth-password') as HTMLInputElement).value;
    if (!email || password.length < 8) {
      setBanner('error', 'Enter a valid email/phone and an 8+ character password.');
      render();
      return;
    }
    state.busy = true;
    state.banner = null;
    render();
    try {
      const res = isRegister
        ? await CompanionApi.register(apiUrl, email, password)
        : await CompanionApi.login(apiUrl, email, password);
      state.session = {
        ...state.session,
        apiBaseUrl: apiUrl,
        email: res.user.email_or_phone,
        displayName: res.user.display_name || undefined,
        authProvider: 'password',
        accessToken: res.access_token,
        refreshToken: res.refresh_token,
      };
      if (res.user.avatar_data_url) {
        state.avatarDataUrl = res.user.avatar_data_url;
      }
      saveSession(state.session);
      setBanner('ok', isRegister ? 'Account created and signed in.' : 'Signed in.');
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Authentication failed');
      render();
    }
  };

  document.getElementById('auth-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    void handleAuth(false);
  });
  document.getElementById('btn-register-account')?.addEventListener('click', () => void handleAuth(true));

  document.querySelectorAll<HTMLButtonElement>('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopActiveScanner();
      state.profileMenuOpen = false;
      state.detailDeviceId = null;
      state.activeTab = (btn.dataset.tab as Tab) ?? 'home';
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.mobile-nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopActiveScanner();
      state.detailDeviceId = null;
      state.activeTab = (btn.dataset.tab as Tab) ?? 'home';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.nav-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopActiveScanner();
      state.detailDeviceId = null;
      state.activeTab = (btn.dataset.jump as Tab) ?? 'home';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  // NEW v7.0 Feature: Don't-Touch & Charger-Unplug Anti-Theft Alarm
  document.querySelectorAll<HTMLButtonElement>('.btn-toggle-antitheft').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (antiTheftGuard.armed || antiTheftGuard.armingCountdown > 0 || antiTheftGuard.triggeredReason) {
        antiTheftGuard.disarm();
        if (state.incomingRingAlert?.commandId === 'local-antitheft') {
          alarmPlayer.stop();
          state.incomingRingAlert = null;
        }
        setBanner('ok', 'Don\'t-Touch Anti-Theft Alarm disarmed.');
        render();
        return;
      }
      await wakeLockCtrl.acquire();
      await antiTheftGuard.arm({
        onCountdown: (sec) => {
          setBanner('warn', `Arming Don't-Touch Alarm in ${sec}s... Place your phone down now!`);
          render();
        },
        onArmed: () => {
          setBanner('ok', 'Don\'t-Touch Alarm ARMED! If anyone picks up or unplugs your phone, a loud siren will sound.');
          render();
        },
        onTriggered: (reason) => {
          alarmPlayer.start({
            commandId: 'local-antitheft',
            soundName: 'Emergency Siren',
            volumePct: 100,
            repeating: true,
            vibrate: true,
            durationSeconds: 120,
            onAutoStop: () => {
              if (state.incomingRingAlert?.commandId === 'local-antitheft') {
                state.incomingRingAlert = null;
                render();
              }
            },
          });
          state.incomingRingAlert = { commandId: 'local-antitheft', sound: 'Emergency Siren', from: 'Don\'t-Touch Shield' };
          setBanner('error', `ANTI-THEFT ALERT: ${reason}`);
          void showAppNotification('Universal Phone Tracker — Anti-Theft Alert!', reason);
          if (state.intruderSelfieEnabled) {
            const selfDev = state.devices.find((d) => d.id === state.session.companionDeviceId);
            void captureIntruderSelfie(reason, selfDev?.last_known_location ?? null)
              .then((shot) => {
                state.intruderCaptures = [shot, ...state.intruderCaptures].slice(0, 6);
                setBanner('error', `ANTI-THEFT ALERT + Intruder Selfie captured! Open Recovery to view photo.`);
                render();
              })
              .catch(() => undefined);
          }
          render();
        },
      });
    });
  });

  // v8.1 Free Car & Travel Destination Search + Driving Directions (Google Maps Embed API via Client Key)
  const openFreeCarEmbed = async (requestedMode: 'directions' | 'search') => {
    const destInput = document.getElementById('car-dest-input') as HTMLInputElement | null;
    const originInput = document.getElementById('car-origin-input') as HTMLInputElement | null;
    const destination = destInput?.value.trim() ?? state.carSearchQuery.trim();
    const typedOrigin = originInput?.value.trim() ?? '';
    if (!destination) {
      setBanner('warn', 'Type a destination (city, hotel, office, or airport) first.');
      render();
      return;
    }
    state.carSearchQuery = destination;
    state.carOriginQuery = typedOrigin;
    state.busy = true;
    render();
    try {
      const { apiKey } = await fetchMapsClientKey(state.session.apiBaseUrl);
      if (!apiKey) {
        throw new Error('Google Maps client key is not configured on the server.');
      }
      const selfDev = state.devices.find((d) => d.id === state.session.companionDeviceId);
      const savedCenter = selfDev ? parseLatLng(selfDev.last_known_location) : null;

      let resolvedMode: 'directions' | 'search' = requestedMode;
      let originLabel: string | null = typedOrigin || null;
      let originParam: string | null = typedOrigin || null;

      if (requestedMode === 'directions' && !originParam) {
        try {
          const gps = await getRealBrowserLocation();
          originParam = `${gps.lat.toFixed(6)},${gps.lng.toFixed(6)}`;
          originLabel = 'Your Live GPS';
        } catch {
          if (savedCenter) {
            originParam = `${savedCenter.lat.toFixed(6)},${savedCenter.lng.toFixed(6)}`;
            originLabel = 'Last Known Phone GPS';
          } else {
            resolvedMode = 'search';
          }
        }
      }

      const embedUrl = buildMapsEmbedUrl({
        apiKey,
        mode: resolvedMode,
        destination,
        origin: originParam,
        center: savedCenter,
      });
      const navUrl = buildGoogleMapsDirectionsLink(destination, originParam);

      state.carEmbed = {
        mode: resolvedMode,
        destination,
        origin: originLabel,
        embedUrl,
        navUrl,
      };
      if (resolvedMode === 'directions') {
        await wakeLockCtrl.acquire();
        setBanner(
          'ok',
          `Live car driving route loaded to "${destination}" (from ${originLabel}). Tap "Start Voice Turn-by-Turn" for voice guidance.`,
        );
      } else if (requestedMode === 'directions') {
        setBanner(
          'ok',
          `Showing "${destination}" on Google Maps. Type a starting city in "From" (or allow GPS) to plot the road route from your location.`,
        );
      } else {
        setBanner('ok', `Showing "${destination}" on Google Maps.`);
      }
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Unable to load Google Maps view.');
    } finally {
      state.busy = false;
      render();
    }
  };

  document.getElementById('car-search-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await openFreeCarEmbed('directions');
  });

  document.getElementById('btn-car-embed-search')?.addEventListener('click', async () => {
    await openFreeCarEmbed('search');
  });

  document.getElementById('btn-clear-car-embed')?.addEventListener('click', () => {
    state.carEmbed = null;
    render();
  });

  // v8.0 Compute Real Car Driving Route (Routes API via backend proxy)
  document.querySelectorAll<HTMLButtonElement>('.btn-route-place').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.placeIdx);
      const place = state.carSearchResults[idx];
      if (!place?.location) return;
      state.busy = true;
      render();
      try {
        let origin: { lat: number; lng: number } | null = null;
        try {
          const gps = await getRealBrowserLocation();
          origin = { lat: gps.lat, lng: gps.lng };
        } catch {
          const selfDev = state.devices.find((d) => d.id === state.session.companionDeviceId);
          origin = selfDev ? parseLatLng(selfDev.last_known_location) : null;
        }
        if (!origin) {
          throw new Error('Allow GPS Location (or tap Locate My Phone first) so we know your starting point.');
        }
        const dest = { lat: place.location.latitude, lng: place.location.longitude };
        const res = await CompanionApi.computeCarRoute(state.session.apiBaseUrl, origin, dest, 'DRIVE');
        const r = res.routes?.[0];
        state.carRoute = {
          destinationName: place.displayName?.text ?? 'Destination',
          destinationAddress: place.formattedAddress ?? '',
          destinationLat: dest.lat,
          destinationLng: dest.lng,
          encodedPolyline: r?.polyline?.encodedPolyline ?? '',
          distanceLabel: formatRouteDistance(r?.distanceMeters),
          durationLabel: formatRouteDuration(r?.duration),
        };
        await wakeLockCtrl.acquire();
        setBanner(
          'ok',
          `Car route ready to ${state.carRoute.destinationName}: ${state.carRoute.distanceLabel} (${state.carRoute.durationLabel}).`,
        );
      } catch (err) {
        setBanner('error', err instanceof Error ? err.message : 'Unable to compute driving route.');
      } finally {
        state.busy = false;
        render();
      }
    });
  });

  document.getElementById('btn-clear-car-route')?.addEventListener('click', () => {
    state.carRoute = null;
    render();
  });

  // v8.2 Car Dashboard Mode (Live GPS Speedometer + Speed Limit Chime + Screen Wake Lock + Cloud Pin)
  let lastSpeedChimeMs = 0;
  const evaluateOverspeed = (speedKmh: number) => {
    const limit = state.safetyPrefs.carSpeedLimitKmh;
    if (limit > 0 && speedKmh > limit) {
      state.carOverspeedAlert = true;
      const nowMs = Date.now();
      if (nowMs - lastSpeedChimeMs >= 10_000) {
        lastSpeedChimeMs = nowMs;
        playSpeedWarningChime(speedKmh, limit);
        void showAppNotification(
          'Universal Phone Tracker — Speed Alert!',
          `Current speed ${Math.round(speedKmh)} km/h exceeds your ${limit} km/h limit.`,
        );
      }
    } else {
      state.carOverspeedAlert = false;
    }
  };

  document.getElementById('car-speed-limit-select')?.addEventListener('change', (e) => {
    const val = Number((e.target as HTMLSelectElement).value);
    state.safetyPrefs = {
      ...state.safetyPrefs,
      carSpeedLimitKmh: Number.isFinite(val) ? val : 0,
    };
    saveSafetyPrefs(state.safetyPrefs);
    if (state.carSpeedKmh !== null) {
      evaluateOverspeed(state.carSpeedKmh);
    } else {
      state.carOverspeedAlert = false;
    }
    setBanner(
      'ok',
      state.safetyPrefs.carSpeedLimitKmh > 0
        ? `Car Speed Limit Alert set to ${state.safetyPrefs.carSpeedLimitKmh} km/h.`
        : 'Car Speed Limit Alert turned off.',
    );
    render();
  });

  document.getElementById('btn-test-speed-chime')?.addEventListener('click', () => {
    const limit = state.safetyPrefs.carSpeedLimitKmh > 0 ? state.safetyPrefs.carSpeedLimitKmh : 100;
    playSpeedWarningChime(limit + 12, limit);
    setBanner('warn', `Speed alert chime tested (limit ${limit} km/h).`);
    render();
  });

  // v8.2 1-Tap Safe Arrival Check-In (Real GPS + WhatsApp / Share)
  document.querySelectorAll<HTMLButtonElement>('.btn-safe-arrival').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.busy = true;
      render();
      try {
        let gpsCoords: { lat: number; lng: number } | null = null;
        let gpsLabel = '';
        try {
          const loc = await getRealBrowserLocation();
          gpsCoords = { lat: loc.lat, lng: loc.lng };
          gpsLabel = loc.label;
          if (state.session.companionDeviceId) {
            void CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
              location_sharing_enabled: true,
              last_known_location: loc.label,
              heartbeat: true,
            }).catch(() => undefined);
          }
        } catch {
          const selfDev = state.devices.find((d) => d.id === state.session.companionDeviceId);
          gpsCoords = selfDev ? parseLatLng(selfDev.last_known_location) : null;
          gpsLabel = selfDev?.last_known_location ?? '';
        }

        const nowIso = new Date().toISOString();
        state.safetyPrefs = { ...state.safetyPrefs, lastSafeCheckInAt: nowIso };
        saveSafetyPrefs(state.safetyPrefs);

        const mapsLink = gpsCoords
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${gpsCoords.lat},${gpsCoords.lng}`)}`
          : window.location.origin;
        const placePart = state.carSearchQuery.trim() ? ` at ${state.carSearchQuery.trim()}` : '';
        const msg = gpsCoords
          ? `Hi! This is ${PROFILE_NAME} — I just arrived safely${placePart}. My live GPS location: ${mapsLink}`
          : `Hi! This is ${PROFILE_NAME} — I just arrived safely${placePart}. (Sent from Universal Phone Tracker)`;
        const phone = state.safetyPrefs.lowBatteryContactPhone || state.lostModeDraft.ownerPhone || '';
        const waUrl = buildWhatsAppAlertUrl(phone, msg);

        window.open(waUrl, '_blank', 'noopener,noreferrer');
        setBanner(
          'ok',
          gpsLabel
            ? `Safe Arrival Check-In ready on WhatsApp (${gpsLabel}).`
            : 'Safe Arrival Check-In opened on WhatsApp! (Allow GPS to include your live map pin.)',
        );
      } catch (err) {
        setBanner('error', err instanceof Error ? err.message : 'Could not prepare Safe Arrival Check-In.');
      } finally {
        state.busy = false;
        render();
      }
    });
  });

  // v8.2 Low-Battery Auto-WhatsApp Alert Controls
  document.getElementById('btn-toggle-lowbat-wa')?.addEventListener('click', () => {
    state.safetyPrefs = {
      ...state.safetyPrefs,
      lowBatteryWhatsAppEnabled: !state.safetyPrefs.lowBatteryWhatsAppEnabled,
    };
    saveSafetyPrefs(state.safetyPrefs);
    setBanner(
      'ok',
      state.safetyPrefs.lowBatteryWhatsAppEnabled
        ? 'Low-Battery Auto-WhatsApp Alert (<= 15%) is now ON.'
        : 'Low-Battery Auto-WhatsApp Alert turned OFF.',
    );
    render();
  });

  document.getElementById('lowbat-phone-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('lowbat-contact-input') as HTMLInputElement | null;
    const phone = input?.value.trim() ?? '';
    state.safetyPrefs = { ...state.safetyPrefs, lowBatteryContactPhone: phone };
    saveSafetyPrefs(state.safetyPrefs);
    setBanner('ok', phone ? `Emergency WhatsApp contact saved (${phone}).` : 'Emergency WhatsApp number cleared (you can pick any contact in WhatsApp).');
    render();
  });

  document.getElementById('btn-send-lowbat-wa')?.addEventListener('click', async () => {
    state.busy = true;
    render();
    try {
      const info = await detectRealDeviceInfo();
      let gpsCoords: { lat: number; lng: number } | null = null;
      let gpsLabel = 'Location unavailable';
      try {
        const loc = await getRealBrowserLocation();
        gpsCoords = { lat: loc.lat, lng: loc.lng };
        gpsLabel = loc.label;
      } catch {
        const selfDev = state.devices.find((d) => d.id === state.session.companionDeviceId);
        gpsCoords = selfDev ? parseLatLng(selfDev.last_known_location) : null;
        if (selfDev?.last_known_location) gpsLabel = selfDev.last_known_location;
      }
      const batLabel = info.batteryPercent !== null ? `${info.batteryPercent}%` : 'Low';
      const mapsLink = gpsCoords
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${gpsCoords.lat},${gpsCoords.lng}`)}`
        : window.location.origin;
      const msg = `⚠️ Low-Battery Alert from ${PROFILE_NAME} (Universal Phone Tracker): My phone battery is at ${batLabel}. Last known GPS location: ${mapsLink}`;
      const waUrl = buildWhatsAppAlertUrl(state.safetyPrefs.lowBatteryContactPhone || state.lostModeDraft.ownerPhone || '', msg);
      window.open(waUrl, '_blank', 'noopener,noreferrer');
      setBanner('ok', `Low-Battery WhatsApp alert prepared (Battery: ${batLabel} • ${gpsLabel}).`);
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Unable to prepare Low-Battery WhatsApp alert.');
    } finally {
      state.busy = false;
      render();
    }
  });

  document.getElementById('btn-dismiss-lowbat')?.addEventListener('click', () => {
    state.lowBatteryBanner = null;
    render();
  });

  document.getElementById('btn-toggle-car-drive')?.addEventListener('click', async () => {
    if (state.carDrivingActive) {
      liveGpsWatcher.stop();
      await wakeLockCtrl.release();
      state.carDrivingActive = false;
      state.carSpeedKmh = null;
      state.carOverspeedAlert = false;
      setBanner('ok', 'Car Dashboard Mode stopped.');
      render();
      return;
    }
    state.carDrivingActive = true;
    await wakeLockCtrl.acquire();
    liveGpsWatcher.start({
      onLocation: (fix) => {
        // Real speed read directly when browser provides geolocation speed; otherwise 0 km/h
        state.carSpeedKmh = 0;
        if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (p) => {
              if (p.coords.speed !== null && Number.isFinite(p.coords.speed) && p.coords.speed >= 0) {
                const kmh = Number((p.coords.speed * 3.6).toFixed(1));
                state.carSpeedKmh = kmh;
                evaluateOverspeed(kmh);
                safeBackgroundRender();
              }
            },
            () => undefined,
            { enableHighAccuracy: true, maximumAge: 5000, timeout: 5000 },
          );
        }
        if (state.session.companionDeviceId) {
          void CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
            location_sharing_enabled: true,
            last_known_location: fix.label,
            heartbeat: true,
          })
            .then(() => refreshAll(true))
            .catch(() => undefined);
        }
        safeBackgroundRender();
      },
      onError: (errMsg) => {
        state.carDrivingActive = false;
        state.carOverspeedAlert = false;
        setBanner('error', errMsg);
        render();
      },
    });
    setBanner('ok', 'Car Dashboard Mode ON — Screen stays awake & live GPS tracks your car.');
    render();
  });

  // v8.0 Consent-Based Live Friend / Caller & Moving-Vehicle Tracker
  document.getElementById('create-live-trip-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const friendName = (document.getElementById('trip-friend-name') as HTMLInputElement)?.value.trim() ?? '';
    const tripLabel = (document.getElementById('trip-label-input') as HTMLInputElement)?.value.trim() || 'Live Call / Travel Share';
    if (!friendName) return;
    state.busy = true;
    render();
    try {
      const res = await CompanionApi.createLiveTrip(state.session.apiBaseUrl, state.session.accessToken, {
        friend_name: friendName,
        trip_label: tripLabel,
        owner_name: PROFILE_NAME,
        expires_in_minutes: 180,
      });
      state.liveTrips = [res.trip, ...state.liveTrips];
      const shareUrl = `${window.location.origin}/?track=${encodeURIComponent(res.trip.share_token)}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        setBanner('ok', `Live Track Link created & copied! Tap "Send Link on WhatsApp" to send it to ${friendName}.`);
      } catch {
        setBanner('ok', `Live Track Link created for ${friendName}! Tap "Send Link on WhatsApp" below.`);
      }
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Failed to create live tracking link.');
    } finally {
      state.busy = false;
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-copy-trip-link').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = btn.dataset.url ?? '';
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        setBanner('ok', 'Copied Live Track Link! Send it to your friend on WhatsApp or SMS.');
      } catch {
        setBanner('warn', `Share this link: ${url}`);
      }
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-delete-trip').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.tripId;
      if (!id) return;
      await CompanionApi.deleteLiveTrip(state.session.apiBaseUrl, state.session.accessToken, id).catch(() => undefined);
      state.liveTrips = state.liveTrips.filter((t) => t.id !== id);
      setBanner('ok', 'Live friend tracking session stopped and removed.');
      render();
    });
  });

  // v8.0 Intruder Selfie Alert + SIM/Offline Last-Gasp Recovery Handlers
  document.getElementById('btn-toggle-intruder-selfie')?.addEventListener('click', () => {
    state.intruderSelfieEnabled = !state.intruderSelfieEnabled;
    setBanner(
      'ok',
      state.intruderSelfieEnabled
        ? 'Intruder Selfie Alert ON — front camera snaps a photo automatically if Don\'t-Touch Alarm triggers.'
        : 'Intruder Selfie Alert turned OFF.',
    );
    render();
  });

  document.getElementById('btn-test-intruder-selfie')?.addEventListener('click', async () => {
    state.busy = true;
    render();
    try {
      const selfDev = state.devices.find((d) => d.id === state.session.companionDeviceId);
      const shot = await captureIntruderSelfie('Manual Security Camera Test', selfDev?.last_known_location ?? null);
      state.intruderCaptures = [shot, ...state.intruderCaptures].slice(0, 6);
      setBanner('ok', 'Intruder Selfie test photo captured cleanly! Scroll down to view or save it.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Camera permission required for Intruder Selfie.');
    } finally {
      state.busy = false;
      render();
    }
  });

  document.getElementById('btn-clear-intruder-shots')?.addEventListener('click', () => {
    state.intruderCaptures = [];
    setBanner('ok', 'Cleared captured intruder photos.');
    render();
  });

  document.getElementById('btn-save-last-gasp')?.addEventListener('click', async () => {
    state.busy = true;
    render();
    try {
      const info = await detectRealDeviceInfo();
      const loc = await getRealBrowserLocation().catch(() => null);
      const snap: LastGaspSnapshot = {
        capturedAt: new Date().toISOString(),
        reason: 'Manual Offline / SIM Last-Gasp Backup',
        networkStatus: navigator.onLine ? info.networkStatus : 'Offline',
        batteryPercent: info.batteryPercent,
        gpsLabel: loc?.label ?? state.devices.find((d) => d.id === state.session.companionDeviceId)?.last_known_location ?? null,
      };
      saveLastGaspSnapshot(snap);
      state.lastGasp = snap;
      setBanner('ok', `Last-Gasp recovery snapshot saved (${snap.gpsLabel ?? 'battery & network saved'}).`);
    } finally {
      state.busy = false;
      render();
    }
  });

  // NEW v7.0 Feature: 1-Tap Emergency SOS + Real GPS WhatsApp / Share Broadcast
  document.querySelectorAll<HTMLButtonElement>('.btn-emergency-sos').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.busy = true;
      render();
      let locText = 'Location unavailable (please allow GPS)';
      let mapsUrl = window.location.origin;
      try {
        const loc = await getRealBrowserLocation();
        locText = loc.label;
        mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${loc.lat},${loc.lng}`)}`;
        if (state.session.companionDeviceId) {
          await CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
            location_sharing_enabled: true,
            last_known_location: loc.label,
            heartbeat: true,
          }).catch(() => undefined);
          state.trustedLocationConsent = true;
        }
      } catch {
        // Continue SOS broadcast even if GPS permission was denied
      }

      const info = await detectRealDeviceInfo().catch(() => null);
      const battStr = info?.batteryPercent !== null && info?.batteryPercent !== undefined ? `${info.batteryPercent}%` : 'N/A';
      const sosMessage = `EMERGENCY SOS from ${PROFILE_NAME} (Universal Phone Tracker)! I need help right now.\nLive Location: ${mapsUrl}\nGPS: ${locText}\nPhone Battery: ${battStr}`;

      if ('vibrate' in navigator) {
        try {
          navigator.vibrate([250, 120, 250, 120, 400]);
        } catch {
          // Ignore
        }
      }

      state.busy = false;
      setBanner('error', 'Emergency SOS ready — sending your live Google Maps location!');
      render();

      try {
        if (navigator.share) {
          await navigator.share({ title: 'EMERGENCY SOS — Live Location', text: sosMessage });
          return;
        }
      } catch {
        // Fall through to WhatsApp
      }
      const firstContact = state.trustedPeople[0]?.contact?.replace(/[^\d]/g, '') ?? '';
      const waUrl = firstContact
        ? `https://wa.me/${firstContact}?text=${encodeURIComponent(sosMessage)}`
        : `https://wa.me/?text=${encodeURIComponent(sosMessage)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-dsp-toggle-quick').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dspBtn = document.getElementById('btn-dsp-toggle');
      if (dspBtn) {
        dspBtn.click();
      } else {
        state.activeTab = 'find';
        state.detailDeviceId = null;
        render();
      }
    });
  });

  // Device Detail & Guided Pairing Wizard handlers
  document.querySelectorAll<HTMLElement>('.btn-open-detail').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.devId;
      if (id) {
        state.detailDeviceId = id;
        render();
      }
    });
  });
  document.getElementById('btn-close-detail')?.addEventListener('click', () => {
    state.detailDeviceId = null;
    render();
  });
  document.getElementById('btn-detail-rename')?.addEventListener('click', async (e) => {
    const id = (e.currentTarget as HTMLButtonElement).dataset.devId;
    const dev = state.devices.find((d) => d.id === id);
    if (!id || !dev) return;
    const nextName = window.prompt('Rename device:', dev.device_name)?.trim();
    if (!nextName || nextName === dev.device_name) return;
    state.busy = true;
    render();
    try {
      await CompanionApi.renameDevice(state.session.apiBaseUrl, state.session.accessToken, id, nextName);
      setBanner('ok', `Renamed device to "${nextName}".`);
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Rename failed');
      render();
    }
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-wiz-step').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = Number(btn.dataset.step);
      if (s === 1 || s === 2 || s === 3) {
        state.pairWizardStep = s;
        render();
      }
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-wifi-pick').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedWifi = btn.dataset.wifi ?? 'Home Wifi';
      setBanner('ok', `Selected "${state.selectedWifi}" for device pairing network.`);
      render();
    });
  });

  // Search & Filters (surgical in-place DOM updates so typing NEVER loses keyboard focus)
  const bindDynamicDeviceRowHandlers = (container: HTMLElement) => {
    container.querySelectorAll<HTMLElement>('.btn-open-detail').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.devId;
        if (id) {
          state.detailDeviceId = id;
          render();
        }
      });
    });
    container.querySelectorAll<HTMLButtonElement>('.btn-quick-ring').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        if (targetId) void triggerRemoteRing(targetId);
      });
    });
    container.querySelectorAll<HTMLButtonElement>('.btn-quick-pair').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        if (targetId) void quickPairOwnDevice(targetId);
      });
    });
    container.querySelectorAll<HTMLButtonElement>('.nav-jump').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.jump as Tab | undefined;
        if (target) {
          state.activeTab = target;
          state.detailDeviceId = null;
          render();
        }
      });
    });
  };

  const applyLiveDeviceSearch = (sourceId: 'global-search' | 'inv-search') => {
    const q = state.deviceSearch;
    const globalInput = document.getElementById('global-search') as HTMLInputElement | null;
    const invInput = document.getElementById('inv-search') as HTMLInputElement | null;
    if (sourceId !== 'global-search' && globalInput && globalInput.value !== q) {
      globalInput.value = q;
    }
    if (sourceId !== 'inv-search' && invInput && invInput.value !== q) {
      invInput.value = q;
    }
    const clearGlobalBtn = document.getElementById('btn-clear-global-search');
    if (clearGlobalBtn) clearGlobalBtn.style.display = q ? '' : 'none';
    const clearInvBtn = document.getElementById('btn-clear-inv-search');
    if (clearInvBtn) clearInvBtn.style.display = q ? '' : 'none';

    const tbody = document.getElementById('inv-device-tbody');
    if (tbody) {
      const filtered = getFilteredDevices();
      tbody.innerHTML = renderDeviceInventoryRowsHtml(filtered);
      bindDynamicDeviceRowHandlers(tbody);
      const countEl = document.getElementById('inv-device-count');
      if (countEl) countEl.textContent = String(filtered.length);
    }

    const dropdown = document.getElementById('global-search-dropdown');
    if (dropdown) {
      if (sourceId === 'global-search' && q.trim().length > 0) {
        dropdown.innerHTML = renderGlobalSearchDropdownHtml();
        dropdown.style.display = 'block';
        bindDynamicDeviceRowHandlers(dropdown);
      } else {
        dropdown.style.display = 'none';
      }
    }
  };

  const globalSearchInput = document.getElementById('global-search') as HTMLInputElement | null;
  globalSearchInput?.addEventListener('input', () => {
    state.deviceSearch = globalSearchInput.value;
    applyLiveDeviceSearch('global-search');
  });
  globalSearchInput?.addEventListener('focus', () => {
    if (globalSearchInput.value.trim().length > 0) {
      applyLiveDeviceSearch('global-search');
    }
  });
  globalSearchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const dropdown = document.getElementById('global-search-dropdown');
      if (dropdown) dropdown.style.display = 'none';
    } else if (e.key === 'Enter') {
      const dropdown = document.getElementById('global-search-dropdown');
      if (dropdown) dropdown.style.display = 'none';
      if (state.activeTab !== 'devices' && state.activeTab !== 'home') {
        state.activeTab = 'devices';
        state.detailDeviceId = null;
        render();
      }
    }
  });

  const invSearchInput = document.getElementById('inv-search') as HTMLInputElement | null;
  invSearchInput?.addEventListener('input', () => {
    state.deviceSearch = invSearchInput.value;
    applyLiveDeviceSearch('inv-search');
  });

  document.getElementById('btn-clear-global-search')?.addEventListener('click', () => {
    state.deviceSearch = '';
    if (globalSearchInput) {
      globalSearchInput.value = '';
      globalSearchInput.focus();
    }
    applyLiveDeviceSearch('global-search');
  });
  document.getElementById('btn-clear-inv-search')?.addEventListener('click', () => {
    state.deviceSearch = '';
    if (invSearchInput) {
      invSearchInput.value = '';
      invSearchInput.focus();
    }
    applyLiveDeviceSearch('inv-search');
  });

  document.getElementById('inv-status-filter')?.addEventListener('change', (e) => {
    state.statusFilter = (e.target as HTMLSelectElement).value;
    applyLiveDeviceSearch('inv-search');
  });
  document.getElementById('inv-platform-filter')?.addEventListener('change', (e) => {
    state.platformFilter = (e.target as HTMLSelectElement).value;
    applyLiveDeviceSearch('inv-search');
  });

  // Feature 3 & 9: Remote Ring Mode & Custom Alarm Profiles
  document.getElementById('remote-ring-target')?.addEventListener('change', (e) => {
    state.selectedTargetId = (e.target as HTMLSelectElement).value;
    render();
  });
  document.getElementById('alarm-profile-select')?.addEventListener('change', (e) => {
    state.activeProfileId = (e.target as HTMLSelectElement).value;
    render();
  });
  document.getElementById('alarm-sound-select')?.addEventListener('change', (e) => {
    activeAlarmProfile().sound = (e.target as HTMLSelectElement).value;
    render();
  });
  document.getElementById('prof-volume')?.addEventListener('input', (e) => {
    const val = Number((e.target as HTMLInputElement).value);
    activeAlarmProfile().volume = val;
    const lbl = document.getElementById('prof-volume-val');
    if (lbl) lbl.textContent = `${val}%`;
  });
  document.getElementById('prof-duration')?.addEventListener('change', (e) => {
    activeAlarmProfile().durationSeconds = Number((e.target as HTMLSelectElement).value);
    render();
  });
  document.getElementById('opt-loud')?.addEventListener('change', (e) => {
    activeAlarmProfile().loudAlarm = (e.target as HTMLInputElement).checked;
    render();
  });
  document.getElementById('opt-repeat')?.addEventListener('change', (e) => {
    activeAlarmProfile().repeatedAlerts = (e.target as HTMLInputElement).checked;
    render();
  });
  document.getElementById('opt-torch')?.addEventListener('change', (e) => {
    activeAlarmProfile().flashlight = (e.target as HTMLInputElement).checked;
    render();
  });
  document.getElementById('opt-vibrate')?.addEventListener('change', (e) => {
    activeAlarmProfile().vibration = (e.target as HTMLInputElement).checked;
    render();
  });

  document.getElementById('btn-find-my-phone')?.addEventListener('click', () => {
    if (state.selectedTargetId) void triggerRemoteRing(state.selectedTargetId);
  });
  document.getElementById('btn-stop-alarm')?.addEventListener('click', () => {
    if (state.activeAlarmCommandId) void stopRemoteAlarm(state.activeAlarmCommandId);
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-stop-cmd-row').forEach((btn) => {
    btn.addEventListener('click', () => void stopRemoteAlarm(btn.dataset.cmdId!));
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-quick-ring').forEach((btn) => {
    btn.addEventListener('click', () => void triggerRemoteRing(btn.dataset.target!));
  });

  // Feature 5: Advanced Sound Detection (Local DSP)
  document.querySelectorAll<HTMLButtonElement>('.btn-toggle-dsp').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.trigger;
      if (k === 'doubleClap') state.dsp.doubleClapEnabled = !state.dsp.doubleClapEnabled;
      if (k === 'tripleClap') state.dsp.tripleClapEnabled = !state.dsp.tripleClapEnabled;
      if (k === 'whistle') state.dsp.whistleEnabled = !state.dsp.whistleEnabled;
      if (k === 'snap') state.dsp.snapEnabled = !state.dsp.snapEnabled;
      if (k === 'custom') state.dsp.customPatternEnabled = !state.dsp.customPatternEnabled;
      render();
    });
  });

  document.getElementById('btn-noise-reject')?.addEventListener('click', () => {
    state.dsp.noiseRejectionEnabled = !state.dsp.noiseRejectionEnabled;
    render();
  });
  document.getElementById('dsp-custom-pattern')?.addEventListener('change', (e) => {
    state.dsp.customPatternName = (e.target as HTMLSelectElement).value;
    render();
  });
  document.getElementById('dsp-sensitivity-range')?.addEventListener('input', (e) => {
    const val = Number((e.target as HTMLInputElement).value);
    state.dsp.sensitivityPercent = val;
    const lbl = document.getElementById('dsp-sensitivity-val');
    if (lbl) lbl.textContent = `${val}%`;
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-dsp-sim').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sim = btn.dataset.sim;
      const prof = activeAlarmProfile();
      state.dsp.detections++;
      const labels: Record<string, string> = {
        doubleClap: 'Double Clap',
        tripleClap: 'Triple Clap',
        whistle: 'Whistle (P1)',
        snap: 'Finger Snap (P1)',
        custom: `Custom Pattern (${state.dsp.customPatternName})`,
      };
      const label = labels[sim ?? 'doubleClap'] ?? 'Double Clap';
      alarmPlayer.start({
        soundName: prof.sound,
        volumePct: prof.volume,
        repeating: false,
        vibrate: prof.vibration,
        durationSeconds: 6,
        onAutoStop: () => {
          if (state.incomingRingAlert?.commandId === 'local-test') {
            state.incomingRingAlert = null;
            render();
          }
        },
      });
      state.incomingRingAlert = { commandId: 'local-test', sound: prof.sound, from: `Local Test (${label})` };
      state.dsp.lastStatus = `${label} test alarm sounded locally (${prof.sound}, ${prof.volume}% vol)`;
      setBanner('ok', state.dsp.lastStatus);
      render();
    });
  });

  document.getElementById('btn-dsp-toggle')?.addEventListener('click', async () => {
    if (state.dsp.findModeActive) {
      micDetector.stop();
      state.dsp.findModeActive = false;
      state.dsp.lastStatus = 'Tracker Mode stopped (microphone released)';
      setBanner('ok', 'Local microphone Tracker Mode stopped.');
      render();
      return;
    }
    try {
      await micDetector.start({
        sensitivityPercent: state.dsp.sensitivityPercent,
        onLevel: (_rms, floor) => {
          state.dsp.noiseFloorRms = Number(floor.toFixed(4));
        },
        onClapDetected: (pattern) => {
          const prof = activeAlarmProfile();
          state.dsp.detections++;
          state.dsp.lastStatus = `${pattern} detected 100% locally! Sounding ${prof.sound}.`;
          alarmPlayer.start({
            soundName: prof.sound,
            volumePct: prof.volume,
            repeating: prof.repeatedAlerts,
            vibrate: prof.vibration,
            durationSeconds: prof.durationSeconds,
            onAutoStop: () => {
              state.incomingRingAlert = null;
              render();
            },
          });
          state.incomingRingAlert = { commandId: 'local-clap', sound: prof.sound, from: pattern };
          setBanner('ok', state.dsp.lastStatus);
          render();
        },
      });
      state.dsp.findModeActive = true;
      state.dsp.lastStatus = 'LIVE Mic Listening locally for Double Clap (0 audio recorded or uploaded)';
      setBanner('ok', 'Real microphone Tracker Mode active! Clap twice to sound the alarm.');
      render();
    } catch (err) {
      state.dsp.findModeActive = false;
      setBanner('error', err instanceof Error ? err.message : 'Microphone permission denied');
      render();
    }
  });
  document.getElementById('btn-dsp-calibrate')?.addEventListener('click', () => {
    state.dsp.lastStatus = `Noise floor tracking live (${state.dsp.noiseFloorRms} RMS) — turn on Tracker Mode to sample your room`;
    setBanner('ok', state.dsp.lastStatus);
    render();
  });

  // Feature 1: Pending Connection Requests Approve / Reject
  document.querySelectorAll<HTMLButtonElement>('.btn-approve-req').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.reqId;
      const req = state.pendingRequests.find((r) => r.id === id);
      state.pendingRequests = state.pendingRequests.filter((r) => r.id !== id);
      if (req) setBanner('ok', `Approved connection request from ${req.deviceName} (${req.deviceModel}).`);
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-reject-req').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.reqId;
      const req = state.pendingRequests.find((r) => r.id === id);
      state.pendingRequests = state.pendingRequests.filter((r) => r.id !== id);
      if (req) setBanner('warn', `Rejected connection request from ${req.deviceName}.`);
      render();
    });
  });

  // Feature 6 & 8: Lost Phone Mode & Trusted Location Alerts
  document.getElementById('lost-device-select')?.addEventListener('change', (e) => {
    state.lostModeDraft.deviceId = (e.target as HTMLSelectElement).value;
    render();
  });
  document.getElementById('lost-recovery-msg')?.addEventListener('input', (e) => {
    state.lostModeDraft.message = (e.target as HTMLInputElement).value;
    const mockMsg = document.querySelector('.lost-phone-mock .lp-msg');
    if (mockMsg) mockMsg.textContent = state.lostModeDraft.message;
  });
  document.getElementById('lost-owner-phone')?.addEventListener('input', (e) => {
    state.lostModeDraft.ownerPhone = (e.target as HTMLInputElement).value;
    const mockPhone = document.querySelector('.lost-phone-mock .mono');
    if (mockPhone) mockPhone.textContent = state.lostModeDraft.ownerPhone;
  });
  document.getElementById('lost-notify-reconnect')?.addEventListener('change', (e) => {
    state.lostModeDraft.notifyOnReconnect = (e.target as HTMLInputElement).checked;
    render();
  });
  document.getElementById('btn-enable-lost-mode')?.addEventListener('click', async () => {
    if (!state.lostModeDraft.deviceId) return;
    state.busy = true;
    render();
    try {
      await CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.lostModeDraft.deviceId, {
        lost_mode_enabled: true,
        recovery_message: state.lostModeDraft.message,
        owner_contact_phone: state.lostModeDraft.ownerPhone,
        notify_on_reconnect: state.lostModeDraft.notifyOnReconnect,
      });
      setBanner('ok', 'Lost Phone Mode activated with recovery message and reconnect alert.');
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Failed to activate Lost Phone Mode');
      render();
    }
  });
  document.getElementById('btn-lost-ring')?.addEventListener('click', () => {
    if (state.lostModeDraft.deviceId) void triggerRemoteRing(state.lostModeDraft.deviceId);
  });

  const handleShareRealGps = async () => {
    if (!state.session.companionDeviceId) return;
    state.busy = true;
    render();
    try {
      const loc = await getRealBrowserLocation();
      await CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
        location_sharing_enabled: true,
        last_known_location: loc.label,
        heartbeat: true,
      });
      state.trustedLocationConsent = true;
      setBanner('ok', `Real GPS location pinned on Google Maps: ${loc.label}`);
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Unable to get GPS location. Please allow Location permission in Chrome.');
      render();
    }
  };
  document.getElementById('btn-share-gps')?.addEventListener('click', () => void handleShareRealGps());
  document.querySelectorAll<HTMLButtonElement>('.btn-share-gps').forEach((btn) => {
    btn.addEventListener('click', () => void handleShareRealGps());
  });

  const handleToggleGpsWatch = () => {
    if (liveGpsWatcher.active) {
      liveGpsWatcher.stop();
      setBanner('ok', 'Live Auto-Track stopped.');
      render();
      return;
    }
    if (!state.session.companionDeviceId) return;
    liveGpsWatcher.start({
      onLocation: (loc) => {
        state.trustedLocationConsent = true;
        void CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
          location_sharing_enabled: true,
          last_known_location: loc.label,
          heartbeat: true,
        })
          .then(() => refreshAll(true))
          .catch(() => undefined);
      },
      onError: (msg) => {
        setBanner('error', msg);
        render();
      },
    });
    setBanner('ok', 'Live Auto-Track is ON — your real GPS location is updating live on Google Maps.');
    render();
  };
  document.getElementById('btn-toggle-gps-watch')?.addEventListener('click', handleToggleGpsWatch);
  document.querySelectorAll<HTMLButtonElement>('.btn-toggle-gps-watch').forEach((btn) => {
    btn.addEventListener('click', handleToggleGpsWatch);
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-copy-app-url').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const appUrl = window.location.origin;
      try {
        if (navigator.share) {
          await navigator.share({
            title: 'Universal Phone Tracker',
            text: 'Open this link on your other phone and sign in with the same email & password to connect it:',
            url: appUrl,
          });
          setBanner('ok', 'App link shared! Open it on your 2nd phone and sign in with the same account.');
          render();
          return;
        }
      } catch {
        // Fallback to clipboard copy
      }
      await navigator.clipboard?.writeText(appUrl).catch(() => undefined);
      setBanner('ok', `Copied ${appUrl} — send it to your 2nd phone, open in Chrome, and sign in with the same email & password.`);
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-share-loc-wa').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.devId;
      const dev = state.devices.find((d) => d.id === id);
      const coords = dev?.location_sharing_enabled ? parseLatLng(dev.last_known_location) : null;
      if (!dev || !coords) return;
      const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${coords.lat},${coords.lng}`)}`;
      const msg = `Universal Phone Tracker — Real Location of ${dev.device_name}: ${mapsUrl}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    });
  });

  document.getElementById('btn-enable-notif-wake')?.addEventListener('click', async () => {
    const perm = await requestAppNotificationPermission();
    const awake = wakeLockCtrl.active ? (await wakeLockCtrl.release(), false) : await wakeLockCtrl.acquire();
    setBanner(
      'ok',
      `Notifications: ${perm}. Keep-Awake Screen Lock: ${awake ? 'ON (stays awake for incoming rings & claps)' : 'OFF'}.`,
    );
    render();
  });

  document.getElementById('btn-open-install-guide')?.addEventListener('click', () => {
    state.showInstallGuide = !state.showInstallGuide;
    render();
  });
  document.getElementById('btn-close-install-guide')?.addEventListener('click', () => {
    state.showInstallGuide = false;
    render();
  });
  document.querySelectorAll<HTMLButtonElement>('.btn-install-pwa').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const outcome = await pwaInstaller.promptInstall();
      if (outcome === 'accepted') {
        setBanner('ok', 'Universal Phone Tracker installed as a Chrome App! Check your Home Screen / App Drawer.');
        state.showInstallGuide = false;
      } else if (outcome === 'manual') {
        state.showInstallGuide = true;
        setBanner('ok', 'In Chrome, tap the ⋮ menu (top-right) -> "Add to Home screen" -> "Install" to make it an app.');
      }
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-quick-pair').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      if (targetId) void quickPairOwnDevice(targetId);
    });
  });

  document.getElementById('btn-stop-incoming-ring')?.addEventListener('click', () => {
    const cmdId = state.incomingRingAlert?.commandId;
    alarmPlayer.stop();
    if (cmdId === 'local-antitheft') {
      antiTheftGuard.disarm();
    }
    state.incomingRingAlert = null;
    if (cmdId && cmdId !== 'local-test' && cmdId !== 'local-clap' && cmdId !== 'local-antitheft') {
      void CompanionApi.stopFindCommand(state.session.apiBaseUrl, state.session.accessToken, cmdId).catch(() => undefined);
    }
    setBanner('ok', 'Alarm silenced on this device.');
    render();
  });

  document.getElementById('btn-toggle-loc-consent')?.addEventListener('click', () => {
    state.trustedLocationConsent = !state.trustedLocationConsent;
    setBanner(
      state.trustedLocationConsent ? 'ok' : 'warn',
      state.trustedLocationConsent
        ? 'Explicit location-sharing consent enabled for your Cloud Trusted Zones.'
        : 'Location-sharing consent revoked. Trusted Location Alerts paused.',
    );
    render();
  });

  document.getElementById('add-zone-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = (document.getElementById('zone-name-input') as HTMLInputElement).value.trim();
    const radius = Math.max(50, Math.min(50000, Number((document.getElementById('zone-radius-input') as HTMLInputElement).value) || 200));
    if (!name) return;
    state.busy = true;
    render();
    try {
      const loc = await getRealBrowserLocation();
      await CompanionApi.createZone(state.session.apiBaseUrl, state.session.accessToken, {
        name,
        latitude: loc.lat,
        longitude: loc.lng,
        radius_meters: radius,
        notify_on_enter: true,
        notify_on_leave: true,
      });
      state.trustedLocationConsent = true;
      setBanner('ok', `Saved cloud zone "${name}" (${radius}m) at ${loc.lat}, ${loc.lng}.`);
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Failed to save cloud zone (GPS permission needed)');
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-zone-enter').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const z = state.trustedZones.find((x) => x.id === btn.dataset.zone);
      if (!z) return;
      await CompanionApi.updateZone(state.session.apiBaseUrl, state.session.accessToken, z.id, {
        notify_on_enter: !z.notifyOnEnter,
      }).catch(() => undefined);
      await refreshAll(true);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-zone-leave').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const z = state.trustedZones.find((x) => x.id === btn.dataset.zone);
      if (!z) return;
      await CompanionApi.updateZone(state.session.apiBaseUrl, state.session.accessToken, z.id, {
        notify_on_leave: !z.notifyOnLeave,
      }).catch(() => undefined);
      await refreshAll(true);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-zone-delete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.zone;
      if (!id) return;
      await CompanionApi.deleteZone(state.session.apiBaseUrl, state.session.accessToken, id).catch(() => undefined);
      setBanner('ok', 'Trusted zone removed from Cloud Firestore.');
      await refreshAll();
    });
  });

  // Feature 10: Security Activity History filters
  document.querySelectorAll<HTMLButtonElement>('[data-ev-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.eventFilter = (btn.dataset.evFilter as SecurityEventFilter) ?? 'all';
      render();
    });
  });

  // Register browser companion with real hardware telemetry
  document.getElementById('register-web-device-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = (document.getElementById('web-device-name') as HTMLInputElement).value.trim();
    state.busy = true;
    render();
    try {
      const info = await detectRealDeviceInfo();
      const res = await CompanionApi.registerDevice(
        state.session.apiBaseUrl,
        state.session.accessToken,
        name || info.deviceName,
        info.osVersion,
        {
          device_model: info.deviceModel,
          platform: info.platform,
          battery_percent: info.batteryPercent,
          network_status: info.charging ? `${info.networkStatus} (Charging)` : info.networkStatus,
          app_install_status: info.isStandalonePwa ? 'Chrome App v7.1' : 'Chrome Web v7.1',
        },
      );
      state.session.companionDeviceId = res.device.id;
      state.session.deviceSecret = res.device_secret;
      saveSession(state.session);
      setBanner('ok', `Registered real device "${res.device.device_name}".`);
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Device registration failed');
      render();
    }
  });

  // Pairing & QR Scanner
  document.getElementById('gen-code-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const targetId = (document.getElementById('gen-target-select') as HTMLSelectElement).value;
    state.busy = true;
    render();
    try {
      state.generatedCode = await CompanionApi.createPairingCode(state.session.apiBaseUrl, state.session.accessToken, targetId);
      setBanner('ok', 'Generated 6-digit pairing code & QR.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Failed to generate pairing code');
    } finally {
      state.busy = false;
      render();
    }
  });

  const stopScannerUi = () => {
    stopActiveScanner();
    const box = document.getElementById('qr-scanner-box');
    const stopBtn = document.getElementById('btn-stop-qr-scan');
    if (box) box.style.display = 'none';
    if (stopBtn) stopBtn.style.display = 'none';
  };

  document.getElementById('btn-copy-pair-link')?.addEventListener('click', async (e) => {
    const uri = (e.currentTarget as HTMLButtonElement).dataset.uri ?? '';
    if (!uri) return;
    try {
      await navigator.clipboard.writeText(uri);
      setBanner('ok', 'Copied one-time pairing link to clipboard.');
    } catch {
      setBanner('warn', `Copy this pairing link: ${uri}`);
    }
    render();
  });

  document.getElementById('btn-paste-pair-link')?.addEventListener('click', async () => {
    try {
      const clip = await navigator.clipboard.readText();
      const parsed = decodePairingUri(clip);
      if (!parsed) {
        setBanner('error', 'Clipboard does not contain a valid Universal Phone Tracker pairing link.');
        render();
        return;
      }
      (document.getElementById('pair-target-id') as HTMLInputElement).value = parsed.targetDeviceId;
      (document.getElementById('pair-code-input') as HTMLInputElement).value = parsed.pairingCode;
      (document.getElementById('pair-explicit-approval') as HTMLInputElement).checked = false;
      setBanner('ok', 'Pasted pairing link! Review the device ID, check explicit approval, and tap Approve & Connect.');
    } catch {
      setBanner('warn', 'Clipboard read blocked by browser — scan the QR code or enter the 6-digit code manually.');
      render();
    }
  });

  document.getElementById('btn-stop-qr-scan')?.addEventListener('click', stopScannerUi);

  document.getElementById('btn-open-qr-scan')?.addEventListener('click', async () => {
    const box = document.getElementById('qr-scanner-box');
    const video = document.getElementById('qr-video') as HTMLVideoElement | null;
    const stopBtn = document.getElementById('btn-stop-qr-scan');
    if (!box || !video || !stopBtn) return;
    stopScannerUi();
    box.style.display = 'block';
    stopBtn.style.display = 'inline-block';
    activeScanner = await startCameraQrScan(
      video,
      (raw) => {
        stopScannerUi();
        const parsed = decodePairingUri(raw);
        if (!parsed) {
          setBanner('error', 'Unrecognized QR code.');
          render();
          return;
        }
        (document.getElementById('pair-target-id') as HTMLInputElement).value = parsed.targetDeviceId;
        (document.getElementById('pair-code-input') as HTMLInputElement).value = parsed.pairingCode;
        (document.getElementById('pair-explicit-approval') as HTMLInputElement).checked = false;
        setBanner('ok', 'QR scanned! Check explicit approval and tap Approve & Connect.');
      },
      (errMsg) => {
        stopScannerUi();
        setBanner('warn', errMsg);
        render();
      },
    );
  });

  document.getElementById('accept-pair-form')?.addEventListener('submit', async (e) => {
    stopScannerUi();
    e.preventDefault();
    const targetId = (document.getElementById('pair-target-id') as HTMLInputElement).value.trim();
    const code = (document.getElementById('pair-code-input') as HTMLInputElement).value.trim();
    const approved = (document.getElementById('pair-explicit-approval') as HTMLInputElement).checked;
    if (!approved) {
      setBanner('error', 'Explicit approval is required to link devices.');
      render();
      return;
    }
    state.busy = true;
    render();
    try {
      await CompanionApi.acceptPairingLink(state.session.apiBaseUrl, state.session.accessToken, {
        target_device_id: targetId,
        companion_device_id: state.session.companionDeviceId,
        pairing_code: code,
        explicit_approval: true,
      });
      setBanner('ok', 'Trusted device link approved and activated.');
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Pairing failed');
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-revoke-link').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.busy = true;
      render();
      try {
        await CompanionApi.revokeLink(state.session.apiBaseUrl, state.session.accessToken, btn.dataset.linkId!);
        setBanner('ok', 'Trusted device link revoked immediately.');
        await refreshAll();
      } catch (err) {
        state.busy = false;
        setBanner('error', err instanceof Error ? err.message : 'Revocation failed');
        render();
      }
    });
  });

  document.getElementById('btn-export-privacy')?.addEventListener('click', async () => {
    state.busy = true;
    render();
    try {
      const data = await CompanionApi.exportPrivacy(state.session.apiBaseUrl, state.session.accessToken);
      state.exportedJson = JSON.stringify(data, null, 2);
      setBanner('ok', 'Exported privacy-safe account data.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Export failed');
    } finally {
      state.busy = false;
      render();
    }
  });

  document.getElementById('btn-delete-account')?.addEventListener('click', async () => {
    if (!window.confirm('Permanently delete your account and all registered devices?')) return;
    state.busy = true;
    render();
    try {
      await CompanionApi.deleteAccount(state.session.apiBaseUrl, state.session.accessToken);
      state.session = { apiBaseUrl: state.session.apiBaseUrl, email: '', accessToken: '', companionDeviceId: '' };
      saveSession(state.session);
      state.devices = [];
      state.links = [];
      state.commands = [];
      state.events = [];
      state.exportedJson = null;
      setBanner('ok', 'Account permanently deleted.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Account deletion failed');
    } finally {
      state.busy = false;
      render();
    }
  });

  // v6.0 Cloud Trusted People & 1-Tap Emergency Lost Alert Sharing
  document.getElementById('add-person-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = (document.getElementById('person-name-input') as HTMLInputElement).value.trim();
    const relationship = (document.getElementById('person-rel-input') as HTMLInputElement).value.trim() || 'Family';
    const contact = (document.getElementById('person-contact-input') as HTMLInputElement).value.trim();
    if (!name || !contact) return;
    state.busy = true;
    render();
    try {
      await CompanionApi.createTrustedPerson(state.session.apiBaseUrl, state.session.accessToken, {
        name,
        relationship,
        contact,
        can_ring: true,
        can_view_last_known: true,
        receive_lost_alerts: true,
      });
      setBanner('ok', `Added ${name} (${relationship}) to Cloud Trusted People.`);
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Failed to save trusted person');
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-del-person').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.personId;
      if (!id) return;
      await CompanionApi.deleteTrustedPerson(state.session.apiBaseUrl, state.session.accessToken, id).catch(() => undefined);
      setBanner('ok', 'Trusted contact removed.');
      await refreshAll();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-share-emergency').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const personName = btn.dataset.name || 'Trusted Contact';
      const contact = (btn.dataset.contact || '').replace(/[^0-9+]/g, '');
      const target = state.devices.find((d) => d.id === state.lostModeDraft.deviceId) ?? state.devices[0];
      const coords = parseLatLng(target?.last_known_location);
      const mapUrl = coords ? `https://maps.google.com/?q=${coords.lat},${coords.lng}` : 'GPS not shared yet';
      const text = `UNIVERSAL PHONE TRACKER ALERT for ${personName}: ${target?.device_name ?? 'My Phone'} (${target?.device_model ?? ''}) | Last Known: ${target?.last_known_location ?? 'Offline'} | Map: ${mapUrl} | Message: ${state.lostModeDraft.message}`;
      if (navigator.share) {
        try {
          await navigator.share({ title: 'Universal Phone Tracker — Lost Device Alert', text });
          setBanner('ok', `Emergency alert shared with ${personName}.`);
          render();
          return;
        } catch {
          // User cancelled or fallback below
        }
      }
      const digits = contact.replace(/^\+/, '');
      const waUrl = digits
        ? `https://wa.me/${encodeURIComponent(digits)}?text=${encodeURIComponent(text)}`
        : `https://wa.me/?text=${encodeURIComponent(text)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
      setBanner('ok', `Opened WhatsApp emergency alert draft for ${personName}.`);
      render();
    });
  });

  // v6.0 Cloud Smart Automations CRUD
  document.getElementById('add-rule-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = (document.getElementById('rule-name-input') as HTMLInputElement).value.trim();
    const when_trigger = (document.getElementById('rule-when-select') as HTMLSelectElement)
      .value as CloudAutomationRule['when_trigger'];
    const then_action = (document.getElementById('rule-then-select') as HTMLSelectElement)
      .value as CloudAutomationRule['then_action'];
    if (!name) return;
    state.busy = true;
    render();
    try {
      await CompanionApi.createAutomation(state.session.apiBaseUrl, state.session.accessToken, {
        name,
        when_trigger,
        then_action,
        enabled: true,
      });
      setBanner('ok', `Saved cloud automation rule "${name}".`);
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Failed to save automation rule');
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-toggle-rule').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.ruleId;
      const rule = state.automationRules.find((r) => r.id === id);
      if (!rule) return;
      await CompanionApi.updateAutomation(state.session.apiBaseUrl, state.session.accessToken, rule.id, {
        enabled: !rule.enabled,
      }).catch(() => undefined);
      await refreshAll(true);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-del-rule').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.ruleId;
      if (!id) return;
      await CompanionApi.deleteAutomation(state.session.apiBaseUrl, state.session.accessToken, id).catch(() => undefined);
      setBanner('ok', 'Automation rule deleted.');
      await refreshAll();
    });
  });
}

let pendingBackgroundRender = false;

function isUserTypingInTextField(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    return ['text', 'search', 'email', 'password', 'url', 'tel', 'number'].includes(t);
  }
  return false;
}

function safeBackgroundRender() {
  if (isUserTypingInTextField()) {
    pendingBackgroundRender = true;
    // If user is typing in search, surgically update device rows without disturbing the input!
    const tbody = document.getElementById('inv-device-tbody');
    if (tbody) {
      const filtered = getFilteredDevices();
      tbody.innerHTML = renderDeviceInventoryRowsHtml(filtered);
      const countEl = document.getElementById('inv-device-count');
      if (countEl) countEl.textContent = String(filtered.length);
    }
    return;
  }
  pendingBackgroundRender = false;
  render();
}

function render() {
  pendingBackgroundRender = false;
  const active = document.activeElement;
  const activeId =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.id : '';
  const activeValue =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.value : null;
  const selStart =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
      ? active.selectionStart
      : null;
  const selEnd =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
      ? active.selectionEnd
      : null;

  rootEl.innerHTML = state.session.accessToken ? renderDashboardShell() : renderAuthView();
  attachHandlers();

  if (activeId) {
    const nextEl = document.getElementById(activeId);
    if (nextEl instanceof HTMLInputElement || nextEl instanceof HTMLTextAreaElement) {
      if (activeValue !== null && nextEl.value !== activeValue && nextEl.type !== 'file') {
        nextEl.value = activeValue;
      }
      nextEl.focus({ preventScroll: true });
      if (selStart !== null && selEnd !== null && nextEl.type !== 'range' && nextEl.type !== 'checkbox') {
        try {
          nextEl.setSelectionRange(selStart, selEnd);
        } catch {
          // Some input types (e.g. email/number) disallow setSelectionRange
        }
      }
    }
  }

  const mapEl = document.getElementById('live-google-map');
  if (mapEl && state.session.accessToken) {
    const pins: MapDevicePin[] = [];
    for (const d of state.devices) {
      if (!d.location_sharing_enabled) continue;
      const coords = parseLatLng(d.last_known_location);
      if (!coords) continue;
      const t = getDeviceTelemetry(d);
      pins.push({
        id: d.id,
        name: d.device_name,
        model: t.model,
        lat: coords.lat,
        lng: coords.lng,
        online: t.online,
        battery: t.battery,
        network: t.network,
        lastSeenLabel: fmtTime(d.last_seen_at),
      });
    }
    const zones: MapZoneCircle[] = state.trustedZones
      .filter((z) => z.latitude !== undefined && z.longitude !== undefined)
      .map((z) => ({
        id: z.id,
        name: z.name,
        lat: z.latitude!,
        lng: z.longitude!,
        radiusMeters: z.radiusMeters,
      }));
    const friendTrips: MapFriendTripOverlay[] = state.liveTrips
      .filter((t) => t.status === 'sharing' && t.latest_lat !== null && t.latest_lng !== null)
      .map((t) => ({
        id: t.id,
        friendName: t.friend_name,
        tripLabel: t.trip_label,
        motionState: t.motion_state,
        speedKmh: t.latest_speed_kmh,
        batteryPercent: t.battery_percent,
        placeNote: t.place_note,
        lat: t.latest_lat!,
        lng: t.latest_lng!,
        updatedAtLabel: fmtTime(t.updated_at),
        trail: t.trail.map((pt) => ({ lat: pt.lat, lng: pt.lng })),
      }));
    void mountLiveDeviceMap({
      container: mapEl,
      alertEl: document.getElementById('live-google-map-alert'),
      apiBaseUrl: state.session.apiBaseUrl,
      pins,
      zones,
      carRoute: state.carRoute,
      friendTrips,
    });
  }
}

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement | null;
  if (!target?.closest('.search-box-wrap')) {
    const dropdown = document.getElementById('global-search-dropdown');
    if (dropdown) dropdown.style.display = 'none';
  }
});

document.addEventListener('focusout', () => {
  if (!pendingBackgroundRender) return;
  window.setTimeout(() => {
    if (pendingBackgroundRender && !isUserTypingInTextField()) {
      pendingBackgroundRender = false;
      render();
    }
  }, 120);
});

// Automatic Last-Gasp Recovery Snapshot when signal drops offline
window.addEventListener('offline', () => {
  const selfDev = state.devices.find((d) => d.id === state.session.companionDeviceId);
  const snap: LastGaspSnapshot = {
    capturedAt: new Date().toISOString(),
    reason: 'Phone went Offline — Auto Last-Gasp Saved',
    networkStatus: 'Offline (Signal Lost)',
    batteryPercent: selfDev?.battery_percent ?? null,
    gpsLabel: selfDev?.last_known_location ?? null,
  };
  saveLastGaspSnapshot(snap);
  state.lastGasp = snap;
  safeBackgroundRender();
});

const publicTrackToken = getFriendTrackTokenFromUrl();
if (publicTrackToken) {
  mountFriendConsentShareApp(rootEl, publicTrackToken);
} else {
  render();
  if (!state.avatarDataUrl) {
    void idbLoadAvatar().then((saved) => {
      if (saved && !state.avatarDataUrl) {
        state.avatarDataUrl = saved;
        const avatarImg = document.querySelector<HTMLImageElement>('#btn-pick-avatar img');
        if (avatarImg) {
          avatarImg.src = saved;
        } else {
          safeBackgroundRender();
        }
      }
    });
  }
  if (state.session.accessToken) {
    void refreshAll();
  }
}

// v8.0 Real-Time Cross-Device Ring Listener (3s), Live Friend Trip Poller (6s) & Hardware Heartbeat (25s)
const handledIncomingCommands = new Set<string>();
const lastAutoRuleRunMs = new Map<string, number>();
let livePollBusy = false;

async function pollLiveIncomingCommands() {
  if (publicTrackToken || livePollBusy || !state.session.accessToken || !state.session.companionDeviceId) return;
  livePollBusy = true;
  try {
    const { apiBaseUrl, accessToken, companionDeviceId, deviceSecret } = state.session;
    const { commands } = await CompanionApi.listFindCommands(apiBaseUrl, accessToken);
    state.commands = commands;
    const nowMs = Date.now();

    if (
      state.incomingRingAlert &&
      state.incomingRingAlert.commandId !== 'local-test' &&
      state.incomingRingAlert.commandId !== 'local-clap' &&
      state.incomingRingAlert.commandId !== 'local-antitheft'
    ) {
      const current = commands.find((c) => c.id === state.incomingRingAlert?.commandId);
      if (!current || current.status === 'cancelled' || current.status === 'expired' || Date.parse(current.expires_at) <= nowMs) {
        alarmPlayer.stop();
        state.incomingRingAlert = null;
        setBanner('ok', 'Remote alarm stopped.');
        render();
      }
    }

    const incoming = commands.find(
      (c) =>
        c.target_device_id === companionDeviceId &&
        (c.status === 'delivered' || c.status === 'pending') &&
        Date.parse(c.expires_at) > nowMs &&
        !handledIncomingCommands.has(c.id),
    );

    if (incoming) {
      handledIncomingCommands.add(incoming.id);
      const opts = incoming.alarm_options;
      const soundName = opts?.alarm_sound ?? 'Emergency Siren';
      const volumePct = opts?.volume ?? 100;
      const repeating = opts?.repeating ?? true;
      const vibrate = opts?.vibrate ?? true;
      const durationSeconds = opts?.duration_seconds ?? 60;
      const senderName = deviceLabelById(incoming.sender_device_id);

      alarmPlayer.start({
        commandId: incoming.id,
        soundName,
        volumePct,
        repeating,
        vibrate,
        durationSeconds,
        onAutoStop: () => {
          if (state.incomingRingAlert?.commandId === incoming.id) {
            state.incomingRingAlert = null;
            render();
          }
        },
      });

      state.incomingRingAlert = { commandId: incoming.id, sound: soundName, from: senderName };
      setBanner('error', `INCOMING REMOTE RING (${soundName}) from ${senderName}!`);
      render();

      if (deviceSecret) {
        void CompanionApi.ackFindCommand(apiBaseUrl, accessToken, incoming.id, {
          target_device_id: companionDeviceId,
          device_secret: deviceSecret,
          alert_started: true,
        }).catch(() => undefined);
      }

      void showAppNotification(
        'Universal Phone Tracker — Ringing!',
        `Remote Tracker alarm (${soundName}) triggered by ${senderName}`,
      );
    }
  } catch {
    // Transient network drop; retry next cycle
  } finally {
    livePollBusy = false;
  }
}

async function pollLiveFriendTrips() {
  if (publicTrackToken || !state.session.accessToken) return;
  if (state.activeTab !== 'travel' && state.activeTab !== 'home') return;
  if (state.liveTrips.length === 0) return;
  try {
    const res = await CompanionApi.listLiveTrips(state.session.apiBaseUrl, state.session.accessToken);
    const prevKey = JSON.stringify(state.liveTrips.map((t) => [t.id, t.status, t.updated_at, t.trail.length]));
    const nextKey = JSON.stringify(res.trips.map((t) => [t.id, t.status, t.updated_at, t.trail.length]));
    if (prevKey !== nextKey) {
      state.liveTrips = res.trips;
      safeBackgroundRender();
    }
  } catch {
    // Ignore transient error
  }
}

async function sendLiveHeartbeat() {
  if (publicTrackToken || !state.session.accessToken || !state.session.companionDeviceId) return;
  try {
    const info = await detectRealDeviceInfo();
    await CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
      battery_percent: info.batteryPercent,
      network_status: info.charging ? `${info.networkStatus} (Charging)` : info.networkStatus,
      app_install_status: info.isStandalonePwa ? 'Chrome App v8.2' : 'Chrome Web v8.2',
      push_token_ref: `web-live-${state.session.companionDeviceId}`,
      heartbeat: true,
    });

    // Live Automation Evaluator: battery_below_15 + Auto Last-Gasp Save + Low-Battery Auto-WhatsApp Alert
    if (info.batteryPercent !== null && info.batteryPercent <= 15) {
      const nowMs = Date.now();
      const locLow = await getRealBrowserLocation().catch(() => null);
      if (locLow) {
        const snap: LastGaspSnapshot = {
          capturedAt: new Date(nowMs).toISOString(),
          reason: `Low Battery (${info.batteryPercent}%) — Auto Last-Gasp Saved`,
          networkStatus: info.networkStatus,
          batteryPercent: info.batteryPercent,
          gpsLabel: locLow.label,
        };
        saveLastGaspSnapshot(snap);
        state.lastGasp = snap;
      }
      if (!info.charging && state.safetyPrefs.lowBatteryWhatsAppEnabled) {
        const selfDev = state.devices.find((d) => d.id === state.session.companionDeviceId);
        const fallbackCoords = selfDev ? parseLatLng(selfDev.last_known_location) : null;
        const coords = locLow ? { lat: locLow.lat, lng: locLow.lng } : fallbackCoords;
        const gpsLabel = locLow?.label ?? selfDev?.last_known_location ?? 'Last GPS unavailable';
        const mapsLink = coords
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${coords.lat},${coords.lng}`)}`
          : window.location.origin;
        const msg = `⚠️ Low-Battery Alert from ${activeUserName()} (Universal Phone Tracker): My phone battery is at ${info.batteryPercent}% and about to switch off. Last GPS location: ${mapsLink}`;
        const waUrl = buildWhatsAppAlertUrl(
          state.safetyPrefs.lowBatteryContactPhone || state.lostModeDraft.ownerPhone || '',
          msg,
        );
        const lastAlertMs = lastAutoRuleRunMs.get('low-battery-whatsapp') ?? 0;
        if (!state.lowBatteryBanner || nowMs - lastAlertMs >= 300_000) {
          lastAutoRuleRunMs.set('low-battery-whatsapp', nowMs);
          state.lowBatteryBanner = {
            batteryPercent: info.batteryPercent,
            gpsLabel,
            waUrl,
            triggeredAt: new Date(nowMs).toISOString(),
          };
          void showAppNotification(
            `Low Battery (${info.batteryPercent}%) — Send Last GPS`,
            'Open Universal Phone Tracker to send your last GPS pin on WhatsApp before your phone dies.',
          );
          safeBackgroundRender();
        }
      }
      for (const rule of state.automationRules) {
        if (!rule.enabled || rule.when_trigger !== 'battery_below_15') continue;
        const lastRun = lastAutoRuleRunMs.get(rule.id) ?? 0;
        if (nowMs - lastRun < 300_000) continue; // 5-min cooldown
        lastAutoRuleRunMs.set(rule.id, nowMs);
        if (rule.then_action === 'save_gps_snapshot' && state.trustedLocationConsent && locLow) {
          await CompanionApi.updateDevice(state.session.apiBaseUrl, state.session.accessToken, state.session.companionDeviceId, {
            location_sharing_enabled: true,
            last_known_location: locLow.label,
            heartbeat: true,
          }).catch(() => undefined);
        }
        void showAppNotification(
          `Automation: ${rule.name}`,
          `Battery at ${info.batteryPercent}% — protection action executed.`,
        );
        await CompanionApi.updateAutomation(state.session.apiBaseUrl, state.session.accessToken, rule.id, {
          last_triggered_at: new Date(nowMs).toISOString(),
        }).catch(() => undefined);
      }
    }
  } catch {
    // Ignore transient heartbeat failure
  }
}

async function pollLiveDeviceLocations() {
  if (publicTrackToken || !state.session.accessToken || state.busy) return;
  if (state.activeTab !== 'home' && state.activeTab !== 'devices' && state.activeTab !== 'travel') return;
  try {
    const res = await CompanionApi.listDevices(state.session.apiBaseUrl, state.session.accessToken);
    const prevKey = JSON.stringify(
      state.devices.map((d) => [d.id, d.last_known_location, d.battery_percent, d.network_status, d.last_seen_at]),
    );
    const nextKey = JSON.stringify(
      res.devices.map((d) => [d.id, d.last_known_location, d.battery_percent, d.network_status, d.last_seen_at]),
    );
    if (prevKey !== nextKey) {
      state.devices = res.devices;
      safeBackgroundRender();
    }
  } catch {
    // Ignore transient poll error
  }
}

window.setInterval(() => {
  void pollLiveIncomingCommands();
}, 3000);

window.setInterval(() => {
  void pollLiveFriendTrips();
}, 6000);

window.setInterval(() => {
  void pollLiveDeviceLocations();
}, 8000);

window.setInterval(() => {
  void sendLiveHeartbeat();
}, 25000);

