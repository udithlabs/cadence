# Cadence Architecture

Technical architecture of **Cadence** (`v1.0.2`), a zero-permission Manifest V3 browser extension built for Sri Lankan networks to keep mobile and broadband links awake, detect idle/sleep transitions safely, and visualize live latency with 100% offline assets.

---

## 1. Design Principles

- **Privacy enforced at the manifest boundary:** Zero `host_permissions`, zero optional host permissions, no remote update channel, and a strict `'self'` Content Security Policy. The browser itself prevents Cadence from inspecting tabs, cookies, or page content.
- **Zero-trust lifecycle guardrails:** Fresh browser sessions, closed window states (Brave tray background mode), laptop sleep, mid-flight OS suspends, and backward UTC clock shifts (e.g., NTP adjustments) are treated as potential network changes.
- **Deterministic async state:** Every state mutation, offscreen document lifecycle transition, and network probe is guarded by serialization queues and monotonic generation/epoch counters.
- **Zero idle GPU overhead:** All UI assets are self-hosted and rendered with zero continuous animations (`0` idle FPS), ensuring opening the popup never interferes with hardware-decoded video playback.

---

## 2. Repository Structure

```text
Cadence/
├── manifest.json          # MV3 manifest, minimal permissions, strict CSP
├── background.js          # Service worker: ping loop, guardrails, state & message bus
├── offscreen.html         # Minimal host page for the ephemeral keep-alive worker
├── offscreen.js           # Read-only keep-alive port heartbeat (zero disk writes)
├── popup.html             # Semantic markup: Monitor, History, Settings modal sheet
├── popup.js               # Popup controller, storage sync, HiDPI canvas chart, a11y
├── style.css              # Multi-world token system (4 palettes × Light/Dark, 3 fonts)
├── grain.png              # Pre-baked 12 KB static film grain texture (Under Glow world)
├── icon{16,48,128}.png    # Extension toolbar and notification icons
├── fonts/                 # 12 self-hosted SIL OFL .woff2 variable/static typefaces
├── assets/
│   └── preview.png        # README UI showcase image
├── ARCHITECTURE.md        # This document
├── README.md              # User overview, capabilities, and installation guide
└── LICENSE                # MIT License
```

---

## 3. Runtime Topology

Cadence separates responsibilities across three isolated Manifest V3 contexts, using `chrome.storage.local` as the single source of truth for UI state and `chrome.storage.session` for volatile per-browser-session guards.

```mermaid
flowchart LR
    subgraph UI["Popup Context (popup.html + popup.js)"]
        Controls["Controls, Sparkline & Canvas Chart"]
        Settings["Settings Sheet (Worlds, Fonts, Guardrails, Custom Targets)"]
    end

    subgraph SW["Service Worker (background.js)"]
        Queue["serializeOp() Message & Event Queue"]
        Engine["Ping Scheduler + performPing()"]
        Guards["Startup, Window-Close & Sleep/Clock Guardrails"]
        Badge["Palette-Synced Toolbar Badge"]
    end

    subgraph Off["Ephemeral Offscreen (offscreen.html + offscreen.js)"]
        KeepAlive["20s Port HEARTBEAT + Read-Only Storage Touch"]
    end

    subgraph Browser["Chrome / Brave APIs"]
        Local[("chrome.storage.local<br/>(Prefs, Counters, 60 Logs)")]
        Session[("chrome.storage.session<br/>(sessionStarted, lastTick,<br/>awaitingWindowPrompt)")]
        Alarm["chrome.alarms<br/>(cadenceHeartbeat · 30s)"]
        Notif["chrome.notifications<br/>(Ask / Sleep Prompts)"]
        Win["chrome.windows<br/>(Tray Close/Reopen)"]
    end

    Net(("Active Target Endpoint<br/>HEAD · no-cors · omit credentials"))

    Controls -- "sendMessage() intents" --> Queue
    Settings -- "sendMessage() / theme prefs" --> Queue
    Local -. "chrome.storage.onChanged" .-> Controls
    UI -. "popup-keepalive port (wake on open)" .-> SW

    Queue --> Engine
    Guards --> Engine
    Engine -- "persistRuntimeState()" --> Local
    Guards <--> Session
    Engine --> Badge
    Engine -- "HEAD probe (4s AbortController)" --> Net

    SW <-- "offscreen-keepalive port<br/>(HEARTBEAT / SHUTDOWN)" --> KeepAlive
    Alarm -- "Watchdog wake" --> Guards
    Win --> Guards
    Guards --> Notif
    Notif -- "Turn on / Resume" --> Queue
```

---

## 4. Background Engine (`background.js`)

### 4.1 Dual-Layer Keep-Alive Timing

Manifest V3 suspends idle service workers after ~30 seconds, which destroys pending `setTimeout` timers. Cadence pairs two complementary mechanisms so sub-minute cadences (`5s`, `10s`, `15s`, `30s`, `60s`) stay accurate without wasting resources when paused:

1. **Primary layer — Ephemeral offscreen heartbeat:** While `isRunning === true`, `ensureOffscreen()` creates `offscreen.html`, which opens a long-lived port named `offscreen-keepalive` and sends `{ type: 'HEARTBEAT' }` every `20s`. When stopped or paused, `closeOffscreen()` tears the document down immediately.
2. **Watchdog fallback — `chrome.alarms`:** `startPingerLoop()` registers `cadenceHeartbeat` with `periodInMinutes: 0.5` (30s). If Chromium evicts the offscreen renderer under memory pressure, the alarm wakes the worker:
   - `init()` preserves exact cadence by scheduling only the remaining delay: `Math.max(0, pingInterval * 1000 - (Date.now() - lastTick))`.
   - `onAlarm` fires a check when `(now - lastTick) >= (pingInterval * 1000) - 2000`, preventing 30s and 60s cadences from ever halving to 60s/120s.

### 4.2 Network Probe (`performPing`)

Each check executes a single minimal request:

- **Method & flags:** `method: 'HEAD'`, `mode: 'no-cors'`, `cache: 'no-store'`, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`.
- **Timeout:** Enforced by an `AbortController` timer (`PING_TIMEOUT_MS = 4000`). Only one active controller is allowed at a time.
- **No silent fallback:** `getActiveUrl()` returns `''` for an empty or invalid custom slot (`custom1`–`custom3`), causing `startPingerLoop()` and `performPing()` to stop cleanly rather than silently pinging Google.
- **Why `redirect: 'manual'` is omitted:** In Chromium, pairing `redirect: 'manual'` with cross-origin `mode: 'no-cors'` throws `TypeError: Failed to fetch` on every request; standard opaque `no-cors` handling is required for zero-permission cross-origin reachability probes.
- **SW idle reset:** `pushLog()` writes via `chrome.storage.local.set()`, which resets the MV3 service worker idle timer natively without dummy asset fetches.

### 4.3 Concurrency & Race-Condition Guards

Four mechanisms eliminate interleaved async races across rapid clicks, mid-flight fetches, and worker restarts:

| Guard | Location | Purpose |
| :--- | :--- | :--- |
| `serializeOp()` (`messageQueue`) | `background.js` | Serializes all `chrome.runtime.onMessage` commands, `chrome.windows` events, and notification button actions in FIFO order. |
| `queueOffscreenOp()` (`offscreenQueue`) | `background.js` | Serializes `ensureOffscreen()` and `closeOffscreen()` so a Stop arriving mid-`createDocument()` cannot leave an orphaned offscreen page running. |
| `pingRunGeneration` | `background.js` | Monotonic counter incremented on every start, stop, or mid-session wake. Checked after every `await` in `startPingerLoop()`, `stopPingerLoop()`, `performPing()`, `scheduleNextPing()`, `init()`, and `onAlarm` so a stale Stop/fetch never clobbers a newer session's badge, timers, or offscreen document. |
| `stateEpoch` | `background.js` | Incremented on `CLEAR_LOGS`, `RESET_STATS`, and `FULL_RESET`. Checked before writing counters and logs in `performPing()` so an in-flight probe settling right after a clear/reset cannot resurrect old stats or entries. |

`startPingerLoop()` launches the initial `performPing()` asynchronously outside `messageQueue` so a Stop or Target-Switch message is never blocked behind a hanging 4-second network timeout.

---

## 5. Lifecycle Guardrails

```mermaid
stateDiagram-v2
    [*] --> Init: SW starts / wakes

    Init --> Running: Fresh session & startupBehavior == 'auto'
    Init --> StartupPaused: Fresh session & startupBehavior in ('ask', 'off')
    Init --> Running: Mid-session wake & isRunning == true & gap OK
    Init --> SleepPaused: Mid-session wake & gap too large or clock moved back 5s+
    Init --> Idle: Mid-session wake & isRunning == false

    StartupPaused --> Running: User clicks Start or Notification 'Turn on'
    Idle --> Running: User clicks Start

    Running --> SleepPaused: Sleep gap / backward clock jump / short mid-fetch suspend
    Running --> StartupPaused: Last browser window closed (Brave tray mode)
    Running --> Idle: User clicks Pause / Full Reset

    SleepPaused --> Running: User clicks Resume (popup or notification)
    SleepPaused --> Idle: User resets stats / full reset
```

### 5.1 Fresh Session Startup (`startupBehavior`)

On a fresh browser launch or extension reload, `chrome.storage.session` is empty (`!session.sessionStarted`):
- **`ask` *(default)*:** Stops the loop cleanly, records `lastPauseReason.type = 'startup'`, and displays a desktop notification (`Turn on` / `Keep off`) that auto-dismisses after `5s` (`PROMPT_AUTO_DISMISS_MS`) if ignored.
- **`auto`:** Automatically starts keeping the active target warm (if `getActiveUrl()` is valid).
- **`off`:** Stays silently paused without prompting.

Legacy `promptOnStartup` booleans are migrated gracefully to `'ask'` or `'off'` on read and removed from storage. User preferences (`startupBehavior`, `pauseAfterSleep`, `pingInterval`, target, custom URLs) are written directly to `chrome.storage.local` from `popup.js` and never overwritten by routine background runtime ticks (`persistRuntimeState()`).

### 5.2 Brave Background-Tray Window Guardrail

When Brave's *"Continue running background apps when Brave is closed"* setting is enabled, closing all windows does not terminate the browser process or clear `chrome.storage.session`. Cadence handles this with two serialized window listeners:
- `chrome.windows.onRemoved`: When `windows.getAll().length === 0`, pauses the loop if running and sets `awaitingWindowPrompt` in session storage.
- `chrome.windows.onCreated`: When a new browser window opens while `awaitingWindowPrompt` is set, clears the flag and applies `startupBehavior` (`auto` starts; `ask` notifies).

### 5.3 Laptop Sleep, Mid-Flight Suspend & Clock-Jump Guardrail

When `pauseAfterSleep` is enabled, `checkSleepGap()` evaluates `gap = Date.now() - lastTick` against two thresholds:
- **Forward idle/sleep threshold:** `staleGapMs() = min(max(pingInterval * 2 + 15, 60), 135) * 1000` (`60s` for 5–15s intervals, `75s` for 30s, `135s` for 60s).
- **Backward clock shift:** `BACKWARD_CLOCK_JUMP_MS = -5000` catches backward UTC clock jumps (e.g., NTP adjustments; DST does not shift UTC `Date.now()`) that would otherwise yield a negative `gap` and silently bypass sleep detection.

Guard checks execute at **four** points:
1. Mid-session worker wakeup (`init()`).
2. Watchdog alarm tick (`chrome.alarms.onAlarm`).
3. Scheduled timer fire (`scheduleNextPing()`).
4. **Immediately after `fetch()` settles inside `performPing()` — before updating counters or overwriting `lastTick`.** Additionally, if a `4000ms`-capped probe reports `latencyMs > PING_TIMEOUT_MS + 3000` (`> 7000ms`), Cadence detects a short mid-fetch OS suspend (`< 60s`) and pauses safely instead of logging bogus latency.

On a sleep pause, Cadence closes the offscreen document, appends a `kind: 'paused'` log entry, sets an amber **`II`** badge (`#8F5412`) so the pause stays visible even if Windows Focus Assist suppresses notifications, and raises a `Resume` / `Keep off` prompt. When `onAlarm` fires while `!isRunning`, it clears stray alarms and closes the offscreen document **without** calling `stopPingerLoop()`, preserving any active prompt notification.

---

## 6. Ephemeral Offscreen Worker (`offscreen.js`)

- Created with `reasons: ['LOCAL_STORAGE']` only while pinging is active.
- Performs a **read-only** `void localStorage.length` touch on startup and every `20s` — writing zero keys to disk.
- Maintains a `chrome.runtime.connect({ name: 'offscreen-keepalive' })` port with a `1000ms` reconnect backoff if the service worker restarts mid-session.
- Honors `{ type: 'SHUTDOWN' }` from `background.js`: if an orphaned offscreen document connects or heartbeats while `!isRunning`, `background.js` sends `SHUTDOWN`, disconnects the port, and calls `closeOffscreen()`, preventing infinite wake loops.

---

## 7. State & Storage Schema

### `chrome.storage.local` (Persistent)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `isRunning` | `boolean` | `false` | Active keep-alive loop state. |
| `pingInterval` | `number` | `15` | Cadence in seconds (`5`, `10`, `15`, `30`, `60`). |
| `selectedTargetKey` | `string` | `'google'` | Preset key (`airtel`, `dialog`, `hutch`, `mobitel`, `slt`, `google`, `cloudflare`, `quad9`) or custom slot (`custom1`–`custom3`). |
| `enabledIsps` | `Array<string>` | `['hutch']` | Enabled Sri Lankan ISP presets shown in the Target dropdown (individually toggleable in Settings). |
| `customUrl1`..`3` | `string` | `''` | Sanitized custom `http://` or `https://` target URLs. |
| `startupBehavior` | `string` | `'ask'` | Fresh-session mode: `'auto'`, `'ask'`, or `'off'`. |
| `pauseAfterSleep` | `boolean` | `true` | Enable sleep, short-suspend, and clock-jump guardrail. |
| `sentCount` | `number` | `0` | Total successful probes. |
| `dropCount` | `number` | `0` | Total timed-out or failed probes. |
| `consecutiveDrops` | `number` | `0` | Current unbroken streak of dropped probes (drives `ERR` badge and drop banner). |
| `sessionStartedAt` | `number \| null` | `null` | Epoch ms timestamp when current active session began. |
| `lastPauseReason` | `object \| null` | `null` | `{ type: 'sleep' \| 'startup', gapLabel?, isClockJump?, timestamp }`. |
| `logs` | `Array<LogEntry>` | `[]` | Most-recent-first ring buffer capped at `MAX_LOGS = 60` entries (`{ time, targetName, message, success, kind, latency, timestamp }`). |
| `themePreference` | `string` | `'auto'` | UI theme mode: `'auto'`, `'light'`, or `'dark'`. |
| `colorPalette` | `string` | `'lapis'` | Active world: `'lapis'`, `'underglow'`, `'pine'`, or `'spruce'`. Synced to toolbar badge color. |
| `fontStyle` | `string` | `'editorial'` | Typography pairing: `'editorial'`, `'literary'`, or `'modern'`. |

### `chrome.storage.session` (Volatile per Browser Session)

| Key | Type | Purpose |
| :--- | :--- | :--- |
| `sessionStarted` | `boolean` | Distinguishes a fresh browser launch from a mid-session SW wakeup. |
| `lastTick` | `number` | Epoch ms timestamp of the last start or settled ping, used for sleep-gap and remaining-delay math. |
| `awaitingWindowPrompt` | `boolean` | Tracks when all browser windows closed while Brave remained alive in the system tray. |

---

## 8. Message & Port Protocol

All popup-to-background messages are routed through `sendMsg()` in `popup.js` (which handles `chrome.runtime.lastError` by resynchronizing UI state via `syncStateFromStorage()`) and always receive a structured response from `background.js`.

| Channel | Type / Name | Direction | Behavior |
| :--- | :--- | :--- | :--- |
| `onMessage` | `TOGGLE_PINGER` | Popup → SW | Starts (`resetSession: true`) or stops (`pauseReason: null`) the loop. |
| `onMessage` | `UPDATE_SETTINGS` | Popup → SW | Updates target, interval, custom URLs, `startupBehavior`, `pauseAfterSleep`; restarts loop if running and target/interval changed. |
| `onMessage` | `CLEAR_LOGS` | Popup → SW | Increments `stateEpoch` and empties `logs[]`. |
| `onMessage` | `CLEAR_CUSTOM_URLS` | Popup → SW | Clears `customUrl1`..`3`; falls back to `'google'` (and restarts if running) when a custom slot was active. |
| `onMessage` | `RESET_STATS` | Popup → SW | Increments `stateEpoch`, resets counters, `logs[]`, and `lastPauseReason`. |
| `onMessage` | `FULL_RESET` | Popup → SW | Increments `stateEpoch`, stops loop, resets all network/guardrail state to defaults (preserving UI theme, world palette, and typography). |
| `onConnect` | `offscreen-keepalive` | Offscreen ↔ SW | Carries `HEARTBEAT` (Offscreen → SW) and `SHUTDOWN` (SW → Offscreen). |
| `onConnect` | `popup-keepalive` | Popup → SW | Wakes the service worker as soon as the popup opens. It carries no messages, so on Chrome 114+ it does not keep the worker alive by itself; the offscreen `HEARTBEAT` messages do that while active. |

---

## 9. Popup UI & Rendering Architecture (`popup.html`, `popup.js`, `style.css`)

### 9.1 Multi-World Design System & Hydration

- **Attribute-driven theming:** Visual styling is controlled declaratively on `<html>` via `data-theme` (`light` / `dark`), `data-palette` (`lapis`, `underglow`, `pine`, `spruce`), and `data-font` (`editorial`, `literary`, `modern`), backed by CSS custom properties in `style.css`.
- **Palette-synced toolbar badge:** `background.js` subscribes to `chrome.storage.onChanged` for `colorPalette` and updates the live extension toolbar badge background color (`PALETTE_BADGE_COLORS`) immediately without restarting the ping loop.
- **Flash-free startup:** `popup.js` applies the OS theme (`prefers-color-scheme`) and defaults synchronously on load while `:root.is-hydrating` suppresses CSS transitions until `syncStateFromStorage()` completes and removes `is-hydrating` on the next animation frame.

### 9.2 Zero-Idle-FPS Performance Architecture

- **No continuous compositor loops:** Zero infinite CSS animations, zero `backdrop-filter`, zero `mix-blend-mode`, and zero live SVG `<feTurbulence>` shaders (Under Glow uses a static pre-baked `12 KB` `grain.png` texture).
- **One-shot WAAPI echo:** When a fresh successful ping arrives (`latest.kind === 'ok'`), `triggerPingEcho()` runs a single `560ms` compositor-only (`transform`, `opacity`) Web Animations API pulse (skipped under `prefers-reduced-motion: reduce`).
- **Adaptive uptime timer:** `startUptimeTimer()` ticks every `1s` during the first minute and slows to every `15s` thereafter (since displayed uptime switches to whole minutes), avoiding unnecessary DOM writes.
- **Paint isolation:** The hero `.horizon-card` uses `contain: layout paint` and the ticking `.status-subline` uses `contain: layout style`, so live updates never trigger full-popup reflows. `.shell { overflow: hidden }` keeps the off-canvas Settings sheet from introducing horizontal scroll.

### 9.3 Visualizations & Telemetry

- **Monitor 14-slot sparkline (`renderMonitorSparkline`):** Renders the last 14 non-pause pings with pointer hover inspection that temporarily shows `HH:MM:SS · XX ms` (or `Missed`) in the horizon header pill and clears safely on pointer leave/cancel or log clear.
- **History HiDPI canvas (`drawLatencyChart`):**
  - Renders up to `28` recent pings scaled by `min(devicePixelRatio, 2)`.
  - Splits smooth cubic bezier curves and gradient area fills into contiguous segments across dropped checks—missed pings render as crimson diamonds on the baseline rather than plunging the curve to `0 ms`.
  - Draws a dashed session-average reference line and right-aligned formatted ticks (`ms` or `s`).
  - Pins pointer and keyboard (`ArrowLeft` / `ArrowRight` / `Esc`) inspection by stable `hoveredTimestamp` so live pings scrolling the 28-sample window never jump the reticle onto a different reading.
- **Statistics:** Stability percentage uses `Math.floor((sent / total) * 100)` so `199/200` accurately displays `99%` instead of rounding to `100%`. Counters (`Steady`, `Drops`) accumulate locally across sessions until cleared. Rough data overhead is estimated at `~0.5 KB` per check (excluding TLS handshakes and any redirects on custom targets).

### 9.4 Accessibility & Input Safeguards

- **Modal focus isolation:** Opening the Settings sheet sets `.inert = true` on `.topbar`, `.view-switcher`, and `.viewport` and moves focus with `preventScroll: true`.
- **Screen-reader hygiene:** `aria-live="polite"` is scoped strictly to `#status-headline` (which only updates on state text changes), never wrapping the ticking uptime subline.
- **Debounced keyboard target selection:** Arrow-key navigation on `#network-select` sets a `500ms` commit debounce (flushed on `Enter`, `blur`, or `pagehide`) so traversing presets with arrow keys never fires stray pings to intermediate networks.
- **Two-step factory reset:** `#btn-full-reset` requires a deliberate second click after a `400ms` arming guard (ignoring accidental double-clicks via `e.detail > 1`) within a `3.5s` window.
- **Keyboard shortcuts:** `Space` toggles keep-alive, `1` / `2` switches between Monitor and History, `,` opens Settings, and `Esc` closes Settings or clears chart reticle selection (`e.preventDefault()` + `e.stopPropagation()` so Brave does not dismiss the popup).

---

## 10. Security & Privacy Boundaries

| Boundary | Enforcement |
| :--- | :--- |
| **Permissions** | Only `storage`, `alarms`, `offscreen`, and `notifications`. Zero `host_permissions` or tab/history/cookie permissions. |
| **Content Security Policy** | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self' https: http:; object-src 'none'; base-uri 'none';` |
| **Self-hosted assets** | All 12 `.woff2` fonts (`fonts/`), icons, and `grain.png` are bundled locally. Zero CDN calls, zero inline script handlers, zero remote images. |
| **URL sanitization** | Both `sanitizeUrl()` (`background.js`) and `validateUrl()` (`popup.js`) enforce `http:`/`https:` schemes only, reject explicit non-HTTP schemes (`javascript:`, `file:`, `chrome:`, etc.), reject embedded `username:password@` credentials, reject malformed dot/empty hostnames, and disambiguate same-host custom URLs by path in labels. |
| **Outbound traffic hygiene** | Only initiates requests to the single active target selected by the user (`credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, `cache: 'no-store'`). Built-in presets avoid redirects where possible (including Cloudflare's direct `204` probe); custom URLs follow HTTP redirects because Chromium rejects `redirect: 'manual'` with cross-origin `no-cors`. |
| **DOM safety** | All dynamic log text, target labels, custom URLs, and SVG nodes are inserted via `textContent` and `createElement` / `createElementNS` — never interpolating untrusted strings into `innerHTML`. |
