import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/middleware.js';
import type { Repository } from '../store/repository.js';
import { toPublicDevice } from '../types.js';

const consentSchema = z.object({
  device_id: z.string().uuid(),
  permission_type: z.enum(['microphone', 'notifications', 'battery_guidance', 'torch', 'remote_find', 'location_sharing']),
  status: z.enum(['granted', 'denied', 'revoked', 'not_requested']),
});

const FORBIDDEN_AUDIO_KEYS = new Set(['audio', 'raw_audio', 'pcm', 'recording', 'voiceprint', 'wav', 'samples']);

const eventSchema = z.object({
  device_id: z.string().uuid(),
  event_type: z.string().trim().min(1).max(64),
  metadata_minimal: z
    .record(z.union([z.string().max(128), z.number(), z.boolean(), z.null()]))
    .default({})
    .refine(
      (obj) => Object.keys(obj).every((k) => !FORBIDDEN_AUDIO_KEYS.has(k.toLowerCase())),
      'Audio payloads are strictly forbidden in DeviceEvent diagnostics',
    ),
});

export function createPrivacyRouter(repo: Repository, now: () => number): Router {
  const router = Router();

  // POST /v1/consents — Record permission/consent state
  router.post('/consents', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = consentSchema.parse(req.body);
      const device = await repo.findDeviceById(body.device_id);
      if (!device || device.user_id !== req.userId) {
        res.status(404).json({ error: 'device_not_found', message: 'Device not found' });
        return;
      }
      const nowIso = new Date(now()).toISOString();
      const consent = await repo.upsertConsentRecord({
        userId: req.userId!,
        deviceId: device.id,
        permissionType: body.permission_type,
        status: body.status,
        nowIso,
      });
      await repo.appendDeviceEvent({
        deviceId: device.id,
        eventType: 'permission_changed',
        timestamp: nowIso,
        metadataMinimal: { permission_type: body.permission_type, status: body.status },
      });
      res.status(200).json({ consent });
    } catch (err) {
      next(err);
    }
  });

  // GET /v1/consents — View recorded consent state
  router.get('/consents', async (req: AuthenticatedRequest, res, next) => {
    try {
      const consents = await repo.listConsentRecordsByUser(req.userId!);
      res.status(200).json({ consents });
    } catch (err) {
      next(err);
    }
  });

  // POST /v1/events & GET /v1/events — Privacy-safe minimal diagnostics (no ambient audio)
  router.post('/events', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = eventSchema.parse(req.body);
      const device = await repo.findDeviceById(body.device_id);
      if (!device || device.user_id !== req.userId) {
        res.status(404).json({ error: 'device_not_found', message: 'Device not found' });
        return;
      }
      const event = await repo.appendDeviceEvent({
        deviceId: device.id,
        eventType: body.event_type,
        timestamp: new Date(now()).toISOString(),
        metadataMinimal: body.metadata_minimal,
      });
      res.status(201).json({ event });
    } catch (err) {
      next(err);
    }
  });

  router.get('/events', async (req: AuthenticatedRequest, res, next) => {
    try {
      const devices = await repo.listDevicesByUser(req.userId!);
      const events = await repo.listDeviceEventsForDevices(devices.map((d) => d.id));
      res.status(200).json({ events });
    } catch (err) {
      next(err);
    }
  });

  // GET /v1/privacy/export — User data export (FR-10)
  router.get('/privacy/export', async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await repo.findUserById(req.userId!);
      if (!user) {
        res.status(404).json({ error: 'not_found', message: 'Account not found' });
        return;
      }
      const devices = await repo.listDevicesByUser(user.id);
      const deviceIds = devices.map((d) => d.id);
      const [links, commands, consents, events] = await Promise.all([
        repo.listTrustedLinksByOwner(user.id),
        repo.listFindCommandsForDevices(deviceIds, 500),
        repo.listConsentRecordsByUser(user.id),
        repo.listDeviceEventsForDevices(deviceIds, 500),
      ]);
      res.status(200).json({
        exported_at: new Date(now()).toISOString(),
        privacy_guarantee: 'Zero ambient audio recordings or voiceprints are stored on this server.',
        user: { id: user.id, email_or_phone: user.email_or_phone, status: user.status, created_at: user.created_at },
        devices: devices.map(toPublicDevice),
        trusted_device_links: links,
        find_commands: commands,
        consent_records: consents,
        device_events: events,
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /v1/profile & PUT /v1/profile — Permanently save display name & compressed profile picture
  router.get('/profile', async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await repo.findUserById(req.userId!);
      if (!user) {
        res.status(404).json({ error: 'not_found', message: 'Account not found' });
        return;
      }
      res.status(200).json({
        display_name: user.display_name ?? 'Lematinho',
        avatar_data_url: user.avatar_data_url ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/profile', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          display_name: z.string().trim().min(1).max(60).optional(),
          avatar_data_url: z
            .string()
            .max(200_000)
            .refine((v) => v.startsWith('data:image/') || v.startsWith('https://'), 'Avatar must be a valid image URL')
            .nullable()
            .optional(),
        })
        .parse(req.body);

      const updated = await repo.updateUserProfile(req.userId!, {
        displayName: body.display_name,
        avatarDataUrl: body.avatar_data_url,
      });
      if (!updated) {
        res.status(404).json({ error: 'not_found', message: 'Account not found' });
        return;
      }
      res.status(200).json({
        display_name: updated.display_name ?? 'Lematinho',
        avatar_data_url: updated.avatar_data_url ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /v1/account — Permanent account & associated device/link/command deletion (FR-10)
  router.delete('/account', async (req: AuthenticatedRequest, res, next) => {
    try {
      await repo.deleteUserAndData(req.userId!);
      res.status(200).json({
        deleted: true,
        message: 'Account and all associated devices, trusted links, commands, consents, and events were deleted.',
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
