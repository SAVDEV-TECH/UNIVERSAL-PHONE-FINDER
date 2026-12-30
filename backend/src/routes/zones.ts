import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/middleware.js';
import type { Repository } from '../store/repository.js';

const createZoneSchema = z.object({
  name: z.string().trim().min(1).max(60),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radius_meters: z.number().int().min(50).max(50000).default(200),
  notify_on_enter: z.boolean().default(true),
  notify_on_leave: z.boolean().default(true),
});

const patchZoneSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    radius_meters: z.number().int().min(50).max(50000).optional(),
    notify_on_enter: z.boolean().optional(),
    notify_on_leave: z.boolean().optional(),
  })
  .strict();

export function createZonesRouter(repo: Repository, now: () => number): Router {
  const router = Router();

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const zones = await repo.listTrustedZonesByUser(req.userId!);
      res.status(200).json({ zones });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createZoneSchema.parse(req.body);
      const zone = await repo.createTrustedZone({
        userId: req.userId!,
        name: body.name,
        latitude: body.latitude,
        longitude: body.longitude,
        radiusMeters: body.radius_meters,
        notifyOnEnter: body.notify_on_enter,
        notifyOnLeave: body.notify_on_leave,
        nowIso: new Date(now()).toISOString(),
      });
      res.status(201).json({ zone });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = patchZoneSchema.parse(req.body);
      const updated = await repo.updateTrustedZone(String(req.params.id), req.userId!, {
        name: body.name,
        radiusMeters: body.radius_meters,
        notifyOnEnter: body.notify_on_enter,
        notifyOnLeave: body.notify_on_leave,
      });
      if (!updated) {
        res.status(404).json({ error: 'zone_not_found', message: 'Trusted zone not found' });
        return;
      }
      res.status(200).json({ zone: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const ok = await repo.deleteTrustedZone(String(req.params.id), req.userId!);
      if (!ok) {
        res.status(404).json({ error: 'zone_not_found', message: 'Trusted zone not found' });
        return;
      }
      res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
