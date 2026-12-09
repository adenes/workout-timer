/**
 * Zero-dependency Web Audio API athletic tone synthesizer + subtle haptics.
 *
 * Designed for mobile PWA reliability WITHOUT hijacking background music
 * (Spotify, YouTube Music, podcasts, etc.):
 * - Uses `navigator.audioSession.type = 'ambient'` so iOS mixes cues with
 *   other audio apps instead of pausing them
 * - Never plays HTML <audio> elements (which steal iOS exclusive media focus)
 * - Handles both `suspended` and iOS-specific `interrupted` AudioContext states
 * - Awaits async `AudioContext.resume()` and recreates stuck contexts after backgrounding
 */

const SAMPLE_RATE = 22050;

const CUE_SPECS = {
  tick: [{ freq: 880, start: 0, duration: 0.085, type: 'sine', gain: 0.22 }],
  start_active: [
    { freq: 659.25, start: 0, duration: 0.13, type: 'triangle', gain: 0.32 },
    { freq: 987.77, start: 0.12, duration: 0.28, type: 'triangle', gain: 0.36 },
    { freq: 1318.5, start: 0.12, duration: 0.24, type: 'sine', gain: 0.15 },
  ],
  start_rest: [
    { freq: 739.99, start: 0, duration: 0.14, type: 'sine', gain: 0.3 },
    { freq: 523.25, start: 0.14, duration: 0.3, type: 'sine', gain: 0.3 },
  ],
  start_cycle_rest: [
    { freq: 783.99, start: 0, duration: 0.13, type: 'sine', gain: 0.28 },
    { freq: 659.25, start: 0.13, duration: 0.13, type: 'sine', gain: 0.28 },
    { freq: 523.25, start: 0.26, duration: 0.36, type: 'sine', gain: 0.3 },
  ],
  complete: [
    { freq: 523.25, start: 0, duration: 0.16, type: 'triangle', gain: 0.28 },
    { freq: 659.25, start: 0.13, duration: 0.16, type: 'triangle', gain: 0.28 },
    { freq: 783.99, start: 0.26, duration: 0.18, type: 'triangle', gain: 0.32 },
    { freq: 1046.5, start: 0.4, duration: 0.55, type: 'triangle', gain: 0.36 },
    { freq: 523.25, start: 0.4, duration: 0.52, type: 'sine', gain: 0.16 },
  ],
};

const VIBRATION_PATTERNS = {
  start_active: [80, 50, 120],
  start_rest: [140],
  start_cycle_rest: [100, 60, 100],
  complete: [100, 60, 100, 60, 220],
};

export class AudioCuePlayer {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.countdownBeeps = true;
    this.keepAliveBound = false;

    this._configureAmbientSession();
    this._bindLifecycleHooks();
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  setCountdownBeeps(enabled) {
    this.countdownBeeps = Boolean(enabled);
  }

  /**
   * Tell WebKit / iOS to mix Cadence cues with background music (Spotify, YouTube Music)
   * instead of taking exclusive playback focus.
   */
  _configureAmbientSession() {
    try {
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        navigator.audioSession.type = 'ambient';
      }
    } catch {
      // Ignore unsupported audioSession environments
    }
  }

  _bindLifecycleHooks() {
    if (this.keepAliveBound || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    this.keepAliveBound = true;

    const resumeOnReturn = () => {
      if (document.visibilityState === 'hidden') return;
      this._configureAmbientSession();
      if (this.ctx && this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', resumeOnReturn);
    window.addEventListener('pageshow', resumeOnReturn);
    window.addEventListener('focus', resumeOnReturn);

    // Opportunistically recover a suspended/interrupted context on any tap once audio is initialized
    const recoverOnGesture = () => {
      if (!this.enabled || !this.ctx) return;
      if (this.ctx.state !== 'running') {
        this.unlock();
      }
    };
    window.addEventListener('pointerdown', recoverOnGesture, { passive: true, capture: true });
    window.addEventListener('touchstart', recoverOnGesture, { passive: true, capture: true });
  }

  _createAudioContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    this._configureAmbientSession();

    const ctx = new AudioCtx();
    ctx.onstatechange = () => {
      if (
        ctx.state === 'interrupted' &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        ctx.resume().catch(() => {});
      }
    };
    return ctx;
  }

  /**
   * Call inside user gestures (Start, Test Tone, Pause/Resume, tap) so mobile browsers
   * unlock Web Audio playback while keeping background music playing uninterrupted.
   */
  unlock() {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    this._configureAmbientSession();

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = this._createAudioContext();
    } else if (this.ctx.state === 'interrupted') {
      this.ctx.resume().catch(() => {
        try {
          this.ctx?.close?.();
        } catch {
          // Ignore close errors
        }
        this.ctx = this._createAudioContext();
      });
    }

    if (!this.ctx) return false;

    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }

    // Play a 1-sample silent Web Audio buffer to unlock WebKit without touching HTML <audio>
    try {
      const buffer = this.ctx.createBuffer(1, 1, SAMPLE_RATE);
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // Ignore if context is not yet ready
    }

    return true;
  }

  async _ensureRunningContext() {
    if (typeof window === 'undefined') return false;

    this._configureAmbientSession();

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = this._createAudioContext();
    }
    if (!this.ctx) return false;
    if (this.ctx.state === 'running') return true;

    const tryResume = async (ctx) => {
      try {
        await Promise.race([
          ctx.resume(),
          new Promise((resolve) => setTimeout(resolve, 150)),
        ]);
      } catch {
        // Ignore resume rejection
      }
      return ctx.state === 'running';
    };

    if (await tryResume(this.ctx)) return true;

    // If still interrupted/stuck in iOS PWA, recreate context once and retry
    if (this.ctx.state === 'interrupted') {
      try {
        this.ctx.close().catch(() => {});
      } catch {
        // Ignore
      }
      this.ctx = this._createAudioContext();
      if (this.ctx) {
        return tryResume(this.ctx);
      }
    }

    return this.ctx?.state === 'running';
  }

  _scheduleWebAudioCue(cue) {
    const notes = CUE_SPECS[cue];
    if (!notes || !this.ctx) return false;

    const baseTime = this.ctx.currentTime + 0.005;
    for (const note of notes) {
      const start = baseTime + note.start;
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();

      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, start);

      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.linearRampToValueAtTime(note.gain, start + 0.012);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);

      osc.connect(amp);
      amp.connect(this.ctx.destination);

      osc.start(start);
      osc.stop(start + note.duration + 0.02);
    }
    return true;
  }

  _vibrate(cue) {
    const pattern = VIBRATION_PATTERNS[cue];
    if (!this.enabled || !pattern) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore unsupported environments
    }
  }

  /**
   * Play a named audio cue:
   * - 'tick'             : 3-2-1 countdown warning pip
   * - 'start_active'     : Energizing ascending double-chime (Go / Active round)
   * - 'start_rest'       : Warm descending double-tone (Rest begins)
   * - 'start_cycle_rest' : Calm resonant triple-tone (Cycle complete, longer break)
   * - 'complete'         : Victory arpeggio (Workout complete)
   */
  play(cue) {
    if (!this.enabled) return;
    if (cue === 'tick' && !this.countdownBeeps) return;
    if (!CUE_SPECS[cue]) return;

    this._vibrate(cue);

    // Fast path: AudioContext is already running -> 0ms latency Web Audio
    if (this.ctx && this.ctx.state === 'running') {
      this._scheduleWebAudioCue(cue);
      return;
    }

    // Recovery path: await resume (handles iOS 'suspended' & 'interrupted') before scheduling
    this._ensureRunningContext().then((running) => {
      if (!this.enabled || !running) return;
      this._scheduleWebAudioCue(cue);
    });
  }
}
