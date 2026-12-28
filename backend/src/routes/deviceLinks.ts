import { Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { AuthenticatedRequest } from '../auth/middleware.js';
import type { Repository } from '../store/repository.js';
import { normalizePairingCode, sha256Hex, timingSafeEqualHex } from '../auth/crypto.js';

const acceptLinkSchema = z.object({
  target_device_id: z.string().uuid(),
  companion_device_id: z.string().uuid(),
  pairing_code: z.string().trim().min(6).max(32),
  explicit_approval: z.literal(true, {
    errorMap: () => ({ message: 'Explicit user approval is required to accept a trusted-device link' }),
  }),
});

export function createDeviceLinksRouter(config: AppConfig, repo: Repository, now: () => number): Router {
  const router = Router();

  // POST /v1/device-links/accept — Require valid one-time expiring code and explicit approval
  router.post('/accept', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = acceptLinkSchema.parse(req.body);
      const userId = req.userId!;

      if (body.target_device_id === body.companion_device_id) {
        res.status(400).json({ error: 'invalid_pairing', message: 'A device cannot be paired with itself' });
        return;
      }

      const companionDevice = await repo.findDeviceById(body.companion_device_id);
      if (!companionDevice || companionDevice.user_id !== userId) {
        res.status(403).json({
          error: 'forbidden',
          message: 'Companion device must belong to the authenticated account',
        });
        return;
      }

      const targetDevice = await repo.findDeviceById(body.target_device_id);
      if (!targetDevice) {
        res.status(404).json({ error: 'device_not_found', message: 'Target device not found' });
        return;
      }

      const codeRec = await repo.findLatestActivePairingCodeForTarget(targetDevice.id);
      const nowMs = now();
      const nowIso = new Date(nowMs).toISOString();

      if (!codeRec) {
        res.status(400).json({ error: 'invalid_pairing_code', message: 'No active pairing code found' });
        return;
      }

      if (codeRec.locked_until && Date.parse(codeRec.locked_until) > nowMs) {
        res.status(429).json({
          error: 'pairing_locked',
          message: 'Too many invalid pairing attempts; generate a new code on the target device',
        });
        return;
      }

      if (Date.parse(codeRec.expires_at) <= nowMs) {
        res.status(410).json({ error: 'pairing_code_expired', message: 'Pairing code has expired' });
        return;
      }

      const candidateHash = sha256Hex(normalizePairingCode(body.pairing_code), config.deviceHmacSecret);
      if (!timingSafeEqualHex(candidateHash, codeRec.code_hash)) {
        const nextAttempts = codeRec.failed_attempts + 1;
        const lockedUntil =
          nextAttempts >= config.pairingMaxAttempts
            ? new Date(nowMs + config.pairingLockoutSeconds * 1000).toISOString()
            : null;
        await repo.recordPairingCodeFailure(codeRec.id, nextAttempts, lockedUntil);
        res.status(401).json({
          error: 'invalid_pairing_code',
          message: lockedUntil
            ? 'Pairing code locked due to repeated invalid attempts'
            : 'Invalid pairing code',
          attempts_remaining: Math.max(0, config.pairingMaxAttempts - nextAttempts),
        });
        return;
      }

      // One-time use: mark consumed immediately
      await repo.markPairingCodeUsed(codeRec.id, nowIso);

      // Reuse existing active link if already paired, otherwise create new link
      const existingLink = await repo.findActiveTrustedLink(companionDevice.id, targetDevice.id);
      const link =
        existingLink ??
        (await repo.createTrustedLink({
          ownerUserId: targetDevice.user_id,
          deviceId: targetDevice.id,
          linkedDeviceId: companionDevice.id,
          nowIso,
        }));

      await repo.appendDeviceEvent({
        deviceId: targetDevice.id,
        eventType: 'trusted_device_linked',
        timestamp: nowIso,
        metadataMinimal: { linked_device_id: companionDevice.id },
      });

      res.status(201).json({ link });
    } catch (err) {
      next(err);
    }
  });

  // GET /v1/device-links — List links involving caller's devices
  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const userDevices = await repo.listDevicesByUser(req.userId!);
      const deviceIdSet = new Set(userDevices.map((d) => d.id));
      const ownedLinks = await repo.listTrustedLinksByOwner(req.userId!);
      const links = ownedLinks.filter(
        (l) => l.owner_user_id === req.userId || deviceIdSet.has(l.device_id) || deviceIdSet.has(l.linked_device_id),
      );
      res.status(200).json({ links });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /v1/device-links/:id — Immediate revocation by target owner or linked device owner
  router.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const link = await repo.findTrustedLinkById(String(req.params.id));
      if (!link) {
        res.status(404).json({ error: 'link_not_found', message: 'Trusted device link not found' });
        return;
      }

      const [devA, devB] = await Promise.all([
        repo.findDeviceById(link.device_id),
        repo.findDeviceById(link.linked_device_id),
      ]);
      const isAuthorized =
        link.owner_user_id === req.userId || devA?.user_id === req.userId || devB?.user_id === req.userId;
      if (!isAuthorized) {
        res.status(403).json({ error: 'forbidden', message: 'Not authorized to revoke this link' });
        return;
      }

      const nowIso = new Date(now()).toISOString();
      const revoked = await repo.revokeTrustedLink(link.id, nowIso);

      await repo.appendDeviceEvent({
        deviceId: link.device_id,
        eventType: 'trusted_device_revoked',
        timestamp: nowIso,
        metadataMinimal: { link_id: link.id },
      });

      res.status(200).json({ link: revoked });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
