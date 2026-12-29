import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { AppConfig } from './config.js';
import type { Repository } from './store/repository.js';
import { MemoryRepository } from './store/memoryStore.js';
import type { PushProvider } from './push/pushProvider.js';
import { FcmPushProvider, StubPushProvider } from './push/pushProvider.js';
import { FindCommandLimiter } from './middleware/rateLimit.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuthMiddleware } from './auth/middleware.js';
import { createAuthRouter } from './routes/auth.js';
import { createDevicesRouter } from './routes/devices.js';
import { createDeviceLinksRouter } from './routes/deviceLinks.js';
import { createFindCommandsRouter } from './routes/findCommands.js';
import { createPrivacyRouter } from './routes/privacy.js';

export interface CreateAppOptions {
  config: AppConfig;
  repo?: Repository;
  pushProvider?: PushProvider;
  now?: () => number;
}

export function createApp(options: CreateAppOptions) {
  const { config } = options;
  const repo = options.repo ?? new MemoryRepository();
  const pushProvider =
    options.pushProvider ??
    (config.fcmProjectId && config.fcmAccessToken
      ? new FcmPushProvider(config.fcmProjectId, config.fcmAccessToken)
      : new StubPushProvider());
  const now = options.now ?? (() => Date.now());
  const limiter = new FindCommandLimiter(config.findCommandCooldownSeconds, config.findCommandRateLimitPerHour);

  const app = express();
  app.disable('x-powered-by');
  const corsMiddleware = cors({
    origin: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  app.use(corsMiddleware);
  app.options('*', corsMiddleware);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(express.json({ limit: '256kb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'universal-phone-finder-api',
      privacy_mode: 'no-ambient-audio-storage',
    });
  });

  app.use('/v1/auth', createAuthRouter(config, repo, now));

  const requireAuth = createAuthMiddleware(config, repo, now);
  app.use('/v1/devices', requireAuth, createDevicesRouter(config, repo, now));
  app.use('/v1/device-links', requireAuth, createDeviceLinksRouter(config, repo, now));
  app.use('/v1/find-commands', requireAuth, createFindCommandsRouter(config, repo, pushProvider, limiter, now));
  app.use('/v1', requireAuth, createPrivacyRouter(repo, now));

  app.use(errorHandler);

  return { app, repo, pushProvider };
}
