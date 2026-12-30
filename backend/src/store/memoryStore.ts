import crypto from 'node:crypto';
import type {
  ConsentRecord,
  ConsentStatus,
  Device,
  DeviceEvent,
  FindAction,
  FindCommand,
  FindCommandStatus,
  PairingCodeRecord,
  PermissionType,
  Sensitivity,
  TriggerProfile,
  TriggerType,
  TrustedDeviceLink,
  User,
} from '../types.js';
import type { CreateDeviceInput, Repository, UpdateDeviceInput } from './repository.js';

export class MemoryRepository implements Repository {
  private users = new Map<string, User>();
  private devices = new Map<string, Device>();
  private pairingCodes = new Map<string, PairingCodeRecord>();
  private trustedLinks = new Map<string, TrustedDeviceLink>();
  private triggerProfiles = new Map<string, TriggerProfile>();
  private findCommands = new Map<string, FindCommand>();
  private consentRecords = new Map<string, ConsentRecord>();
  private deviceEvents: DeviceEvent[] = [];

  async createUser(emailOrPhone: string, passwordHash: string, nowIso: string): Promise<User> {
    const normalized = emailOrPhone.trim().toLowerCase();
    for (const existing of this.users.values()) {
      if (existing.email_or_phone === normalized) {
        throw new Error('USER_ALREADY_EXISTS');
      }
    }
    const user: User = {
      id: crypto.randomUUID(),
      email_or_phone: normalized,
      password_hash: passwordHash,
      status: 'active',
      created_at: nowIso,
    };
    this.users.set(user.id, user);
    return { ...user };
  }

  async findUserByEmailOrPhone(emailOrPhone: string): Promise<User | null> {
    const normalized = emailOrPhone.trim().toLowerCase();
    for (const user of this.users.values()) {
      if (user.email_or_phone === normalized) return { ...user };
    }
    return null;
  }

  async findUserById(id: string): Promise<User | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async updateUserProfile(
    userId: string,
    patch: { displayName?: string; avatarDataUrl?: string | null },
  ): Promise<User | null> {
    const u = this.users.get(userId);
    if (!u) return null;
    const updated: User = {
      ...u,
      display_name: patch.displayName !== undefined ? patch.displayName : u.display_name,
      avatar_data_url: patch.avatarDataUrl !== undefined ? patch.avatarDataUrl : u.avatar_data_url,
    };
    this.users.set(userId, updated);
    return { ...updated };
  }

  async deleteUserAndData(userId: string): Promise<void> {
    const userDeviceIds = new Set<string>();
    for (const [id, d] of this.devices.entries()) {
      if (d.user_id === userId) {
        userDeviceIds.add(id);
        this.devices.delete(id);
      }
    }
    for (const [id, code] of this.pairingCodes.entries()) {
      if (code.owner_user_id === userId || userDeviceIds.has(code.target_device_id)) {
        this.pairingCodes.delete(id);
      }
    }
    for (const [id, link] of this.trustedLinks.entries()) {
      if (
        link.owner_user_id === userId ||
        userDeviceIds.has(link.device_id) ||
        userDeviceIds.has(link.linked_device_id)
      ) {
        this.trustedLinks.delete(id);
      }
    }
    for (const [id, prof] of this.triggerProfiles.entries()) {
      if (userDeviceIds.has(prof.device_id)) {
        this.triggerProfiles.delete(id);
      }
    }
    for (const [id, cmd] of this.findCommands.entries()) {
      if (userDeviceIds.has(cmd.sender_device_id) || userDeviceIds.has(cmd.target_device_id)) {
        this.findCommands.delete(id);
      }
    }
    for (const [id, consent] of this.consentRecords.entries()) {
      if (consent.user_id === userId || userDeviceIds.has(consent.device_id)) {
        this.consentRecords.delete(id);
      }
    }
    this.deviceEvents = this.deviceEvents.filter((e) => !userDeviceIds.has(e.device_id));
    this.users.delete(userId);
  }

  async createDevice(input: CreateDeviceInput): Promise<Device> {
    const device: Device = {
      id: crypto.randomUUID(),
      user_id: input.userId,
      device_name: input.deviceName,
      device_model: input.deviceModel ?? `${input.platform.toUpperCase()} Device`,
      platform: input.platform,
      os_version: input.osVersion,
      push_token_ref: input.pushTokenRef,
      device_secret_hash: input.deviceSecretHash,
      battery_percent: input.batteryPercent ?? null,
      network_status: input.networkStatus ?? (input.pushTokenRef ? 'Wi-Fi' : 'Offline'),
      app_install_status: input.appInstallStatus ?? (input.platform === 'web' ? 'Chrome App v6.1' : 'Installed v6.1'),
      permissions_ready: input.permissionsReady ?? Boolean(input.pushTokenRef),
      location_sharing_enabled: false,
      last_known_location: null,
      lost_mode_enabled: false,
      recovery_message: null,
      owner_contact_phone: null,
      notify_on_reconnect: false,
      last_seen_at: input.nowIso,
      created_at: input.nowIso,
    };
    this.devices.set(device.id, device);
    return { ...device };
  }

  async listDevicesByUser(userId: string): Promise<Device[]> {
    return [...this.devices.values()]
      .filter((d) => d.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((d) => ({ ...d }));
  }

  async findDeviceById(id: string): Promise<Device | null> {
    const d = this.devices.get(id);
    return d ? { ...d } : null;
  }

  async updateDevice(id: string, patch: UpdateDeviceInput): Promise<Device | null> {
    const existing = this.devices.get(id);
    if (!existing) return null;
    const updated: Device = {
      ...existing,
      device_name: patch.deviceName ?? existing.device_name,
      device_model: patch.deviceModel ?? existing.device_model,
      os_version: patch.osVersion ?? existing.os_version,
      push_token_ref: patch.pushTokenRef !== undefined ? patch.pushTokenRef : existing.push_token_ref,
      battery_percent: patch.batteryPercent !== undefined ? patch.batteryPercent : existing.battery_percent,
      network_status: patch.networkStatus !== undefined ? patch.networkStatus : existing.network_status,
      app_install_status: patch.appInstallStatus ?? existing.app_install_status,
      permissions_ready: patch.permissionsReady !== undefined ? patch.permissionsReady : existing.permissions_ready,
      location_sharing_enabled:
        patch.locationSharingEnabled !== undefined ? patch.locationSharingEnabled : existing.location_sharing_enabled,
      last_known_location:
        patch.lastKnownLocation !== undefined ? patch.lastKnownLocation : existing.last_known_location,
      lost_mode_enabled: patch.lostModeEnabled !== undefined ? patch.lostModeEnabled : existing.lost_mode_enabled,
      recovery_message: patch.recoveryMessage !== undefined ? patch.recoveryMessage : existing.recovery_message,
      owner_contact_phone:
        patch.ownerContactPhone !== undefined ? patch.ownerContactPhone : existing.owner_contact_phone,
      notify_on_reconnect:
        patch.notifyOnReconnect !== undefined ? patch.notifyOnReconnect : existing.notify_on_reconnect,
      last_seen_at: patch.lastSeenAt ?? existing.last_seen_at,
    };
    this.devices.set(id, updated);
    return { ...updated };
  }

  async createPairingCode(input: {
    targetDeviceId: string;
    ownerUserId: string;
    codeHash: string;
    expiresAt: string;
    nowIso: string;
  }): Promise<PairingCodeRecord> {
    // Supersede any earlier unused pairing codes for the same target device
    for (const existing of this.pairingCodes.values()) {
      if (existing.target_device_id === input.targetDeviceId && existing.used_at === null) {
        existing.used_at = input.nowIso;
      }
    }
    const rec: PairingCodeRecord = {
      id: crypto.randomUUID(),
      target_device_id: input.targetDeviceId,
      owner_user_id: input.ownerUserId,
      code_hash: input.codeHash,
      expires_at: input.expiresAt,
      used_at: null,
      failed_attempts: 0,
      locked_until: null,
      created_at: input.nowIso,
    };
    this.pairingCodes.set(rec.id, rec);
    return { ...rec };
  }

  async findLatestActivePairingCodeForTarget(targetDeviceId: string): Promise<PairingCodeRecord | null> {
    const candidates = [...this.pairingCodes.values()]
      .filter((c) => c.target_device_id === targetDeviceId && c.used_at === null)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return candidates[0] ? { ...candidates[0] } : null;
  }

  async findPairingCodeById(id: string): Promise<PairingCodeRecord | null> {
    const rec = this.pairingCodes.get(id);
    return rec ? { ...rec } : null;
  }

  async recordPairingCodeFailure(id: string, failedAttempts: number, lockedUntil: string | null): Promise<void> {
    const rec = this.pairingCodes.get(id);
    if (!rec) return;
    rec.failed_attempts = failedAttempts;
    rec.locked_until = lockedUntil;
  }

  async markPairingCodeUsed(id: string, usedAt: string): Promise<void> {
    const rec = this.pairingCodes.get(id);
    if (!rec) return;
    rec.used_at = usedAt;
  }

  async createTrustedLink(input: {
    ownerUserId: string;
    deviceId: string;
    linkedDeviceId: string;
    nowIso: string;
  }): Promise<TrustedDeviceLink> {
    const link: TrustedDeviceLink = {
      id: crypto.randomUUID(),
      owner_user_id: input.ownerUserId,
      device_id: input.deviceId,
      linked_device_id: input.linkedDeviceId,
      status: 'active',
      created_at: input.nowIso,
      revoked_at: null,
    };
    this.trustedLinks.set(link.id, link);
    return { ...link };
  }

  async findTrustedLinkById(id: string): Promise<TrustedDeviceLink | null> {
    const l = this.trustedLinks.get(id);
    return l ? { ...l } : null;
  }

  async findActiveTrustedLink(senderDeviceId: string, targetDeviceId: string): Promise<TrustedDeviceLink | null> {
    for (const l of this.trustedLinks.values()) {
      if (l.status !== 'active') continue;
      const forward = l.device_id === targetDeviceId && l.linked_device_id === senderDeviceId;
      const reverse = l.device_id === senderDeviceId && l.linked_device_id === targetDeviceId;
      if (forward || reverse) return { ...l };
    }
    return null;
  }

  async listTrustedLinksByOwner(ownerUserId: string): Promise<TrustedDeviceLink[]> {
    return [...this.trustedLinks.values()]
      .filter((l) => l.owner_user_id === ownerUserId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((l) => ({ ...l }));
  }

  async revokeTrustedLink(id: string, revokedAt: string): Promise<TrustedDeviceLink | null> {
    const l = this.trustedLinks.get(id);
    if (!l) return null;
    l.status = 'revoked';
    l.revoked_at = revokedAt;
    return { ...l };
  }

  async upsertTriggerProfile(input: {
    deviceId: string;
    triggerType: TriggerType;
    patternConfig: Record<string, unknown>;
    sensitivity: Sensitivity;
    enabled: boolean;
    nowIso: string;
  }): Promise<TriggerProfile> {
    for (const existing of this.triggerProfiles.values()) {
      if (existing.device_id === input.deviceId && existing.trigger_type === input.triggerType) {
        const updated: TriggerProfile = {
          ...existing,
          pattern_config: input.patternConfig,
          sensitivity: input.sensitivity,
          enabled: input.enabled,
          updated_at: input.nowIso,
        };
        this.triggerProfiles.set(existing.id, updated);
        return { ...updated };
      }
    }
    const created: TriggerProfile = {
      id: crypto.randomUUID(),
      device_id: input.deviceId,
      trigger_type: input.triggerType,
      pattern_config: input.patternConfig,
      sensitivity: input.sensitivity,
      enabled: input.enabled,
      updated_at: input.nowIso,
    };
    this.triggerProfiles.set(created.id, created);
    return { ...created };
  }

  async listTriggerProfilesByDevice(deviceId: string): Promise<TriggerProfile[]> {
    return [...this.triggerProfiles.values()]
      .filter((p) => p.device_id === deviceId)
      .map((p) => ({ ...p }));
  }

  async createFindCommand(input: {
    senderDeviceId: string;
    targetDeviceId: string;
    requestedActions: FindAction[];
    alarmOptions?: import('../types.js').AlarmOptions;
    createdAt: string;
    expiresAt: string;
  }): Promise<FindCommand> {
    const cmd: FindCommand = {
      id: crypto.randomUUID(),
      sender_device_id: input.senderDeviceId,
      target_device_id: input.targetDeviceId,
      requested_actions: [...input.requestedActions],
      alarm_options: input.alarmOptions ? { ...input.alarmOptions } : undefined,
      created_at: input.createdAt,
      expires_at: input.expiresAt,
      status: 'pending',
      failure_reason: null,
      acknowledged_at: null,
    };
    this.findCommands.set(cmd.id, cmd);
    return { ...cmd };
  }

  async findCommandById(id: string): Promise<FindCommand | null> {
    const c = this.findCommands.get(id);
    return c ? { ...c, requested_actions: [...c.requested_actions] } : null;
  }

  async updateFindCommandStatus(
    id: string,
    status: FindCommandStatus,
    extra?: { failureReason?: string | null; acknowledgedAt?: string | null },
  ): Promise<FindCommand | null> {
    const c = this.findCommands.get(id);
    if (!c) return null;
    c.status = status;
    if (extra?.failureReason !== undefined) c.failure_reason = extra.failureReason;
    if (extra?.acknowledgedAt !== undefined) c.acknowledged_at = extra.acknowledgedAt;
    return { ...c, requested_actions: [...c.requested_actions] };
  }

  async listFindCommandsForDevices(deviceIds: string[], limit = 50): Promise<FindCommand[]> {
    const idSet = new Set(deviceIds);
    return [...this.findCommands.values()]
      .filter((c) => idSet.has(c.sender_device_id) || idSet.has(c.target_device_id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit)
      .map((c) => ({ ...c, requested_actions: [...c.requested_actions] }));
  }

  async upsertConsentRecord(input: {
    userId: string;
    deviceId: string;
    permissionType: PermissionType;
    status: ConsentStatus;
    nowIso: string;
  }): Promise<ConsentRecord> {
    for (const existing of this.consentRecords.values()) {
      if (
        existing.user_id === input.userId &&
        existing.device_id === input.deviceId &&
        existing.permission_type === input.permissionType
      ) {
        const updated: ConsentRecord = {
          ...existing,
          status: input.status,
          updated_at: input.nowIso,
        };
        this.consentRecords.set(existing.id, updated);
        return { ...updated };
      }
    }
    const rec: ConsentRecord = {
      id: crypto.randomUUID(),
      user_id: input.userId,
      device_id: input.deviceId,
      permission_type: input.permissionType,
      status: input.status,
      updated_at: input.nowIso,
    };
    this.consentRecords.set(rec.id, rec);
    return { ...rec };
  }

  async listConsentRecordsByUser(userId: string): Promise<ConsentRecord[]> {
    return [...this.consentRecords.values()]
      .filter((c) => c.user_id === userId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((c) => ({ ...c }));
  }

  async appendDeviceEvent(input: {
    deviceId: string;
    eventType: string;
    timestamp: string;
    metadataMinimal: Record<string, string | number | boolean | null>;
  }): Promise<DeviceEvent> {
    const ev: DeviceEvent = {
      id: crypto.randomUUID(),
      device_id: input.deviceId,
      event_type: input.eventType,
      timestamp: input.timestamp,
      metadata_minimal: { ...input.metadataMinimal },
    };
    this.deviceEvents.push(ev);
    return { ...ev };
  }

  async listDeviceEventsForDevices(deviceIds: string[], limit = 100): Promise<DeviceEvent[]> {
    const idSet = new Set(deviceIds);
    return this.deviceEvents
      .filter((e) => idSet.has(e.device_id))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, limit)
      .map((e) => ({ ...e, metadata_minimal: { ...e.metadata_minimal } }));
  }

  private trustedZones = new Map<string, import('../types.js').TrustedZoneRecord>();

  async createTrustedZone(input: {
    userId: string;
    name: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    notifyOnEnter: boolean;
    notifyOnLeave: boolean;
    nowIso: string;
  }): Promise<import('../types.js').TrustedZoneRecord> {
    const zone: import('../types.js').TrustedZoneRecord = {
      id: crypto.randomUUID(),
      user_id: input.userId,
      name: input.name,
      latitude: input.latitude,
      longitude: input.longitude,
      radius_meters: input.radiusMeters,
      notify_on_enter: input.notifyOnEnter,
      notify_on_leave: input.notifyOnLeave,
      created_at: input.nowIso,
    };
    this.trustedZones.set(zone.id, zone);
    return { ...zone };
  }

  async listTrustedZonesByUser(userId: string): Promise<import('../types.js').TrustedZoneRecord[]> {
    return [...this.trustedZones.values()]
      .filter((z) => z.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((z) => ({ ...z }));
  }

  async updateTrustedZone(
    id: string,
    userId: string,
    patch: { name?: string; radiusMeters?: number; notifyOnEnter?: boolean; notifyOnLeave?: boolean },
  ): Promise<import('../types.js').TrustedZoneRecord | null> {
    const existing = this.trustedZones.get(id);
    if (!existing || existing.user_id !== userId) return null;
    const updated = {
      ...existing,
      name: patch.name ?? existing.name,
      radius_meters: patch.radiusMeters ?? existing.radius_meters,
      notify_on_enter: patch.notifyOnEnter ?? existing.notify_on_enter,
      notify_on_leave: patch.notifyOnLeave ?? existing.notify_on_leave,
    };
    this.trustedZones.set(id, updated);
    return { ...updated };
  }

  async deleteTrustedZone(id: string, userId: string): Promise<boolean> {
    const existing = this.trustedZones.get(id);
    if (!existing || existing.user_id !== userId) return false;
    return this.trustedZones.delete(id);
  }

  private trustedPeople = new Map<string, import('../types.js').TrustedPersonRecord>();
  private automationRules = new Map<string, import('../types.js').AutomationRuleRecord>();

  async createTrustedPerson(input: {
    userId: string;
    name: string;
    relationship: string;
    contact: string;
    canRing: boolean;
    canViewLastKnown: boolean;
    receiveLostAlerts: boolean;
    nowIso: string;
  }): Promise<import('../types.js').TrustedPersonRecord> {
    const person: import('../types.js').TrustedPersonRecord = {
      id: crypto.randomUUID(),
      user_id: input.userId,
      name: input.name,
      relationship: input.relationship,
      contact: input.contact,
      can_ring: input.canRing,
      can_view_last_known: input.canViewLastKnown,
      receive_lost_alerts: input.receiveLostAlerts,
      created_at: input.nowIso,
    };
    this.trustedPeople.set(person.id, person);
    return { ...person };
  }

  async listTrustedPeopleByUser(userId: string): Promise<import('../types.js').TrustedPersonRecord[]> {
    return [...this.trustedPeople.values()]
      .filter((p) => p.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((p) => ({ ...p }));
  }

  async updateTrustedPerson(
    id: string,
    userId: string,
    patch: { canRing?: boolean; canViewLastKnown?: boolean; receiveLostAlerts?: boolean },
  ): Promise<import('../types.js').TrustedPersonRecord | null> {
    const p = this.trustedPeople.get(id);
    if (!p || p.user_id !== userId) return null;
    const updated = {
      ...p,
      can_ring: patch.canRing ?? p.can_ring,
      can_view_last_known: patch.canViewLastKnown ?? p.can_view_last_known,
      receive_lost_alerts: patch.receiveLostAlerts ?? p.receive_lost_alerts,
    };
    this.trustedPeople.set(id, updated);
    return { ...updated };
  }

  async deleteTrustedPerson(id: string, userId: string): Promise<boolean> {
    const p = this.trustedPeople.get(id);
    if (!p || p.user_id !== userId) return false;
    return this.trustedPeople.delete(id);
  }

  async createAutomationRule(input: {
    userId: string;
    name: string;
    whenTrigger: import('../types.js').AutomationTriggerType;
    thenAction: import('../types.js').AutomationActionType;
    enabled: boolean;
    nowIso: string;
  }): Promise<import('../types.js').AutomationRuleRecord> {
    const rule: import('../types.js').AutomationRuleRecord = {
      id: crypto.randomUUID(),
      user_id: input.userId,
      name: input.name,
      when_trigger: input.whenTrigger,
      then_action: input.thenAction,
      enabled: input.enabled,
      last_triggered_at: null,
      created_at: input.nowIso,
    };
    this.automationRules.set(rule.id, rule);
    return { ...rule };
  }

  async listAutomationRulesByUser(userId: string): Promise<import('../types.js').AutomationRuleRecord[]> {
    return [...this.automationRules.values()]
      .filter((r) => r.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => ({ ...r }));
  }

  async updateAutomationRule(
    id: string,
    userId: string,
    patch: { enabled?: boolean; lastTriggeredAt?: string | null },
  ): Promise<import('../types.js').AutomationRuleRecord | null> {
    const r = this.automationRules.get(id);
    if (!r || r.user_id !== userId) return null;
    const updated = {
      ...r,
      enabled: patch.enabled ?? r.enabled,
      last_triggered_at: patch.lastTriggeredAt !== undefined ? patch.lastTriggeredAt : r.last_triggered_at,
    };
    this.automationRules.set(id, updated);
    return { ...updated };
  }

  async deleteAutomationRule(id: string, userId: string): Promise<boolean> {
    const r = this.automationRules.get(id);
    if (!r || r.user_id !== userId) return false;
    return this.automationRules.delete(id);
  }
}
