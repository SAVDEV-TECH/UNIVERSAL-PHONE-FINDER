import { Pool } from 'pg';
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

function iso(v: Date | string | null | undefined): string {
  if (!v) return '';
  return v instanceof Date ? v.toISOString() : String(v);
}

function isoOrNull(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

export class PostgresRepository implements Repository {
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async createUser(emailOrPhone: string, passwordHash: string, nowIso: string): Promise<User> {
    try {
      const { rows } = await this.pool.query(
        `INSERT INTO users (email_or_phone, password_hash, status, created_at)
         VALUES ($1, $2, 'active', $3)
         RETURNING id, email_or_phone, password_hash, status, created_at`,
        [emailOrPhone.trim().toLowerCase(), passwordHash, nowIso],
      );
      const r = rows[0];
      return { ...r, created_at: iso(r.created_at) };
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new Error('USER_ALREADY_EXISTS');
      }
      throw err;
    }
  }

  async findUserByEmailOrPhone(emailOrPhone: string): Promise<User | null> {
    const { rows } = await this.pool.query(
      `SELECT id, email_or_phone, password_hash, status, created_at
       FROM users WHERE email_or_phone = $1`,
      [emailOrPhone.trim().toLowerCase()],
    );
    if (!rows[0]) return null;
    return { ...rows[0], created_at: iso(rows[0].created_at) };
  }

  private profileCache = new Map<string, { display_name?: string; avatar_data_url?: string | null }>();

  async findUserById(id: string): Promise<User | null> {
    const { rows } = await this.pool.query(
      `SELECT id, email_or_phone, password_hash, status, created_at
       FROM users WHERE id = $1`,
      [id],
    );
    if (!rows[0]) return null;
    const cached = this.profileCache.get(id);
    return { ...rows[0], ...cached, created_at: iso(rows[0].created_at) };
  }

  async updateUserProfile(
    userId: string,
    patch: { displayName?: string; avatarDataUrl?: string | null },
  ): Promise<User | null> {
    const u = await this.findUserById(userId);
    if (!u) return null;
    const next = {
      display_name: patch.displayName !== undefined ? patch.displayName : u.display_name,
      avatar_data_url: patch.avatarDataUrl !== undefined ? patch.avatarDataUrl : u.avatar_data_url,
    };
    this.profileCache.set(userId, next);
    return { ...u, ...next };
  }

  async deleteUserAndData(userId: string): Promise<void> {
    this.profileCache.delete(userId);
    await this.pool.query('DELETE FROM users WHERE id = $1', [userId]);
  }

  async createDevice(input: CreateDeviceInput): Promise<Device> {
    const { rows } = await this.pool.query(
      `INSERT INTO devices (user_id, device_name, platform, os_version, push_token_ref, device_secret_hash, last_seen_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       RETURNING *`,
      [
        input.userId,
        input.deviceName,
        input.platform,
        input.osVersion,
        input.pushTokenRef,
        input.deviceSecretHash,
        input.nowIso,
      ],
    );
    const r = rows[0];
    return { ...r, last_seen_at: iso(r.last_seen_at), created_at: iso(r.created_at) };
  }

  async listDevicesByUser(userId: string): Promise<Device[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM devices WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId],
    );
    return rows.map((r) => ({ ...r, last_seen_at: iso(r.last_seen_at), created_at: iso(r.created_at) }));
  }

  async findDeviceById(id: string): Promise<Device | null> {
    const { rows } = await this.pool.query(`SELECT * FROM devices WHERE id = $1`, [id]);
    if (!rows[0]) return null;
    const r = rows[0];
    return { ...r, last_seen_at: iso(r.last_seen_at), created_at: iso(r.created_at) };
  }

  async updateDevice(id: string, patch: UpdateDeviceInput): Promise<Device | null> {
    const sets: string[] = [];
    const values: unknown[] = [];
    let idx = 1;
    if (patch.deviceName !== undefined) {
      sets.push(`device_name = $${idx++}`);
      values.push(patch.deviceName);
    }
    if (patch.osVersion !== undefined) {
      sets.push(`os_version = $${idx++}`);
      values.push(patch.osVersion);
    }
    if (patch.pushTokenRef !== undefined) {
      sets.push(`push_token_ref = $${idx++}`);
      values.push(patch.pushTokenRef);
    }
    if (patch.lastSeenAt !== undefined) {
      sets.push(`last_seen_at = $${idx++}`);
      values.push(patch.lastSeenAt);
    }
    if (sets.length === 0) return this.findDeviceById(id);
    values.push(id);
    const { rows } = await this.pool.query(
      `UPDATE devices SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
      values,
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return { ...r, last_seen_at: iso(r.last_seen_at), created_at: iso(r.created_at) };
  }

  async createPairingCode(input: {
    targetDeviceId: string;
    ownerUserId: string;
    codeHash: string;
    expiresAt: string;
    nowIso: string;
  }): Promise<PairingCodeRecord> {
    await this.pool.query(
      `UPDATE pairing_codes SET used_at = $1 WHERE target_device_id = $2 AND used_at IS NULL`,
      [input.nowIso, input.targetDeviceId],
    );
    const { rows } = await this.pool.query(
      `INSERT INTO pairing_codes (target_device_id, owner_user_id, code_hash, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [input.targetDeviceId, input.ownerUserId, input.codeHash, input.expiresAt, input.nowIso],
    );
    const r = rows[0];
    return {
      ...r,
      expires_at: iso(r.expires_at),
      used_at: isoOrNull(r.used_at),
      locked_until: isoOrNull(r.locked_until),
      created_at: iso(r.created_at),
    };
  }

  async findLatestActivePairingCodeForTarget(targetDeviceId: string): Promise<PairingCodeRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM pairing_codes
       WHERE target_device_id = $1 AND used_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [targetDeviceId],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      ...r,
      expires_at: iso(r.expires_at),
      used_at: isoOrNull(r.used_at),
      locked_until: isoOrNull(r.locked_until),
      created_at: iso(r.created_at),
    };
  }

  async findPairingCodeById(id: string): Promise<PairingCodeRecord | null> {
    const { rows } = await this.pool.query(`SELECT * FROM pairing_codes WHERE id = $1`, [id]);
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      ...r,
      expires_at: iso(r.expires_at),
      used_at: isoOrNull(r.used_at),
      locked_until: isoOrNull(r.locked_until),
      created_at: iso(r.created_at),
    };
  }

  async recordPairingCodeFailure(id: string, failedAttempts: number, lockedUntil: string | null): Promise<void> {
    await this.pool.query(
      `UPDATE pairing_codes SET failed_attempts = $1, locked_until = $2 WHERE id = $3`,
      [failedAttempts, lockedUntil, id],
    );
  }

  async markPairingCodeUsed(id: string, usedAt: string): Promise<void> {
    await this.pool.query(`UPDATE pairing_codes SET used_at = $1 WHERE id = $2`, [usedAt, id]);
  }

  async createTrustedLink(input: {
    ownerUserId: string;
    deviceId: string;
    linkedDeviceId: string;
    nowIso: string;
  }): Promise<TrustedDeviceLink> {
    const { rows } = await this.pool.query(
      `INSERT INTO trusted_device_links (owner_user_id, device_id, linked_device_id, status, created_at)
       VALUES ($1, $2, $3, 'active', $4)
       RETURNING *`,
      [input.ownerUserId, input.deviceId, input.linkedDeviceId, input.nowIso],
    );
    const r = rows[0];
    return { ...r, created_at: iso(r.created_at), revoked_at: isoOrNull(r.revoked_at) };
  }

  async findTrustedLinkById(id: string): Promise<TrustedDeviceLink | null> {
    const { rows } = await this.pool.query(`SELECT * FROM trusted_device_links WHERE id = $1`, [id]);
    if (!rows[0]) return null;
    const r = rows[0];
    return { ...r, created_at: iso(r.created_at), revoked_at: isoOrNull(r.revoked_at) };
  }

  async findActiveTrustedLink(senderDeviceId: string, targetDeviceId: string): Promise<TrustedDeviceLink | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM trusted_device_links
       WHERE status = 'active'
         AND ((device_id = $1 AND linked_device_id = $2)
           OR (device_id = $2 AND linked_device_id = $1))
       LIMIT 1`,
      [targetDeviceId, senderDeviceId],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return { ...r, created_at: iso(r.created_at), revoked_at: isoOrNull(r.revoked_at) };
  }

  async listTrustedLinksByOwner(ownerUserId: string): Promise<TrustedDeviceLink[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM trusted_device_links WHERE owner_user_id = $1 ORDER BY created_at DESC`,
      [ownerUserId],
    );
    return rows.map((r) => ({ ...r, created_at: iso(r.created_at), revoked_at: isoOrNull(r.revoked_at) }));
  }

  async revokeTrustedLink(id: string, revokedAt: string): Promise<TrustedDeviceLink | null> {
    const { rows } = await this.pool.query(
      `UPDATE trusted_device_links SET status = 'revoked', revoked_at = $1 WHERE id = $2 RETURNING *`,
      [revokedAt, id],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return { ...r, created_at: iso(r.created_at), revoked_at: isoOrNull(r.revoked_at) };
  }

  async upsertTriggerProfile(input: {
    deviceId: string;
    triggerType: TriggerType;
    patternConfig: Record<string, unknown>;
    sensitivity: Sensitivity;
    enabled: boolean;
    nowIso: string;
  }): Promise<TriggerProfile> {
    const { rows } = await this.pool.query(
      `INSERT INTO trigger_profiles (device_id, trigger_type, pattern_config, sensitivity, enabled, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6)
       ON CONFLICT (device_id, trigger_type)
       DO UPDATE SET pattern_config = EXCLUDED.pattern_config,
                     sensitivity = EXCLUDED.sensitivity,
                     enabled = EXCLUDED.enabled,
                     updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [
        input.deviceId,
        input.triggerType,
        JSON.stringify(input.patternConfig),
        input.sensitivity,
        input.enabled,
        input.nowIso,
      ],
    );
    const r = rows[0];
    return { ...r, updated_at: iso(r.updated_at) };
  }

  async listTriggerProfilesByDevice(deviceId: string): Promise<TriggerProfile[]> {
    const { rows } = await this.pool.query(`SELECT * FROM trigger_profiles WHERE device_id = $1`, [deviceId]);
    return rows.map((r) => ({ ...r, updated_at: iso(r.updated_at) }));
  }

  async createFindCommand(input: {
    senderDeviceId: string;
    targetDeviceId: string;
    requestedActions: FindAction[];
    alarmOptions?: import('../types.js').AlarmOptions;
    createdAt: string;
    expiresAt: string;
  }): Promise<FindCommand> {
    const { rows } = await this.pool.query(
      `INSERT INTO find_commands (sender_device_id, target_device_id, requested_actions, created_at, expires_at, status)
       VALUES ($1, $2, $3::jsonb, $4, $5, 'pending')
       RETURNING *`,
      [
        input.senderDeviceId,
        input.targetDeviceId,
        JSON.stringify(input.requestedActions),
        input.createdAt,
        input.expiresAt,
      ],
    );
    const r = rows[0];
    return {
      ...r,
      alarm_options: input.alarmOptions,
      created_at: iso(r.created_at),
      expires_at: iso(r.expires_at),
      acknowledged_at: isoOrNull(r.acknowledged_at),
    };
  }

  async findCommandById(id: string): Promise<FindCommand | null> {
    const { rows } = await this.pool.query(`SELECT * FROM find_commands WHERE id = $1`, [id]);
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      ...r,
      created_at: iso(r.created_at),
      expires_at: iso(r.expires_at),
      acknowledged_at: isoOrNull(r.acknowledged_at),
    };
  }

  async updateFindCommandStatus(
    id: string,
    status: FindCommandStatus,
    extra?: { failureReason?: string | null; acknowledgedAt?: string | null },
  ): Promise<FindCommand | null> {
    const { rows } = await this.pool.query(
      `UPDATE find_commands
       SET status = $1,
           failure_reason = COALESCE($2, failure_reason),
           acknowledged_at = COALESCE($3, acknowledged_at)
       WHERE id = $4
       RETURNING *`,
      [status, extra?.failureReason ?? null, extra?.acknowledgedAt ?? null, id],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      ...r,
      created_at: iso(r.created_at),
      expires_at: iso(r.expires_at),
      acknowledged_at: isoOrNull(r.acknowledged_at),
    };
  }

  async listFindCommandsForDevices(deviceIds: string[], limit = 50): Promise<FindCommand[]> {
    if (deviceIds.length === 0) return [];
    const { rows } = await this.pool.query(
      `SELECT * FROM find_commands
       WHERE sender_device_id = ANY($1::uuid[]) OR target_device_id = ANY($1::uuid[])
       ORDER BY created_at DESC LIMIT $2`,
      [deviceIds, limit],
    );
    return rows.map((r) => ({
      ...r,
      created_at: iso(r.created_at),
      expires_at: iso(r.expires_at),
      acknowledged_at: isoOrNull(r.acknowledged_at),
    }));
  }

  async upsertConsentRecord(input: {
    userId: string;
    deviceId: string;
    permissionType: PermissionType;
    status: ConsentStatus;
    nowIso: string;
  }): Promise<ConsentRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO consent_records (user_id, device_id, permission_type, status, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, device_id, permission_type)
       DO UPDATE SET status = EXCLUDED.status, updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [input.userId, input.deviceId, input.permissionType, input.status, input.nowIso],
    );
    const r = rows[0];
    return { ...r, updated_at: iso(r.updated_at) };
  }

  async listConsentRecordsByUser(userId: string): Promise<ConsentRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM consent_records WHERE user_id = $1 ORDER BY updated_at DESC`,
      [userId],
    );
    return rows.map((r) => ({ ...r, updated_at: iso(r.updated_at) }));
  }

  async appendDeviceEvent(input: {
    deviceId: string;
    eventType: string;
    timestamp: string;
    metadataMinimal: Record<string, string | number | boolean | null>;
  }): Promise<DeviceEvent> {
    const { rows } = await this.pool.query(
      `INSERT INTO device_events (device_id, event_type, timestamp, metadata_minimal)
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING *`,
      [input.deviceId, input.eventType, input.timestamp, JSON.stringify(input.metadataMinimal)],
    );
    const r = rows[0];
    return { ...r, timestamp: iso(r.timestamp) };
  }

  async listDeviceEventsForDevices(deviceIds: string[], limit = 100): Promise<DeviceEvent[]> {
    if (deviceIds.length === 0) return [];
    const { rows } = await this.pool.query(
      `SELECT * FROM device_events
       WHERE device_id = ANY($1::uuid[])
       ORDER BY timestamp DESC LIMIT $2`,
      [deviceIds, limit],
    );
    return rows.map((r) => ({ ...r, timestamp: iso(r.timestamp) }));
  }

  private pgZonesFallback = new Map<string, import('../types.js').TrustedZoneRecord>();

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
    this.pgZonesFallback.set(zone.id, zone);
    return { ...zone };
  }

  async listTrustedZonesByUser(userId: string): Promise<import('../types.js').TrustedZoneRecord[]> {
    return [...this.pgZonesFallback.values()].filter((z) => z.user_id === userId);
  }

  async updateTrustedZone(
    id: string,
    userId: string,
    patch: { name?: string; radiusMeters?: number; notifyOnEnter?: boolean; notifyOnLeave?: boolean },
  ): Promise<import('../types.js').TrustedZoneRecord | null> {
    const z = this.pgZonesFallback.get(id);
    if (!z || z.user_id !== userId) return null;
    const updated = {
      ...z,
      name: patch.name ?? z.name,
      radius_meters: patch.radiusMeters ?? z.radius_meters,
      notify_on_enter: patch.notifyOnEnter ?? z.notify_on_enter,
      notify_on_leave: patch.notifyOnLeave ?? z.notify_on_leave,
    };
    this.pgZonesFallback.set(id, updated);
    return { ...updated };
  }

  async deleteTrustedZone(id: string, userId: string): Promise<boolean> {
    const z = this.pgZonesFallback.get(id);
    if (!z || z.user_id !== userId) return false;
    return this.pgZonesFallback.delete(id);
  }

  private pgPeopleFallback = new Map<string, import('../types.js').TrustedPersonRecord>();
  private pgRulesFallback = new Map<string, import('../types.js').AutomationRuleRecord>();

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
    this.pgPeopleFallback.set(person.id, person);
    return { ...person };
  }

  async listTrustedPeopleByUser(userId: string): Promise<import('../types.js').TrustedPersonRecord[]> {
    return [...this.pgPeopleFallback.values()].filter((p) => p.user_id === userId);
  }

  async updateTrustedPerson(
    id: string,
    userId: string,
    patch: { canRing?: boolean; canViewLastKnown?: boolean; receiveLostAlerts?: boolean },
  ): Promise<import('../types.js').TrustedPersonRecord | null> {
    const p = this.pgPeopleFallback.get(id);
    if (!p || p.user_id !== userId) return null;
    const updated = {
      ...p,
      can_ring: patch.canRing ?? p.can_ring,
      can_view_last_known: patch.canViewLastKnown ?? p.can_view_last_known,
      receive_lost_alerts: patch.receiveLostAlerts ?? p.receive_lost_alerts,
    };
    this.pgPeopleFallback.set(id, updated);
    return { ...updated };
  }

  async deleteTrustedPerson(id: string, userId: string): Promise<boolean> {
    const p = this.pgPeopleFallback.get(id);
    if (!p || p.user_id !== userId) return false;
    return this.pgPeopleFallback.delete(id);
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
    this.pgRulesFallback.set(rule.id, rule);
    return { ...rule };
  }

  async listAutomationRulesByUser(userId: string): Promise<import('../types.js').AutomationRuleRecord[]> {
    return [...this.pgRulesFallback.values()].filter((r) => r.user_id === userId);
  }

  async updateAutomationRule(
    id: string,
    userId: string,
    patch: { enabled?: boolean; lastTriggeredAt?: string | null },
  ): Promise<import('../types.js').AutomationRuleRecord | null> {
    const r = this.pgRulesFallback.get(id);
    if (!r || r.user_id !== userId) return null;
    const updated = {
      ...r,
      enabled: patch.enabled ?? r.enabled,
      last_triggered_at: patch.lastTriggeredAt !== undefined ? patch.lastTriggeredAt : r.last_triggered_at,
    };
    this.pgRulesFallback.set(id, updated);
    return { ...updated };
  }

  async deleteAutomationRule(id: string, userId: string): Promise<boolean> {
    const r = this.pgRulesFallback.get(id);
    if (!r || r.user_id !== userId) return false;
    return this.pgRulesFallback.delete(id);
  }
}
