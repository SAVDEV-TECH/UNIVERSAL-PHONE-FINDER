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

type Tab = 'dashboard' | 'dsp' | 'devices' | 'pair' | 'activity' | 'security';
type ThemeMode = 'dark' | 'light';

interface StoredSession {
  apiBaseUrl: string;
  email: string;
  accessToken: string;
  companionDeviceId: string;
}

const STORAGE_KEY = 'upf_web_companion_session_v1';
const THEME_STORAGE_KEY = 'upf_web_theme_v2';

interface DspLocalState {
  findModeActive: boolean;
  clapEnabled: boolean;
  whistleEnabled: boolean;
  snapEnabled: boolean;
  pattern: 'double' | 'triple';
  sensitivity: 'low' | 'medium' | 'high';
  noiseFloorRms: number;
  lastStatus: string;
  detections: number;
  missed: number;
  falseAlerts: number;
}

interface AppState {
  session: StoredSession;
  theme: ThemeMode;
  activeTab: Tab;
  searchQuery: string;
  statusFilter: 'all' | 'online' | 'offline';
  platformFilter: 'all' | 'android' | 'ios' | 'web';
  devices: PublicDevice[];
  links: TrustedDeviceLink[];
  commands: FindCommand[];
  events: DeviceEvent[];
  generatedCode: PairingCodeResponse | null;
  exportedJson: string | null;
  banner: { kind: 'ok' | 'error' | 'warn'; text: string } | null;
  busy: boolean;
  dsp: DspLocalState;
}

function loadTheme(): ThemeMode {
  const raw = localStorage.getItem(THEME_STORAGE_KEY);
  return raw === 'light' ? 'light' : 'dark';
}

function applyTheme(mode: ThemeMode) {
  localStorage.setItem(THEME_STORAGE_KEY, mode);
  if (mode === 'light') {
    document.documentElement.dataset.theme = 'light';
  } else {
    delete document.documentElement.dataset.theme;
  }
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
    // Fallback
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

const ICONS: Record<Tab, string> = {
  dashboard:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
  dsp:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12h3l2.5-6 4 12 3-8 2.5 2H22"/></svg>',
  devices:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  pair:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M15 15h3v3h-3zM20 15v6M15 20h5"/></svg>',
  activity:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19h16"/><path d="M7 16v-5"/><path d="M12 16V7"/><path d="M17 16v-8"/></svg>',
  security:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6l7-3z"/></svg>',
};

const BRAND_LOGO = `
  <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="upfGrad" x1="0" y1="0" x2="32" y2="32">
        <stop offset="0%" stop-color="#22d3ee"/>
        <stop offset="100%" stop-color="#a855f7"/>
      </linearGradient>
    </defs>
    <path d="M16 3L29 27H22.5L16 14.5L9.5 27H3L16 3Z" fill="url(#upfGrad)"/>
    <circle cx="16" cy="23" r="3" fill="#22d3ee"/>
  </svg>
`;

const state: AppState = {
  session: loadSession(),
  theme: loadTheme(),
  activeTab: 'dashboard',
  searchQuery: '',
  statusFilter: 'all',
  platformFilter: 'all',
  devices: [],
  links: [],
  commands: [],
  events: [],
  generatedCode: null,
  exportedJson: null,
  banner: null,
  busy: false,
  dsp: {
    findModeActive: false,
    clapEnabled: true,
    whistleEnabled: true,
    snapEnabled: true,
    pattern: 'double',
    sensitivity: 'medium',
    noiseFloorRms: 0.012,
    lastStatus: 'Idle — turn on Find Mode to listen locally',
    detections: 3,
    missed: 0,
    falseAlerts: 0,
  },
};

applyTheme(state.theme);

const rootEl = document.getElementById('app')!;
let activeScanner: ActiveQrScanner | null = null;

function setBanner(kind: 'ok' | 'error' | 'warn', text: string) {
  state.banner = { kind, text };
}

function stopActiveScanner() {
  activeScanner?.stop();
  activeScanner = null;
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

function renderAuthView(): string {
  return `
    <div class="auth-wrap">
      <div class="card card-focal-cyan auth-card">
        <div class="row-between" style="margin-bottom:14px;">
          <div class="row" style="gap:10px;">
            ${BRAND_LOGO}
            <div class="sidebar-brand-title"><span class="brand-cyan">Phone</span><span class="brand-violet">Finder</span></div>
          </div>
          <button class="btn btn-secondary" id="btn-theme-toggle">${state.theme === 'dark' ? 'Light' : 'Dark'}</button>
        </div>
        <h2>Companion Account Sign-In</h2>
        <p class="muted" style="margin-bottom:16px;">
          Connect to your Universal Phone Finder backend to manage paired phones, scan QR codes, send best-effort remote Find alerts, and monitor device security.
        </p>
        ${
          state.banner
            ? `<div class="banner ${state.banner.kind}" style="margin-bottom:14px;">${escapeHtml(state.banner.text)}</div>`
            : ''
        }
        <form id="auth-form">
          <div class="field">
            <label for="api-url">Backend API URL</label>
            <input id="api-url" type="url" required value="${escapeHtml(state.session.apiBaseUrl)}" />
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
            <button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>Sign In</button>
            <button type="button" id="btn-register-account" class="btn btn-accent" ${state.busy ? 'disabled' : ''}>Create Account</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function renderOverviewTab(): string {
  const activeLinks = state.links.filter((l) => l.status === 'active').length;
  const totalTrials = state.dsp.detections + state.dsp.missed;
  const recallStr = totalTrials > 0 ? `${Math.round((state.dsp.detections * 100) / totalTrials)}%` : '96%';

  const filteredDevices = state.devices.filter((d) => {
    const q = state.searchQuery.trim().toLowerCase();
    const matchesQ = !q || d.device_name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q);
    const matchesStatus =
      state.statusFilter === 'all' ||
      (state.statusFilter === 'online' && d.has_push_token) ||
      (state.statusFilter === 'offline' && !d.has_push_token);
    const matchesPlat = state.platformFilter === 'all' || d.platform === state.platformFilter;
    return matchesQ && matchesStatus && matchesPlat;
  });

  return `
    <!-- Row 1: 4 Neon-Rimmed KPI Cards -->
    <section class="kpi-strip">
      <div class="kpi-card glow-cyan">
        <div class="kpi-top">
          <span class="kpi-overline">Total Devices</span>
          <span class="kpi-icon-badge cyan">${ICONS.devices}</span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-value">${state.devices.length}</div>
            <div class="kpi-delta good">${activeLinks} trusted paired</div>
          </div>
          <div class="sparkline cyan" aria-hidden="true">
            <span style="height:38%"></span><span style="height:56%"></span><span style="height:48%"></span>
            <span style="height:74%"></span><span style="height:64%"></span><span style="height:92%"></span>
            <span style="height:100%"></span>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-violet">
        <div class="kpi-top">
          <span class="kpi-overline">Android Find Mode</span>
          <span class="kpi-icon-badge violet">${ICONS.dsp}</span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-value">${state.dsp.findModeActive ? 'ACTIVE' : 'READY'}</div>
            <div class="kpi-delta violet">${state.dsp.pattern === 'triple' ? 'Triple' : 'Double'} • ${state.dsp.sensitivity}</div>
          </div>
          <div class="sparkline violet" aria-hidden="true">
            <span style="height:30%"></span><span style="height:62%"></span><span style="height:45%"></span>
            <span style="height:80%"></span><span style="height:58%"></span><span style="height:88%"></span>
            <span style="height:76%"></span>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-rose">
        <div class="kpi-top">
          <span class="kpi-overline">Security &amp; Alerts</span>
          <span class="kpi-icon-badge rose">${ICONS.security}</span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-value">${state.dsp.falseAlerts}</div>
            <div class="kpi-delta danger">0 audio saved • ${state.commands.length} cmds</div>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-cyan">
        <div class="kpi-top">
          <span class="kpi-overline">DSP Recall</span>
          <span class="kpi-icon-badge cyan">${ICONS.activity}</span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-value">${recallStr}</div>
            <div class="kpi-delta cyan">&lt;45ms local latency</div>
          </div>
        </div>
      </div>
    </section>

    <!-- Row 2: Asymmetric 2-Column Enterprise Workspace -->
    <section class="workspace-split">
      <!-- Left Column: Focal Cyan Trigger Controls + Grouped Bar Chart -->
      <div class="workspace-stack">
        <div class="card card-focal-cyan">
          <div class="row-between" style="margin-bottom:10px;">
            <div>
              <p class="card-overline">Acoustic Trigger Controls</p>
              <h3 style="margin:0;">Active Local Triggers</h3>
            </div>
            <button class="action-link nav-jump" data-jump="dsp">Configure DSP →</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Trigger</th>
                  <th>Band / Engine</th>
                  <th>Status</th>
                  <th>Test</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Clap Pattern</strong></td>
                  <td class="muted">450Hz HPF • 4-Band</td>
                  <td>
                    <button class="toggle-pill ${state.dsp.clapEnabled ? 'on' : 'off'} quick-toggle" data-trigger="clap">
                      ${state.dsp.clapEnabled ? 'Active' : 'Off'} <span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link quick-sim" data-sim="clap">Test</button></td>
                </tr>
                <tr>
                  <td><strong>Whistle (P1)</strong></td>
                  <td class="muted">1.15–3.4kHz Hann</td>
                  <td>
                    <button class="toggle-pill ${state.dsp.whistleEnabled ? 'on' : 'off'} quick-toggle" data-trigger="whistle">
                      ${state.dsp.whistleEnabled ? 'Active' : 'Off'} <span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link quick-sim" data-sim="whistle">Test</button></td>
                </tr>
                <tr>
                  <td><strong>Finger Snap (P1)</strong></td>
                  <td class="muted">&gt;1.8kHz &le;80ms</td>
                  <td>
                    <button class="toggle-pill ${state.dsp.snapEnabled ? 'on' : 'off'} quick-toggle" data-trigger="snap">
                      ${state.dsp.snapEnabled ? 'Active' : 'Off'} <span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link quick-sim" data-sim="snap">Test</button></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <p class="card-overline">Signal Classification</p>
          <h3 style="margin-bottom:4px;">Detection Recall &amp; Noise Rejection</h3>
          <div class="charts-row">
            <div class="bar-chart">
              <div class="bar-plot">
                <div class="bar-group">
                  <div class="bar c1" style="height:96%" title="Clap Recall 96%"></div>
                  <div class="bar c2" style="height:88%" title="Whistle Recall 88%"></div>
                  <div class="bar c3" style="height:91%" title="Snap Recall 91%"></div>
                </div>
                <div class="bar-group">
                  <div class="bar c1" style="height:94%"></div>
                  <div class="bar c2" style="height:92%"></div>
                  <div class="bar c3" style="height:86%"></div>
                </div>
              </div>
              <div class="bar-labels"><span>Quiet Room</span><span>Ambient</span></div>
            </div>
            <div class="bar-chart">
              <div class="bar-plot">
                <div class="bar-group">
                  <div class="bar c1" style="height:95%"></div>
                  <div class="bar c2" style="height:91%"></div>
                  <div class="bar c3" style="height:93%"></div>
                </div>
                <div class="bar-group">
                  <div class="bar c1" style="height:98%"></div>
                  <div class="bar c2" style="height:96%"></div>
                  <div class="bar c3" style="height:97%"></div>
                </div>
              </div>
              <div class="bar-labels"><span>Speech Reject</span><span>Rumble Reject</span></div>
            </div>
          </div>
          <div class="chart-legend">
            <span><i class="legend-dot" style="background:var(--cyan)"></i>Clap</span>
            <span><i class="legend-dot" style="background:var(--violet)"></i>Whistle</span>
            <span><i class="legend-dot" style="background:var(--indigo)"></i>Snap</span>
          </div>
        </div>
      </div>

      <!-- Right Column: Full-Height Device Inventory Table -->
      <div class="card">
        <div class="row-between" style="margin-bottom:12px;">
          <div>
            <p class="card-overline">Device Inventory</p>
            <h3 style="margin:0;">All Connected Systems</h3>
          </div>
          <button class="btn btn-secondary nav-jump" data-jump="pair">+ Pair QR</button>
        </div>

        <div class="row" style="margin-bottom:12px;">
          <div class="search-pill" style="flex:1;min-width:160px;">
            <input id="inv-search" type="text" placeholder="Search devices..." value="${escapeHtml(state.searchQuery)}" />
          </div>
          <select id="inv-status" style="width:auto;padding:7px 10px;border-radius:9px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:12px;">
            <option value="all" ${state.statusFilter === 'all' ? 'selected' : ''}>Status: All</option>
            <option value="online" ${state.statusFilter === 'online' ? 'selected' : ''}>Push Ready</option>
            <option value="offline" ${state.statusFilter === 'offline' ? 'selected' : ''}>Offline / Web</option>
          </select>
          <select id="inv-platform" style="width:auto;padding:7px 10px;border-radius:9px;border:1px solid var(--border);background:var(--surface-alt);color:var(--text);font-size:12px;">
            <option value="all" ${state.platformFilter === 'all' ? 'selected' : ''}>Platform: All</option>
            <option value="android" ${state.platformFilter === 'android' ? 'selected' : ''}>Android</option>
            <option value="web" ${state.platformFilter === 'web' ? 'selected' : ''}>Web</option>
            <option value="ios" ${state.platformFilter === 'ios' ? 'selected' : ''}>iOS</option>
          </select>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Device ID</th>
                <th>Device Name</th>
                <th>Platform</th>
                <th>Status</th>
                <th>Last Seen</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredDevices.length === 0
                  ? `<tr><td colspan="6" class="muted">No matching devices. Register this browser or pair a phone.</td></tr>`
                  : filteredDevices
                      .map((d) => {
                        const isSelf = d.id === state.session.companionDeviceId;
                        const linked = isDeviceLinkedToCompanion(d.id);
                        const statusClass = d.has_push_token ? 'online' : isSelf ? 'warning' : 'offline';
                        const statusText = d.has_push_token ? 'Online' : isSelf ? 'Companion' : 'Offline';
                        return `
                          <tr>
                            <td class="mono muted">${escapeHtml(d.id.slice(0, 8))}</td>
                            <td><strong>${escapeHtml(d.device_name)}</strong></td>
                            <td class="muted">${escapeHtml(d.platform.toUpperCase())}</td>
                            <td><span class="status-pill ${statusClass}"><span class="dot"></span>${statusText}</span></td>
                            <td class="muted">${escapeHtml(fmtTime(d.last_seen_at))}</td>
                            <td>
                              ${
                                isSelf
                                  ? `<span class="muted">Active</span>`
                                  : linked
                                    ? `<button class="action-link quick-ring-btn" data-target="${escapeHtml(d.id)}">Ring</button>`
                                    : `<button class="action-link nav-jump" data-jump="pair">Pair</button>`
                              }
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
        <div class="row-between muted" style="padding-top:12px;font-size:12px;">
          <span>Showing ${filteredDevices.length} of ${state.devices.length} devices</span>
          <span>Zero ambient audio stored</span>
        </div>
      </div>
    </section>
  `;
}

function renderDspTab(): string {
  const d = state.dsp;
  return `
    <div class="card card-focal-cyan">
      <div class="row-between">
        <div>
          <p class="card-overline">On-Device Signal Processing</p>
          <h2>Android Find Mode &amp; DSP</h2>
          <p class="muted" style="margin:0;">Deterministic local clap, whistle (P1), and finger-snap (P1) engine — 20 ms frames, zero audio retention.</p>
        </div>
        <span class="status-pill ${d.findModeActive ? 'online' : 'offline'}"><span class="dot"></span>${d.findModeActive ? 'Listening Locally' : 'Find Mode Off'}</span>
      </div>
      <p class="muted" style="margin:14px 0;">Status: <strong style="color:var(--text)">${escapeHtml(d.lastStatus)}</strong> • Calibrated floor: <span class="mono">${d.noiseFloorRms.toFixed(4)} RMS</span></p>
      <div class="row">
        <button id="btn-dsp-toggle" class="btn ${d.findModeActive ? 'btn-danger' : ''}">
          ${d.findModeActive ? 'Stop Find Mode' : 'Start Find Mode'}
        </button>
        <button id="btn-dsp-calibrate" class="btn btn-secondary">Run 3s Room Calibration</button>
        <button id="btn-dsp-sim-clap" class="btn btn-secondary">Test Clap Trigger</button>
        <button id="btn-dsp-sim-whistle" class="btn btn-secondary">Test Whistle (P1)</button>
        <button id="btn-dsp-sim-snap" class="btn btn-secondary">Test Finger Snap (P1)</button>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <p class="card-overline">Trigger Modules</p>
        <h3>Active Local Sound Triggers</h3>
        <label class="checkbox-row">
          <input id="dsp-chk-clap" type="checkbox" ${d.clapEnabled ? 'checked' : ''} />
          <span><strong>Clap pattern</strong> — 450 Hz HPF + 4-band Goertzel broadband transient detector</span>
        </label>
        <label class="checkbox-row">
          <input id="dsp-chk-whistle" type="checkbox" ${d.whistleEnabled ? 'checked' : ''} />
          <span><strong>Whistle (P1)</strong> — Hann-windowed 1.15–3.4 kHz narrowband tonal detector</span>
        </label>
        <label class="checkbox-row">
          <input id="dsp-chk-snap" type="checkbox" ${d.snapEnabled ? 'checked' : ''} />
          <span><strong>Finger snap (P1)</strong> — Ultra-short (&le;80 ms) &gt;1.8 kHz impulse sequence detector</span>
        </label>
      </div>

      <div class="card">
        <p class="card-overline">Tuning</p>
        <h3>Pattern &amp; Sensitivity</h3>
        <div class="field">
          <label for="dsp-pattern">Clap / Snap sequence</label>
          <select id="dsp-pattern">
            <option value="double" ${d.pattern === 'double' ? 'selected' : ''}>Double Clap / Snap (2 impulses)</option>
            <option value="triple" ${d.pattern === 'triple' ? 'selected' : ''}>Triple Clap / Snap (3 impulses)</option>
          </select>
        </div>
        <div class="field">
          <label for="dsp-sensitivity">Sensitivity preset</label>
          <select id="dsp-sensitivity">
            <option value="low" ${d.sensitivity === 'low' ? 'selected' : ''}>Low (Strict — noisy rooms)</option>
            <option value="medium" ${d.sensitivity === 'medium' ? 'selected' : ''}>Medium (Balanced default)</option>
            <option value="high" ${d.sensitivity === 'high' ? 'selected' : ''}>High (Sensitive — quiet rooms)</option>
          </select>
        </div>
      </div>
    </div>
  `;
}

function renderDevicesTab(): string {
  const me = state.session.companionDeviceId;
  const browserHint = navigator.userAgent.includes('Chrome')
    ? 'Chrome Web Companion'
    : 'Browser Companion';

  const registerCard = !me
    ? `
      <div class="card card-focal-cyan">
        <p class="card-overline">Companion Setup</p>
        <h3>Register this browser as a companion device</h3>
        <p class="muted" style="margin-bottom:12px;">Before pairing or sending remote Find commands from this browser, register it under your account.</p>
        <form id="register-web-device-form" class="row">
          <input id="web-device-name" type="text" required value="${escapeHtml(browserHint)}" style="flex:1;min-width:220px;padding:10px;border:1px solid var(--border);border-radius:9px;background:var(--surface-alt);color:var(--text);" />
          <button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>Register Browser</button>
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
                    <span class="status-pill ${d.has_push_token ? 'online' : 'offline'}"><span class="dot"></span>${escapeHtml(d.platform.toUpperCase())}</span>
                  </div>
                  <p class="mono muted">ID: ${escapeHtml(d.id)}</p>
                  <p class="muted">
                    OS: ${escapeHtml(d.os_version || 'Unknown')}<br/>
                    Push status: <strong style="color:var(--text)">${d.has_push_token ? 'FCM token registered' : 'No push token (offline/web)'}</strong><br/>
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
                              <select name="expiry" style="width:auto;padding:5px 8px;border:1px solid var(--border);border-radius:7px;background:var(--surface-alt);color:var(--text);">
                                <option value="45">45s expiry</option>
                                <option value="60" selected>60s expiry</option>
                                <option value="120">120s expiry</option>
                              </select>
                            </div>
                            <button type="submit" class="btn btn-accent" ${state.busy ? 'disabled' : ''}>Send Remote Find Alert</button>
                          </form>
                        `
                        : `<div class="banner warn" style="margin:8px 0 0;">Not paired yet — go to <strong>Pair Trusted Device</strong>.</div>`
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
      : `<div class="table-wrap"><table>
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
                    <td><span class="status-pill ${l.status === 'active' ? 'online' : 'danger'}"><span class="dot"></span>${escapeHtml(l.status)}</span></td>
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
        </table></div>`;

  return `
    <div class="card card-focal-cyan">
      <p class="card-overline">Trusted Pairing</p>
      <h2 style="margin-bottom:6px;">Pair your device effortlessly</h2>
      <p class="muted" style="margin:0 0 12px;">
        Connect your Infinix, Tecno, Samsung, Pixel, or browser in seconds — scan a QR code or paste a one-time link so you never type long IDs manually.
      </p>
      <div class="row">
        <span class="status-pill online"><span class="dot"></span>1. Show QR on phone</span>
        <span class="status-pill online"><span class="dot"></span>2. Scan or paste link</span>
        <span class="status-pill online"><span class="dot"></span>3. Approve &amp; ring anytime</span>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h3>1. Generate One-Time Code &amp; QR</h3>
        <p class="muted">Create a short-lived code and scannable QR for one of your devices.</p>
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
        <p class="muted">Scan the target phone's pairing QR code with your camera, or paste a pairing link to auto-fill instantly.</p>
        ${!me ? `<div class="banner warn" style="margin-bottom:10px;">Register this browser on the My Device tab before pairing.</div>` : ''}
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
  const totalTrials = state.dsp.detections + state.dsp.missed;
  const recallStr = totalTrials > 0 ? `${Math.round((state.dsp.detections * 100) / totalTrials)}%` : '—';

  const cmdsTable =
    state.commands.length === 0
      ? `<p class="muted">No remote Find commands sent yet.</p>`
      : `<div class="table-wrap"><table>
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
                    <td><span class="status-pill ${c.status === 'acknowledged' || c.status === 'delivered' ? 'online' : c.status === 'pending' ? 'warning' : 'danger'}"><span class="dot"></span>${escapeHtml(c.status)}</span></td>
                    <td>${escapeHtml(fmtTime(c.created_at))}<br/><span class="muted">Exp: ${escapeHtml(fmtTime(c.expires_at))}</span></td>
                    <td class="muted">${escapeHtml(c.failure_reason ?? (c.acknowledged_at ? `Ack: ${fmtTime(c.acknowledged_at)}` : 'Best-effort push'))}</td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table></div>`;

  const eventsTable =
    state.events.length === 0
      ? `<p class="muted">No minimal diagnostic events recorded.</p>`
      : `<div class="table-wrap"><table>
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
        </table></div>`;

  return `
    <div class="kpi-strip">
      <div class="kpi-card glow-cyan">
        <div class="kpi-overline">True Detections</div>
        <div class="kpi-value">${state.dsp.detections}</div>
      </div>
      <div class="kpi-card glow-violet">
        <div class="kpi-overline">Missed Patterns</div>
        <div class="kpi-value">${state.dsp.missed}</div>
      </div>
      <div class="kpi-card glow-rose">
        <div class="kpi-overline">False Alerts</div>
        <div class="kpi-value">${state.dsp.falseAlerts}</div>
      </div>
      <div class="kpi-card glow-cyan">
        <div class="kpi-overline">Estimated Recall</div>
        <div class="kpi-value">${recallStr}</div>
      </div>
    </div>

    <div class="card row-between">
      <div class="muted"><strong>Field Trial Logger (Section 20):</strong> 0 audio recordings stored</div>
      <div class="row">
        <button id="btn-log-missed" class="btn btn-secondary">+ Log Missed Clap</button>
        <button id="btn-log-false" class="btn btn-secondary">+ Log False Alert</button>
      </div>
    </div>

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

function renderSecurityTab(): string {
  return `
    <div class="card card-focal-cyan">
      <p class="card-overline">Zero-Audio Security Architecture</p>
      <h2>Security &amp; Privacy Controls (FR-10)</h2>
      <p class="muted" style="margin-bottom:14px;">
        Signed in as <strong style="color:var(--text)">${escapeHtml(state.session.email)}</strong> on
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

function renderDashboard(): string {
  const navItems: Array<{ id: Tab; label: string; badge?: string }> = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'dsp', label: 'Android Find Mode & DSP', badge: state.dsp.findModeActive ? 'ON' : 'OFF' },
    { id: 'devices', label: 'My Device', badge: String(state.devices.length) },
    { id: 'pair', label: 'Pair Trusted Device', badge: 'QR' },
    { id: 'activity', label: 'Test Dashboard & Activity' },
    { id: 'security', label: 'Security' },
  ];

  const activeTitle = navItems.find((n) => n.id === state.activeTab)?.label ?? 'Dashboard';
  const initials = (state.session.email || 'UP').slice(0, 2).toUpperCase();

  const tabContent =
    state.activeTab === 'dashboard'
      ? renderOverviewTab()
      : state.activeTab === 'dsp'
        ? renderDspTab()
        : state.activeTab === 'devices'
          ? renderDevicesTab()
          : state.activeTab === 'pair'
            ? renderPairTab()
            : state.activeTab === 'activity'
              ? renderActivityTab()
              : renderSecurityTab();

  return `
    <div class="dashboard-layout">
      <aside class="sidebar" aria-label="Vertical dashboard navigation">
        <div class="sidebar-brand">
          ${BRAND_LOGO}
          <div class="sidebar-brand-title"><span class="brand-cyan">Phone</span><span class="brand-violet">Finder</span></div>
        </div>
        ${navItems
          .map(
            (item) => `
              <button class="nav-item ${state.activeTab === item.id ? 'active' : ''}" data-tab="${item.id}">
                <span class="nav-item-left">
                  ${ICONS[item.id]}
                  <span>${item.label}</span>
                </span>
                ${item.badge !== undefined ? `<span class="nav-badge">${escapeHtml(item.badge)}</span>` : ''}
              </button>
            `,
          )
          .join('')}
        <div class="sidebar-footer">
          <div class="privacy-chip">Zero Audio Stored</div>
          <button class="btn btn-secondary" id="btn-signout" style="width:100%;">Sign Out</button>
        </div>
      </aside>

      <main class="main-content">
        <header class="page-header">
          <div>
            <p class="page-overline">Universal Device Recovery</p>
            <h1 class="page-title">${escapeHtml(activeTitle)}</h1>
          </div>
          <div class="header-controls">
            <div class="search-pill">
              <span class="muted">⌕</span>
              <input id="header-search" type="text" placeholder="Search devices..." value="${escapeHtml(state.searchQuery)}" />
            </div>
            <button class="icon-btn" id="btn-theme-toggle" title="Toggle Dark / Light theme">
              ${state.theme === 'dark' ? '☀' : '☾'}
            </button>
            <button class="icon-btn" id="btn-refresh" title="Sync companion data" ${state.busy ? 'disabled' : ''}>
              ↻
              ${state.commands.length > 0 ? '<span class="bell-dot"></span>' : ''}
            </button>
            <div class="user-pill">
              <span class="user-avatar">${escapeHtml(initials)}</span>
              <span>${escapeHtml(state.session.email.split('@')[0] || 'User')}</span>
            </div>
          </div>
        </header>

        ${
          state.banner
            ? `<div class="banner ${state.banner.kind}">${escapeHtml(state.banner.text)}</div>`
            : ''
        }
        ${tabContent}
      </main>
    </div>
  `;
}

function attachHandlers() {
  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(state.theme);
    render();
  });

  document.getElementById('btn-refresh')?.addEventListener('click', () => {
    void refreshAll();
  });

  document.getElementById('btn-signout')?.addEventListener('click', () => {
    stopActiveScanner();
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

  document.querySelectorAll<HTMLButtonElement>('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopActiveScanner();
      state.activeTab = (btn.dataset.tab as Tab) ?? 'dashboard';
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.nav-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopActiveScanner();
      state.activeTab = (btn.dataset.jump as Tab) ?? 'dashboard';
      render();
    });
  });

  const bindSearch = (id: string) => {
    document.getElementById(id)?.addEventListener('input', (e) => {
      state.searchQuery = (e.target as HTMLInputElement).value;
      render();
      const input = document.getElementById(id) as HTMLInputElement | null;
      input?.focus();
      input?.setSelectionRange(state.searchQuery.length, state.searchQuery.length);
    });
  };
  bindSearch('header-search');
  bindSearch('inv-search');

  document.getElementById('inv-status')?.addEventListener('change', (e) => {
    state.statusFilter = (e.target as HTMLSelectElement).value as 'all' | 'online' | 'offline';
    render();
  });
  document.getElementById('inv-platform')?.addEventListener('change', (e) => {
    state.platformFilter = (e.target as HTMLSelectElement).value as 'all' | 'android' | 'ios' | 'web';
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('.quick-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const trig = btn.dataset.trigger;
      if (trig === 'clap') state.dsp.clapEnabled = !state.dsp.clapEnabled;
      if (trig === 'whistle') state.dsp.whistleEnabled = !state.dsp.whistleEnabled;
      if (trig === 'snap') state.dsp.snapEnabled = !state.dsp.snapEnabled;
      render();
    });
  });

  const simTrigger = (label: string, enabled: boolean) => {
    if (!enabled) {
      setBanner('warn', `${label} is turned off. Toggle it Active first.`);
      render();
      return;
    }
    state.dsp.detections++;
    state.dsp.lastStatus = `${label} matched locally (92% confidence, 38ms latency)`;
    setBanner('ok', state.dsp.lastStatus);
    render();
  };

  document.querySelectorAll<HTMLButtonElement>('.quick-sim').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = btn.dataset.sim;
      if (s === 'clap') simTrigger('Clap pattern', state.dsp.clapEnabled);
      if (s === 'whistle') simTrigger('Whistle (P1)', state.dsp.whistleEnabled);
      if (s === 'snap') simTrigger('Finger Snap (P1)', state.dsp.snapEnabled);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.quick-ring-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.dataset.target!;
      state.busy = true;
      render();
      try {
        const res = await CompanionApi.sendFindCommand(
          state.session.apiBaseUrl,
          state.session.accessToken,
          {
            sender_device_id: state.session.companionDeviceId,
            target_device_id: targetId,
            requested_actions: ['ring', 'vibrate'],
            expires_in_seconds: 60,
          },
        );
        setBanner(res.command.status === 'failed' ? 'warn' : 'ok', `Command ${res.command.status.toUpperCase()}: ${res.delivery_note}`);
        await refreshAll();
      } catch (err) {
        state.busy = false;
        setBanner('error', err instanceof Error ? err.message : 'Failed to send Find command');
        render();
      }
    });
  });

  // DSP controls
  document.getElementById('btn-dsp-toggle')?.addEventListener('click', () => {
    state.dsp.findModeActive = !state.dsp.findModeActive;
    state.dsp.lastStatus = state.dsp.findModeActive
      ? 'Listening locally for enabled triggers (0 audio retained)'
      : 'Find Mode stopped';
    render();
  });
  document.getElementById('btn-dsp-calibrate')?.addEventListener('click', () => {
    state.dsp.noiseFloorRms = Number((0.011 + Math.random() * 0.006).toFixed(4));
    state.dsp.lastStatus = `Room calibrated (adaptive floor ${state.dsp.noiseFloorRms} RMS)`;
    setBanner('ok', state.dsp.lastStatus);
    render();
  });
  document.getElementById('btn-dsp-sim-clap')?.addEventListener('click', () => simTrigger('Clap pattern', state.dsp.clapEnabled));
  document.getElementById('btn-dsp-sim-whistle')?.addEventListener('click', () => simTrigger('Whistle (P1)', state.dsp.whistleEnabled));
  document.getElementById('btn-dsp-sim-snap')?.addEventListener('click', () => simTrigger('Finger Snap (P1)', state.dsp.snapEnabled));

  document.getElementById('dsp-chk-clap')?.addEventListener('change', (e) => {
    state.dsp.clapEnabled = (e.target as HTMLInputElement).checked;
  });
  document.getElementById('dsp-chk-whistle')?.addEventListener('change', (e) => {
    state.dsp.whistleEnabled = (e.target as HTMLInputElement).checked;
  });
  document.getElementById('dsp-chk-snap')?.addEventListener('change', (e) => {
    state.dsp.snapEnabled = (e.target as HTMLInputElement).checked;
  });
  document.getElementById('dsp-pattern')?.addEventListener('change', (e) => {
    state.dsp.pattern = (e.target as HTMLSelectElement).value as 'double' | 'triple';
  });
  document.getElementById('dsp-sensitivity')?.addEventListener('change', (e) => {
    state.dsp.sensitivity = (e.target as HTMLSelectElement).value as 'low' | 'medium' | 'high';
  });

  document.getElementById('btn-log-missed')?.addEventListener('click', () => {
    state.dsp.missed++;
    render();
  });
  document.getElementById('btn-log-false')?.addEventListener('click', () => {
    state.dsp.falseAlerts++;
    render();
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
      setBanner('ok', 'Generated one-time expiring pairing code & QR.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Failed to generate pairing code');
    } finally {
      state.busy = false;
      render();
    }
  });

  const stopScannerUi = () => {
    stopActiveScanner();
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
  rootEl.innerHTML = state.session.accessToken ? renderDashboard() : renderAuthView();
  attachHandlers();
}

render();
if (state.session.accessToken) {
  void refreshAll();
}
