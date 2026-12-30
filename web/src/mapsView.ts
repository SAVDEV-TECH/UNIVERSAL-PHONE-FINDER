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

  if (pins.length === 0 && zones.length === 0) {
    container.innerHTML = `
      <div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;gap:8px;color:var(--text-muted);">
        <div style="font-size:15px;font-weight:700;color:var(--text);">No Real GPS Coordinates Shared Yet</div>
        <div style="font-size:13px;max-width:420px;">
          Universal Phone Tracker never shows fake locations. Tap <strong>Share Real GPS Now</strong> or turn on <strong>Live GPS Watch</strong> to plot your real devices on Google Maps.
        </div>
      </div>
    `;
    return;
  }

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

    const first = pins[0]
      ? { lat: pins[0].lat, lng: pins[0].lng }
      : { lat: zones[0].lat, lng: zones[0].lng };

    container.innerHTML = '';
    const map = new Map(container, {
      center: first,
      zoom: 14,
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
        strokeColor: '#22d3ee',
        strokeOpacity: 0.9,
        strokeWeight: 2,
        fillColor: '#22d3ee',
        fillOpacity: 0.14,
      });
      bounds.extend({ lat: z.lat, lng: z.lng });
    }

    for (const p of pins) {
      const pinEl = new PinElement({
        background: p.online ? '#06b6d4' : '#f43f5e',
        borderColor: p.online ? '#0e7490' : '#9f1239',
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
        div.innerHTML = `
          <strong>${p.name.replaceAll('<', '&lt;')}</strong><br/>
          <span>${p.model.replaceAll('<', '&lt;')}</span><br/>
          <span>Status: <b>${p.online ? 'Online' : 'Offline (Last Known)'}</b></span><br/>
          <span>Battery: ${p.battery !== null ? `${p.battery}%` : 'N/A'} • ${p.network.replaceAll('<', '&lt;')}</span><br/>
          <span style="font-size:11px;color:#475569;">Last seen: ${p.lastSeenLabel.replaceAll('<', '&lt;')}</span>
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
