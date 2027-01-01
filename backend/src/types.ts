export type UserStatus = 'active' | 'suspended' | 'deleted';
export type Platform = 'android' | 'ios' | 'web';
export type TrustedLinkStatus = 'active' | 'revoked';
export type TriggerType = 'clap' | 'whistle' | 'snap' | 'custom';
export type Sensitivity = 'low' | 'medium' | 'high';
export type FindAction = 'ring' | 'vibrate' | 'torch';
export type FindCommandStatus = 'pending' | 'delivered' | 'acknowledged' | 'expired' | 'failed' | 'cancelled';
export type PermissionType =
  | 'microphone'
  | 'notifications'
  | 'battery_guidance'
  | 'torch'
  | 'remote_find'
  | 'location_sharing';
export type ConsentStatus = 'granted' | 'denied' | 'revoked' | 'not_requested';

export interface AlarmOptions {
  loud_alarm?: boolean;
  repeating?: boolean;
  alarm_sound?: string;
  flashlight_blink?: boolean;
  volume?: number;
  duration_seconds?: number;
  vibrate?: boolean;
}

export interface User {
  id: string;
  email_or_phone: string;
  password_hash: string;
  display_name?: string;
  avatar_data_url?: string | null;
  status: UserStatus;
  created_at: string;
}

export interface Device {
  id: string;
  user_id: string;
  device_name: string;
  device_model?: string;
  platform: Platform;
  os_version: string;
  push_token_ref: string | null;
  device_secret_hash: string;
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

export interface PublicDevice {
  id: string;
  tracker_code: string;
  user_id: string;
  device_name: string;
  device_model: string;
  platform: Platform;
  os_version: string;
  has_push_token: boolean;
  battery_percent: number | null;
  network_status: string | null;
  app_install_status: string;
  permissions_ready: boolean;
  location_sharing_enabled: boolean;
  last_known_location: string | null;
  lost_mode_enabled: boolean;
  recovery_message: string | null;
  owner_contact_phone: string | null;
  notify_on_reconnect: boolean;
  last_seen_at: string;
  created_at: string;
}

export interface TrustedDeviceLink {
  id: string;
  owner_user_id: string;
  device_id: string;
  linked_device_id: string;
  status: TrustedLinkStatus;
  created_at: string;
  revoked_at: string | null;
}

export interface PairingCodeRecord {
  id: string;
  target_device_id: string;
  owner_user_id: string;
  code_hash: string;
  expires_at: string;
  used_at: string | null;
  failed_attempts: number;
  locked_until: string | null;
  created_at: string;
}

export interface TriggerProfile {
  id: string;
  device_id: string;
  trigger_type: TriggerType;
  pattern_config: Record<string, unknown>;
  sensitivity: Sensitivity;
  enabled: boolean;
  updated_at: string;
}

export interface FindCommand {
  id: string;
  sender_device_id: string;
  target_device_id: string;
  requested_actions: FindAction[];
  alarm_options?: AlarmOptions;
  created_at: string;
  expires_at: string;
  status: FindCommandStatus;
  failure_reason: string | null;
  acknowledged_at: string | null;
}

export interface ConsentRecord {
  id: string;
  user_id: string;
  device_id: string;
  permission_type: PermissionType;
  status: ConsentStatus;
  updated_at: string;
}

export interface DeviceEvent {
  id: string;
  device_id: string;
  event_type: string;
  timestamp: string;
  metadata_minimal: Record<string, string | number | boolean | null>;
}

export interface TrustedZoneRecord {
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

export interface TrustedPersonRecord {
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

export type AutomationTriggerType =
  | 'battery_below_15'
  | 'double_clap_detected'
  | 'lost_mode_reconnected'
  | 'left_trusted_zone';

export type AutomationActionType = 'save_gps_snapshot' | 'trigger_loud_alarm' | 'send_notification';

export interface AutomationRuleRecord {
  id: string;
  user_id: string;
  name: string;
  when_trigger: AutomationTriggerType;
  then_action: AutomationActionType;
  enabled: boolean;
  last_triggered_at: string | null;
  created_at: string;
}

export function computeTrackerCode(deviceId: string): string {
  const clean = deviceId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const padded = (clean + '000000').slice(0, 6);
  return `UPT-${padded.slice(0, 4)}-${padded.slice(4, 6)}`;
}

export function toPublicDevice(d: Device): PublicDevice {
  return {
    id: d.id,
    tracker_code: computeTrackerCode(d.id),
    user_id: d.user_id,
    device_name: d.device_name,
    device_model: d.device_model ?? `${d.platform.toUpperCase()} Device`,
    platform: d.platform,
    os_version: d.os_version,
    has_push_token: Boolean(d.push_token_ref),
    battery_percent: d.battery_percent ?? null,
    network_status: d.network_status ?? (d.push_token_ref ? 'Online' : 'Offline'),
    app_install_status: d.app_install_status ?? (d.platform === 'web' ? 'Chrome App v9.0' : 'Installed v9.0'),
    permissions_ready: d.permissions_ready ?? Boolean(d.push_token_ref),
    location_sharing_enabled: d.location_sharing_enabled ?? false,
    last_known_location: d.location_sharing_enabled ? (d.last_known_location ?? null) : null,
    lost_mode_enabled: d.lost_mode_enabled ?? false,
    recovery_message: d.recovery_message ?? null,
    owner_contact_phone: d.owner_contact_phone ?? null,
    notify_on_reconnect: d.notify_on_reconnect ?? false,
    last_seen_at: d.last_seen_at,
    created_at: d.created_at,
  };
}
