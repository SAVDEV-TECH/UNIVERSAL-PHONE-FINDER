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
import { createZonesRouter } from './routes/zones.js';
import { createTrustedPeopleRouter } from './routes/trustedPeople.js';
import { createAutomationsRouter } from './routes/automations.js';
import { createMapsProxyRouter } from './routes/mapsProxy.js';
import { createLiveTripsRouter } from './routes/liveTrips.js';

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
      version: '9.0.0',
      storage: storageMode,
      privacy_mode: 'no-ambient-audio-storage',
    });
  });

  // Google Maps JS API Loader static vendor + client key config (never exposes server key)
  const loaderDistDir = path.resolve(__dirname, '..', 'node_modules', '@googlemaps', 'js-api-loader', 'dist');
  if (fs.existsSync(loaderDistDir)) {
    app.use('/vendor/js-api-loader', express.static(loaderDistDir));
  }
  app.get('/api/maps-config', (_req, res) => {
    res.status(200).json({
      apiKey: process.env.GOOGLE_MAPS_CLIENT_KEY || '',
      mapId: process.env.GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID',
    });
  });
  app.get('/api/firebase-config', (_req, res) => {
    const candidates = [
      path.resolve(__dirname, '..', 'firebase-applet-config.json'),
      path.resolve(__dirname, '..', '..', 'firebase-applet-config.json'),
      path.resolve(__dirname, '..', '..', '..', 'firebase-applet-config.json'),
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(__dirname, '..', 'public', 'firebase-applet-config.json'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
          res.status(200).json(parsed);
          return;
        } catch {
          // Try next candidate
        }
      }
    }
    res.status(404).json({ error: 'firebase_config_missing', message: 'Firebase Web config not found.' });
  });
  app.use('/api', createMapsProxyRouter());

  app.use('/v1/auth', createAuthRouter(config, repo, now));

  const requireAuth = createAuthMiddleware(config, repo, now);
  app.use('/v1/devices', requireAuth, createDevicesRouter(config, repo, now));
  app.use('/v1/device-links', requireAuth, createDeviceLinksRouter(config, repo, now));
  app.use('/v1/find-commands', requireAuth, createFindCommandsRouter(config, repo, pushProvider, limiter, now));
  app.use('/v1/zones', requireAuth, createZonesRouter(repo, now));
  app.use('/v1/trusted-people', requireAuth, createTrustedPeopleRouter(repo, now));
  app.use('/v1/automations', requireAuth, createAutomationsRouter(repo, now));
  const firestoreDbId = storageMode.startsWith('firestore:') ? storageMode.slice('firestore:'.length) : undefined;
  app.use('/v1/live-trips', createLiveTripsRouter(requireAuth, now, firestoreDbId));
  app.use('/v1', requireAuth, createPrivacyRouter(repo, now));

  // Serve bundled Web Companion Dashboard (including /.well-known/assetlinks.json & /privacy-policy)
  const publicDir = path.resolve(__dirname, '..', 'public');
  if (fs.existsSync(path.join(publicDir, 'index.html'))) {
    app.get('/privacy-policy', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(publicDir, 'privacy-policy.html'));
    });
    app.get('/download', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(publicDir, 'download.html'));
    });
    app.use(
      express.static(publicDir, {
        extensions: ['html'],
        dotfiles: 'allow',
        setHeaders: (res, filePath) => {
          if (/\.(html|js|css|webmanifest|json)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/v1/') || req.path.startsWith('/api/') || req.path === '/health') return next();
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  app.use(errorHandler);

  return { app, repo, pushProvider };
}
