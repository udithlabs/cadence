// Cadence — Ephemeral Offscreen Keep-Alive Document
// Created only while active; closed immediately on pause or stop.
// Stores zero disk data (read-only localStorage touch) and makes zero network requests.

function touchLocalStorageReadOnly() {
  try {
    void localStorage.length;
  } catch (_) {}
}

touchLocalStorageReadOnly();

let port = null;
let reconnectTimer = null;
let shutdownRequested = false;

function cleanup() {
  shutdownRequested = true;
  clearInterval(heartbeatInterval);
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (port) {
    try { port.disconnect(); } catch (_) {}
    port = null;
  }
}

function connectKeepAlive() {
  if (shutdownRequested) return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    port = chrome.runtime.connect({ name: 'offscreen-keepalive' });
    port.onMessage.addListener((msg) => {
      if (msg && msg.type === 'SHUTDOWN') {
        cleanup();
      }
    });
    port.onDisconnect.addListener(() => {
      port = null;
      if (!shutdownRequested) {
        reconnectTimer = setTimeout(connectKeepAlive, 1000);
      }
    });
  } catch (_) {
    if (!shutdownRequested) {
      reconnectTimer = setTimeout(connectKeepAlive, 1000);
    }
  }
}

connectKeepAlive();

const heartbeatInterval = setInterval(() => {
  if (shutdownRequested) return;
  touchLocalStorageReadOnly();
  if (port) {
    try {
      port.postMessage({ type: 'HEARTBEAT' });
    } catch (_) {
      connectKeepAlive();
    }
  } else {
    connectKeepAlive();
  }
}, 20000);

window.addEventListener('pagehide', cleanup);
