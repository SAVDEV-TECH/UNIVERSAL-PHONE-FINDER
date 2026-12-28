export type UserStatus = 'active' | 'suspended' | 'deleted';
export type Platform = 'android' | 'ios' | 'web';
export type TrustedLinkStatus = 'active' | 'revoked';
export type TriggerType = 'clap' | 'whistle' | 'snap';
export type Sensitivity = 'low' | 'medium' | 'high';
export type FindAction = 'ring' | 'vibrate' | 'torch';
export type FindCommandStatus = 'pending' | 'delivered' | 'acknowledged' | 'expired' | 'failed';
export type PermissionType =
  | 'microphone'
  | 'notifications'
  | 'battery_guidance'
  | 'torch'
  | 'remote_find';
export type ConsentStatus = 'granted' | 'denied' | 'revoked' | 'not_requested';

export interface User {
  id: string;
  email_or_phone: string;
  password_hash: string;
  status: UserStatus;
  created_at: string;
}

export interface Device {
  id: string;
  user_id: string;
  device_name: string;
  platform: Platform;
  os_version: string;
  push_token_ref: string | null;
  device_secret_hash: string;
  last_seen_at: string;
  created_at: string;
}

export interface PublicDevice {
  id: string;
  user_id: string;
  device_name: string;
  platform: Platform;
  os_version: string;
  has_push_token: boolean;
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

export function toPublicDevice(d: Device): PublicDevice {
  return {
    id: d.id,
    user_id: d.user_id,
    device_name: d.device_name,
    platform: d.platform,
    os_version: d.os_version,
    has_push_token: Boolean(d.push_token_ref),
    last_seen_at: d.last_seen_at,
    created_at: d.created_at,
  };
}
