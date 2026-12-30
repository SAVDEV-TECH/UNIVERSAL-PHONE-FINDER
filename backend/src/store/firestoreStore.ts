import crypto from 'node:crypto';
import { Firestore } from '@google-cloud/firestore';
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
  Sensitivity,
  TriggerProfile,
  TriggerType,
  TrustedDeviceLink,
  User,
} from '../types.js';
import type { CreateDeviceInput, Repository, UpdateDeviceInput } from './repository.js';

export class FirestoreRepository implements Repository {
  private readonly db: Firestore;

  constructor(databaseId: string, projectId?: string) {
    this.db = new Firestore({
      projectId: projectId || process.env.GOOGLE_CLOUD_PROJECT || undefined,
      databaseId,
      ignoreUndefinedProperties: true,
    });
  }

  private col(name: string) {
    return this.db.collection(name);
  }

  async createUser(emailOrPhone: string, passwordHash: string, nowIso: string): Promise<User> {
    const normalized = emailOrPhone.trim().toLowerCase();
    const existing = await this.col('users').where('email_or_phone', '==', normalized).limit(1).get();
    if (!existing.empty) {
      throw new Error('USER_ALREADY_EXISTS');
    }
    const user: User = {
      id: crypto.randomUUID(),
      email_or_phone: normalized,
      password_hash: passwordHash,
      status: 'active',
      created_at: nowIso,
    };
    await this.col('users').doc(user.id).set(user);
    return { ...user };
  }

  async findUserByEmailOrPhone(emailOrPhone: string): Promise<User | null> {
    const normalized = emailOrPhone.trim().toLowerCase();
    const snap = await this.col('users').where('email_or_phone', '==', normalized).limit(1).get();
    if (snap.empty) return null;
    return { ...(snap.docs[0].data() as User) };
  }

  async findUserById(id: string): Promise<User | null> {
    const doc = await this.col('users').doc(id).get();
    if (!doc.exists) return null;
    return { ...(doc.data() as User) };
  }

  async updateUserProfile(
    userId: string,
    patch: { displayName?: string; avatarDataUrl?: string | null },
  ): Promise<User | null> {
    const ref = this.col('users').doc(userId);
    const doc = await ref.get();
    if (!doc.exists) return null;
    const u = doc.data() as User;
    const updated: User = {
      ...u,
      display_name: patch.displayName !== undefined ? patch.displayName : u.display_name,
      avatar_data_url: patch.avatarDataUrl !== undefined ? patch.avatarDataUrl : u.avatar_data_url,
    };
    await ref.set(updated);
    return { ...updated };
  }

  async deleteUserAndData(userId: string): Promise<void> {
    const devicesSnap = await this.col('devices').where('user_id', '==', userId).get();
    const deviceIds = devicesSnap.docs.map((d) => d.id);

    const refsToDelete: FirebaseFirestore.DocumentReference[] = [
      this.col('users').doc(userId),
      ...devicesSnap.docs.map((d) => d.ref),
    ];

    const [codesByOwner, linksByOwner, consentsByOwner, zonesByOwner, peopleByOwner, rulesByOwner] = await Promise.all([
      this.col('pairing_codes').where('owner_user_id', '==', userId).get(),
      this.col('trusted_links').where('owner_user_id', '==', userId).get(),
      this.col('consent_records').where('user_id', '==', userId).get(),
      this.col('trusted_zones').where('user_id', '==', userId).get(),
      this.col('trusted_people').where('user_id', '==', userId).get(),
      this.col('automation_rules').where('user_id', '==', userId).get(),
    ]);
    refsToDelete.push(
      ...codesByOwner.docs.map((d) => d.ref),
      ...linksByOwner.docs.map((d) => d.ref),
      ...consentsByOwner.docs.map((d) => d.ref),
      ...zonesByOwner.docs.map((d) => d.ref),
      ...peopleByOwner.docs.map((d) => d.ref),
      ...rulesByOwner.docs.map((d) => d.ref),
    );

    for (const devId of deviceIds) {
      const [profs, sentCmds, targetCmds, events] = await Promise.all([
        this.col('trigger_profiles').where('device_id', '==', devId).get(),
        this.col('find_commands').where('sender_device_id', '==', devId).get(),
        this.col('find_commands').where('target_device_id', '==', devId).get(),
        this.col('device_events').where('device_id', '==', devId).get(),
      ]);
      refsToDelete.push(
        ...profs.docs.map((d) => d.ref),
        ...sentCmds.docs.map((d) => d.ref),
        ...targetCmds.docs.map((d) => d.ref),
        ...events.docs.map((d) => d.ref),
      );
    }

    // Deduplicate and delete in batches of 400
    const seen = new Set<string>();
    const uniqueRefs = refsToDelete.filter((r) => {
      if (seen.has(r.path)) return false;
      seen.add(r.path);
      return true;
    });
    for (let i = 0; i < uniqueRefs.length; i += 400) {
      const batch = this.db.batch();
      for (const ref of uniqueRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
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
      network_status: input.networkStatus ?? (input.pushTokenRef ? 'Online' : 'Offline'),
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
    await this.col('devices').doc(device.id).set(device);
    return { ...device };
  }

  async listDevicesByUser(userId: string): Promise<Device[]> {
    const snap = await this.col('devices').where('user_id', '==', userId).get();
    return snap.docs
      .map((d) => d.data() as Device)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async findDeviceById(id: string): Promise<Device | null> {
    const doc = await this.col('devices').doc(id).get();
    if (!doc.exists) return null;
    return { ...(doc.data() as Device) };
  }

  async updateDevice(id: string, patch: UpdateDeviceInput): Promise<Device | null> {
    const ref = this.col('devices').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return null;
    const existing = doc.data() as Device;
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
    await ref.set(updated);
    return { ...updated };
  }

  async createPairingCode(input: {
    targetDeviceId: string;
    ownerUserId: string;
    codeHash: string;
    expiresAt: string;
    nowIso: string;
  }): Promise<PairingCodeRecord> {
    const existingSnap = await this.col('pairing_codes')
      .where('target_device_id', '==', input.targetDeviceId)
      .get();
    const batch = this.db.batch();
    for (const doc of existingSnap.docs) {
      const data = doc.data() as PairingCodeRecord;
      if (data.used_at === null) {
        batch.update(doc.ref, { used_at: input.nowIso });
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
    batch.set(this.col('pairing_codes').doc(rec.id), rec);
    await batch.commit();
    return { ...rec };
  }

  async findLatestActivePairingCodeForTarget(targetDeviceId: string): Promise<PairingCodeRecord | null> {
    const snap = await this.col('pairing_codes').where('target_device_id', '==', targetDeviceId).get();
    const active = snap.docs
      .map((d) => d.data() as PairingCodeRecord)
      .filter((c) => c.used_at === null)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return active[0] ? { ...active[0] } : null;
  }

  async findPairingCodeById(id: string): Promise<PairingCodeRecord | null> {
    const doc = await this.col('pairing_codes').doc(id).get();
    if (!doc.exists) return null;
    return { ...(doc.data() as PairingCodeRecord) };
  }

  async recordPairingCodeFailure(id: string, failedAttempts: number, lockedUntil: string | null): Promise<void> {
    await this.col('pairing_codes').doc(id).update({
      failed_attempts: failedAttempts,
      locked_until: lockedUntil,
    });
  }

  async markPairingCodeUsed(id: string, usedAt: string): Promise<void> {
    await this.col('pairing_codes').doc(id).update({ used_at: usedAt });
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
    await this.col('trusted_links').doc(link.id).set(link);
    return { ...link };
  }

  async findTrustedLinkById(id: string): Promise<TrustedDeviceLink | null> {
    const doc = await this.col('trusted_links').doc(id).get();
    if (!doc.exists) return null;
    return { ...(doc.data() as TrustedDeviceLink) };
  }

  async findActiveTrustedLink(senderDeviceId: string, targetDeviceId: string): Promise<TrustedDeviceLink | null> {
    const [forwardSnap, reverseSnap] = await Promise.all([
      this.col('trusted_links').where('device_id', '==', targetDeviceId).get(),
      this.col('trusted_links').where('device_id', '==', senderDeviceId).get(),
    ]);
    for (const doc of forwardSnap.docs) {
      const l = doc.data() as TrustedDeviceLink;
      if (l.status === 'active' && l.linked_device_id === senderDeviceId) return { ...l };
    }
    for (const doc of reverseSnap.docs) {
      const l = doc.data() as TrustedDeviceLink;
      if (l.status === 'active' && l.linked_device_id === targetDeviceId) return { ...l };
    }
    return null;
  }

  async listTrustedLinksByOwner(ownerUserId: string): Promise<TrustedDeviceLink[]> {
    const snap = await this.col('trusted_links').where('owner_user_id', '==', ownerUserId).get();
    return snap.docs
      .map((d) => d.data() as TrustedDeviceLink)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async revokeTrustedLink(id: string, revokedAt: string): Promise<TrustedDeviceLink | null> {
    const ref = this.col('trusted_links').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return null;
    const updated: TrustedDeviceLink = {
      ...(doc.data() as TrustedDeviceLink),
      status: 'revoked',
      revoked_at: revokedAt,
    };
    await ref.set(updated);
    return { ...updated };
  }

  async upsertTriggerProfile(input: {
    deviceId: string;
    triggerType: TriggerType;
    patternConfig: Record<string, unknown>;
    sensitivity: Sensitivity;
    enabled: boolean;
    nowIso: string;
  }): Promise<TriggerProfile> {
    const snap = await this.col('trigger_profiles').where('device_id', '==', input.deviceId).get();
    const existing = snap.docs.map((d) => d.data() as TriggerProfile).find((p) => p.trigger_type === input.triggerType);
    if (existing) {
      const updated: TriggerProfile = {
        ...existing,
        pattern_config: input.patternConfig,
        sensitivity: input.sensitivity,
        enabled: input.enabled,
        updated_at: input.nowIso,
      };
      await this.col('trigger_profiles').doc(existing.id).set(updated);
      return { ...updated };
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
    await this.col('trigger_profiles').doc(created.id).set(created);
    return { ...created };
  }

  async listTriggerProfilesByDevice(deviceId: string): Promise<TriggerProfile[]> {
    const snap = await this.col('trigger_profiles').where('device_id', '==', deviceId).get();
    return snap.docs.map((d) => d.data() as TriggerProfile);
  }

  async createFindCommand(input: {
    senderDeviceId: string;
    targetDeviceId: string;
    requestedActions: FindAction[];
    alarmOptions?: AlarmOptions;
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
    await this.col('find_commands').doc(cmd.id).set(cmd);
    return { ...cmd };
  }

  async findCommandById(id: string): Promise<FindCommand | null> {
    const doc = await this.col('find_commands').doc(id).get();
    if (!doc.exists) return null;
    const c = doc.data() as FindCommand;
    return { ...c, requested_actions: [...c.requested_actions] };
  }

  async updateFindCommandStatus(
    id: string,
    status: FindCommandStatus,
    extra?: { failureReason?: string | null; acknowledgedAt?: string | null },
  ): Promise<FindCommand | null> {
    const ref = this.col('find_commands').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return null;
    const c = doc.data() as FindCommand;
    const updated: FindCommand = {
      ...c,
      status,
      failure_reason: extra?.failureReason !== undefined ? extra.failureReason : c.failure_reason,
      acknowledged_at: extra?.acknowledgedAt !== undefined ? extra.acknowledgedAt : c.acknowledged_at,
    };
    await ref.set(updated);
    return { ...updated, requested_actions: [...updated.requested_actions] };
  }

  async listFindCommandsForDevices(deviceIds: string[], limit = 50): Promise<FindCommand[]> {
    if (deviceIds.length === 0) return [];
    const results = new Map<string, FindCommand>();
    // Query in chunks of 10 (Firestore 'in' limit safety)
    for (let i = 0; i < deviceIds.length; i += 10) {
      const chunk = deviceIds.slice(i, i + 10);
      const [sentSnap, targetSnap] = await Promise.all([
        this.col('find_commands').where('sender_device_id', 'in', chunk).get(),
        this.col('find_commands').where('target_device_id', 'in', chunk).get(),
      ]);
      for (const doc of [...sentSnap.docs, ...targetSnap.docs]) {
        const c = doc.data() as FindCommand;
        results.set(c.id, { ...c, requested_actions: [...c.requested_actions] });
      }
    }
    return [...results.values()]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }

  async upsertConsentRecord(input: {
    userId: string;
    deviceId: string;
    permissionType: PermissionType;
    status: ConsentStatus;
    nowIso: string;
  }): Promise<ConsentRecord> {
    const snap = await this.col('consent_records').where('user_id', '==', input.userId).get();
    const existing = snap.docs
      .map((d) => d.data() as ConsentRecord)
      .find((c) => c.device_id === input.deviceId && c.permission_type === input.permissionType);
    if (existing) {
      const updated: ConsentRecord = { ...existing, status: input.status, updated_at: input.nowIso };
      await this.col('consent_records').doc(existing.id).set(updated);
      return { ...updated };
    }
    const rec: ConsentRecord = {
      id: crypto.randomUUID(),
      user_id: input.userId,
      device_id: input.deviceId,
      permission_type: input.permissionType,
      status: input.status,
      updated_at: input.nowIso,
    };
    await this.col('consent_records').doc(rec.id).set(rec);
    return { ...rec };
  }

  async listConsentRecordsByUser(userId: string): Promise<ConsentRecord[]> {
    const snap = await this.col('consent_records').where('user_id', '==', userId).get();
    return snap.docs
      .map((d) => d.data() as ConsentRecord)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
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
    await this.col('device_events').doc(ev.id).set(ev);
    return { ...ev };
  }

  async listDeviceEventsForDevices(deviceIds: string[], limit = 100): Promise<DeviceEvent[]> {
    if (deviceIds.length === 0) return [];
    const results: DeviceEvent[] = [];
    for (let i = 0; i < deviceIds.length; i += 10) {
      const chunk = deviceIds.slice(i, i + 10);
      const snap = await this.col('device_events').where('device_id', 'in', chunk).get();
      for (const doc of snap.docs) {
        const e = doc.data() as DeviceEvent;
        results.push({ ...e, metadata_minimal: { ...e.metadata_minimal } });
      }
    }
    return results.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, limit);
  }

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
    await this.col('trusted_zones').doc(zone.id).set(zone);
    return { ...zone };
  }

  async listTrustedZonesByUser(userId: string): Promise<import('../types.js').TrustedZoneRecord[]> {
    const snap = await this.col('trusted_zones').where('user_id', '==', userId).get();
    return snap.docs
      .map((d) => d.data() as import('../types.js').TrustedZoneRecord)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async updateTrustedZone(
    id: string,
    userId: string,
    patch: { name?: string; radiusMeters?: number; notifyOnEnter?: boolean; notifyOnLeave?: boolean },
  ): Promise<import('../types.js').TrustedZoneRecord | null> {
    const ref = this.col('trusted_zones').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return null;
    const existing = doc.data() as import('../types.js').TrustedZoneRecord;
    if (existing.user_id !== userId) return null;
    const updated = {
      ...existing,
      name: patch.name ?? existing.name,
      radius_meters: patch.radiusMeters ?? existing.radius_meters,
      notify_on_enter: patch.notifyOnEnter ?? existing.notify_on_enter,
      notify_on_leave: patch.notifyOnLeave ?? existing.notify_on_leave,
    };
    await ref.set(updated);
    return { ...updated };
  }

  async deleteTrustedZone(id: string, userId: string): Promise<boolean> {
    const ref = this.col('trusted_zones').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return false;
    const existing = doc.data() as import('../types.js').TrustedZoneRecord;
    if (existing.user_id !== userId) return false;
    await ref.delete();
    return true;
  }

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
    await this.col('trusted_people').doc(person.id).set(person);
    return { ...person };
  }

  async listTrustedPeopleByUser(userId: string): Promise<import('../types.js').TrustedPersonRecord[]> {
    const snap = await this.col('trusted_people').where('user_id', '==', userId).get();
    return snap.docs
      .map((d) => d.data() as import('../types.js').TrustedPersonRecord)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async updateTrustedPerson(
    id: string,
    userId: string,
    patch: { canRing?: boolean; canViewLastKnown?: boolean; receiveLostAlerts?: boolean },
  ): Promise<import('../types.js').TrustedPersonRecord | null> {
    const ref = this.col('trusted_people').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return null;
    const p = doc.data() as import('../types.js').TrustedPersonRecord;
    if (p.user_id !== userId) return null;
    const updated = {
      ...p,
      can_ring: patch.canRing ?? p.can_ring,
      can_view_last_known: patch.canViewLastKnown ?? p.can_view_last_known,
      receive_lost_alerts: patch.receiveLostAlerts ?? p.receive_lost_alerts,
    };
    await ref.set(updated);
    return { ...updated };
  }

  async deleteTrustedPerson(id: string, userId: string): Promise<boolean> {
    const ref = this.col('trusted_people').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return false;
    const p = doc.data() as import('../types.js').TrustedPersonRecord;
    if (p.user_id !== userId) return false;
    await ref.delete();
    return true;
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
    await this.col('automation_rules').doc(rule.id).set(rule);
    return { ...rule };
  }

  async listAutomationRulesByUser(userId: string): Promise<import('../types.js').AutomationRuleRecord[]> {
    const snap = await this.col('automation_rules').where('user_id', '==', userId).get();
    return snap.docs
      .map((d) => d.data() as import('../types.js').AutomationRuleRecord)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async updateAutomationRule(
    id: string,
    userId: string,
    patch: { enabled?: boolean; lastTriggeredAt?: string | null },
  ): Promise<import('../types.js').AutomationRuleRecord | null> {
    const ref = this.col('automation_rules').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return null;
    const r = doc.data() as import('../types.js').AutomationRuleRecord;
    if (r.user_id !== userId) return null;
    const updated = {
      ...r,
      enabled: patch.enabled ?? r.enabled,
      last_triggered_at: patch.lastTriggeredAt !== undefined ? patch.lastTriggeredAt : r.last_triggered_at,
    };
    await ref.set(updated);
    return { ...updated };
  }

  async deleteAutomationRule(id: string, userId: string): Promise<boolean> {
    const ref = this.col('automation_rules').doc(id);
    const doc = await ref.get();
    if (!doc.exists) return false;
    const r = doc.data() as import('../types.js').AutomationRuleRecord;
    if (r.user_id !== userId) return false;
    await ref.delete();
    return true;
  }
}
