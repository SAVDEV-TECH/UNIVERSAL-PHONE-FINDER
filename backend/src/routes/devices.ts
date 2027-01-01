import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { AuthenticatedRequest } from '../auth/middleware.js';
import type { Repository } from '../store/repository.js';
import {
  generateDeviceSecret,
  generatePairingCode,
  normalizePairingCode,
  sha256Hex,
} from '../auth/crypto.js';
import { toPublicDevice } from '../types.js';

const registerDeviceSchema = z.object({
  device_name: z.string().trim().min(1).max(80),
  device_model: z.string().trim().max(80).optional(),
  platform: z.enum(['android', 'ios', 'web']),
  os_version: z.string().trim().max(40).default(''),
  push_token_ref: z.string().trim().min(1).max(512).nullable().optional(),
  battery_percent: z.number().int().min(0).max(100).nullable().optional(),
  network_status: z.string().trim().max(40).nullable().optional(),
  app_install_status: z.string().trim().max(40).optional(),
  permissions_ready: z.boolean().optional(),
});

const patchDeviceSchema = z
  .object({
    device_name: z.string().trim().min(1).max(80).optional(),
    device_model: z.string().trim().max(80).optional(),
    os_version: z.string().trim().max(40).optional(),
    push_token_ref: z.string().trim().min(1).max(512).nullable().optional(),
    battery_percent: z.number().int().min(0).max(100).nullable().optional(),
    network_status: z.string().trim().max(40).nullable().optional(),
    app_install_status: z.string().trim().max(40).optional(),
    permissions_ready: z.boolean().optional(),
    location_sharing_enabled: z.boolean().optional(),
    last_known_location: z.string().trim().max(120).nullable().optional(),
    lost_mode_enabled: z.boolean().optional(),
    recovery_message: z.string().trim().max(200).nullable().optional(),
    owner_contact_phone: z.string().trim().max(40).nullable().optional(),
    notify_on_reconnect: z.boolean().optional(),
    heartbeat: z.boolean().optional(),
  })
  .strict();

const triggerProfileSchema = z.object({
  trigger_type: z.enum(['clap', 'whistle', 'snap', 'custom']),
  pattern_config: z
    .record(z.unknown())
    .refine((obj) => !('audio' in obj || 'raw_audio' in obj || 'voiceprint' in obj), {
      message: 'Raw audio or voiceprints must not be uploaded to the server',
    }),
  sensitivity: z.enum(['low', 'medium', 'high']),
  enabled: z.boolean(),
});

export function createDevicesRouter(config: AppConfig, repo: Repository, now: () => number): Router {
  const router = Router();

  // POST /v1/devices/register — Authenticated; bind device to current account
  router.post('/register', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = registerDeviceSchema.parse(req.body);
      const userId = req.userId!;
      const nowIso = new Date(now()).toISOString();

      // Issue a per-device secret returned ONCE so the target device can sign command acks
      const deviceSecret = generateDeviceSecret();
      const deviceSecretHash = sha256Hex(deviceSecret, config.deviceHmacSecret);

      const device = await repo.createDevice({
        userId,
        deviceName: body.device_name,
        deviceModel: body.device_model,
        platform: body.platform,
        osVersion: body.os_version,
        pushTokenRef: body.push_token_ref ?? null,
        deviceSecretHash,
        batteryPercent: body.battery_percent,
        networkStatus: body.network_status,
        appInstallStatus: body.app_install_status,
        permissionsReady: body.permissions_ready,
        nowIso,
      });

      await repo.appendDeviceEvent({
        deviceId: device.id,
        eventType: 'device_registered',
        timestamp: nowIso,
        metadataMinimal: { platform: device.platform, model: device.device_model ?? null },
      });

      res.status(201).json({
        device: toPublicDevice(device),
        device_secret: deviceSecret,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /v1/devices — Return only devices owned by the account
  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const devices = await repo.listDevicesByUser(req.userId!);
      res.status(200).json({ devices: devices.map(toPublicDevice) });
    } catch (err) {
      next(err);
    }
  });

  // GET /v1/devices/lookup?q=... — Instant lookup by Tracker ID (UPT-XXXX-XX), Phone Number, Name, or Model
  router.get('/lookup', async (req: AuthenticatedRequest, res, next) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const devices = (await repo.listDevicesByUser(req.userId!)).map(toPublicDevice);
      if (!q) {
        res.status(200).json({ devices });
        return;
      }
      const qLower = q.toLowerCase();
      const qDigits = q.replace(/\D/g, '');
      const matched = devices.filter((d) => {
        const hay = `${d.tracker_code} ${d.device_name} ${d.device_model} ${d.owner_contact_phone ?? ''} ${d.id}`.toLowerCase();
        if (hay.includes(qLower)) return true;
        if (qDigits.length >= 4 && d.owner_contact_phone) {
          return d.owner_contact_phone.replace(/\D/g, '').includes(qDigits);
        }
        return false;
      });
      res.status(200).json({ devices: matched });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /v1/devices/:id — Rename or update device telemetry, permissions, or Lost Phone Mode
  router.patch('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = patchDeviceSchema.parse(req.body);
      const device = await repo.findDeviceById(String(req.params.id));
      if (!device || device.user_id !== req.userId) {
        res.status(404).json({ error: 'device_not_found', message: 'Device not found' });
        return;
      }
      const nowIso = new Date(now()).toISOString();
      const updated = await repo.updateDevice(device.id, {
        deviceName: body.device_name,
        deviceModel: body.device_model,
        osVersion: body.os_version,
        pushTokenRef: body.push_token_ref,
        batteryPercent: body.battery_percent,
        networkStatus: body.network_status,
        appInstallStatus: body.app_install_status,
        permissionsReady: body.permissions_ready,
        locationSharingEnabled: body.location_sharing_enabled,
        lastKnownLocation: body.last_known_location,
        lostModeEnabled: body.lost_mode_enabled,
        recoveryMessage: body.recovery_message,
        ownerContactPhone: body.owner_contact_phone,
        notifyOnReconnect: body.notify_on_reconnect,
        lastSeenAt: body.heartbeat ? nowIso : undefined,
      });

      if (body.lost_mode_enabled !== undefined) {
        await repo.appendDeviceEvent({
          deviceId: device.id,
          eventType: 'lost_mode_updated',
          timestamp: nowIso,
          metadataMinimal: {
            lost_mode_enabled: body.lost_mode_enabled,
            notify_on_reconnect: body.notify_on_reconnect ?? updated?.notify_on_reconnect ?? false,
          },
        });
      }
      if (body.location_sharing_enabled !== undefined || body.permissions_ready !== undefined) {
        await repo.appendDeviceEvent({
          deviceId: device.id,
          eventType: 'permission_changed',
          timestamp: nowIso,
          metadataMinimal: {
            location_sharing_enabled: updated?.location_sharing_enabled ?? false,
            permissions_ready: updated?.permissions_ready ?? false,
          },
        });
      }
      if (body.network_status === 'Offline' || body.push_token_ref === null) {
        await repo.appendDeviceEvent({
          deviceId: device.id,
          eventType: 'device_disconnected',
          timestamp: nowIso,
          metadataMinimal: {
            last_reported_battery: updated?.battery_percent ?? null,
          },
        });
      }

      res.status(200).json({ device: toPublicDevice(updated!) });
    } catch (err) {
      next(err);
    }
  });

  // POST /v1/devices/:id/pairing-codes — Owner only; one-time, expiring code
  router.post('/:id/pairing-codes', async (req: AuthenticatedRequest, res, next) => {
    try {
      const device = await repo.findDeviceById(String(req.params.id));
      if (!device || device.user_id !== req.userId) {
        res.status(404).json({ error: 'device_not_found', message: 'Device not found' });
        return;
      }

      const nowMs = now();
      const nowIso = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + config.pairingCodeTtlSeconds * 1000).toISOString();
      const rawCode = generatePairingCode();
      const codeHash = sha256Hex(normalizePairingCode(rawCode), config.deviceHmacSecret);

      const record = await repo.createPairingCode({
        targetDeviceId: device.id,
        ownerUserId: req.userId!,
        codeHash,
        expiresAt,
        nowIso,
      });

      await repo.appendDeviceEvent({
        deviceId: device.id,
        eventType: 'pairing_code_created',
        timestamp: nowIso,
        metadataMinimal: { expires_in_seconds: config.pairingCodeTtlSeconds },
      });

      res.status(201).json({
        pairing_code_id: record.id,
        target_device_id: device.id,
        pairing_code: rawCode,
        expires_at: expiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET & PUT /v1/devices/:id/trigger-profiles — Sync non-audio local trigger config
  router.get('/:id/trigger-profiles', async (req: AuthenticatedRequest, res, next) => {
    try {
      const device = await repo.findDeviceById(String(req.params.id));
      if (!device || device.user_id !== req.userId) {
        res.status(404).json({ error: 'device_not_found', message: 'Device not found' });
        return;
      }
      const profiles = await repo.listTriggerProfilesByDevice(device.id);
      res.status(200).json({ trigger_profiles: profiles });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id/trigger-profiles', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = triggerProfileSchema.parse(req.body);
      const device = await repo.findDeviceById(String(req.params.id));
      if (!device || device.user_id !== req.userId) {
        res.status(404).json({ error: 'device_not_found', message: 'Device not found' });
        return;
      }
      const profile = await repo.upsertTriggerProfile({
        deviceId: device.id,
        triggerType: body.trigger_type,
        patternConfig: body.pattern_config,
        sensitivity: body.sensitivity,
        enabled: body.enabled,
        nowIso: new Date(now()).toISOString(),
      });
      res.status(200).json({ trigger_profile: profile });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
