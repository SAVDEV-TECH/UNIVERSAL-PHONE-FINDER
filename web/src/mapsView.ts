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

async function fetchMapsConfig(apiBaseUrl: string): Promise<{ apiKey: string; mapId: string }> {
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

export async function mountLiveDeviceMap(opts: {
  container: HTMLElement;
  alertEl: HTMLElement | null;
  apiBaseUrl: string;
  pins: MapDevicePin[];
  zones: MapZoneCircle[];
}): Promise<void> {
  const { container, alertEl, apiBaseUrl, pins, zones } = opts;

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

  const { apiKey, mapId } = await fetchMapsConfig(apiBaseUrl);
  if (!apiKey) {
    showError('Google Maps API key is not configured on the server (GOOGLE_MAPS_CLIENT_KEY).');
    return;
  }

  try {
    if (!loaderConfigured) {
      setOptions({ key: apiKey, v: 'weekly', language: 'en', region: 'NG' });
      loaderConfigured = true;
    }

    const { Map, InfoWindow, Circle } = (await importLibrary('maps')) as google.maps.MapsLibrary;
    const { AdvancedMarkerElement, PinElement } = (await importLibrary('marker')) as google.maps.MarkerLibrary;
    const { LatLngBounds } = (await importLibrary('core')) as google.maps.CoreLibrary;

    const hasRealTargets = pins.length > 0 || zones.length > 0;
    // Default clean overview (Nigeria) with ZERO fake pins until real GPS is shared
    const first = pins[0]
      ? { lat: pins[0].lat, lng: pins[0].lng }
      : zones[0]
        ? { lat: zones[0].lat, lng: zones[0].lng }
        : { lat: 9.082, lng: 8.6753 };

    container.innerHTML = '';
    const map = new Map(container, {
      center: first,
      zoom: hasRealTargets ? 15 : 6,
      mapId,
      gestureHandling: 'greedy',
      internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
    });

    const infoWindow = new InfoWindow();
    const bounds = new LatLngBounds();

    for (const z of zones) {
      new Circle({
        map,
        center: { lat: z.lat, lng: z.lng },
        radius: z.radiusMeters,
        strokeColor: '#0ea5e9',
        strokeOpacity: 0.9,
        strokeWeight: 2,
        fillColor: '#0ea5e9',
        fillOpacity: 0.14,
      });
      bounds.extend({ lat: z.lat, lng: z.lng });
    }

    for (const p of pins) {
      const pinEl = new PinElement({
        background: p.online ? '#0ea5e9' : '#f43f5e',
        borderColor: p.online ? '#0369a1' : '#9f1239',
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
    }

    if (pins.length + zones.length > 1) {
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
