import {
  CompanionApi,
  type DeviceEvent,
  type FindCommand,
  type PairingCodeResponse,
  type PublicDevice,
  type TrustedDeviceLink,
} from './api.js';
import {
  decodePairingUri,
  encodePairingUri,
  renderQrSvg,
  startCameraQrScan,
  type ActiveQrScanner,
} from './qr.js';

type Tab = 'dashboard' | 'android_dsp' | 'devices' | 'pair' | 'activity' | 'security';
type ThemeMode = 'system' | 'light' | 'dark';

interface StoredSession {
  apiBaseUrl: string;
  email: string;
  accessToken: string;
  companionDeviceId: string;
}

const STORAGE_KEY = 'upf_web_companion_session_v1';
const THEME_STORAGE_KEY = 'upf_web_theme_v1';

interface AppState {
  session: StoredSession;
  theme: ThemeMode;
  activeTab: Tab;
  devices: PublicDevice[];
  links: TrustedDeviceLink[];
  commands: FindCommand[];
  events: DeviceEvent[];
  generatedCode: PairingCodeResponse | null;
  exportedJson: string | null;
  banner: { kind: 'ok' | 'error' | 'warn'; text: string } | null;
  busy: boolean;
}

function loadTheme(): ThemeMode {
  const raw = localStorage.getItem(THEME_STORAGE_KEY);
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
}

function applyTheme(mode: ThemeMode) {
  localStorage.setItem(THEME_STORAGE_KEY, mode);
  const resolved =
    mode === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : mode;
  document.documentElement.dataset.theme = resolved;
}

function defaultApiBaseUrl(): string {
  return window.location.origin;
}

function loadSession(): StoredSession {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSession>;
      return {
        apiBaseUrl: parsed.apiBaseUrl || defaultApiBaseUrl(),
        email: parsed.email || '',
        accessToken: parsed.accessToken || '',
        companionDeviceId: parsed.companionDeviceId || '',
      };
    }
  } catch {
    // Fallback to default
  }
  return {
    apiBaseUrl: defaultApiBaseUrl(),
    email: '',
    accessToken: '',
    companionDeviceId: '',
  };
}

function saveSession(session: StoredSession) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

const state: AppState = {
  session: loadSession(),
  theme: loadTheme(),
  activeTab: 'dashboard',
  devices: [],
  links: [],
  commands: [],
  events: [],
  generatedCode: null,
  exportedJson: null,
  banner: null,
  busy: false,
};

applyTheme(state.theme);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (state.theme === 'system') applyTheme('system');
});

const rootEl = document.getElementById('app')!;

function setBanner(kind: 'ok' | 'error' | 'warn', text: string) {
  state.banner = { kind, text };
}

async function refreshAll() {
  if (!state.session.accessToken) return;
  state.busy = true;
  render();
  try {
    const { apiBaseUrl, accessToken } = state.session;
    const [devRes, linkRes, cmdRes, evRes] = await Promise.all([
      CompanionApi.listDevices(apiBaseUrl, accessToken),
      CompanionApi.listLinks(apiBaseUrl, accessToken),
      CompanionApi.listFindCommands(apiBaseUrl, accessToken),
      CompanionApi.listEvents(apiBaseUrl, accessToken),
    ]);
    state.devices = devRes.devices;
    state.links = linkRes.links;
    state.commands = cmdRes.commands;
    state.events = evRes.events;

    if (
      state.session.companionDeviceId &&
      !state.devices.some((d) => d.id === state.session.companionDeviceId)
    ) {
      state.session.companionDeviceId = '';
      saveSession(state.session);
    }
  } catch (err) {
    setBanner('error', err instanceof Error ? err.message : 'Failed to sync companion data');
  } finally {
    state.busy = false;
    render();
  }
}

function isDeviceLinkedToCompanion(targetDeviceId: string): boolean {
  const me = state.session.companionDeviceId;
  if (!me) return false;
  return state.links.some(
    (l) =>
      l.status === 'active' &&
      ((l.device_id === targetDeviceId && l.linked_device_id === me) ||
        (l.linked_device_id === targetDeviceId && l.device_id === me)),
  );
}

function deviceLabelById(id: string): string {
  const dev = state.devices.find((d) => d.id === id);
  return dev ? `${dev.device_name} (${dev.platform})` : `${id.slice(0, 8)}...`;
}

function renderHeader(): string {
  const signedIn = Boolean(state.session.accessToken);
  const themeLabel =
    state.theme === 'dark' ? 'Theme: Dark' : state.theme === 'light' ? 'Theme: Light' : 'Theme: Auto';
  return `
    <header class="topbar">
      <div class="brand">
        <div class="brand-badge">UPF</div>
        <div>
          <h1>Universal Phone Finder</h1>
          <small>Companion Multi-Device Dashboard</small>
        </div>
      </div>
      <div class="row">
        <span class="privacy-pill">Zero Ambient Audio Stored</span>
        <button class="btn btn-secondary" id="btn-theme-toggle" title="Cycle Light / Dark / Auto theme">${themeLabel}</button>
        ${
          signedIn
            ? `<button class="btn btn-secondary" id="btn-refresh" ${state.busy ? 'disabled' : ''}>Sync</button>
               <button class="btn btn-secondary" id="btn-signout">Sign Out</button>`
            : ''
        }
      </div>
    </header>
  `;
}

function renderAuthView(): string {
  return `
    <main class="container">
      <div class="card auth-card">
        <h2>Companion Account Sign-In</h2>
        <p class="muted">
          Connect to your Universal Phone Finder backend to manage paired phones, send best-effort
          remote Find alerts, and review command history. Local Android clap detection works offline
          without an account.
        </p>
        ${
          state.banner
            ? `<div class="banner ${state.banner.kind}">${escapeHtml(state.banner.text)}</div>`
            : ''
        }
        <form id="auth-form">
          <div class="field">
            <label for="api-url">Backend API URL</label>
            <input id="api-url" type="url" required value="${escapeHtml(state.session.apiBaseUrl)}" placeholder="http://localhost:3000" />
          </div>
          <div class="field">
            <label for="auth-email">Email or phone</label>
            <input id="auth-email" type="text" required value="${escapeHtml(state.session.email)}" placeholder="you@example.com" />
          </div>
          <div class="field">
            <label for="auth-password">Password (minimum 8 characters)</label>
            <input id="auth-password" type="password" required minlength="8" placeholder="••••••••" />
          </div>
          <div class="row">
            <button type="submit" data-mode="login" class="btn" ${state.busy ? 'disabled' : ''}>Sign In</button>
            <button type="button" id="btn-register-account" class="btn btn-accent" ${state.busy ? 'disabled' : ''}>Create Account</button>
          </div>
        </form>
      </div>
    </main>
  `;
}

function renderDevicesTab(): string {
  const me = state.session.companionDeviceId;
  const browserHint = navigator.userAgent.includes('Chrome')
    ? 'Chrome Web Companion'
    : 'Browser Companion';

  const registerCard = !me
    ? `
      <div class="card">
        <h3>Register this browser as a companion device</h3>
        <p class="muted">Before pairing or sending remote Find commands from this browser, register it under your account.</p>
        <form id="register-web-device-form" class="row">
          <input id="web-device-name" type="text" required value="${escapeHtml(browserHint)}" style="flex:1;min-width:220px;padding:10px;border:1px solid var(--border);border-radius:8px;" />
          <button type="submit" class="btn btn-accent" ${state.busy ? 'disabled' : ''}>Register Browser</button>
        </form>
      </div>
    `
    : '';

  const deviceCards =
    state.devices.length === 0
      ? `<div class="card"><p class="muted">No devices registered yet.</p></div>`
      : `<div class="grid-2">
          ${state.devices
            .map((d) => {
              const isSelf = d.id === me;
              const linked = isDeviceLinkedToCompanion(d.id);
              return `
                <div class="card">
                  <div class="row-between">
                    <h3>${escapeHtml(d.device_name)}${isSelf ? ' (This browser)' : ''}</h3>
                    <span class="pill ${d.has_push_token ? 'active' : 'pending'}">${escapeHtml(d.platform)}</span>
                  </div>
                  <p class="mono muted">ID: ${escapeHtml(d.id)}</p>
                  <p class="muted">
                    OS: ${escapeHtml(d.os_version || 'Unknown')}<br/>
                    Push status: <strong>${d.has_push_token ? 'Push token registered' : 'No push token (offline/web)'}</strong><br/>
                    Last seen: ${escapeHtml(fmtTime(d.last_seen_at))}
                  </p>
                  ${
                    !isSelf && me
                      ? linked
                        ? `
                          <form class="find-cmd-form" data-target="${escapeHtml(d.id)}">
                            <div class="row" style="margin-bottom:10px;font-size:13px;">
                              <label><input type="checkbox" name="ring" checked /> Ring</label>
                              <label><input type="checkbox" name="vibrate" checked /> Vibrate</label>
                              <label><input type="checkbox" name="torch" /> Torch</label>
                              <select name="expiry" style="width:auto;padding:4px 8px;border:1px solid var(--border);border-radius:6px;">
                                <option value="45">45s expiry</option>
                                <option value="60" selected>60s expiry</option>
                                <option value="120">120s expiry</option>
                              </select>
                            </div>
                            <button type="submit" class="btn btn-accent" ${state.busy ? 'disabled' : ''}>Send Remote Find Alert</button>
                          </form>
                        `
                        : `<div class="banner warn" style="margin:8px 0 0;">Not yet paired with this browser. Go to <strong>Pair Device</strong> first.</div>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>`;

  return `${registerCard}${deviceCards}`;
}

function renderPairTab(): string {
  const me = state.session.companionDeviceId;
  const deviceOptions = state.devices
    .map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.device_name)} (${escapeHtml(d.platform)})</option>`)
    .join('');

  const qrUri = state.generatedCode
    ? encodePairingUri(state.generatedCode.target_device_id, state.generatedCode.pairing_code)
    : '';
  const codeDisplay = state.generatedCode
    ? `
      <div class="code-box">
        <div style="display:inline-block;background:#fff;padding:10px;border-radius:12px;margin-bottom:8px;">
          ${renderQrSvg(qrUri, 184)}
        </div>
        <div class="muted">Scan QR on your phone or copy the one-tap pairing link</div>
        <div class="code">${escapeHtml(state.generatedCode.pairing_code)}</div>
        <div class="mono muted">Target ID: ${escapeHtml(state.generatedCode.target_device_id)}</div>
        <div class="muted" style="margin-bottom:10px;">Expires: ${escapeHtml(fmtTime(state.generatedCode.expires_at))}</div>
        <button type="button" id="btn-copy-pair-link" class="btn btn-secondary" data-uri="${escapeHtml(qrUri)}">Copy Pairing Link</button>
      </div>
    `
    : '';

  const linksHtml =
    state.links.length === 0
      ? `<p class="muted">No trusted links created yet.</p>`
      : `<table>
          <thead>
            <tr>
              <th>Target Device</th>
              <th>Companion Device</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${state.links
              .map(
                (l) => `
                  <tr>
                    <td>${escapeHtml(deviceLabelById(l.device_id))}</td>
                    <td>${escapeHtml(deviceLabelById(l.linked_device_id))}</td>
                    <td><span class="pill ${l.status}">${escapeHtml(l.status)}</span></td>
                    <td>
                      ${
                        l.status === 'active'
                          ? `<button class="btn btn-danger btn-revoke-link" data-link-id="${escapeHtml(l.id)}">Revoke Now</button>`
                          : `<span class="muted">Revoked ${l.revoked_at ? escapeHtml(fmtTime(l.revoked_at)) : ''}</span>`
                      }
                    </td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>`;

  return `
    <div class="card">
      <h2 style="margin-bottom:6px;">Pair your device effortlessly</h2>
      <p class="muted" style="margin:0 0 12px;">
        Connect your Infinix, Tecno, Samsung, Pixel, or browser in seconds — scan a QR code or paste a one-time link so you never have to type long device IDs manually.
      </p>
      <div class="row">
        <span class="pill active">1. Show QR on phone</span>
        <span class="pill active">2. Scan or paste link</span>
        <span class="pill active">3. Approve &amp; ring anytime</span>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h3>1. Generate One-Time Code &amp; QR</h3>
        <p class="muted">Create a short-lived code and scannable QR for one of your devices so another trusted device can pair with explicit approval.</p>
        <form id="gen-code-form">
          <div class="field">
            <label for="gen-target-select">Target device</label>
            <select id="gen-target-select" ${state.devices.length === 0 ? 'disabled' : ''}>${deviceOptions}</select>
          </div>
          <button type="submit" class="btn" ${state.devices.length === 0 || state.busy ? 'disabled' : ''}>Generate Expiring Code &amp; QR</button>
        </form>
        ${codeDisplay}
      </div>

      <div class="card">
        <h3>2. Pair This Browser to a Phone</h3>
        <p class="muted">Scan the target phone's pairing QR code with your camera, or paste a pairing link to auto-fill instantly. Silent enrolment is blocked by design.</p>
        ${!me ? `<div class="banner warn">Register this browser on the Devices tab before pairing.</div>` : ''}
        <div class="row" style="margin-bottom:12px;">
          <button type="button" id="btn-open-qr-scan" class="btn" ${!me ? 'disabled' : ''}>Scan Pairing QR Code (Camera)</button>
          <button type="button" id="btn-paste-pair-link" class="btn btn-secondary" ${!me ? 'disabled' : ''}>Paste Pairing Link</button>
          <button type="button" id="btn-stop-qr-scan" class="btn btn-danger" style="display:none;">Stop Camera</button>
        </div>
        <div id="qr-scanner-box" style="display:none;margin-bottom:12px;">
          <video id="qr-video" playsinline muted style="width:100%;max-height:240px;border-radius:10px;background:#000;object-fit:cover;"></video>
          <p class="muted" style="margin:6px 0 0;">Point camera at the target phone's Universal Phone Finder QR code.</p>
        </div>
        <form id="accept-pair-form">
          <div class="field">
            <label for="pair-target-id">Target Device ID (auto-filled by QR or link)</label>
            <input id="pair-target-id" type="text" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
          </div>
          <div class="field">
            <label for="pair-code-input">One-Time Pairing Code</label>
            <input id="pair-code-input" type="text" required placeholder="K7M4-Q9P2" />
          </div>
          <label class="checkbox-row">
            <input id="pair-explicit-approval" type="checkbox" required />
            <span>I explicitly approve linking this browser with the target device to send rate-limited remote Find alerts.</span>
          </label>
          <button type="submit" class="btn btn-accent" ${!me || state.busy ? 'disabled' : ''}>Approve &amp; Link Device</button>
        </form>
      </div>
    </div>

    <div class="card">
      <h3>Trusted Device Links</h3>
      <p class="muted">Revoking a link immediately blocks all future remote Find commands.</p>
      ${linksHtml}
    </div>
  `;
}

function renderActivityTab(): string {
  const cmdsTable =
    state.commands.length === 0
      ? `<p class="muted">No remote Find commands sent yet.</p>`
      : `<table>
          <thead>
            <tr>
              <th>Target</th>
              <th>Actions</th>
              <th>Status</th>
              <th>Created / Expires</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            ${state.commands
              .map(
                (c) => `
                  <tr>
                    <td>${escapeHtml(deviceLabelById(c.target_device_id))}</td>
                    <td>${escapeHtml(c.requested_actions.join(', '))}</td>
                    <td><span class="pill ${c.status}">${escapeHtml(c.status)}</span></td>
                    <td>${escapeHtml(fmtTime(c.created_at))}<br/><span class="muted">Exp: ${escapeHtml(fmtTime(c.expires_at))}</span></td>
                    <td class="muted">${escapeHtml(c.failure_reason ?? (c.acknowledged_at ? `Ack: ${fmtTime(c.acknowledged_at)}` : 'Best-effort push'))}</td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>`;

  const eventsTable =
    state.events.length === 0
      ? `<p class="muted">No minimal diagnostic events recorded.</p>`
      : `<table>
          <thead>
            <tr><th>Timestamp</th><th>Device</th><th>Event</th><th>Metadata (No Audio)</th></tr>
          </thead>
          <tbody>
            ${state.events
              .slice(0, 25)
              .map(
                (e) => `
                  <tr>
                    <td>${escapeHtml(fmtTime(e.timestamp))}</td>
                    <td>${escapeHtml(deviceLabelById(e.device_id))}</td>
                    <td><strong>${escapeHtml(e.event_type)}</strong></td>
                    <td class="mono muted">${escapeHtml(JSON.stringify(e.metadata_minimal))}</td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>`;

  return `
    <div class="card">
      <div class="row-between">
        <h3>Remote Find Command History</h3>
        <span class="muted">0 audio recordings stored</span>
      </div>
      ${cmdsTable}
    </div>
    <div class="card">
      <h3>Privacy-Safe Device Events</h3>
      ${eventsTable}
    </div>
  `;
}

function renderPrivacyTab(): string {
  return `
    <div class="card">
      <h3>Privacy &amp; Data Controls (FR-10)</h3>
      <p class="muted">
        Signed in as <strong>${escapeHtml(state.session.email)}</strong> on
        <span class="mono">${escapeHtml(state.session.apiBaseUrl)}</span>.
        Acoustic classification runs locally on your phone; this companion backend never stores raw microphone audio or voiceprints.
      </p>
      <div class="row">
        <button id="btn-export-privacy" class="btn btn-secondary" ${state.busy ? 'disabled' : ''}>Export Account Data (JSON)</button>
        <button id="btn-delete-account" class="btn btn-danger" ${state.busy ? 'disabled' : ''}>Permanently Delete Account</button>
      </div>
      ${
        state.exportedJson
          ? `<pre class="json-preview" style="margin-top:14px;">${escapeHtml(state.exportedJson)}</pre>`
          : ''
      }
    </div>
  `;
}

function renderOverviewTab(): string {
  const activeLinks = state.links.filter((l) => l.status === 'active').length;
  const deliveredOrAck = state.commands.filter(
    (c) => c.status === 'delivered' || c.status === 'acknowledged',
  ).length;
  return `
    <div class="card">
      <h2>Dashboard Overview</h2>
      <p class="muted" style="margin:0;">
        Manage local Android Find Mode &amp; DSP trigger profiles, registered devices, effortless QR pairing, activity metrics, and security controls from the vertical menu.
      </p>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-value">${state.devices.length}</div>
        <div class="kpi-label">Registered Devices</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${activeLinks}</div>
        <div class="kpi-label">Active Trusted Links</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${deliveredOrAck}</div>
        <div class="kpi-label">Delivered / Acked Finds</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">0</div>
        <div class="kpi-label">Audio Recordings Stored</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h3>Android Find Mode &amp; DSP</h3>
        <p class="muted">Configure Clap, Whistle (P1), Finger Snap (P1), and sensitivity settings synced to your Android phone.</p>
        <button class="btn btn-secondary jump-tab-btn" data-tab="android_dsp">Open Android Find Mode &amp; DSP</button>
      </div>
      <div class="card">
        <h3>My Device</h3>
        <p class="muted">Inspect your phones, check push readiness, and send a remote Find alert.</p>
        <button class="btn btn-secondary jump-tab-btn" data-tab="devices">Open My Device</button>
      </div>
      <div class="card">
        <h3>Pair Trusted Device</h3>
        <p class="muted">Pair your device effortlessly with a one-time QR scan or link and explicit approval.</p>
        <button class="btn btn-accent jump-tab-btn" data-tab="pair">Open Pair Trusted Device</button>
      </div>
      <div class="card">
        <h3>Test Dashboard &amp; Activity</h3>
        <p class="muted">Review remote Find command delivery states and privacy-safe device diagnostics.</p>
        <button class="btn btn-secondary jump-tab-btn" data-tab="activity">Open Test Dashboard &amp; Activity</button>
      </div>
      <div class="card">
        <h3>Security</h3>
        <p class="muted">Export privacy-safe JSON data, review zero-audio guarantees, or delete your account.</p>
        <button class="btn btn-secondary jump-tab-btn" data-tab="security">Open Security</button>
      </div>
    </div>
  `;
}

function renderAndroidDspTab(): string {
  const deviceOptions = state.devices
    .map(
      (d) =>
        `<option value="${escapeHtml(d.id)}">${escapeHtml(d.device_name)} (${escapeHtml(d.platform)})</option>`,
    )
    .join('');

  return `
    <div class="card">
      <h2>Android Find Mode &amp; DSP</h2>
      <p class="muted">
        Local acoustic detection runs strictly on-device on Android (20 ms frames, 450 Hz high-pass filter, 4-band Goertzel spectral flux, Hann-windowed whistle &amp; high-frequency snap detectors — zero audio uploaded). Use this panel to sync non-audio trigger preferences to a registered device.
      </p>
      ${
        state.devices.length === 0
          ? `<div class="banner warn">Register a device on <strong>My Device</strong> to sync trigger profiles.</div>`
          : `
            <form id="dsp-profile-form">
              <div class="field">
                <label for="dsp-device-select">Target Device</label>
                <select id="dsp-device-select">${deviceOptions}</select>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label for="dsp-trigger-type">Trigger Type</label>
                  <select id="dsp-trigger-type">
                    <option value="clap">Clap pattern (MVP default)</option>
                    <option value="whistle">Whistle (P1 — 1.15–3.4 kHz)</option>
                    <option value="snap">Finger snap (P1 — &gt;1.8 kHz)</option>
                  </select>
                </div>
                <div class="field">
                  <label for="dsp-sensitivity">Sensitivity Level</label>
                  <select id="dsp-sensitivity">
                    <option value="low">Low (Strict)</option>
                    <option value="medium" selected>Medium (Balanced)</option>
                    <option value="high">High (Sensitive)</option>
                  </select>
                </div>
              </div>
              <div class="field">
                <label for="dsp-pattern-count">Required Impulse Sequence (for Clap / Snap)</label>
                <select id="dsp-pattern-count">
                  <option value="2">Double (2 claps / snaps)</option>
                  <option value="3">Triple (3 claps / snaps)</option>
                </select>
              </div>
              <label class="checkbox-row">
                <input id="dsp-enabled" type="checkbox" checked />
                <span>Enable this local trigger profile on the device</span>
              </label>
              <button type="submit" class="btn btn-accent" ${state.busy ? 'disabled' : ''}>Save Trigger Profile</button>
            </form>
          `
      }
    </div>
  `;
}

function renderDashboard(): string {
  const activeLinks = state.links.filter((l) => l.status === 'active').length;
  const tabContent =
    state.activeTab === 'dashboard'
      ? renderOverviewTab()
      : state.activeTab === 'android_dsp'
        ? renderAndroidDspTab()
        : state.activeTab === 'devices'
          ? renderDevicesTab()
          : state.activeTab === 'pair'
            ? renderPairTab()
            : state.activeTab === 'activity'
              ? renderActivityTab()
              : renderPrivacyTab();

  return `
    <main class="container">
      <div class="dashboard-layout">
        <aside class="sidebar" aria-label="Vertical dashboard navigation">
          <div class="sidebar-title">Dashboard Menu</div>
          <button class="nav-item ${state.activeTab === 'dashboard' ? 'active' : ''}" data-tab="dashboard">
            <span>Dashboard</span>
          </button>
          <button class="nav-item ${state.activeTab === 'android_dsp' ? 'active' : ''}" data-tab="android_dsp">
            <span>Android Find Mode &amp; DSP</span>
          </button>
          <button class="nav-item ${state.activeTab === 'devices' ? 'active' : ''}" data-tab="devices">
            <span>My Device</span>
            <span class="nav-badge">${state.devices.length}</span>
          </button>
          <button class="nav-item ${state.activeTab === 'pair' ? 'active' : ''}" data-tab="pair">
            <span>Pair Trusted Device</span>
            <span class="nav-badge">${activeLinks}</span>
          </button>
          <button class="nav-item ${state.activeTab === 'activity' ? 'active' : ''}" data-tab="activity">
            <span>Test Dashboard &amp; Activity</span>
            <span class="nav-badge">${state.commands.length}</span>
          </button>
          <button class="nav-item ${state.activeTab === 'security' ? 'active' : ''}" data-tab="security">
            <span>Security</span>
          </button>
        </aside>

        <section class="main-panel">
          ${
            state.banner
              ? `<div class="banner ${state.banner.kind}">${escapeHtml(state.banner.text)}</div>`
              : ''
          }
          ${tabContent}
        </section>
      </div>
    </main>
  `;
}

function attachHandlers() {
  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    state.theme = state.theme === 'system' ? 'dark' : state.theme === 'dark' ? 'light' : 'system';
    applyTheme(state.theme);
    render();
  });

  document.getElementById('btn-refresh')?.addEventListener('click', () => {
    void refreshAll();
  });

  document.getElementById('btn-signout')?.addEventListener('click', () => {
    state.session = {
      apiBaseUrl: state.session.apiBaseUrl,
      email: '',
      accessToken: '',
      companionDeviceId: '',
    };
    saveSession(state.session);
    state.devices = [];
    state.links = [];
    state.commands = [];
    state.events = [];
    state.generatedCode = null;
    state.exportedJson = null;
    setBanner('ok', 'Signed out cleanly.');
    render();
  });

  const handleAuth = async (isRegister: boolean) => {
    const apiUrl = (document.getElementById('api-url') as HTMLInputElement).value.trim();
    const email = (document.getElementById('auth-email') as HTMLInputElement).value.trim();
    const password = (document.getElementById('auth-password') as HTMLInputElement).value;
    if (!email || password.length < 8) {
      setBanner('error', 'Enter a valid email/phone and an 8+ character password.');
      render();
      return;
    }
    state.busy = true;
    state.banner = null;
    render();
    try {
      const res = isRegister
        ? await CompanionApi.register(apiUrl, email, password)
        : await CompanionApi.login(apiUrl, email, password);
      state.session = {
        ...state.session,
        apiBaseUrl: apiUrl,
        email: res.user.email_or_phone,
        accessToken: res.access_token,
      };
      saveSession(state.session);
      setBanner('ok', isRegister ? 'Account created and signed in.' : 'Signed in.');
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Authentication failed');
      render();
    }
  };

  document.getElementById('auth-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    void handleAuth(false);
  });

  document.getElementById('btn-register-account')?.addEventListener('click', () => {
    void handleAuth(true);
  });

  document.querySelectorAll<HTMLButtonElement>('.nav-item, .jump-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = (btn.dataset.tab as Tab) ?? 'dashboard';
      render();
    });
  });

  document.getElementById('dsp-profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const deviceId = (document.getElementById('dsp-device-select') as HTMLSelectElement).value;
    const triggerType = (document.getElementById('dsp-trigger-type') as HTMLSelectElement).value as
      | 'clap'
      | 'whistle'
      | 'snap';
    const sensitivity = (document.getElementById('dsp-sensitivity') as HTMLSelectElement).value as
      | 'low'
      | 'medium'
      | 'high';
    const requiredClaps = Number.parseInt(
      (document.getElementById('dsp-pattern-count') as HTMLSelectElement).value,
      10,
    );
    const enabled = (document.getElementById('dsp-enabled') as HTMLInputElement).checked;
    state.busy = true;
    render();
    try {
      await CompanionApi.saveTriggerProfile(state.session.apiBaseUrl, state.session.accessToken, deviceId, {
        trigger_type: triggerType,
        pattern_config: { required_impulses: requiredClaps },
        sensitivity,
        enabled,
      });
      setBanner('ok', `Saved ${triggerType.toUpperCase()} trigger profile (${sensitivity} sensitivity).`);
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Failed to save trigger profile');
    } finally {
      state.busy = false;
      render();
    }
  });

  document.getElementById('register-web-device-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = (document.getElementById('web-device-name') as HTMLInputElement).value.trim();
    state.busy = true;
    render();
    try {
      const res = await CompanionApi.registerDevice(
        state.session.apiBaseUrl,
        state.session.accessToken,
        name || 'Web Companion',
        navigator.platform || 'Web',
      );
      state.session.companionDeviceId = res.device.id;
      saveSession(state.session);
      setBanner('ok', `Registered browser device "${res.device.device_name}".`);
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Device registration failed');
      render();
    }
  });

  document.querySelectorAll<HTMLFormElement>('.find-cmd-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const targetId = form.dataset.target!;
      const fd = new FormData(form);
      const actions: Array<'ring' | 'vibrate' | 'torch'> = [];
      if (fd.get('ring')) actions.push('ring');
      if (fd.get('vibrate')) actions.push('vibrate');
      if (fd.get('torch')) actions.push('torch');
      if (actions.length === 0) actions.push('ring');
      const expiry = Number.parseInt(String(fd.get('expiry') ?? '60'), 10);

      state.busy = true;
      render();
      try {
        const res = await CompanionApi.sendFindCommand(
          state.session.apiBaseUrl,
          state.session.accessToken,
          {
            sender_device_id: state.session.companionDeviceId,
            target_device_id: targetId,
            requested_actions: actions,
            expires_in_seconds: expiry,
          },
        );
        const kind = res.command.status === 'failed' ? 'warn' : 'ok';
        setBanner(kind, `Command ${res.command.status.toUpperCase()}: ${res.delivery_note}`);
        await refreshAll();
      } catch (err) {
        state.busy = false;
        setBanner('error', err instanceof Error ? err.message : 'Failed to send Find command');
        render();
      }
    });
  });

  document.getElementById('gen-code-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const targetId = (document.getElementById('gen-target-select') as HTMLSelectElement).value;
    state.busy = true;
    render();
    try {
      state.generatedCode = await CompanionApi.createPairingCode(
        state.session.apiBaseUrl,
        state.session.accessToken,
        targetId,
      );
      setBanner('ok', 'Generated one-time expiring pairing code.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Failed to generate pairing code');
    } finally {
      state.busy = false;
      render();
    }
  });

  let activeScanner: ActiveQrScanner | null = null;
  const stopScannerUi = () => {
    activeScanner?.stop();
    activeScanner = null;
    const box = document.getElementById('qr-scanner-box');
    const stopBtn = document.getElementById('btn-stop-qr-scan');
    if (box) box.style.display = 'none';
    if (stopBtn) stopBtn.style.display = 'none';
  };

  document.getElementById('btn-copy-pair-link')?.addEventListener('click', async (e) => {
    const uri = (e.currentTarget as HTMLButtonElement).dataset.uri ?? '';
    if (!uri) return;
    try {
      await navigator.clipboard.writeText(uri);
      setBanner('ok', 'Copied one-time pairing link to clipboard.');
    } catch {
      setBanner('warn', `Copy this pairing link: ${uri}`);
    }
    render();
  });

  document.getElementById('btn-paste-pair-link')?.addEventListener('click', async () => {
    try {
      const clip = await navigator.clipboard.readText();
      const parsed = decodePairingUri(clip);
      if (!parsed) {
        setBanner('error', 'Clipboard does not contain a valid Universal Phone Finder pairing link.');
        render();
        return;
      }
      const targetInput = document.getElementById('pair-target-id') as HTMLInputElement | null;
      const codeInput = document.getElementById('pair-code-input') as HTMLInputElement | null;
      const approvalChk = document.getElementById('pair-explicit-approval') as HTMLInputElement | null;
      if (targetInput) targetInput.value = parsed.targetDeviceId;
      if (codeInput) codeInput.value = parsed.pairingCode;
      if (approvalChk) approvalChk.checked = false;
      setBanner('ok', 'Pasted pairing link! Review the device ID, check explicit approval, and tap Approve & Link.');
      const existingBanner = document.querySelector('.banner');
      if (existingBanner) {
        existingBanner.className = 'banner ok';
        existingBanner.textContent =
          'Pasted pairing link! Review the device ID, check explicit approval, and tap Approve & Link.';
      }
    } catch {
      setBanner('warn', 'Clipboard read blocked by browser — scan the QR code or enter the code manually.');
      render();
    }
  });

  document.getElementById('btn-stop-qr-scan')?.addEventListener('click', stopScannerUi);

  document.getElementById('btn-open-qr-scan')?.addEventListener('click', async () => {
    const box = document.getElementById('qr-scanner-box');
    const video = document.getElementById('qr-video') as HTMLVideoElement | null;
    const stopBtn = document.getElementById('btn-stop-qr-scan');
    if (!box || !video || !stopBtn) return;
    stopScannerUi();
    box.style.display = 'block';
    stopBtn.style.display = 'inline-block';
    activeScanner = await startCameraQrScan(
      video,
      (raw) => {
        stopScannerUi();
        const parsed = decodePairingUri(raw);
        if (!parsed) {
          setBanner('error', 'Unrecognized QR code. Scan a Universal Phone Finder pairing QR code.');
          render();
          return;
        }
        const targetInput = document.getElementById('pair-target-id') as HTMLInputElement | null;
        const codeInput = document.getElementById('pair-code-input') as HTMLInputElement | null;
        const approvalChk = document.getElementById('pair-explicit-approval') as HTMLInputElement | null;
        if (targetInput) targetInput.value = parsed.targetDeviceId;
        if (codeInput) codeInput.value = parsed.pairingCode;
        if (approvalChk) approvalChk.checked = false;
        setBanner('ok', 'QR scanned! Review the Target Device ID, check explicit approval, and tap Approve & Link.');
        const existingBanner = document.querySelector('.banner');
        if (existingBanner) {
          existingBanner.className = 'banner ok';
          existingBanner.textContent =
            'QR scanned! Review the Target Device ID, check explicit approval, and tap Approve & Link.';
        }
      },
      (errMsg) => {
        stopScannerUi();
        setBanner('warn', errMsg);
        render();
      },
    );
  });

  document.getElementById('accept-pair-form')?.addEventListener('submit', async (e) => {
    stopScannerUi();
    e.preventDefault();
    const targetId = (document.getElementById('pair-target-id') as HTMLInputElement).value.trim();
    const code = (document.getElementById('pair-code-input') as HTMLInputElement).value.trim();
    const approved = (document.getElementById('pair-explicit-approval') as HTMLInputElement).checked;
    if (!approved) {
      setBanner('error', 'Explicit approval is required to link devices.');
      render();
      return;
    }
    state.busy = true;
    render();
    try {
      await CompanionApi.acceptPairingLink(state.session.apiBaseUrl, state.session.accessToken, {
        target_device_id: targetId,
        companion_device_id: state.session.companionDeviceId,
        pairing_code: code,
        explicit_approval: true,
      });
      setBanner('ok', 'Trusted device link approved and activated.');
      await refreshAll();
    } catch (err) {
      state.busy = false;
      setBanner('error', err instanceof Error ? err.message : 'Pairing failed');
      render();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-revoke-link').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const linkId = btn.dataset.linkId!;
      state.busy = true;
      render();
      try {
        await CompanionApi.revokeLink(state.session.apiBaseUrl, state.session.accessToken, linkId);
        setBanner('ok', 'Trusted device link revoked immediately.');
        await refreshAll();
      } catch (err) {
        state.busy = false;
        setBanner('error', err instanceof Error ? err.message : 'Revocation failed');
        render();
      }
    });
  });

  document.getElementById('btn-export-privacy')?.addEventListener('click', async () => {
    state.busy = true;
    render();
    try {
      const data = await CompanionApi.exportPrivacy(state.session.apiBaseUrl, state.session.accessToken);
      state.exportedJson = JSON.stringify(data, null, 2);
      setBanner('ok', 'Exported privacy-safe account data.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Export failed');
    } finally {
      state.busy = false;
      render();
    }
  });

  document.getElementById('btn-delete-account')?.addEventListener('click', async () => {
    const confirmed = window.confirm(
      'Permanently delete your account, all registered devices, trusted links, and command history?',
    );
    if (!confirmed) return;
    state.busy = true;
    render();
    try {
      await CompanionApi.deleteAccount(state.session.apiBaseUrl, state.session.accessToken);
      state.session = {
        apiBaseUrl: state.session.apiBaseUrl,
        email: '',
        accessToken: '',
        companionDeviceId: '',
      };
      saveSession(state.session);
      state.devices = [];
      state.links = [];
      state.commands = [];
      state.events = [];
      state.exportedJson = null;
      setBanner('ok', 'Account and all associated server data permanently deleted.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Account deletion failed');
    } finally {
      state.busy = false;
      render();
    }
  });
}

function render() {
  rootEl.innerHTML = `${renderHeader()}${state.session.accessToken ? renderDashboard() : renderAuthView()}`;
  attachHandlers();
}

render();
if (state.session.accessToken) {
  void refreshAll();
}
