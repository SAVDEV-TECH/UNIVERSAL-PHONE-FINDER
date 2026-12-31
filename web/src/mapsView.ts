/**
 * Live Interactive Google Maps view for Universal Phone Tracker.
 * Uses official @googlemaps/js-api-loader (setOptions + importLibrary),
 * AdvancedMarkerElement + PinElement, InfoWindow, and Circle geofences.
 * Zero legacy Marker API; zero mocked location data.
 */
import { setOptions, importLibrary } from '@googlemaps/js-api-loader';

export interface MapDevicePin {
  id: string;
  name: string;
  model: string;
  lat: number;
  lng: number;
  online: boolean;
  battery: number | null;
  network: string;
  lastSeenLabel: string;
}

export interface MapZoneCircle {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export interface MapCarRouteOverlay {
  destinationName: string;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  encodedPolyline: string;
  distanceLabel: string;
  durationLabel: string;
}

export interface MapFriendTripOverlay {
  id: string;
  friendName: string;
  tripLabel: string;
  motionState: string;
  speedKmh: number | null;
  batteryPercent: number | null;
  placeNote: string | null;
  lat: number;
  lng: number;
  updatedAtLabel: string;
  trail: Array<{ lat: number; lng: number }>;
}

let mapsConfigPromise: Promise<{ apiKey: string; mapId: string }> | null = null;
let loaderConfigured = false;
let authFailedMessage: string | null = null;

function installAuthFailureHook(onFailure: (msg: string) => void) {
  (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
    authFailedMessage =
      'Google Maps authentication failed (gm_authFailure). Verify HTTP referrer restrictions and Maps JS API quota.';
    onFailure(authFailedMessage);
  };
}

export async function fetchMapsClientKey(apiBaseUrl: string): Promise<{ apiKey: string; mapId: string }> {
  if (!mapsConfigPromise) {
    const base = apiBaseUrl.trim().replace(/\/+$/, '');
    mapsConfigPromise = fetch(`${base}/api/maps-config`)
      .then((r) => (r.ok ? r.json() : { apiKey: '', mapId: 'DEMO_MAP_ID' }))
      .then((d: { apiKey?: string; mapId?: string }) => ({
        apiKey: d.apiKey || '',
        mapId: d.mapId || 'DEMO_MAP_ID',
      }))
      .catch(() => ({ apiKey: '', mapId: 'DEMO_MAP_ID' }));
  }
  return mapsConfigPromise;
}

export function buildMapsEmbedUrl(opts: {
  apiKey: string;
  mode: 'search' | 'directions';
  destination: string;
  origin?: string | null;
  center?: { lat: number; lng: number } | null;
}): string {
  const { apiKey, mode, destination, origin, center } = opts;
  const params = new URLSearchParams();
  params.set('key', apiKey);
  if (mode === 'directions' && origin && origin.trim()) {
    params.set('origin', origin.trim());
    params.set('destination', destination.trim());
    params.set('mode', 'driving');
    params.set('units', 'metric');
    return `https://www.google.com/maps/embed/v1/directions?${params.toString()}`;
  }
  params.set('q', destination.trim());
  if (center) {
    params.set('center', `${center.lat.toFixed(6)},${center.lng.toFixed(6)}`);
    params.set('zoom', '13');
  }
  return `https://www.google.com/maps/embed/v1/search?${params.toString()}`;
}

export function buildGoogleMapsDirectionsLink(destination: string, origin?: string | null): string {
  const params = new URLSearchParams();
  params.set('api', '1');
  params.set('destination', destination.trim());
  params.set('travelmode', 'driving');
  if (origin && origin.trim()) {
    params.set('origin', origin.trim());
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export async function mountLiveDeviceMap(opts: {
  container: HTMLElement;
  alertEl: HTMLElement | null;
  apiBaseUrl: string;
  pins: MapDevicePin[];
  zones: MapZoneCircle[];
  carRoute?: MapCarRouteOverlay | null;
  friendTrips?: MapFriendTripOverlay[];
}): Promise<void> {
  const { container, alertEl, apiBaseUrl, pins, zones, carRoute = null, friendTrips = [] } = opts;

  const showError = (msg: string) => {
    if (alertEl) {
      alertEl.textContent = msg;
      alertEl.style.display = 'block';
    } else {
      container.innerHTML = `<div role="alert" class="banner error">${msg}</div>`;
    }
  };

  installAuthFailureHook(showError);
  if (authFailedMessage) {
    showError(authFailedMessage);
    return;
  }

  const { apiKey, mapId } = await fetchMapsClientKey(apiBaseUrl);
  if (!apiKey) {
    showError('Google Maps API key is not configured on the server (GOOGLE_MAPS_CLIENT_KEY).');
    return;
  }

  try {
    if (!loaderConfigured) {
      setOptions({ key: apiKey, v: 'weekly', language: 'en' });
      loaderConfigured = true;
    }

    const { Map, InfoWindow, Circle, Polyline } = (await importLibrary('maps')) as google.maps.MapsLibrary;
    const { AdvancedMarkerElement, PinElement } = (await importLibrary('marker')) as google.maps.MarkerLibrary;
    const { LatLngBounds } = (await importLibrary('core')) as google.maps.CoreLibrary;

    const hasRealTargets = pins.length > 0 || zones.length > 0 || Boolean(carRoute) || friendTrips.length > 0;
    const first = carRoute
      ? { lat: carRoute.destinationLat, lng: carRoute.destinationLng }
      : friendTrips[0]
        ? { lat: friendTrips[0].lat, lng: friendTrips[0].lng }
        : pins[0]
          ? { lat: pins[0].lat, lng: pins[0].lng }
          : zones[0]
            ? { lat: zones[0].lat, lng: zones[0].lng }
            : { lat: 15.0, lng: 15.0 };

    container.innerHTML = '';
    const map = new Map(container, {
      center: first,
      zoom: hasRealTargets ? 14 : 2,
      mapId,
      gestureHandling: 'greedy',
      internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
    });

    const infoWindow = new InfoWindow();
    const bounds = new LatLngBounds();
    let plottedPoints = 0;

    for (const z of zones) {
      new Circle({
        map,
        center: { lat: z.lat, lng: z.lng },
        radius: z.radiusMeters,
        strokeColor: '#d4af37',
        strokeOpacity: 0.9,
        strokeWeight: 2,
        fillColor: '#d4af37',
        fillOpacity: 0.14,
      });
      bounds.extend({ lat: z.lat, lng: z.lng });
      plottedPoints++;
    }

    for (const p of pins) {
      const pinEl = new PinElement({
        background: p.online ? '#0ea5e9' : '#f43f5e',
        borderColor: p.online ? '#d4af37' : '#9f1239',
        glyphColor: '#ffffff',
        glyphText: p.name.slice(0, 1).toUpperCase(),
      });
      const marker = new AdvancedMarkerElement({
        map,
        position: { lat: p.lat, lng: p.lng },
        title: p.name,
        content: pinEl,
      });
      marker.addListener('click', () => {
        const div = document.createElement('div');
        div.style.color = '#0f172a';
        div.style.fontFamily = 'Inter, sans-serif';
        div.style.fontSize = '13px';
        div.style.lineHeight = '1.45';
        const mapsLink = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.lat},${p.lng}`)}`;
        div.innerHTML = `
          <strong>${p.name.replaceAll('<', '&lt;')}</strong><br/>
          <span>${p.model.replaceAll('<', '&lt;')}</span><br/>
          <span>Status: <b>${p.online ? 'Online (Live)' : 'Offline (Last Known)'}</b></span><br/>
          <span>Battery: ${p.battery !== null ? `${p.battery}%` : 'N/A'} • ${p.network.replaceAll('<', '&lt;')}</span><br/>
          <span style="font-size:11px;color:#475569;">Updated: ${p.lastSeenLabel.replaceAll('<', '&lt;')}</span><br/>
          <a href="${mapsLink}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;color:#0284c7;font-weight:700;text-decoration:none;">Open Directions in Google Maps &rarr;</a>
        `;
        infoWindow.setContent(div);
        infoWindow.open({ map, anchor: marker });
      });
      bounds.extend({ lat: p.lat, lng: p.lng });
      plottedPoints++;
    }

    // Active Car & Travel Driving Route Polyline + Gold Destination Pin
    if (carRoute) {
      if (carRoute.encodedPolyline) {
        const geom = (await importLibrary('geometry')) as google.maps.GeometryLibrary;
        const decoded = geom.encoding.decodePath(carRoute.encodedPolyline);
        new Polyline({
          path: decoded,
          map,
          strokeColor: '#e8c367',
          strokeOpacity: 0.95,
          strokeWeight: 5,
        });
        for (const pt of decoded) {
          bounds.extend(pt);
        }
        plottedPoints += 2;
      }
      const destPin = new PinElement({
        background: '#d4af37',
        borderColor: '#78530a',
        glyphColor: '#070b14',
        glyphText: '★',
      });
      const destMarker = new AdvancedMarkerElement({
        map,
        position: { lat: carRoute.destinationLat, lng: carRoute.destinationLng },
        title: carRoute.destinationName,
        content: destPin,
      });
      destMarker.addListener('click', () => {
        const div = document.createElement('div');
        div.style.color = '#0f172a';
        div.style.fontFamily = 'Inter, sans-serif';
        div.style.fontSize = '13px';
        const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${carRoute.destinationLat},${carRoute.destinationLng}`)}&travelmode=driving`;
        div.innerHTML = `
          <strong>${carRoute.destinationName.replaceAll('<', '&lt;')}</strong><br/>
          <span>${carRoute.destinationAddress.replaceAll('<', '&lt;')}</span><br/>
          <span><b>${carRoute.distanceLabel}</b> • ETA <b>${carRoute.durationLabel}</b></span><br/>
          <a href="${navUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;color:#0284c7;font-weight:700;text-decoration:none;">Start Turn-by-Turn Car Navigation &rarr;</a>
        `;
        infoWindow.setContent(div);
        infoWindow.open({ map, anchor: destMarker });
      });
      bounds.extend({ lat: carRoute.destinationLat, lng: carRoute.destinationLng });
      plottedPoints++;
    }

    // Consent-Based Live Friend / Moving-Vehicle Pins + Road Breadcrumb Trails
    for (const ft of friendTrips) {
      if (ft.trail.length >= 2) {
        new Polyline({
          path: ft.trail,
          map,
          strokeColor: '#38bdf8',
          strokeOpacity: 0.9,
          strokeWeight: 4,
        });
        for (const pt of ft.trail) bounds.extend(pt);
      }
      const friendPin = new PinElement({
        background: '#10b981',
        borderColor: '#d4af37',
        glyphColor: '#ffffff',
        glyphText: ft.friendName.slice(0, 1).toUpperCase(),
      });
      const marker = new AdvancedMarkerElement({
        map,
        position: { lat: ft.lat, lng: ft.lng },
        title: `${ft.friendName} (${ft.motionState})`,
        content: friendPin,
      });
      marker.addListener('click', () => {
        const div = document.createElement('div');
        div.style.color = '#0f172a';
        div.style.fontFamily = 'Inter, sans-serif';
        div.style.fontSize = '13px';
        div.style.lineHeight = '1.45';
        const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${ft.lat},${ft.lng}`)}&travelmode=driving`;
        div.innerHTML = `
          <strong>${ft.friendName.replaceAll('<', '&lt;')} — Live Friend</strong><br/>
          <span><b>${ft.motionState.replaceAll('<', '&lt;')}</b></span><br/>
          ${ft.placeNote ? `<span>Note: ${ft.placeNote.replaceAll('<', '&lt;')}</span><br/>` : ''}
          <span>Battery: ${ft.batteryPercent !== null ? `${ft.batteryPercent}%` : 'N/A'} • Updated: ${ft.updatedAtLabel.replaceAll('<', '&lt;')}</span><br/>
          <a href="${navUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;color:#0284c7;font-weight:700;text-decoration:none;">Navigate to ${ft.friendName.replaceAll('<', '&lt;')} &rarr;</a>
        `;
        infoWindow.setContent(div);
        infoWindow.open({ map, anchor: marker });
      });
      bounds.extend({ lat: ft.lat, lng: ft.lng });
      plottedPoints++;
    }

    if (plottedPoints > 1) {
      map.fitBounds(bounds, 56);
    }
  } catch (err) {
    showError(
      err instanceof Error
        ? `Google Maps failed to load: ${err.message}`
        : 'Google Maps failed to load. Check network connection and API key restrictions.',
    );
  }
}
