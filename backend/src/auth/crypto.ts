import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const actual = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function sha256Hex(value: string, secret?: string): string {
  if (secret) {
    return crypto.createHmac('sha256', secret).update(value).digest('hex');
  }
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generates an unambiguous 8-character pairing code (e.g. "K7M4-Q9P2") using CSPRNG.
 */
export function generatePairingCode(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += alphabet[bytes[i] % alphabet.length];
  }
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export function normalizePairingCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function generateDeviceSecret(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function signDeviceAck(commandId: string, deviceId: string, deviceSecret: string): string {
  return crypto
    .createHmac('sha256', deviceSecret)
    .update(`ack:${commandId}:${deviceId}`)
    .digest('hex');
}

// Compact HS256 JWT implementation using Node's native crypto module
export interface JwtPayload {
  sub: string;
  typ: 'access' | 'refresh';
  iat: number;
  exp: number;
  jti: string;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export function signJwt(
  subject: string,
  typ: 'access' | 'refresh',
  ttlSeconds: number,
  secret: string,
  nowMs: number = Date.now(),
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const iat = Math.floor(nowMs / 1000);
  const payloadObj: JwtPayload = {
    sub: subject,
    typ,
    iat,
    exp: iat + ttlSeconds,
    jti: crypto.randomUUID(),
  };
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const data = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyJwt(
  token: string,
  secret: string,
  expectedType: 'access' | 'refresh',
  nowMs: number = Date.now(),
): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const data = `${header}.${payload}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as JwtPayload;
    if (parsed.typ !== expectedType) return null;
    if (!parsed.sub || typeof parsed.exp !== 'number') return null;
    if (Math.floor(nowMs / 1000) >= parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
