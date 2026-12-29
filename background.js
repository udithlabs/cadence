// Cadence — Privacy-First Network Keep-Alive Service Worker
//
// Design:
//  - Background engine: Continuous loop (offscreen keep-alive + 30s alarm watchdog +
//    4s no-cors HEAD check with cache: 'no-store', credentials: 'omit', and live ms latency).
//  - Startup guardrail: Never auto-resumes on a fresh browser session OR after all browser windows
//    close while running in the background tray; starts OFF and asks via desktop notification.
//  - Sleep guardrail: Detects idle/sleep gaps (including mid-flight laptop sleep and backward
//    NTP/DST clock jumps) in timer, alarm, AND post-fetch callbacks before updating lastTick.
//  - Privacy: Zero site permissions, zero IP/ISP lookups, zero cookies (credentials: 'omit'),
//    zero Referer headers (referrerPolicy: 'no-referrer'), zero ads or external telemetry.

const ALARM_NAME = 'cadenceHeartbeat';
const PROMPT_ID = 'cadence-session-prompt';
const PROMPT_AUTO_DISMISS_MS = 5000;
const PING_TIMEOUT_MS = 4000;
const MAX_LOGS = 60;
const BACKWARD_CLOCK_JUMP_MS = -5000;

const PALETTE_BADGE_COLORS = Object.assign(Object.create(null), {
  lapis: '#254E8F',
  underglow: '#694781',
  pine: '#1E5C45',
  spruce: '#006268'
});

const PRESET_TARGETS = Object.assign(Object.create(null), {
  google: { name: 'Google', host: 'www.google.com', url: 'https://www.google.com' },
  hutch: { name: 'Hutch', host: 'oneapp.hutch.lk', url: 'https://oneapp.hutch.lk' },
  dialog: { name: 'Dialog', host: 'selfcare.dialog.lk', url: 'https://selfcare.dialog.lk' },
  mobitel: { name: 'Mobitel', host: 'mas.mobitel.lk', url: 'https://mas.mobitel.lk' },
  airtel: { name: 'Airtel', host: 'my.airtel.lk', url: 'https://my.airtel.lk' },
  slt: { name: 'SLT Broadband', host: 'myslt.slt.lk', url: 'https://myslt.slt.lk' },
  cloudflare: { name: 'Cloudflare', host: 'cp.cloudflare.com', url: 'https://cp.cloudflare.com/generate_204' },
  quad9: { name: 'Quad9', host: '9.9.9.9', url: 'https://9.9.9.9' },
  custom1: { name: 'Custom 1', isCustom: true },
  custom2: { name: 'Custom 2', isCustom: true },
  custom3: { name: 'Custom 3', isCustom: true }
});

const SL_ISP_KEYS = ['airtel', 'dialog', 'hutch', 'mobitel', 'slt'];
const DEFAULT_ENABLED_ISPS = ['hutch'];

function sanitizeEnabledIsps(raw) {
  if (!Array.isArray(raw)) return [...DEFAULT_ENABLED_ISPS];
  const allowed = new Set(raw.filter((k) => typeof k === 'string' && SL_ISP_KEYS.includes(k)));
  return SL_ISP_KEYS.filter((k) => allowed.has(k));
}

let isRunning = false;
let pingInterval = 15;
let selectedTargetKey = 'google';
let enabledIsps = [...DEFAULT_ENABLED_ISPS];
let customUrl1 = '';
let customUrl2 = '';
let customUrl3 = '';
let startupBehavior = 'ask'; // 'auto' | 'ask' | 'off'
let pauseAfterSleep = true;
let sentCount = 0;
let dropCount = 0;
let consecutiveDrops = 0;
let sessionStartedAt = null;
let lastPauseReason = null;
let logs = [];
let lastTick = 0;
let colorPalette = 'lapis';
let lastBadgeLatency = 0;

let pingTimeoutId = null;
let promptDismissTimerId = null;
let promptGeneration = 0;
let promptActive = false;
let activePingController = null;
let activePingGen = 0;
let pingRunGeneration = 0;
let stateEpoch = 0;
let offscreenQueue = Promise.resolve();
let messageQueue = Promise.resolve();

const quiet = (p) => Promise.resolve(p).catch(() => {});

const safely = (fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (err) {
    console.error('Cadence:', err);
  }
};

function sanitizeUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Never blindly prepend https:// when an explicit non-http(s) scheme is present
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed) ||
    /^(javascript|data|vbscript|file|mailto|blob|about|chrome|brave):/i.test(trimmed);
  const candidate = hasExplicitScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    // Never allow embedded credentials in a ping URL
    if (parsed.username || parsed.password) return '';
    const host = parsed.hostname;
    const isIpv6 = host.startsWith('[') && host.endsWith(']');
    if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) return '';
    if (!host.includes('.') && host !== 'localhost' && !isIpv6) return '';
    return parsed.href;
  } catch (_) {
    return '';
  }
}

// Never fall back silently to Google when a custom slot is empty or invalid
function getActiveUrl() {
  if (selectedTargetKey === 'custom1') return sanitizeUrl(customUrl1);
  if (selectedTargetKey === 'custom2') return sanitizeUrl(customUrl2);
  if (selectedTargetKey === 'custom3') return sanitizeUrl(customUrl3);
  const preset = PRESET_TARGETS[selectedTargetKey];
  return (preset && preset.url) ? preset.url : PRESET_TARGETS.google.url;
}

function formatCustomTargetLabel(urlStr) {
  try {
    const parsed = new URL(urlStr);
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '';
    return path ? `${parsed.hostname}${path}` : parsed.hostname;
  } catch (_) {
    return urlStr;
  }
}

function getActiveTargetLabel() {
  if (selectedTargetKey.startsWith('custom')) {
    const raw =
      selectedTargetKey === 'custom1' ? customUrl1 :
      selectedTargetKey === 'custom2' ? customUrl2 :
      customUrl3;
    const valid = sanitizeUrl(raw);
    if (valid) return formatCustomTargetLabel(valid);
    return PRESET_TARGETS[selectedTargetKey]?.name || 'Custom URL';
  }
  return PRESET_TARGETS[selectedTargetKey]?.name || 'Google';
}

function timeNow() {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function formatDuration(ms) {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

// Tight sleep/suspension threshold: 60s for 5-15s cadence, 75s for 30s, 135s for 60s
function staleGapMs() {
  return Math.min(Math.max(pingInterval * 2 + 15, 60), 135) * 1000;
}

function updateBadge(running, isError = false, latency = 0) {
  if (!running) {
    lastBadgeLatency = 0;
    if (lastPauseReason && lastPauseReason.type === 'sleep') {
      quiet(chrome.action.setBadgeText({ text: 'II' }));
      quiet(chrome.action.setBadgeBackgroundColor({ color: '#8F5412' }));
      quiet(chrome.action.setBadgeTextColor?.({ color: '#FFFFFF' }));
    } else {
      quiet(chrome.action.setBadgeText({ text: '' }));
    }
    return;
  }
  if (isError) {
    lastBadgeLatency = 0;
    quiet(chrome.action.setBadgeText({ text: 'ERR' }));
    quiet(chrome.action.setBadgeBackgroundColor({ color: '#A82E3E' }));
    quiet(chrome.action.setBadgeTextColor?.({ color: '#FFFFFF' }));
  } else {
    lastBadgeLatency = latency || 0;
    const label = latency > 0 ? (latency >= 1000 ? `${(latency / 1000).toFixed(1)}s` : `${latency}`) : 'ON';
    const badgeColor = PALETTE_BADGE_COLORS[colorPalette] || PALETTE_BADGE_COLORS.lapis;
    quiet(chrome.action.setBadgeText({ text: label }));
    quiet(chrome.action.setBadgeBackgroundColor({ color: badgeColor }));
    quiet(chrome.action.setBadgeTextColor?.({ color: '#FFFFFF' }));
  }
}

async function markTick() {
  lastTick = Date.now();
  await quiet(chrome.storage.session.set({ lastTick }));
}

function cancelPromptDismissTimer() {
  if (promptDismissTimerId) {
    clearTimeout(promptDismissTimerId);
    promptDismissTimerId = null;
  }
}

function clearPromptNotification() {
  promptGeneration++;
  promptActive = false;
  cancelPromptDismissTimer();
  return quiet(chrome.notifications.clear(PROMPT_ID));
}

async function promptToStart(title, message, onLabel) {
  const myPromptGen = ++promptGeneration;
  promptActive = true;
  cancelPromptDismissTimer();

  // Clear any existing prompt first so Windows always re-surfaces the toast
  await quiet(chrome.notifications.clear(PROMPT_ID));
  if (myPromptGen !== promptGeneration) return;

  await quiet(chrome.notifications.create(PROMPT_ID, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icon128.png'),
    title,
    message,
    buttons: [{ title: onLabel }, { title: 'Keep off' }],
    requireInteraction: false
  }));
  if (myPromptGen !== promptGeneration) {
    // If cleared mid-create (e.g., user clicked Start), remove the just-created zombie toast
    if (!promptActive) {
      await quiet(chrome.notifications.clear(PROMPT_ID));
    }
    return;
  }

  // Auto-dismiss after 5s if ignored (also clears it from Windows Action Center)
  promptDismissTimerId = setTimeout(() => {
    promptDismissTimerId = null;
    if (myPromptGen === promptGeneration) {
      promptActive = false;
      quiet(chrome.notifications.clear(PROMPT_ID));
    }
  }, PROMPT_AUTO_DISMISS_MS);
}

// Serialize all offscreen create/close operations so a Stop during createDocument
// can never leave an orphaned offscreen page running.
function queueOffscreenOp(fn) {
  offscreenQueue = offscreenQueue.then(fn, fn);
  return offscreenQueue;
}

async function hasOffscreenDocument() {
  if (typeof chrome.runtime.getContexts === 'function') {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')]
    });
    return contexts.length > 0;
  }
  if (typeof chrome.offscreen?.hasDocument === 'function') {
    return await chrome.offscreen.hasDocument();
  }
  return false;
}

function ensureOffscreen() {
  return queueOffscreenOp(async () => {
    if (!isRunning) return;
    try {
      if (await hasOffscreenDocument()) return;
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['LOCAL_STORAGE'],
        justification: 'Maintain continuous sub-minute keep-alive ping timing while active'
      });
      if (!isRunning && (await hasOffscreenDocument())) {
        await chrome.offscreen.closeDocument();
      }
    } catch (_) {}
  });
}

function closeOffscreen() {
  return queueOffscreenOp(async () => {
    try {
      if (await hasOffscreenDocument()) {
        await chrome.offscreen.closeDocument();
      }
    } catch (_) {}
  });
}

function dismissOrphanedOffscreenPort(port) {
  try { port.postMessage({ type: 'SHUTDOWN' }); } catch (_) {}
  try { port.disconnect(); } catch (_) {}
  closeOffscreen();
}

// Reject and shut down any orphaned offscreen keep-alive port when pinger is OFF
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'offscreen-keepalive') {
    ready.then(() => {
      if (!isRunning) {
        dismissOrphanedOffscreenPort(port);
      }
    });
  }
  port.onMessage.addListener((msg) => {
    if (msg && msg.type === 'HEARTBEAT' && port.name === 'offscreen-keepalive') {
      ready.then(() => {
        if (!isRunning) {
          dismissOrphanedOffscreenPort(port);
        }
      });
    }
  });
});

// Runtime state only — never overwrites user preference keys (startupBehavior,
// pauseAfterSleep, pingInterval, target, custom URLs) during routine pings/stops.
async function persistRuntimeState(extra = {}) {
  await chrome.storage.local.set({
    isRunning,
    sentCount,
    dropCount,
    consecutiveDrops,
    sessionStartedAt,
    lastPauseReason,
    logs,
    ...extra
  });
}

async function persistSettingsState(extra = {}) {
  await chrome.storage.local.set({
    pingInterval,
    selectedTargetKey,
    enabledIsps,
    customUrl1,
    customUrl2,
    customUrl3,
    startupBehavior,
    pauseAfterSleep,
    ...extra
  });
  await quiet(chrome.storage.local.remove?.('promptOnStartup'));
}

async function persistAllState(extra = {}) {
  await chrome.storage.local.set({
    isRunning,
    pingInterval,
    selectedTargetKey,
    enabledIsps,
    customUrl1,
    customUrl2,
    customUrl3,
    startupBehavior,
    pauseAfterSleep,
    sentCount,
    dropCount,
    consecutiveDrops,
    sessionStartedAt,
    lastPauseReason,
    logs,
    ...extra
  });
  await quiet(chrome.storage.local.remove?.('promptOnStartup'));
}

function abortActivePing() {
  if (activePingController) {
    try {
      activePingController.abort();
    } catch (_) {}
    activePingController = null;
  }
}

async function pushLog(entry) {
  logs.unshift(entry);
  if (logs.length > MAX_LOGS) logs.pop();
  await persistRuntimeState();
}

async function startPingerLoop({ resetSession = false } = {}) {
  // Refuse to start if active target is an empty/invalid custom slot
  if (!getActiveUrl()) {
    await stopPingerLoop(null);
    return;
  }

  const myGen = ++pingRunGeneration;

  clearTimeout(pingTimeoutId);
  pingTimeoutId = null;
  abortActivePing();

  isRunning = true;
  lastPauseReason = null;
  consecutiveDrops = 0;
  if (resetSession || !sessionStartedAt) {
    sessionStartedAt = Date.now();
  }

  await quiet(chrome.storage.session.set({ awaitingWindowPrompt: false }));
  await markTick();
  await persistRuntimeState();
  clearPromptNotification();

  if (myGen !== pingRunGeneration || !isRunning) return;

  await ensureOffscreen();
  if (myGen !== pingRunGeneration || !isRunning) return;

  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 0.5 });
  if (myGen !== pingRunGeneration || !isRunning) return;

  updateBadge(true);

  // Kick off the ping cycle asynchronously so Stop or Target-Switch messages
  // are never blocked behind a hanging 4s network fetch in messageQueue.
  safely(async () => {
    await performPing(myGen);
    if (myGen === pingRunGeneration && isRunning) {
      scheduleNextPing(undefined, myGen);
    }
  })();
}

async function stopPingerLoop(pauseReason = null) {
  const myGen = ++pingRunGeneration;
  isRunning = false;
  sessionStartedAt = null;
  consecutiveDrops = 0;
  lastPauseReason = pauseReason;

  clearTimeout(pingTimeoutId);
  pingTimeoutId = null;
  abortActivePing();

  await quiet(chrome.alarms.clear(ALARM_NAME));
  if (myGen !== pingRunGeneration) return;

  updateBadge(false);
  await closeOffscreen();
  if (myGen !== pingRunGeneration) return;

  clearPromptNotification();
  await persistRuntimeState();
  return myGen;
}

async function pauseAfterGap(gapMs, isClockJump = false) {
  // Guard against simultaneous wake triggers (timer + alarm + post-fetch) firing twice
  if (!isRunning) return;

  const gapLabel = formatDuration(Math.abs(gapMs));
  const pauseInfo = {
    type: 'sleep',
    gapLabel,
    isClockJump: Boolean(isClockJump),
    timestamp: Date.now()
  };

  const stopGen = await stopPingerLoop(pauseInfo);
  if (isRunning || stopGen !== pingRunGeneration) return;

  const logMsg = isClockJump
    ? `Paused after ${gapLabel} backward clock change — verify network`
    : `Paused after ${gapLabel} idle — possible sleep or network change`;

  await pushLog({
    time: timeNow(),
    targetName: getActiveTargetLabel(),
    message: logMsg,
    success: false,
    kind: 'paused',
    latency: null,
    timestamp: Date.now()
  });
  if (isRunning || stopGen !== pingRunGeneration) return;

  const promptMsg = isClockJump
    ? `System clock shifted back by ${gapLabel}. Resume keeping ${getActiveTargetLabel()} active?`
    : `No activity for ${gapLabel}. You may have switched networks. Resume keeping ${getActiveTargetLabel()} active?`;

  await promptToStart('Cadence paused', promptMsg, 'Resume');
}

async function checkSleepGap() {
  if (!isRunning || !pauseAfterSleep || !lastTick) return false;
  const gap = Date.now() - lastTick;
  if (gap > staleGapMs()) {
    await pauseAfterGap(gap, false);
    return true;
  }
  if (gap < BACKWARD_CLOCK_JUMP_MS) {
    await pauseAfterGap(gap, true);
    return true;
  }
  return false;
}

function scheduleNextPing(delayMs, gen = pingRunGeneration) {
  clearTimeout(pingTimeoutId);
  if (!isRunning || gen !== pingRunGeneration) return;
  const delay = delayMs !== undefined ? Math.max(0, delayMs) : pingInterval * 1000;
  pingTimeoutId = setTimeout(safely(async () => {
    if (!isRunning || gen !== pingRunGeneration) return;
    if (await checkSleepGap()) return;
    await performPing(gen);
    if (isRunning && gen === pingRunGeneration) {
      scheduleNextPing(undefined, gen);
    }
  }), delay);
}

async function performPing(gen = pingRunGeneration) {
  if (!isRunning || gen !== pingRunGeneration) return;
  if (activePingGen === gen || activePingController) return;

  const targetUrl = getActiveUrl();
  if (!targetUrl) {
    await stopPingerLoop(null);
    return;
  }

  activePingGen = gen;
  try {
    const targetName = getActiveTargetLabel();
    const startTime = performance.now();
    const wallStart = Date.now();
    const timeStr = timeNow();
    const myEpoch = stateEpoch;

    let success = false;
    let latencyMs = null;
    let message = '';

    const controller = new AbortController();
    activePingController = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, PING_TIMEOUT_MS);

    try {
      // Note: Do NOT pass redirect: 'manual' with mode: 'no-cors' — Chromium throws
      // TypeError: Failed to fetch on every cross-origin no-cors request with manual redirects.
      await fetch(targetUrl, {
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal
      });

      latencyMs = Math.max(1, Math.round(performance.now() - startTime));
      success = true;
      message = 'Steady';
    } catch (_) {
      success = false;
      message = timedOut ? 'Timed out' : 'Connection dropped';
    } finally {
      clearTimeout(timeout);
      if (activePingController === controller) {
        activePingController = null;
      }
    }

    // Discard stale result if user stopped, paused, reset stats, or restarted mid-flight
    if (!isRunning || gen !== pingRunGeneration) return;

    // CRITICAL: Check for laptop sleep that occurred mid-flight BEFORE overwriting lastTick!
    if (await checkSleepGap()) return;

    // Catch short mid-fetch OS sleep/suspend (<60s staleGapMs) on BOTH success AND
    // timeout/rejection paths (wall-clock Date.now() stays accurate even if performance.now() pauses).
    const wallElapsedMs = Math.max(0, Date.now() - wallStart);
    const observedElapsedMs = Math.max(latencyMs || 0, wallElapsedMs);
    if (observedElapsedMs > PING_TIMEOUT_MS + 3000) {
      if (pauseAfterSleep) {
        await pauseAfterGap(observedElapsedMs, false);
        return;
      }
      if (success) return;
    }

    if (!isRunning || gen !== pingRunGeneration || myEpoch !== stateEpoch) return;

    if (success) {
      sentCount++;
      consecutiveDrops = 0;
      updateBadge(true, false, latencyMs);
    } else {
      dropCount++;
      consecutiveDrops++;
      updateBadge(true, true);
    }

    await markTick();

    // Re-check epoch/generation after await markTick() before writing log
    if (!isRunning || gen !== pingRunGeneration || myEpoch !== stateEpoch) return;

    const logEntry = {
      time: timeStr,
      targetName,
      message,
      success,
      kind: success ? 'ok' : 'drop',
      latency: latencyMs,
      timestamp: Date.now()
    };

    // pushLog calls chrome.storage.local.set(), which resets the MV3 SW idle timer natively
    await pushLog(logEntry);
  } finally {
    if (activePingGen === gen) {
      activePingGen = 0;
    }
  }
}

async function init() {
  try {
    const [saved, session] = await Promise.all([
      chrome.storage.local.get([
        'isRunning',
        'pingInterval',
        'selectedTargetKey',
        'enabledIsps',
        'customUrl1',
        'customUrl2',
        'customUrl3',
        'startupBehavior',
        'promptOnStartup',
        'pauseAfterSleep',
        'sentCount',
        'dropCount',
        'consecutiveDrops',
        'sessionStartedAt',
        'lastPauseReason',
        'logs',
        'colorPalette'
      ]),
      chrome.storage.session.get(['sessionStarted', 'lastTick', 'awaitingWindowPrompt'])
    ]);

    if (saved.pingInterval && [5, 10, 15, 30, 60].includes(Number(saved.pingInterval))) {
      pingInterval = Number(saved.pingInterval);
    }
    if (typeof saved.selectedTargetKey === 'string' && Object.hasOwn(PRESET_TARGETS, saved.selectedTargetKey)) {
      selectedTargetKey = saved.selectedTargetKey;
    }
    if (Array.isArray(saved.enabledIsps)) {
      enabledIsps = sanitizeEnabledIsps(saved.enabledIsps);
    } else {
      // Smooth upgrade migration: default to Hutch, plus keep user's currently active SL ISP if any
      const migrated = new Set(DEFAULT_ENABLED_ISPS);
      if (SL_ISP_KEYS.includes(selectedTargetKey)) migrated.add(selectedTargetKey);
      enabledIsps = SL_ISP_KEYS.filter((k) => migrated.has(k));
      await quiet(chrome.storage.local.set({ enabledIsps }));
    }
    if (SL_ISP_KEYS.includes(selectedTargetKey) && !enabledIsps.includes(selectedTargetKey)) {
      selectedTargetKey = 'google';
    }
    if (typeof saved.customUrl1 === 'string') customUrl1 = sanitizeUrl(saved.customUrl1);
    if (typeof saved.customUrl2 === 'string') customUrl2 = sanitizeUrl(saved.customUrl2);
    if (typeof saved.customUrl3 === 'string') customUrl3 = sanitizeUrl(saved.customUrl3);
    let migratedStartup = false;
    if (['auto', 'ask', 'off'].includes(saved.startupBehavior)) {
      startupBehavior = saved.startupBehavior;
    } else if (typeof saved.promptOnStartup === 'boolean') {
      startupBehavior = saved.promptOnStartup ? 'ask' : 'off';
      migratedStartup = true;
    }
    if (migratedStartup || saved.startupBehavior === undefined) {
      await quiet(chrome.storage.local.set({ startupBehavior }));
    }
    if (saved.promptOnStartup !== undefined) {
      await quiet(chrome.storage.local.remove?.('promptOnStartup'));
    }
    if (typeof saved.pauseAfterSleep === 'boolean') pauseAfterSleep = saved.pauseAfterSleep;
    if (typeof saved.sentCount === 'number' && saved.sentCount >= 0) sentCount = saved.sentCount;
    if (typeof saved.dropCount === 'number' && saved.dropCount >= 0) dropCount = saved.dropCount;
    if (typeof saved.consecutiveDrops === 'number' && saved.consecutiveDrops >= 0) {
      consecutiveDrops = saved.consecutiveDrops;
    }
    if (saved.sessionStartedAt) sessionStartedAt = saved.sessionStartedAt;
    if (saved.lastPauseReason) lastPauseReason = saved.lastPauseReason;
    if (Array.isArray(saved.logs)) logs = saved.logs;
    if (typeof saved.colorPalette === 'string' && Object.hasOwn(PALETTE_BADGE_COLORS, saved.colorPalette)) {
      colorPalette = saved.colorPalette;
    }
    lastTick = session.lastTick || 0;

    if (!session.sessionStarted) {
      // Fresh browser session or extension reload
      await chrome.storage.session.set({ sessionStarted: true, awaitingWindowPrompt: false });
      const wasRunningBefore = saved.isRunning === true;

      if (startupBehavior === 'auto' && getActiveUrl()) {
        await startPingerLoop({ resetSession: true });
      } else {
        await stopPingerLoop({
          type: 'startup',
          timestamp: Date.now()
        });

        if (startupBehavior === 'ask') {
          await promptToStart(
            'Cadence is ready',
            wasRunningBefore
              ? `New browser session. Start keeping ${getActiveTargetLabel()} active again?`
              : `New browser session. Keep ${getActiveTargetLabel()} active?`,
            'Turn on'
          );
        }
      }
    } else {
      // Mid-session service worker wakeup
      isRunning = saved.isRunning === true;
      if (isRunning) {
        if (!getActiveUrl()) {
          await stopPingerLoop(null);
          return;
        }
        if (await checkSleepGap()) return;
        const myGen = ++pingRunGeneration;
        await ensureOffscreen();
        if (myGen !== pingRunGeneration || !isRunning) return;
        if (!(await chrome.alarms.get(ALARM_NAME))) {
          await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 0.5 });
        }
        const latest = logs[0];
        if (latest && latest.kind === 'ok' && latest.latency && latest.timestamp >= (sessionStartedAt || 0)) {
          updateBadge(true, false, latest.latency);
        } else {
          updateBadge(true);
        }
        // Preserve exact cadence by scheduling only the remaining time since lastTick
        const elapsed = lastTick ? Math.max(0, Date.now() - lastTick) : 0;
        const remaining = Math.max(0, pingInterval * 1000 - elapsed);
        scheduleNextPing(remaining, myGen);
      } else {
        updateBadge(false);
        await closeOffscreen();
      }
    }
  } catch (err) {
    console.error('Cadence init failed:', err);
  }
}

const ready = init();

// Harmonize toolbar badge color and user prefs live whenever popup writes directly to storage
chrome.storage.onChanged?.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.colorPalette) {
    const next = changes.colorPalette.newValue;
    if (typeof next === 'string' && Object.hasOwn(PALETTE_BADGE_COLORS, next)) {
      colorPalette = next;
      if (isRunning && consecutiveDrops === 0) {
        updateBadge(true, false, lastBadgeLatency);
      }
    }
  }
  if (changes.startupBehavior) {
    const nextMode = changes.startupBehavior.newValue;
    if (['auto', 'ask', 'off'].includes(nextMode)) {
      startupBehavior = nextMode;
    }
  }
  if (changes.pauseAfterSleep && typeof changes.pauseAfterSleep.newValue === 'boolean') {
    pauseAfterSleep = changes.pauseAfterSleep.newValue;
  }
  if (changes.pingInterval) {
    const parsedInt = Number(changes.pingInterval.newValue);
    if ([5, 10, 15, 30, 60].includes(parsedInt)) {
      pingInterval = parsedInt;
    }
  }
  if (changes.customUrl1 && typeof changes.customUrl1.newValue === 'string') {
    customUrl1 = sanitizeUrl(changes.customUrl1.newValue);
  }
  if (changes.customUrl2 && typeof changes.customUrl2.newValue === 'string') {
    customUrl2 = sanitizeUrl(changes.customUrl2.newValue);
  }
  if (changes.customUrl3 && typeof changes.customUrl3.newValue === 'string') {
    customUrl3 = sanitizeUrl(changes.customUrl3.newValue);
  }
  if (changes.enabledIsps && Array.isArray(changes.enabledIsps.newValue)) {
    enabledIsps = sanitizeEnabledIsps(changes.enabledIsps.newValue);
  }
  if (changes.selectedTargetKey) {
    const nextKey = changes.selectedTargetKey.newValue;
    if (typeof nextKey === 'string' && Object.hasOwn(PRESET_TARGETS, nextKey)) {
      selectedTargetKey = nextKey;
    }
  }
});

chrome.runtime.onStartup.addListener(safely(async () => { await ready; }));
chrome.runtime.onInstalled.addListener(safely(async () => { await ready; }));

function serializeOp(fn) {
  const next = messageQueue.then(fn, fn);
  messageQueue = next.catch(() => {});
  return next;
}

// Guardrail for Brave "Continue running background apps when Brave is closed":
// Pause cleanly when the last browser window closes, and prompt when a window reopens.
chrome.windows?.onRemoved.addListener(safely(() => serializeOp(async () => {
  await ready;
  const wins = await chrome.windows.getAll();
  if (wins.length === 0) {
    const wasRunning = isRunning;
    if (wasRunning) {
      await stopPingerLoop({ type: 'startup', timestamp: Date.now() });
    }
    await quiet(chrome.storage.session.set({ awaitingWindowPrompt: wasRunning || startupBehavior !== 'off' }));
  }
})));

chrome.windows?.onCreated.addListener(safely(() => serializeOp(async () => {
  await ready;
  const session = await chrome.storage.session.get(['awaitingWindowPrompt']);
  if (!session.awaitingWindowPrompt) return;
  await quiet(chrome.storage.session.set({ awaitingWindowPrompt: false }));
  if (!isRunning) {
    if (startupBehavior === 'auto' && getActiveUrl()) {
      await startPingerLoop({ resetSession: true });
    } else if (startupBehavior === 'ask') {
      await promptToStart(
        'Cadence is ready',
        `New browser window. Keep ${getActiveTargetLabel()} active?`,
        'Turn on'
      );
    }
  }
})));

chrome.alarms.onAlarm.addListener(safely(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  await ready;
  if (!isRunning) {
    // Clear stray alarm & offscreen only — NEVER call stopPingerLoop() here,
    // or we would immediately delete the Resume / Turn on notification init() just created.
    await quiet(chrome.alarms.clear(ALARM_NAME));
    await closeOffscreen();
    return;
  }
  if (await checkSleepGap()) return;

  const myGen = pingRunGeneration;
  await ensureOffscreen();
  if (!isRunning || myGen !== pingRunGeneration) return;

  const now = Date.now();
  // Fire if due (with 2s tolerance so 30s/60s cadences never skip a cycle when offscreen dies),
  // canceling any overlapping timer and skipping if a ping for this generation is already in flight.
  if (activePingGen === myGen) return;
  if (!lastTick || (now - lastTick) >= (pingInterval * 1000) - 2000) {
    clearTimeout(pingTimeoutId);
    pingTimeoutId = null;
    await performPing(myGen);
    if (isRunning && myGen === pingRunGeneration) {
      scheduleNextPing(undefined, myGen);
    }
  }
}));

chrome.notifications.onButtonClicked.addListener(safely((notificationId, buttonIndex) => {
  if (notificationId !== PROMPT_ID) return;
  return serializeOp(async () => {
    await ready;
    clearPromptNotification();
    if (buttonIndex === 0) {
      await startPingerLoop({ resetSession: true });
    }
  });
}));

chrome.notifications.onClicked.addListener(safely(async (notificationId) => {
  if (notificationId === PROMPT_ID) {
    clearPromptNotification();
  }
}));

async function processMessage(msg) {
  await ready;

  switch (msg.type) {
    case 'TOGGLE_PINGER':
      if (msg.value) {
        await startPingerLoop({ resetSession: true });
      } else {
        await stopPingerLoop(null);
      }
      return { status: 'ok', isRunning, sessionStartedAt };

    case 'UPDATE_SETTINGS': {
      let targetChanged = Boolean(msg.targetChanged) || Boolean(msg.selectedTargetKey && msg.selectedTargetKey !== selectedTargetKey);
      const intervalChanged = Boolean(msg.intervalChanged) || Boolean(msg.pingInterval && Number(msg.pingInterval) !== pingInterval);

      if (Array.isArray(msg.enabledIsps)) {
        enabledIsps = sanitizeEnabledIsps(msg.enabledIsps);
      }
      if (msg.customUrl1 !== undefined) customUrl1 = sanitizeUrl(msg.customUrl1);
      if (msg.customUrl2 !== undefined) customUrl2 = sanitizeUrl(msg.customUrl2);
      if (msg.customUrl3 !== undefined) customUrl3 = sanitizeUrl(msg.customUrl3);
      if (typeof msg.selectedTargetKey === 'string' && Object.hasOwn(PRESET_TARGETS, msg.selectedTargetKey)) {
        selectedTargetKey = msg.selectedTargetKey;
      }
      // If the active ISP was toggled off or active custom target was removed, fall back cleanly to Google
      if (SL_ISP_KEYS.includes(selectedTargetKey) && !enabledIsps.includes(selectedTargetKey)) {
        selectedTargetKey = 'google';
        targetChanged = true;
      }
      if (selectedTargetKey.startsWith('custom') && !getActiveUrl()) {
        selectedTargetKey = 'google';
        targetChanged = true;
      }
      if (msg.pingInterval) {
        const parsedInterval = Number(msg.pingInterval);
        if ([5, 10, 15, 30, 60].includes(parsedInterval)) {
          pingInterval = parsedInterval;
        }
      }
      if (['auto', 'ask', 'off'].includes(msg.startupBehavior)) {
        startupBehavior = msg.startupBehavior;
      } else if (typeof msg.promptOnStartup === 'boolean') {
        startupBehavior = msg.promptOnStartup ? 'ask' : 'off';
      }
      if (typeof msg.pauseAfterSleep === 'boolean') pauseAfterSleep = msg.pauseAfterSleep;

      await persistSettingsState();

      if (isRunning && (targetChanged || intervalChanged || msg.forceRestart)) {
        await startPingerLoop({ resetSession: targetChanged || Boolean(msg.forceRestart) });
      }
      return { status: 'ok', customUrl1, customUrl2, customUrl3, selectedTargetKey, enabledIsps, startupBehavior, pauseAfterSleep };
    }

    case 'CLEAR_LOGS':
      stateEpoch++;
      logs = [];
      await persistRuntimeState();
      return { status: 'ok' };

    case 'CLEAR_CUSTOM_URLS': {
      const wasOnCustom = Boolean(msg.wasOnCustom) || selectedTargetKey.startsWith('custom');
      customUrl1 = '';
      customUrl2 = '';
      customUrl3 = '';
      if (wasOnCustom) {
        selectedTargetKey = 'google';
      }
      await persistSettingsState();
      if (isRunning && wasOnCustom) {
        await startPingerLoop({ resetSession: true });
      }
      return { status: 'ok' };
    }

    case 'RESET_STATS':
      stateEpoch++;
      sentCount = 0;
      dropCount = 0;
      consecutiveDrops = 0;
      logs = [];
      lastPauseReason = null;
      if (!isRunning) {
        updateBadge(false);
      }
      await persistRuntimeState();
      return { status: 'ok' };

    case 'FULL_RESET':
      stateEpoch++;
      await stopPingerLoop(null);
      sentCount = 0;
      dropCount = 0;
      consecutiveDrops = 0;
      logs = [];
      customUrl1 = '';
      customUrl2 = '';
      customUrl3 = '';
      selectedTargetKey = 'google';
      enabledIsps = [...DEFAULT_ENABLED_ISPS];
      pingInterval = 15;
      startupBehavior = 'ask';
      pauseAfterSleep = true;
      lastPauseReason = null;
      await persistAllState();
      return { status: 'ok' };

    default:
      return { status: 'ignored' };
  }
}

// Serialize all state-mutating messages to prevent interleaved races
function handleMessage(msg) {
  return serializeOp(() => processMessage(msg));
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) {
    sendResponse({ status: 'ignored' });
    return false;
  }
  handleMessage(msg)
    .then((result) => {
      sendResponse(result || { status: 'ignored' });
    })
    .catch((err) => {
      console.error('Cadence:', err);
      sendResponse({ status: 'error' });
    });
  return true;
});
