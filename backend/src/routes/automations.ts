import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/middleware.js';
import type { Repository } from '../store/repository.js';

const createAutomationSchema = z.object({
  name: z.string().trim().min(1).max(80),
  when_trigger: z.enum(['battery_below_15', 'double_clap_detected', 'lost_mode_reconnected', 'left_trusted_zone']),
  then_action: z.enum(['save_gps_snapshot', 'trigger_loud_alarm', 'send_notification']),
  enabled: z.boolean().default(true),
});

const patchAutomationSchema = z
  .object({
    enabled: z.boolean().optional(),
    last_triggered_at: z.string().nullable().optional(),
  })
  .strict();

export function createAutomationsRouter(repo: Repository, now: () => number): Router {
  const router = Router();

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const rules = await repo.listAutomationRulesByUser(req.userId!);
      res.status(200).json({ rules });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createAutomationSchema.parse(req.body);
      const rule = await repo.createAutomationRule({
        userId: req.userId!,
        name: body.name,
        whenTrigger: body.when_trigger,
        thenAction: body.then_action,
        enabled: body.enabled,
        nowIso: new Date(now()).toISOString(),
      });
      res.status(201).json({ rule });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = patchAutomationSchema.parse(req.body);
      const updated = await repo.updateAutomationRule(String(req.params.id), req.userId!, {
        enabled: body.enabled,
        lastTriggeredAt: body.last_triggered_at,
      });
      if (!updated) {
        res.status(404).json({ error: 'rule_not_found', message: 'Automation rule not found' });
        return;
      }
      res.status(200).json({ rule: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const ok = await repo.deleteAutomationRule(String(req.params.id), req.userId!);
      if (!ok) {
        res.status(404).json({ error: 'rule_not_found', message: 'Automation rule not found' });
        return;
      }
      res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
