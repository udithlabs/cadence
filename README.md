# Cadence

**An ultra-private, zero-permission browser extension built specifically for Sri Lankan networks** to keep mobile/broadband connections awake, prevent carrier idle drops, and monitor live latency—with zero ads, zero tracking, zero site permissions, and 100% offline assets.

![Cadence UI Preview](assets/preview.png)

> **Built for Sri Lanka:** Starts clean with **Hutch** enabled by default alongside neutral global endpoints (**Google**, **Cloudflare**, **Quad9**). Additional Sri Lankan ISPs (**Airtel**, **Dialog**, **Mobitel**, **SLT Broadband**) can be toggled on or off individually in **Settings → Sri Lankan networks**, plus up to 3 custom HTTPS targets.

---

## How It Works

Some mobile carriers (especially Hutch in Sri Lanka), pocket routers, and phone hotspots aggressively save radio power and shared capacity by putting idle connections to sleep—dropping 4G/5G radios into idle mode (`RRC_IDLE`) or letting mobile links stall until a fresh local request wakes the session back up.

**Cadence** helps counter that by sending a tiny, cookie-free `HEAD` keep-alive request (headers only, no page downloads) to your chosen endpoint on a steady interval (`5s`–`1m`) while measuring round-trip reachability latency. Because carrier LTE/5G radio idle timers are often around ~10 seconds, **`5s` or `10s`** is recommended when actively keeping a mobile radio awake, while `15s`–`1m` is lighter for general monitoring.

### What Cadence Does
- **Helps keep idle mobile links responsive:** Periodic probes help wake or keep active radio/hotspot links warm on aggressive Sri Lankan mobile networks (particularly Hutch).
- **Reduces wake-up stalls & micro-freezes:** Helps smooth out idle hiccups during browsing, streams, or downloads.
- **Monitors live reachability & drops:** Tracks response time (`ms`), recent chart average (last 28 checks), fastest/average/peak across logged checks (up to 60), stability percentage, and missed checks in a sparkline and interactive chart.
- **Guardrails across sleep & restarts:** Pauses on fresh launches (configurable `Ask` / `Auto` / `Off`), when all browser windows close in tray mode, on laptop sleep gaps (`60s`–`135s` depending on interval), mid-flight OS suspends, and backward system clock jumps (e.g., NTP adjustments).

### What Cadence Doesn’t Do
- **Doesn’t increase your ISP speed cap:** It won’t turn a slower plan into a faster one, bypass FUP/throttling, or add extra Mbps of bandwidth.
- **Doesn’t verify HTTP 200 status or internet balance:** Because Cadence requests zero site permissions (`no-cors`), Chromium hides response status codes—a check marked **Steady** means the target host answered (for example, an ISP self-care portal may still answer even with zero data balance, and `no-cors` fetch follows redirects on custom URLs; built-in presets avoid redirects where possible, including Cloudflare’s direct `204` probe).
- **Doesn’t fix weak signal or tower congestion:** If your local cell tower is overloaded or physical signal drops, Cadence reports the latency spikes and drops honestly.
- **Doesn’t detect awake Wi-Fi switches or very brief naps:** Without extra OS/network permissions, switching Wi-Fi while awake or sleeping for less than a minute goes undetected.
- **Doesn’t act as a VPN, proxy, or DNS changer:** Picking Cloudflare or Quad9 only uses their endpoints as keep-alive targets; it never routes browsing traffic through them or changes system DNS.
- **Doesn’t track you or read your tabs:** It requests zero site permissions, sends no cookies or referrers, makes no third-party IP or analytics requests, and contains zero ads.

---

## Super Private by Architecture

Privacy isn’t a toggle in Cadence—it’s enforced at the Manifest V3 boundary:

- **Zero `host_permissions`:** Brave and Chrome grant Cadence **zero** permission to read, modify, or see any website you visit. Keep-alive checks use lightweight `HEAD` requests in `no-cors` mode.
- **No cookies or referrer leakage:** Every ping explicitly sets `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, and `cache: 'no-store'`.
- **Zero third-party calls:** No IP/ISP lookup services, no telemetry, no analytics, no remote fonts, no ad banners, and no remote auto-update channels.
- **100% offline bundled assets:** All 12 `.woff2` typefaces (`fonts/`), textures (`grain.png`), and SVG artwork are self-hosted locally under a strict Content Security Policy (`default-src 'self'`).
- **Local-only storage & zero offscreen disk writes:** The ephemeral offscreen keep-alive page exists only while actively pinging, performs zero disk writes, and closes immediately when paused. Settings, accumulated counters, and the rolling 60-entry activity log live solely in local `chrome.storage.local` on your device (never synced or transmitted, and clearable in one click).

---

## Features

- **Clean Default Menu + Toggleable Sri Lankan ISPs:** Starts clutter-free with **Hutch** + **Google**, **Cloudflare** (direct non-redirecting `204` endpoint), and **Quad9**; toggle **Airtel**, **Dialog**, **Hutch**, **Mobitel**, and **SLT Broadband** individually in **Settings → Sri Lankan networks**. Turning off an active ISP falls back cleanly to Google.
- **Custom Targets in Settings:** Add up to 3 custom HTTP/HTTPS endpoints in **Settings → Custom targets** (with scheme/host validation, path labels, and duplicate protection). Saved endpoints appear dynamically under a **Custom** group in the Target menu.
- **Configurable Startup Behavior (`Auto` / `Ask` / `Off`):**
  - **Ask** *(default)* — Starts paused on a fresh browser session and shows a non-sticky desktop notification (`Turn on` / `Keep off`) that **auto-dismisses after 5 seconds** if ignored, leaving Cadence safely off.
  - **Auto** — Starts keeping your selected target active automatically on launch.
  - **Off** — Always stays silently paused on launch until you turn it on.
- **Instant Settings Persistence:** Every choice (`On browser startup`, `Pause after laptop sleep`, enabled ISPs, target, interval, custom URLs, world, and font) saves directly to local storage on click so settings survive instant popup closes and browser restarts.
- **Laptop Sleep & Clock-Jump Guardrail:** Detects laptop sleep gaps, short mid-flight OS suspends, and backward UTC clock shifts (e.g., NTP adjustments), stops pinging, closes the offscreen keep-alive document, shows an amber `II` toolbar badge, and prompts before resuming (auto-dismissing after 5s if ignored).
- **Tray-Safe Window Guardrail:** Pauses cleanly when all browser windows close (even if Brave stays running in the system tray).
- **4 Atmospheric Worlds (Light & Dark):** *Lapis Tide*, *Under Glow*, *Midnight Pine*, and *Silver Spruce* — complete with bespoke inline patterns and palette-synced toolbar latency badges (`ms`, `ERR`, or amber `II` when sleep-paused).
- **3 Self-Hosted Typography Personalities:** *Editorial* (Fraunces + Source Serif 4 + Plus Jakarta Sans + JetBrains Mono), *Literary* (Instrument Serif + Newsreader + DM Sans + IBM Plex Mono), and *Modern* (Syne + Space Grotesk + DM Sans + JetBrains Mono).
- **Interactive Sparkline, Chart & Activity Log:** Hover the 14-check Monitor sparkline for per-check timestamps, inspect the HiDPI latency chart (last 28 checks) with pointer or arrow keys, view fastest/average/peak metrics across up to 60 logged checks (stored in ~8 KB total—older entries roll off automatically), and copy the full log in one click.

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Space` | Start / pause keep-alive |
| `1` / `2` | Switch between **Monitor** and **History** |
| `,` | Open **Settings** |
| `Esc` | Close **Settings** or clear chart selection |
| `←` / `→` | Step through readings on the History chart |

---

## Architecture

Curious how the dual-layer MV3 timing loop, concurrency guards, storage schema, and zero-permission privacy boundaries work under the hood? Read **[ARCHITECTURE.md](ARCHITECTURE.md)** for Mermaid topology/state diagrams and full technical documentation.

---

## Installation & Upgrading (Brave / Chrome / Edge 120+)

1. Download **`Cadence-v1.0.2.zip`** from the [Releases](https://github.com/udithlabs/cadence/releases/latest) page and extract the `Cadence` folder to a permanent location.
2. Open `brave://extensions` (or `chrome://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the extracted `Cadence` folder.
5. **Upgrading an existing install:** Replace the files in your `Cadence` folder and click **Reload (`↻`)** on Cadence in `brave://extensions` so the browser refreshes the cached background service worker.

---

## Acknowledgments

- Inspired by the Sri Lankan network keep-alive concept from **[Z-Pinger](https://github.com/kaali-k/Extension-Z-Pinger)** by Kalana Sahan Dillimuni — rebuilt and expanded in Cadence with zero site permissions, a brand-new offline multi-world UI, hardened concurrency/sleep/startup guardrails, and zero ads or tracking.

---

## Licenses

- **Source Code:** [MIT License](LICENSE) — Copyright (c) 2026 udithlabs.
- **Bundled Offline Fonts:** Self-hosted in `fonts/` under the [SIL Open Font License 1.1](fonts/OFL.txt) (Fraunces, Instrument Serif, Syne, Source Serif 4, Newsreader, Plus Jakarta Sans, Space Grotesk, DM Sans, JetBrains Mono, IBM Plex Mono).
