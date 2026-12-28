# Cadence

**An ultra-private, zero-permission browser extension built specifically for Sri Lankan networks** to keep mobile/broadband connections awake, prevent carrier idle drops, and monitor live latency—with zero ads, zero tracking, zero site permissions, and 100% offline assets.

![Cadence UI Preview](assets/preview.png)

> **Built for Sri Lanka:** Pre-configured out of the box for Sri Lankan ISP endpoints (**Airtel**, **Dialog**, **Hutch**, **Mobitel**, and **SLT Broadband**), alongside neutral global endpoints (**Google**, **Cloudflare**, **Quad9**) and custom HTTPS targets in Settings.

---

## How It Works

Mobile networks, pocket routers, and phone hotspots aggressively save power and shared IP capacity by putting idle connections to sleep—dropping 4G/5G radios into idle mode (`RRC_IDLE`), expiring carrier-grade NAT (CGNAT) sessions, or letting Wi-Fi links nap. When you open a tab or resume browsing after a brief pause, the connection has to wake back up and re-negotiate, causing sudden micro-freezes, sluggish page loads, or stalled downloads.

**Cadence** prevents that by sending a tiny, cookie-free `HEAD` keep-alive check (~0.5 KB, headers only—no page downloads) to your chosen endpoint on a steady interval (`5s`–`1m`) while measuring live round-trip latency.

### What Cadence Does
- **Keeps idle connections warm:** Helps keep 4G/5G radios, carrier NAT tables, and mobile hotspots awake on Sri Lankan networks so connections respond immediately.
- **Reduces wake-up stalls & micro-freezes:** Smooths out idle hiccups and connection timeouts during browsing, streams, or long downloads.
- **Monitors real-time latency & drops:** Tracks live response time (`ms`), session average, fastest/peak latency, stability percentage, and missed checks in a sparkline and interactive history chart.
- **Protects you across sleep & restarts:** Automatically pauses on laptop sleep, clock jumps, or when all browser windows close, and asks before resuming so you never ping the wrong network.

### What Cadence Doesn’t Do
- **Doesn’t increase your ISP speed cap:** It won’t turn a slower plan into a faster one, bypass FUP/throttling, or add extra Mbps of bandwidth.
- **Doesn’t fix weak signal or tower congestion:** If your local cell tower is overloaded or your physical signal drops, Cadence cannot override it—it will report the latency spikes and drops honestly.
- **Doesn’t act as a VPN, proxy, or DNS changer:** Picking Cloudflare or Quad9 only uses their endpoints as keep-alive ping targets; it never routes your browsing traffic through them or modifies your system DNS.
- **Doesn’t track you or read your tabs:** It requests zero site permissions, sends no cookies or referrers, makes no third-party IP or analytics requests, and contains zero ads.

---

## Super Private by Architecture

Privacy isn’t a toggle in Cadence—it’s enforced at the Manifest V3 boundary:

- **Zero `host_permissions`:** Brave and Chrome grant Cadence **zero** permission to read, modify, or see any website you visit. Keep-alive checks use lightweight `HEAD` requests in `no-cors` mode.
- **No cookies or referrer leakage:** Every ping explicitly sets `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, and `cache: 'no-store'`.
- **Zero third-party calls:** No IP/ISP lookup services, no telemetry, no analytics, no remote fonts, no ad banners, and no remote auto-update channels.
- **100% offline bundled assets:** All 12 `.woff2` typefaces (`fonts/`), textures (`grain.png`), and SVG artwork are self-hosted locally under a strict Content Security Policy (`default-src 'self'`).
- **Zero disk-backed keep-alive traces:** The ephemeral offscreen keep-alive page exists only while actively pinging, performs zero disk writes, and closes immediately when paused.
- **Zero background video lag:** The popup renders at 0 idle FPS (no continuous 60 FPS GPU loops or live SVG noise shaders), so opening Cadence never causes background YouTube or video playback to stutter.

---

## Features

- **Sri Lankan Network Presets:** Airtel, Dialog, Hutch, Mobitel, SLT Broadband — plus Google, Cloudflare, and Quad9.
- **Custom Targets in Settings:** Add up to 3 custom HTTP/HTTPS endpoints in **Settings → Custom targets** (with scheme/host validation and duplicate protection). Saved endpoints appear dynamically in the Target menu.
- **Configurable Startup Behavior (`Auto` / `Ask` / `Off`):**
  - **Ask** *(default)* — Always starts paused on a fresh browser session and asks via desktop notification before sending checks.
  - **Auto** — Starts keeping your selected target active automatically on launch.
  - **Off** — Always stays silently paused on launch until you turn it on.
- **Laptop Sleep & Clock-Jump Guardrail:** Automatically detects laptop sleep (including mid-flight suspend and backward NTP/DST clock jumps), stops pinging, closes the offscreen keep-alive document, shows an amber `II` badge, and asks before resuming so you never ping the wrong network.
- **Tray-Safe Window Guardrail:** Pauses cleanly when all browser windows close (even if Brave stays running in the system tray).
- **4 Atmospheric Worlds (Light & Dark):** *Lapis Tide*, *Under Glow*, *Midnight Pine*, and *Silver Spruce* — complete with bespoke inline patterns and palette-synced toolbar latency badges.
- **3 Self-Hosted Typography Personalities:** *Editorial* (Fraunces + Source Serif 4 + Plus Jakarta Sans + JetBrains Mono), *Literary* (Instrument Serif + Newsreader + DM Sans + IBM Plex Mono), and *Modern* (Syne + Space Grotesk + DM Sans + JetBrains Mono).
- **Live History & Telemetry:** Interactive HiDPI latency chart with session-average reference line, drop segmentation, fastest/average/peak metrics, estimated KB overhead, and one-click log copy.

---

## Installation (Brave / Chrome / Edge)

1. Download **`Cadence-v1.0.0.zip`** from the [Releases](https://github.com/udithlabs/cadence/releases/latest) page and extract it to a permanent folder.
2. Open `brave://extensions` (or `chrome://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the extracted `Cadence` folder.

---

## Licenses

- **Source Code:** [MIT License](LICENSE) — Copyright (c) 2026 udithlabs.
- **Bundled Offline Fonts:** Self-hosted in `fonts/` under the [SIL Open Font License 1.1](https://openfontlicense.org/) (Fraunces, Instrument Serif, Syne, Source Serif 4, Newsreader, Plus Jakarta Sans, Space Grotesk, DM Sans, JetBrains Mono, IBM Plex Mono).
