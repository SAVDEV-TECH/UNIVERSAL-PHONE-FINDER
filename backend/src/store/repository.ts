import type {
  AlarmOptions,
  ConsentRecord,
  ConsentStatus,
  Device,
  DeviceEvent,
  FindAction,
  FindCommand,
  FindCommandStatus,
  PairingCodeRecord,
  PermissionType,
  Platform,
  Sensitivity,
  TriggerProfile,
  TriggerType,
  TrustedDeviceLink,
  User,
} from '../types.js';

export interface CreateDeviceInput {
  userId: string;
  deviceName: string;
  deviceModel?: string;
  platform: Platform;
  osVersion: string;
  pushTokenRef: string | null;
  deviceSecretHash: string;
  batteryPercent?: number | null;
  networkStatus?: string | null;
  appInstallStatus?: string;
  permissionsReady?: boolean;
  nowIso: string;
}

export interface UpdateDeviceInput {
  deviceName?: string;
  deviceModel?: string;
  osVersion?: string;
  pushTokenRef?: string | null;
  batteryPercent?: number | null;
  networkStatus?: string | null;
  appInstallStatus?: string;
  permissionsReady?: boolean;
  locationSharingEnabled?: boolean;
  lastKnownLocation?: string | null;
  lostModeEnabled?: boolean;
  recoveryMessage?: string | null;
  ownerContactPhone?: string | null;
  notifyOnReconnect?: boolean;
  lastSeenAt?: string;
}

export interface Repository {
  // Users
  createUser(emailOrPhone: string, passwordHash: string, nowIso: string): Promise<User>;
  findUserByEmailOrPhone(emailOrPhone: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  updateUserProfile(
    userId: string,
    patch: { displayName?: string; avatarDataUrl?: string | null },
  ): Promise<User | null>;
  deleteUserAndData(userId: string): Promise<void>;

  // Devices
  createDevice(input: CreateDeviceInput): Promise<Device>;
  listDevicesByUser(userId: string): Promise<Device[]>;
  findDeviceById(id: string): Promise<Device | null>;
  updateDevice(id: string, patch: UpdateDeviceInput): Promise<Device | null>;

  // Pairing codes
  createPairingCode(input: {
    targetDeviceId: string;
    ownerUserId: string;
    codeHash: string;
    expiresAt: string;
    nowIso: string;
  }): Promise<PairingCodeRecord>;
  findLatestActivePairingCodeForTarget(targetDeviceId: string): Promise<PairingCodeRecord | null>;
  findPairingCodeById(id: string): Promise<PairingCodeRecord | null>;
  recordPairingCodeFailure(id: string, failedAttempts: number, lockedUntil: string | null): Promise<void>;
  markPairingCodeUsed(id: string, usedAt: string): Promise<void>;

  // TrustedDeviceLink
  createTrustedLink(input: {
    ownerUserId: string;
    deviceId: string;
    linkedDeviceId: string;
    nowIso: string;
  }): Promise<TrustedDeviceLink>;
  findTrustedLinkById(id: string): Promise<TrustedDeviceLink | null>;
  findActiveTrustedLink(senderDeviceId: string, targetDeviceId: string): Promise<TrustedDeviceLink | null>;
  listTrustedLinksByOwner(ownerUserId: string): Promise<TrustedDeviceLink[]>;
  revokeTrustedLink(id: string, revokedAt: string): Promise<TrustedDeviceLink | null>;

  // TriggerProfile
  upsertTriggerProfile(input: {
    deviceId: string;
    triggerType: TriggerType;
    patternConfig: Record<string, unknown>;
    sensitivity: Sensitivity;
    enabled: boolean;
    nowIso: string;
  }): Promise<TriggerProfile>;
  listTriggerProfilesByDevice(deviceId: string): Promise<TriggerProfile[]>;

  // FindCommand
  createFindCommand(input: {
    senderDeviceId: string;
    targetDeviceId: string;
    requestedActions: FindAction[];
    alarmOptions?: AlarmOptions;
    createdAt: string;
    expiresAt: string;
  }): Promise<FindCommand>;
  findCommandById(id: string): Promise<FindCommand | null>;
  updateFindCommandStatus(
    id: string,
    status: FindCommandStatus,
    extra?: { failureReason?: string | null; acknowledgedAt?: string | null },
  ): Promise<FindCommand | null>;
  listFindCommandsForDevices(deviceIds: string[], limit?: number): Promise<FindCommand[]>;

  // ConsentRecord
  upsertConsentRecord(input: {
    userId: string;
    deviceId: string;
    permissionType: PermissionType;
    status: ConsentStatus;
    nowIso: string;
  }): Promise<ConsentRecord>;
  listConsentRecordsByUser(userId: string): Promise<ConsentRecord[]>;

  // DeviceEvent (privacy-safe diagnostics only; no audio)
  appendDeviceEvent(input: {
    deviceId: string;
    eventType: string;
    timestamp: string;
    metadataMinimal: Record<string, string | number | boolean | null>;
  }): Promise<DeviceEvent>;
  listDeviceEventsForDevices(deviceIds: string[], limit?: number): Promise<DeviceEvent[]>;

  // TrustedZone (cloud-synced opt-in geofence zones)
  createTrustedZone(input: {
    userId: string;
    name: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    notifyOnEnter: boolean;
    notifyOnLeave: boolean;
    nowIso: string;
  }): Promise<import('../types.js').TrustedZoneRecord>;
  listTrustedZonesByUser(userId: string): Promise<import('../types.js').TrustedZoneRecord[]>;
  updateTrustedZone(
    id: string,
    userId: string,
    patch: { name?: string; radiusMeters?: number; notifyOnEnter?: boolean; notifyOnLeave?: boolean },
  ): Promise<import('../types.js').TrustedZoneRecord | null>;
  deleteTrustedZone(id: string, userId: string): Promise<boolean>;

  // TrustedPerson (cloud-synced family & emergency contacts)
  createTrustedPerson(input: {
    userId: string;
    name: string;
    relationship: string;
    contact: string;
    canRing: boolean;
    canViewLastKnown: boolean;
    receiveLostAlerts: boolean;
    nowIso: string;
  }): Promise<import('../types.js').TrustedPersonRecord>;
  listTrustedPeopleByUser(userId: string): Promise<import('../types.js').TrustedPersonRecord[]>;
  updateTrustedPerson(
    id: string,
    userId: string,
    patch: { canRing?: boolean; canViewLastKnown?: boolean; receiveLostAlerts?: boolean },
  ): Promise<import('../types.js').TrustedPersonRecord | null>;
  deleteTrustedPerson(id: string, userId: string): Promise<boolean>;

  // AutomationRule (cloud-synced When/Then smart rules)
  createAutomationRule(input: {
    userId: string;
    name: string;
    whenTrigger: import('../types.js').AutomationTriggerType;
    thenAction: import('../types.js').AutomationActionType;
    enabled: boolean;
    nowIso: string;
  }): Promise<import('../types.js').AutomationRuleRecord>;
  listAutomationRulesByUser(userId: string): Promise<import('../types.js').AutomationRuleRecord[]>;
  updateAutomationRule(
    id: string,
    userId: string,
    patch: { enabled?: boolean; lastTriggeredAt?: string | null },
  ): Promise<import('../types.js').AutomationRuleRecord | null>;
  deleteAutomationRule(id: string, userId: string): Promise<boolean>;
}
