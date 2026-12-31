import { Router, type Response } from 'express';

const TRAVEL_MODES = new Set(['DRIVE', 'WALK', 'BICYCLE', 'TRANSIT', 'TWO_WHEELER']);
const MODE_ALIAS: Record<string, string> = {
  DRIVING: 'DRIVE',
  WALKING: 'WALK',
  BICYCLING: 'BICYCLE',
};
const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,256}$/;

function toLatLng(input: unknown): { latitude: number; longitude: number } | null {
  if (!input || typeof input !== 'object') return null;
  const c = input as Record<string, unknown>;
  const latitude = Number(c.latitude ?? c.lat);
  const longitude = Number(c.longitude ?? c.lng);
  if (
    Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180
  ) {
    return { latitude, longitude };
  }
  return null;
}

function toWaypoint(w: unknown): Record<string, unknown> | null {
  if (typeof w === 'string' && w.trim() && w.length <= 300) {
    return { address: w.trim() };
  }
  if (w && typeof w === 'object') {
    const obj = w as Record<string, unknown>;
    const rawPlaceId = typeof obj.placeId === 'string' ? obj.placeId.replace(/^places\//, '') : '';
    if (PLACE_ID_RE.test(rawPlaceId)) {
      return { placeId: rawPlaceId };
    }
    const latLng = toLatLng(obj);
    if (latLng) return { location: { latLng } };
  }
  return null;
}

async function forwardMaps(
  res: Response,
  opts: { url: string; fieldMask?: string; body?: Record<string, unknown> },
) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'Google Maps Server Key (GOOGLE_MAPS_API_KEY) is not configured on the server yet.',
    });
  }
  try {
    const headers: Record<string, string> = {
      'X-Goog-Api-Key': apiKey,
    };
    if (opts.body) headers['Content-Type'] = 'application/json';
    if (opts.fieldMask) headers['X-Goog-FieldMask'] = opts.fieldMask;

    const resp = await fetch(opts.url, {
      method: opts.body ? 'POST' : 'GET',
      headers,
      ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      const errObj = data.error as { message?: string } | undefined;
      return res.status(resp.status).json({
        error: errObj?.message ?? 'Google Maps API request failed.',
      });
    }
    return res.status(200).json(data);
  } catch {
    return res.status(502).json({ error: 'Unable to reach Google Maps API.' });
  }
}

export function createMapsProxyRouter() {
  const router = Router();

  // Places API (New): search any destination worldwide (cities, hotels, offices, airports)
  router.post('/places/search', (req, res) => {
    const textQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!textQuery || textQuery.length > 200) {
      return res.status(400).json({ error: 'Destination query (1-200 characters) is required.' });
    }
    const radius = Math.min(Math.max(Number(req.body?.radiusMeters) || 25000, 1), 50000);
    const center = toLatLng(req.body?.center);
    return forwardMaps(res, {
      url: 'https://places.googleapis.com/v1/places:searchText',
      fieldMask: 'places.id,places.displayName,places.formattedAddress,places.location',
      body: {
        textQuery,
        pageSize: 8,
        ...(center ? { locationBias: { circle: { center, radius } } } : {}),
      },
    });
  });

  // Routes API: compute real driving / travel route + encoded polyline + ETA
  router.post('/routes', (req, res) => {
    const origin = toWaypoint(req.body?.origin);
    const destination = toWaypoint(req.body?.destination);
    const rawMode =
      req.body?.travelMode === undefined
        ? 'DRIVE'
        : typeof req.body.travelMode === 'string'
          ? req.body.travelMode.toUpperCase()
          : '';
    const travelMode = MODE_ALIAS[rawMode] ?? rawMode;
    if (!origin || !destination || !TRAVEL_MODES.has(travelMode)) {
      return res.status(400).json({ error: 'Valid origin, destination, and travelMode are required.' });
    }
    return forwardMaps(res, {
      url: 'https://routes.googleapis.com/directions/v2:computeRoutes',
      fieldMask: 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.viewport',
      body: { origin, destination, travelMode },
    });
  });

  return router;
}
