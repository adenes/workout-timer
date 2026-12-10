/**
 * Zero-dependency Web Audio API athletic tone synthesizer + subtle haptics.
 *
 * Designed for mobile PWA reliability WITHOUT hijacking background music
 * (Spotify, YouTube Music, podcasts, etc.):
 * - Uses `navigator.audioSession.type = 'ambient'` so iOS mixes cues with
 *   other audio apps instead of pausing them
 * - Never plays HTML <audio> elements (which steal iOS exclusive media focus)
 * - Uses sustained envelopes, ear-sensitive upper harmonics (1.3-2.6 kHz),
 *   and a master dynamics compressor/limiter so cues cut clearly through loud music
 * - Rebuilds the AudioContext cleanly after app-switching (background -> foreground)
 *   and detects iOS "zombie" AudioContexts (where state reports 'running' while
 *   currentTime is frozen), eliminating silent audio after returning from other apps
 */

const SAMPLE_RATE = 22050;
const MASTER_BOOST = 1.65;

const CUE_SPECS = {
  tick: [
    { freq: 1046.5, start: 0, duration: 0.095, hold: 0.055, type: 'triangle', gain: 0.82 },
    { freq: 2093.0, start: 0, duration: 0.09, hold: 0.045, type: 'sine', gain: 0.42 },
  ],
  start_active: [
    { freq: 880.0, start: 0, duration: 0.13, hold: 0.085, type: 'triangle', gain: 0.9 },
    { freq: 1760.0, start: 0, duration: 0.12, hold: 0.075, type: 'sine', gain: 0.45 },
    { freq: 1318.51, start: 0.125, duration: 0.34, hold: 0.22, type: 'triangle', gain: 1.0 },
    { freq: 2637.02, start: 0.125, duration: 0.3, hold: 0.18, type: 'sine', gain: 0.5 },
  ],
  start_rest: [
    { freq: 987.77, start: 0, duration: 0.15, hold: 0.095, type: 'triangle', gain: 0.9 },
    { freq: 1975.53, start: 0, duration: 0.14, hold: 0.085, type: 'sine', gain: 0.38 },
    { freq: 659.25, start: 0.145, duration: 0.34, hold: 0.22, type: 'triangle', gain: 0.95 },
    { freq: 1318.51, start: 0.145, duration: 0.32, hold: 0.2, type: 'sine', gain: 0.44 },
  ],
  start_cycle_rest: [
    { freq: 1046.5, start: 0, duration: 0.14, hold: 0.09, type: 'triangle', gain: 0.88 },
    { freq: 2093.0, start: 0, duration: 0.13, hold: 0.08, type: 'sine', gain: 0.36 },
    { freq: 880.0, start: 0.14, duration: 0.14, hold: 0.09, type: 'triangle', gain: 0.88 },
    { freq: 1760.0, start: 0.14, duration: 0.13, hold: 0.08, type: 'sine', gain: 0.36 },
    { freq: 659.25, start: 0.28, duration: 0.38, hold: 0.25, type: 'triangle', gain: 0.95 },
    { freq: 1318.51, start: 0.28, duration: 0.35, hold: 0.22, type: 'sine', gain: 0.42 },
  ],
  complete: [
    { freq: 659.25, start: 0, duration: 0.15, hold: 0.095, type: 'triangle', gain: 0.86 },
    { freq: 1318.51, start: 0, duration: 0.14, hold: 0.08, type: 'sine', gain: 0.35 },
    { freq: 830.61, start: 0.13, duration: 0.15, hold: 0.095, type: 'triangle', gain: 0.88 },
    { freq: 987.77, start: 0.26, duration: 0.17, hold: 0.11, type: 'triangle', gain: 0.92 },
    { freq: 1318.51, start: 0.4, duration: 0.56, hold: 0.34, type: 'triangle', gain: 1.0 },
    { freq: 2637.02, start: 0.4, duration: 0.5, hold: 0.28, type: 'sine', gain: 0.45 },
    { freq: 659.25, start: 0.4, duration: 0.52, hold: 0.3, type: 'sine', gain: 0.45 },
  ],
};

const VIBRATION_PATTERNS = {
  start_active: [80, 50, 120],
  start_rest: [140],
  start_cycle_rest: [100, 60, 100],
  complete: [100, 60, 100, 60, 220],
};

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export class AudioCuePlayer {
  constructor() {
    this.ctx = null;
    this.masterInput = null;
    this.enabled = true;
    this.countdownBeeps = true;
    this.keepAliveBound = false;
    this.needsRebuild = false;
    this.lastAudioTime = null;
    this.lastAudioWallMs = 0;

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

    const handleBackground = () => {
      if (this.ctx) {
        // On iOS standalone PWAs, switching apps often detaches the hardware audio
        // render thread while leaving ctx.state === 'running'. Force a fresh context on return.
        this.needsRebuild = true;
      }
    };

    const handleForeground = () => {
      if (document.visibilityState === 'hidden') return;
      this._configureAmbientSession();
      if (this.needsRebuild && this.ctx) {
        this._rebuildContext();
      } else if (this.ctx && this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        handleBackground();
      } else {
        handleForeground();
      }
    });
    window.addEventListener('pagehide', handleBackground);
    window.addEventListener('pageshow', (e) => {
      if (e.persisted && this.ctx) {
        this.needsRebuild = true;
      }
      handleForeground();
    });
    window.addEventListener('focus', handleForeground);

    // Opportunistically recover/unlock on any user tap once audio has been initialized
    const recoverOnGesture = () => {
      if (!this.enabled || !this.ctx) return;
      if (this.needsRebuild || this.ctx.state !== 'running' || this._isClockFrozen()) {
        this.unlock();
      }
    };
    window.addEventListener('pointerdown', recoverOnGesture, { passive: true, capture: true });
    window.addEventListener('touchstart', recoverOnGesture, { passive: true, capture: true });
  }

  _buildMasterBus(ctx) {
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(MASTER_BOOST, ctx.currentTime);

    if (typeof ctx.createDynamicsCompressor === 'function') {
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(-4, ctx.currentTime);
      limiter.knee.setValueAtTime(6, ctx.currentTime);
      limiter.ratio.setValueAtTime(14, ctx.currentTime);
      limiter.attack.setValueAtTime(0.002, ctx.currentTime);
      limiter.release.setValueAtTime(0.08, ctx.currentTime);
      masterGain.connect(limiter);
      limiter.connect(ctx.destination);
    } else {
      masterGain.connect(ctx.destination);
    }

    return masterGain;
  }

  _closeExistingContext() {
    const old = this.ctx;
    this.ctx = null;
    this.masterInput = null;
    this.lastAudioTime = null;
    this.lastAudioWallMs = 0;

    if (old) {
      try {
        old.onstatechange = null;
        if (old.state !== 'closed' && typeof old.close === 'function') {
          old.close().catch(() => {});
        }
      } catch {
        // Ignore close errors
      }
    }
  }

  _createAudioContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    this._configureAmbientSession();

    const ctx = new AudioCtx();
    this.masterInput = this._buildMasterBus(ctx);
    this.needsRebuild = false;
    this.lastAudioTime = ctx.currentTime;
    this.lastAudioWallMs = nowMs();

    ctx.onstatechange = () => {
      if (this.ctx !== ctx) return;
      if (ctx.state === 'interrupted') {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          ctx.resume().catch(() => {
            this.needsRebuild = true;
          });
        } else {
          this.needsRebuild = true;
        }
      }
    };
    return ctx;
  }

  _rebuildContext() {
    this._closeExistingContext();
    this.ctx = this._createAudioContext();
    if (!this.ctx) return null;

    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    this._playSilentUnlockSample();
    return this.ctx;
  }

  _playSilentUnlockSample() {
    if (!this.ctx) return;
    try {
      const buffer = this.ctx.createBuffer(1, 1, SAMPLE_RATE);
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // Ignore if context is not yet ready
    }
  }

  /**
   * Detects the iOS WebKit "zombie" AudioContext state where `ctx.state === 'running'`
   * but `ctx.currentTime` has completely stopped advancing after an app-switch or audio interruption.
   */
  _isClockFrozen() {
    if (!this.ctx || this.ctx.state !== 'running') return false;
    const wall = nowMs();
    const audioTime = this.ctx.currentTime;

    if (this.lastAudioTime === null) {
      this.lastAudioTime = audioTime;
      this.lastAudioWallMs = wall;
      return false;
    }

    const wallDelta = wall - this.lastAudioWallMs;
    const audioDelta = audioTime - this.lastAudioTime;

    if (wallDelta >= 300) {
      if (audioDelta < 0.001) {
        this.needsRebuild = true;
        return true;
      }
      this.lastAudioTime = audioTime;
      this.lastAudioWallMs = wall;
    }

    return false;
  }

  _recordAudioClock() {
    if (!this.ctx) return;
    this.lastAudioTime = this.ctx.currentTime;
    this.lastAudioWallMs = nowMs();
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

    if (
      !this.ctx ||
      this.ctx.state === 'closed' ||
      this.needsRebuild ||
      this._isClockFrozen()
    ) {
      this._rebuildContext();
      return Boolean(this.ctx);
    }

    if (this.ctx.state === 'interrupted') {
      this.ctx.resume().catch(() => {
        this._rebuildContext();
      });
    } else if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }

    this._playSilentUnlockSample();
    return true;
  }

  async _ensureRunningContext() {
    if (typeof window === 'undefined') return false;

    this._configureAmbientSession();

    const tryResume = async (ctx) => {
      if (!ctx) return false;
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

    if (
      !this.ctx ||
      this.ctx.state === 'closed' ||
      this.needsRebuild ||
      this._isClockFrozen()
    ) {
      this._rebuildContext();
      if (!this.ctx) return false;
      if (this.ctx.state === 'running') return true;
      return tryResume(this.ctx);
    }

    if (this.ctx.state === 'running') return true;
    if (await tryResume(this.ctx)) return true;

    // Context failed to resume (stuck suspended/interrupted on iOS) -> rebuild once and retry
    this._rebuildContext();
    if (!this.ctx) return false;
    if (this.ctx.state === 'running') return true;
    return tryResume(this.ctx);
  }

  _scheduleWebAudioCue(cue) {
    const notes = CUE_SPECS[cue];
    if (!notes || !this.ctx) return false;
    const output = this.masterInput || this.ctx.destination;

    const baseTime = this.ctx.currentTime + 0.005;
    for (const note of notes) {
      const start = baseTime + note.start;
      const attackEnd = start + 0.008;
      const holdEnd = Math.max(attackEnd, start + (note.hold ?? note.duration * 0.6));
      const end = start + note.duration;

      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();

      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, start);

      // Fast attack, loud sustain plateau, smooth click-free decay
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.linearRampToValueAtTime(note.gain, attackEnd);
      amp.gain.setValueAtTime(note.gain, holdEnd);
      amp.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(amp);
      amp.connect(output);

      osc.start(start);
      osc.stop(end + 0.02);
    }
    this._recordAudioClock();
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
   * - 'start_rest'       : Clear descending double-tone (Rest begins)
   * - 'start_cycle_rest' : Resonant triple-tone (Cycle complete, longer break)
   * - 'complete'         : Celebratory arpeggio (Workout complete)
   */
  play(cue) {
    if (!this.enabled) return;
    if (cue === 'tick' && !this.countdownBeeps) return;
    if (!CUE_SPECS[cue]) return;

    this._vibrate(cue);

    // Fast path: AudioContext is live, healthy (clock advancing), and doesn't need rebuild
    if (
      this.ctx &&
      this.ctx.state === 'running' &&
      !this.needsRebuild &&
      !this._isClockFrozen()
    ) {
      this._scheduleWebAudioCue(cue);
      return;
    }

    // Recovery path: rebuild if returning from background or frozen, await resume, then schedule
    this._ensureRunningContext().then((running) => {
      if (!this.enabled || !running) return;
      this._scheduleWebAudioCue(cue);
    });
  }
}
