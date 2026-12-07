/**
 * Mobile Screen Wake Lock manager.
 *
 * Strategy:
 * 1. Primary: Screen Wake Lock API (navigator.wakeLock.request('screen')),
 *    with automatic re-acquisition on `visibilitychange` when returning to the tab.
 * 2. Fallback: Silent looping inline video (proven NoSleep technique for older
 *    mobile Safari/WebViews that lack navigator.wakeLock).
 */

// Tiny valid 1x1 silent MP4 (base64) used only as a fallback when Wake Lock API is unavailable.
const SILENT_MP4_DATA_URI =
  'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAu1tZGF0' +
  'AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE0OCByMjY0MyA1YzY1NzA0IC0gSC4yNjQvTVBF' +
  'Ry00IEFWQyBjb2RlYyAtIENvcHlyaWdodCAyMDAzLTIwMTUgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0' +
  'Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0xIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDM6MHgxMTMgbWU9' +
  'aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtw6lfcmFuZ2U9MTYgY2hyb21h' +
  'X21lPTEgdHJlbGxpcz0xIDh4OGRjdD0xIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFf' +
  'cXBfb2Zmc2V0PS0yIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBk' +
  'ZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVz' +
  'PTMgYl9weXJhbWlkPTIgYl9hZGFwdD0xIGJfYmlhcz0wIGRpcmVjdD0xIHdlaWdodGI9MSBvcGVuX2dvcD0wIHdl' +
  'aWdodHA9MiBrZXlpbnQ9MjUwIGtleWludF9taW49MjUgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xv' +
  'b2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFw' +
  'c3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAADZYiEAB//+wAAAB1tb292AAAAbG12aGQAAAAAAAAA' +
  'AAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAmB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAA' +
  'A+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAEAAAABAAAAAAAk' +
  'ZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAHYbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAD6AAA' +
  'A+hVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABg21pbmYAAAAUdm1o' +
  'ZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAUdzdGJsAAAAs3N0c2QA' +
  'AAAAAAAAAQAAAKNhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAEAAQBIAAAASAAAAAAAAAAAOwAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABj//wAAADFhdmNDAWQACv/hABhnZAAKrNlA8SJZAAAAwAAAAwAAAwAo' +
  '8WLZAAEAROjrsgAAABx1dWlka2hA8l8kT8W6OaUb6g8AAAABAAAAGHN0dHMAAAAAAAAAAQAAAAEAAA+gAAAAFHN0' +
  'c3MAAAAAAAAAAQAAAAEAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAEAAAABAAAAFHN0c3oAAAAAAAAAAAAAABQAAAAB' +
  'AAAAFHN0Y28AAAAAAAAAAQAAADAAAAAYdWR0YQAAABB0aXRsZQAAAAAAAAA=';

export class WakeLockManager {
  constructor(onStatusChange = () => {}) {
    this.onStatusChange = onStatusChange;
    this.desired = false;
    this.sentinel = null;
    this.fallbackVideo = null;
    this.method = 'none';

    this._handleVisibilityChange = this._handleVisibilityChange.bind(this);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._handleVisibilityChange);
    }
  }

  get isActive() {
    return this.method !== 'none';
  }

  /**
   * Call inside a user gesture (e.g., tapping Start Workout) so both the
   * Screen Wake Lock API and silent video fallback are permitted by mobile browsers.
   */
  async enable() {
    this.desired = true;

    // 1. Try native Screen Wake Lock API
    if (typeof navigator !== 'undefined' && navigator.wakeLock?.request) {
      try {
        if (this.sentinel) {
          this._notify();
          return true;
        }
        const sentinel = await navigator.wakeLock.request('screen');
        // User may have stopped workout while request was in flight
        if (!this.desired) {
          await sentinel.release().catch(() => {});
          return false;
        }
        this.sentinel = sentinel;
        this.method = 'wakelock';
        sentinel.addEventListener('release', () => {
          this.sentinel = null;
          if (this.method === 'wakelock') {
            this.method = 'none';
            this._notify();
          }
        });
        this._notify();
        return true;
      } catch {
        // Fall through to silent video fallback
      }
    }

    // 2. Fallback: inline silent looping video
    return this._enableVideoFallback();
  }

  async disable() {
    this.desired = false;

    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore release errors
      }
      this.sentinel = null;
    }

    if (this.fallbackVideo) {
      try {
        this.fallbackVideo.pause();
      } catch {
        // Ignore pause errors
      }
    }

    this.method = 'none';
    this._notify();
  }

  async _enableVideoFallback() {
    if (typeof document === 'undefined') return false;
    try {
      if (!this.fallbackVideo) {
        const video = document.createElement('video');
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        video.setAttribute('muted', '');
        video.setAttribute('loop', '');
        video.setAttribute('aria-hidden', 'true');
        video.muted = true;
        video.loop = true;
        video.src = SILENT_MP4_DATA_URI;
        video.style.cssText =
          'position:fixed;width:1px;height:1px;opacity:0.001;pointer-events:none;bottom:0;left:0;';
        document.body.appendChild(video);
        this.fallbackVideo = video;
      }

      await this.fallbackVideo.play();
      if (!this.desired) {
        this.fallbackVideo.pause();
        return false;
      }
      this.method = 'video';
      this._notify();
      return true;
    } catch {
      this.method = 'none';
      this._notify();
      return false;
    }
  }

  _handleVisibilityChange() {
    if (document.visibilityState === 'visible' && this.desired && !this.isActive) {
      this.enable();
    }
  }

  _notify() {
    this.onStatusChange({
      active: this.isActive,
      method: this.method,
    });
  }
}
