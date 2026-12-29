// Cadence — Calm, Privacy-First Popup Controller
// Zero external calls, zero IP lookups, zero ads, full keyboard & Light/Dark parity.

const TARGET_LABELS = Object.assign(Object.create(null), {
  google: 'Google',
  hutch: 'Hutch',
  dialog: 'Dialog',
  mobitel: 'Mobitel',
  airtel: 'Airtel',
  slt: 'SLT Broadband',
  cloudflare: 'Cloudflare',
  quad9: 'Quad9',
  custom1: 'Custom 1',
  custom2: 'Custom 2',
  custom3: 'Custom 3'
});

// Elements — Header & Navigation
const rootEl = document.documentElement;
const topbarEl = document.querySelector('.topbar');
const viewportEl = document.querySelector('.viewport');
const themeQuickBtn = document.getElementById('theme-quick-btn');
const iconSun = document.getElementById('icon-sun');
const iconMoon = document.getElementById('icon-moon');
const openSettingsBtn = document.getElementById('open-settings-btn');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const settingsSheet = document.getElementById('settings-sheet');
const sheetScrim = document.getElementById('sheet-scrim');

const viewSwitcher = document.querySelector('.view-switcher');
const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));
const panelMonitor = document.getElementById('panel-monitor');
const panelHistory = document.getElementById('panel-history');

// Elements — Monitor (Living Horizon)
const horizonCard = document.getElementById('horizon-card');
const horizonTargetPill = document.getElementById('horizon-target-pill');
const monitorSparkline = document.getElementById('monitor-sparkline');
const monAvg = document.getElementById('mon-avg');
const monStability = document.getElementById('mon-stability');
const monSent = document.getElementById('mon-sent');
const breathRings = document.getElementById('breath-rings');
const pingEcho = document.getElementById('ping-echo');
const toggleBtn = document.getElementById('toggle-btn');
const stoneIdleContent = toggleBtn.querySelector('.stone-idle-content');
const stoneActiveContent = toggleBtn.querySelector('.stone-active-content');
const stoneLatency = document.getElementById('stone-latency');
const stoneStateText = document.getElementById('stone-state-text');
const statusHeadline = document.getElementById('status-headline');
const statusSubline = document.getElementById('status-subline');
const noticeBanner = document.getElementById('notice-banner');
const noticeText = document.getElementById('notice-text');
const noticeResumeBtn = document.getElementById('notice-resume-btn');

const networkSelect = document.getElementById('network-select');
const cadenceButtons = Array.from(document.querySelectorAll('.cadence-btn'));
const quickClearBtn = document.getElementById('quick-clear-btn');
const recentLogList = document.getElementById('recent-log-list');

// Elements — History
const latencyChart = document.getElementById('latency-chart');
const chartEmpty = document.getElementById('chart-empty');
const chartReadout = document.getElementById('chart-readout');
const statSent = document.getElementById('stat-sent');
const statDrops = document.getElementById('stat-drops');
const statStability = document.getElementById('stat-stability');
const statMin = document.getElementById('stat-min');
const statAvg = document.getElementById('stat-avg');
const statMax = document.getElementById('stat-max');
const trafficEstimate = document.getElementById('traffic-estimate');
const copyLogBtn = document.getElementById('copy-log-btn');
const fullLogList = document.getElementById('full-log-list');

// Elements — Settings
const themeOptions = Array.from(document.querySelectorAll('.theme-opt'));
const paletteCards = Array.from(document.querySelectorAll('.palette-card'));
const fontOptions = Array.from(document.querySelectorAll('.font-opt'));
const startupOptions = Array.from(document.querySelectorAll('.startup-opt'));
const startupBehaviorDesc = document.getElementById('startup-behavior-desc');
const prefSleepPause = document.getElementById('pref-sleep-pause');
const ispCountBadge = document.getElementById('isp-count-badge');
const ispToggleChips = Array.from(document.querySelectorAll('.isp-chip'));
const customCountBadge = document.getElementById('custom-count-badge');
const customUrlInput = document.getElementById('custom-url-input');
const saveUrlBtn = document.getElementById('save-url-btn');
const customUrlFeedback = document.getElementById('custom-url-feedback');
const customTargetsList = document.getElementById('custom-targets-list');
const btnClearLogs = document.getElementById('btn-clear-logs');
const btnClearUrls = document.getElementById('btn-clear-urls');
const btnResetStats = document.getElementById('btn-reset-stats');
const btnFullReset = document.getElementById('btn-full-reset');
const sheetFooter = document.getElementById('sheet-footer');

if (sheetFooter) {
  try {
    const ver = chrome.runtime.getManifest?.()?.version;
    if (ver) sheetFooter.textContent = `Cadence v${ver} — Offline local build`;
  } catch (_) {}
}

const SL_ISP_KEYS = ['airtel', 'dialog', 'hutch', 'mobitel', 'slt'];
const GLOBAL_TARGET_KEYS = ['google', 'cloudflare', 'quad9'];
const DEFAULT_ENABLED_ISPS = ['hutch'];

function sanitizeEnabledIsps(raw) {
  if (!Array.isArray(raw)) return [...DEFAULT_ENABLED_ISPS];
  const allowed = new Set(raw.filter((k) => typeof k === 'string' && SL_ISP_KEYS.includes(k)));
  return SL_ISP_KEYS.filter((k) => allowed.has(k));
}

// Default state (safe fallback if any storage key is removed)
const DEFAULT_STATE = {
  isRunning: false,
  pingInterval: 15,
  selectedTargetKey: 'google',
  enabledIsps: [...DEFAULT_ENABLED_ISPS],
  customUrl1: '',
  customUrl2: '',
  customUrl3: '',
  startupBehavior: 'ask',
  pauseAfterSleep: true,
  sentCount: 0,
  dropCount: 0,
  consecutiveDrops: 0,
  sessionStartedAt: null,
  lastPauseReason: null,
  logs: [],
  themePreference: 'auto',
  colorPalette: 'lapis',
  fontStyle: 'editorial'
};

const CUSTOM_SLOT_KEYS = ['custom1', 'custom2', 'custom3'];
let state = { ...DEFAULT_STATE, enabledIsps: [...DEFAULT_ENABLED_ISPS], logs: [] };
let lastTargetDropdownSig = '';
let lastCustomTargetsSig = '';
let targetCommitTimer = null;
let pendingTargetKey = null;
let keyboardSelectingTarget = false;

let activeView = 'monitor';
let uptimeTimerId = null;
let lastSeenTimestamp = 0;
let defaultHorizonMetaText = 'Google · 15s';
let inspectingSparkBar = false;
let chartPoints = [];
let hoveredTimestamp = null;
let fullResetConfirmTimer = null;
let fullResetArmedAt = 0;
let saveFeedbackTimer = null;
let copyBtnTimer = null;
const actionFlashTimers = new WeakMap();

// Keep service worker responsive while popup is open
let popupPort = null;
try {
  popupPort = chrome.runtime.connect({ name: 'popup-keepalive' });
  popupPort.onDisconnect.addListener(() => { popupPort = null; });
} catch (_) {}

// ---------------- Safe Messaging Helper (Zero Unchecked lastError) ----------------
function syncStateFromStorage() {
  chrome.storage.local.get([...Object.keys(DEFAULT_STATE), 'promptOnStartup'], (saved) => {
    if (chrome.runtime.lastError) return;
    Object.keys(DEFAULT_STATE).forEach((key) => {
      if (saved && saved[key] !== undefined) {
        if (key === 'logs') {
          state.logs = Array.isArray(saved.logs) ? saved.logs : [];
        } else if (key === 'enabledIsps') {
          state.enabledIsps = sanitizeEnabledIsps(saved.enabledIsps);
        } else {
          state[key] = saved[key];
        }
      } else if (key === 'logs') {
        state.logs = [];
      } else if (key === 'enabledIsps') {
        const migrated = new Set(DEFAULT_ENABLED_ISPS);
        const curTarget = saved && saved.selectedTargetKey;
        if (typeof curTarget === 'string' && SL_ISP_KEYS.includes(curTarget)) {
          migrated.add(curTarget);
        }
        state.enabledIsps = SL_ISP_KEYS.filter((k) => migrated.has(k));
      } else {
        state[key] = DEFAULT_STATE[key];
      }
    });
    if (saved && !['auto', 'ask', 'off'].includes(saved.startupBehavior) && typeof saved.promptOnStartup === 'boolean') {
      state.startupBehavior = saved.promptOnStartup ? 'ask' : 'off';
    }
    applyTheme(state.themePreference || 'auto');
    applyPalette(state.colorPalette || 'lapis');
    applyFontStyle(state.fontStyle || 'editorial');
    renderAll(false);
    if (rootEl.classList.contains('is-hydrating')) {
      requestAnimationFrame(() => rootEl.classList.remove('is-hydrating'));
    }
  });
}

// Persist user preferences directly to chrome.storage.local immediately so
// choices survive instant popup close, SW sleep/restart, and browser restarts.
function persistLocalPrefs(patch) {
  try {
    chrome.storage.local.set(patch, () => { void chrome.runtime.lastError; });
    if ('startupBehavior' in patch) {
      chrome.storage.local.remove?.('promptOnStartup', () => { void chrome.runtime.lastError; });
    }
  } catch (_) {}
}

function sendMsg(payload, onOk) {
  chrome.runtime.sendMessage(payload, (res) => {
    if (chrome.runtime.lastError) {
      syncStateFromStorage();
      return;
    }
    if (onOk) onOk(res);
  });
}

// ---------------- Theme Management (Auto / Light / Dark) ----------------
const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') return pref;
  return systemDarkQuery.matches ? 'dark' : 'light';
}

function applyTheme(pref) {
  state.themePreference = pref;
  const resolved = resolveTheme(pref);
  rootEl.setAttribute('data-theme', resolved);

  if (resolved === 'dark') {
    iconSun.classList.remove('hidden');
    iconMoon.classList.add('hidden');
    themeQuickBtn.setAttribute('aria-label', 'Switch to light theme');
    themeQuickBtn.title = 'Switch to light theme';
  } else {
    iconSun.classList.add('hidden');
    iconMoon.classList.remove('hidden');
    themeQuickBtn.setAttribute('aria-label', 'Switch to dark theme');
    themeQuickBtn.title = 'Switch to dark theme';
  }

  themeOptions.forEach((btn) => {
    const selected = btn.dataset.themeChoice === pref;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-checked', String(selected));
    btn.tabIndex = selected ? 0 : -1;
  });

  if (activeView === 'history') {
    drawLatencyChart();
  }
}

const VALID_PALETTES = ['lapis', 'underglow', 'pine', 'spruce'];

function applyPalette(paletteName) {
  const safe = VALID_PALETTES.includes(paletteName) ? paletteName : 'lapis';
  state.colorPalette = safe;
  rootEl.setAttribute('data-palette', safe);

  paletteCards.forEach((btn) => {
    const selected = btn.dataset.paletteChoice === safe;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-checked', String(selected));
    btn.tabIndex = selected ? 0 : -1;
  });

  if (activeView === 'history') {
    drawLatencyChart();
  }
}

const VALID_FONTS = ['editorial', 'literary', 'modern'];

function applyFontStyle(fontName) {
  const safe = VALID_FONTS.includes(fontName) ? fontName : 'editorial';
  state.fontStyle = safe;
  rootEl.setAttribute('data-font', safe);

  fontOptions.forEach((btn) => {
    const selected = btn.dataset.fontChoice === safe;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-checked', String(selected));
    btn.tabIndex = selected ? 0 : -1;
  });

  if (activeView === 'history') {
    drawLatencyChart();
  }
}

// Apply OS theme, default palette & default typography synchronously on script start
applyTheme('auto');
applyPalette('lapis');
applyFontStyle('editorial');

systemDarkQuery.addEventListener('change', () => {
  if (state.themePreference === 'auto') {
    applyTheme('auto');
  }
});

themeQuickBtn.addEventListener('click', () => {
  const currentResolved = resolveTheme(state.themePreference);
  const next = currentResolved === 'dark' ? 'light' : 'dark';
  chrome.storage.local.set({ themePreference: next });
  applyTheme(next);
});

function wireRadioGroupKeyboard(buttons, onSelect) {
  buttons.forEach((btn, idx) => {
    btn.addEventListener('click', () => onSelect(btn));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = buttons[(idx + 1) % buttons.length];
        next.focus();
        onSelect(next);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = buttons[(idx - 1 + buttons.length) % buttons.length];
        prev.focus();
        onSelect(prev);
      }
    });
  });
}

wireRadioGroupKeyboard(themeOptions, (btn) => {
  const choice = btn.dataset.themeChoice;
  chrome.storage.local.set({ themePreference: choice });
  applyTheme(choice);
});

wireRadioGroupKeyboard(paletteCards, (btn) => {
  const choice = btn.dataset.paletteChoice;
  chrome.storage.local.set({ colorPalette: choice });
  applyPalette(choice);
});

wireRadioGroupKeyboard(fontOptions, (btn) => {
  const choice = btn.dataset.fontChoice;
  chrome.storage.local.set({ fontStyle: choice });
  applyFontStyle(choice);
});

// ---------------- Navigation (Monitor / History) ----------------
function switchView(viewName) {
  activeView = viewName;
  viewSwitcher.setAttribute('data-active', viewName);

  tabButtons.forEach((btn) => {
    const isSelected = btn.dataset.view === viewName;
    btn.classList.toggle('active', isSelected);
    btn.setAttribute('aria-selected', String(isSelected));
    btn.tabIndex = isSelected ? 0 : -1;
  });

  const isMonitor = viewName === 'monitor';
  panelMonitor.classList.toggle('active', isMonitor);
  panelMonitor.hidden = !isMonitor;
  panelHistory.classList.toggle('active', !isMonitor);
  panelHistory.hidden = isMonitor;

  if (!isMonitor) {
    hoveredTimestamp = null;
    drawLatencyChart();
  }
}

tabButtons.forEach((btn, idx) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = tabButtons[(idx + 1) % tabButtons.length];
      next.focus();
      switchView(next.dataset.view);
    }
  });
});

// ---------------- Settings Sheet (Accessible Modal with inert Focus Isolation) ----------------
function setBackgroundInert(isInert) {
  topbarEl.inert = isInert;
  viewSwitcher.inert = isInert;
  viewportEl.inert = isInert;
}

function openSettings() {
  settingsSheet.inert = false;
  setBackgroundInert(true);
  settingsSheet.classList.add('open');
  settingsSheet.setAttribute('aria-hidden', 'false');
  sheetScrim.classList.add('open');
  openSettingsBtn.setAttribute('aria-expanded', 'true');
  closeSettingsBtn.focus({ preventScroll: true });
}

function closeSettings() {
  resetFullResetConfirm();
  settingsSheet.classList.remove('open');
  settingsSheet.setAttribute('aria-hidden', 'true');
  settingsSheet.inert = true;
  setBackgroundInert(false);
  sheetScrim.classList.remove('open');
  openSettingsBtn.setAttribute('aria-expanded', 'false');
  openSettingsBtn.focus({ preventScroll: true });
}

openSettingsBtn.addEventListener('click', openSettings);
closeSettingsBtn.addEventListener('click', closeSettings);
sheetScrim.addEventListener('click', closeSettings);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && settingsSheet.classList.contains('open')) {
    e.preventDefault();
    closeSettings();
    return;
  }
  if (settingsSheet.classList.contains('open') || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = document.activeElement ? document.activeElement.tagName : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (e.key === '1' && activeView !== 'monitor') {
    e.preventDefault();
    switchView('monitor');
  } else if (e.key === '2' && activeView !== 'history') {
    e.preventDefault();
    switchView('history');
  } else if (e.key === ',') {
    e.preventDefault();
    openSettings();
  } else if (e.code === 'Space' && tag !== 'BUTTON' && document.activeElement !== latencyChart) {
    e.preventDefault();
    toggleBtn.click();
  }
});

// ---------------- Helpers ----------------
function getCustomUrlForKey(key) {
  if (key === 'custom1') return state.customUrl1 || '';
  if (key === 'custom2') return state.customUrl2 || '';
  if (key === 'custom3') return state.customUrl3 || '';
  return '';
}

function getFriendlyTargetName(key = state.selectedTargetKey) {
  if (key.startsWith('custom')) {
    const raw = getCustomUrlForKey(key);
    if (raw) {
      try {
        const parsed = new URL(raw);
        const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '';
        return path ? `${parsed.hostname}${path}` : parsed.hostname;
      } catch (_) {
        return raw;
      }
    }
    return TARGET_LABELS[key] || 'Custom URL';
  }
  return TARGET_LABELS[key] || 'Google';
}

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function formatLatency(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms} ms`;
}

function formatCadence(sec) {
  return Number(sec) === 60 ? '1m' : `${sec}s`;
}

function formatAxisTick(ms, includeUnit) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return includeUnit ? `${ms}ms` : `${ms}`;
}

function validateUrl(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { ok: false, error: 'Enter a website address, such as https://example.com' };
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed) ||
    /^(javascript|data|vbscript|file|mailto|blob|about|chrome|brave):/i.test(trimmed);
  const withScheme = hasExplicitScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only http:// and https:// addresses are allowed' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: 'Do not include usernames or passwords in ping URLs' };
    }
    const host = parsed.hostname;
    const isIpv6 = host.startsWith('[') && host.endsWith(']');
    if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..') ||
        (!host.includes('.') && host !== 'localhost' && !isIpv6)) {
      return { ok: false, error: 'Enter a valid domain name or IP address' };
    }
    return { ok: true, href: parsed.href };
  } catch (_) {
    return { ok: false, error: 'That does not look like a valid web address' };
  }
}

// Zero-reflow compositor-only one-shot pulse on ping arrival (0 FPS while idle)
function triggerPingEcho() {
  if (!pingEcho || reducedMotionQuery.matches || typeof pingEcho.animate !== 'function') return;
  try {
    pingEcho.getAnimations().forEach((a) => a.cancel());
    pingEcho.animate(
      [
        { transform: 'scale(1)', opacity: 0.58 },
        { transform: 'scale(1.42)', opacity: 0 }
      ],
      { duration: 560, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', iterations: 1 }
    );
  } catch (_) {}
}

// ---------------- Rendering ----------------
function setHeadlineText(text) {
  if (statusHeadline.textContent !== text) {
    statusHeadline.textContent = text;
  }
}

function setHeroReadout(numericMs, fallbackWord) {
  stoneLatency.textContent = '';
  if (typeof numericMs === 'number' && Number.isFinite(numericMs)) {
    const isSec = numericMs >= 1000;
    const numSpan = document.createElement('span');
    numSpan.className = 'hero-num';
    numSpan.textContent = isSec ? (numericMs / 1000).toFixed(1) : String(numericMs);
    const unitSpan = document.createElement('span');
    unitSpan.className = 'hero-unit';
    unitSpan.textContent = isSec ? 's' : 'ms';
    stoneLatency.appendChild(numSpan);
    stoneLatency.appendChild(document.createTextNode(' '));
    stoneLatency.appendChild(unitSpan);
    stoneLatency.classList.remove('is-word');
  } else {
    stoneLatency.textContent = fallbackWord;
    stoneLatency.classList.add('is-word');
  }
}

function clearSparkInspection() {
  inspectingSparkBar = false;
  if (horizonTargetPill) {
    horizonTargetPill.textContent = defaultHorizonMetaText;
    horizonTargetPill.classList.remove('is-inspecting');
  }
}

function renderMonitorSparkline() {
  if (!monitorSparkline) return;
  const samples = state.logs.filter((l) => l.kind !== 'paused').slice(0, 14).reverse();
  if (samples.length === 0 || (inspectingSparkBar && !monitorSparkline.matches(':hover'))) {
    clearSparkInspection();
  }
  const valid = samples.filter((s) => s.success && typeof s.latency === 'number').map((s) => s.latency);
  const maxMs = Math.max(...valid, 60);

  monitorSparkline.innerHTML = '';
  const frag = document.createDocumentFragment();
  const totalSlots = 14;
  const padSlots = Math.max(0, totalSlots - samples.length);

  for (let i = 0; i < padSlots; i++) {
    const bar = document.createElement('span');
    bar.className = 'mspark-bar';
    bar.style.height = '4px';
    frag.appendChild(bar);
  }

  samples.forEach((s, idx) => {
    const bar = document.createElement('span');
    let label = '';
    if (!s.success || typeof s.latency !== 'number') {
      bar.className = 'mspark-bar is-drop';
      bar.style.height = '6px';
      label = `${s.time} · Missed`;
      bar.title = `${s.time} — Missed`;
    } else {
      const ratio = Math.min(1, s.latency / maxMs);
      const h = Math.max(5, Math.round(5 + ratio * 13));
      bar.className = idx === samples.length - 1 ? 'mspark-bar is-ok is-latest' : 'mspark-bar is-ok';
      bar.style.height = `${h}px`;
      label = `${s.time} · ${formatLatency(s.latency)}`;
      bar.title = `${s.time} — ${formatLatency(s.latency)}`;
    }
    bar.dataset.readout = label;
    frag.appendChild(bar);
  });

  monitorSparkline.appendChild(frag);
}

if (monitorSparkline) {
  monitorSparkline.addEventListener('pointerover', (e) => {
    const target = e.target;
    if (target && target.dataset && target.dataset.readout) {
      inspectingSparkBar = true;
      if (horizonTargetPill) {
        horizonTargetPill.textContent = target.dataset.readout;
        horizonTargetPill.classList.add('is-inspecting');
      }
    }
  });
  monitorSparkline.addEventListener('pointerleave', clearSparkInspection);
  monitorSparkline.addEventListener('pointercancel', clearSparkInspection);
}

function renderMonitorStatus() {
  const latest = state.logs[0] || null;
  const activeTargetName = getFriendlyTargetName(state.selectedTargetKey);
  const isDropState = state.isRunning && state.consecutiveDrops > 0;
  const isSleepPaused = !state.isRunning && Boolean(state.lastPauseReason && state.lastPauseReason.type === 'sleep');

  toggleBtn.setAttribute('aria-label', state.isRunning ? 'Pause network keep-alive' : 'Start network keep-alive');
  toggleBtn.classList.toggle('is-active', state.isRunning && !isDropState);
  toggleBtn.classList.toggle('is-error', isDropState);

  if (horizonCard) {
    horizonCard.classList.toggle('is-active', state.isRunning && !isDropState);
    horizonCard.classList.toggle('is-error', isDropState);
    horizonCard.classList.toggle('is-sleep', isSleepPaused);
  }
  defaultHorizonMetaText = `${activeTargetName} · ${formatCadence(state.pingInterval)}`;
  if (horizonTargetPill && !inspectingSparkBar) {
    horizonTargetPill.textContent = defaultHorizonMetaText;
    horizonTargetPill.classList.remove('is-inspecting');
  }

  breathRings.classList.toggle('is-error', isDropState);

  stoneIdleContent.classList.toggle('hidden', state.isRunning);
  stoneActiveContent.classList.toggle('hidden', !state.isRunning);

  if (state.isRunning) {
    if (isDropState) {
      setHeroReadout(null, 'Dropped');
      stoneStateText.textContent = 'Retrying';
      setHeadlineText('Connection interrupted');
      statusSubline.textContent = `${state.consecutiveDrops} missed in a row — every ${formatCadence(state.pingInterval)}`;
    } else {
      const isFreshSessionPing = Boolean(
        latest &&
        latest.kind === 'ok' &&
        typeof latest.latency === 'number' &&
        latest.timestamp >= (state.sessionStartedAt || 0) &&
        (!latest.targetName || latest.targetName === activeTargetName)
      );
      setHeroReadout(isFreshSessionPing ? latest.latency : null, '•••');
      stoneStateText.textContent = isFreshSessionPing ? 'Steady' : 'Checking';
      setHeadlineText(`Keeping ${activeTargetName} active`);
      renderUptimeLine();
    }
    startUptimeTimer();
  } else {
    stopUptimeTimer();
    if (isSleepPaused) {
      const reason = state.lastPauseReason;
      const isClock = Boolean(reason.isClockJump) || (typeof reason.gapLabel === 'string' && reason.gapLabel.startsWith('clock shift'));
      const cleanGap = typeof reason.gapLabel === 'string' ? reason.gapLabel.replace(/^clock shift \((.+)\)$/, '$1') : 'a while';
      setHeroReadout(null, 'Paused');
      stoneStateText.textContent = isClock ? 'Clock shift' : 'Sleep pause';
      setHeadlineText(isClock ? 'Paused after clock shift' : 'Paused after sleep');
      statusSubline.textContent = isClock
        ? `Stopped safely after ${cleanGap} clock shift`
        : `Stopped safely after ${cleanGap} idle`;
    } else if (state.lastPauseReason && state.lastPauseReason.type === 'startup') {
      setHeroReadout(null, 'Standby');
      stoneStateText.textContent = 'New session';
      setHeadlineText('Ready for this session');
      statusSubline.textContent = state.startupBehavior === 'off'
        ? 'Paused on launch — press to begin'
        : 'Starts paused on launch — press to begin';
    } else {
      setHeroReadout(null, 'Standby');
      stoneStateText.textContent = 'Ready';
      setHeadlineText('Ready when you are');
      statusSubline.textContent = `Press to keep ${activeTargetName} steady`;
    }
  }

  renderMonitorSparkline();

  // Inline Notice Banner
  if (isSleepPaused) {
    const reason = state.lastPauseReason;
    const isClock = Boolean(reason.isClockJump) || (typeof reason.gapLabel === 'string' && reason.gapLabel.startsWith('clock shift'));
    const cleanGap = typeof reason.gapLabel === 'string' ? reason.gapLabel.replace(/^clock shift \((.+)\)$/, '$1') : 'a while';
    noticeBanner.classList.remove('hidden', 'is-error');
    noticeText.textContent = isClock
      ? `System clock shifted back by ${cleanGap} — paused so you can verify your network.`
      : `Paused after ${cleanGap} idle in case you switched networks.`;
    noticeResumeBtn.classList.remove('hidden');
  } else if (isDropState) {
    noticeBanner.classList.remove('hidden');
    noticeBanner.classList.add('is-error');
    noticeText.textContent = `No response from ${activeTargetName}. Will retry automatically.`;
    noticeResumeBtn.classList.add('hidden');
  } else {
    noticeBanner.classList.add('hidden');
    noticeBanner.classList.remove('is-error');
  }
}

function renderUptimeLine() {
  if (!state.isRunning || state.consecutiveDrops > 0) return;
  const cadenceStr = formatCadence(state.pingInterval);
  const nextText = state.sessionStartedAt
    ? `Active for ${formatDuration(Date.now() - state.sessionStartedAt)} — every ${cadenceStr}`
    : `Checking every ${cadenceStr}`;
  if (statusSubline.textContent !== nextText) {
    statusSubline.textContent = nextText;
  }
}

function startUptimeTimer() {
  if (uptimeTimerId) return;
  // Once past the first minute, duration only displays whole minutes — no unnecessary repaints
  const elapsed = state.sessionStartedAt ? Date.now() - state.sessionStartedAt : 0;
  const nextTickMs = elapsed >= 60000 ? 15000 : 1000;
  uptimeTimerId = setTimeout(() => {
    uptimeTimerId = null;
    renderUptimeLine();
    if (state.isRunning) startUptimeTimer();
  }, nextTickMs);
}

function stopUptimeTimer() {
  if (uptimeTimerId) {
    clearTimeout(uptimeTimerId);
    uptimeTimerId = null;
  }
}

function getSavedCustomTargets() {
  return CUSTOM_SLOT_KEYS
    .map((key) => ({ key, url: getCustomUrlForKey(key) }))
    .filter((item) => Boolean(item.url));
}

function setCustomUrlForKey(key, value) {
  if (key === 'custom1') state.customUrl1 = value;
  else if (key === 'custom2') state.customUrl2 = value;
  else if (key === 'custom3') state.customUrl3 = value;
}

function syncTargetDropdownOptions() {
  const enabled = sanitizeEnabledIsps(state.enabledIsps);
  const savedCustom = getSavedCustomTargets()
    .map((item) => ({ ...item, label: getFriendlyTargetName(item.key) }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));

  const nextSig = `${enabled.join(',')}|${savedCustom.map((c) => `${c.key}:${c.label}`).join(',')}`;
  if (nextSig === lastTargetDropdownSig) return;
  lastTargetDropdownSig = nextSig;

  networkSelect.innerHTML = '';
  const frag = document.createDocumentFragment();

  enabled.forEach((key) => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = TARGET_LABELS[key] || key;
    frag.appendChild(opt);
  });

  GLOBAL_TARGET_KEYS.forEach((key) => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = TARGET_LABELS[key] || key;
    frag.appendChild(opt);
  });

  if (savedCustom.length > 0) {
    const group = document.createElement('optgroup');
    group.id = 'custom-targets-optgroup';
    group.label = 'Custom';
    savedCustom.forEach(({ key, url, label }) => {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = label;
      opt.title = url;
      group.appendChild(opt);
    });
    frag.appendChild(group);
  }

  networkSelect.appendChild(frag);
}

function renderIspToggles() {
  const enabled = sanitizeEnabledIsps(state.enabledIsps);
  if (ispCountBadge) {
    ispCountBadge.textContent = `${enabled.length} / ${SL_ISP_KEYS.length}`;
  }
  ispToggleChips.forEach((btn) => {
    const key = btn.dataset.ispKey;
    const isOn = enabled.includes(key);
    btn.classList.toggle('active', isOn);
    btn.setAttribute('aria-checked', String(isOn));
  });
}

function renderCustomTargets() {
  if (!customTargetsList) return;
  const saved = getSavedCustomTargets();

  if (customCountBadge) {
    customCountBadge.textContent = `${saved.length} / ${CUSTOM_SLOT_KEYS.length}`;
  }

  const isFull = saved.length >= CUSTOM_SLOT_KEYS.length;
  customUrlInput.disabled = isFull;
  saveUrlBtn.disabled = isFull;
  customUrlInput.placeholder = isFull
    ? '3 of 3 saved — remove one to add'
    : 'https://example.com';

  const nextSig = `${saved.map((s) => `${s.key}:${s.url}`).join('|')}|active:${state.selectedTargetKey}`;
  if (nextSig === lastCustomTargetsSig) return;
  lastCustomTargetsSig = nextSig;

  customTargetsList.innerHTML = '';
  const frag = document.createDocumentFragment();

  saved.forEach(({ key, url }) => {
    const isSelected = state.selectedTargetKey === key;
    const hostLabel = getFriendlyTargetName(key);

    const row = document.createElement('div');
    row.className = isSelected ? 'custom-target-item is-selected' : 'custom-target-item';
    row.dataset.slotKey = key;

    const info = document.createElement('div');
    info.className = 'custom-target-info';

    const hostEl = document.createElement('span');
    hostEl.className = 'custom-target-host';
    hostEl.textContent = hostLabel;
    hostEl.title = url;

    const urlEl = document.createElement('span');
    urlEl.className = 'custom-target-url';
    urlEl.textContent = url.replace(/\/$/, '');
    urlEl.title = url;

    info.appendChild(hostEl);
    info.appendChild(urlEl);

    const actions = document.createElement('div');
    actions.className = 'custom-target-actions';

    if (isSelected) {
      const activePill = document.createElement('span');
      activePill.className = 'custom-active-pill';
      activePill.textContent = 'Active';
      actions.appendChild(activePill);
    } else {
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'custom-use-btn';
      useBtn.textContent = 'Use';
      useBtn.setAttribute('aria-label', `Use ${hostLabel} as active target`);
      useBtn.addEventListener('click', () => {
        commitTargetSelection(key);
      });
      actions.appendChild(useBtn);
    }

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'custom-remove-btn';
    removeBtn.setAttribute('aria-label', `Remove ${hostLabel}`);
    removeBtn.title = `Remove ${hostLabel}`;
    const svgNS = 'http://www.w3.org/2000/svg';
    const xSvg = document.createElementNS(svgNS, 'svg');
    xSvg.setAttribute('viewBox', '0 0 24 24');
    xSvg.setAttribute('width', '14');
    xSvg.setAttribute('height', '14');
    xSvg.setAttribute('fill', 'none');
    xSvg.setAttribute('stroke', 'currentColor');
    xSvg.setAttribute('stroke-width', '2');
    xSvg.setAttribute('stroke-linecap', 'round');
    xSvg.setAttribute('aria-hidden', 'true');
    const p1 = document.createElementNS(svgNS, 'path');
    p1.setAttribute('d', 'M18 6 6 18M6 6l12 12');
    xSvg.appendChild(p1);
    removeBtn.appendChild(xSvg);
    removeBtn.addEventListener('click', () => removeCustomTarget(key));
    actions.appendChild(removeBtn);

    row.appendChild(info);
    row.appendChild(actions);
    frag.appendChild(row);
  });

  customTargetsList.appendChild(frag);
}

const STARTUP_MODE_COPY = Object.assign(Object.create(null), {
  auto: 'Starts keeping your target active automatically on launch.',
  ask: 'Starts paused on launch and asks before sending checks.',
  off: 'Always starts paused silently until you turn it on.'
});

function renderControls() {
  syncTargetDropdownOptions();

  const displayedKey = pendingTargetKey || state.selectedTargetKey;
  const hasOption = Array.from(networkSelect.options).some((o) => o.value === displayedKey);
  networkSelect.value = hasOption ? displayedKey : 'google';

  cadenceButtons.forEach((btn) => {
    const active = Number(btn.dataset.interval) === Number(state.pingInterval);
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
    btn.tabIndex = active ? 0 : -1;
  });

  const mode = STARTUP_MODE_COPY[state.startupBehavior] ? state.startupBehavior : 'ask';
  startupOptions.forEach((btn) => {
    const active = btn.dataset.startupChoice === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
    btn.tabIndex = active ? 0 : -1;
  });
  if (startupBehaviorDesc) {
    startupBehaviorDesc.textContent = STARTUP_MODE_COPY[mode];
  }

  prefSleepPause.checked = state.pauseAfterSleep;
  renderIspToggles();
  renderCustomTargets();
}

function createLogRow(log) {
  const row = document.createElement('div');
  const kind = log.kind || (log.success ? 'ok' : 'drop');
  row.className = `log-row is-${kind}`;

  const timeEl = document.createElement('span');
  timeEl.className = 'log-time';
  timeEl.textContent = log.time || '--:--:--';

  const detailEl = document.createElement('span');
  detailEl.className = 'log-detail';

  const marker = document.createElement('span');
  marker.className = 'log-marker';
  marker.setAttribute('aria-hidden', 'true');

  const label = document.createElement('span');
  label.className = 'log-label';
  if (kind === 'paused') {
    label.textContent = log.message || 'Paused after sleep';
    label.title = label.textContent;
  } else {
    const targetPrefix = log.targetName ? `${log.targetName} — ` : '';
    label.textContent = `${targetPrefix}${log.message || (log.success ? 'Steady' : 'Dropped')}`;
    label.title = label.textContent;
  }

  detailEl.appendChild(marker);
  detailEl.appendChild(label);

  const msEl = document.createElement('span');
  msEl.className = 'log-ms';
  if (kind === 'ok' && typeof log.latency === 'number') {
    msEl.textContent = formatLatency(log.latency);
  } else if (kind === 'paused') {
    msEl.textContent = 'Paused';
  } else {
    msEl.textContent = 'Missed';
  }

  row.appendChild(timeEl);
  row.appendChild(detailEl);
  row.appendChild(msEl);
  return row;
}

function renderLogs() {
  const hasLogs = state.logs.length > 0;
  quickClearBtn.disabled = !hasLogs;
  copyLogBtn.disabled = !hasLogs;

  recentLogList.innerHTML = '';
  if (!hasLogs) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No activity yet. Press the power button above to begin.';
    recentLogList.appendChild(empty);
  } else {
    const frag = document.createDocumentFragment();
    state.logs.slice(0, 15).forEach((l) => frag.appendChild(createLogRow(l)));
    recentLogList.appendChild(frag);
  }

  fullLogList.innerHTML = '';
  if (!hasLogs) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No entries recorded yet.';
    fullLogList.appendChild(empty);
  } else {
    const frag = document.createDocumentFragment();
    state.logs.forEach((l) => frag.appendChild(createLogRow(l)));
    fullLogList.appendChild(frag);
  }
}

function renderStats() {
  const sent = state.sentCount || 0;
  const drops = state.dropCount || 0;
  const total = sent + drops;

  statSent.textContent = String(sent);
  statDrops.textContent = String(drops);
  statDrops.classList.toggle('is-error', drops > 0);
  if (monSent) monSent.textContent = String(total);

  if (total === 0) {
    statStability.textContent = '—';
    statStability.classList.remove('is-ok', 'is-error');
    if (monStability) monStability.textContent = '—';
  } else {
    // Use floor so 199/200 with 1 drop shows 99% rather than misleading 100%
    const rate = Math.floor((sent / total) * 100);
    statStability.textContent = `${rate}%`;
    statStability.classList.toggle('is-ok', rate >= 95);
    statStability.classList.toggle('is-error', rate < 85);
    if (monStability) monStability.textContent = `${rate}%`;
  }

  const latencies = state.logs
    .filter((l) => l.success && typeof l.latency === 'number')
    .map((l) => l.latency);

  if (latencies.length === 0) {
    statMin.textContent = '—';
    statAvg.textContent = '—';
    statMax.textContent = '—';
    if (monAvg) monAvg.textContent = '—';
  } else {
    const min = Math.min(...latencies);
    const max = Math.max(...latencies);
    const avg = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
    statMin.textContent = formatLatency(min);
    statAvg.textContent = formatLatency(avg);
    statMax.textContent = formatLatency(max);
    if (monAvg) monAvg.textContent = formatLatency(avg);
  }

  const estKB = total * 0.5;
  const estStr = estKB >= 1024 ? `${(estKB / 1024).toFixed(2)} MB` : `${estKB.toFixed(1)} KB`;
  trafficEstimate.textContent = `Rough data estimate: ${estStr} (~0.5 KB/check, excl. TLS)`;
}

// ---------------- Interactive HiDPI Latency Canvas ----------------
function getChartTokens() {
  const styles = getComputedStyle(rootEl);
  return {
    accent: styles.getPropertyValue('--accent').trim() || '#244D8E',
    err: styles.getPropertyValue('--err').trim() || '#A82E3E',
    muted: styles.getPropertyValue('--ink-muted').trim() || '#4C6285',
    border: styles.getPropertyValue('--border').trim() || 'rgba(22, 41, 79, 0.09)',
    surface: styles.getPropertyValue('--surface-well').trim() || '#EDF2FA',
    fillTop: styles.getPropertyValue('--chart-fill-top').trim() || 'rgba(36, 77, 142, 0.16)',
    fillBottom: styles.getPropertyValue('--chart-fill-bottom').trim() || 'rgba(36, 77, 142, 0.0)',
    mono: styles.getPropertyValue('--font-mono').trim() || 'Consolas, ui-monospace, monospace',
    isDark: rootEl.getAttribute('data-theme') === 'dark'
  };
}

function getHoveredIndex() {
  if (hoveredTimestamp === null) return null;
  const idx = chartPoints.findIndex((pt) => pt.timestamp === hoveredTimestamp);
  return idx >= 0 ? idx : null;
}

function updateChartReadout(sampleCount, avgMs) {
  const hoveredIdx = getHoveredIndex();
  if (hoveredIdx !== null && chartPoints[hoveredIdx]) {
    const pt = chartPoints[hoveredIdx];
    const valStr = pt.isDrop ? 'Missed' : formatLatency(pt.latency);
    chartReadout.textContent = `${pt.time}  ${valStr}`;
    return;
  }
  if (sampleCount === 0) {
    chartReadout.textContent = 'No readings yet';
    chartReadout.removeAttribute('title');
  } else if (typeof avgMs === 'number') {
    chartReadout.textContent = `Avg ${formatLatency(avgMs)}`;
    chartReadout.title = `Average of the last ${sampleCount} plotted checks`;
  } else {
    chartReadout.textContent = 'All missed';
    chartReadout.removeAttribute('title');
  }
}

function drawLatencyChart() {
  if (!latencyChart) return;
  const rect = latencyChart.getBoundingClientRect();
  const cssW = Math.max(200, Math.round(rect.width || 332));
  const cssH = Math.max(100, Math.round(rect.height || 132));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (latencyChart.width !== cssW * dpr || latencyChart.height !== cssH * dpr) {
    latencyChart.width = cssW * dpr;
    latencyChart.height = cssH * dpr;
  }

  const ctx = latencyChart.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // Only plot actual ping events (ignore sleep-pause markers)
  const samples = state.logs
    .filter((l) => l.kind !== 'paused')
    .slice(0, 28)
    .reverse();

  if (samples.length === 0) {
    chartPoints = [];
    hoveredTimestamp = null;
    chartEmpty.classList.remove('hidden');
    updateChartReadout(0, null);
    return;
  }

  chartEmpty.classList.add('hidden');
  const tokens = getChartTokens();

  const validLatencies = samples
    .filter((s) => s.success && typeof s.latency === 'number')
    .map((s) => s.latency);
  const avgMs = validLatencies.length
    ? Math.round(validLatencies.reduce((a, b) => a + b, 0) / validLatencies.length)
    : null;
  const maxVal = Math.max(...validLatencies, 60);
  const scaleMax = Math.ceil(maxVal / 20) * 20;

  const padLeft = 12;
  const padRight = 50;
  const padTop = 16;
  const padBottom = 18;
  const plotW = cssW - padLeft - padRight;
  const plotH = cssH - padTop - padBottom;

  // Subtle horizontal guide lines + right-aligned scale labels (formatted cleanly even at 4.0s)
  ctx.strokeStyle = tokens.border;
  ctx.lineWidth = 1;
  ctx.fillStyle = tokens.muted;
  ctx.font = `10px ${tokens.mono}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  [0, 0.5, 1].forEach((ratio) => {
    const y = Math.round(padTop + plotH * (1 - ratio)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(cssW - padRight, y);
    ctx.stroke();

    const tickVal = Math.round(scaleMax * ratio);
    ctx.fillText(formatAxisTick(tickVal, ratio === 1), cssW - 8, y);
  });

  // Subtle dashed session-average reference line for instant visual comparison
  if (validLatencies.length >= 2 && avgMs !== null) {
    const avgY = Math.round(padTop + plotH - (Math.min(avgMs, scaleMax) / scaleMax) * plotH) + 0.5;
    ctx.save();
    ctx.strokeStyle = tokens.accent;
    ctx.globalAlpha = tokens.isDark ? 0.34 : 0.28;
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, avgY);
    ctx.lineTo(cssW - padRight, avgY);
    ctx.stroke();
    ctx.restore();
  }

  const count = samples.length;
  const stepX = count > 1 ? plotW / (count - 1) : 0;

  chartPoints = samples.map((s, idx) => {
    const isDrop = !s.success || typeof s.latency !== 'number';
    const x = count > 1 ? padLeft + idx * stepX : padLeft + plotW / 2;
    const val = isDrop ? 0 : s.latency;
    const y = padTop + plotH - (Math.min(val, scaleMax) / scaleMax) * plotH;
    return {
      x,
      y,
      latency: s.latency,
      isDrop,
      time: s.time,
      targetName: s.targetName,
      timestamp: s.timestamp
    };
  });

  // Break the curve cleanly across dropped points so drops never masquerade as 0ms latency
  const segments = [];
  let currentSeg = [];
  chartPoints.forEach((pt) => {
    if (pt.isDrop) {
      if (currentSeg.length > 0) {
        segments.push(currentSeg);
        currentSeg = [];
      }
    } else {
      currentSeg.push(pt);
    }
  });
  if (currentSeg.length > 0) segments.push(currentSeg);

  const areaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
  areaGrad.addColorStop(0, tokens.fillTop);
  areaGrad.addColorStop(1, tokens.fillBottom);

  segments.forEach((seg) => {
    if (seg.length === 1) {
      // Isolated single valid reading between drops
      const pt = seg[0];
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = tokens.accent;
      ctx.fill();
      return;
    }

    // Translucent area under contiguous valid segment
    ctx.beginPath();
    ctx.moveTo(seg[0].x, padTop + plotH);
    ctx.lineTo(seg[0].x, seg[0].y);
    for (let i = 0; i < seg.length - 1; i++) {
      const p0 = seg[i];
      const p1 = seg[i + 1];
      const cx = (p0.x + p1.x) / 2;
      ctx.bezierCurveTo(cx, p0.y, cx, p1.y, p1.x, p1.y);
    }
    ctx.lineTo(seg[seg.length - 1].x, padTop + plotH);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Smooth curve stroke
    ctx.beginPath();
    ctx.moveTo(seg[0].x, seg[0].y);
    for (let i = 0; i < seg.length - 1; i++) {
      const p0 = seg[i];
      const p1 = seg[i + 1];
      const cx = (p0.x + p1.x) / 2;
      ctx.bezierCurveTo(cx, p0.y, cx, p1.y, p1.x, p1.y);
    }
    ctx.strokeStyle = tokens.accent;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  });

  // Draw markers: drops as crimson diamonds on baseline, latest valid point as ringed dot
  chartPoints.forEach((pt, idx) => {
    if (pt.isDrop) {
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = tokens.err;
      ctx.fillRect(-3.4, -3.4, 6.8, 6.8);
      ctx.restore();
    } else if (idx === chartPoints.length - 1) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = tokens.accent;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = tokens.surface;
      ctx.fill();
    }
  });

  // Inspection reticle pinned by stable timestamp across live updates
  const hoveredIdx = getHoveredIndex();
  if (hoveredIdx !== null && chartPoints[hoveredIdx]) {
    const pt = chartPoints[hoveredIdx];
    ctx.save();
    ctx.strokeStyle = tokens.muted;
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pt.x, padTop);
    ctx.lineTo(pt.x, padTop + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = pt.isDrop ? tokens.err : tokens.accent;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = tokens.surface;
    ctx.fill();
  } else if (hoveredTimestamp !== null) {
    hoveredTimestamp = null;
  }

  updateChartReadout(samples.length, avgMs);
}

latencyChart.addEventListener('pointermove', (e) => {
  if (!chartPoints.length) return;
  const rect = latencyChart.getBoundingClientRect();
  const x = e.clientX - rect.left;
  let nearest = 0;
  let bestDist = Infinity;
  chartPoints.forEach((pt, idx) => {
    const dist = Math.abs(pt.x - x);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = idx;
    }
  });
  const ts = chartPoints[nearest].timestamp;
  if (hoveredTimestamp !== ts) {
    hoveredTimestamp = ts;
    drawLatencyChart();
  }
});

latencyChart.addEventListener('pointerleave', () => {
  if (hoveredTimestamp !== null) {
    hoveredTimestamp = null;
    drawLatencyChart();
  }
});

latencyChart.addEventListener('keydown', (e) => {
  if (!chartPoints.length) return;
  const curIdx = getHoveredIndex();
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    const nextIdx = curIdx === null ? chartPoints.length - 1 : Math.max(0, curIdx - 1);
    hoveredTimestamp = chartPoints[nextIdx].timestamp;
    drawLatencyChart();
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    const nextIdx = curIdx === null ? 0 : Math.min(chartPoints.length - 1, curIdx + 1);
    hoveredTimestamp = chartPoints[nextIdx].timestamp;
    drawLatencyChart();
  } else if (e.key === 'Escape' && hoveredTimestamp !== null) {
    e.preventDefault();
    e.stopPropagation();
    hoveredTimestamp = null;
    drawLatencyChart();
  }
});

latencyChart.addEventListener('blur', () => {
  if (hoveredTimestamp !== null) {
    hoveredTimestamp = null;
    drawLatencyChart();
  }
});

function renderAll(triggerEchoIfNew = false) {
  const latest = state.logs[0] || null;
  const newestTs = latest ? latest.timestamp : 0;
  if (triggerEchoIfNew && state.isRunning && latest && latest.kind === 'ok' && newestTs > lastSeenTimestamp) {
    triggerPingEcho();
  }
  lastSeenTimestamp = newestTs;

  renderMonitorStatus();
  renderControls();
  renderLogs();
  renderStats();

  if (activeView === 'history') {
    drawLatencyChart();
  }
}

// ---------------- User Actions ----------------
toggleBtn.addEventListener('click', () => {
  const nextRunning = !state.isRunning;

  state.isRunning = nextRunning;
  if (nextRunning) {
    state.lastPauseReason = null;
    state.consecutiveDrops = 0;
    state.sessionStartedAt = Date.now();
  } else {
    state.sessionStartedAt = null;
    state.consecutiveDrops = 0;
  }
  renderMonitorStatus();

  sendMsg({ type: 'TOGGLE_PINGER', value: nextRunning }, (res) => {
    if (res && res.sessionStartedAt !== undefined) {
      state.sessionStartedAt = res.sessionStartedAt;
      renderMonitorStatus();
    }
  });
});

noticeResumeBtn.addEventListener('click', () => {
  state.isRunning = true;
  state.lastPauseReason = null;
  state.consecutiveDrops = 0;
  state.sessionStartedAt = Date.now();
  renderMonitorStatus();
  sendMsg({ type: 'TOGGLE_PINGER', value: true });
});

function sendSettingsUpdate(patch = {}) {
  sendMsg({
    type: 'UPDATE_SETTINGS',
    selectedTargetKey: state.selectedTargetKey,
    enabledIsps: sanitizeEnabledIsps(state.enabledIsps),
    pingInterval: state.pingInterval,
    customUrl1: state.customUrl1,
    customUrl2: state.customUrl2,
    customUrl3: state.customUrl3,
    startupBehavior: state.startupBehavior,
    pauseAfterSleep: state.pauseAfterSleep,
    ...patch
  });
}

function commitTargetSelection(chosen) {
  if (targetCommitTimer) {
    clearTimeout(targetCommitTimer);
    targetCommitTimer = null;
  }
  pendingTargetKey = null;

  if (chosen.startsWith('custom') && !getCustomUrlForKey(chosen)) {
    renderControls();
    return;
  }

  if (state.selectedTargetKey === chosen) {
    renderControls();
    return;
  }

  state.selectedTargetKey = chosen;
  clearSparkInspection();
  if (state.isRunning) {
    state.consecutiveDrops = 0;
    state.sessionStartedAt = Date.now();
  }
  renderControls();
  renderMonitorStatus();
  persistLocalPrefs({ selectedTargetKey: chosen });
  sendSettingsUpdate({ targetChanged: true });
}

networkSelect.addEventListener('pointerdown', () => {
  keyboardSelectingTarget = false;
});

networkSelect.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
    keyboardSelectingTarget = true;
  } else if (e.key === 'Enter' && pendingTargetKey) {
    commitTargetSelection(pendingTargetKey);
  }
});

networkSelect.addEventListener('change', () => {
  const chosen = networkSelect.value;
  if (keyboardSelectingTarget) {
    // Debounce arrow-key traversal so arrowing across options never fires stray pings
    pendingTargetKey = chosen;
    if (targetCommitTimer) clearTimeout(targetCommitTimer);
    targetCommitTimer = setTimeout(() => {
      if (pendingTargetKey) commitTargetSelection(pendingTargetKey);
    }, 500);
  } else {
    commitTargetSelection(chosen);
  }
});

networkSelect.addEventListener('blur', () => {
  keyboardSelectingTarget = false;
  if (pendingTargetKey) {
    commitTargetSelection(pendingTargetKey);
  }
});

window.addEventListener('pagehide', () => {
  if (pendingTargetKey) {
    commitTargetSelection(pendingTargetKey);
  }
});

function clearUrlFeedback() {
  customUrlInput.removeAttribute('aria-invalid');
  customUrlFeedback.textContent = '';
  customUrlFeedback.className = 'url-feedback';
}

customUrlInput.addEventListener('input', () => {
  if (customUrlInput.getAttribute('aria-invalid') === 'true') {
    const check = validateUrl(customUrlInput.value);
    if (check.ok) clearUrlFeedback();
  }
});

function addCustomTarget() {
  const freeSlot = CUSTOM_SLOT_KEYS.find((k) => !getCustomUrlForKey(k));
  if (!freeSlot) {
    customUrlInput.setAttribute('aria-invalid', 'true');
    customUrlFeedback.textContent = 'Up to 3 custom targets saved — remove one first';
    customUrlFeedback.className = 'url-feedback is-error';
    return;
  }

  const result = validateUrl(customUrlInput.value);
  if (!result.ok) {
    customUrlInput.setAttribute('aria-invalid', 'true');
    customUrlFeedback.textContent = result.error;
    customUrlFeedback.className = 'url-feedback is-error';
    customUrlInput.focus();
    return;
  }

  const alreadyExists = getSavedCustomTargets().some((t) => t.url.toLowerCase() === result.href.toLowerCase());
  if (alreadyExists) {
    customUrlInput.setAttribute('aria-invalid', 'true');
    customUrlFeedback.textContent = 'That endpoint is already in your custom targets';
    customUrlFeedback.className = 'url-feedback is-error';
    customUrlInput.focus();
    return;
  }

  setCustomUrlForKey(freeSlot, result.href);
  customUrlInput.value = '';
  customUrlInput.removeAttribute('aria-invalid');
  customUrlFeedback.textContent = 'Added to Target menu';
  customUrlFeedback.className = 'url-feedback is-ok';
  if (saveFeedbackTimer) clearTimeout(saveFeedbackTimer);
  saveFeedbackTimer = setTimeout(() => {
    saveFeedbackTimer = null;
    if (customUrlFeedback.textContent === 'Added to Target menu') clearUrlFeedback();
  }, 1800);

  renderControls();
  renderMonitorStatus();
  persistLocalPrefs({
    customUrl1: state.customUrl1,
    customUrl2: state.customUrl2,
    customUrl3: state.customUrl3
  });
  sendSettingsUpdate();
}

function removeCustomTarget(slotKey) {
  const wasActive = state.selectedTargetKey === slotKey;
  setCustomUrlForKey(slotKey, '');
  if (wasActive) {
    state.selectedTargetKey = 'google';
    if (state.isRunning) {
      state.consecutiveDrops = 0;
      state.sessionStartedAt = Date.now();
    }
  }
  clearUrlFeedback();
  renderControls();
  renderMonitorStatus();
  persistLocalPrefs({
    customUrl1: state.customUrl1,
    customUrl2: state.customUrl2,
    customUrl3: state.customUrl3,
    selectedTargetKey: state.selectedTargetKey
  });
  sendSettingsUpdate({ targetChanged: wasActive, forceRestart: wasActive && state.isRunning });
}

saveUrlBtn.addEventListener('click', addCustomTarget);
customUrlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    addCustomTarget();
  }
});

wireRadioGroupKeyboard(cadenceButtons, (btn) => {
  const val = Number(btn.dataset.interval);
  if (val === state.pingInterval) return;
  state.pingInterval = val;
  renderControls();
  renderMonitorStatus();
  persistLocalPrefs({ pingInterval: val });
  sendSettingsUpdate({ intervalChanged: true });
});

quickClearBtn.addEventListener('click', () => {
  state.logs = [];
  hoveredTimestamp = null;
  sendMsg({ type: 'CLEAR_LOGS' });
  renderAll(false);
});

copyLogBtn.addEventListener('click', () => {
  if (!state.logs.length) return;
  const text = state.logs
    .slice()
    .reverse()
    .map((l) => {
      const target = l.targetName ? `${l.targetName} — ` : '';
      const ms = l.success && typeof l.latency === 'number' ? ` (${formatLatency(l.latency)})` : '';
      return `[${l.time}] ${target}${l.message}${ms}`;
    })
    .join('\n');

  if (copyBtnTimer) clearTimeout(copyBtnTimer);
  navigator.clipboard.writeText(text).then(() => {
    copyLogBtn.textContent = 'Copied';
    copyBtnTimer = setTimeout(() => { copyLogBtn.textContent = 'Copy'; }, 1400);
  }).catch(() => {
    copyLogBtn.textContent = 'Copy failed';
    copyBtnTimer = setTimeout(() => { copyLogBtn.textContent = 'Copy'; }, 1400);
  });
});

wireRadioGroupKeyboard(startupOptions, (btn) => {
  const mode = btn.dataset.startupChoice;
  if (!STARTUP_MODE_COPY[mode]) return;
  state.startupBehavior = mode;
  renderControls();
  renderMonitorStatus();
  persistLocalPrefs({ startupBehavior: mode });
  sendSettingsUpdate();
});

prefSleepPause.addEventListener('change', () => {
  state.pauseAfterSleep = prefSleepPause.checked;
  persistLocalPrefs({ pauseAfterSleep: state.pauseAfterSleep });
  sendSettingsUpdate();
});

ispToggleChips.forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.ispKey;
    if (!SL_ISP_KEYS.includes(key)) return;
    const current = new Set(sanitizeEnabledIsps(state.enabledIsps));
    const turningOff = current.has(key);
    if (turningOff) {
      current.delete(key);
    } else {
      current.add(key);
    }
    state.enabledIsps = SL_ISP_KEYS.filter((k) => current.has(k));

    let fellBack = false;
    if (turningOff && state.selectedTargetKey === key) {
      state.selectedTargetKey = 'google';
      fellBack = true;
      clearSparkInspection();
      if (state.isRunning) {
        state.consecutiveDrops = 0;
        state.sessionStartedAt = Date.now();
      }
    }

    const patch = { enabledIsps: state.enabledIsps };
    if (fellBack) patch.selectedTargetKey = state.selectedTargetKey;
    persistLocalPrefs(patch);
    renderControls();
    renderMonitorStatus();
    sendSettingsUpdate({
      targetChanged: fellBack,
      forceRestart: fellBack && state.isRunning
    });
  });
});

function flashActionMeta(buttonEl, doneText) {
  const meta = buttonEl.querySelector('.action-meta');
  if (!meta) return;
  if (!meta.dataset.defaultText) {
    meta.dataset.defaultText = meta.textContent;
  }
  const existingTimer = actionFlashTimers.get(buttonEl);
  if (existingTimer) clearTimeout(existingTimer);

  meta.textContent = doneText;
  const tid = setTimeout(() => {
    meta.textContent = meta.dataset.defaultText;
    actionFlashTimers.delete(buttonEl);
  }, 1400);
  actionFlashTimers.set(buttonEl, tid);
}

btnClearLogs.addEventListener('click', () => {
  state.logs = [];
  hoveredTimestamp = null;
  sendMsg({ type: 'CLEAR_LOGS' });
  renderAll(false);
  flashActionMeta(btnClearLogs, 'Cleared');
});

btnClearUrls.addEventListener('click', () => {
  const wasOnCustom = state.selectedTargetKey.startsWith('custom');
  state.customUrl1 = '';
  state.customUrl2 = '';
  state.customUrl3 = '';
  if (wasOnCustom) {
    state.selectedTargetKey = 'google';
    if (state.isRunning) {
      state.consecutiveDrops = 0;
      state.sessionStartedAt = Date.now();
    }
  }
  clearUrlFeedback();
  persistLocalPrefs({
    customUrl1: '',
    customUrl2: '',
    customUrl3: '',
    selectedTargetKey: state.selectedTargetKey
  });
  sendMsg({ type: 'CLEAR_CUSTOM_URLS', wasOnCustom });
  renderAll(false);
  flashActionMeta(btnClearUrls, 'Cleared');
});

btnResetStats.addEventListener('click', () => {
  state.sentCount = 0;
  state.dropCount = 0;
  state.consecutiveDrops = 0;
  state.logs = [];
  state.lastPauseReason = null;
  hoveredTimestamp = null;
  sendMsg({ type: 'RESET_STATS' });
  renderAll(false);
  flashActionMeta(btnResetStats, 'Reset');
});

function resetFullResetConfirm() {
  if (fullResetConfirmTimer) {
    clearTimeout(fullResetConfirmTimer);
    fullResetConfirmTimer = null;
  }
  fullResetArmedAt = 0;
  btnFullReset.classList.remove('is-confirming');
  const meta = btnFullReset.querySelector('.action-meta');
  if (meta) meta.textContent = meta.dataset.defaultText || 'Factory defaults';
}

btnFullReset.addEventListener('click', (e) => {
  if (!btnFullReset.classList.contains('is-confirming')) {
    if (e.detail > 1) return;
    btnFullReset.classList.add('is-confirming');
    fullResetArmedAt = Date.now();
    const meta = btnFullReset.querySelector('.action-meta');
    if (meta) {
      if (!meta.dataset.defaultText) meta.dataset.defaultText = meta.textContent;
      meta.textContent = 'Click again to confirm';
    }
    fullResetConfirmTimer = setTimeout(resetFullResetConfirm, 3500);
    return;
  }

  // Ignore accidental double-clicks right after arming confirmation
  if (e.detail > 1 || (Date.now() - fullResetArmedAt) < 400) return;

  resetFullResetConfirm();
  pendingTargetKey = null;
  if (targetCommitTimer) {
    clearTimeout(targetCommitTimer);
    targetCommitTimer = null;
  }
  customUrlInput.value = '';
  clearUrlFeedback();
  state = {
    ...DEFAULT_STATE,
    enabledIsps: [...DEFAULT_ENABLED_ISPS],
    logs: [],
    themePreference: state.themePreference,
    colorPalette: state.colorPalette,
    fontStyle: state.fontStyle
  };
  hoveredTimestamp = null;

  sendMsg({ type: 'FULL_RESET' });
  renderAll(false);
  flashActionMeta(btnFullReset, 'Reset complete');
});

// ---------------- Live Sync (Single Source of Truth: chrome.storage.onChanged) ----------------
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  let updated = false;
  Object.keys(changes).forEach((key) => {
    if (key in DEFAULT_STATE) {
      const nextVal = changes[key].newValue;
      if (key === 'logs') {
        state.logs = Array.isArray(nextVal) ? nextVal : [];
      } else if (key === 'enabledIsps') {
        state.enabledIsps = sanitizeEnabledIsps(nextVal);
      } else {
        state[key] = nextVal !== undefined ? nextVal : DEFAULT_STATE[key];
      }
      updated = true;
    }
  });
  if (changes.themePreference) {
    applyTheme(changes.themePreference.newValue || 'auto');
  }
  if (changes.colorPalette) {
    applyPalette(changes.colorPalette.newValue || 'lapis');
  }
  if (changes.fontStyle) {
    applyFontStyle(changes.fontStyle.newValue || 'editorial');
  }
  if (updated) renderAll(true);
});

// Redraw canvas chart once local WOFF2 fonts finish loading
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => {
    if (activeView === 'history') drawLatencyChart();
  });
}

// ---------------- Bootstrap ----------------
syncStateFromStorage();
