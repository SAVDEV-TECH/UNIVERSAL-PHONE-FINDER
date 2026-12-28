import crypto from 'node:crypto';
import { createApp } from '../backend/dist/app.js';
import { loadConfig } from '../backend/dist/config.js';
import { MemoryRepository } from '../backend/dist/store/memoryStore.js';
import { PostgresRepository } from '../backend/dist/store/postgresStore.js';

function resolveSecret(envName, fallbackSeed) {
  const configured = process.env[envName];
  if (configured && configured.length >= 32) {
    return configured;
  }
  // Safe deterministic preview secret derived from deployment metadata so first deploys boot cleanly.
  // Set JWT_SECRET and DEVICE_HMAC_SECRET in Vercel Project Settings for production persistence.
  const seed = `${fallbackSeed}:${process.env.VERCEL_PROJECT_ID ?? 'upf'}:${process.env.VERCEL_URL ?? 'local'}`;
  return crypto.createHash('sha256').update(seed).digest('hex');
}

const config = loadConfig({
  jwtSecret: resolveSecret('JWT_SECRET', 'upf-jwt-preview-fallback'),
  deviceHmacSecret: resolveSecret('DEVICE_HMAC_SECRET', 'upf-hmac-preview-fallback'),
});

const repo = config.databaseUrl
  ? new PostgresRepository(config.databaseUrl)
  : new MemoryRepository();

const { app } = createApp({ config, repo });

export default app;
