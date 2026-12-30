import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/middleware.js';
import type { Repository } from '../store/repository.js';

const createPersonSchema = z.object({
  name: z.string().trim().min(1).max(80),
  relationship: z.string().trim().min(1).max(40).default('Family'),
  contact: z.string().trim().min(3).max(80),
  can_ring: z.boolean().default(true),
  can_view_last_known: z.boolean().default(false),
  receive_lost_alerts: z.boolean().default(true),
});

const patchPersonSchema = z
  .object({
    can_ring: z.boolean().optional(),
    can_view_last_known: z.boolean().optional(),
    receive_lost_alerts: z.boolean().optional(),
  })
  .strict();

export function createTrustedPeopleRouter(repo: Repository, now: () => number): Router {
  const router = Router();

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const people = await repo.listTrustedPeopleByUser(req.userId!);
      res.status(200).json({ people });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createPersonSchema.parse(req.body);
      const person = await repo.createTrustedPerson({
        userId: req.userId!,
        name: body.name,
        relationship: body.relationship,
        contact: body.contact,
        canRing: body.can_ring,
        canViewLastKnown: body.can_view_last_known,
        receiveLostAlerts: body.receive_lost_alerts,
        nowIso: new Date(now()).toISOString(),
      });
      res.status(201).json({ person });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = patchPersonSchema.parse(req.body);
      const updated = await repo.updateTrustedPerson(String(req.params.id), req.userId!, {
        canRing: body.can_ring,
        canViewLastKnown: body.can_view_last_known,
        receiveLostAlerts: body.receive_lost_alerts,
      });
      if (!updated) {
        res.status(404).json({ error: 'person_not_found', message: 'Trusted person not found' });
        return;
      }
      res.status(200).json({ person: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const ok = await repo.deleteTrustedPerson(String(req.params.id), req.userId!);
      if (!ok) {
        res.status(404).json({ error: 'person_not_found', message: 'Trusted person not found' });
        return;
      }
      res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
