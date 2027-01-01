import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { AppConfig } from '../config.js';
import type { Repository } from '../store/repository.js';
import { hashPassword, signJwt, verifyJwt, verifyPassword } from '../auth/crypto.js';

const credentialsSchema = z.object({
  email_or_phone: z.string().trim().min(3).max(160),
  password: z.string().min(8).max(128),
});

const refreshSchema = z.object({
  refresh_token: z.string().min(10),
});

const googleAuthSchema = z.object({
  id_token: z.string().min(20),
});

function getFirebaseAdminAuth(projectId: string) {
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

export function createAuthRouter(config: AppConfig, repo: Repository, now: () => number): Router {
  const router = Router();

  router.post('/google', async (req, res, next) => {
    try {
      const body = googleAuthSchema.parse(req.body);
      const projectId = config.googleCloudProject || process.env.GOOGLE_CLOUD_PROJECT || 'witty-gauge-8skhn';
      let decoded: { email?: string; name?: string; picture?: string; uid?: string };
      try {
        decoded = await getFirebaseAdminAuth(projectId).verifyIdToken(body.id_token);
      } catch {
        res.status(401).json({ error: 'invalid_google_token', message: 'Google Sign-In verification failed. Please try again.' });
        return;
      }

      const email = decoded.email?.trim().toLowerCase();
      if (!email) {
        res.status(400).json({ error: 'missing_email', message: 'Google account did not return an email address.' });
        return;
      }

      const nowMs = now();
      const nowIso = new Date(nowMs).toISOString();
      let user = await repo.findUserByEmailOrPhone(email);
      if (!user) {
        const randomSecret = crypto.randomBytes(24).toString('hex');
        user = await repo.createUser(email, hashPassword(randomSecret), nowIso);
      }
      if (user.status !== 'active') {
        res.status(401).json({ error: 'unauthorized', message: 'Account inactive or deleted' });
        return;
      }

      const nextDisplayName = user.display_name || decoded.name?.trim() || email.split('@')[0];
      const nextAvatar = user.avatar_data_url || decoded.picture || null;
      if (nextDisplayName !== user.display_name || nextAvatar !== user.avatar_data_url) {
        const updated = await repo.updateUserProfile(user.id, {
          displayName: nextDisplayName,
          avatarDataUrl: nextAvatar,
        });
        if (updated) user = updated;
      }

      const accessToken = signJwt(user.id, 'access', config.accessTokenTtlSeconds, config.jwtSecret, nowMs);
      const refreshToken = signJwt(user.id, 'refresh', config.refreshTokenTtlSeconds, config.jwtSecret, nowMs);
      res.status(200).json({
        user: {
          id: user.id,
          email_or_phone: user.email_or_phone,
          display_name: user.display_name ?? nextDisplayName,
          avatar_data_url: user.avatar_data_url ?? nextAvatar,
          status: user.status,
          created_at: user.created_at,
        },
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: config.accessTokenTtlSeconds,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/register', async (req, res, next) => {
    try {
      const body = credentialsSchema.parse(req.body);
      const nowMs = now();
      const passwordHash = hashPassword(body.password);
      try {
        const user = await repo.createUser(body.email_or_phone, passwordHash, new Date(nowMs).toISOString());
        const accessToken = signJwt(user.id, 'access', config.accessTokenTtlSeconds, config.jwtSecret, nowMs);
        const refreshToken = signJwt(user.id, 'refresh', config.refreshTokenTtlSeconds, config.jwtSecret, nowMs);
        res.status(201).json({
          user: {
            id: user.id,
            email_or_phone: user.email_or_phone,
            display_name: user.display_name ?? null,
            avatar_data_url: user.avatar_data_url ?? null,
            status: user.status,
            created_at: user.created_at,
          },
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_in: config.accessTokenTtlSeconds,
        });
      } catch (err) {
        if (err instanceof Error && err.message === 'USER_ALREADY_EXISTS') {
          res.status(409).json({ error: 'account_exists', message: 'An account with this identifier already exists' });
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const body = credentialsSchema.parse(req.body);
      const user = await repo.findUserByEmailOrPhone(body.email_or_phone);
      if (!user || user.status !== 'active' || !verifyPassword(body.password, user.password_hash)) {
        res.status(401).json({ error: 'invalid_credentials', message: 'Invalid credentials' });
        return;
      }
      const nowMs = now();
      const accessToken = signJwt(user.id, 'access', config.accessTokenTtlSeconds, config.jwtSecret, nowMs);
      const refreshToken = signJwt(user.id, 'refresh', config.refreshTokenTtlSeconds, config.jwtSecret, nowMs);
      res.status(200).json({
        user: {
          id: user.id,
          email_or_phone: user.email_or_phone,
          display_name: user.display_name ?? null,
          avatar_data_url: user.avatar_data_url ?? null,
          status: user.status,
          created_at: user.created_at,
        },
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: config.accessTokenTtlSeconds,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', async (req, res, next) => {
    try {
      const body = refreshSchema.parse(req.body);
      const nowMs = now();
      const payload = verifyJwt(body.refresh_token, config.jwtSecret, 'refresh', nowMs);
      if (!payload) {
        res.status(401).json({ error: 'invalid_token', message: 'Invalid or expired refresh token' });
        return;
      }
      const user = await repo.findUserById(payload.sub);
      if (!user || user.status !== 'active') {
        res.status(401).json({ error: 'unauthorized', message: 'Account inactive or deleted' });
        return;
      }
      const accessToken = signJwt(user.id, 'access', config.accessTokenTtlSeconds, config.jwtSecret, nowMs);
      const refreshToken = signJwt(user.id, 'refresh', config.refreshTokenTtlSeconds, config.jwtSecret, nowMs);
      res.status(200).json({
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: config.accessTokenTtlSeconds,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
