import { CompanionApi, type PublicLiveTripDto } from './api.js';
import { ScreenWakeLockController } from './deviceRuntime.js';

export function getFriendTrackTokenFromUrl(): string | null {
  try {
    const token = new URLSearchParams(window.location.search).get('track')?.trim() ?? '';
    return token.length >= 12 ? token : null;
  } catch {
    return null;
  }
}

export function formatRouteDistance(meters?: number): string {
  if (!meters || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatRouteDuration(durationStr?: string): string {
  if (!durationStr) return '—';
  const secs = Number(durationStr.replace(/s$/i, ''));
  if (!Number.isFinite(secs) || secs <= 0) return durationStr;
  const totalMins = Math.max(1, Math.round(secs / 60));
  if (totalMins < 60) return `${totalMins} min`;
  const hrs = Math.floor(totalMins / 60);
  const rem = totalMins % 60;
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

function esc(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Dedicated zero-login Consent Screen opened when a friend taps a Live Tracking Link
 * (e.g. https://universal-phone-tracker.cloud.run/?track=<token>) while on a call,
 * riding in a car/motor, or at a hotel/office.
 */
export function mountFriendConsentShareApp(rootEl: HTMLElement, shareToken: string) {
  const apiBase = window.location.origin;
  const wakeLock = new ScreenWakeLockController();
  let trip: PublicLiveTripDto | null = null;
  let errorMsg = '';
  let statusMsg = '';
  let sharing = false;
  let watchId: number | null = null;
  let lastPingMs = 0;
  let latestSpeedKmh: number | null = null;
  let latestCoords: { lat: number; lng: number; acc: number } | null = null;
  let placeNote = '';

  const stopWatch = () => {
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    void wakeLock.release();
    sharing = false;
  };

  const readBatteryPct = async (): Promise<number | null> => {
    try {
      const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number }> };
      if (!nav.getBattery) return null;
      const b = await nav.getBattery();
      return Math.round(b.level * 100);
    } catch {
      return null;
    }
  };

  const sendPing = async (pos: GeolocationPosition) => {
    const nowMs = Date.now();
    if (nowMs - lastPingMs < 4000) return;
    lastPingMs = nowMs;
    const lat = Number(pos.coords.latitude.toFixed(6));
    const lng = Number(pos.coords.longitude.toFixed(6));
    const acc = Math.max(1, Math.round(pos.coords.accuracy || 20));
    const speedKmh =
      pos.coords.speed !== null && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0
        ? Number((pos.coords.speed * 3.6).toFixed(1))
        : 0;
    const heading =
      pos.coords.heading !== null && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null;
    latestSpeedKmh = speedKmh;
    latestCoords = { lat, lng, acc };
    const battery = await readBatteryPct();
    try {
      const res = await CompanionApi.pingPublicLiveTrip(apiBase, shareToken, {
        consent_granted: true,
        latitude: lat,
        longitude: lng,
        accuracy_meters: acc,
        speed_kmh: speedKmh,
        heading_deg: heading,
        battery_percent: battery,
        place_note: placeNote.trim() || undefined,
      });
      statusMsg = `Live sharing active • ${res.motion_state} (${res.trail_count} road points sent)`;
      errorMsg = '';
      renderView();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Unable to send live GPS update.';
      if (errorMsg.toLowerCase().includes('stopped') || errorMsg.toLowerCase().includes('expired')) {
        stopWatch();
      }
      renderView();
    }
  };

  const renderView = () => {
    const closed = trip?.status === 'stopped' || trip?.status === 'expired';
    rootEl.innerHTML = `
      <div class="friend-share-shell">
        <div class="row" style="margin-bottom:14px;">
          <img class="brand-mark" src="./icon-192.png?v=8.0" alt="Universal Phone Tracker" width="42" height="42" />
          <div>
            <div class="card-eyebrow" style="color:var(--gold);">UNIVERSAL PHONE TRACKER • LIVE TRIP</div>
            <h2 style="margin:0;font-size:20px;">Consent-Based Live Location</h2>
          </div>
        </div>

        ${errorMsg ? `<div class="banner error" style="margin-bottom:12px;">${esc(errorMsg)}</div>` : ''}
        ${statusMsg ? `<div class="banner ok" style="margin-bottom:12px;">${esc(statusMsg)}</div>` : ''}

        ${
          !trip
            ? `<div class="muted">Loading live tracking invite...</div>`
            : closed
              ? `
                <p>This live tracking link from <strong>${esc(trip.owner_name)}</strong> is now <strong>${esc(trip.status)}</strong>. Your location is no longer being shared.</p>
                <a class="btn" href="/" style="display:inline-block;margin-top:10px;">Open Universal Phone Tracker</a>
              `
              : `
                <p style="margin-top:0;">
                  <strong>${esc(trip.owner_name)}</strong> invited <strong>${esc(trip.friend_name)}</strong> to share live GPS location
                  (<em>${esc(trip.trip_label)}</em>).
                </p>
                <p class="muted" style="font-size:13px;">
                  Your location is <strong>never</strong> shared until you tap the button below, and you can tap <strong>Stop Sharing</strong> at any second.
                </p>

                <div style="margin:14px 0;">
                  <label class="muted" for="friend-place-note" style="display:block;font-size:12px;margin-bottom:4px;">Optional note (e.g. "In car heading to Ikeja" or "At Eko Hotel"):</label>
                  <input id="friend-place-note" type="text" maxlength="120" value="${esc(placeNote)}" placeholder="Where are you or where are you heading?" style="width:100%;" />
                </div>

                ${
                  sharing && latestCoords
                    ? `
                      <div class="car-hud-strip">
                        <div class="car-hud-box">
                          <div class="hud-label">LIVE SPEED</div>
                          <div class="hud-val">${latestSpeedKmh !== null ? `${Math.round(latestSpeedKmh)} km/h` : '0 km/h'}</div>
                        </div>
                        <div class="car-hud-box">
                          <div class="hud-label">GPS ACCURACY</div>
                          <div class="hud-val">&plusmn;${latestCoords.acc} m</div>
                        </div>
                      </div>
                    `
                    : ''
                }

                <div class="row" style="margin-top:14px;flex-wrap:wrap;">
                  ${
                    !sharing
                      ? `<button type="button" id="btn-friend-start-share" class="btn" style="flex:1;">Start Sharing My Live Location</button>`
                      : `<button type="button" id="btn-friend-stop-share" class="btn btn-danger" style="flex:1;">Stop Sharing Location Now</button>`
                  }
                </div>
              `
        }
      </div>
    `;

    const noteEl = document.getElementById('friend-place-note') as HTMLInputElement | null;
    noteEl?.addEventListener('input', () => {
      placeNote = noteEl.value;
    });

    document.getElementById('btn-friend-start-share')?.addEventListener('click', () => {
      if (!navigator.geolocation) {
        errorMsg = 'GPS Geolocation is not supported in this browser.';
        renderView();
        return;
      }
      sharing = true;
      errorMsg = '';
      statusMsg = 'Connecting to GPS satellites...';
      void wakeLock.acquire();
      renderView();
      watchId = navigator.geolocation.watchPosition(
        (pos) => void sendPing(pos),
        (err) => {
          errorMsg = `GPS error: ${err.message}. Please allow Location permission in your browser.`;
          stopWatch();
          renderView();
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    });

    document.getElementById('btn-friend-stop-share')?.addEventListener('click', async () => {
      stopWatch();
      try {
        await CompanionApi.stopPublicLiveTrip(apiBase, shareToken);
        if (trip) trip = { ...trip, status: 'stopped' };
        statusMsg = 'Stopped sharing your location immediately.';
      } catch {
        statusMsg = 'Stopped local GPS sharing.';
      }
      renderView();
    });
  };

  renderView();
  void CompanionApi.getPublicLiveTrip(apiBase, shareToken)
    .then((res) => {
      trip = res.trip;
      placeNote = res.trip.place_note ?? '';
      renderView();
    })
    .catch((err) => {
      errorMsg = err instanceof Error ? err.message : 'Invalid or expired live tracking link.';
      renderView();
    });
}
