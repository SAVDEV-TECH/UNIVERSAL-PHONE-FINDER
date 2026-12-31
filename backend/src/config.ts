import crypto from 'node:crypto';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl?: string;
  firestoreDatabaseId?: string;
  googleCloudProject?: string;
  jwtSecret: string;
  deviceHmacSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  maxCommandExpirySeconds: number;
  defaultCommandExpirySeconds: number;
  pairingCodeTtlSeconds: number;
  pairingMaxAttempts: number;
  pairingLockoutSeconds: number;
  findCommandCooldownSeconds: number;
  findCommandRateLimitPerHour: number;
  fcmProjectId?: string;
  fcmAccessToken?: string;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const databaseUrl = overrides.databaseUrl ?? process.env.DATABASE_URL;
  const firestoreDatabaseId = overrides.firestoreDatabaseId ?? process.env.FIRESTORE_DATABASE_ID;
  const googleCloudProject = overrides.googleCloudProject ?? process.env.GOOGLE_CLOUD_PROJECT;
  const rawJwt = overrides.jwtSecret ?? process.env.JWT_SECRET;
  const rawHmac = overrides.deviceHmacSecret ?? process.env.DEVICE_HMAC_SECRET;

  const jwtSecret =
    rawJwt !== undefined
      ? rawJwt
      : nodeEnv === 'production' && !databaseUrl
        ? crypto.randomBytes(32).toString('hex')
        : nodeEnv === 'production'
          ? ''
          : 'dev-only-jwt-secret-replace-before-production-deployment';

  const deviceHmacSecret =
    rawHmac !== undefined
      ? rawHmac
      : nodeEnv === 'production' && !databaseUrl
        ? crypto.randomBytes(32).toString('hex')
        : nodeEnv === 'production'
          ? ''
          : 'dev-only-hmac-secret-replace-before-production-deployment';

  if (nodeEnv === 'production' && (jwtSecret.length < 32 || deviceHmacSecret.length < 32)) {
    throw new Error('JWT_SECRET and DEVICE_HMAC_SECRET must be at least 32 characters in production');
  }

  return {
    port: overrides.port ?? intEnv('PORT', 3000),
    nodeEnv,
    databaseUrl,
    firestoreDatabaseId,
    googleCloudProject,
    jwtSecret,
    deviceHmacSecret,
    accessTokenTtlSeconds: overrides.accessTokenTtlSeconds ?? intEnv('ACCESS_TOKEN_TTL_SECONDS', 86400 * 30),
    refreshTokenTtlSeconds: overrides.refreshTokenTtlSeconds ?? intEnv('REFRESH_TOKEN_TTL_SECONDS', 86400 * 180),
    maxCommandExpirySeconds: overrides.maxCommandExpirySeconds ?? intEnv('MAX_COMMAND_EXPIRY_SECONDS', 120),
    defaultCommandExpirySeconds: overrides.defaultCommandExpirySeconds ?? intEnv('DEFAULT_COMMAND_EXPIRY_SECONDS', 60),
    pairingCodeTtlSeconds: overrides.pairingCodeTtlSeconds ?? intEnv('PAIRING_CODE_TTL_SECONDS', 300),
    pairingMaxAttempts: overrides.pairingMaxAttempts ?? intEnv('PAIRING_MAX_ATTEMPTS', 5),
    pairingLockoutSeconds: overrides.pairingLockoutSeconds ?? intEnv('PAIRING_LOCKOUT_SECONDS', 600),
    findCommandCooldownSeconds: overrides.findCommandCooldownSeconds ?? intEnv('FIND_COMMAND_COOLDOWN_SECONDS', 15),
    findCommandRateLimitPerHour: overrides.findCommandRateLimitPerHour ?? intEnv('FIND_COMMAND_RATE_LIMIT_PER_HOUR', 20),
    fcmProjectId: overrides.fcmProjectId ?? process.env.FCM_PROJECT_ID,
    fcmAccessToken: overrides.fcmAccessToken ?? process.env.FCM_ACCESS_TOKEN,
  };
}
