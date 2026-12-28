import type { Request, Response, NextFunction } from 'express';
import type { AppConfig } from '../config.js';
import type { Repository } from '../store/repository.js';
import { verifyJwt } from './crypto.js';

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

export function createAuthMiddleware(config: AppConfig, repo: Repository, now: () => number) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'unauthorized', message: 'Missing or invalid Authorization header' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifyJwt(token, config.jwtSecret, 'access', now());
    if (!payload) {
      res.status(401).json({ error: 'unauthorized', message: 'Invalid or expired access token' });
      return;
    }

    const user = await repo.findUserById(payload.sub);
    if (!user || user.status !== 'active') {
      res.status(401).json({ error: 'unauthorized', message: 'Account is inactive or deleted' });
      return;
    }

    req.userId = user.id;
    next();
  };
}
