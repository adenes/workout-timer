/**
 * Zero-dependency Web Audio API athletic tone synthesizer + PCM WAV <audio> fallback + haptics.
 *
 * Designed specifically for iOS standalone PWA reliability:
 * - Handles both `suspended` and iOS-specific `interrupted` AudioContext states
 * - Awaits async `AudioContext.resume()` before scheduling tones (never drops cues on wake)
 * - Recreates dead/stuck AudioContexts after backgrounding or app-switching
 * - Automatically falls back to pre-generated in-memory PCM WAV playback via an unlocked
 *   HTML <audio> element if Web Audio remains interrupted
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

function waveformSample(type, phase) {
  if (type === 'triangle') {
    const t = phase / (2 * Math.PI);
    const frac = t - Math.floor(t);
    return 4 * Math.abs(frac - 0.5) - 1;
  }
  return Math.sin(phase);
}

/**
 * Synthesize a 16-bit mono PCM WAV buffer for a named cue (or short silence).
 */
export function buildCueWavBytes(cue) {
  const notes = cue === 'silence' ? [] : CUE_SPECS[cue];
  const totalSeconds =
    cue === 'silence'
      ? 0.04
      : notes
        ? Math.max(...notes.map((n) => n.start + n.duration)) + 0.03
        : 0.04;

  const numSamples = Math.max(1, Math.ceil(totalSeconds * SAMPLE_RATE));
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // Standard PCM WAV header
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  if (notes && notes.length > 0) {
    const samples = new Float32Array(numSamples);

    for (const note of notes) {
      const startSample = Math.floor(note.start * SAMPLE_RATE);
      const lengthSamples = Math.max(1, Math.floor(note.duration * SAMPLE_RATE));
      const attackSamples = Math.max(1, Math.floor(0.012 * SAMPLE_RATE));

      for (let i = 0; i < lengthSamples; i++) {
        const idx = startSample + i;
        if (idx >= numSamples) break;
        const t = i / SAMPLE_RATE;
        // Exponential decay envelope matching Web Audio schedule
        const env =
          i < attackSamples
            ? i / attackSamples
            : Math.pow(0.0005, (i - attackSamples) / Math.max(1, lengthSamples - attackSamples));
        const phase = 2 * Math.PI * note.freq * t;
        samples[idx] += waveformSample(note.type, phase) * note.gain * env;
      }
    }

    for (let i = 0; i < numSamples; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
    }
  }

  return new Uint8Array(buffer);
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function createCueWavDataUri(cue) {
  return `data:audio/wav;base64,${bytesToBase64(buildCueWavBytes(cue))}`;
}

export class AudioCuePlayer {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.countdownBeeps = true;
    this.wavCache = new Map();
    this.fallbackAudio = null;
    this.fallbackUnlocked = false;
    this.keepAliveBound = false;

    this._bindLifecycleHooks();
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  setCountdownBeeps(enabled) {
    this.countdownBeeps = Boolean(enabled);
  }

  _bindLifecycleHooks() {
    if (this.keepAliveBound || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    this.keepAliveBound = true;

    const resumeOnReturn = () => {
      if (document.visibilityState === 'hidden') return;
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
      if (this.ctx.state !== 'running' || !this.fallbackUnlocked) {
        this.unlock();
      }
    };
    window.addEventListener('pointerdown', recoverOnGesture, { passive: true, capture: true });
    window.addEventListener('touchstart', recoverOnGesture, { passive: true, capture: true });
  }

  _getWavUri(cue) {
    if (!this.wavCache.has(cue)) {
      this.wavCache.set(cue, createCueWavDataUri(cue));
    }
    return this.wavCache.get(cue);
  }

  _createAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    // On iOS 17+ WebKit, hint transient/playback-safe audio session where available
    try {
      if (navigator.audioSession && navigator.audioSession.type === 'auto') {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // Ignore unsupported audioSession configurations
    }

    const ctx = new AudioCtx();
    ctx.onstatechange = () => {
      // If iOS interrupts the context while page is visible, attempt immediate resume
      if (ctx.state === 'interrupted' && document.visibilityState === 'visible') {
        ctx.resume().catch(() => {});
      }
    };
    return ctx;
  }

  _primeFallbackAudio() {
    if (this.fallbackUnlocked || typeof Audio === 'undefined') return;
    try {
      if (!this.fallbackAudio) {
        const el = new Audio();
        el.setAttribute('playsinline', '');
        el.preload = 'auto';
        this.fallbackAudio = el;
      }
      this.fallbackAudio.src = this._getWavUri('silence');
      this.fallbackAudio.volume = 0.001;
      const p = this.fallbackAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          this.fallbackUnlocked = true;
          this.fallbackAudio.pause();
          this.fallbackAudio.currentTime = 0;
          this.fallbackAudio.volume = 1;
        }).catch(() => {});
      } else {
        this.fallbackUnlocked = true;
        this.fallbackAudio.volume = 1;
      }
    } catch {
      // Ignore fallback priming failures
    }
  }

  /**
   * Call inside user gestures (Start, Test Tone, Pause/Resume, tap) so iOS Safari
   * and standalone PWAs unlock both Web Audio and HTML <audio> playback.
   */
  unlock() {
    this._primeFallbackAudio();

    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = this._createAudioContext();
    } else if (this.ctx.state === 'interrupted') {
      // iOS standalone PWA contexts stuck in 'interrupted' often recover best on resume or recreate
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

    // Play a 1-sample silent buffer to firmly unlock iOS WebKit audio session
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

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = this._createAudioContext();
    }
    if (!this.ctx) return false;
    if (this.ctx.state === 'running') return true;

    const tryResume = async (ctx) => {
      try {
        await Promise.race([
          ctx.resume(),
          new Promise((resolve) => setTimeout(resolve, 120)),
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

  _playFallbackWav(cue) {
    if (typeof Audio === 'undefined' || !CUE_SPECS[cue]) return;
    try {
      const el = this.fallbackAudio || new Audio();
      el.setAttribute('playsinline', '');
      this.fallbackAudio = el;
      el.pause();
      el.src = this._getWavUri(cue);
      el.currentTime = 0;
      el.volume = 1;
      el.play().catch(() => {});
    } catch {
      // Ignore playback errors when blocked
    }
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

    // Recovery path: await resume (handles iOS 'suspended' & 'interrupted'), else play WAV fallback
    this._ensureRunningContext().then((running) => {
      if (!this.enabled) return;
      if (running) {
        this._scheduleWebAudioCue(cue);
      } else {
        this._playFallbackWav(cue);
      }
    });
  }
}
