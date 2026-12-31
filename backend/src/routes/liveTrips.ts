import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { Firestore } from '@google-cloud/firestore';
import type { AuthenticatedRequest } from '../auth/middleware.js';

export interface LiveTripPoint {
  lat: number;
  lng: number;
  accuracy_meters: number;
  speed_kmh: number | null;
  heading_deg: number | null;
  captured_at: string;
}

export interface LiveTripSession {
  id: string;
  owner_user_id: string;
  owner_name: string;
  friend_name: string;
  trip_label: string;
  share_token: string;
  status: 'pending_consent' | 'sharing' | 'stopped' | 'expired';
  consent_granted_at: string | null;
  created_at: string;
  expires_at: string;
  updated_at: string;
  latest_lat: number | null;
  latest_lng: number | null;
  latest_accuracy_meters: number | null;
  latest_speed_kmh: number | null;
  latest_heading_deg: number | null;
  motion_state: string;
  battery_percent: number | null;
  place_note: string | null;
  trail: LiveTripPoint[];
}

class LiveTripStore {
  private readonly mem = new Map<string, LiveTripSession>();
  private readonly db: Firestore | null;

  constructor(firestoreDbId?: string) {
    if (firestoreDbId) {
      this.db = new Firestore({
        projectId: process.env.GOOGLE_CLOUD_PROJECT || undefined,
        databaseId: firestoreDbId,
        ignoreUndefinedProperties: true,
      });
    } else {
      this.db = null;
    }
  }

  async save(trip: LiveTripSession): Promise<void> {
    if (this.db) {
      await this.db.collection('live_trips').doc(trip.id).set(trip);
    } else {
      this.mem.set(trip.id, trip);
    }
  }

  async listByOwner(ownerUserId: string): Promise<LiveTripSession[]> {
    if (this.db) {
      const snap = await this.db
        .collection('live_trips')
        .where('owner_user_id', '==', ownerUserId)
        .get();
      return snap.docs
        .map((d) => d.data() as LiveTripSession)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    }
    return [...this.mem.values()]
      .filter((t) => t.owner_user_id === ownerUserId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }

  async findById(id: string): Promise<LiveTripSession | null> {
    if (this.db) {
      const doc = await this.db.collection('live_trips').doc(id).get();
      return doc.exists ? (doc.data() as LiveTripSession) : null;
    }
    return this.mem.get(id) ?? null;
  }

  async findByToken(token: string): Promise<LiveTripSession | null> {
    if (this.db) {
      const snap = await this.db
        .collection('live_trips')
        .where('share_token', '==', token)
        .limit(1)
        .get();
      return snap.empty ? null : (snap.docs[0].data() as LiveTripSession);
    }
    for (const trip of this.mem.values()) {
      if (trip.share_token === token) return trip;
    }
    return null;
  }

  async deleteById(id: string): Promise<void> {
    if (this.db) {
      await this.db.collection('live_trips').doc(id).delete();
    } else {
      this.mem.delete(id);
    }
  }
}

function classifyMotion(speedKmh: number | null): string {
  if (speedKmh === null || !Number.isFinite(speedKmh)) return 'Location Shared';
  if (speedKmh >= 10) return `Moving in Vehicle (${Math.round(speedKmh)} km/h)`;
  if (speedKmh >= 2.5) return `Walking / Moving (${Math.round(speedKmh)} km/h)`;
  return 'Stationary (Hotel / Office / Stopped)';
}

function normalizeStatus(trip: LiveTripSession, nowMs: number): LiveTripSession {
  if (trip.status !== 'stopped' && Date.parse(trip.expires_at) <= nowMs) {
    return { ...trip, status: 'expired' };
  }
  return trip;
}

export function createLiveTripsRouter(requireAuth: RequestHandler, now: () => number, firestoreDbId?: string) {
  const router = Router();
  const store = new LiveTripStore(firestoreDbId);

  // --- Owner Endpoints (authenticated) ---
  router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.userId!;
      const nowMs = now();
      const trips = (await store.listByOwner(userId)).map((t) => normalizeStatus(t, nowMs));
      res.status(200).json({ trips });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.userId!;
      const friendName = String(req.body?.friend_name ?? '').trim().slice(0, 80);
      const tripLabel = String(req.body?.trip_label ?? 'Live Call / Travel Share').trim().slice(0, 120);
      const ownerName = String(req.body?.owner_name ?? 'Lematinho').trim().slice(0, 60) || 'Lematinho';
      const expiresMins = Math.min(Math.max(Number(req.body?.expires_in_minutes) || 120, 15), 720);

      if (!friendName) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'friend_name is required' });
      }

      const nowMs = now();
      const nowIso = new Date(nowMs).toISOString();
      const trip: LiveTripSession = {
        id: crypto.randomUUID(),
        owner_user_id: userId,
        owner_name: ownerName,
        friend_name: friendName,
        trip_label: tripLabel || 'Live Call / Travel Share',
        share_token: crypto.randomBytes(18).toString('base64url'),
        status: 'pending_consent',
        consent_granted_at: null,
        created_at: nowIso,
        expires_at: new Date(nowMs + expiresMins * 60_000).toISOString(),
        updated_at: nowIso,
        latest_lat: null,
        latest_lng: null,
        latest_accuracy_meters: null,
        latest_speed_kmh: null,
        latest_heading_deg: null,
        motion_state: 'Waiting for friend to tap Share Location',
        battery_percent: null,
        place_note: null,
        trail: [],
      };
      await store.save(trip);
      return res.status(201).json({ trip });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.userId!;
      const trip = await store.findById(String(req.params.id));
      if (!trip || trip.owner_user_id !== userId) {
        return res.status(404).json({ error: 'NOT_FOUND', message: 'Live tracking session not found' });
      }
      await store.deleteById(trip.id);
      return res.status(200).json({ deleted: true, id: trip.id });
    } catch (err) {
      return next(err);
    }
  });

  // --- Friend Public Consent Endpoints (no login required, gated by secret share_token) ---
  router.get('/public/:token', async (req, res, next) => {
    try {
      const found = await store.findByToken(String(req.params.token));
      if (!found) {
        return res.status(404).json({ error: 'NOT_FOUND', message: 'Tracking link not found or revoked' });
      }
      const trip = normalizeStatus(found, now());
      return res.status(200).json({
        trip: {
          id: trip.id,
          owner_name: trip.owner_name,
          friend_name: trip.friend_name,
          trip_label: trip.trip_label,
          status: trip.status,
          expires_at: trip.expires_at,
          updated_at: trip.updated_at,
          motion_state: trip.motion_state,
          latest_lat: trip.latest_lat,
          latest_lng: trip.latest_lng,
          latest_speed_kmh: trip.latest_speed_kmh,
          place_note: trip.place_note,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/public/:token/ping', async (req, res, next) => {
    try {
      const found = await store.findByToken(String(req.params.token));
      if (!found) {
        return res.status(404).json({ error: 'NOT_FOUND', message: 'Tracking link not found or revoked' });
      }
      const nowMs = now();
      const trip = normalizeStatus(found, nowMs);
      if (trip.status === 'expired' || trip.status === 'stopped') {
        return res.status(410).json({ error: 'TRIP_CLOSED', message: `Live tracking link is ${trip.status}.` });
      }
      if (req.body?.consent_granted !== true) {
        return res.status(400).json({
          error: 'CONSENT_REQUIRED',
          message: 'Explicit friend consent (consent_granted: true) is required to share live location.',
        });
      }
      const lat = Number(req.body?.latitude);
      const lng = Number(req.body?.longitude);
      if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Valid GPS latitude and longitude are required.' });
      }
      const accuracy = Math.max(1, Math.min(50000, Math.round(Number(req.body?.accuracy_meters) || 25)));
      const rawSpeed = req.body?.speed_kmh;
      const speedKmh =
        rawSpeed !== undefined && rawSpeed !== null && Number.isFinite(Number(rawSpeed))
          ? Math.max(0, Math.min(400, Number(rawSpeed)))
          : null;
      const rawHeading = req.body?.heading_deg;
      const headingDeg =
        rawHeading !== undefined && rawHeading !== null && Number.isFinite(Number(rawHeading))
          ? ((Number(rawHeading) % 360) + 360) % 360
          : null;
      const rawBatt = req.body?.battery_percent;
      const batteryPct =
        rawBatt !== undefined && rawBatt !== null && Number.isFinite(Number(rawBatt))
          ? Math.max(0, Math.min(100, Math.round(Number(rawBatt))))
          : trip.battery_percent;
      const placeNote =
        typeof req.body?.place_note === 'string' && req.body.place_note.trim()
          ? req.body.place_note.trim().slice(0, 120)
          : trip.place_note;

      const nowIso = new Date(nowMs).toISOString();
      const pt: LiveTripPoint = {
        lat,
        lng,
        accuracy_meters: accuracy,
        speed_kmh: speedKmh,
        heading_deg: headingDeg,
        captured_at: nowIso,
      };
      const updatedTrail = [...trip.trail, pt].slice(-40);
      const updated: LiveTripSession = {
        ...trip,
        status: 'sharing',
        consent_granted_at: trip.consent_granted_at ?? nowIso,
        updated_at: nowIso,
        latest_lat: lat,
        latest_lng: lng,
        latest_accuracy_meters: accuracy,
        latest_speed_kmh: speedKmh,
        latest_heading_deg: headingDeg,
        motion_state: classifyMotion(speedKmh),
        battery_percent: batteryPct,
        place_note: placeNote,
        trail: updatedTrail,
      };
      await store.save(updated);
      return res.status(200).json({
        ok: true,
        status: updated.status,
        motion_state: updated.motion_state,
        updated_at: updated.updated_at,
        trail_count: updated.trail.length,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/public/:token/stop', async (req, res, next) => {
    try {
      const found = await store.findByToken(String(req.params.token));
      if (!found) {
        return res.status(404).json({ error: 'NOT_FOUND', message: 'Tracking link not found' });
      }
      const nowIso = new Date(now()).toISOString();
      const stopped: LiveTripSession = {
        ...found,
        status: 'stopped',
        updated_at: nowIso,
        motion_state: 'Friend stopped sharing location',
      };
      await store.save(stopped);
      return res.status(200).json({ ok: true, status: 'stopped' });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
