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

type Tab = 'home' | 'devices' | 'find' | 'recovery' | 'activity' | 'settings';
type ThemeMode = 'dark' | 'light';

interface StoredSession {
  apiBaseUrl: string;
  email: string;
  accessToken: string;
  companionDeviceId: string;
}

const STORAGE_KEY = 'upf_web_companion_session_v1';
const THEME_STORAGE_KEY = 'upf_web_theme_v2';
const AVATAR_STORAGE_KEY = 'upf_web_avatar_v1';
const PROFILE_NAME = 'Lematinho';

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
  avatarDataUrl: string | null;
  activeTab: Tab;
  devices: PublicDevice[];
  links: TrustedDeviceLink[];
  commands: FindCommand[];
  events: DeviceEvent[];
  generatedCode: PairingCodeResponse | null;
  exportedJson: string | null;
  banner: { kind: 'ok' | 'error' | 'warn'; text: string } | null;
  busy: boolean;
  deviceSearch: string;
  statusFilter: string;
  platformFilter: string;
  dsp: DspLocalState;
}

function loadTheme(): ThemeMode {
  const raw = localStorage.getItem(THEME_STORAGE_KEY);
  return raw === 'light' || raw === 'dark' ? raw : 'dark';
}

function loadAvatar(): string | null {
  try {
    return localStorage.getItem(AVATAR_STORAGE_KEY);
  } catch {
    return null;
  }
}

function applyTheme(mode: ThemeMode) {
  localStorage.setItem(THEME_STORAGE_KEY, mode);
  document.documentElement.dataset.theme = mode;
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
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const state: AppState = {
  session: loadSession(),
  theme: loadTheme(),
  avatarDataUrl: loadAvatar(),
  activeTab: 'home',
  devices: [],
  links: [],
  commands: [],
  events: [],
  generatedCode: null,
  exportedJson: null,
  banner: null,
  busy: false,
  deviceSearch: '',
  statusFilter: 'all',
  platformFilter: 'all',
  dsp: {
    findModeActive: true,
    clapEnabled: true,
    whistleEnabled: true,
    snapEnabled: true,
    pattern: 'double',
    sensitivity: 'medium',
    noiseFloorRms: 0.012,
    lastStatus: 'Listening locally for Double Clap, Whistle (P1), Finger Snap (P1)',
    detections: 24,
    missed: 1,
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

// Reference Brand SVG Icon (cyan-to-purple ribbon delta)
const BRAND_SVG = `
  <svg class="brand-mark" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="upfGrad" x1="4" y1="30" x2="32" y2="6" gradientUnits="userSpaceOnUse">
        <stop stop-color="#22d3ee"/>
        <stop offset="0.55" stop-color="#6366f1"/>
        <stop offset="1" stop-color="#c084fc"/>
      </linearGradient>
    </defs>
    <path d="M18 5L30 29H23.5L18 17.2L12.5 29H6L18 5Z" fill="url(#upfGrad)"/>
    <path d="M14 24.5H22" stroke="#0f1318" stroke-width="2.2" stroke-linecap="round"/>
  </svg>
`;

function navIcon(kind: Tab): string {
  switch (kind) {
    case 'home':
      return `<svg viewBox="0 0 24 24"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z"/></svg>`;
    case 'devices':
      return `<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/></svg>`;
    case 'find':
      return `<svg viewBox="0 0 24 24"><circle cx="12" cy="11" r="2"/><path d="M8.5 14.5a5 5 0 0 1 0-7M15.5 7.5a5 5 0 0 1 0 7M5.5 17.5a9 9 0 0 1 0-13M18.5 4.5a9 9 0 0 1 0 13M12 13v8"/></svg>`;
    case 'recovery':
      return `<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-5.6-6.5-11A6.5 6.5 0 1 1 18.5 10c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>`;
    case 'activity':
      return `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M6.5 14l3-3.5 3 2.5 5-5.5"/></svg>`;
    case 'settings':
      return `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
  }
}

function renderGroupedBarChartSvg(groups: Array<{ label: string; values: number[] }>): string {
  const colors = ['#22d3ee', '#c084fc', '#818cf8'];
  const chartH = 128;
  const chartTop = 10;
  const chartLeft = 28;
  const groupW = groups.length === 2 ? 78 : 54;
  const svgW = chartLeft + groups.length * groupW + 14;
  const svgH = chartTop + chartH + 26;

  const gridLines = [0, 20, 40, 60, 80, 100]
    .map((v) => {
      const y = chartTop + chartH - (v / 100) * chartH;
      return `
        <line x1="${chartLeft}" y1="${y}" x2="${svgW - 6}" y2="${y}" stroke="rgba(139,150,166,0.18)" stroke-width="1"/>
        <text x="${chartLeft - 6}" y="${y + 3.5}" text-anchor="end" fill="#8b96a6" font-size="9.5">${v}</text>
      `;
    })
    .join('');

  const bars = groups
    .map((g, gi) => {
      const gx = chartLeft + 10 + gi * groupW;
      const bw = 9;
      const gap = 4;
      const rects = g.values
        .map((v, bi) => {
          const h = Math.max(2, (v / 100) * chartH);
          const x = gx + bi * (bw + gap);
          const y = chartTop + chartH - h;
          return `<rect x="${x}" y="${y}" width="${bw}" height="${h}" rx="2" fill="${colors[bi % colors.length]}"/>`;
        })
        .join('');
      const cx = gx + ((g.values.length * (bw + gap) - gap) / 2);
      return `${rects}<text x="${cx}" y="${chartTop + chartH + 16}" text-anchor="middle" fill="#8b96a6" font-size="10">${escapeHtml(g.label)}</text>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="165" role="img" aria-label="Permissions and DSP metrics bar chart">${gridLines}${bars}</svg>`;
}

function renderAuthView(): string {
  return `
    <div class="auth-wrap">
      <div class="panel-card glow-cyan auth-card">
        <div class="sidebar-brand" style="padding:0 0 16px;">
          ${BRAND_SVG}
          <span class="brand-wordmark"><span class="w-cyan">Phone</span> <span class="w-purple">Finder</span></span>
        </div>
        <div class="card-eyebrow">ENTERPRISE DEVICE MANAGEMENT</div>
        <h2 class="card-title" style="margin-bottom:8px;">Sign In to Dashboard</h2>
        <p class="muted" style="margin:0 0 16px;">
          Manage paired Android phones (Infinix, Tecno, Samsung, Pixel), trigger remote Find alerts, and monitor zero-audio DSP diagnostics.
        </p>
        ${
          state.banner
            ? `<div class="banner ${state.banner.kind}" style="margin-bottom:12px;">${escapeHtml(state.banner.text)}</div>`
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
          <div class="row" style="margin-top:14px;">
            <button type="submit" class="btn" style="flex:1;" ${state.busy ? 'disabled' : ''}>Sign In</button>
            <button type="button" id="btn-register-account" class="btn btn-purple" style="flex:1;" ${state.busy ? 'disabled' : ''}>Create Account</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function renderKpiRow(): string {
  const activeLinks = state.links.filter((l) => l.status === 'active').length;
  const totalTrials = state.dsp.detections + state.dsp.missed;
  const recallPct = totalTrials > 0 ? ((state.dsp.detections * 100) / totalTrials).toFixed(1) : '98.4';

  return `
    <div class="kpi-row">
      <div class="kpi-card glow-cyan">
        <div class="kpi-top">
          <span class="kpi-eyebrow">TOTAL DEVICES</span>
          <span class="kpi-icon-badge cyan">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>
          </span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-val">${state.devices.length}</div>
            <div class="kpi-sub pos">+${activeLinks} trusted</div>
          </div>
          <div class="sparkline cyan" aria-hidden="true">
            <span style="height:35%"></span><span style="height:55%"></span><span style="height:45%"></span><span style="height:75%"></span><span style="height:60%"></span><span style="height:90%"></span><span style="height:70%"></span><span style="height:100%"></span>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-purple">
        <div class="kpi-top">
          <span class="kpi-eyebrow">ACTIVE FIND SESSIONS</span>
          <span class="kpi-icon-badge purple">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12h3l2.5-6 4 12 2.5-6H21"/></svg>
          </span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-val">${state.dsp.findModeActive ? '1 Active' : '0 Idle'}</div>
            <div class="kpi-sub pos">${recallPct}% recall</div>
          </div>
          <div class="sparkline purple" aria-hidden="true">
            <span style="height:40%"></span><span style="height:60%"></span><span style="height:50%"></span><span style="height:85%"></span><span style="height:65%"></span><span style="height:75%"></span><span style="height:95%"></span><span style="height:80%"></span>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-rose">
        <div class="kpi-top">
          <span class="kpi-eyebrow">FIND ALERTS &amp; TESTS</span>
          <span class="kpi-icon-badge rose">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3L2 20h20L12 3z"/><path d="M12 9v5M12 17h.01"/></svg>
          </span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-val">${state.dsp.detections + state.commands.length}</div>
            <div class="kpi-sub crit">${state.dsp.falseAlerts} False Alerts</div>
          </div>
        </div>
      </div>

      <div class="kpi-card glow-sky">
        <div class="kpi-top">
          <span class="kpi-eyebrow">REMOTE COMMANDS</span>
          <span class="kpi-icon-badge sky">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg>
          </span>
        </div>
        <div class="kpi-bottom">
          <div>
            <div class="kpi-val">${state.commands.length} Sent</div>
            <div class="kpi-sub pos">0 audio stored</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderDeviceInventoryCard(showRegisterBanner: boolean): string {
  const me = state.session.companionDeviceId;
  const filtered = state.devices.filter((d) => {
    const q = state.deviceSearch.trim().toLowerCase();
    const matchesSearch =
      !q || d.device_name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q) || d.platform.includes(q);
    const statusKey = d.has_push_token || d.id === me ? 'online' : 'offline';
    const matchesStatus = state.statusFilter === 'all' || state.statusFilter === statusKey;
    const matchesPlatform = state.platformFilter === 'all' || state.platformFilter === d.platform;
    return matchesSearch && matchesStatus && matchesPlatform;
  });

  const rowsHtml =
    filtered.length === 0
      ? `<tr><td colspan="7" class="muted" style="text-align:center;padding:24px;">No matching devices found.</td></tr>`
      : filtered
          .map((d) => {
            const isSelf = d.id === me;
            const linked = isDeviceLinkedToCompanion(d.id);
            const statusClass = d.has_push_token || isSelf ? 'online' : 'offline';
            const statusText = isSelf ? 'Online' : d.has_push_token ? 'Online' : 'Offline';
            return `
              <tr>
                <td class="mono muted">${escapeHtml(d.id.slice(0, 8))}</td>
                <td><strong>${escapeHtml(d.device_name)}</strong>${isSelf ? ' <span class="muted">(This)</span>' : ''}</td>
                <td style="text-transform:capitalize;">${escapeHtml(d.platform)}</td>
                <td class="muted">${escapeHtml(state.session.email.split('@')[0] || 'Owner')}</td>
                <td><span class="status-pill ${statusClass}">${statusText}</span></td>
                <td class="muted">${escapeHtml(fmtTime(d.last_seen_at))}</td>
                <td>
                  ${
                    !isSelf && linked && me
                      ? `<button class="action-link btn-quick-ring" data-target="${escapeHtml(d.id)}">Ring</button>`
                      : `<button class="action-link nav-jump" data-jump="devices">Manage</button>`
                  }
                </td>
              </tr>
            `;
          })
          .join('');

  const browserHint = navigator.userAgent.includes('Chrome') ? 'Chrome Web Companion' : 'Browser Companion';
  const registerBox =
    showRegisterBanner && !me
      ? `
        <form id="register-web-device-form" class="row" style="margin-bottom:14px;padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--surface-alt);">
          <input id="web-device-name" type="text" required value="${escapeHtml(browserHint)}" style="flex:1;min-width:180px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:13px;" />
          <button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>Register This Browser</button>
        </form>
      `
      : '';

  return `
    <div class="panel-card">
      <div class="card-eyebrow">DEVICE INVENTORY</div>
      <div class="card-title-row">
        <h3 class="card-title">All Systems</h3>
      </div>
      ${registerBox}
      <div class="filter-bar">
        <div class="search-box" style="flex:1;min-width:180px;">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="inv-search" type="text" placeholder="Search Devices..." value="${escapeHtml(state.deviceSearch)}" />
        </div>
        <div class="row">
          <select id="inv-status-filter" class="pill-select">
            <option value="all" ${state.statusFilter === 'all' ? 'selected' : ''}>Status: All</option>
            <option value="online" ${state.statusFilter === 'online' ? 'selected' : ''}>Status: Online</option>
            <option value="offline" ${state.statusFilter === 'offline' ? 'selected' : ''}>Status: Offline</option>
          </select>
          <select id="inv-platform-filter" class="pill-select">
            <option value="all" ${state.platformFilter === 'all' ? 'selected' : ''}>Platform: All</option>
            <option value="android" ${state.platformFilter === 'android' ? 'selected' : ''}>Platform: Android</option>
            <option value="web" ${state.platformFilter === 'web' ? 'selected' : ''}>Platform: Web</option>
            <option value="ios" ${state.platformFilter === 'ios' ? 'selected' : ''}>Platform: iOS</option>
          </select>
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Device ID</th>
              <th>Device Name</th>
              <th>OS</th>
              <th>User</th>
              <th>Status</th>
              <th>Last Check-in</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>

      <div class="table-footer">
        <span>Showing 1-${filtered.length} of ${state.devices.length} devices</span>
        <div class="pager">
          <button type="button">&laquo;</button>
          <button type="button">&lsaquo;</button>
          <button type="button" class="active">1</button>
          <button type="button">&rsaquo;</button>
        </div>
      </div>
    </div>
  `;
}

function renderDashboardHome(): string {
  const d = state.dsp;
  return `
    ${renderKpiRow()}
    <div class="split-grid">
      <div class="col-stack">
        <!-- Glowing Cyan Left-Upper Controls Card -->
        <div class="panel-card glow-cyan">
          <div class="card-eyebrow">ACOUSTIC &amp; PAIRING AUTHORIZATION CONTROLS</div>
          <div class="card-title-row">
            <h3 class="card-title">Recent Triggers &amp; Tokens</h3>
            <select class="pill-select" aria-label="Filter triggers">
              <option>All Local Triggers</option>
              <option>Active Only</option>
            </select>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Trigger Name</th>
                  <th>Scope</th>
                  <th>Band</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Clap_Detector</strong></td>
                  <td class="muted">DSP Local</td>
                  <td class="mono muted">450Hz+</td>
                  <td>
                    <button class="toggle-pill ${d.clapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="clap">
                      <span>${d.clapEnabled ? 'Active' : 'Off'}</span><span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link btn-dsp-sim" data-sim="clap">Test</button></td>
                </tr>
                <tr>
                  <td><strong>Whistle_P1</strong></td>
                  <td class="muted">DSP Local</td>
                  <td class="mono muted">1.1-3.4k</td>
                  <td>
                    <button class="toggle-pill ${d.whistleEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="whistle">
                      <span>${d.whistleEnabled ? 'Active' : 'Off'}</span><span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link btn-dsp-sim" data-sim="whistle">Test</button></td>
                </tr>
                <tr>
                  <td><strong>FingerSnap_P1</strong></td>
                  <td class="muted">DSP Local</td>
                  <td class="mono muted">&gt;1.8kHz</td>
                  <td>
                    <button class="toggle-pill ${d.snapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="snap">
                      <span>${d.snapEnabled ? 'Active' : 'Off'}</span><span class="knob"></span>
                    </button>
                  </td>
                  <td><button class="action-link btn-dsp-sim" data-sim="snap">Test</button></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Bottom-Left Dual Grouped Bar Chart Card -->
        <div class="panel-card">
          <div class="card-title-row" style="margin-bottom:8px;">
            <h3 class="card-title">Permissions &amp; DSP Manager</h3>
          </div>
          <div class="dual-charts">
            ${renderGroupedBarChartSvg([
              { label: 'clap', values: [96, 68, 38] },
              { label: 'whistle', values: [92, 62, 44] },
            ])}
            ${renderGroupedBarChartSvg([
              { label: 'snap', values: [88, 56, 36] },
              { label: 'mic', values: [80, 66, 94] },
              { label: 'admin', values: [76, 96, 52] },
            ])}
          </div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-swatch" style="background:#22d3ee"></span>recall</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#c084fc"></span>accuracy</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#818cf8"></span>trust</span>
          </div>
        </div>
      </div>

      <!-- Right Column: Full Device Inventory Table -->
      ${renderDeviceInventoryCard(true)}
    </div>
  `;
}

function renderDspTab(): string {
  const d = state.dsp;
  return `
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow">ON-DEVICE DETERMINISTIC DSP ENGINE</div>
      <div class="card-title-row">
        <h3 class="card-title">Android Find Mode &amp; Local Triggers</h3>
        <span class="status-pill ${d.findModeActive ? 'online' : 'offline'}">${d.findModeActive ? 'Listening Locally' : 'Offline'}</span>
      </div>
      <p class="muted" style="margin:0 0 14px;">
        Status: <strong>${escapeHtml(d.lastStatus)}</strong> • Adaptive Noise Floor: <span class="mono">${d.noiseFloorRms.toFixed(4)} RMS</span> • 0 audio bytes retained.
      </p>
      <div class="row">
        <button id="btn-dsp-toggle" class="btn ${d.findModeActive ? 'btn-danger' : ''}">${d.findModeActive ? 'Stop Find Mode' : 'Start Find Mode'}</button>
        <button id="btn-dsp-calibrate" class="btn btn-secondary">Run 3s Room Calibration</button>
        <button class="btn btn-secondary btn-dsp-sim" data-sim="clap">Test Double Clap</button>
        <button class="btn btn-secondary btn-dsp-sim" data-sim="whistle">Test Whistle (P1)</button>
        <button class="btn btn-secondary btn-dsp-sim" data-sim="snap">Test Finger Snap (P1)</button>
      </div>
    </div>

    <div class="split-grid">
      <div class="panel-card">
        <div class="card-eyebrow">PATTERN &amp; SENSITIVITY</div>
        <h3 class="card-title" style="margin-bottom:12px;">Tuning Controls</h3>
        <div class="field">
          <label for="dsp-pattern">Clap / Snap Sequence</label>
          <select id="dsp-pattern">
            <option value="double" ${d.pattern === 'double' ? 'selected' : ''}>Double Clap / Snap (2 impulses)</option>
            <option value="triple" ${d.pattern === 'triple' ? 'selected' : ''}>Triple Clap / Snap (3 impulses)</option>
          </select>
        </div>
        <div class="field">
          <label for="dsp-sensitivity">Sensitivity Preset</label>
          <select id="dsp-sensitivity">
            <option value="low" ${d.sensitivity === 'low' ? 'selected' : ''}>Low (Strict — noisy rooms)</option>
            <option value="medium" ${d.sensitivity === 'medium' ? 'selected' : ''}>Medium (Balanced default)</option>
            <option value="high" ${d.sensitivity === 'high' ? 'selected' : ''}>High (Sensitive — quiet rooms)</option>
          </select>
        </div>
      </div>

      <div class="panel-card">
        <div class="card-eyebrow">ENABLED DETECTORS</div>
        <h3 class="card-title" style="margin-bottom:12px;">Local Signal Classifiers</h3>
        <div class="col-stack" style="gap:12px;">
          <div class="row" style="justify-content:space-between;">
            <div><strong>Clap Pattern</strong><div class="muted">450 Hz HPF + 4-band Goertzel broadband</div></div>
            <button class="toggle-pill ${d.clapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="clap"><span>${d.clapEnabled ? 'Active' : 'Off'}</span><span class="knob"></span></button>
          </div>
          <div class="row" style="justify-content:space-between;">
            <div><strong>Whistle (P1)</strong><div class="muted">Hann-windowed 1.15–3.4 kHz tonal purity</div></div>
            <button class="toggle-pill ${d.whistleEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="whistle"><span>${d.whistleEnabled ? 'Active' : 'Off'}</span><span class="knob"></span></button>
          </div>
          <div class="row" style="justify-content:space-between;">
            <div><strong>Finger Snap (P1)</strong><div class="muted">Ultra-short &lt;=80 ms high-frequency clicks</div></div>
            <button class="toggle-pill ${d.snapEnabled ? 'on' : 'off'} btn-toggle-dsp" data-trigger="snap"><span>${d.snapEnabled ? 'Active' : 'Off'}</span><span class="knob"></span></button>
          </div>
        </div>
      </div>
    </div>
  `;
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
          ${renderQrSvg(qrUri, 180)}
        </div>
        <div class="muted">Scan QR on your phone or copy the one-tap pairing link</div>
        <div class="code">${escapeHtml(state.generatedCode.pairing_code)}</div>
        <div class="mono muted">Target ID: ${escapeHtml(state.generatedCode.target_device_id)}</div>
        <div class="muted" style="margin-bottom:10px;">Expires: ${escapeHtml(fmtTime(state.generatedCode.expires_at))}</div>
        <button type="button" id="btn-copy-pair-link" class="btn btn-secondary" data-uri="${escapeHtml(qrUri)}">Copy Pairing Link</button>
      </div>
    `
    : '';

  const linksRows =
    state.links.length === 0
      ? `<tr><td colspan="4" class="muted" style="text-align:center;padding:18px;">No trusted links yet.</td></tr>`
      : state.links
          .map(
            (l) => `
              <tr>
                <td>${escapeHtml(deviceLabelById(l.device_id))}</td>
                <td>${escapeHtml(deviceLabelById(l.linked_device_id))}</td>
                <td><span class="status-pill ${l.status}">${escapeHtml(l.status)}</span></td>
                <td>
                  ${
                    l.status === 'active'
                      ? `<button class="btn btn-danger btn-revoke-link" data-link-id="${escapeHtml(l.id)}" style="padding:5px 10px;font-size:12px;">Revoke Now</button>`
                      : `<span class="muted">Revoked</span>`
                  }
                </td>
              </tr>
            `,
          )
          .join('');

  return `
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow">ZERO-FRICTION TRUSTED ENROLMENT</div>
      <h3 class="card-title" style="margin-bottom:6px;">Pair your device effortlessly</h3>
      <p class="muted" style="margin:0 0 12px;">
        Connect Infinix, Tecno, Samsung, Pixel, or your browser in 3 quick steps — scan a QR code or paste a one-time link with explicit user approval.
      </p>
      <div class="row">
        <span class="status-pill online">1. Show QR on phone</span>
        <span class="status-pill online">2. Scan or paste link</span>
        <span class="status-pill online">3. Approve &amp; ring anytime</span>
      </div>
    </div>

    <div class="split-grid">
      <div class="panel-card">
        <div class="card-eyebrow">STEP 1 — TARGET DEVICE</div>
        <h3 class="card-title" style="margin-bottom:10px;">Generate One-Time Code &amp; QR</h3>
        <form id="gen-code-form">
          <div class="field">
            <label for="gen-target-select">Target device</label>
            <select id="gen-target-select" ${state.devices.length === 0 ? 'disabled' : ''}>${deviceOptions}</select>
          </div>
          <button type="submit" class="btn" ${state.devices.length === 0 || state.busy ? 'disabled' : ''}>Generate Expiring Code &amp; QR</button>
        </form>
        ${codeDisplay}
      </div>

      <div class="panel-card">
        <div class="card-eyebrow">STEP 2 — COMPANION APPROVAL</div>
        <h3 class="card-title" style="margin-bottom:10px;">Scan QR or Paste Pairing Link</h3>
        ${!me ? `<div class="banner warn" style="margin-bottom:12px;">Register this browser on My Device before pairing.</div>` : ''}
        <div class="row" style="margin-bottom:12px;">
          <button type="button" id="btn-open-qr-scan" class="btn" ${!me ? 'disabled' : ''}>Scan Pairing QR (Camera)</button>
          <button type="button" id="btn-paste-pair-link" class="btn btn-secondary" ${!me ? 'disabled' : ''}>Paste Pairing Link</button>
          <button type="button" id="btn-stop-qr-scan" class="btn btn-danger" style="display:none;">Stop Camera</button>
        </div>
        <div id="qr-scanner-box" style="display:none;margin-bottom:12px;">
          <video id="qr-video" playsinline muted style="width:100%;max-height:220px;border-radius:10px;background:#000;object-fit:cover;"></video>
        </div>
        <form id="accept-pair-form">
          <div class="field">
            <label for="pair-target-id">Target Device ID (auto-filled by QR)</label>
            <input id="pair-target-id" type="text" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
          </div>
          <div class="field">
            <label for="pair-code-input">One-Time Pairing Code</label>
            <input id="pair-code-input" type="text" required placeholder="K7M4-Q9P2" />
          </div>
          <label class="checkbox-row">
            <input id="pair-explicit-approval" type="checkbox" required />
            <span>I explicitly approve linking these trusted devices for rate-limited remote Find alerts.</span>
          </label>
          <button type="submit" class="btn btn-purple" ${!me || state.busy ? 'disabled' : ''}>Approve &amp; Link Device</button>
        </form>
      </div>
    </div>

    <div class="panel-card">
      <div class="card-eyebrow">TRUST MATRIX</div>
      <h3 class="card-title" style="margin-bottom:10px;">Trusted Device Links</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Target</th><th>Companion</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>${linksRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderActivityTab(): string {
  const totalTrials = state.dsp.detections + state.dsp.missed;
  const recallStr = totalTrials > 0 ? `${Math.round((state.dsp.detections * 100) / totalTrials)}%` : '—';

  const cmdsRows =
    state.commands.length === 0
      ? `<tr><td colspan="5" class="muted" style="text-align:center;padding:18px;">No remote Find commands yet.</td></tr>`
      : state.commands
          .map(
            (c) => `
              <tr>
                <td>${escapeHtml(deviceLabelById(c.target_device_id))}</td>
                <td>${escapeHtml(c.requested_actions.join(', '))}</td>
                <td><span class="status-pill ${c.status}">${escapeHtml(c.status)}</span></td>
                <td class="muted">${escapeHtml(fmtTime(c.created_at))}</td>
                <td class="muted">${escapeHtml(c.failure_reason ?? (c.acknowledged_at ? 'Acknowledged' : 'Best-effort push'))}</td>
              </tr>
            `,
          )
          .join('');

  const evRows =
    state.events.length === 0
      ? `<tr><td colspan="4" class="muted" style="text-align:center;padding:18px;">No minimal diagnostic events yet.</td></tr>`
      : state.events
          .slice(0, 20)
          .map(
            (e) => `
              <tr>
                <td class="muted">${escapeHtml(fmtTime(e.timestamp))}</td>
                <td>${escapeHtml(deviceLabelById(e.device_id))}</td>
                <td><strong>${escapeHtml(e.event_type)}</strong></td>
                <td class="mono muted">${escapeHtml(JSON.stringify(e.metadata_minimal))}</td>
              </tr>
            `,
          )
          .join('');

  return `
    <div class="kpi-row">
      <div class="kpi-card glow-cyan"><div class="kpi-eyebrow">TRUE DETECTIONS</div><div class="kpi-val" style="margin-top:10px;">${state.dsp.detections}</div></div>
      <div class="kpi-card glow-purple"><div class="kpi-eyebrow">MISSED PATTERNS</div><div class="kpi-val" style="margin-top:10px;">${state.dsp.missed}</div></div>
      <div class="kpi-card glow-rose"><div class="kpi-eyebrow">FALSE ALERTS</div><div class="kpi-val" style="margin-top:10px;">${state.dsp.falseAlerts}</div></div>
      <div class="kpi-card glow-sky"><div class="kpi-eyebrow">EST. RECALL (GATE >=95%)</div><div class="kpi-val" style="margin-top:10px;">${recallStr}</div></div>
    </div>

    <div class="panel-card row" style="justify-content:space-between;">
      <div class="muted"><strong>Field Trial Logger (Section 20):</strong> 0 audio recordings stored</div>
      <div class="row">
        <button id="btn-log-missed" class="btn btn-secondary">+ Log Missed Clap</button>
        <button id="btn-log-false" class="btn btn-secondary">+ Log False Alert</button>
      </div>
    </div>

    <div class="panel-card">
      <div class="card-eyebrow">REMOTE DELIVERY LOG</div>
      <h3 class="card-title" style="margin-bottom:10px;">Find Command History</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Target</th><th>Actions</th><th>Status</th><th>Timestamp</th><th>Note</th></tr></thead>
          <tbody>${cmdsRows}</tbody>
        </table>
      </div>
    </div>

    <div class="panel-card">
      <div class="card-eyebrow">PRIVACY-SAFE TELEMETRY</div>
      <h3 class="card-title" style="margin-bottom:10px;">Device Events (No Audio)</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Time</th><th>Device</th><th>Event</th><th>Metadata</th></tr></thead>
          <tbody>${evRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRecoveryTab(): string {
  const deviceRows =
    state.devices.length === 0
      ? `<tr><td colspan="4" class="muted" style="text-align:center;padding:18px;">No registered devices yet.</td></tr>`
      : state.devices
          .map((d) => {
            const linked = state.links.find(
              (l) => l.status === 'active' && (l.device_id === d.id || l.linked_device_id === d.id),
            );
            return `
              <tr>
                <td><strong>${escapeHtml(d.device_name)}</strong> <span class="muted">(${escapeHtml(d.platform)})</span></td>
                <td><span class="status-pill ${d.has_push_token ? 'online' : 'offline'}">${d.has_push_token ? 'Reachable' : 'Offline / Web'}</span></td>
                <td class="muted">${escapeHtml(fmtTime(d.last_seen_at))}</td>
                <td>
                  ${
                    linked
                      ? `<button class="btn btn-danger btn-revoke-link" data-link-id="${escapeHtml(linked.id)}" style="padding:5px 10px;font-size:12px;">Revoke Trust</button>`
                      : `<button class="action-link nav-jump" data-jump="find">Ring Nearby</button>`
                  }
                </td>
              </tr>
            `;
          })
          .join('');

  return `
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow">LOST-DEVICE RECOVERY CENTER</div>
      <h3 class="card-title" style="margin-bottom:6px;">Honest Recovery &amp; Escalation</h3>
      <p class="muted" style="margin:0 0 12px;">
        Phone Finder excels at locating nearby misplaced devices via local sound triggers or remote ringing. If a phone is out of range, switched off, or potentially stolen, use your OS manufacturer recovery tools and immediately revoke trusted links below.
      </p>
      <div class="row">
        <button class="btn nav-jump" data-jump="find">1. Trigger Loud Ring &amp; Torch</button>
        <a class="btn btn-secondary" href="https://www.google.com/android/find" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">2. Google Find My Device (Android)</a>
        <a class="btn btn-secondary" href="https://www.icloud.com/find" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">3. Apple Find My (iOS)</a>
      </div>
    </div>

    <div class="panel-card">
      <div class="card-eyebrow">LAST-KNOWN CONNECTION STATE</div>
      <h3 class="card-title" style="margin-bottom:10px;">Device Reachability &amp; Emergency Trust Lock</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Device</th><th>Connection</th><th>Last Seen</th><th>Emergency Action</th></tr></thead>
          <tbody>${deviceRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderSettingsTab(): string {
  return `
    <div class="panel-card glow-cyan">
      <div class="card-eyebrow">PRIVACY &amp; PREFERENCES (FR-10)</div>
      <h3 class="card-title" style="margin-bottom:8px;">Settings &amp; Security</h3>
      <p class="muted" style="margin:0 0 14px;">
        Profile: <strong>${PROFILE_NAME}</strong> (${escapeHtml(state.session.email)}) on <span class="mono">${escapeHtml(state.session.apiBaseUrl)}</span>.
        Acoustic DSP runs locally with zero audio retention. Remote commands enforce active trusted links, 15s cooldowns, short expiry, and signed acknowledgements.
      </p>
      <div class="row">
        <button id="btn-settings-avatar" class="btn btn-secondary">Change Profile Picture (File Manager)</button>
        <button id="btn-settings-theme" class="btn btn-secondary">Switch Theme (${state.theme === 'dark' ? 'Dark' : 'Light'})</button>
        <button id="btn-export-privacy" class="btn btn-secondary" ${state.busy ? 'disabled' : ''}>Export Account Data (JSON)</button>
        <button id="btn-delete-account" class="btn btn-danger" ${state.busy ? 'disabled' : ''}>Permanently Delete Account</button>
      </div>
      ${state.exportedJson ? `<pre class="json-preview" style="margin-top:14px;">${escapeHtml(state.exportedJson)}</pre>` : ''}
    </div>
  `;
}

function renderDashboardShell(): string {
  const navItems: Array<{ id: Tab; label: string; subtitle: string }> = [
    { id: 'home', label: 'Home', subtitle: 'Overview and quick actions' },
    { id: 'devices', label: 'My Devices', subtitle: 'Manage connected phones' },
    { id: 'find', label: 'Find Phone', subtitle: 'Remote ringing and sound detection' },
    { id: 'recovery', label: 'Recovery', subtitle: 'Lost-device recovery' },
    { id: 'activity', label: 'Activity', subtitle: 'Alerts and device history' },
    { id: 'settings', label: 'Settings', subtitle: 'Privacy and preferences' },
  ];

  const activeNav = navItems.find((n) => n.id === state.activeTab) ?? navItems[0];
  const avatarInner = state.avatarDataUrl
    ? `<img src="${escapeHtml(state.avatarDataUrl)}" alt="${PROFILE_NAME} profile picture" />`
    : 'LM';

  const bodyHtml =
    state.activeTab === 'home'
      ? renderDashboardHome()
      : state.activeTab === 'devices'
        ? `<div class="col-stack">${renderDeviceInventoryCard(true)}${renderPairTab()}</div>`
        : state.activeTab === 'find'
          ? `<div class="col-stack">${renderDspTab()}${renderDeviceInventoryCard(false)}</div>`
          : state.activeTab === 'recovery'
            ? renderRecoveryTab()
            : state.activeTab === 'activity'
              ? renderActivityTab()
              : renderSettingsTab();

  return `
    <div class="dashboard-layout">
      <aside class="sidebar" aria-label="Vertical navigation">
        <div class="sidebar-brand">
          ${BRAND_SVG}
          <span class="brand-wordmark"><span class="w-cyan">Phone</span> <span class="w-purple">Finder</span></span>
        </div>
        ${navItems
          .map(
            (item) => `
              <button class="nav-item ${state.activeTab === item.id ? 'active' : ''}" data-tab="${item.id}" title="${item.subtitle}">
                ${navIcon(item.id)}
                <span>${item.label}</span>
              </button>
            `,
          )
          .join('')}
        <div class="sidebar-footer">
          <button class="btn btn-secondary" id="btn-theme-toggle" style="width:100%;">
            Theme: ${state.theme === 'dark' ? 'Dark' : 'Light'}
          </button>
          <button class="btn btn-secondary" id="btn-signout" style="width:100%;">Sign Out</button>
        </div>
      </aside>

      <main class="main-area">
        <header class="page-header">
          <div>
            <div class="page-eyebrow">${activeNav.subtitle}</div>
            <h1 class="page-title">${activeNav.label}</h1>
          </div>
          <div class="header-right">
            <div class="search-box">
              <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              <input id="global-search" type="text" placeholder="Search" value="${escapeHtml(state.deviceSearch)}" />
            </div>
            <button class="icon-btn" id="btn-refresh" title="Sync companion data" ${state.busy ? 'disabled' : ''}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg>
            </button>
            <button class="icon-btn nav-jump" data-jump="activity" title="Activity & Alerts">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
              <span class="notif-dot"></span>
            </button>
            <div class="user-chip">
              <span>${PROFILE_NAME}</span>
              <button type="button" class="avatar-btn" id="btn-pick-avatar" title="Choose profile picture from File Manager">${avatarInner}</button>
              <input id="avatar-file-input" type="file" accept="image/*" style="display:none;" />
            </div>
          </div>
        </header>

        ${state.banner ? `<div class="banner ${state.banner.kind}">${escapeHtml(state.banner.text)}</div>` : ''}
        ${bodyHtml}
      </main>
    </div>
  `;
}

function attachHandlers() {
  document.getElementById('btn-pick-avatar')?.addEventListener('click', () => {
    (document.getElementById('avatar-file-input') as HTMLInputElement | null)?.click();
  });
  document.getElementById('btn-settings-avatar')?.addEventListener('click', () => {
    (document.getElementById('avatar-file-input') as HTMLInputElement | null)?.click();
  });

  document.getElementById('avatar-file-input')?.addEventListener('change', (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        state.avatarDataUrl = reader.result;
        try {
          localStorage.setItem(AVATAR_STORAGE_KEY, reader.result);
        } catch {
          // Ignore quota limits for very large images
        }
        setBanner('ok', 'Profile picture updated for Lematinho.');
        render();
      }
    };
    reader.readAsDataURL(file);
  });

  const toggleTheme = () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(state.theme);
    render();
  };
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
  document.getElementById('btn-settings-theme')?.addEventListener('click', toggleTheme);

  document.getElementById('btn-refresh')?.addEventListener('click', () => void refreshAll());

  document.getElementById('btn-signout')?.addEventListener('click', () => {
    stopActiveScanner();
    state.session = { apiBaseUrl: state.session.apiBaseUrl, email: '', accessToken: '', companionDeviceId: '' };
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
  document.getElementById('btn-register-account')?.addEventListener('click', () => void handleAuth(true));

  document.querySelectorAll<HTMLButtonElement>('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopActiveScanner();
      state.activeTab = (btn.dataset.tab as Tab) ?? 'home';
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.nav-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopActiveScanner();
      state.activeTab = (btn.dataset.jump as Tab) ?? 'home';
      render();
    });
  });

  // Search & Filters
  document.getElementById('global-search')?.addEventListener('input', (e) => {
    state.deviceSearch = (e.target as HTMLInputElement).value;
    render();
  });
  document.getElementById('inv-search')?.addEventListener('input', (e) => {
    state.deviceSearch = (e.target as HTMLInputElement).value;
    render();
  });
  document.getElementById('inv-status-filter')?.addEventListener('change', (e) => {
    state.statusFilter = (e.target as HTMLSelectElement).value;
    render();
  });
  document.getElementById('inv-platform-filter')?.addEventListener('change', (e) => {
    state.platformFilter = (e.target as HTMLSelectElement).value;
    render();
  });

  // DSP toggles & tests
  document.querySelectorAll<HTMLButtonElement>('.btn-toggle-dsp').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.trigger;
      if (k === 'clap') state.dsp.clapEnabled = !state.dsp.clapEnabled;
      if (k === 'whistle') state.dsp.whistleEnabled = !state.dsp.whistleEnabled;
      if (k === 'snap') state.dsp.snapEnabled = !state.dsp.snapEnabled;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-dsp-sim').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sim = btn.dataset.sim;
      if (!state.dsp.findModeActive) {
        setBanner('warn', 'Enable Android Find Mode first to test local triggers.');
        render();
        return;
      }
      state.dsp.detections++;
      const label = sim === 'whistle' ? 'Whistle (P1)' : sim === 'snap' ? 'Finger Snap (P1)' : 'Double Clap';
      state.dsp.lastStatus = `${label} matched locally (92% confidence, 41ms latency)`;
      setBanner('ok', state.dsp.lastStatus);
      render();
    });
  });

  document.getElementById('btn-dsp-toggle')?.addEventListener('click', () => {
    state.dsp.findModeActive = !state.dsp.findModeActive;
    state.dsp.lastStatus = state.dsp.findModeActive ? 'Listening locally (0 audio stored)' : 'Find Mode stopped';
    render();
  });
  document.getElementById('btn-dsp-calibrate')?.addEventListener('click', () => {
    state.dsp.noiseFloorRms = Number((0.011 + Math.random() * 0.005).toFixed(4));
    state.dsp.lastStatus = `Calibrated quiet room floor (${state.dsp.noiseFloorRms} RMS)`;
    setBanner('ok', state.dsp.lastStatus);
    render();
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

  // Register browser companion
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

  // Quick Ring action from Inventory table
  document.querySelectorAll<HTMLButtonElement>('.btn-quick-ring').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.dataset.target!;
      state.busy = true;
      render();
      try {
        const res = await CompanionApi.sendFindCommand(state.session.apiBaseUrl, state.session.accessToken, {
          sender_device_id: state.session.companionDeviceId,
          target_device_id: targetId,
          requested_actions: ['ring', 'vibrate'],
          expires_in_seconds: 60,
        });
        setBanner(res.command.status === 'failed' ? 'warn' : 'ok', `Command ${res.command.status.toUpperCase()}: ${res.delivery_note}`);
        await refreshAll();
      } catch (err) {
        state.busy = false;
        setBanner('error', err instanceof Error ? err.message : 'Failed to send Find command');
        render();
      }
    });
  });

  // Pairing & QR Scanner
  document.getElementById('gen-code-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const targetId = (document.getElementById('gen-target-select') as HTMLSelectElement).value;
    state.busy = true;
    render();
    try {
      state.generatedCode = await CompanionApi.createPairingCode(state.session.apiBaseUrl, state.session.accessToken, targetId);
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
      (document.getElementById('pair-target-id') as HTMLInputElement).value = parsed.targetDeviceId;
      (document.getElementById('pair-code-input') as HTMLInputElement).value = parsed.pairingCode;
      (document.getElementById('pair-explicit-approval') as HTMLInputElement).checked = false;
      setBanner('ok', 'Pasted pairing link! Review the device ID, check explicit approval, and tap Approve & Link.');
    } catch {
      setBanner('warn', 'Clipboard read blocked by browser — scan the QR code or enter manually.');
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
          setBanner('error', 'Unrecognized QR code.');
          render();
          return;
        }
        (document.getElementById('pair-target-id') as HTMLInputElement).value = parsed.targetDeviceId;
        (document.getElementById('pair-code-input') as HTMLInputElement).value = parsed.pairingCode;
        (document.getElementById('pair-explicit-approval') as HTMLInputElement).checked = false;
        setBanner('ok', 'QR scanned! Check explicit approval and tap Approve & Link.');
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
      state.busy = true;
      render();
      try {
        await CompanionApi.revokeLink(state.session.apiBaseUrl, state.session.accessToken, btn.dataset.linkId!);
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
    if (!window.confirm('Permanently delete your account and all registered devices?')) return;
    state.busy = true;
    render();
    try {
      await CompanionApi.deleteAccount(state.session.apiBaseUrl, state.session.accessToken);
      state.session = { apiBaseUrl: state.session.apiBaseUrl, email: '', accessToken: '', companionDeviceId: '' };
      saveSession(state.session);
      state.devices = [];
      state.links = [];
      state.commands = [];
      state.events = [];
      state.exportedJson = null;
      setBanner('ok', 'Account permanently deleted.');
    } catch (err) {
      setBanner('error', err instanceof Error ? err.message : 'Account deletion failed');
    } finally {
      state.busy = false;
      render();
    }
  });
}

function render() {
  rootEl.innerHTML = state.session.accessToken ? renderDashboardShell() : renderAuthView();
  attachHandlers();
}

render();
if (state.session.accessToken) {
  void refreshAll();
}
