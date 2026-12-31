import { APP_BUILD, APP_VERSION } from './data/constants.js';

const CLIENT_ID_STORAGE_KEY = 'starfront_analytics_cid_v1';
const SESSION_ID_STORAGE_KEY = 'starfront_analytics_sid_v1';
const MAX_QUEUED_EVENTS = 40;
const AUTO_FLUSH_BATCH_SIZE = 8;
const AUTO_FLUSH_DELAY_MS = 3500;
const MAX_CLIENT_ERRORS_PER_SESSION = 5;

function generateAnonId(prefix = 'sf') {
  try {
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      const bytes = new Uint8Array(12);
      globalThis.crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${prefix}_${hex}`;
    }
  } catch {
    // Fallback below
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
}

export class TelemetryClient {
  constructor({ endpoint = '/api/telemetry', enabled = true } = {}) {
    this.endpoint = endpoint;
    this._enabled = Boolean(enabled);
    this._clientId = null;
    this._sessionId = null;
    this._queue = [];
    this._flushTimer = null;
    this._lifecycleBound = false;
    this._errorCount = 0;
  }

  isEnabled() {
    return this._enabled;
  }

  setEnabled(enabled) {
    this._enabled = Boolean(enabled);
    if (!this._enabled) {
      this._queue.length = 0;
      if (this._flushTimer != null) {
        clearTimeout(this._flushTimer);
        this._flushTimer = null;
      }
    }
  }

  getClientId() {
    if (this._clientId) return this._clientId;
    let id = '';
    try {
      const storage = typeof window !== 'undefined' ? window.localStorage : null;
      const stored = storage?.getItem(CLIENT_ID_STORAGE_KEY);
      if (stored && /^[A-Za-z0-9_.:-]{8,64}$/.test(stored)) {
        id = stored;
      } else {
        id = generateAnonId('c');
        storage?.setItem(CLIENT_ID_STORAGE_KEY, id);
      }
    } catch {
      id = generateAnonId('c');
    }
    this._clientId = id;
    return id;
  }

  getSessionId() {
    if (this._sessionId) return this._sessionId;
    let id = '';
    try {
      const storage = typeof window !== 'undefined' ? window.sessionStorage : null;
      const stored = storage?.getItem(SESSION_ID_STORAGE_KEY);
      if (stored && /^[A-Za-z0-9_.:-]{8,64}$/.test(stored)) {
        id = stored;
      } else {
        id = generateAnonId('s');
        storage?.setItem(SESSION_ID_STORAGE_KEY, id);
      }
    } catch {
      id = generateAnonId('s');
    }
    this._sessionId = id;
    return id;
  }

  createMatchUid() {
    return generateAnonId('m');
  }

  getDeviceContext() {
    if (typeof window === 'undefined') {
      return {
        isPwa: false,
        orientation: 'unknown',
        inputType: 'unknown',
        viewportW: 0,
        viewportH: 0,
      };
    }
    const w = Math.round((window.innerWidth || 0) / 10) * 10;
    const h = Math.round((window.innerHeight || 0) / 10) * 10;
    let isPwa = false;
    let isTouch = false;
    try {
      isPwa =
        Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
        window.navigator?.standalone === true;
      isTouch =
        Boolean(window.matchMedia?.('(pointer: coarse)')?.matches) ||
        (window.navigator?.maxTouchPoints || 0) > 0;
    } catch {
      // Ignore matchMedia errors
    }
    return {
      isPwa,
      orientation: w >= h ? 'landscape' : 'portrait',
      inputType: isTouch ? 'touch' : 'mouse',
      viewportW: w,
      viewportH: h,
    };
  }

  trackEvent(eventName, props = {}) {
    if (!this._enabled || typeof eventName !== 'string' || !eventName) return;
    if (this._queue.length >= MAX_QUEUED_EVENTS) {
      this._queue.shift();
    }
    this._queue.push({ eventName, props: props && typeof props === 'object' ? props : {} });

    if (this._queue.length >= AUTO_FLUSH_BATCH_SIZE) {
      this.flush({ useBeacon: false });
    } else if (this._flushTimer == null) {
      this._flushTimer = setTimeout(() => {
        this._flushTimer = null;
        this.flush({ useBeacon: false });
      }, AUTO_FLUSH_DELAY_MS);
    }
  }

  trackMatch(matchPayload) {
    if (!this._enabled || !matchPayload || typeof matchPayload !== 'object') return;
    if (this._flushTimer != null) {
      clearTimeout(this._flushTimer);
      this._flushTimer = null;
    }
    const events = this._queue.splice(0, 20);
    const body = JSON.stringify({
      clientId: this.getClientId(),
      sessionId: this.getSessionId(),
      gameVersion: APP_VERSION,
      gameBuild: APP_BUILD,
      match: {
        matchUid: matchPayload.matchUid || this.createMatchUid(),
        ...matchPayload,
      },
      events,
    });
    this._sendPayload(body, { useBeacon: false });
  }

  flush({ useBeacon = false } = {}) {
    if (this._flushTimer != null) {
      clearTimeout(this._flushTimer);
      this._flushTimer = null;
    }
    if (!this._enabled || this._queue.length === 0) return;

    const events = this._queue.splice(0, 20);
    const body = JSON.stringify({
      clientId: this.getClientId(),
      sessionId: this.getSessionId(),
      gameVersion: APP_VERSION,
      gameBuild: APP_BUILD,
      events,
    });
    this._sendPayload(body, { useBeacon });
  }

  _sendPayload(body, { useBeacon = false } = {}) {
    if (typeof window === 'undefined') return;
    try {
      if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([body], { type: 'application/json' });
        if (navigator.sendBeacon(this.endpoint, blob)) {
          return;
        }
      }
      if (typeof fetch === 'function') {
        fetch(this.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: true,
          cache: 'no-store',
        }).catch(() => {});
      }
    } catch {
      // Never impact gameplay when offline or blocked
    }
  }

  installLifecycleHooks() {
    if (this._lifecycleBound || typeof window === 'undefined') return;
    this._lifecycleBound = true;

    window.addEventListener('pagehide', () => {
      this.flush({ useBeacon: true });
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          this.flush({ useBeacon: true });
        }
      });
    }

    window.addEventListener('error', (ev) => {
      if (!this._enabled || this._errorCount >= MAX_CLIENT_ERRORS_PER_SESSION) return;
      this._errorCount += 1;
      const src = typeof ev?.filename === 'string' ? ev.filename.split('/').pop() || '' : '';
      this.trackEvent('client_error', {
        kind: 'error',
        message: String(ev?.message || 'Unknown error').slice(0, 200),
        source: src.slice(0, 80),
        line: Number(ev?.lineno) || 0,
      });
    });

    window.addEventListener('unhandledrejection', (ev) => {
      if (!this._enabled || this._errorCount >= MAX_CLIENT_ERRORS_PER_SESSION) return;
      this._errorCount += 1;
      const reason = ev?.reason;
      const msg =
        reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'Promise rejected';
      this.trackEvent('client_error', {
        kind: 'unhandledrejection',
        message: String(msg || 'Unhandled rejection').slice(0, 200),
      });
    });
  }
}
