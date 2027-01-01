export interface AlarmOptions {
  loud_alarm?: boolean;
  repeating?: boolean;
  alarm_sound?: string;
  flashlight_blink?: boolean;
  volume?: number;
  duration_seconds?: number;
  vibrate?: boolean;
}

export interface PublicDevice {
  id: string;
  tracker_code?: string;
  user_id: string;
  device_name: string;
  device_model?: string;
  platform: 'android' | 'ios' | 'web';
  os_version: string;
  has_push_token: boolean;
  battery_percent?: number | null;
  network_status?: string | null;
  app_install_status?: string;
  permissions_ready?: boolean;
  location_sharing_enabled?: boolean;
  last_known_location?: string | null;
  lost_mode_enabled?: boolean;
  recovery_message?: string | null;
  owner_contact_phone?: string | null;
  notify_on_reconnect?: boolean;
  last_seen_at: string;
  created_at: string;
}

export interface TrustedDeviceLink {
  id: string;
  owner_user_id: string;
  device_id: string;
  linked_device_id: string;
  status: 'active' | 'revoked';
  created_at: string;
  revoked_at: string | null;
}

export interface FindCommand {
  id: string;
  sender_device_id: string;
  target_device_id: string;
  requested_actions: Array<'ring' | 'vibrate' | 'torch'>;
  alarm_options?: AlarmOptions;
  created_at: string;
  expires_at: string;
  status: 'pending' | 'delivered' | 'acknowledged' | 'expired' | 'failed' | 'cancelled';
  failure_reason: string | null;
  acknowledged_at: string | null;
}

export interface DeviceEvent {
  id: string;
  device_id: string;
  event_type: string;
  timestamp: string;
  metadata_minimal: Record<string, string | number | boolean | null>;
}

export interface AuthResponse {
  user: {
    id: string;
    email_or_phone: string;
    display_name?: string | null;
    avatar_data_url?: string | null;
    status: string;
    created_at: string;
  };
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export interface PairingCodeResponse {
  pairing_code_id: string;
  target_device_id: string;
  pairing_code: string;
  expires_at: string;
}

export interface SendCommandResponse {
  command: FindCommand;
  target_last_seen_at: string;
  delivery_note: string;
}

export class CompanionApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let authRefreshHandler: (() => Promise<string | null>) | null = null;
let inFlightRefresh: Promise<string | null> | null = null;

export function setAuthRefreshHandler(handler: () => Promise<string | null>): void {
  authRefreshHandler = handler;
}

async function runDeduplicatedRefresh(): Promise<string | null> {
  if (!authRefreshHandler) return null;
  if (!inFlightRefresh) {
    inFlightRefresh = authRefreshHandler().finally(() => {
      inFlightRefresh = null;
    });
  }
  return inFlightRefresh;
}

async function apiJson<T>(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown; _retried?: boolean } = {},
): Promise<T> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${cleanBase}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && options.token && !options._retried && !path.startsWith('/v1/auth/')) {
    const freshToken = await runDeduplicatedRefresh();
    if (freshToken) {
      return apiJson<T>(baseUrl, path, { ...options, token: freshToken, _retried: true });
    }
    throw new CompanionApiError(401, 'Session refreshed — please sign in once to continue.');
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.message === 'string' ? data.message : `HTTP ${res.status} error`;
    throw new CompanionApiError(res.status, msg);
  }
  return data as T;
}

export const CompanionApi = {
  loginWithGoogle: (baseUrl: string, id_token: string) =>
    apiJson<AuthResponse>(baseUrl, '/v1/auth/google', {
      method: 'POST',
      body: { id_token },
    }),

  register: (baseUrl: string, email_or_phone: string, password: string) =>
    apiJson<AuthResponse>(baseUrl, '/v1/auth/register', {
      method: 'POST',
      body: { email_or_phone, password },
    }),

  refresh: (baseUrl: string, refresh_token: string) =>
    apiJson<AuthResponse>(baseUrl, '/v1/auth/refresh', {
      method: 'POST',
      body: { refresh_token },
    }),

  login: (baseUrl: string, email_or_phone: string, password: string) =>
    apiJson<AuthResponse>(baseUrl, '/v1/auth/login', {
      method: 'POST',
      body: { email_or_phone, password },
    }),

  lookupDevices: (baseUrl: string, token: string, query: string) =>
    apiJson<{ devices: PublicDevice[] }>(baseUrl, `/v1/devices/lookup?q=${encodeURIComponent(query)}`, { token }),

  registerDevice: (
    baseUrl: string,
    token: string,
    device_name: string,
    os_version: string,
    opts?: {
      device_model?: string;
      platform?: 'android' | 'ios' | 'web';
      battery_percent?: number | null;
      network_status?: string | null;
      push_token_ref?: string | null;
      app_install_status?: string;
    },
  ) =>
    apiJson<{ device: PublicDevice; device_secret: string }>(baseUrl, '/v1/devices/register', {
      method: 'POST',
      token,
      body: {
        device_name,
        device_model: opts?.device_model ?? 'Chrome App',
        platform: opts?.platform ?? 'web',
        os_version,
        push_token_ref: opts?.push_token_ref ?? `web-live-${Math.random().toString(36).slice(2)}`,
        battery_percent: opts?.battery_percent ?? null,
        network_status: opts?.network_status ?? (navigator.onLine ? 'Online' : 'Offline'),
        app_install_status: opts?.app_install_status ?? 'Chrome PWA v6.0',
        permissions_ready: true,
      },
    }),

  listDevices: (baseUrl: string, token: string) =>
    apiJson<{ devices: PublicDevice[] }>(baseUrl, '/v1/devices', { token }),

  updateDevice: (baseUrl: string, token: string, deviceId: string, patch: Record<string, unknown>) =>
    apiJson<{ device: PublicDevice }>(baseUrl, `/v1/devices/${deviceId}`, {
      method: 'PATCH',
      token,
      body: patch,
    }),

  ackFindCommand: (
    baseUrl: string,
    token: string,
    commandId: string,
    payload: { target_device_id: string; device_secret: string; alert_started?: boolean },
  ) =>
    apiJson<{ command: FindCommand }>(baseUrl, `/v1/find-commands/${commandId}/ack`, {
      method: 'POST',
      token,
      body: payload,
    }),

  renameDevice: (baseUrl: string, token: string, deviceId: string, device_name: string) =>
    apiJson<{ device: PublicDevice }>(baseUrl, `/v1/devices/${deviceId}`, {
      method: 'PATCH',
      token,
      body: { device_name, heartbeat: true },
    }),

  createPairingCode: (baseUrl: string, token: string, deviceId: string) =>
    apiJson<PairingCodeResponse>(baseUrl, `/v1/devices/${deviceId}/pairing-codes`, {
      method: 'POST',
      token,
      body: {},
    }),

  acceptPairingLink: (
    baseUrl: string,
    token: string,
    payload: { target_device_id: string; companion_device_id: string; pairing_code: string; explicit_approval: true },
  ) =>
    apiJson<{ link: TrustedDeviceLink }>(baseUrl, '/v1/device-links/accept', {
      method: 'POST',
      token,
      body: payload,
    }),

  listLinks: (baseUrl: string, token: string) =>
    apiJson<{ links: TrustedDeviceLink[] }>(baseUrl, '/v1/device-links', { token }),

  revokeLink: (baseUrl: string, token: string, linkId: string) =>
    apiJson<{ link: TrustedDeviceLink }>(baseUrl, `/v1/device-links/${linkId}`, {
      method: 'DELETE',
      token,
    }),

  sendFindCommand: (
    baseUrl: string,
    token: string,
    payload: {
      sender_device_id: string;
      target_device_id: string;
      requested_actions: Array<'ring' | 'vibrate' | 'torch'>;
      alarm_options?: AlarmOptions;
      expires_in_seconds: number;
    },
  ) =>
    apiJson<SendCommandResponse>(baseUrl, '/v1/find-commands', {
      method: 'POST',
      token,
      body: payload,
    }),

  stopFindCommand: (baseUrl: string, token: string, commandId: string) =>
    apiJson<{ command: FindCommand; message: string }>(baseUrl, `/v1/find-commands/${commandId}/stop`, {
      method: 'POST',
      token,
      body: {},
    }),

  listFindCommands: (baseUrl: string, token: string) =>
    apiJson<{ commands: FindCommand[] }>(baseUrl, '/v1/find-commands', { token }),

  listEvents: (baseUrl: string, token: string) =>
    apiJson<{ events: DeviceEvent[] }>(baseUrl, '/v1/events', { token }),

  getProfile: (baseUrl: string, token: string) =>
    apiJson<{ display_name: string; avatar_data_url: string | null }>(baseUrl, '/v1/profile', { token }),

  saveProfile: (
    baseUrl: string,
    token: string,
    payload: { display_name?: string; avatar_data_url?: string | null },
  ) =>
    apiJson<{ display_name: string; avatar_data_url: string | null }>(baseUrl, '/v1/profile', {
      method: 'PUT',
      token,
      body: payload,
    }),

  exportPrivacy: (baseUrl: string, token: string) =>
    apiJson<Record<string, unknown>>(baseUrl, '/v1/privacy/export', { token }),

  deleteAccount: (baseUrl: string, token: string) =>
    apiJson<{ deleted: boolean; message: string }>(baseUrl, '/v1/account', {
      method: 'DELETE',
      token,
    }),

  listZones: (baseUrl: string, token: string) =>
    apiJson<{ zones: CloudTrustedZone[] }>(baseUrl, '/v1/zones', { token }),

  createZone: (
    baseUrl: string,
    token: string,
    payload: {
      name: string;
      latitude: number;
      longitude: number;
      radius_meters: number;
      notify_on_enter?: boolean;
      notify_on_leave?: boolean;
    },
  ) =>
    apiJson<{ zone: CloudTrustedZone }>(baseUrl, '/v1/zones', {
      method: 'POST',
      token,
      body: payload,
    }),

  updateZone: (
    baseUrl: string,
    token: string,
    zoneId: string,
    patch: { name?: string; radius_meters?: number; notify_on_enter?: boolean; notify_on_leave?: boolean },
  ) =>
    apiJson<{ zone: CloudTrustedZone }>(baseUrl, `/v1/zones/${zoneId}`, {
      method: 'PATCH',
      token,
      body: patch,
    }),

  deleteZone: (baseUrl: string, token: string, zoneId: string) =>
    apiJson<{ deleted: boolean }>(baseUrl, `/v1/zones/${zoneId}`, {
      method: 'DELETE',
      token,
    }),

  listTrustedPeople: (baseUrl: string, token: string) =>
    apiJson<{ people: CloudTrustedPerson[] }>(baseUrl, '/v1/trusted-people', { token }),

  createTrustedPerson: (
    baseUrl: string,
    token: string,
    payload: {
      name: string;
      relationship: string;
      contact: string;
      can_ring?: boolean;
      can_view_last_known?: boolean;
      receive_lost_alerts?: boolean;
    },
  ) =>
    apiJson<{ person: CloudTrustedPerson }>(baseUrl, '/v1/trusted-people', {
      method: 'POST',
      token,
      body: payload,
    }),

  deleteTrustedPerson: (baseUrl: string, token: string, personId: string) =>
    apiJson<{ deleted: boolean }>(baseUrl, `/v1/trusted-people/${personId}`, {
      method: 'DELETE',
      token,
    }),

  listAutomations: (baseUrl: string, token: string) =>
    apiJson<{ rules: CloudAutomationRule[] }>(baseUrl, '/v1/automations', { token }),

  createAutomation: (
    baseUrl: string,
    token: string,
    payload: {
      name: string;
      when_trigger: 'battery_below_15' | 'double_clap_detected' | 'lost_mode_reconnected' | 'left_trusted_zone';
      then_action: 'save_gps_snapshot' | 'trigger_loud_alarm' | 'send_notification';
      enabled?: boolean;
    },
  ) =>
    apiJson<{ rule: CloudAutomationRule }>(baseUrl, '/v1/automations', {
      method: 'POST',
      token,
      body: payload,
    }),

  updateAutomation: (
    baseUrl: string,
    token: string,
    ruleId: string,
    patch: { enabled?: boolean; last_triggered_at?: string | null },
  ) =>
    apiJson<{ rule: CloudAutomationRule }>(baseUrl, `/v1/automations/${ruleId}`, {
      method: 'PATCH',
      token,
      body: patch,
    }),

  deleteAutomation: (baseUrl: string, token: string, ruleId: string) =>
    apiJson<{ deleted: boolean }>(baseUrl, `/v1/automations/${ruleId}`, {
      method: 'DELETE',
      token,
    }),

  // v8.0 Car & Travel Navigation (Server-proxied Google Maps Places New & Routes API)
  searchDestinationPlaces: (
    baseUrl: string,
    query: string,
    center?: { lat: number; lng: number } | null,
  ) =>
    apiJson<{ places?: PlaceSearchResult[] }>(baseUrl, '/api/places/search', {
      method: 'POST',
      body: { query, ...(center ? { center } : {}) },
    }),

  computeCarRoute: (
    baseUrl: string,
    origin: { lat: number; lng: number } | string,
    destination: { lat: number; lng: number } | string,
    travelMode: 'DRIVE' | 'WALK' | 'TWO_WHEELER' | 'TRANSIT' = 'DRIVE',
  ) =>
    apiJson<{ routes?: ComputedRouteResult[] }>(baseUrl, '/api/routes', {
      method: 'POST',
      body: { origin, destination, travelMode },
    }),

  // v8.0 Consent-Based Live Friend / Moving-Vehicle Tracker
  listLiveTrips: (baseUrl: string, token: string) =>
    apiJson<{ trips: LiveTripSessionDto[] }>(baseUrl, '/v1/live-trips', { token }),

  createLiveTrip: (
    baseUrl: string,
    token: string,
    payload: { friend_name: string; trip_label?: string; owner_name?: string; expires_in_minutes?: number },
  ) =>
    apiJson<{ trip: LiveTripSessionDto }>(baseUrl, '/v1/live-trips', {
      method: 'POST',
      token,
      body: payload,
    }),

  deleteLiveTrip: (baseUrl: string, token: string, tripId: string) =>
    apiJson<{ deleted: boolean }>(baseUrl, `/v1/live-trips/${tripId}`, {
      method: 'DELETE',
      token,
    }),

  getPublicLiveTrip: (baseUrl: string, shareToken: string) =>
    apiJson<{ trip: PublicLiveTripDto }>(baseUrl, `/v1/live-trips/public/${encodeURIComponent(shareToken)}`),

  pingPublicLiveTrip: (
    baseUrl: string,
    shareToken: string,
    payload: {
      consent_granted: true;
      latitude: number;
      longitude: number;
      accuracy_meters: number;
      speed_kmh: number | null;
      heading_deg: number | null;
      battery_percent: number | null;
      place_note?: string;
    },
  ) =>
    apiJson<{ ok: boolean; status: string; motion_state: string; updated_at: string; trail_count: number }>(
      baseUrl,
      `/v1/live-trips/public/${encodeURIComponent(shareToken)}/ping`,
      { method: 'POST', body: payload },
    ),

  stopPublicLiveTrip: (baseUrl: string, shareToken: string) =>
    apiJson<{ ok: boolean; status: string }>(
      baseUrl,
      `/v1/live-trips/public/${encodeURIComponent(shareToken)}/stop`,
      { method: 'POST' },
    ),
};

export interface PlaceSearchResult {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
}

export interface ComputedRouteResult {
  distanceMeters?: number;
  duration?: string;
  polyline?: { encodedPolyline?: string };
}

export interface LiveTripPointDto {
  lat: number;
  lng: number;
  accuracy_meters: number;
  speed_kmh: number | null;
  heading_deg: number | null;
  captured_at: string;
}

export interface LiveTripSessionDto {
  id: string;
  owner_user_id: string;
  owner_name: string;
  friend_name: string;
  trip_label: string;
  share_token: string;
  status: 'pending_consent' | 'sharing' | 'stopped' | 'expired';
  consent_granted_at: string | null;
  created_at: string;
  expires_at: string;
  updated_at: string;
  latest_lat: number | null;
  latest_lng: number | null;
  latest_accuracy_meters: number | null;
  latest_speed_kmh: number | null;
  latest_heading_deg: number | null;
  motion_state: string;
  battery_percent: number | null;
  place_note: string | null;
  trail: LiveTripPointDto[];
}

export interface PublicLiveTripDto {
  id: string;
  owner_name: string;
  friend_name: string;
  trip_label: string;
  status: 'pending_consent' | 'sharing' | 'stopped' | 'expired';
  expires_at: string;
  updated_at: string;
  motion_state: string;
  latest_lat: number | null;
  latest_lng: number | null;
  latest_speed_kmh: number | null;
  place_note: string | null;
}

export interface CloudTrustedZone {
  id: string;
  user_id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  notify_on_enter: boolean;
  notify_on_leave: boolean;
  created_at: string;
}

export interface CloudTrustedPerson {
  id: string;
  user_id: string;
  name: string;
  relationship: string;
  contact: string;
  can_ring: boolean;
  can_view_last_known: boolean;
  receive_lost_alerts: boolean;
  created_at: string;
}

export interface CloudAutomationRule {
  id: string;
  user_id: string;
  name: string;
  when_trigger: 'battery_below_15' | 'double_clap_detected' | 'lost_mode_reconnected' | 'left_trusted_zone';
  then_action: 'save_gps_snapshot' | 'trigger_loud_alarm' | 'send_notification';
  enabled: boolean;
  last_triggered_at: string | null;
  created_at: string;
}
