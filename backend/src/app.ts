import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface CreateAppOptions {
  config: AppConfig;
  repo?: Repository;
  pushProvider?: PushProvider;
  now?: () => number;
  storageMode?: string;
}

export function createApp(options: CreateAppOptions) {
  const { config } = options;
  const repo = options.repo ?? new MemoryRepository();
  const storageMode = options.storageMode ?? 'in-memory';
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
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(express.json({ limit: '256kb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'universal-phone-tracker-api',
      version: '4.0.0',
      storage: storageMode,
      privacy_mode: 'no-ambient-audio-storage',
    });
  });

  app.use('/v1/auth', createAuthRouter(config, repo, now));

  const requireAuth = createAuthMiddleware(config, repo, now);
  app.use('/v1/devices', requireAuth, createDevicesRouter(config, repo, now));
  app.use('/v1/device-links', requireAuth, createDeviceLinksRouter(config, repo, now));
  app.use('/v1/find-commands', requireAuth, createFindCommandsRouter(config, repo, pushProvider, limiter, now));
  app.use('/v1', requireAuth, createPrivacyRouter(repo, now));

  // Serve bundled Web Companion Dashboard when public/index.html is packaged alongside dist/
  const publicDir = path.resolve(__dirname, '..', 'public');
  if (fs.existsSync(path.join(publicDir, 'index.html'))) {
    app.use(express.static(publicDir, { extensions: ['html'] }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/v1/') || req.path === '/health') return next();
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  app.use(errorHandler);

  return { app, repo, pushProvider };
}
