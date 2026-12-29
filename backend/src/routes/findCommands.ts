import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { AuthenticatedRequest } from '../auth/middleware.js';
import type { Repository } from '../store/repository.js';
import type { PushProvider } from '../push/pushProvider.js';
import type { FindCommandLimiter } from '../middleware/rateLimit.js';
import { sha256Hex, timingSafeEqualHex } from '../auth/crypto.js';
import type { FindCommand } from '../types.js';

const alarmOptionsSchema = z
  .object({
    loud_alarm: z.boolean().optional(),
    repeating: z.boolean().optional(),
    alarm_sound: z.string().trim().max(40).optional(),
    flashlight_blink: z.boolean().optional(),
    volume: z.number().int().min(10).max(100).optional(),
    duration_seconds: z.number().int().min(5).max(300).optional(),
    vibrate: z.boolean().optional(),
  })
  .optional();

const sendFindCommandSchema = z.object({
  sender_device_id: z.string().uuid(),
  target_device_id: z.string().uuid(),
  requested_actions: z
    .array(z.enum(['ring', 'vibrate', 'torch']))
    .min(1)
    .max(3)
    .default(['ring', 'vibrate']),
  alarm_options: alarmOptionsSchema,
  expires_in_seconds: z.number().int().min(10).max(600).optional(),
});

const ackCommandSchema = z.object({
  target_device_id: z.string().uuid(),
  device_secret: z.string().min(16),
  alert_started: z.boolean().default(true),
});

async function refreshExpiryIfNeeded(cmd: FindCommand, repo: Repository, nowMs: number): Promise<FindCommand> {
  if ((cmd.status === 'pending' || cmd.status === 'delivered') && Date.parse(cmd.expires_at) <= nowMs) {
    const expired = await repo.updateFindCommandStatus(cmd.id, 'expired');
    return expired ?? cmd;
  }
  return cmd;
}

export function createFindCommandsRouter(
  config: AppConfig,
  repo: Repository,
  pushProvider: PushProvider,
  limiter: FindCommandLimiter,
  now: () => number,
): Router {
  const router = Router();

  // POST /v1/find-commands — Require active trusted link; rate limit; short server-enforced expiry
  router.post('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = sendFindCommandSchema.parse(req.body);
      const userId = req.userId!;

      if (body.sender_device_id === body.target_device_id) {
        res.status(400).json({ error: 'invalid_target', message: 'Sender and target device cannot be identical' });
        return;
      }

      const senderDevice = await repo.findDeviceById(body.sender_device_id);
      if (!senderDevice || senderDevice.user_id !== userId) {
        res.status(403).json({
          error: 'forbidden',
          message: 'Sender device must belong to the authenticated account',
        });
        return;
      }

      const targetDevice = await repo.findDeviceById(body.target_device_id);
      if (!targetDevice) {
        res.status(404).json({ error: 'target_not_found', message: 'Target device not found' });
        return;
      }

      const activeLink = await repo.findActiveTrustedLink(senderDevice.id, targetDevice.id);
      if (!activeLink) {
        res.status(403).json({
          error: 'not_trusted',
          message: 'An active trusted-device link is required to send Find commands',
        });
        return;
      }

      const nowMs = now();
      const rateCheck = limiter.check(senderDevice.id, targetDevice.id, nowMs);
      if (!rateCheck.allowed) {
        res.status(429).json({
          error: 'rate_limited',
          reason: rateCheck.reason,
          retry_after_seconds: rateCheck.retryAfterSeconds,
          message:
            rateCheck.reason === 'cooldown'
              ? 'Please wait before ringing this device again'
              : 'Hourly Find command limit reached for this device pair',
        });
        return;
      }

      // Server strictly controls created_at and clamps expiry to maxCommandExpirySeconds
      const effectiveExpirySec = Math.min(
        body.expires_in_seconds ?? config.defaultCommandExpirySeconds,
        config.maxCommandExpirySeconds,
      );
      const createdAtIso = new Date(nowMs).toISOString();
      const expiresAtIso = new Date(nowMs + effectiveExpirySec * 1000).toISOString();

      const uniqueActions = [...new Set(body.requested_actions)];
      const command = await repo.createFindCommand({
        senderDeviceId: senderDevice.id,
        targetDeviceId: targetDevice.id,
        requestedActions: uniqueActions,
        alarmOptions: body.alarm_options,
        createdAt: createdAtIso,
        expiresAt: expiresAtIso,
      });

      limiter.record(senderDevice.id, targetDevice.id, nowMs);

      const pushResult = await pushProvider.sendFindCommand(targetDevice, command);
      const updated = pushResult.delivered
        ? await repo.updateFindCommandStatus(command.id, 'delivered')
        : await repo.updateFindCommandStatus(command.id, 'failed', {
            failureReason: pushResult.reason ?? 'push_delivery_failed',
          });

      await repo.appendDeviceEvent({
        deviceId: targetDevice.id,
        eventType: pushResult.delivered ? 'find_command_dispatched' : 'alert_failed',
        timestamp: createdAtIso,
        metadataMinimal: {
          command_id: command.id,
          status: updated!.status,
          provider: pushResult.provider,
          alarm_sound: body.alarm_options?.alarm_sound ?? 'default',
          repeating: body.alarm_options?.repeating ?? false,
        },
      });

      res.status(201).json({
        command: updated,
        target_last_seen_at: targetDevice.last_seen_at,
        delivery_note: pushResult.delivered
          ? 'Push dispatched (best-effort; awaiting target device acknowledgement).'
          : 'Target could not be reached via push; command was not delivered.',
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /v1/find-commands — List recent commands for the user's devices
  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const devices = await repo.listDevicesByUser(req.userId!);
      const rawCommands = await repo.listFindCommandsForDevices(devices.map((d) => d.id));
      const nowMs = now();
      const commands = await Promise.all(rawCommands.map((c) => refreshExpiryIfNeeded(c, repo, nowMs)));
      res.status(200).json({ commands });
    } catch (err) {
      next(err);
    }
  });

  // GET /v1/find-commands/:id — Only sender/target owner may view
  router.get('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const cmd = await repo.findCommandById(String(req.params.id));
      if (!cmd) {
        res.status(404).json({ error: 'command_not_found', message: 'Find command not found' });
        return;
      }

      const [sender, target] = await Promise.all([
        repo.findDeviceById(cmd.sender_device_id),
        repo.findDeviceById(cmd.target_device_id),
      ]);
      const isParticipant = sender?.user_id === req.userId || target?.user_id === req.userId;
      if (!isParticipant) {
        res.status(403).json({ error: 'forbidden', message: 'Not authorized to view this Find command' });
        return;
      }

      const refreshed = await refreshExpiryIfNeeded(cmd, repo, now());
      res.status(200).json({
        command: refreshed,
        target_last_seen_at: target?.last_seen_at ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /v1/find-commands/:id/stop — Owner stops an active remote alarm
  router.post('/:id/stop', async (req: AuthenticatedRequest, res, next) => {
    try {
      const cmd = await repo.findCommandById(String(req.params.id));
      if (!cmd) {
        res.status(404).json({ error: 'command_not_found', message: 'Find command not found' });
        return;
      }
      const [sender, target] = await Promise.all([
        repo.findDeviceById(cmd.sender_device_id),
        repo.findDeviceById(cmd.target_device_id),
      ]);
      const isParticipant = sender?.user_id === req.userId || target?.user_id === req.userId;
      if (!isParticipant) {
        res.status(403).json({ error: 'forbidden', message: 'Not authorized to stop this alarm' });
        return;
      }
      const nowIso = new Date(now()).toISOString();
      const stopped = await repo.updateFindCommandStatus(cmd.id, 'cancelled', {
        failureReason: 'stopped_by_owner',
      });
      await repo.appendDeviceEvent({
        deviceId: cmd.target_device_id,
        eventType: 'alarm_stopped',
        timestamp: nowIso,
        metadataMinimal: { command_id: cmd.id, stopped_by: req.userId! },
      });
      res.status(200).json({ command: stopped, message: 'Stop alarm command sent.' });
    } catch (err) {
      next(err);
    }
  });

  // POST /v1/find-commands/:id/ack — Target device only; authenticated + device secret verified
  router.post('/:id/ack', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = ackCommandSchema.parse(req.body);
      const cmd = await repo.findCommandById(String(req.params.id));
      if (!cmd) {
        res.status(404).json({ error: 'command_not_found', message: 'Find command not found' });
        return;
      }

      if (cmd.target_device_id !== body.target_device_id) {
        res.status(403).json({
          error: 'forbidden',
          message: 'Only the target device may acknowledge this Find command',
        });
        return;
      }

      const targetDevice = await repo.findDeviceById(cmd.target_device_id);
      if (!targetDevice || targetDevice.user_id !== req.userId) {
        res.status(403).json({
          error: 'forbidden',
          message: 'Authenticated account does not own the target device',
        });
        return;
      }

      const providedHash = sha256Hex(body.device_secret, config.deviceHmacSecret);
      if (!timingSafeEqualHex(providedHash, targetDevice.device_secret_hash)) {
        res.status(401).json({ error: 'invalid_device_secret', message: 'Device verification failed' });
        return;
      }

      const nowMs = now();
      const nowIso = new Date(nowMs).toISOString();
      if (Date.parse(cmd.expires_at) <= nowMs) {
        await repo.updateFindCommandStatus(cmd.id, 'expired');
        res.status(410).json({ error: 'command_expired', message: 'Find command has already expired' });
        return;
      }

      const acknowledged = await repo.updateFindCommandStatus(cmd.id, 'acknowledged', {
        acknowledgedAt: nowIso,
      });
      await repo.updateDevice(targetDevice.id, { lastSeenAt: nowIso });
      await repo.appendDeviceEvent({
        deviceId: targetDevice.id,
        eventType: 'find_command_acknowledged',
        timestamp: nowIso,
        metadataMinimal: { command_id: cmd.id, alert_started: body.alert_started },
      });

      res.status(200).json({ command: acknowledged });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
